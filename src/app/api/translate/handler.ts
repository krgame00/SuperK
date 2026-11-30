import { NextResponse } from "next/server";

import {
  GeminiRequestError,
  requestGemini,
} from "@/lib/server/geminiRequest";
import { GeminiRoutingError } from "@/lib/server/geminiCatalog";
import {
  executeGeminiTranslation,
  geminiRoutingHttpStatus,
} from "@/lib/server/geminiTranslationRouter";
import type { TranslationObservabilityMeta } from "@/lib/translation/requestError";
import { FIXED_IMAGE_MODELS } from "@/lib/translation/imageModelChoices";
import { getSyncedExtensionSettings } from "@/src/app/api/extension/settings/handler";
import { requireLocalRequest } from "@/lib/server/localRequest";
import { writeServerLog } from "@/lib/logger/serverLogger";
import { sanitizeTranslationPayloadJson } from "@/lib/translation/sanitizer";
import { parseModelPreference } from "@/lib/translation/modelPreference";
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

export async function POST(req: Request) {
  const denial = requireLocalRequest(req);
  if (denial) return denial;
  if (req.headers.get("accept")?.includes("application/x-ndjson")) {
    return streamTranslationResponse(req);
  }
  // req.signal aborts when the client disconnects — Gemini calls stop too.
  return handleTranslationRequest(req, undefined, req.signal);
}

