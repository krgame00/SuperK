import { NextResponse } from "next/server";
import {
  GeminiRequestError,
  requestOpenAICompatible,
} from "@/lib/server/geminiRequest";
import type { TranslationPolicy } from "@/lib/translationPolicy";
import type { FlexibleGlossaryEntry } from "@/lib/translation/glossary";
import type { PronounRelation } from "@/lib/translation/pronounMatrix";
import { validateLocalBaseUrl } from "@/lib/server/localBaseUrlGuard";
import {
  localErrorBodyFrom,
  localErrorStatus,
  localFailedBody,
  localNotConfiguredBody,
  redactLocalSecrets,
} from "@/lib/server/localEngine";
import { writeServerLog } from "@/lib/logger/serverLogger";
import { sanitizeTranslationPayloadJson } from "@/lib/translation/sanitizer";
import { buildTranslationPrompt } from "@/lib/server/translationPromptAndValidation";

export async function handleOpenAICompatible({
  imageBase64,
  mimeType,
  targetLang,
  sourceLang,
  isRetry,
  context,
  policy,
  glossary,
  pronounMatrix,
  translateBaseUrl,
  translateApiKey,
  signal,
}: {
  imageBase64: string;
  mimeType: string;
  targetLang: string;
  sourceLang: string;
  isRetry: boolean;
  context: string | undefined;
  policy?: Partial<TranslationPolicy>;
  glossary?: FlexibleGlossaryEntry[];
  pronounMatrix?: PronounRelation[];
  translateBaseUrl: string;
  translateApiKey: string;
  signal?: AbortSignal;
}) {
  const promptText = buildTranslationPrompt({
    targetLang,
    sourceLang,
    isRetry,
    context,
    policy,
    glossary,
    pronounMatrix,
  });

  // OpenAI-compatible payload with vision (image_url with data URI)
  const payload = {
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: promptText },
          {
            type: "image_url",
            image_url: {
              url: `data:${mimeType || "image/jpeg"};base64,${imageBase64}`,
            },
          },
        ],
      },
    ],
    max_tokens: 8192,
    temperature: 0.3,
    stream: false,
    response_format: { type: "json_object" },
  };

  // Model: prefer 11asd combo (best of openrouter + gemini), fallback to combo name from env
  const model = process.env.SUPERK_TRANSLATE_MODEL || "11asd";

  try {
    const result = await requestOpenAICompatible<{
      choices: Array<{
        message: {
          content: string;
        };
        finish_reason: string;
      }>;
    }>({
      baseUrl: translateBaseUrl,
      apiKey: translateApiKey,
      model,
      payload,
      attemptTimeoutMs: 60_000,
      totalBudgetMs: 180_000,
      signal,
    });

    const choice = result.data.choices?.[0];
    if (!choice?.message?.content) {
      console.error(
        "9router returned unexpected format:",
        JSON.stringify(result.data, null, 2),
      );
      return NextResponse.json(
        { error: "AI ไม่สามารถอ่านข้อความจากภาพนี้ได้" },
        { status: 500 },
      );
    }

    // Check for safety blocks in OpenAI format
    if (
      choice.finish_reason === "content_filter" ||
      choice.finish_reason === "safety"
    ) {
      writeServerLog({
        level: "warn",
        category: "translate",
        message: `9router content filter triggered (${choice.finish_reason})`,
      });
      return NextResponse.json(
        { error: "เนื้อหาถูกแบนโดยระบบ Safety" },
        { status: 400 },
      );
    }

    const cleanText = choice.message.content
      .replace(/```json/gi, "")
      .replace(/```/g, "")
      .trim();
    const sanitizedText = sanitizeTranslationPayloadJson(cleanText, targetLang);
    return NextResponse.json({ text: sanitizedText });
  } catch (error) {
    if (error instanceof GeminiRequestError) {
      writeServerLog({
        level: error.status >= 500 ? "error" : "warn",
        category: "translate",
        message: `9router API error [${error.status}]: ${error.message}`,
        details: { code: error.code, retryable: error.retryable, retryAfterMs: error.retryAfterMs },
      });
      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
          retryable: error.retryable,
          retryAfterMs: error.retryAfterMs,
        },
        { status: error.status },
      );
    }
    console.error("9router Translation Error:", error);
    writeServerLog({
      level: "error",
      category: "translate",
      message: error instanceof Error ? error.message : "9router internal error",
      details: error instanceof Error ? { stack: error.stack } : error,
    });
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}

