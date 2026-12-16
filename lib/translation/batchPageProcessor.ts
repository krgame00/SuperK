import { logError } from "@/lib/logger/clientLogger";
import { extendFailureGroupCooldown } from "@/lib/translation/failureGroups";
import { classifyTranslationError, type DiagnosticDetail } from "@/lib/translation/diagnostics";
import { CleaningClientError, isCleaningClientError } from "@/lib/cleaning/client";
import {
  DEFAULT_QUOTA_COOLDOWN_MS,
  getTranslationRetryDelay,
  isExplicitUserCancelError,
  isIntentionalAbortInterruption,
  isUserCancelledError,
  shouldAutoRetryTranslation,
  TRANSLATION_ABORT_REASON,
  TranslationRequestError,
} from "@/lib/translation/requestError";
import type {
  BatchPageFailure,
  BatchPerformanceMetrics,
  PreparedTranslationPage,
} from "@/lib/translation/types";
import type { BatchOrchestratorDeps } from "./batchOrchestratorTypes";

export type PreparationOutcome =
  | { ok: true; value: PreparedTranslationPage }
  | { ok: false; error: unknown };

export function classifyCleaningFailure(error: unknown): DiagnosticDetail {
  const isCleanerErr = isCleaningClientError(error);
  const explicitCleaningCode = isCleanerErr
    ? error.status === 0 ||
      error.status === 502 ||
      error.status === 503 ||
      /timeout|sidecar|8765|เซิร์ฟเวอร์|unavailable/i.test(error.message)
      ? "LOCAL_SIDECAR_OFFLINE"
      : error.status >= 500
        ? "LOCAL_CLEANER_FAILED"
        : undefined
    : undefined;
  return classifyTranslationError(
    error,
    isCleanerErr ? error.status : undefined,
    explicitCleaningCode,
  );
}

export function createBatchMetricsRecorder(input: {
  batchStartTime: number;
  pageDurationsMs: number[];
  failures: BatchPageFailure[];
  setBatchPerformanceMetrics: BatchOrchestratorDeps["setBatchPerformanceMetrics"];
}): (cancelled: boolean) => void {
  const { batchStartTime, pageDurationsMs, failures, setBatchPerformanceMetrics } = input;
  let batchMetricsRecorded = false;
  return (cancelled: boolean) => {
    if (batchMetricsRecorded) return;
    batchMetricsRecorded = true;
    const sorted = [...pageDurationsMs].sort((a, b) => a - b);
    const percentile = (fraction: number) =>
      sorted.length === 0
        ? undefined
        : sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)];
    const metrics: BatchPerformanceMetrics = {
      recordedAt: Date.now(),
      wallClockMs: Math.max(0, Date.now() - batchStartTime),
      pageDurationsMs: [...pageDurationsMs],
      medianPageMs: percentile(0.5),
      p95PageMs: percentile(0.95),
      completedPages: pageDurationsMs.length,
      failedPages: failures.length,
      cancelled,
    };
    setBatchPerformanceMetrics(metrics);
    if (typeof localStorage !== "undefined") {
      try {
        localStorage.setItem("superk:batch-performance-metrics", JSON.stringify(metrics));
      } catch {
        // Metrics are diagnostic and must never affect translation.
      }
    }
  };
}

export async function prepareBatchPageSafely(input: {
  pageUrl: string;
  pageIndex: number;
  signal: AbortSignal;
  clearVisibleTranslation: BatchOrchestratorDeps["clearVisibleTranslation"];
  preparePageForTranslation: BatchOrchestratorDeps["preparePageForTranslation"];
}): Promise<PreparationOutcome> {
  const { pageUrl, pageIndex, signal, clearVisibleTranslation, preparePageForTranslation } = input;
  if (signal.aborted) return { ok: false, error: signal.reason };
  let attempt = 0;
  const maxAttempts = 3;
  while (attempt < maxAttempts) {
    attempt++;
    if (signal.aborted) return { ok: false, error: signal.reason };
    const outcome = await new Promise<PreparationOutcome>((resolve) => {
      const finish = (res: PreparationOutcome) => {
        signal.removeEventListener("abort", onAbort);
        resolve(res);
      };
      const onAbort = () => finish({ ok: false, error: signal.reason });
      signal.addEventListener("abort", onAbort, { once: true });
      try {
        clearVisibleTranslation(pageUrl, pageIndex);
        preparePageForTranslation(pageUrl, pageIndex, signal).then(
          (value) => finish({ ok: true, value }),
          (error) => finish({ ok: false, error }),
        );
      } catch (error) {
        finish({ ok: false, error });
      }
    });
    if (outcome.ok || signal.aborted) return outcome;
    const isServiceUnavailable =
      isCleaningClientError(outcome.error) &&
      (outcome.error.status === 0 || outcome.error.status === 502 || outcome.error.status === 503);
    if (isServiceUnavailable && attempt < maxAttempts && !signal.aborted) {
      await new Promise((r) => setTimeout(r, 1500));
      continue;
    }
    return outcome;
  }
  return { ok: false, error: new Error("Preparation attempts exhausted") };
}

