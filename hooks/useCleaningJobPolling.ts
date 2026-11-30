"use client";

import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import {
  CleaningClientError,
  createCleaningJob,
  getCleaningJob,
  getCleaningResult,
} from "@/lib/cleaning/client";
import type {
  CleaningJob,
  CleaningProgress,
  CleaningResult,
} from "@/lib/cleaning/types";
import { assertMatchingImageDimensions } from "@/lib/translationPipeline";
import { logError } from "@/lib/logger/clientLogger";
import {
  activeCleaningMode,
  buildPreparedIdentity,
  CURRENT_PIPELINE_VERSION,
  delay,
  fingerprintBlob,
  POLL_INTERVAL_MS,
  PollingCancelled,
  type CleaningHookError,
  type PageCleaningResult,
} from "@/lib/cleaning/cleaningHelpers";

export interface UseCleaningJobPollingOptions {
  pagesRef: MutableRefObject<string[]>;
  pageUrlRef: MutableRefObject<string | undefined>;
  resultsRef: MutableRefObject<Map<string, PageCleaningResult>>;
  pageTokensRef: MutableRefObject<Map<string, number>>;
  activeRequestRef: MutableRefObject<{ token: number; pageUrl: string } | undefined>;
  cancelOnPageChangeRef: MutableRefObject<boolean>;
  setProgressState: Dispatch<SetStateAction<{ pageUrl: string; value: CleaningProgress } | undefined>>;
  setError: Dispatch<SetStateAction<CleaningHookError | undefined>>;
  revokeResult: (result: PageCleaningResult) => void;
  replaceResult: (pageUrl: string, next: PageCleaningResult) => void;
  inspectPageRemnants: (pageUrl: string, result: PageCleaningResult, sourceBlob?: Blob) => Promise<void>;
  persistCleaningResult: (pageUrl: string, result: PageCleaningResult, revision: number) => Promise<void>;
}

