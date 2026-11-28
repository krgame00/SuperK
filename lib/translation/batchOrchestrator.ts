// Batch translate-all orchestration: the whole-book translate loop, safe page
// preparation, concurrent retry of failed groups and user cancellation.
// Extracted from useTranslation (God-file split Wave 0 Phase 3); all state
// and refs stay in the hook and arrive via the deps object.

import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { logError } from "@/lib/logger/clientLogger";
import { extendFailureGroupCooldown } from "@/lib/translation/failureGroups";
import { sendDesktopNotification } from "@/lib/translation/runtimeHelpers";
import { classifyTranslationError, type DiagnosticDetail } from "@/lib/translation/diagnostics";
import { CleaningClientError, isCleaningClientError } from "@/lib/cleaning/client";
import {
  DEFAULT_QUOTA_COOLDOWN_MS,
  getTranslationRetryDelay,
  isIntentionalAbortInterruption,
  shouldAutoRetryTranslation,
  isExplicitUserCancelError,
  isUserCancelledError,
  TranslationRequestError,
  TRANSLATION_ABORT_REASON,
} from "@/lib/translation/requestError";
import type { BatchPageFailure, BatchPerformanceMetrics, PreparedTranslationPage, TranslateAllSummary } from "@/lib/translation/types";
import type { GlossaryEntry } from "@/lib/translation/glossary";
import type { PronounRelation } from "@/lib/translation/pronounMatrix";
import type { TranslatedBubble } from "@/lib/overlay/overlayTypes";
import type { ModelPreference } from "@/lib/translation/modelPreference";

export interface BatchOrchestratorDeps {
  setTranslationResult: (message: string | null) => void;
  translationAbortRef: MutableRefObject<AbortController | null>;
  translationOperationLockRef: MutableRefObject<boolean>;
  translationStopwatchRef: MutableRefObject<{
    batchStartedAt: number;
    pageStartedAt: number;
    pageExcludedMs: number;
    pagePausedAt: number | null;
    lastPageDurationMs?: number;
  }>;
  cancelTranslateAllRef: MutableRefObject<boolean>;
  lastTranslateAllSummaryRef: MutableRefObject<TranslateAllSummary | null>;
  handleTranslateAllRef: MutableRefObject<(targetIndices?: number[], options?: { forceNsfw?: boolean }) => Promise<void>>;
  failureGroupSequenceRef: MutableRefObject<number>;
  isTranslatingAll: boolean;
  setIsTranslatingAll: (value: boolean) => void;
  setTranslateAllProgress: Dispatch<SetStateAction<{
    current: number;
    total: number;
    status: "cleaning" | "translating" | "waiting" | "cooldown";
    message: string;
    startTime: number;
    elapsedMs: number;
    pageElapsedMs: number;
    lastPageDurationMs?: number;
    secondaryMessage?: string;
  } | null>>;
  setBatchPerformanceMetrics: (value: BatchPerformanceMetrics | null) => void;
  batchFailures: BatchPageFailure[];
  setBatchFailures: Dispatch<SetStateAction<BatchPageFailure[]>>;
  quotaCooldownByGroup: Record<string, number>;
  setQuotaCooldownByGroup: Dispatch<SetStateAction<Record<string, number>>>;
  preparePageForTranslation: (pageUrl: string, pageIndex: number, signal?: AbortSignal) => Promise<PreparedTranslationPage>;
  performTranslation: (
    preparedPage: PreparedTranslationPage,
    pageUrl: string,
    pageIndex: number,
    forceNsfwBypass?: boolean,
    isAutoRetry?: boolean,
    signal?: AbortSignal,
    requestedTarget?: string,
    skipFullPagePrePass?: boolean,
  ) => Promise<boolean>;
  targetLangRef: MutableRefObject<string>;
  modelPreference: ModelPreference;
  nsfwBypassMode: boolean;
  isTranslating: boolean;
  clearVisibleTranslation: (pageUrl: string, pageIndex: number) => void;
  suppressedOverlayPagesRef: MutableRefObject<Set<string>>;
  pages: string[];
  activeBubbles: TranslatedBubble[];
  isTranslatingAllRef: MutableRefObject<boolean>;
  pagesRef: MutableRefObject<string[]>;
  userApiKey: string;
  allowPreviewModels: boolean;
  glossaryRef: MutableRefObject<GlossaryEntry[]>;
  pronounMatrixRef: MutableRefObject<PronounRelation[]>;
  sfxModeRef: MutableRefObject<"ignore" | "preserve" | "translate">;
  bubbleCacheRef: MutableRefObject<Map<string, TranslatedBubble[]>>;
  setActiveBubbles: Dispatch<SetStateAction<TranslatedBubble[]>>;
  markPageDirty: (pageUrl: string, evictRenderCache?: boolean) => void;
  undoManager: typeof import("@/lib/undoManager").undoManager;
  completedPagesRef: MutableRefObject<Set<string>>;
  inFlightConcurrentPagesRef: MutableRefObject<Set<number>>;
  prefetchCapRef: MutableRefObject<number | undefined>;
  batchParallelPagesRef: MutableRefObject<number>;
  parallelPages?: number;
  userApprovedReviewPagesRef: MutableRefObject<Set<string>>;
  autoProceedOnReview: boolean;
  setReviewFlaggedPages: Dispatch<SetStateAction<Set<string>>>;
}

