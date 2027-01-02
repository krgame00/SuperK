import { NextResponse } from "next/server";
import {
  createExtensionPreflightResponse,
  withExtensionCors,
} from "@/lib/server/extensionOrigin";
import { attachRequestId, resolveRequestId } from "@/lib/server/requestId";
import { GeminiRequestError, requestOpenAICompatible, throwIfRequestAborted, withGeminiDeadline } from "@/lib/server/geminiRequest";
import { GeminiRoutingError } from "@/lib/server/geminiCatalog";
import { executeGeminiTranslation, geminiRoutingHttpStatus } from "@/lib/server/geminiTranslationRouter";
import { guardQualityReview, buildQualityReviewPrompt, MAX_REVIEW_ITEMS, MAX_REVIEW_TEXT_LENGTH, type QualityReviewItem } from "@/lib/translation/qualityReview";
import type { GlossaryEntry } from "@/lib/translation/glossary";
import { requireLocalRequest } from "@/lib/server/localRequest";
import { checkAiRouteRateLimit } from "@/lib/server/aiRateLimit";
import { readJsonBodyWithLimit } from "@/lib/server/jsonBodyLimit";
import { resolveEffectiveTranslationContext } from "@/lib/server/geminiDispatch";
import { writeServerLog } from "@/lib/logger/serverLogger";
import { parseModelPreference } from "@/lib/translation/modelPreference";
import { recordSessionTokenUsage } from "@/lib/translation/sessionTokenUsage";
import {
  QUALITY_REVIEW_PROMPT_VERSION,
  QUALITY_REVIEW_SYSTEM_INSTRUCTION,
} from "@/lib/translation/promptSpec";

const MAX_BODY_BYTES = 1024 * 1024;
const REVIEW_BUDGET_MS = 45_000;
interface ReviewRequest {
  items: QualityReviewItem[];
  targetLang?: string;
  apiKey?: string;
  modelPreference?: string;
  allowPreview?: boolean;
  glossary?: GlossaryEntry[];
  mode?: "repair";
}
interface ReviewRow { id: string; status: "ok" | "suggested" | "needs_review"; suggestion?: string; reason?: string }
interface GeminiData {
  promptFeedback?: { blockReason?: string };
  candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string }> } }>;
}
interface CompatibleData {
  choices?: Array<{ finish_reason?: string; message?: { content?: string; refusal?: unknown } }>;
}
class ReviewResponseError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function boundedText(value: unknown, allowEmpty = false): value is string {
  return typeof value === "string" && value.length <= MAX_REVIEW_TEXT_LENGTH && (allowEmpty || !!value.trim());
}
function validGlossaryEntry(entry: unknown): boolean {
  if (!isRecord(entry)) return false;
  const src = entry.source !== undefined ? entry.source : entry.original;
  const tgt = entry.target !== undefined ? entry.target : entry.translation;
  if (!boundedText(src, true) || !boundedText(tgt, true)) return false;
  if (entry.note !== undefined && !boundedText(entry.note, true)) return false;
  return true;
}
function normalizeGlossary(glossary: unknown[] | undefined): GlossaryEntry[] {
  if (!Array.isArray(glossary)) return [];
  const normalized: GlossaryEntry[] = [];
  for (const entry of glossary) {
    if (!isRecord(entry)) continue;
    const src = typeof entry.source === "string" ? entry.source.trim() : typeof entry.original === "string" ? entry.original.trim() : "";
    const tgt = typeof entry.target === "string" ? entry.target.trim() : typeof entry.translation === "string" ? entry.translation.trim() : "";
    if (!src || !tgt) continue;
    const note = typeof entry.note === "string" && entry.note.trim() ? entry.note.trim() : undefined;
    normalized.push({ source: src, target: tgt, ...(note ? { note } : {}) });
  }
  return normalized;
}
function validRequest(value: unknown): value is ReviewRequest {
  if (!isRecord(value) || !Array.isArray(value.items) || !value.items.length || value.items.length > MAX_REVIEW_ITEMS) return false;
  const ids = new Set<string>();
  for (const item of value.items) {
    if (!isRecord(item) || typeof item.id !== "string" || !/^(0|[1-9]\d{0,8})$/.test(item.id) || ids.has(item.id) || !boundedText(item.sourceText) || !boundedText(item.translatedText)) return false;
    ids.add(item.id);
  }
  if (!["targetLang", "apiKey", "modelPreference"].every(key => value[key] === undefined || boundedText(value[key], key === "apiKey"))) return false;
  if (value.allowPreview !== undefined && typeof value.allowPreview !== "boolean") return false;
  if (value.mode !== undefined && value.mode !== "repair") return false;
  return value.glossary === undefined || (Array.isArray(value.glossary) && value.glossary.length <= 256 && value.glossary.every(validGlossaryEntry));
}
function parseProviderReviews(text: unknown, items: QualityReviewItem[]): ReviewRow[] {
  if (typeof text !== "string" || text.length > MAX_BODY_BYTES) throw new ReviewResponseError(502, "INVALID_REVIEW_RESPONSE");
  let data: unknown;
  try { data = JSON.parse(text.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "")); }
  catch { throw new ReviewResponseError(502, "INVALID_REVIEW_RESPONSE"); }
  if (!isRecord(data) || !Array.isArray(data.reviews) || data.reviews.length > items.length) throw new ReviewResponseError(502, "INVALID_REVIEW_RESPONSE");
  const inputIds = new Set(items.map(item => item.id));
  const seen = new Set<string>();
  const reviews: ReviewRow[] = [];
  for (const row of data.reviews) {
    if (!isRecord(row) || typeof row.id !== "string" || !inputIds.has(row.id) || seen.has(row.id) || !["ok", "suggested", "needs_review"].includes(String(row.status))) {
      throw new ReviewResponseError(502, "INVALID_REVIEW_RESPONSE");
    }
    const rawReason = row.reason === null ? undefined : row.reason;
    const rawSuggestion = row.suggestion === null ? undefined : row.suggestion;
    if (rawReason !== undefined && !boundedText(rawReason, true)) {
      throw new ReviewResponseError(502, "INVALID_REVIEW_RESPONSE");
    }
    if (row.status === "suggested") {
      if (!boundedText(rawSuggestion, false)) throw new ReviewResponseError(502, "INVALID_REVIEW_RESPONSE");
    } else if (rawSuggestion !== undefined && !boundedText(rawSuggestion, true)) {
      throw new ReviewResponseError(502, "INVALID_REVIEW_RESPONSE");
    }
    seen.add(row.id);
    const trimmedReason = typeof rawReason === "string" && rawReason.trim() ? rawReason.trim() : undefined;
    const trimmedSuggestion = row.status === "suggested" && typeof rawSuggestion === "string" && rawSuggestion.trim() ? rawSuggestion.trim() : undefined;
    reviews.push({
      id: row.id,
      status: row.status as ReviewRow["status"],
      ...(trimmedReason ? { reason: trimmedReason } : {}),
      ...(trimmedSuggestion ? { suggestion: trimmedSuggestion } : {}),
    });
  }
  // Missing IDs stay absent; the client records them as unavailable.
  return reviews;
}
function geminiText(data: GeminiData): string | undefined {
  const candidate = data?.candidates?.[0];
  if (data?.promptFeedback?.blockReason || ["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION"].includes(candidate?.finishReason ?? "")) throw new ReviewResponseError(400, "SAFETY_BLOCKED");
  return candidate?.content?.parts?.map(part => part.text ?? "").join("");
}

