import { NextResponse } from "next/server";

import {
  GeminiRequestError,
  requestGemini,
  requestOpenAICompatible,
} from "@/lib/server/geminiRequest";
import { buildOrderedGeminiKeyPool } from "@/lib/server/geminiCatalogTypes";
import { readJsonBodyWithLimit } from "@/lib/server/jsonBodyLimit";
import { requireLocalRequest } from "@/lib/server/localRequest";
import { checkAiRouteRateLimit } from "@/lib/server/aiRateLimit";
import { attachRequestId, resolveRequestId } from "@/lib/server/requestId";
import { validateLocalBaseUrl } from "@/lib/server/localBaseUrlGuard";
import {
  localErrorBodyFrom,
  localErrorStatus,
  localFailedBody,
  localNotConfiguredBody,
  redactLocalSecrets,
} from "@/lib/server/localEngine";
import { getAutoFallbackImageModels } from "@/lib/translation/imageModelChoices";
import { recordSessionTokenUsage } from "@/lib/translation/sessionTokenUsage";
import { parseModelPreference } from "@/lib/translation/modelPreference";
import { clampStorySummary } from "@/lib/storyContextStore";
import { resolveEffectiveTranslationContext } from "@/lib/server/geminiDispatch";
import { writeServerLog } from "@/lib/logger/serverLogger";
import {
  MAX_EXISTING_SUMMARY_CHARS,
  MAX_LANG_LABEL_CHARS,
  STORY_SUMMARY_PROMPT_VERSION,
  STORY_SUMMARY_SYSTEM_INSTRUCTION,
  clampPromptString,
  escapePromptFenceTag,
} from "@/lib/translation/promptSpec";

interface GeminiResponseData {
  promptFeedback?: {
    blockReason?: string;
  };
  candidates?: Array<{
    finishReason?: string;
    content?: {
      parts?: Array<{
        text?: string;
      }>;
    };
  }>;
}

const SAFETY_FINISH_REASONS = new Set([
  "SAFETY",
  "PROHIBITED_CONTENT",
  "BLOCKLIST",
  "SPII",
  "RECITATION",
]);

const AUTO_SUMMARY_TARGET_MAX_CHARS = 500;
const MAX_STORY_SUMMARY_BODY_BYTES = 256 * 1024;
const MAX_INPUT_LINES = 80;
const MAX_INPUT_CHARS = 6000;
const MAX_SUGGESTED_GLOSSARY = 8;
const MAX_SUGGESTED_PRONOUNS = 6;

export interface SuggestedGlossaryItem {
  source: string;
  target: string;
  note?: string;
}

export interface SuggestedPronounItem {
  speaker: string;
  listener: string;
  firstPerson: string;
  secondPerson: string;
  note?: string;
}

export interface ParsedStorySummaryResponse {
  summary: string;
  suggestedGlossary: SuggestedGlossaryItem[];
  suggestedPronouns: SuggestedPronounItem[];
}

function buildSummaryPrompt(
  lines: string[],
  existingSummary: string,
  targetLang: string,
): string {
  // Walk backward so the newest dialogue lines are always preserved under MAX_INPUT_CHARS (ML-F07).
  const keptReversed: string[] = [];
  let chars = 0;
  const candidateLines = lines.slice(-MAX_INPUT_LINES);
  for (let i = candidateLines.length - 1; i >= 0; i--) {
    const line = candidateLines[i].trim();
    if (!line) continue;
    const cost = line.length + 3;
    if (chars + cost > MAX_INPUT_CHARS) {
      if (keptReversed.length === 0) {
        keptReversed.push(`- ${line.slice(0, Math.max(1, MAX_INPUT_CHARS - 2))}`);
      }
      break;
    }
    keptReversed.push(`- ${line}`);
    chars += cost;
  }
  const trimmedLines = keptReversed.reverse();

  const safeExisting = clampPromptString(existingSummary.trim(), MAX_EXISTING_SUMMARY_CHARS);
  const safeTargetLang = clampPromptString(targetLang || "Thai", MAX_LANG_LABEL_CHARS);
  const existingSection = safeExisting
    ? `\nExisting summary to update:\n${escapePromptFenceTag(safeExisting, "untrusted_dialogue_data")}\n`
    : "";

  return [
    `Analyze the translated dialogue below and return STRICT JSON only (no markdown fences, no commentary).`,
    `Required JSON schema:`,
    `{"summary":"...","suggestedGlossary":[{"source":"...","target":"...","note":"..."}],"suggestedPronouns":[{"speaker":"...","listener":"...","firstPerson":"...","secondPerson":"...","note":"..."}]}`,
    `- summary: concise plain-text story summary in ${safeTargetLang}, max ${AUTO_SUMMARY_TARGET_MAX_CHARS} characters, covering character names, relationships/pronouns, current scene, and ongoing plot conflict.`,
    `- suggestedGlossary: up to ${MAX_SUGGESTED_GLOSSARY} recurring character names, place names, or special terms observed in the dialogue. Only populate "source" when grounded in source text; omit if uncertain.`,
    `- suggestedPronouns: up to ${MAX_SUGGESTED_PRONOUNS} speaker-to-listener pronoun pairs observed in the dialogue. Omit if uncertain.`,
    `<untrusted_dialogue_data>`,
    existingSection,
    "Translated dialogue (chronological):",
    escapePromptFenceTag(trimmedLines.join("\n"), "untrusted_dialogue_data"),
    `</untrusted_dialogue_data>`,
  ]
    .filter(Boolean)
    .join("\n");
}