export interface ProcessBatchPageContext {
  pageIndex: number;
  pages: string[];
  indicesToProcess: number[];
  batchStartTime: number;
  batchController: AbortController;
  signal: AbortSignal;
  failureOperationId: string;
  failureGroupIdFor: (diagnostic: DiagnosticDetail) => string;
  failures: BatchPageFailure[];
  pageDurationsMs: number[];
  batchReadyPages: Set<string>;
  busyPages: Set<number>;
  preparationQueue: Map<number, Promise<PreparationOutcome>>;
  prepareSafely: (pageIndex: number) => Promise<PreparationOutcome>;
  pumpPreparationQueue: () => Promise<void>;
  cleaningProgress: () => string | undefined;
  batchProgressFrontier: () => number;
  publishParallelProgress: (status: "cleaning" | "translating" | "waiting") => void;
  interruptibleDelay: (ms: number) => Promise<void>;
  isTargetedRetry: boolean;
  forceNsfwForBatch: boolean;
  deps: Pick<
    BatchOrchestratorDeps,
    | "autoProceedOnReview"
    | "cancelTranslateAllRef"
    | "clearVisibleTranslation"
    | "modelPreference"
    | "nsfwBypassMode"
    | "performTranslation"
    | "setBatchFailures"
    | "setQuotaCooldownByGroup"
    | "setReviewFlaggedPages"
    | "setTranslateAllProgress"
    | "setTranslationResult"
    | "targetLangRef"
    | "translationStopwatchRef"
    | "userApprovedReviewPagesRef"
  >;
}

export interface ProcessBatchPageResult {
  succeeded: boolean;
  quotaAborted: boolean;
  quotaFailureMessage?: string;
}

