import { NextResponse } from "next/server";
import {
  GeminiRequestError,
  requestGemini,
  requestOpenAICompatible,
  throwIfRequestAborted,
  withGeminiDeadline,
} from "@/lib/server/geminiRequest";
import { GeminiRoutingError } from "@/lib/server/geminiCatalog";
import { buildOrderedGeminiKeyPool } from "@/lib/server/geminiCatalogTypes";
import {
  executeGeminiTranslation,
  geminiRoutingHttpStatus,
} from "@/lib/server/geminiTranslationRouter";
import { getAutoFallbackImageModels } from "@/lib/translation/imageModelChoices";
import { recordSessionTokenUsage } from "@/lib/translation/sessionTokenUsage";
import { parseModelPreference } from "@/lib/translation/modelPreference";
import { readJsonBodyWithLimit } from "@/lib/server/jsonBodyLimit";
import { requireLocalRequest } from "@/lib/server/localRequest";
import { checkAiRouteRateLimit } from "@/lib/server/aiRateLimit";
import { attachRequestId, resolveRequestId } from "@/lib/server/requestId";
import { resolveEffectiveTranslationContext } from "@/lib/server/geminiDispatch";
import { ALLOWED_RASTER_IMAGE_MIME_TYPES } from "@/lib/server/translationPromptAndValidation";
import { writeServerLog } from "@/lib/logger/serverLogger";
import {
  MASK_REVIEW_PROMPT_VERSION,
  MASK_REVIEW_SYSTEM_INSTRUCTION,
} from "@/lib/translation/promptSpec";
import type {
  AiMaskVerdict,
  NormalizedRegionBox,
} from "@/lib/cleaning/aiMaskInspector";

class MaskReviewResponseError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const MAX_BODY_BYTES = 4 * 1024 * 1024;
const MASK_REVIEW_BUDGET_MS = 35_000;

interface MaskReviewRequest {
  imageBase64: string;
  mimeType?: string;
  regionId?: string;
  localStats?: {
    currentPixels?: number;
    suggestedPixels?: number;
    addedCount?: number;
    removedCount?: number;
  };
  apiKey?: string;
  modelPreference?: string;
  allowPreview?: boolean;
}

interface GeminiData {
  promptFeedback?: { blockReason?: string };
  candidates?: Array<{
    finishReason?: string;
    content?: { parts?: Array<{ text?: string }> };
  }>;
}

interface CompatibleData {
  choices?: Array<{
    finish_reason?: string;
    message?: { content?: string; refusal?: unknown };
  }>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function clampCoord(val: unknown): number {
  const num = typeof val === "number" ? val : Number(val);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(1000, Math.round(num)));
}

function normalizeBoxList(raw: unknown): NormalizedRegionBox[] {
  if (!Array.isArray(raw)) return [];
  const boxes: NormalizedRegionBox[] = [];
  for (const item of raw.slice(0, 24)) {
    if (!Array.isArray(item) || item.length < 4) continue;
    const y0 = clampCoord(item[0]);
    const x0 = clampCoord(item[1]);
    const y1 = clampCoord(item[2]);
    const x1 = clampCoord(item[3]);
    const ymin = Math.min(y0, y1);
    const ymax = Math.max(y0, y1);
    const xmin = Math.min(x0, x1);
    const xmax = Math.max(x0, x1);
    if (ymax - ymin >= 10 && xmax - xmin >= 10) {
      boxes.push([ymin, xmin, ymax, xmax]);
    }
  }
  return boxes;
}