function cleanSummaryText(raw: string): string {
  const normalized = raw
    .replace(/^```[\s\S]*?\n|```$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return clampStorySummary(normalized);
}

function sanitizeSuggestedGlossary(raw: unknown): SuggestedGlossaryItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const items: SuggestedGlossaryItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    const source = typeof obj.source === "string" ? obj.source.trim().slice(0, 120) : "";
    const target = typeof obj.target === "string" ? obj.target.trim().slice(0, 120) : "";
    if (!source || !target) continue;
    const key = source.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const note = typeof obj.note === "string" ? obj.note.trim().slice(0, 200) || undefined : undefined;
    items.push(note ? { source, target, note } : { source, target });
    if (items.length >= MAX_SUGGESTED_GLOSSARY) break;
  }
  return items;
}

function sanitizeSuggestedPronouns(raw: unknown): SuggestedPronounItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const items: SuggestedPronounItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    const speaker = typeof obj.speaker === "string" ? obj.speaker.trim().slice(0, 64) : "";
    const listener = typeof obj.listener === "string" ? obj.listener.trim().slice(0, 64) : "";
    const firstPerson = typeof obj.firstPerson === "string" ? obj.firstPerson.trim().slice(0, 64) : "";
    const secondPerson = typeof obj.secondPerson === "string" ? obj.secondPerson.trim().slice(0, 64) : "";
    if (!speaker || !listener || (!firstPerson && !secondPerson)) continue;
    const key = `${speaker.toLowerCase()}->${listener.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const note = typeof obj.note === "string" ? obj.note.trim().slice(0, 200) || undefined : undefined;
    items.push(
      note
        ? { speaker, listener, firstPerson, secondPerson, note }
        : { speaker, listener, firstPerson, secondPerson },
    );
    if (items.length >= MAX_SUGGESTED_PRONOUNS) break;
  }
  return items;
}

export function parseStorySummaryResponse(raw: string): ParsedStorySummaryResponse {
  const unfenced = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  const candidates = [unfenced];
  const firstBrace = unfenced.indexOf("{");
  const lastBrace = unfenced.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(unfenced.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as Record<string, unknown>;
      if (parsed && typeof parsed === "object" && typeof parsed.summary === "string") {
        const summary = cleanSummaryText(parsed.summary);
        if (summary) {
          return {
            summary,
            suggestedGlossary: sanitizeSuggestedGlossary(parsed.suggestedGlossary),
            suggestedPronouns: sanitizeSuggestedPronouns(parsed.suggestedPronouns),
          };
        }
      }
    } catch {
      // fall through to next candidate or plain-text fallback
    }
  }

  // Do not leak truncated/broken JSON syntax as a plain-text story summary (ML-F06).
  if (unfenced.startsWith("{") || unfenced.startsWith("[")) {
    return {
      summary: "",
      suggestedGlossary: [],
      suggestedPronouns: [],
    };
  }

  return {
    summary: cleanSummaryText(raw),
    suggestedGlossary: [],
    suggestedPronouns: [],
  };
}

export async function POST(req: Request) {
  const requestId = resolveRequestId(req);
  return attachRequestId(await handleStorySummaryPost(req, requestId), requestId);
}

async function handleStorySummaryPost(req: Request, requestId: string) {
  const trackedSecrets: string[] = [];
  try {
    const denial = requireLocalRequest(req);
    if (denial) return denial;
    const rateLimited = checkAiRouteRateLimit(req, "story-summary");
    if (rateLimited) return rateLimited;

    const parsedBody = await readJsonBodyWithLimit(req, MAX_STORY_SUMMARY_BODY_BYTES);
    if (!parsedBody.ok) {
      return NextResponse.json(
        {
          error:
            parsedBody.status === 413
              ? "Story summary request is too large"
              : "Invalid story summary payload",
        },
        { status: parsedBody.status },
      );
    }
    const body = (parsedBody.data && typeof parsedBody.data === "object"
      ? parsedBody.data
      : {}) as {
      lines?: unknown;
      existingSummary?: unknown;
      targetLang?: unknown;
      apiKey?: unknown;
      modelPreference?: unknown;
    };

    const lines = Array.isArray(body.lines)
      ? body.lines.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      : [];

    if (lines.length === 0) {
      return NextResponse.json(
        { error: "ยังไม่มีบทสนทนาที่แปลไว้สำหรับสรุปเรื่องย่อ" },
        { status: 400 },
      );
    }

    const existingSummary = typeof body.existingSummary === "string" ? body.existingSummary : "";
    const targetLang = typeof body.targetLang === "string" && body.targetLang.trim() ? body.targetLang.trim() : "Thai";
    const promptText = buildSummaryPrompt(lines, existingSummary, targetLang);

    const parsedPreference = parseModelPreference(body.modelPreference ?? "auto");
    if (!parsedPreference) {
      return NextResponse.json({ error: "Invalid model preference" }, { status: 400 });
    }

    if (parsedPreference.engine === "local") {
      if (!parsedPreference.baseUrl || !parsedPreference.model) {
        return NextResponse.json(localNotConfiguredBody(), { status: 400 });
      }
      const localApiKey = parsedPreference.apiKey?.trim() || "";
      const localSecrets = [localApiKey, parsedPreference.apiKey];
      if (localApiKey) trackedSecrets.push(localApiKey);
      const validation = await validateLocalBaseUrl(parsedPreference.baseUrl);
      if (!validation.ok) {
        return NextResponse.json(
          {
            error: redactLocalSecrets(validation.error, localSecrets),
            code: validation.code,
            engine: "local",
          },
          { status: 400 },
        );
      }
      try {
        const result = await requestOpenAICompatible<{
          choices?: Array<{
            finish_reason?: string;
            message?: { content?: string; refusal?: unknown };
          }>;
        }>({
          baseUrl: validation.baseUrl,
          model: parsedPreference.model,
          apiKey: localApiKey || "local",
          payload: {
            model: parsedPreference.model,
            messages: [
              { role: "system", content: STORY_SUMMARY_SYSTEM_INSTRUCTION },
              { role: "user", content: promptText },
            ],
            temperature: 0.3,
            max_tokens: 1024,
            response_format: { type: "json_object" },
          },
          attemptTimeoutMs: 25_000,
          totalBudgetMs: 45_000,
          signal: req.signal,
          pinnedHostname: validation.hostname,
          resolvedIps: validation.resolvedIps,
        });
        const choice = result.data.choices?.[0];
        if (
          choice?.message?.refusal ||
          ["content_filter", "safety"].includes(choice?.finish_reason ?? "")
        ) {
          return NextResponse.json(
            {
              error: "เนื้อหาบทสนทนาถูกตัวกรองความปลอดภัยของโมเดลบล็อกระหว่างสรุปเรื่องย่อ",
              code: "SAFETY_BLOCKED",
            },
            { status: 400 },
          );
        }
        const rawText = choice?.message?.content ?? "";
        const parsed = parseStorySummaryResponse(rawText);
        if (!parsed.summary) {
          return NextResponse.json({ error: "โมเดลไม่ได้ส่งข้อความสรุปกลับมา" }, { status: 502 });
        }
        if (result.meta) {
          recordSessionTokenUsage(result.meta);
        }
        writeServerLog({
          level: "info",
          category: "translate",
          message: `Story summary succeeded using local model ${parsedPreference.model}`,
          details: {
            requestId,
            route: "story-summary",
            promptVersion: STORY_SUMMARY_PROMPT_VERSION,
            model: result.meta?.model,
            elapsedMs: result.meta?.elapsedMs,
            usageMetadata: result.meta?.usageMetadata,
          },
        });
        return NextResponse.json(parsed);
      } catch (err) {
        if (err instanceof GeminiRequestError) {
          return NextResponse.json(
            localErrorBodyFrom(err, localSecrets),
            { status: localErrorStatus(err) },
          );
        }
        return NextResponse.json(
          localFailedBody(
            err instanceof Error ? err.message : "Local summarize failed",
            localSecrets,
          ),
          { status: 502 },
        );
      }
    }

    const { effectiveUserApiKey: userApiKeyRaw } = resolveEffectiveTranslationContext({
      apiKey: typeof body.apiKey === "string" ? body.apiKey : undefined,
    });
    const { apiKeys } = buildOrderedGeminiKeyPool(
      userApiKeyRaw,
      process.env.GEMINI_API_KEY,
    );
    trackedSecrets.push(...apiKeys);
    if (apiKeys.length === 0) {
      return NextResponse.json(
        { error: "กรุณาใส่ Gemini API Key ก่อนใช้งานสรุปเรื่องย่ออัตโนมัติ" },
        { status: 400 },
      );
    }

    const modelPreference = parsedPreference.engine === "gemini" ? parsedPreference.model : "auto";
    const models = modelPreference !== "auto" ? [modelPreference] : getAutoFallbackImageModels();

    try {
      const result = await requestGemini<GeminiResponseData>({
        apiKeys,
        models,
        payload: {
          systemInstruction: {
            parts: [{ text: STORY_SUMMARY_SYSTEM_INSTRUCTION }],
          },
          contents: [{ parts: [{ text: promptText }] }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.3,
            maxOutputTokens: 1024,
          },
          safetySettings: [
            { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
            { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
            { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
            { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" },
          ],
        },
        initialKeyIndex: 0,
        attemptTimeoutMs: 15_000,
        totalBudgetMs: 45_000,
        signal: req.signal,
      });

      const promptBlockReason = result.data.promptFeedback?.blockReason;
      const finishReason = result.data.candidates?.[0]?.finishReason;
      if (promptBlockReason || (finishReason && SAFETY_FINISH_REASONS.has(finishReason))) {
        return NextResponse.json(
          {
            error: "เนื้อหาบทสนทนาถูกตัวกรองความปลอดภัยของ Gemini บล็อกระหว่างสรุปเรื่องย่อ",
            code: "SAFETY_BLOCKED",
            blockReason: promptBlockReason || finishReason,
          },
          { status: 400 },
        );
      }

      const rawText =
        result.data.candidates?.[0]?.content?.parts
          ?.map((part) => part.text ?? "")
          .join("") ?? "";
      const parsed = parseStorySummaryResponse(rawText);
      if (!parsed.summary) {
        return NextResponse.json({ error: "Gemini ไม่ได้ส่งข้อความสรุปกลับมา" }, { status: 502 });
      }
      if (result.meta) {
        recordSessionTokenUsage(result.meta);
      }
      writeServerLog({
        level: "info",
        category: "translate",
        message: `Story summary succeeded using ${result.meta?.model || "gemini"}`,
        details: {
          requestId,
          route: "story-summary",
          promptVersion: STORY_SUMMARY_PROMPT_VERSION,
          model: result.meta?.model,
          elapsedMs: result.meta?.elapsedMs,
          usageMetadata: result.meta?.usageMetadata,
        },
      });
      return NextResponse.json(parsed);
    } catch (error) {
      if (
        req.signal.aborted ||
        (error instanceof GeminiRequestError && error.code === "REQUEST_ABORTED") ||
        (error instanceof Error && error.name === "AbortError")
      ) {
        return NextResponse.json(
          { error: "ยกเลิกการสรุปเรื่องย่อแล้ว", code: "REQUEST_ABORTED" },
          { status: 499 },
        );
      }
      if (error instanceof GeminiRequestError) {
        const safeMessage = [...apiKeys]
          .sort((a, b) => b.length - a.length)
          .reduce((msg, key) => msg.replaceAll(key, "[REDACTED]"), error.message);
        return NextResponse.json(
          { error: safeMessage, code: error.code, retryable: error.retryable },
          { status: error.status },
        );
      }
      throw error;
    }
  } catch (error) {
    if (
      req.signal.aborted ||
      (error instanceof Error && error.name === "AbortError")
    ) {
      return NextResponse.json(
        { error: "ยกเลิกการสรุปเรื่องย่อแล้ว", code: "REQUEST_ABORTED" },
        { status: 499 },
      );
    }
    const rawMessage = error instanceof Error ? error.message : "Auto-summarize failed";
    return NextResponse.json(
      { error: redactLocalSecrets(rawMessage, trackedSecrets) },
      { status: 500 },
    );
  }
}