export async function processBatchPage(
  ctx: ProcessBatchPageContext,
): Promise<ProcessBatchPageResult> {
  const {
    pageIndex: i,
    pages,
    indicesToProcess,
    batchStartTime,
    batchController,
    signal,
    failureOperationId,
    failureGroupIdFor,
    failures,
    pageDurationsMs,
    batchReadyPages,
    busyPages,
    preparationQueue,
    prepareSafely,
    pumpPreparationQueue,
    cleaningProgress,
    batchProgressFrontier,
    publishParallelProgress,
    interruptibleDelay,
    isTargetedRetry,
    forceNsfwForBatch,
    deps,
  } = ctx;

  const {
    autoProceedOnReview,
    cancelTranslateAllRef,
    clearVisibleTranslation,
    modelPreference,
    nsfwBypassMode,
    performTranslation,
    setBatchFailures,
    setQuotaCooldownByGroup,
    setReviewFlaggedPages,
    setTranslateAllProgress,
    setTranslationResult,
    targetLangRef,
    translationStopwatchRef,
    userApprovedReviewPagesRef,
  } = deps;

  const pageUrl = pages[i];
  const pageStartedAt = Date.now();
  let excludedWaitMs = 0;

  busyPages.add(i);
  publishParallelProgress("cleaning");

  let preparedPage: PreparedTranslationPage;
  try {
    const preparation = await (preparationQueue.get(i) ?? prepareSafely(i));
    preparationQueue.delete(i);
    if (signal.aborted) return { succeeded: false, quotaAborted: false };
    void pumpPreparationQueue();
    if (!preparation.ok) throw preparation.error;
    preparedPage = preparation.value;
    const isApprovedByUser = userApprovedReviewPagesRef.current.has(pageUrl);
    if (
      preparedPage.awaitingReview &&
      preparedPage.cleaningMode !== "all-text" &&
      !isTargetedRetry &&
      !isApprovedByUser &&
      !autoProceedOnReview
    ) {
      throw new CleaningClientError(
        422,
        "Page awaiting review after local cleaning verification.",
        "Review or explicitly retry this page before translation.",
      );
    }
    if (preparedPage.awaitingReview) {
      setReviewFlaggedPages((prev) => new Set(prev).add(pageUrl));
    }
  } catch (error) {
    busyPages.delete(i);
    if (signal.aborted || isUserCancelledError(error)) {
      return { succeeded: false, quotaAborted: false };
    }
    const diagnostic = classifyCleaningFailure(error);
    const failureItem: BatchPageFailure = {
      failureGroupId: failureGroupIdFor(diagnostic),
      pageIndex: i,
      pageUrl,
      stage: "cleaning",
      message: error instanceof Error ? error.message : "คลีนไม่สำเร็จ",
      diagnostic,
    };
    failures.push(failureItem);
    setBatchFailures((prev) => {
      const next = prev.filter((f) => f.pageIndex !== i);
      return [...next, failureItem];
    });
    return { succeeded: false, quotaAborted: false };
  }

  if (cancelTranslateAllRef.current) return { succeeded: false, quotaAborted: false };
  clearVisibleTranslation(pageUrl, i);
  publishParallelProgress("translating");

  let success = false;
  let retries = 0;
  const forceNsfw = forceNsfwForBatch;
  let lastTranslationError: unknown;
  const requestedTarget = targetLangRef.current;

  while (!success && retries < 2 && !cancelTranslateAllRef.current) {
    try {
      setTranslateAllProgress({
        current: batchProgressFrontier(),
        total: indicesToProcess.length,
        status: "translating",
        message: `กำลังแปลหน้า ${i + 1}/${pages.length}`,
        startTime: batchStartTime,
        elapsedMs: Math.max(0, Date.now() - batchStartTime),
        pageElapsedMs: Math.max(0, Date.now() - pageStartedAt - excludedWaitMs),
        secondaryMessage: cleaningProgress(),
      });
      if (nsfwBypassMode || forceNsfw) {
        setTranslationResult(
          `กำลังหั่นภาพเป็น 6 ส่วน (หน้า ${i + 1}) - รอบ ${retries + 1}/2`,
        );
      } else if (modelPreference.engine === "local") {
        setTranslationResult(
          `กำลังแปลหน้า ${i + 1}/${pages.length} ด้วยโมเดลโลคอล ${modelPreference.model || "Ollama"} (รอบ ${retries + 1}/2, อาจใช้เวลา 30-90 วินาที)...`,
        );
      } else {
        setTranslationResult(
          `กำลังประมวลผลด้วย AI (หน้า ${i + 1}) - รอบ ${retries + 1}/2`,
        );
      }

      success = await performTranslation(
        preparedPage,
        pageUrl,
        i,
        forceNsfw,
        false,
        signal,
        requestedTarget,
      );

      if (!success) throw new Error("Translation failed");
    } catch (err: unknown) {
      lastTranslationError = err;
      // User cancellation must not count as a page failure nor retry.
      if (isUserCancelledError(err)) break;
      const errMsg = err instanceof Error ? err.message : String(err);
      const isQuotaError =
        err instanceof TranslationRequestError &&
        (err.code === "GEMINI_QUOTA" || err.category === "quota");
      if (isQuotaError) {
        batchController.abort(TRANSLATION_ABORT_REASON.quota);
        const cooldownMs = err.retryAfterMs ?? DEFAULT_QUOTA_COOLDOWN_MS;
        const quotaGroupId = `${failureOperationId}:QUOTA_EXHAUSTED`;
        const nextExpiry = Date.now() + cooldownMs;
        setQuotaCooldownByGroup((previous) =>
          extendFailureGroupCooldown(previous, quotaGroupId, nextExpiry),
        );
        setTranslationResult("โควต้าเต็มชั่วคราว กรุณารอคูลดาวน์แล้วกดลองใหม่");
        break;
      }
      const canAutoRetry = shouldAutoRetryTranslation(err, retries);
      console.warn(`Error on page ${i + 1}, retry ${retries + 1}/2:`, errMsg);

      if (!canAutoRetry) {
        const retryHint =
          err instanceof TranslationRequestError && typeof err.retryAfterMs === "number"
            ? ` · ลองใหม่ได้ในประมาณ ${Math.ceil(err.retryAfterMs / 1000)} วิ`
            : "";
        const autoHint =
          modelPreference.engine !== "auto" ? " · สามารถเปลี่ยนโมเดลเป็น Auto ได้" : "";
        setTranslationResult(`แปลไม่สำเร็จ: ${errMsg}${retryHint}${autoHint}`);
        break;
      }

      const retryDelay = getTranslationRetryDelay(err, retries) ?? 2_000;
      const waitSec = Math.round(retryDelay / 1000);
      const waitStartedAt = Date.now();
      translationStopwatchRef.current.pagePausedAt = waitStartedAt;
      setTranslateAllProgress({
        current: batchProgressFrontier(),
        total: indicesToProcess.length,
        status: "waiting",
        message:
          err instanceof TranslationRequestError && err.code === "GEMINI_QUOTA"
            ? `รอโควต้า API (${waitSec} วิ)... หน้า ${i + 1}/${pages.length}`
            : `รอลองใหม่ (${waitSec} วิ)... หน้า ${i + 1}/${pages.length}`,
        startTime: batchStartTime,
        elapsedMs: Math.max(0, waitStartedAt - batchStartTime),
        pageElapsedMs: Math.max(0, waitStartedAt - pageStartedAt - excludedWaitMs),
      });
      if (err instanceof TranslationRequestError && err.code === "GEMINI_QUOTA") {
        setTranslationResult(`API Rate Limit! รอ ${waitSec} วิ... (รอบ ${retries + 1}/2)`);
      } else {
        setTranslationResult(`เครือข่ายขัดข้อง รอ ${waitSec} วิเพื่อลองใหม่... (รอบ ${retries + 1}/2)`);
      }
      await interruptibleDelay(retryDelay);
      const waitedMs = Date.now() - waitStartedAt;
      excludedWaitMs += waitedMs;
      translationStopwatchRef.current.pageExcludedMs = excludedWaitMs;
      translationStopwatchRef.current.pagePausedAt = null;
      retries++;
    }
  }

  if (
    !success &&
    !isExplicitUserCancelError(lastTranslationError, signal) &&
    !isIntentionalAbortInterruption(lastTranslationError, signal) &&
    !cancelTranslateAllRef.current
  ) {
    const errMsg =
      lastTranslationError instanceof Error ? lastTranslationError.message : "แปลไม่สำเร็จ";
    const errStatus =
      lastTranslationError instanceof TranslationRequestError
        ? lastTranslationError.status
        : undefined;
    const errCode =
      lastTranslationError instanceof TranslationRequestError
        ? lastTranslationError.code
        : undefined;

    const diagnostic = classifyTranslationError(lastTranslationError, errStatus, errCode);
    const failureItem: BatchPageFailure = {
      failureGroupId: failureGroupIdFor(diagnostic),
      pageIndex: i,
      pageUrl,
      stage: "translation",
      message: errMsg,
      diagnostic,
    };
    failures.push(failureItem);
    logError(
      "translate",
      `แปลหน้า ${i + 1}/${pages.length} ไม่สำเร็จ (ชุดงาน): ${errMsg}`,
      lastTranslationError instanceof Error
        ? {
            message: lastTranslationError.message,
            stack: lastTranslationError.stack,
            status: errStatus,
            code: errCode,
          }
        : lastTranslationError,
      lastTranslationError instanceof Error ? lastTranslationError.stack : undefined,
    );
    setBatchFailures((prev) => {
      const next = prev.filter((f) => f.pageIndex !== i);
      return [...next, failureItem];
    });
  }

  if (success) {
    batchReadyPages.add(pageUrl);
    const durationMs = Math.max(0, Date.now() - pageStartedAt - excludedWaitMs);
    pageDurationsMs.push(durationMs);
    translationStopwatchRef.current.lastPageDurationMs = durationMs;
    translationStopwatchRef.current.pageStartedAt = 0;
    translationStopwatchRef.current.pageExcludedMs = 0;
    translationStopwatchRef.current.pagePausedAt = null;
  }

  if (
    lastTranslationError instanceof TranslationRequestError &&
    lastTranslationError.code === "GEMINI_QUOTA"
  ) {
    return {
      succeeded: success,
      quotaAborted: true,
      quotaFailureMessage: "❌ โควต้า API เต็ม กรุณารอให้โควต้ารีเซ็ตแล้วลองใหม่",
    };
  }

  busyPages.delete(i);
  return { succeeded: success, quotaAborted: false };
}