export function useBatchTranslationOrchestrator(deps: BatchOrchestratorDeps) {
  const {
    setTranslationResult,
    translationAbortRef,
    translationOperationLockRef,
    translationStopwatchRef,
    cancelTranslateAllRef,
    lastTranslateAllSummaryRef,
    handleTranslateAllRef,
    failureGroupSequenceRef,
    isTranslatingAll,
    setIsTranslatingAll,
    setTranslateAllProgress,
    setBatchPerformanceMetrics,
    batchFailures,
    setBatchFailures,
    quotaCooldownByGroup,
    setQuotaCooldownByGroup,
    preparePageForTranslation,
    performTranslation,
    targetLangRef,
    modelPreference,
    nsfwBypassMode,
    isTranslating,
    clearVisibleTranslation,
    suppressedOverlayPagesRef,
    pages,
    completedPagesRef,
    inFlightConcurrentPagesRef,
    prefetchCapRef,
    batchParallelPagesRef,
    parallelPages,
    userApprovedReviewPagesRef,
    autoProceedOnReview,
    setReviewFlaggedPages,
  } = deps;

  const handleTranslateAll = async (
    targetIndices?: number[],
    options?: { forceNsfw?: boolean },
  ): Promise<void> => {
    if (
      translationOperationLockRef.current ||
      isTranslating ||
      isTranslatingAll
    ) return { cancelled: false, total: 0, succeeded: 0, failed: 0, failedPages: [] } as unknown as void;
      translationOperationLockRef.current = true;
      if (
        typeof window !== "undefined" &&
        typeof Notification !== "undefined" &&
        Notification.permission === "default"
      ) {
        try {
          Notification.requestPermission().catch(() => {});
        } catch {
          // Ignore permission prompt errors
        }
      }
      let recordBatchMetrics: ((cancelled: boolean) => void) | undefined;
      const batchController = new AbortController();
      try {
        setIsTranslatingAll(true);
        cancelTranslateAllRef.current = false;
        translationAbortRef.current = batchController;
        const signal = batchController.signal;
        const batchStartTime = Date.now();
        translationStopwatchRef.current = {
          batchStartedAt: batchStartTime,
          pageStartedAt: 0,
          pageExcludedMs: 0,
          pagePausedAt: null,
        };
        setBatchPerformanceMetrics(null);
        const failureOperationId = `batch-${++failureGroupSequenceRef.current}`;
        const failureGroupIdFor = (diagnostic: DiagnosticDetail) =>
          `${failureOperationId}:${diagnostic.code}`;
      const failures: BatchPageFailure[] = [];
      let completedSuccessfully = 0;
      const pageDurationsMs: number[] = [];
      let batchMetricsRecorded = false;
      recordBatchMetrics = (cancelled: boolean) => {
        if (batchMetricsRecorded) return;
        batchMetricsRecorded = true;
        const sorted = [...pageDurationsMs].sort((a, b) => a - b);
        const percentile = (fraction: number) =>
          sorted.length === 0
            ? undefined
            : sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)];
        setBatchPerformanceMetrics({
          recordedAt: Date.now(),
          wallClockMs: Math.max(0, Date.now() - batchStartTime),
          pageDurationsMs: [...pageDurationsMs],
          medianPageMs: percentile(0.5),
          p95PageMs: percentile(0.95),
          completedPages: pageDurationsMs.length,
          failedPages: failures.length,
          cancelled,
        });
        if (typeof localStorage !== "undefined") {
          try {
            localStorage.setItem(
              "superk:batch-performance-metrics",
              JSON.stringify({
                recordedAt: Date.now(),
                wallClockMs: Math.max(0, Date.now() - batchStartTime),
                pageDurationsMs: [...pageDurationsMs],
                medianPageMs: percentile(0.5),
                p95PageMs: percentile(0.95),
                completedPages: pageDurationsMs.length,
                failedPages: failures.length,
                cancelled,
              } satisfies BatchPerformanceMetrics),
            );
          } catch {
            // Metrics are diagnostic and must never affect translation.
          }
        }
      };
      let quotaFailureMessage: string | null = null;

      const isTargetedRetry = Array.isArray(targetIndices) && targetIndices.length > 0;
      const forceNsfwForBatch = options?.forceNsfw === true;
      const candidateIndices = isTargetedRetry
        ? targetIndices.filter((idx) => idx >= 0 && idx < pages.length)
        : pages.map((_, idx) => idx);
      // Snapshot the work set before starting. Already completed pages are not
      // part of this batch, so they cannot inflate the progress frontier.
      const indicesToProcess = isTargetedRetry
        ? candidateIndices
        : candidateIndices.filter((idx) => !completedPagesRef.current.has(pages[idx]));

      if (isTargetedRetry) {
        setBatchFailures((prev) =>
          prev.filter((f) => !targetIndices.includes(f.pageIndex)),
        );
      } else {
        setBatchFailures([]);
        setQuotaCooldownByGroup({});
      }

      const interruptibleDelay = async (ms: number) => {
        if (typeof process !== "undefined" && process.env.NODE_ENV === "test") {
          return;
        }
        const endTime = Date.now() + ms;
        while (Date.now() < endTime) {
          if (cancelTranslateAllRef.current) return;
          await new Promise((r) => setTimeout(r, Math.min(200, ms)));
        }
      };

      type PreparationOutcome =
        | { ok: true; value: PreparedTranslationPage }
        | { ok: false; error: unknown };
      const prepareSafely = async (
        pageIndex: number,
      ): Promise<PreparationOutcome> => {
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
              clearVisibleTranslation(pages[pageIndex], pageIndex);
              preparePageForTranslation(pages[pageIndex], pageIndex, signal).then(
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
      };
      // Continuous local cleaning is the default; retain the explicit opt-out.
      const legacyPerformanceMode =
        typeof window !== "undefined"
        && window.localStorage?.getItem("superk:legacy-performance-mode") === "1";
      const preparationQueue = new Map<number, Promise<PreparationOutcome>>();
      let producerStep = 1;
      let producerRunning = false;
      let producerPage: number | undefined;
      const cleaningProgress = () => producerPage !== undefined
        ? `กำลังคลีนหน้า ${producerPage + 1}/${pages.length} ล่วงหน้า`
        : preparationQueue.size > 0
          ? `เตรียมหน้าเสร็จแล้ว ${preparationQueue.size} หน้า ล่วงหน้า`
          : undefined;
      const publishCleaningProgress = () => {
        if (signal.aborted) return;
        setTranslateAllProgress((previous) => previous
          ? { ...previous, secondaryMessage: cleaningProgress() }
          : previous);
      };
      const pumpPreparationQueue = async () => {
        if (legacyPerformanceMode || producerRunning || signal.aborted) return;
        producerRunning = true;
        try {
          // WP-3.2 1-Step Prefetch Pipeline: ensure at most prefetchCap (default 1) page ahead is prepared
          // concurrently while current page is awaiting translation response.
          const maxAhead = Math.max(1, prefetchCapRef.current ?? 1);
          while (!signal.aborted && preparationQueue.size < maxAhead && producerStep < indicesToProcess.length) {
            const pageIndex = indicesToProcess[producerStep++];
            if (!isTargetedRetry && completedPagesRef.current.has(pages[pageIndex])) continue;
            producerPage = pageIndex;
            const pending = prepareSafely(pageIndex);
            preparationQueue.set(pageIndex, pending);
            publishCleaningProgress();
            await pending;
            if (signal.aborted) return;
            producerPage = undefined;
            publishCleaningProgress();
          }
        } finally {
          producerRunning = false;
        }
      };
      const batchReadyPages = new Set<string>();
      const batchProgressFrontier = () => {
        const firstUnready = indicesToProcess.findIndex(
          (candidate) => !batchReadyPages.has(pages[candidate]),
        );
        return firstUnready === -1 ? indicesToProcess.length : firstUnready + 1;
      };

      // Parallel page workers: each worker pulls the next index and runs the
      // full per-page flow (preparation gates + performTranslation + retries).
      // Concurrency stays small — the server round-robins its key pool, so
      // two workers restore throughput when Gemini latency spikes without
      // multiplying rate pressure.
      const PARALLEL_PAGES = Math.max(1, batchParallelPagesRef.current ?? parallelPages ?? 1);
      let nextCursor = 0;
      let quotaAborted = false;
      const busyPages = new Set<number>();
      const publishParallelProgress = (status: "cleaning" | "translating" | "waiting") => {
        if (signal.aborted) return;
        setTranslateAllProgress({
          current: Math.min(indicesToProcess.length, batchReadyPages.size + busyPages.size),
          total: indicesToProcess.length,
          status,
          message: busyPages.size > 0
            ? `กำลังแปล ${busyPages.size} หน้าพร้อมกัน · เสร็จ ${batchReadyPages.size}/${indicesToProcess.length}`
            : cleaningProgress() ?? `เตรียมหน้าถัดไป…`,
          startTime: batchStartTime,
          elapsedMs: Math.max(0, Date.now() - batchStartTime),
          pageElapsedMs: Math.max(0, Date.now() - batchStartTime),
          secondaryMessage: cleaningProgress(),
        });
      };

      const processOnePage = async (i: number): Promise<void> => {
        const pageUrl = pages[i];

        const pageStartedAt = Date.now();
        let excludedWaitMs = 0;

        busyPages.add(i);
        publishParallelProgress("cleaning");

        let preparedPage: PreparedTranslationPage;
        try {
          const preparation = await (preparationQueue.get(i) ?? prepareSafely(i));
          preparationQueue.delete(i);
          if (signal.aborted) return;
          void pumpPreparationQueue();
          if (!preparation.ok) throw preparation.error;
          preparedPage = preparation.value;
          const isApprovedByUser = userApprovedReviewPagesRef.current.has(pageUrl);
          if (preparedPage.awaitingReview && preparedPage.cleaningMode !== "all-text" && !isTargetedRetry && !isApprovedByUser && !autoProceedOnReview) {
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
          if (signal.aborted || isUserCancelledError(error)) return;
          const isCleanerErr = isCleaningClientError(error);
          const explicitCleaningCode = isCleanerErr
            ? (error.status === 0 || error.status === 502 || error.status === 503 ||
              /timeout|sidecar|8765|เซิร์ฟเวอร์|unavailable/i.test(error.message))
                ? "LOCAL_SIDECAR_OFFLINE"
                : error.status >= 500
                  ? "LOCAL_CLEANER_FAILED"
                  : undefined
            : undefined;
          const diagnostic = classifyTranslationError(
            error,
            isCleanerErr ? error.status : undefined,
            explicitCleaningCode,
          );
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
          return;
        }
        if (cancelTranslateAllRef.current) return;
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
            console.warn(
              `Error on page ${i + 1}, retry ${retries + 1}/2:`,
              errMsg,
            );

            if (!canAutoRetry) {
              const retryHint =
                err instanceof TranslationRequestError &&
                typeof err.retryAfterMs === "number"
                  ? ` · ลองใหม่ได้ในประมาณ ${Math.ceil(err.retryAfterMs / 1000)} วิ`
                  : "";
              const autoHint =
                modelPreference.engine !== "auto"
                  ? " · สามารถเปลี่ยนโมเดลเป็น Auto ได้"
                  : "";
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
              message: err instanceof TranslationRequestError && err.code === "GEMINI_QUOTA"
                ? `รอโควต้า API (${waitSec} วิ)... หน้า ${i + 1}/${pages.length}`
                : `รอลองใหม่ (${waitSec} วิ)... หน้า ${i + 1}/${pages.length}`,
              startTime: batchStartTime,
              elapsedMs: Math.max(0, waitStartedAt - batchStartTime),
              pageElapsedMs: Math.max(0, waitStartedAt - pageStartedAt - excludedWaitMs),
            });
            if (
              err instanceof TranslationRequestError
              && err.code === "GEMINI_QUOTA"
            ) {
              setTranslationResult(
                `API Rate Limit! รอ ${waitSec} วิ... (รอบ ${retries + 1}/2)`,
              );
            } else {
              setTranslationResult(
                `เครือข่ายขัดข้อง รอ ${waitSec} วิเพื่อลองใหม่... (รอบ ${retries + 1}/2)`,
              );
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
          !success
          && !isExplicitUserCancelError(lastTranslationError, signal)
          && !isIntentionalAbortInterruption(lastTranslationError, signal)
          && !cancelTranslateAllRef.current
        ) {
          const errMsg =
            lastTranslationError instanceof Error
              ? lastTranslationError.message
              : "แปลไม่สำเร็จ";
          const errStatus =
            lastTranslationError instanceof TranslationRequestError
              ? lastTranslationError.status
              : undefined;
          const errCode =
            lastTranslationError instanceof TranslationRequestError
              ? lastTranslationError.code
              : undefined;

          const diagnostic = classifyTranslationError(
            lastTranslationError,
            errStatus,
            errCode,
          );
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
              ? { message: lastTranslationError.message, stack: lastTranslationError.stack, status: errStatus, code: errCode }
              : lastTranslationError,
            lastTranslationError instanceof Error ? lastTranslationError.stack : undefined,
          );
          setBatchFailures((prev) => {
            const next = prev.filter((f) => f.pageIndex !== i);
            return [...next, failureItem];
          });
        }

        if (success) {
          completedSuccessfully += 1;
          batchReadyPages.add(pageUrl);
          const durationMs = Math.max(0, Date.now() - pageStartedAt - excludedWaitMs);
          pageDurationsMs.push(durationMs);
          translationStopwatchRef.current.lastPageDurationMs = durationMs;
          translationStopwatchRef.current.pageStartedAt = 0;
          translationStopwatchRef.current.pageExcludedMs = 0;
          translationStopwatchRef.current.pagePausedAt = null;
        }

        if (
          lastTranslationError instanceof TranslationRequestError
          && lastTranslationError.code === "GEMINI_QUOTA"
        ) {
          quotaFailureMessage =
            "❌ โควต้า API เต็ม กรุณารอให้โควต้ารีเซ็ตแล้วลองใหม่";
          quotaAborted = true;
          return;
        }

        busyPages.delete(i);
      };

      const processWorker = async (): Promise<void> => {
        while (true) {
          if (cancelTranslateAllRef.current || signal.aborted || quotaAborted) return;
          const position = nextCursor;
          if (position >= indicesToProcess.length) return;
          nextCursor += 1;
          const i = indicesToProcess[position];
          try {
            await processOnePage(i);
          } finally {
            busyPages.delete(i);
          }
        }
      };

      await Promise.all(
        Array.from(
          { length: Math.min(PARALLEL_PAGES, Math.max(1, indicesToProcess.length)) },
          () => processWorker(),
        ),
      );

      const failedPages = failures.map(({ pageIndex }) => pageIndex + 1);
      if (cancelTranslateAllRef.current) {
        recordBatchMetrics(true);
        setTimeout(() => setTranslationResult(null), 1500);
        const summary: TranslateAllSummary = {
          cancelled: true,
          total: indicesToProcess.length,
          succeeded: completedSuccessfully,
          failed: failures.length,
          failedPages,
        };
        lastTranslateAllSummaryRef.current = summary;
        return summary as unknown as void;
      }

      const totalElapsedMs = Math.max(0, Date.now() - batchStartTime);
      const totalElapsedSeconds = totalElapsedMs / 1000;
      const totalElapsedLabel = totalElapsedSeconds < 60
        ? `${totalElapsedSeconds.toFixed(1)} วิ`
        : `${Math.floor(totalElapsedSeconds / 60)} นาที ${Math.floor(totalElapsedSeconds % 60)} วิ`;
      const finalResultBase =
        quotaFailureMessage
          ?? (failedPages.length === 0
            ? "✅ แปลเสร็จเรียบร้อยแล้ว"
            : `⚠️ แปลเสร็จ แต่หน้า ${failedPages.join(", ")} ต้องลองใหม่`);
      const finalResultText = `${finalResultBase} · ใช้เวลารวม ${totalElapsedLabel}`;
      setTranslationResult(finalResultText);
      recordBatchMetrics(false);
      sendDesktopNotification("SuperK — Manga Translator", finalResultText);
      setTimeout(() => setTranslationResult(null), 4000);
      const summary: TranslateAllSummary = {
        cancelled: false,
        total: indicesToProcess.length,
        succeeded: completedSuccessfully,
        failed: failures.length,
        failedPages,
      };
      lastTranslateAllSummaryRef.current = summary;
      return summary as unknown as void;
    } finally {
      batchController.abort(TRANSLATION_ABORT_REASON.batchComplete);
      suppressedOverlayPagesRef.current.clear();
      recordBatchMetrics?.(cancelTranslateAllRef.current);
      translationOperationLockRef.current = false;
      setIsTranslatingAll(false);
      setTranslateAllProgress(null);
    }
  };

  const prepareSafely = useCallback(async (
    pageIndex: number,
  ): Promise<
    | { ok: true; value: PreparedTranslationPage }
    | { ok: false; error: unknown }
  > => {
    try {
      return {
        ok: true,
        value: await preparePageForTranslation(pages[pageIndex], pageIndex),
      };
    } catch (error) {
      return { ok: false, error };
    }
  }, [pages, preparePageForTranslation]);

  const executeConcurrentRetry = useCallback(async (
    pageIndices: number[],
    failureGroupIdPrefix: string,
    options?: { forceNsfw?: boolean },
  ) => {
    for (const idx of pageIndices) {
      const pUrl = pages[idx];
      if (pUrl) userApprovedReviewPagesRef.current.add(pUrl);
      inFlightConcurrentPagesRef.current.add(idx);
    }
    setBatchFailures((prev) => prev.filter((f) => !pageIndices.includes(f.pageIndex)));

    const forceNsfw = options?.forceNsfw === true || nsfwBypassMode;
    for (const idx of pageIndices) {
      const pUrl = pages[idx];
      if (!pUrl) continue;
      const requestedTarget = targetLangRef.current;
      try {
        const preparation = await prepareSafely(idx);
        if (!preparation.ok) throw preparation.error;
        await performTranslation(
          preparation.value,
          pUrl,
          idx,
          forceNsfw,
          false,
          translationAbortRef.current?.signal,
          requestedTarget,
        );
      } catch (err: unknown) {
        if (
          !isExplicitUserCancelError(err, translationAbortRef.current?.signal)
          && !isIntentionalAbortInterruption(err, translationAbortRef.current?.signal)
        ) {
          const isCleanerErr = isCleaningClientError(err);
          const explicitCleaningCode = isCleanerErr
            ? (err.status === 0 || err.status === 502 || err.status === 503 ||
              /timeout|sidecar|8765|เซิร์ฟเวอร์|unavailable/i.test(err.message))
                ? "LOCAL_SIDECAR_OFFLINE"
                : err.status >= 500
                  ? "LOCAL_CLEANER_FAILED"
                  : undefined
            : undefined;
          const diag = classifyTranslationError(
            err,
            isCleanerErr ? err.status : undefined,
            explicitCleaningCode,
          );
          const failureItem: BatchPageFailure = {
            failureGroupId: `${failureGroupIdPrefix}:${diag.code}`,
            pageIndex: idx,
            pageUrl: pUrl,
            stage: "translation",
            message: err instanceof Error ? err.message : "แปลไม่สำเร็จ",
            diagnostic: diag,
          };
          setBatchFailures((prev) => [...prev.filter((f) => f.pageIndex !== idx), failureItem]);
        }
      } finally {
        inFlightConcurrentPagesRef.current.delete(idx);
      }
    }
  }, [pages, nsfwBypassMode, prepareSafely, performTranslation, inFlightConcurrentPagesRef, setBatchFailures, targetLangRef, translationAbortRef, userApprovedReviewPagesRef]);

  const retryFailedPages = useCallback(async (
    pageNumbers?: number[],
    options?: { forceNsfw?: boolean },
  ) => {
    if (batchFailures.length === 0) return;
    const selected = pageNumbers?.map((page) => page - 1);
    const failedIndices = (selected && selected.length > 0
      ? selected
      : batchFailures.map((f) => f.pageIndex)
    ).filter((index) =>
      batchFailures.some(
        (failure) => failure.pageIndex === index && pages[index] === failure.pageUrl,
      ),
    );
    if (failedIndices.length === 0) return;

    const activeQuotaFailure = batchFailures.find((failure) => {
      if (!failedIndices.includes(failure.pageIndex)) return false;
      if (failure.diagnostic?.code !== "QUOTA_EXHAUSTED") return false;
      return (quotaCooldownByGroup[failure.failureGroupId] ?? 0) > Date.now();
    });
    if (activeQuotaFailure) {
      const expiry = quotaCooldownByGroup[activeQuotaFailure.failureGroupId];
      setTranslationResult(
        `โควต้ายังอยู่ในคูลดาวน์อีก ${Math.ceil((expiry - Date.now()) / 1000)} วิ`,
      );
      return;
    }

    if (isTranslatingAll) {
      await executeConcurrentRetry(failedIndices, "retry", options);
      return;
    }
    await handleTranslateAllRef.current(failedIndices, options);
  }, [batchFailures, pages, quotaCooldownByGroup, isTranslatingAll, executeConcurrentRetry, handleTranslateAllRef, setTranslationResult]);

  const retryFailureGroup = useCallback(async (
    failureGroupId: string,
    options?: { forceNsfw?: boolean },
  ) => {
    const groupFailures = batchFailures.filter(
      (failure) => failure.failureGroupId === failureGroupId,
    );
    if (groupFailures.length === 0) return;

    const cooldownUntil = quotaCooldownByGroup[failureGroupId] ?? 0;
    if (cooldownUntil > Date.now()) {
      setTranslationResult(
        `โควต้ายังอยู่ในคูลดาวน์อีก ${Math.ceil((cooldownUntil - Date.now()) / 1000)} วิ`,
      );
      return;
    }

    const pageIndices = groupFailures
      .filter((failure) => pages[failure.pageIndex] === failure.pageUrl)
      .map((failure) => failure.pageIndex);
    if (pageIndices.length === 0) return;

    setQuotaCooldownByGroup((previous) => {
      if (!(failureGroupId in previous)) return previous;
      const next = { ...previous };
      delete next[failureGroupId];
      return next;
    });
    if (isTranslatingAll) {
      await executeConcurrentRetry(pageIndices, failureGroupId.split(":")[0] || "retry", options);
      return;
    }
    await handleTranslateAllRef.current(pageIndices, options);
  }, [batchFailures, pages, quotaCooldownByGroup, isTranslatingAll, executeConcurrentRetry, handleTranslateAllRef, setQuotaCooldownByGroup, setTranslationResult]);
  const cancelTranslateAll = () => {
    cancelTranslateAllRef.current = true;
    translationAbortRef.current?.abort(TRANSLATION_ABORT_REASON.userCancel);
    setTranslationResult("⏹ กำลังยกเลิก...");
  };


  return {
    handleTranslateAll,
    prepareSafely,
    executeConcurrentRetry,
    retryFailedPages,
    retryFailureGroup,
    cancelTranslateAll,
  };
}