export async function OPTIONS(req: Request): Promise<Response> {
  return createExtensionPreflightResponse(req);
}

export async function POST(req: Request): Promise<Response> {
  const requestId = resolveRequestId(req);
  const origin = req.headers.get("origin");
  const denial = requireLocalRequest(req);
  if (denial) return attachRequestId(withExtensionCors(denial, origin), requestId);
  const rateLimited = checkAiRouteRateLimit(req, "translation-review");
  if (rateLimited) return attachRequestId(withExtensionCors(rateLimited, origin), requestId);
  const response = await handleTranslationReviewPost(req, requestId);
  return attachRequestId(withExtensionCors(response, origin), requestId);
}

async function handleTranslationReviewPost(req: Request, requestId: string): Promise<Response> {
  try {
    throwIfRequestAborted(req.signal);
    const parsedBody = await readJsonBodyWithLimit(req, MAX_BODY_BYTES);
    if (!parsedBody.ok) {
      return NextResponse.json(
        {
          error: parsedBody.status === 413 ? "Review request is too large" : "Invalid review payload",
          code: "INVALID_REQUEST",
        },
        { status: parsedBody.status },
      );
    }
    const body = parsedBody.data;
    if (!validRequest(body)) return NextResponse.json({ error: "Invalid review payload", code: "INVALID_REQUEST" }, { status: 400 });
    if (body.modelPreference !== undefined) {
      const explicitPref = parseModelPreference(body.modelPreference);
      if (!explicitPref) {
        return NextResponse.json({ error: "Invalid model preference", code: "INVALID_REQUEST" }, { status: 400 });
      }
      if (explicitPref.engine === "local") {
        return NextResponse.json({ error: "AI Translation Review รองรับเฉพาะโมเดล Gemini", code: "UNSUPPORTED_ENGINE" }, { status: 400 });
      }
    }
    const {
      effectiveUserApiKey: effectiveApiKey,
      effectiveGlossary,
      effectiveModelPreference,
      effectiveAllowPreview,
    } = resolveEffectiveTranslationContext({
      apiKey: body.apiKey,
      glossary: body.glossary,
      modelPreference: body.modelPreference,
      allowPreview: body.allowPreview,
      geminiOnly: true,
    });
    const prompt = buildQualityReviewPrompt(body.items, body.targetLang || "Thai", normalizeGlossary(effectiveGlossary), body.mode);
    const reviews = await withGeminiDeadline(async signal => {
      const baseUrl = process.env.SUPERK_TRANSLATE_BASE_URL;
      const apiKey = process.env.SUPERK_TRANSLATE_API_KEY;
      if (baseUrl && apiKey) {
        const result = await requestOpenAICompatible<CompatibleData>({
          baseUrl, apiKey, model: process.env.SUPERK_TRANSLATE_MODEL || "11asd",
          payload: {
            messages: [
              { role: "system", content: QUALITY_REVIEW_SYSTEM_INSTRUCTION },
              { role: "user", content: prompt },
            ],
            temperature: 0.1,
            max_tokens: 8192,
            stream: false,
          },
          signal, attemptTimeoutMs: 20_000, totalBudgetMs: REVIEW_BUDGET_MS,
        });
        throwIfRequestAborted(signal);
        const choice = result.data?.choices?.[0];
        if (choice?.message?.refusal || ["content_filter", "safety"].includes(choice?.finish_reason ?? "")) throw new ReviewResponseError(400, "SAFETY_BLOCKED");
        const parsedRows = parseProviderReviews(choice?.message?.content, body.items);
        if (result.meta) {
          recordSessionTokenUsage(result.meta);
        }
        writeServerLog({
          level: "info",
          category: "translate",
          message: `Translation review succeeded using ${result.meta?.model || "openai_compatible"}`,
          details: {
            requestId,
            route: "translation-review",
            promptVersion: QUALITY_REVIEW_PROMPT_VERSION,
            model: result.meta?.model,
            elapsedMs: result.meta?.elapsedMs,
            usageMetadata: result.meta?.usageMetadata,
            itemCount: body.items.length,
          },
        });
        return parsedRows;
      }
      const result = await executeGeminiTranslation<GeminiData>({
        workflow: "text", userApiKeyRaw: effectiveApiKey, serverApiKeyRaw: process.env.GEMINI_API_KEY,
        modelPreference: effectiveModelPreference,
        allowPreview: effectiveAllowPreview,
        signal, attemptTimeoutMs: 20_000, totalBudgetMs: REVIEW_BUDGET_MS,
        payload: {
          systemInstruction: { parts: [{ text: QUALITY_REVIEW_SYSTEM_INSTRUCTION }] },
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.1 },
        },
        validateSuccess: data => {
          try { parseProviderReviews(geminiText(data), body.items); return true; } catch { return false; }
        },
      });
      throwIfRequestAborted(signal);
      const parsedRows = parseProviderReviews(geminiText(result.data), body.items);
      if (result.meta) {
        recordSessionTokenUsage(result.meta);
      }
      writeServerLog({
        level: "info",
        category: "translate",
        message: `Translation review succeeded using ${result.meta?.model || "gemini"}`,
        details: {
          requestId,
          route: "translation-review",
          promptVersion: QUALITY_REVIEW_PROMPT_VERSION,
          model: result.meta?.model,
          elapsedMs: result.meta?.elapsedMs,
          usageMetadata: result.meta?.usageMetadata,
          itemCount: body.items.length,
        },
      });
      return parsedRows;
    }, REVIEW_BUDGET_MS, req.signal);
    const guardedReviews = reviews.map(row => {
      const item = body.items.find(item => item.id === row.id)!;
      const guarded = guardQualityReview({ ...row, sourceText: item.sourceText, reviewedText: item.translatedText }, body.targetLang);
      return { id: row.id, status: guarded.status, ...(guarded.reason !== undefined ? {reason:guarded.reason} : {}),
        ...(guarded.suggestion !== undefined ? {suggestion:guarded.suggestion} : {}) };
    });
    return NextResponse.json({ reviews: guardedReviews });
  } catch (error) {
    if (req.signal.aborted || (error instanceof GeminiRequestError && error.code === "REQUEST_ABORTED") || (error instanceof Error && error.name === "AbortError")) return NextResponse.json({ error: "Review cancelled", code: "REQUEST_ABORTED" }, { status: 499 });
    if (error instanceof ReviewResponseError) return NextResponse.json({ error: "Review unavailable", code: error.code }, { status: error.status });
    if (error instanceof GeminiRequestError) return NextResponse.json({ error: "Review unavailable", code: error.code, retryable: error.retryable }, { status: error.status });
    if (error instanceof GeminiRoutingError) return NextResponse.json({ error: "Review unavailable", code: error.code }, { status: geminiRoutingHttpStatus(error) });
    if (isRecord(error) && error.name === "TimeoutError") return NextResponse.json({ error: "Review timed out", code: "GEMINI_TIMEOUT" }, { status: 504 });
    return NextResponse.json({ error: "Review unavailable", code: "INVALID_REVIEW_RESPONSE" }, { status: 502 });
  }
}