function streamTranslationResponse(req: Request): Response {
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

    const syncedSettings = getSyncedExtensionSettings();
    const effectiveUserApiKey =
      userApiKey && userApiKey.trim().length > 0
        ? userApiKey
        : syncedSettings.geminiApiKey && syncedSettings.geminiApiKey.trim().length > 0
          ? syncedSettings.geminiApiKey
          : userApiKey;
    const effectiveGlossary =
      glossary && glossary.length > 0
        ? glossary
        : syncedSettings.glossary.length > 0
          ? syncedSettings.glossary
          : glossary;

    const parsedPreference = parseModelPreference(modelPreferenceWire);
    if (!parsedPreference) {
      return NextResponse.json({ error: "Invalid translation payload", code: "INVALID_REQUEST" }, { status: 400 });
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
        console.warn(
          "9router unreachable, falling back to direct Gemini API...",
          err,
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
      },
    };

    let data: GeminiResponseData;
    let translationMeta: TranslationObservabilityMeta | undefined;
    const useFixedRouter = process.env.SUPERK_GEMINI_IMAGE_ROUTER !== "dynamic";
    const parseKeyList = (raw: string | undefined) =>
      typeof raw === "string"
        ? raw.split(/[\s,;]+/).map((key) => key.trim()).filter(Boolean)
        : [];
    const userKeys = Array.from(new Set(parseKeyList(effectiveUserApiKey)));
    const serverKeys = Array.from(new Set(parseKeyList(process.env.GEMINI_API_KEY)));
    const keyPool = Array.from(new Set([...userKeys, ...serverKeys]));
    const rotationLength = userKeys.length > 0 ? userKeys.length : keyPool.length;

    try {
      if (useFixedRouter && keyPool.length === 0) {
        return NextResponse.json({
          error: "Server missing API Key. Please add GEMINI_API_KEY to .env or enter your own in Settings",
          code: "GEMINI_API_KEY_MISSING",
        }, { status: 500 });
      }
      const retryModels = [
        "gemini-3.8-flash",
        "gemini-3.5-flash-lite",
        ...FIXED_IMAGE_MODELS.filter((m) => m !== "gemini-3.8-flash" && m !== "gemini-3.5-flash-lite"),
      ];
      const models = modelPreference && modelPreference !== "auto"
        ? [modelPreference, ...FIXED_IMAGE_MODELS.filter((m) => m !== modelPreference)]
        : isRetry
          ? retryModels
          : [...FIXED_IMAGE_MODELS];
      let initialKeyIndex = 0;
      if (useFixedRouter && rotationLength > 0) {
        initialKeyIndex = fixedImageKeyIndex % rotationLength;
        fixedImageKeyIndex = (fixedImageKeyIndex + 1) % rotationLength;
      }
      const result = useFixedRouter
        ? await requestGemini<GeminiResponseData>({
            apiKeys: keyPool,
            models,
            payload,
            initialKeyIndex,
            attemptTimeoutMs: 28_000,
            totalBudgetMs: 120_000,
            signal,
            onModelSwitch,
            validateResponse: (resp) => validateTranslationResponse(resp, targetLang),
            maxValidationHops: 3,
          })
        : await executeGeminiTranslation<GeminiResponseData>({
        workflow: "image",
        signal,
        userApiKeyRaw: effectiveUserApiKey,
        serverApiKeyRaw: process.env.GEMINI_API_KEY,
        modelPreference: modelPreference || (isRetry ? "gemini-3.5-flash-lite" : "auto"),
        allowPreview: allowPreview === true,
        payload,
        attemptTimeoutMs: 25_000,
        totalBudgetMs: 60_000,
        onModelSwitch,
        validateSuccess: (response) => {
          const res = validateTranslationResponse(response, targetLang);
          return res.valid;
        },
      });
      if (useFixedRouter && rotationLength > 0) {
        fixedImageKeyIndex = (result.keyIndex + 1) % rotationLength;
      }
      data = result.data;
      translationMeta = result.meta;
    } catch (error) {
      if (error instanceof GeminiRequestError) {
        const safeMessage = useFixedRouter
          ? [...keyPool]
              .sort((left, right) => right.length - left.length)
              .reduce((message, key) => message.replaceAll(key, "[REDACTED]"), error.message)
          : error.message;
        writeServerLog({
          level: error.status >= 500 ? "error" : "warn",
          category: "translate",
          message: `Gemini API error [${error.status}]: ${safeMessage}`,
          details: { code: error.code, model: error.model, retryable: error.retryable, retryAfterMs: error.retryAfterMs },
        });
        return NextResponse.json(
          {
            error: safeMessage,
            code: error.code,
            retryable: error.retryable,
            retryAfterMs: error.retryAfterMs,
            model: error.model,
            meta: error.meta,
          },
          { status: error.status },
        );
      }
      if (error instanceof GeminiRoutingError) {
        writeServerLog({
          level: "warn",
          category: "translate",
          message: `Gemini routing error: ${error.message} (code: ${error.code})`,
          details: { code: error.code, model: error.model, retryAfterMs: error.retryAfterMs },
        });
        return NextResponse.json(
          {
            error: error.message,
            code: error.code,
            retryable: Boolean(error.nextRetryAt),
            retryAfterMs: error.retryAfterMs,
            nextRetryAt: error.nextRetryAt,
            model: error.model,
          },
          { status: geminiRoutingHttpStatus(error) },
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
        details: data.promptFeedback,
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
        details: { finishReason: candidate.finishReason },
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
      console.error(
        "Gemini returned unexpected format:",
        JSON.stringify(data, null, 2),
      );
      writeServerLog({
        level: "error",
        category: "translate",
        message: "Gemini returned empty or unexpected format response",
        details: data,
      });
      return NextResponse.json(
        { error: "AI ไม่สามารถอ่านข้อความจากภาพนี้ได้ หรือภาพถูกบล็อก" },
        { status: 500 },
      );
    }

    const cleanText = text.replace(/```json/gi, "").replace(/```/g, "").trim();
    const sanitizedText = sanitizeTranslationPayloadJson(cleanText, targetLang);
    writeServerLog({
      level: "info",
      category: "translate",
      message: `Page translation succeeded using ${translationMeta?.model || "model"} [ladder: ${translationMeta?.ladderStep || "full"}]`,
      details: {
        model: translationMeta?.model,
        ladderStep: translationMeta?.ladderStep,
        attemptCount: translationMeta?.attemptCount,
        fallbackCount: translationMeta?.fallbackCount,
        elapsedMs: translationMeta?.elapsedMs,
        usageMetadata: translationMeta?.usageMetadata,
      },
    });
    return NextResponse.json({
      text: sanitizedText,
      meta:
        cropPackCrops && translationMeta
          ? { ...translationMeta, ladderStep: "crop" as const }
          : translationMeta,
    });
  } catch (error) {
    console.error("Translation Error:", error);
    writeServerLog({
      level: "error",
      category: "translate",
      message: error instanceof Error ? error.message : "Translation server internal error",
      details: error instanceof Error ? { stack: error.stack } : error,
    });
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}
