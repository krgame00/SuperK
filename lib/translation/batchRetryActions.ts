import { useCallback } from "react";
import {
  isExplicitUserCancelError,
  isIntentionalAbortInterruption,
  TRANSLATION_ABORT_REASON,
} from "@/lib/translation/requestError";
import type { BatchPageFailure, PreparedTranslationPage } from "@/lib/translation/types";
import type { BatchOrchestratorDeps } from "./batchOrchestratorTypes";
import { classifyCleaningFailure } from "./batchPageProcessor";

export function useBatchRetryActions(
  deps: Pick<
    BatchOrchestratorDeps,
    | "batchFailures"
    | "cancelTranslateAllRef"
    | "handleTranslateAllRef"
    | "inFlightConcurrentPagesRef"
    | "isTranslatingAll"
    | "nsfwBypassMode"
    | "pages"
    | "performTranslation"
    | "preparePageForTranslation"
    | "quotaCooldownByGroup"
    | "setBatchFailures"
    | "setQuotaCooldownByGroup"
    | "setTranslationResult"
    | "targetLangRef"
    | "translationAbortRef"
    | "userApprovedReviewPagesRef"
  >,
) {
  const {
    batchFailures,
    cancelTranslateAllRef,
    handleTranslateAllRef,
    inFlightConcurrentPagesRef,
    isTranslatingAll,
    nsfwBypassMode,
    pages,
    performTranslation,
    preparePageForTranslation,
    quotaCooldownByGroup,
    setBatchFailures,
    setQuotaCooldownByGroup,
    setTranslationResult,
    targetLangRef,
    translationAbortRef,
    userApprovedReviewPagesRef,
  } = deps;

  const prepareSafely = useCallback(
    async (
      pageIndex: number,
    ): Promise<{ ok: true; value: PreparedTranslationPage } | { ok: false; error: unknown }> => {
      try {
        return {
          ok: true,
          value: await preparePageForTranslation(pages[pageIndex], pageIndex),
        };
      } catch (error) {
        return { ok: false, error };
      }
    },
    [pages, preparePageForTranslation],
  );

  const executeConcurrentRetry = useCallback(
    async (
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
            !isExplicitUserCancelError(err, translationAbortRef.current?.signal) &&
            !isIntentionalAbortInterruption(err, translationAbortRef.current?.signal)
          ) {
            const diag = classifyCleaningFailure(err);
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
    },
    [
      pages,
      nsfwBypassMode,
      prepareSafely,
      performTranslation,
      inFlightConcurrentPagesRef,
      setBatchFailures,
      targetLangRef,
      translationAbortRef,
      userApprovedReviewPagesRef,
    ],
  );

  const retryFailedPages = useCallback(
    async (pageNumbers?: number[], options?: { forceNsfw?: boolean }) => {
      if (batchFailures.length === 0) return;
      const selected = pageNumbers?.map((page) => page - 1);
      const failedIndices = (
        selected && selected.length > 0 ? selected : batchFailures.map((f) => f.pageIndex)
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
    },
    [
      batchFailures,
      pages,
      quotaCooldownByGroup,
      isTranslatingAll,
      executeConcurrentRetry,
      handleTranslateAllRef,
      setTranslationResult,
    ],
  );

  const retryFailureGroup = useCallback(
    async (failureGroupId: string, options?: { forceNsfw?: boolean }) => {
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
    },
    [
      batchFailures,
      pages,
      quotaCooldownByGroup,
      isTranslatingAll,
      executeConcurrentRetry,
      handleTranslateAllRef,
      setQuotaCooldownByGroup,
      setTranslationResult,
    ],
  );

  const cancelTranslateAll = () => {
    cancelTranslateAllRef.current = true;
    translationAbortRef.current?.abort(TRANSLATION_ABORT_REASON.userCancel);
    setTranslationResult("⏹ กำลังยกเลิก...");
  };

  return {
    prepareSafely,
    executeConcurrentRetry,
    retryFailedPages,
    retryFailureGroup,
    cancelTranslateAll,
  };
}
