import { NextResponse } from "next/server";

import { GeminiRequestError } from "@/lib/server/geminiRequest";
import { GeminiRoutingError } from "@/lib/server/geminiCatalog";
import { buildOrderedGeminiKeyPool } from "@/lib/server/geminiCatalogTypes";
import { geminiRoutingHttpStatus } from "@/lib/server/geminiTranslationRouter";
import {
  dispatchGeminiImage,
  resolveEffectiveTranslationContext,
} from "@/lib/server/geminiDispatch";
import type { TranslationObservabilityMeta } from "@/lib/translation/requestError";
import { getAutoFallbackImageModels } from "@/lib/translation/imageModelChoices";
import {
  checkSessionTokenBudget,
  getConfiguredSessionTokenBudget,
  recordSessionTokenUsage,
} from "@/lib/translation/sessionTokenUsage";
import { requireLocalRequest } from "@/lib/server/localRequest";
import { checkAiRouteRateLimit } from "@/lib/server/aiRateLimit";
import {
  createExtensionPreflightResponse,
  withExtensionCors,
} from "@/lib/server/extensionOrigin";
import { attachRequestId, resolveRequestId } from "@/lib/server/requestId";
import { writeServerLog } from "@/lib/logger/serverLogger";
import { redactLogText } from "@/lib/logger/sanitize";
import { sanitizeTranslationPayloadJson } from "@/lib/translation/sanitizer";
import { parseModelPreference } from "@/lib/translation/modelPreference";
import {
  TRANSLATION_PROMPT_VERSION,
  TRANSLATION_SYSTEM_INSTRUCTION,
} from "@/lib/translation/promptSpec";
import {
  buildCropPackParts,
  buildTranslationPrompt,
  validateTranslationResponse,
  parseAndValidateTranslationRequest,
  type GeminiResponseData,
} from "@/lib/server/translationPromptAndValidation";
import {
  handleLocalTranslate,
  handleOpenAICompatible,
} from "@/lib/server/translationProviders";

export {
  MAX_TRANSLATION_BODY_BYTES,
  MAX_TRANSLATION_IMAGE_BYTES,
  MAX_CROP_PACK_CROPS,
  CROP_PACK_PROMPT_SUFFIX,
  CROP_PACK_NO_CONTEXT_PROMPT_SUFFIX,
  buildCropPackParts,
  parseCropPack,
  buildTranslationPrompt,
  validateTranslationResponse,
  type CropPackImagePart,
} from "@/lib/server/translationPromptAndValidation";
let fixedImageKeyIndex = 0;

export async function OPTIONS(req: Request) {
  return createExtensionPreflightResponse(req);
}

export async function POST(req: Request) {
  const requestId = resolveRequestId(req);
  const origin = req.headers.get("origin");
  const denial = requireLocalRequest(req);
  if (denial) return attachRequestId(withExtensionCors(denial, origin), requestId);
  const rateLimited = checkAiRouteRateLimit(req, "translate");
  if (rateLimited) return attachRequestId(withExtensionCors(rateLimited, origin), requestId);
  if (req.headers.get("accept")?.includes("application/x-ndjson")) {
    return attachRequestId(withExtensionCors(streamTranslationResponse(req, requestId), origin), requestId);
  }
  // req.signal aborts when the client disconnects — Gemini calls stop too.
  const response = await handleTranslationRequest(req, undefined, req.signal, requestId);
  return attachRequestId(withExtensionCors(response, origin), requestId);
}

function streamTranslationResponse(req: Request, requestId: string): Response {
  const encoder = new TextEncoder();
  let closed = false;
  const upstreamAbort = new AbortController();
  // The stream's cancel() fires when the client disconnects mid-read.
  if (req.signal) {
    req.signal.addEventListener(
      "abort",
      () => upstreamAbort.abort(),
      { once: true },
    );
  }
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        } catch {
          // Reader went away between the check and the enqueue.
          closed = true;
        }
      };
      void (async () => {
        try {
          const response = await handleTranslationRequest(
            req,
            (event) => send({ type: "model-switch", ...event }),
            upstreamAbort.signal,
            requestId,
          );
          send({
            type: "result",
            status: response.status,
            data: await response.json(),
          });
        } catch {
          send({
            type: "result",
            status: 500,
            data: { error: "Internal Server Error" },
          });
        } finally {
          if (!closed) controller.close();
          closed = true;
        }
      })();
    },
    cancel() {
      closed = true;
      // Stop the upstream Gemini work — the caller is gone.
      upstreamAbort.abort();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}