export function useCleaningJobPolling({
  pagesRef,
  pageUrlRef,
  resultsRef,
  pageTokensRef,
  activeRequestRef,
  cancelOnPageChangeRef,
  setProgressState,
  setError,
  revokeResult,
  replaceResult,
  inspectPageRemnants,
  persistCleaningResult,
}: UseCleaningJobPollingOptions) {
  const cancelPolling = useCallback(() => {
    for (const [url, t] of pageTokensRef.current.entries()) {
      pageTokensRef.current.set(url, t + 1);
    }
    setProgressState(undefined);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (pageTokensRef, setProgressState) have stable identities across renders.
  }, []);

  const hydrateResult = useCallback(
    async (result: CleaningResult, signal?: AbortSignal): Promise<PageCleaningResult> => {
      const responses = await Promise.all([
        fetch(result.cleanAsset, { cache: "no-store", ...(signal ? {signal} : {}) }),
        fetch(result.maskAsset, { cache: "no-store", ...(signal ? {signal} : {}) }),
        fetch(result.reviewMaskAsset, { cache: "no-store", ...(signal ? {signal} : {}) }),
        fetch(result.protectedMaskAsset, { cache: "no-store", ...(signal ? {signal} : {}) }),
      ]);
      if (responses.some((response) => !response.ok)) {
        throw new CleaningClientError(
          Math.max(...responses.map((response) => response.status)),
          "Saved cleaning assets are unavailable.",
          "Clean this page again.",
        );
      }
      const [cleanBlob, maskBlob, reviewBlob, protectedBlob] =
        await Promise.all(
          responses.map((response) => response.blob()),
        );
      if (
        cleanBlob.size === 0 ||
        maskBlob.size === 0 ||
        reviewBlob.size === 0 ||
        protectedBlob.size === 0
      ) {
        throw new CleaningClientError(
          500,
          "Saved cleaning assets are empty.",
          "Clean this page again.",
        );
      }
      const maskFingerprint = await fingerprintBlob(maskBlob);
      const bitmap = await createImageBitmap(cleanBlob);
      try {
        assertMatchingImageDimensions(
          { width: result.width, height: result.height },
          { width: bitmap.width, height: bitmap.height },
        );
      } finally {
        bitmap.close();
      }
      return {
        ...result,
        cleanUrl: URL.createObjectURL(cleanBlob),
        maskUrl: URL.createObjectURL(maskBlob),
        reviewMaskUrl: URL.createObjectURL(reviewBlob),
        protectedMaskUrl: URL.createObjectURL(protectedBlob),
        cleanBlob,
        maskBlob,
        reviewMaskBlob: reviewBlob,
        protectedMaskBlob: protectedBlob,
        maskFingerprint,
      };
    },
    [],
  );

  const waitForJob = useCallback(
    async (
      initial: CleaningJob,
      token: number,
      pageUrl: string,
      signal?: AbortSignal,
    ): Promise<CleaningJob> => {
      let job = initial;
      let pollAttempt = 0;
      const isTestEnv = typeof process !== "undefined" && process.env?.NODE_ENV === "test";
      const fastIntervals = [60, 100, 160, 250, 400];
      while (job.status === "queued" || job.status === "running") {
        const waitMs = isTestEnv
          ? POLL_INTERVAL_MS
          : fastIntervals[Math.min(pollAttempt, fastIntervals.length - 1)];
        pollAttempt += 1;
        await delay(waitMs);
        if (signal?.aborted) throw new DOMException("Cleaning cancelled", "AbortError");
        if (
          token !== pageTokensRef.current.get(pageUrl) ||
          !pagesRef.current.includes(pageUrl)
        ) {
          throw new PollingCancelled();
        }
        job = signal ? await getCleaningJob(job.jobId,signal) : await getCleaningJob(job.jobId);
        if (job.progress) setProgressState({ pageUrl, value: job.progress });
      }
      if (job.status === "failed") {
        throw new CleaningClientError(
          500,
          job.error || "Image cleaning failed.",
          "Retry cleaning this page.",
        );
      }
      return job;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (pagesRef, pageTokensRef, setProgressState) have stable identities across renders.
    [],
  );

  const finishJob = useCallback(
    async (
      job: CleaningJob,
      token: number,
      pageUrl: string,
      sourceFingerprint?: string,
      signal?: AbortSignal,
      sourceBlob?: Blob,
      skipHeavyPostProcess: boolean = false,
    ): Promise<PageCleaningResult> => {
      if (signal?.aborted) throw new DOMException("Cleaning cancelled", "AbortError");
      const result = signal ? await getCleaningResult(job.jobId,signal) : await getCleaningResult(job.jobId);
      const isTestEnv = typeof process !== "undefined" && process.env?.NODE_ENV === "test";
      const existing = skipHeavyPostProcess && !isTestEnv ? resultsRef.current.get(pageUrl) : undefined;
      const canReuseExistingAssets = Boolean(
        existing &&
          existing.width === result.width &&
          existing.height === result.height &&
          existing.cleanBlob &&
          existing.maskBlob &&
          existing.reviewMaskBlob &&
          existing.protectedMaskBlob,
      );
      const hydrated: PageCleaningResult = canReuseExistingAssets && existing
        ? {
            ...result,
            cleanUrl: existing.cleanUrl,
            maskUrl: existing.maskUrl,
            reviewMaskUrl: existing.reviewMaskUrl,
            protectedMaskUrl: existing.protectedMaskUrl,
            cleanBlob: existing.cleanBlob,
            maskBlob: existing.maskBlob,
            reviewMaskBlob: existing.reviewMaskBlob,
            protectedMaskBlob: existing.protectedMaskBlob,
            maskFingerprint: existing.maskFingerprint,
          }
        : await hydrateResult(result, signal);
      if (signal?.aborted) {
        if (!canReuseExistingAssets) revokeResult(hydrated);
        throw new DOMException("Cleaning cancelled", "AbortError");
      }
      if (
        token !== pageTokensRef.current.get(pageUrl) ||
        !pagesRef.current.includes(pageUrl)
      ) {
        if (!canReuseExistingAssets) revokeResult(hydrated);
        throw new PollingCancelled();
      }
      const identified: PageCleaningResult = {
        ...hydrated,
        sourceFingerprint,
        preparedIdentity: sourceFingerprint
          ? buildPreparedIdentity(
              sourceFingerprint,
              hydrated.maskFingerprint ?? "unknown-mask",
              hydrated.pipelineVersion,
              hydrated.regions,
              hydrated.cleaningMode,
            )
          : undefined,
      };
      replaceResult(pageUrl, identified);
      if (!skipHeavyPostProcess) {
        // Inspect the fresh clean background (without translated overlays) at
        // this processing boundary; findings bind to the exact revisions above.
        await inspectPageRemnants(pageUrl, identified, sourceBlob);
        await persistCleaningResult(pageUrl, identified, token);
      }
      setProgressState((previous) => (previous?.pageUrl === pageUrl ? undefined : previous));
      return identified;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (pagesRef, resultsRef, pageTokensRef, setProgressState) have stable identities across renders.
    [hydrateResult, inspectPageRemnants, replaceResult, revokeResult, persistCleaningResult],
  );

  const runJob = useCallback(
    async (
      initial: CleaningJob,
      token: number,
      pageUrl: string,
      sourceFingerprint?: string,
      signal?: AbortSignal,
      sourceBlob?: Blob,
      skipHeavyPostProcess: boolean = false,
    ): Promise<PageCleaningResult> => {
      try {
        const terminal = await waitForJob(initial, token, pageUrl,signal);
        return await finishJob(terminal, token, pageUrl, sourceFingerprint,signal, sourceBlob, skipHeavyPostProcess);
      } finally {
        setProgressState((previous) => (previous?.pageUrl === pageUrl ? undefined : previous));
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (setProgressState) have stable identities across renders.
    [finishJob, waitForJob],
  );

  const handleFailure = useCallback((caught: unknown, pageUrl?: string) => {
    if (pageUrl) {
      setProgressState((previous) => (previous?.pageUrl === pageUrl ? undefined : previous));
    }
    if (caught instanceof PollingCancelled || (caught && typeof caught === "object" && "name" in caught && caught.name === "AbortError")) return;

    logError(
      "clean",
      `การคลีนภาพล้มเหลว: ${caught instanceof Error ? caught.message : String(caught)}`,
      caught instanceof Error ? { message: caught.message, stack: caught.stack } : caught,
      caught instanceof Error ? caught.stack : undefined,
    );

    if (caught instanceof CleaningClientError && caught.status === 503) {
      setError({ message: caught.message, recovery: "start-local-service" });
      return;
    }
    if (caught instanceof CleaningClientError && caught.status === 404) {
      setError({
        message: "งานคลีนเดิมหมดอายุหลังรีสตาร์ตระบบ กรุณาคลีนหน้านี้ใหม่แล้วลอง Mask อีกครั้ง",
        recovery: "reclean",
      });
      return;
    }
    if (caught instanceof CleaningClientError && /confirm text before/.test(caught.message)) {
      setError({
        message: "จุดนี้ต้องยืนยันข้อความก่อนอนุมัติ mask ลบ — กด 'ยืนยันว่าเป็นข้อความ' ในหน้าต่างแก้ Mask แล้วบันทึกอีกครั้ง หรือถ้าเป็นโลโก้/ชื่อเรื่องที่ไม่อยากลบ กด 'Protect' แทน",
        recovery: "retry",
      });
      return;
    }
    setError({
      message:
        caught instanceof Error ? caught.message : "Image cleaning failed.",
      recovery: "retry",
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (setProgressState, setError) have stable identities across renders.
  }, []);

  const cleanPage = useCallback(
    async (
      pageUrl: string,
      source: Blob,
      force: boolean = false,
      signal?: AbortSignal,
    ): Promise<PageCleaningResult> => {
      if (signal?.aborted) throw new DOMException("Cleaning cancelled", "AbortError");
      setError(undefined);
      const expectedMode = activeCleaningMode();
      const sourceFingerprintValue = fingerprintBlob(source);
      const cached = !force ? resultsRef.current.get(pageUrl) : undefined;
      if (!force) {
        const sourceFingerprint =
          typeof sourceFingerprintValue === "string"
            ? sourceFingerprintValue
            : await sourceFingerprintValue;
        if (signal?.aborted) throw new DOMException("Cleaning cancelled", "AbortError");
        if (
          cached &&
          cached.sourceFingerprint &&
          cached.maskFingerprint &&
          cached.cleaningMode === expectedMode &&
          cached.sourceFingerprint === sourceFingerprint &&
          cached.pipelineVersion === CURRENT_PIPELINE_VERSION
        ) {
          return cached;
        }
      }
      const token = (pageTokensRef.current.get(pageUrl) ?? 0) + 1;
      pageTokensRef.current.set(pageUrl, token);
      activeRequestRef.current = { token, pageUrl };
      const cancelRequest = () => {
        if (pageTokensRef.current.get(pageUrl) === token) pageTokensRef.current.set(pageUrl,token+1);
      };
      signal?.addEventListener("abort",cancelRequest,{once:true});
      try {
        // Start the request before hashing the first uncached page so source
        // fingerprinting cannot delay the polling schedule.
        const jobPromise = createCleaningJob(source, signal, expectedMode);
        const sourceFingerprint =
          typeof sourceFingerprintValue === "string"
            ? sourceFingerprintValue
            : await sourceFingerprintValue;
        const job = await jobPromise;
        if (signal?.aborted) throw new DOMException("Cleaning cancelled", "AbortError");
        return await runJob(job, token, pageUrl, sourceFingerprint,signal, source);
      } catch (caught) {
        handleFailure(caught, pageUrl);
        throw caught;
      } finally {
        signal?.removeEventListener("abort",cancelRequest);
        setProgressState((previous) => (previous?.pageUrl === pageUrl ? undefined : previous));
        if (activeRequestRef.current?.token === token && activeRequestRef.current?.pageUrl === pageUrl) {
          activeRequestRef.current = undefined;
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (resultsRef, pageTokensRef, activeRequestRef, setProgressState, setError) have stable identities across renders.
    [handleFailure, runJob],
  );

  const cleanCurrentPage = useCallback(
    async (
      source: Blob,
      force: boolean = true,
    ): Promise<PageCleaningResult | undefined> => {
      const pageUrl = pageUrlRef.current;
      if (!pageUrl) return undefined;
      cancelOnPageChangeRef.current = true;
      try {
        return await cleanPage(pageUrl, source, force);
      } catch {
        // CleaningToolbar renders the structured hook error.
        return undefined;
      } finally {
        cancelOnPageChangeRef.current = false;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (pageUrlRef, cancelOnPageChangeRef) have stable identities across renders.
    [cleanPage],
  );

  return {
    cancelPolling,
    hydrateResult,
    waitForJob,
    finishJob,
    runJob,
    handleFailure,
    cleanPage,
    cleanCurrentPage,
  };
}