function parseMaskReviewJson(rawText: string | undefined): {
  verdict: AiMaskVerdict;
  summary: string;
  addBoxes: NormalizedRegionBox[];
  protectBoxes: NormalizedRegionBox[];
} {
  if (!rawText || typeof rawText !== "string") {
    throw new Error("Empty mask review response");
  }
  const cleaned = rawText
    .replace(/^\s*```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/i, "")
    .trim();
  const parsed = JSON.parse(cleaned);
  if (!isRecord(parsed)) {
    throw new Error("Invalid mask review JSON object");
  }
  const rawVerdict = typeof parsed.verdict === "string" ? parsed.verdict.trim() : "";
  if (
    !["good", "under_masked", "over_masked", "adjusted"].includes(rawVerdict)
  ) {
    throw new MaskReviewResponseError(
      502,
      "INVALID_MASK_REVIEW_RESPONSE",
      "Invalid mask review verdict",
    );
  }
  const verdict = rawVerdict as AiMaskVerdict;
  const summary =
    typeof parsed.summary === "string" && parsed.summary.trim().length > 0
      ? parsed.summary.trim().slice(0, 400)
      : "วิเคราะห์ความแม่นยำของ Mask เรียบร้อยแล้ว";
  const addBoxes = normalizeBoxList(parsed.addBoxes);
  const protectBoxes = normalizeBoxList(parsed.protectBoxes);

  return { verdict, summary, addBoxes, protectBoxes };
}

function buildMaskReviewPrompt(localStats?: MaskReviewRequest["localStats"]): string {
  const hint = localStats
    ? `Local pixel detector found +${localStats.addedCount ?? 0} unmasked stroke pixels and -${localStats.removedCount ?? 0} over-masked border pixels.`
    : "";
  return [
    "You are a manga/webtoon text-cleaning mask quality auditor.",
    "The attached image shows 3 side-by-side panels of a single cropped text region (below a 22px dark label header bar):",
    "- Left panel: Original manga/webtoon region with source text.",
    "- Center panel: Current removal mask overlaid in RED on the original region.",
    "- Right panel: Current cleaned output after inpainting.",
    hint,
    "Inspect whether the RED mask in the center panel accurately covers ONLY the text:",
    "1) Under-masked text: Does the RED mask miss any actual text characters, letters, numbers, punctuation, or SFX strokes that remain visible in the Right panel?",
    "2) Over-masked character/artwork: Does the RED mask cover character bodies, faces, hair, clothing, weapons, or speech bubble borders where there is NO text?",
    "CRITICAL RULES:",
    "- `addBoxes` MUST ONLY tightly bound actual missed TEXT characters/letters/punctuation (each box should be small and hug the missed letters only).",
    "- NEVER put `addBoxes` on character bodies, faces, breasts, hair, clothing, or background illustration!",
    "- If the RED mask overlaps a character or non-text artwork, put those character/artwork areas into `protectBoxes` so they are protected from erasure.",
    "Return ONLY valid JSON with this exact schema:",
    "{",
    '  "verdict": "good" | "under_masked" | "over_masked" | "adjusted",',
    '  "summary": "คำอธิบายภาษาไทยสั้นๆ กระชับ เข้าใจง่าย โฟกัสเฉพาะตัวอักษรที่ตกหล่น และจุดลายเส้นตัวละครที่ควรเว้นไม่ให้ถูกลบ",',
    '  "addBoxes": [[ymin, xmin, ymax, xmax]],',
    '  "protectBoxes": [[ymin, xmin, ymax, xmax]]',
    "}",
    "Notes on coordinates:",
    "- `addBoxes` and `protectBoxes` use 0..1000 coordinates relative to a SINGLE region panel's image area ONLY (excluding the 22px top header bar and not the 3-panel strip width).",
    "- Keep each box in `addBoxes` tight around the missed text glyph/word only (never box the whole panel or character).",
    "- `protectBoxes` marks character body/hair/face/clothing or bubble borders that should be excluded/protected from the mask.",
    "- Use empty arrays [] when no extra boxes are needed.",
  ]
    .filter(Boolean)
    .join("\n");
}

function extractGeminiText(data: GeminiData): string | undefined {
  const candidate = data?.candidates?.[0];
  if (
    data?.promptFeedback?.blockReason ||
    ["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION"].includes(
      candidate?.finishReason ?? "",
    )
  ) {
    throw new MaskReviewResponseError(
      400,
      "SAFETY_BLOCKED",
      "ภาพนี้ถูกปฏิเสธโดยระบบคัดกรองของ AI",
    );
  }
  return candidate?.content?.parts?.map((part) => part.text ?? "").join("");
}

export async function POST(req: Request): Promise<Response> {
  const requestId = resolveRequestId(req);
  return attachRequestId(await handleMaskReviewPost(req, requestId), requestId);
}

async function handleMaskReviewPost(req: Request, requestId: string): Promise<Response> {
  const denial = requireLocalRequest(req);
  if (denial) return denial;
  const rateLimited = checkAiRouteRateLimit(req, "mask-review");
  if (rateLimited) return rateLimited;

  try {
    throwIfRequestAborted(req.signal);
    const parsedBody = await readJsonBodyWithLimit(req, MAX_BODY_BYTES);
    if (!parsedBody.ok) {
      return NextResponse.json(
        {
          error:
            parsedBody.status === 413
              ? "Mask review request is too large"
              : "Invalid mask review payload",
          code: "INVALID_REQUEST",
        },
        { status: parsedBody.status },
      );
    }
    const body = parsedBody.data;

    if (
      !isRecord(body) ||
      typeof body.imageBase64 !== "string" ||
      body.imageBase64.trim().length < 16 ||
      (body.apiKey !== undefined && typeof body.apiKey !== "string")
    ) {
      return NextResponse.json(
        { error: "Missing region comparison image or invalid payload", code: "INVALID_REQUEST" },
        { status: 400 },
      );
    }

    const rawLocalStats = isRecord(body.localStats) ? body.localStats : undefined;
    const finiteNum = (v: unknown): number | undefined =>
      typeof v === "number" && Number.isFinite(v) ? v : undefined;
    const localStats: MaskReviewRequest["localStats"] = rawLocalStats
      ? {
          ...(finiteNum(rawLocalStats.currentPixels) !== undefined ? { currentPixels: finiteNum(rawLocalStats.currentPixels) } : {}),
          ...(finiteNum(rawLocalStats.suggestedPixels) !== undefined ? { suggestedPixels: finiteNum(rawLocalStats.suggestedPixels) } : {}),
          ...(finiteNum(rawLocalStats.addedCount) !== undefined ? { addedCount: finiteNum(rawLocalStats.addedCount) } : {}),
          ...(finiteNum(rawLocalStats.removedCount) !== undefined ? { removedCount: finiteNum(rawLocalStats.removedCount) } : {}),
        }
      : undefined;
    const requestedRegionId =
      typeof body.regionId === "string" ? body.regionId.trim().slice(0, 128) : undefined;
    let explicitModelPreference: string | undefined;
    if (body.modelPreference !== undefined) {
      const explicitPref = parseModelPreference(body.modelPreference);
      if (!explicitPref) {
        return NextResponse.json(
          { error: "Invalid model preference", code: "INVALID_REQUEST" },
          { status: 400 },
        );
      }
      if (explicitPref.engine === "local") {
        return NextResponse.json(
          { error: "AI Mask Review รองรับเฉพาะโมเดล Gemini", code: "UNSUPPORTED_ENGINE" },
          { status: 400 },
        );
      }
      explicitModelPreference =
        explicitPref.engine === "gemini" ? explicitPref.model : "auto";
    }
    const payloadReq: MaskReviewRequest = {
      imageBase64: body.imageBase64,
      ...(typeof body.mimeType === "string" ? { mimeType: body.mimeType } : {}),
      ...(requestedRegionId ? { regionId: requestedRegionId } : {}),
      ...(localStats ? { localStats } : {}),
      ...(typeof body.apiKey === "string" ? { apiKey: body.apiKey } : {}),
      ...(explicitModelPreference ? { modelPreference: explicitModelPreference } : {}),
      ...(typeof body.allowPreview === "boolean" ? { allowPreview: body.allowPreview } : {}),
    };
    const {
      effectiveUserApiKey: effectiveApiKey,
      effectiveModelPreference,
      effectiveAllowPreview,
    } = resolveEffectiveTranslationContext({
      apiKey: payloadReq.apiKey,
      modelPreference: explicitModelPreference,
      allowPreview: payloadReq.allowPreview,
      geminiOnly: true,
    });
    const parsedPref = parseModelPreference(effectiveModelPreference);
    if (!parsedPref) {
      return NextResponse.json(
        { error: "Invalid model preference", code: "INVALID_REQUEST" },
        { status: 400 },
      );
    }
    const resolvedModelPref =
      parsedPref.engine === "gemini" ? parsedPref.model : "auto";

    const rawMimeType = payloadReq.mimeType?.trim().toLowerCase();
    if (rawMimeType !== undefined && !ALLOWED_RASTER_IMAGE_MIME_TYPES.has(rawMimeType)) {
      return NextResponse.json(
        { error: "Unsupported image MIME type", code: "INVALID_REQUEST" },
        { status: 415 },
      );
    }
    const mimeType = rawMimeType || "image/png";

    const promptText = buildMaskReviewPrompt(payloadReq.localStats);

    const review = await withGeminiDeadline(
      async (signal) => {
        const { apiKeys: keyPool } = buildOrderedGeminiKeyPool(
          effectiveApiKey,
          process.env.GEMINI_API_KEY,
        );
        const baseUrl = process.env.SUPERK_TRANSLATE_BASE_URL;
        const openAiKey = process.env.SUPERK_TRANSLATE_API_KEY;
        if (baseUrl && openAiKey) {
          try {
            const compatResult = await requestOpenAICompatible<CompatibleData>({
              baseUrl,
              apiKey: openAiKey,
              model: process.env.SUPERK_TRANSLATE_MODEL || "11asd",
              payload: {
                messages: [
                  { role: "system", content: MASK_REVIEW_SYSTEM_INSTRUCTION },
                  {
                    role: "user",
                    content: [
                      { type: "text", text: promptText },
                      {
                        type: "image_url",
                        image_url: {
                          url: `data:${mimeType};base64,${payloadReq.imageBase64}`,
                        },
                      },
                    ],
                  },
                ],
                temperature: 0.1,
                max_tokens: 2048,
                stream: false,
                response_format: { type: "json_object" },
              },
              signal,
              attemptTimeoutMs: 20_000,
              totalBudgetMs: MASK_REVIEW_BUDGET_MS,
            });
            throwIfRequestAborted(signal);
            const choice = compatResult.data?.choices?.[0];
            if (
              choice?.message?.refusal ||
              ["content_filter", "safety"].includes(choice?.finish_reason ?? "")
            ) {
              throw new MaskReviewResponseError(
                400,
                "SAFETY_BLOCKED",
                "ภาพนี้ถูกปฏิเสธโดยระบบคัดกรองของ AI",
              );
            }
            const parsed = parseMaskReviewJson(choice?.message?.content);
            if (compatResult.meta) {
              recordSessionTokenUsage(compatResult.meta);
            }
            writeServerLog({
              level: "info",
              category: "clean",
              message: `Mask review succeeded using ${compatResult.meta?.model || "openai_compatible"}`,
              details: {
                requestId,
                route: "mask-review",
                promptVersion: MASK_REVIEW_PROMPT_VERSION,
                model: compatResult.meta?.model,
                elapsedMs: compatResult.meta?.elapsedMs,
                usageMetadata: compatResult.meta?.usageMetadata,
              },
            });
            return parsed;
          } catch (compatErr) {
            if (compatErr instanceof MaskReviewResponseError) throw compatErr;
            if (signal.aborted || keyPool.length === 0) throw compatErr;
          }
        }

        const geminiPayload = {
          systemInstruction: {
            parts: [{ text: MASK_REVIEW_SYSTEM_INSTRUCTION }],
          },
          contents: [
            {
              parts: [
                { text: promptText },
                {
                  inlineData: {
                    mimeType,
                    data: payloadReq.imageBase64,
                  },
                },
              ],
            },
          ],
          safetySettings: [
            { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
            { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
            { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
            { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" },
          ],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.1,
          },
        };

        const validateMaskResp = (data: unknown) => {
          try {
            parseMaskReviewJson(extractGeminiText(data as GeminiData));
            return { valid: true };
          } catch (err) {
            if (err instanceof MaskReviewResponseError && err.code === "SAFETY_BLOCKED") {
              return { valid: false, reason: "safety" as const, blockReason: "SAFETY" };
            }
            return { valid: false, reason: "malformed" as const };
          }
        };

        const useFixedRouter = process.env.SUPERK_GEMINI_IMAGE_ROUTER !== "dynamic";
        if (useFixedRouter && keyPool.length > 0) {
          const models =
            resolvedModelPref !== "auto" ? [resolvedModelPref] : getAutoFallbackImageModels();
          const res = await requestGemini<GeminiData>({
            apiKeys: keyPool,
            models,
            payload: geminiPayload,
            attemptTimeoutMs: 18_000,
            totalBudgetMs: MASK_REVIEW_BUDGET_MS,
            signal,
            validateResponse: validateMaskResp,
          });
          throwIfRequestAborted(signal);
          const parsed = parseMaskReviewJson(extractGeminiText(res.data));
          if (res.meta) {
            recordSessionTokenUsage(res.meta);
          }
          writeServerLog({
            level: "info",
            category: "clean",
            message: `Mask review succeeded using ${res.meta?.model || "gemini"}`,
            details: {
              requestId,
              route: "mask-review",
              promptVersion: MASK_REVIEW_PROMPT_VERSION,
              model: res.meta?.model,
              elapsedMs: res.meta?.elapsedMs,
              usageMetadata: res.meta?.usageMetadata,
            },
          });
          return parsed;
        }

        const res = await executeGeminiTranslation<GeminiData>({
          workflow: "image",
          userApiKeyRaw: effectiveApiKey,
          serverApiKeyRaw: process.env.GEMINI_API_KEY,
          modelPreference: resolvedModelPref,
          allowPreview: effectiveAllowPreview,
          signal,
          attemptTimeoutMs: 20_000,
          totalBudgetMs: MASK_REVIEW_BUDGET_MS,
          payload: geminiPayload,
          validateSuccess: (data) => validateMaskResp(data).valid,
        });
        throwIfRequestAborted(signal);
        const parsed = parseMaskReviewJson(extractGeminiText(res.data));
        if (res.meta) {
          recordSessionTokenUsage(res.meta);
        }
        writeServerLog({
          level: "info",
          category: "clean",
          message: `Mask review succeeded using ${res.meta?.model || "gemini"}`,
          details: {
            requestId,
            route: "mask-review",
            promptVersion: MASK_REVIEW_PROMPT_VERSION,
            model: res.meta?.model,
            elapsedMs: res.meta?.elapsedMs,
            usageMetadata: res.meta?.usageMetadata,
          },
        });
        return parsed;
      },
      MASK_REVIEW_BUDGET_MS,
      req.signal,
    );

    return NextResponse.json({
      ...review,
      ...(requestedRegionId ? { regionId: requestedRegionId } : {}),
    });
  } catch (error) {
    if (error instanceof MaskReviewResponseError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status },
      );
    }
    if (
      req.signal.aborted ||
      (error instanceof GeminiRequestError && error.code === "REQUEST_ABORTED") ||
      (error instanceof Error && error.name === "AbortError")
    ) {
      return NextResponse.json(
        { error: "ยกเลิกการวิเคราะห์ Mask แล้ว", code: "REQUEST_ABORTED" },
        { status: 499 },
      );
    }
    if (error instanceof GeminiRequestError) {
      const headers: Record<string, string> = {};
      if ((error.status === 429 || error.status === 503) && error.retryAfterMs && error.retryAfterMs > 0) {
        headers["retry-after"] = String(Math.max(1, Math.ceil(error.retryAfterMs / 1000)));
      }
      return NextResponse.json(
        {
          error: error.message || "ไม่สามารถเชื่อมต่อ Gemini Vision ได้ในขณะนี้",
          code: error.code,
          retryable: error.retryable,
          ...(error.retryAfterMs ? { retryAfterMs: error.retryAfterMs } : {}),
        },
        { status: error.status, headers },
      );
    }
    if (error instanceof GeminiRoutingError) {
      return NextResponse.json(
        {
          error: "ยังไม่ได้ตั้งค่า Gemini API Key หรือโควตาเต็ม (ระบบใช้ผลตรวจ Local AI แทนได้ทันที)",
          code: error.code,
        },
        { status: geminiRoutingHttpStatus(error) },
      );
    }
    return NextResponse.json(
      {
        error: "ไม่สามารถเชื่อมต่อ Gemini Vision ได้ในขณะนี้ (คุณยังใช้ผลตรวจ Local AI เทียบและปรับ Mask ได้ทันที)",
        code: "MASK_REVIEW_UNAVAILABLE",
      },
      { status: 502 },
    );
  }
}