async function handleTranslationRequest(
  req: Request,
  onModelSwitch?: (event: { model: string; fallbackCount: number }) => void,
  signal?: AbortSignal,
  requestId?: string,
) {
  try {
    const parsedReq = await parseAndValidateTranslationRequest(req);
    if (!parsedReq.ok) {
      return parsedReq.response;
    }
    const { cropPackCrops, cropPackOmitThumbnail } = parsedReq;
    const {
      imageBase64,
      mimeType,
      targetLang = "Thai",
      sourceLang = "auto",
      modelPreference: modelPreferenceWire,
      allowPreview,
      apiKey: userApiKey,
      isRetry = false,
      context,
      policy,
      glossary,
      pronounMatrix,
    } = parsedReq.payload;

    const { effectiveUserApiKey, effectiveGlossary } =
      resolveEffectiveTranslationContext({
        apiKey: userApiKey,
        glossary,
      });

    const parsedPreference = parseModelPreference(modelPreferenceWire);
    if (!parsedPreference) {
      return NextResponse.json({ error: "Invalid translation payload", code: "INVALID_REQUEST" }, { status: 400 });
    }
    const configuredBudget = getConfiguredSessionTokenBudget();
    if (configuredBudget > 0) {
      const budgetCheck = checkSessionTokenBudget(configuredBudget);
      if (budgetCheck.exceeded) {
        return NextResponse.json(
          {
            error: `Session token budget exceeded (${budgetCheck.totalTokens}/${configuredBudget})`,
            code: "SESSION_TOKEN_BUDGET_EXCEEDED",
          },
          { status: 429 },
        );
      }
    }
    if (parsedPreference.engine === "local") {
      if (!imageBase64 || !mimeType) {
        return NextResponse.json({ error: "Missing image data for local engine" }, { status: 400 });
      }
      return handleLocalTranslate({
        imageBase64,
        mimeType,
        targetLang,
        sourceLang,
        isRetry,
        context,
        policy,
        glossary: effectiveGlossary,
        pronounMatrix,
        preference: parsedPreference,
        signal,
      });
    }
    // Cloud branches keep speaking model-id strings.
    const modelPreference = parsedPreference.engine === "gemini" ? parsedPreference.model : "auto";

    // 9router (OpenAI-compatible) path — faster, no NSFW block
    const translateBaseUrl = process.env.SUPERK_TRANSLATE_BASE_URL;
    const translateApiKey = process.env.SUPERK_TRANSLATE_API_KEY;

    // Crop-pack requests need Gemini's multi-image parts; the
    // OpenAI-compatible route accepts a single image, so skip it for them.
    if (translateBaseUrl && translateApiKey && !cropPackCrops) {
      try {
        const openAiResponse = await handleOpenAICompatible({
          imageBase64: imageBase64!,
          mimeType: mimeType!,
          targetLang,
          sourceLang,
          isRetry,
          context,
          policy,
          glossary: effectiveGlossary,
          pronounMatrix,
          translateBaseUrl,
          translateApiKey,
          signal,
        });
        if (openAiResponse.ok) {
          return openAiResponse;
        }
        console.warn(
          "9router translation failed, falling back to direct Gemini API...",
        );
      } catch (err) {
        const safeErr = redactLogText(err instanceof Error ? err.message : String(err));
        console.warn(
          "9router unreachable, falling back to direct Gemini API...",
          safeErr,
        );
      }
    }

    // Fallback: direct Gemini API through the verified fixed router by default
    // (or dynamic catalog router when SUPERK_GEMINI_IMAGE_ROUTER=dynamic).

    const promptText = buildTranslationPrompt({
      targetLang,
      sourceLang,
      isRetry,
      context,
      policy,
      glossary: effectiveGlossary,
      pronounMatrix,
    });

    const payload = {
      systemInstruction: {
        parts: [{ text: TRANSLATION_SYSTEM_INSTRUCTION }],
      },
      contents: [
        {
          parts: cropPackCrops
            ? buildCropPackParts(
                promptText,
                imageBase64 || "",
                mimeType || "image/jpeg",
                cropPackCrops,
                cropPackOmitThumbnail,
              )
            : [
                { text: promptText },
                {
                  inlineData: {
                    mimeType: mimeType || "image/jpeg",
                    data: imageBase64,
                  },
                },
              ],
        },
      ],
      safetySettings: [
        {
          category: "HARM_CATEGORY_SEXUALLY_EXPLICIT",
          threshold: "BLOCK_NONE",
        },
        {
          category: "HARM_CATEGORY_HATE_SPEECH",
          threshold: "BLOCK_NONE",
        },
        {
          category: "HARM_CATEGORY_HARASSMENT",
          threshold: "BLOCK_NONE",
        },
        {
          category: "HARM_CATEGORY_DANGEROUS_CONTENT",
          threshold: "BLOCK_NONE",
        },
      ],
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.2,
        maxOutputTokens: 8192,
      },
    };

    let data: GeminiResponseData;
    let translationMeta: TranslationObservabilityMeta | undefined;
    const useFixedRouter = process.env.SUPERK_GEMINI_IMAGE_ROUTER !== "dynamic";
    const { apiKeys: keyPool, rotationLength } = buildOrderedGeminiKeyPool(
      effectiveUserApiKey,
      process.env.GEMINI_API_KEY,
    );
    const redactKeyPool = (message: string) =>
      [...keyPool]
        .sort((left, right) => right.length - left.length)
        .reduce((acc, key) => acc.replaceAll(key, "[REDACTED]"), message);

    try {
      if (useFixedRouter && keyPool.length === 0) {
        return NextResponse.json({
          error: "Server missing API Key. Please add GEMINI_API_KEY to .env or enter your own in Settings",
          code: "GEMINI_API_KEY_MISSING",
        }, { status: 500 });
      }
      const autoModels = getAutoFallbackImageModels();
      const retryModels = [
        "gemini-3.8-flash",
        "gemini-3.5-flash-lite",
        ...autoModels.filter((m) => m !== "gemini-3.8-flash" && m !== "gemini-3.5-flash-lite"),
      ];
      const models = modelPreference && modelPreference !== "auto"
        ? [modelPreference]
        : isRetry
          ? retryModels
          : autoModels;
      let initialKeyIndex = 0;
      if (useFixedRouter && rotationLength > 0) {
        initialKeyIndex = fixedImageKeyIndex % rotationLength;
        fixedImageKeyIndex = (fixedImageKeyIndex + 1) % rotationLength;
      }
      const result = await dispatchGeminiImage<GeminiResponseData>({
        useFixedRouter,
        keyPool,
        models,
        initialKeyIndex,
        effectiveUserApiKey,
        serverApiKeyRaw: process.env.GEMINI_API_KEY,
        modelPreference,
        isRetry,
        allowPreview: allowPreview === true,
        payload,
        signal,
        onModelSwitch,
        validateFixed: (resp) => validateTranslationResponse(resp, targetLang),
      });
      if (useFixedRouter && rotationLength > 0) {
        fixedImageKeyIndex = (result.keyIndex + 1) % rotationLength;
      }
      data = result.data;
      translationMeta = result.meta;
    } catch (error) {
      if (error instanceof GeminiRequestError) {
        const safeMessage = redactKeyPool(error.message);
        writeServerLog({
          level: error.status >= 500 ? "error" : "warn",
          category: "translate",
          message: `Gemini API error [${error.status}]: ${safeMessage}`,
          details: { requestId, code: error.code, model: error.model, retryable: error.retryable, retryAfterMs: error.retryAfterMs },
        });
        const headers: Record<string, string> = {};
        if ((error.status === 429 || error.status === 503) && error.retryAfterMs && error.retryAfterMs > 0) {
          headers["retry-after"] = String(Math.max(1, Math.ceil(error.retryAfterMs / 1000)));
        }
        return NextResponse.json(
          {
            error: safeMessage,
            code: error.code,
            retryable: error.retryable,
            retryAfterMs: error.retryAfterMs,
            model: error.model,
            meta: error.meta,
          },
          { status: error.status, headers },
        );
      }
      if (error instanceof GeminiRoutingError) {
        const safeMessage = redactKeyPool(error.message);
        writeServerLog({
          level: "warn",
          category: "translate",
          message: `Gemini routing error: ${safeMessage} (code: ${error.code})`,
          details: { requestId, code: error.code, model: error.model, retryAfterMs: error.retryAfterMs },
        });
        const status = geminiRoutingHttpStatus(error);
        const headers: Record<string, string> = {};
        if ((status === 429 || status === 503) && error.retryAfterMs && error.retryAfterMs > 0) {
          headers["retry-after"] = String(Math.max(1, Math.ceil(error.retryAfterMs / 1000)));
        }
        return NextResponse.json(
          {
            error: safeMessage,
            code: error.code,
            retryable: Boolean(error.nextRetryAt),
            retryAfterMs: error.retryAfterMs,
            nextRetryAt: error.nextRetryAt,
            model: error.model,
          },
          { status, headers },
        );
      }
      throw error;
    }

    if (data.promptFeedback?.blockReason) {
      console.error("Prompt blocked by Gemini:", data.promptFeedback);
      writeServerLog({
        level: "warn",
        category: "translate",
        message: `Prompt blocked by Gemini Safety: ${data.promptFeedback.blockReason}`,
        details: { requestId, ...data.promptFeedback },
      });
      return NextResponse.json(
        {
          error: `ภาพนี้ถูกปฏิเสธโดยระบบคัดกรองของ Google (เหตุผล: ${data.promptFeedback.blockReason})`,
          code: "SAFETY_BLOCKED",
        },
        { status: 400 },
      );
    }

    const candidate = data.candidates?.[0];
    if (
      candidate?.finishReason === "SAFETY" ||
      candidate?.finishReason === "PROHIBITED_CONTENT"
    ) {
      writeServerLog({
        level: "warn",
        category: "translate",
        message: `Translation candidate blocked by Safety filter (${candidate.finishReason})`,
        details: { requestId, finishReason: candidate.finishReason },
      });
      return NextResponse.json(
        {
          error: "เนื้อหาถูกแบนโดยระบบ Safety ของ AI",
          code: "SAFETY_BLOCKED",
        },
        { status: 400 },
      );
    }

    const text = candidate?.content?.parts?.[0]?.text;
    if (!text) {
      const safeMeta = {
        candidateCount: data.candidates?.length ?? 0,
        finishReason: candidate?.finishReason,
        blockReason: data.promptFeedback?.blockReason,
      };
      console.error("Gemini returned unexpected format:", safeMeta);
      writeServerLog({
        level: "error",
        category: "translate",
        message: "Gemini returned empty or unexpected format response",
        details: { requestId, ...safeMeta },
      });
      return NextResponse.json(
        { error: "AI ไม่สามารถอ่านข้อความจากภาพนี้ได้ หรือภาพถูกบล็อก" },
        { status: 500 },
      );
    }

    const cleanText = text.replace(/```json/gi, "").replace(/```/g, "").trim();
    const sanitizedText = sanitizeTranslationPayloadJson(cleanText, targetLang);
    const responseMeta: TranslationObservabilityMeta | undefined = translationMeta
      ? {
          ...translationMeta,
          promptVersion: TRANSLATION_PROMPT_VERSION,
          ...(cropPackCrops ? { ladderStep: "crop" as const } : {}),
        }
      : undefined;
    if (responseMeta) {
      recordSessionTokenUsage(responseMeta);
    }
    writeServerLog({
      level: "info",
      category: "translate",
      message: `Page translation succeeded using ${responseMeta?.model || "model"} [ladder: ${responseMeta?.ladderStep || "full"}]`,
      details: {
        requestId,
        model: responseMeta?.model,
        promptVersion: TRANSLATION_PROMPT_VERSION,
        ladderStep: responseMeta?.ladderStep,
        attemptCount: responseMeta?.attemptCount,
        fallbackCount: responseMeta?.fallbackCount,
        elapsedMs: responseMeta?.elapsedMs,
        usageMetadata: responseMeta?.usageMetadata,
      },
    });
    return NextResponse.json({
      text: sanitizedText,
      meta: responseMeta,
    });
  } catch (error) {
    const safeErrorMessage = redactLogText(
      error instanceof Error ? error.message : "Translation server internal error",
    );
    console.error("Translation Error:", safeErrorMessage);
    writeServerLog({
      level: "error",
      category: "translate",
      message: safeErrorMessage,
      details: {
        requestId,
        ...(error instanceof Error ? { stack: redactLogText(error.stack || "") } : {}),
      },
    });
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}
