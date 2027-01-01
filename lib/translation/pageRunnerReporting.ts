import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import type { TranslationObservabilityMeta } from "@/lib/translation/requestError";
import { isSilentAbortError } from "@/lib/translation/requestError";
import { needsQualityReview } from "@/lib/translation/qualityReview";
import { classifyTranslationError } from "@/lib/translation/diagnostics";
import { logError, logInfo } from "@/lib/logger/clientLogger";
import type { PageTranslationFailure, PageTranslationSuccess } from "@/lib/translation/types";

export function formatSlicedTranslationBanner(params: {
  coloredBubbles: TranslatedBubble[];
  missingCount: number;
  scriptWarning: string | null;
  fullPageUsed: boolean;
  successCount: number;
  totalSlices?: number;
}): string {
  const { coloredBubbles, missingCount, scriptWarning, fullPageUsed, successCount, totalSlices } = params;
  return (
    scriptWarning ??
    (missingCount > 0
      ? `⚠️ ยังขาดคำแปล ${missingCount} จุด กรุณาตรวจหน้านี้ก่อนส่งออก`
      : coloredBubbles.some(needsQualityReview)
        ? "⚠️ แปลสำเร็จ แต่มีคำแปลที่ต้องตรวจ เปิดแก้ไขข้อความเพื่อเทียบต้นฉบับและดูคำแนะนำ"
        : `✅ แปลสำเร็จ!${fullPageUsed ? " (ทั้งหน้า — ไม่ต้องซอย)" : ` (ได้ ${successCount}/${totalSlices ?? 6} ส่วน)`}`)
  );
}

export function formatStandardTranslationBanner(params: {
  coloredBubbles: TranslatedBubble[];
  missingCount: number;
  scriptWarning: string | null;
  responseMeta?: TranslationObservabilityMeta;
  forceNsfwBypass: boolean;
}): string {
  const { coloredBubbles, missingCount, scriptWarning, responseMeta, forceNsfwBypass } = params;
  if (scriptWarning) return scriptWarning;
  if (missingCount > 0) {
    return `⚠️ ยังขาดคำแปล ${missingCount} จุด กรุณาตรวจหน้านี้ก่อนส่งออก`;
  }
  if (coloredBubbles.some(needsQualityReview)) {
    return "⚠️ แปลสำเร็จ แต่มีคำแปลที่ต้องตรวจ เปิดแก้ไขข้อความเพื่อเทียบต้นฉบับและดูคำแนะนำ";
  }
  if (responseMeta) {
    const elapsedSeconds = Math.max(0, responseMeta.elapsedMs / 1000).toFixed(1);
    const stepLabel = responseMeta.ladderStep || (forceNsfwBypass ? "slice" : "full");
    const tokensText = responseMeta.usageMetadata?.totalTokenCount
      ? ` · ${responseMeta.usageMetadata.totalTokenCount.toLocaleString()} tokens`
      : "";
    const fallbackText =
      responseMeta.fallbackCount > 0
        ? ` · fallback ${responseMeta.fallbackCount} ครั้ง`
        : "";
    return `✅ แปลล่าสุด: ${stepLabel} · ${responseMeta.model}${tokensText} · ${elapsedSeconds} วิ${fallbackText}`;
  }
  return "✅ แปลสำเร็จ! ข้อความถูกวาดทับลงบนภาพแล้ว";
}

export function recordPageTranslationSuccess(params: {
  pageIndex: number;
  pageUrl: string;
  responseMeta?: TranslationObservabilityMeta;
  forceNsfwBypass: boolean;
  lastCropOutcomeRef: MutableRefObject<string | undefined>;
  setPageTranslationSuccesses: Dispatch<SetStateAction<Record<string, PageTranslationSuccess>>>;
  clearPageTranslationFailure: (pageUrl: string) => void;
}): void {
  const {
    pageIndex,
    pageUrl,
    responseMeta,
    forceNsfwBypass,
    lastCropOutcomeRef,
    setPageTranslationSuccesses,
    clearPageTranslationFailure,
  } = params;

  const ladderStep = responseMeta?.ladderStep || (forceNsfwBypass ? "slice" : "full");
  logInfo(
    "translate",
    `แปลหน้า ${pageIndex + 1} สำเร็จ (${responseMeta?.model || "unknown"}, ladder=${ladderStep}${responseMeta?.usageMetadata ? `, tokens=${responseMeta.usageMetadata.totalTokenCount}` : ""})`,
    {
      page: pageIndex + 1,
      model: responseMeta?.model,
      ladderStep,
      usageMetadata: responseMeta?.usageMetadata,
      elapsedMs: responseMeta?.elapsedMs,
    },
  );

  setPageTranslationSuccesses((prev) => ({
    ...prev,
    [pageUrl]: {
      status: "translated",
      model: responseMeta?.model,
      ladderStep,
      cropOutcome: lastCropOutcomeRef.current,
      totalTokens: responseMeta?.usageMetadata?.totalTokenCount,
      elapsedMs: responseMeta?.elapsedMs,
      at: Date.now(),
    },
  }));
  clearPageTranslationFailure(pageUrl);
  if (!forceNsfwBypass) {
    lastCropOutcomeRef.current = undefined;
  }
}

export function recordPageTranslationFailure(params: {
  error: unknown;
  signal?: AbortSignal;
  pageIndex: number;
  pageUrl: string;
  activePageRef: MutableRefObject<string>;
  lastCropOutcomeRef: MutableRefObject<string | undefined>;
  setPageTranslationFailures: Dispatch<SetStateAction<Record<string, PageTranslationFailure>>>;
  setPageTranslationSuccesses: Dispatch<SetStateAction<Record<string, PageTranslationSuccess>>>;
  setTranslationResult: Dispatch<SetStateAction<string | null>>;
}): void {
  const {
    error,
    signal,
    pageIndex,
    pageUrl,
    activePageRef,
    lastCropOutcomeRef,
    setPageTranslationFailures,
    setPageTranslationSuccesses,
    setTranslationResult,
  } = params;

  // Only aborts this app initiated on purpose (user cancel, unmount,
  // quota stop, batch teardown) stay silent. A bare AbortError from
  // the request layer is an unexpected interruption: record it as a
  // page failure so the UI can show what happened (checklist P0-5).
  const silentAbort = isSilentAbortError(error, signal);
  if (!silentAbort) {
    const classified = classifyTranslationError(error);
    const failure: PageTranslationFailure = {
      status: "failed",
      code: classified.code,
      message:
        classified.description ||
        (error instanceof Error ? error.message : String(error)),
      at: Date.now(),
      cropOutcome: lastCropOutcomeRef.current,
    };
    setPageTranslationFailures((prev) => ({
      ...prev,
      [pageUrl]: failure,
    }));
    setPageTranslationSuccesses((prev) => {
      if (!prev[pageUrl]) return prev;
      const next = { ...prev };
      delete next[pageUrl];
      return next;
    });
    logError(
      "translate",
      `แปลหน้า ${pageIndex + 1} ไม่สำเร็จ (${classified.code || "ERROR"}): ${failure.message}`,
      {
        page: pageIndex + 1,
        code: classified.code,
        cropOutcome: lastCropOutcomeRef.current,
      },
    );
  }
  if (activePageRef.current === pageUrl && !silentAbort) {
    setTranslationResult("❌ Error: " + (error instanceof Error ? error.message : String(error)));
  }
}
