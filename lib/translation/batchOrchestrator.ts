// Batch translate-all orchestration: the whole-book translate loop, prefetch
// pipeline, and worker coordination. Per-page processing lives in
// batchPageProcessor.ts and retry/cancellation actions live in
// batchRetryActions.ts; all state and refs stay in useTranslation and arrive
// via the deps object.

import {
  isDesktopNotificationsOptedIn,
  sendDesktopNotification,
} from "@/lib/translation/runtimeHelpers";
import { loadStoryContextState, shouldUseSequentialBatch } from "@/lib/storyContextStore";
import type { DiagnosticDetail } from "@/lib/translation/diagnostics";
import { TRANSLATION_ABORT_REASON } from "@/lib/translation/requestError";
import type {
  BatchPageFailure,
  TranslateAllSummary,
} from "@/lib/translation/types";
import type { BatchOrchestratorDeps } from "./batchOrchestratorTypes";
import {
  createBatchMetricsRecorder,
  prepareBatchPageSafely,
  processBatchPage,
  type PreparationOutcome,
} from "./batchPageProcessor";
import { useBatchRetryActions } from "./batchRetryActions";

export type { BatchOrchestratorDeps } from "./batchOrchestratorTypes";

export function useBatchTranslationOrchestrator(deps: BatchOrchestratorDeps) {
  const {
    setTranslationResult,
    translationAbortRef,
    translationOperationLockRef,
    translationStopwatchRef,
    cancelTranslateAllRef,
    lastTranslateAllSummaryRef,
    failureGroupSequenceRef,
    isTranslatingAll,
    setIsTranslatingAll,
    setTranslateAllProgress,
    setBatchPerformanceMetrics,
    setBatchFailures,
    setQuotaCooldownByGroup,
    preparePageForTranslation,
    isTranslating,
    clearVisibleTranslation,
    suppressedOverlayPagesRef,
    pages,
    completedPagesRef,
    prefetchCapRef,
    batchParallelPagesRef,
    parallelPages,
  } = deps;

  const handleTranslateAll = async (
    targetIndices?: number[],
    options?: { forceNsfw?: boolean },
  ): Promise<TranslateAllSummary> => {
    if (
      translationOperationLockRef.current ||
      isTranslating ||
      isTranslatingAll
    ) {
      return { cancelled: false, total: 0, succeeded: 0, failed: 0, failedPages: [] };
    }

    translationOperationLockRef.current = true;
    if (
      isDesktopNotificationsOptedIn() &&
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
      recordBatchMetrics = createBatchMetricsRecorder({
        batchStartTime,
        pageDurationsMs,
        failures,
        setBatchPerformanceMetrics,
      });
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

      const prepareSafely = (pageIndex: number): Promise<PreparationOutcome> =>
        prepareBatchPageSafely({
          pageUrl: pages[pageIndex],
          pageIndex,
          signal,
          clearVisibleTranslation,
          preparePageForTranslation,
        });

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
      const requestedParallelPages = Math.max(1, batchParallelPagesRef.current ?? parallelPages ?? 1);
      const PARALLEL_PAGES = shouldUseSequentialBatch(loadStoryContextState())
        ? 1
        : requestedParallelPages;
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

      const processWorker = async (): Promise<void> => {
        while (true) {
          if (cancelTranslateAllRef.current || signal.aborted || quotaAborted) return;
          const position = nextCursor;
          if (position >= indicesToProcess.length) return;
          nextCursor += 1;
          const i = indicesToProcess[position];
          try {
            const pageResult = await processBatchPage({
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
            });
            if (pageResult.succeeded) {
              completedSuccessfully += 1;
            }
            if (pageResult.quotaAborted) {
              quotaFailureMessage = pageResult.quotaFailureMessage ?? null;
              quotaAborted = true;
              return;
            }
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
        return summary;
      }

      const totalElapsedMs = Math.max(0, Date.now() - batchStartTime);
      const totalElapsedSeconds = totalElapsedMs / 1000;
      const totalElapsedLabel = totalElapsedSeconds < 60
        ? `${totalElapsedSeconds.toFixed(1)} วิ`
        : `${Math.floor(totalElapsedSeconds / 60)} นาที ${Math.floor(totalElapsedSeconds % 60)} วิ`;
      const finalResultBase =
        quotaFailureMessage
          ?? (failedPages.length === 0
            ? "แปลเสร็จเรียบร้อยแล้ว"
            : `แปลเสร็จ แต่หน้า ${failedPages.join(", ")} ต้องลองใหม่`);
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
      return summary;
    } finally {
      batchController.abort(TRANSLATION_ABORT_REASON.batchComplete);
      suppressedOverlayPagesRef.current.clear();
      recordBatchMetrics?.(cancelTranslateAllRef.current);
      translationOperationLockRef.current = false;
      setIsTranslatingAll(false);
      setTranslateAllProgress(null);
    }
  };

  const retryActions = useBatchRetryActions(deps);

  return {
    handleTranslateAll,
    ...retryActions,
  };
}