export async function handleLocalTranslate({
  imageBase64,
  mimeType,
  targetLang,
  sourceLang,
  isRetry,
  context,
  policy,
  glossary,
  pronounMatrix,
  preference,
  signal,
}: {
  imageBase64: string;
  mimeType: string;
  targetLang: string;
  sourceLang: string;
  isRetry: boolean;
  context: string | undefined;
  policy?: Partial<TranslationPolicy>;
  glossary?: FlexibleGlossaryEntry[];
  pronounMatrix?: PronounRelation[];
  preference: { engine: "local"; baseUrl: string; model: string; apiKey?: string };
  signal?: AbortSignal;
}) {
  if (!preference.baseUrl || !preference.model) {
    return NextResponse.json(localNotConfiguredBody(), { status: 400 });
  }

  const effectiveApiKey = preference.apiKey || "";
  const localSecrets = [effectiveApiKey];
  const validation = await validateLocalBaseUrl(preference.baseUrl);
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

  const promptText = buildTranslationPrompt({
    targetLang,
    sourceLang,
    isRetry,
    context,
    policy,
    glossary,
    pronounMatrix,
  });

  // OpenAI-compatible payload with vision (image_url with data URI)
  const payload = {
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: promptText },
          {
            type: "image_url",
            image_url: {
              url: `data:${mimeType || "image/jpeg"};base64,${imageBase64}`,
            },
          },
        ],
      },
    ],
    max_tokens: 8192,
    temperature: 0.2,
    frequency_penalty: 0.3,
    stream: false,
    response_format: { type: "json_object" },
  };

  try {
    const result = await requestOpenAICompatible<{
      choices: Array<{
        message: {
          content: string;
        };
        finish_reason: string;
      }>;
    }>({
      baseUrl: validation.baseUrl,
      apiKey: effectiveApiKey,
      model: preference.model,
      payload,
      // A cold daemon must load a multi-GB vision model into VRAM before the
      // first token, so the local budget sits far above the 9router's.
      attemptTimeoutMs: 300_000,
      totalBudgetMs: 400_000,
      signal,
      pinnedHostname: validation.hostname,
      resolvedIps: validation.resolvedIps,
    });

    const choice = result.data.choices?.[0];
    if (!choice?.message?.content) {
      return NextResponse.json(
        localFailedBody("the local model returned no usable content"),
        { status: 502 },
      );
    }

    if (
      choice.finish_reason === "content_filter" ||
      choice.finish_reason === "safety"
    ) {
      writeServerLog({
        level: "warn",
        category: "translate",
        message: `Local engine content filter triggered (${choice.finish_reason})`,
      });
      return NextResponse.json(
        { error: "เนื้อหาถูกแบนโดยระบบ Safety", engine: "local" },
        { status: 400 },
      );
    }

    const cleanText = choice.message.content
      .replace(/```json/gi, "")
      .replace(/```/g, "")
      .trim();
    const sanitizedText = sanitizeTranslationPayloadJson(cleanText, targetLang);
    return NextResponse.json({ text: sanitizedText });
  } catch (error) {
    if (error instanceof GeminiRequestError) {
      const safeErrorMessage = redactLocalSecrets(error.message, localSecrets);
      const isMultimodalUnsupported =
        safeErrorMessage.toLowerCase().includes("multimodal data provided") ||
        safeErrorMessage.toLowerCase().includes("does not support multimodal");
      const isTimeout = error.code === "GEMINI_TIMEOUT" || error.status === 504;
      const friendlyDetail = isMultimodalUnsupported
        ? `โมเดล '${preference.model}' เป็นโมเดลข้อความเท่านั้น ไม่สามารถอ่านภาพมังงะได้ กรุณาเลือกโมเดลสายวิชั่น เช่น 'qwen2.5vl:7b' ในหน้าตั้งค่า`
        : isTimeout
          ? `Local Engine (${preference.model}) ใช้เวลาประมวลผลนานเกินกำหนด กรุณาลองใหม่อีกครั้ง`
          : safeErrorMessage;

      writeServerLog({
        level: localErrorStatus(error) >= 500 ? "error" : "warn",
        category: "translate",
        message: `Local engine error [${error.status}]: ${friendlyDetail}`,
        details: { code: error.code, retryable: error.retryable, retryAfterMs: error.retryAfterMs },
      });
      return NextResponse.json(
        isMultimodalUnsupported || isTimeout
          ? {
              ...localErrorBodyFrom(error, localSecrets),
              error: `Local engine ${isTimeout ? "timeout" : "failed"}: ${friendlyDetail}. No cloud fallback was attempted.`,
            }
          : localErrorBodyFrom(error, localSecrets),
        { status: localErrorStatus(error) },
      );
    }
    const safeInternalMessage = redactLocalSecrets(
      error instanceof Error ? error.message : "Local engine internal error",
      localSecrets,
    );
    console.error("Local Translation Error:", safeInternalMessage);
    writeServerLog({
      level: "error",
      category: "translate",
      message: safeInternalMessage,
      details: error instanceof Error && error.stack
        ? { stack: redactLocalSecrets(error.stack, localSecrets) }
        : undefined,
    });
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}
