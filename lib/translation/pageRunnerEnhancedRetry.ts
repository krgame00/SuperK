import type { UseTranslationPageRunnerOptions } from "@/lib/translation/pageRunnerTypes";
import {
  readTranslationResponse,
  type TranslationObservabilityMeta,
} from "@/lib/translation/requestError";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import { parseLLMJSON } from "@/lib/parseLLMJSON";
import { canvasToBase64Async } from "@/lib/translation/canvasEncode";
import { normalizeTargetTranslationPayload } from "@/lib/languagePolicy";
import { waitForImageReady } from "@/lib/translation/runtimeHelpers";
import { readBlobAsBase64 } from "@/lib/translation/imageCompression";
import { logInfo } from "@/lib/logger/clientLogger";

export interface PageRunnerEnhancedRetryOptions {
  activePageRef: UseTranslationPageRunnerOptions["activePageRef"];
  allowPreviewModels: UseTranslationPageRunnerOptions["allowPreviewModels"];
  glossaryRef: UseTranslationPageRunnerOptions["glossaryRef"];
  modelPreference: UseTranslationPageRunnerOptions["modelPreference"];
  pageIndex: number;
  pageUrl: string;
  priorContext: string;
  pronounMatrixRef: UseTranslationPageRunnerOptions["pronounMatrixRef"];
  recognitionUrl: string;
  reportModelSwitch: (event: { model: string; fallbackCount: number }) => void;
  setTranslationResult: UseTranslationPageRunnerOptions["setTranslationResult"];
  sfxModeRef: UseTranslationPageRunnerOptions["sfxModeRef"];
  signal?: AbortSignal;
  sourceLang: UseTranslationPageRunnerOptions["sourceLang"];
  targetLang: string;
  userApiKey: UseTranslationPageRunnerOptions["userApiKey"];
  wantsProgress: boolean;
}

export interface PageRunnerEnhancedRetryResult {
  bubbles: TranslatedBubble[];
  meta?: TranslationObservabilityMeta;
}

export async function retryZeroBubbleEnhancedImage({
  activePageRef,
  allowPreviewModels,
  glossaryRef,
  modelPreference,
  pageIndex,
  pageUrl,
  priorContext,
  pronounMatrixRef,
  recognitionUrl,
  reportModelSwitch,
  setTranslationResult,
  sfxModeRef,
  signal,
  sourceLang,
  targetLang,
  userApiKey,
  wantsProgress,
}: PageRunnerEnhancedRetryOptions): Promise<PageRunnerEnhancedRetryResult> {
  logInfo("translate", `[Auto-Retry] 0 bubbles found for page ${pageIndex + 1}. Retrying with enhanced single image...`);
  if (activePageRef.current === pageUrl) {
    setTranslationResult(
      "⏳ ไม่พบข้อความ! กำลังปรับความคมชัดภาพและ Auto-Retry...",
    );
  }

  const imgEl = await waitForImageReady(recognitionUrl);
  const canvas = document.createElement("canvas");
  canvas.width = imgEl.naturalWidth;
  canvas.height = imgEl.naturalHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Translation failed: enhanced image canvas unavailable.");
  }
  ctx.filter = "contrast(1.35) brightness(1.05)";
  ctx.drawImage(imgEl, 0, 0);
  let enhancedBase64 = "";
  let enhancedMime = "image/jpeg";
  if (typeof navigator === "undefined" || !navigator.userAgent.includes("jsdom")) {
    const enhancedBlob = await new Promise<Blob | null>((resolve) => {
      const timeout = setTimeout(() => resolve(null), 500);
      try {
        canvas.toBlob((b) => {
          clearTimeout(timeout);
          resolve(b);
        }, "image/webp", 0.85);
      } catch {
        clearTimeout(timeout);
        resolve(null);
      }
    });
    if (enhancedBlob && enhancedBlob.type === "image/webp" && enhancedBlob.size > 0) {
      enhancedBase64 = await readBlobAsBase64(enhancedBlob);
      enhancedMime = "image/webp";
    }
  }
  if (!enhancedBase64) {
    enhancedBase64 = await canvasToBase64Async(canvas, "image/jpeg", 0.95);
    enhancedMime = "image/jpeg";
  }
  canvas.width = 0;
  canvas.height = 0;
  if (!enhancedBase64) {
    throw new Error("Translation failed: enhanced image encoding failed.");
  }

  const retryRes = await fetch("/api/translate", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(wantsProgress ? { Accept: "application/x-ndjson" } : {}),
    },
    body: JSON.stringify({
      imageBase64: enhancedBase64,
      mimeType: enhancedMime,
      targetLang,
      sourceLang,
      modelPreference,
      apiKey: userApiKey,
      allowPreview: allowPreviewModels,
      isRetry: true,
      glossary: glossaryRef.current,
      pronounMatrix: pronounMatrixRef.current,
      policy: { sfx: sfxModeRef.current },
      context: priorContext || undefined,
    }),
    signal,
  });
  const retryData = await readTranslationResponse<{
    text: string;
    meta?: TranslationObservabilityMeta;
  }>(retryRes, wantsProgress ? reportModelSwitch : undefined);
  const retryParsed = (retryData.text
    ? parseLLMJSON(retryData.text)
    : retryData) as { bubbles?: unknown[] } | null;
  if (!retryParsed || !Array.isArray(retryParsed.bubbles)) {
    throw new Error("Translation retry response malformed: bubbles array missing.");
  }
  const retryNormalized = normalizeTargetTranslationPayload(
    retryParsed as { bubbles?: unknown[] } & Record<string, unknown>,
    targetLang,
  );
  const retryBubbles: TranslatedBubble[] =
    (retryNormalized as { bubbles?: TranslatedBubble[] }).bubbles ?? [];

  return {
    bubbles: retryBubbles,
    meta: retryData.meta,
  };
}
