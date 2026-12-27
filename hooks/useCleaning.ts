"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CleaningProgress } from "@/lib/cleaning/types";
import { LRUMap } from "@/lib/lruMap";
import { RemnantConfirmationStore } from "@/lib/cleaning/remnantReview";
import {
  TextlessRegistrationError,
  findRecoveredRegionId,
  type PageCleaningResult,
  type PageRemnantReview,
  type PageRemnantTextEvidence,
  type CleaningHookError,
  type UseCleaningInput,
} from "@/lib/cleaning/cleaningHelpers";
import { restorePersistedCleaningResults } from "@/lib/cleaning/restorePersistedCleaning";
import {
  useCleaningRemnantManager,
  type ReviewBindingEntry,
} from "@/hooks/useCleaningRemnantManager";
import { useCleaningJobPolling } from "@/hooks/useCleaningJobPolling";
import { useCleaningRegionActions } from "@/hooks/useCleaningRegionActions";

export { TextlessRegistrationError, findRecoveredRegionId };
export type {
  PageCleaningResult,
  PageRemnantReview,
  PageRemnantTextEvidence,
  CleaningHookError,
};

export function useCleaning({ pages, pageIds, currentPage }: UseCleaningInput) {
  const [resultsByPage, setResultsByPage] = useState<
    Map<string, PageCleaningResult>
  >(new Map());
  /** increments whenever results change; lets consumers read resultsRef reactively */
  const [cacheRevision, setCacheRevision] = useState(0);
  const [progressState, setProgressState] = useState<{
    pageUrl: string;
    value: CleaningProgress;
  }>();
  const [error, setError] = useState<CleaningHookError>();
  const [remnantReviews, setRemnantReviews] = useState<Map<string, PageRemnantReview>>(new Map());
  const pageTokensRef = useRef<Map<string, number>>(new Map());
  const remnantReviewsRef = useRef(remnantReviews);
  const textEvidenceRef = useRef(new Map<string, PageRemnantTextEvidence>());
  const reviewBindingsRef = useRef(new Map<string, ReviewBindingEntry>());
  const confirmationsRef = useRef(new RemnantConfirmationStore());
  const humanInspectionsRef = useRef(new LRUMap<string, true>(256));
  const inspectionOriginalsRef = useRef(new LRUMap<string, Blob>(64, { maxWeight: 256 * 1024 * 1024, weightOf: blob => blob.size }));
  const sessionActiveRef = useRef(true);
  const persistenceQueueRef = useRef(new Map<string, Promise<void>>());
  const inspectionTokensRef = useRef<Map<string, number>>(new Map());
  const lastSourceRevisionRef = useRef<Map<string, string>>(new Map());
  const currentPageUrl = pages[currentPage];
  const pageUrlRef = useRef(currentPageUrl);
  const pagesRef = useRef(pages);
  const pageIdsRef = useRef(pageIds);
  const resultsRef = useRef(resultsByPage);
  const restoreStartedRef = useRef(false);
  const regionAliasRef = useRef<Map<string, string>>(new Map());
  const cancelOnPageChangeRef = useRef(false);
  const activeRequestRef = useRef<
    { token: number; pageUrl: string } | undefined
  >(undefined);
  const explicitlyApprovedRemnantPagesRef = useRef<Set<string>>(new Set());
  const cleaningHistoryHoldersRef = useRef<Array<{ snapshots: [PageCleaningResult, PageCleaningResult] | null }>>([]);

  useEffect(() => {
    pagesRef.current = pages;
  }, [pages]);

  useEffect(() => {
    pageIdsRef.current = pageIds;
  }, [pageIds]);

  useEffect(() => {
    resultsRef.current = resultsByPage;
  }, [resultsByPage]);

  useEffect(() => {
    const pageChanged = pageUrlRef.current !== currentPageUrl;
    const oldUrl = pageUrlRef.current;
    pageUrlRef.current = currentPageUrl;
    const activeRequest = activeRequestRef.current;
    if (
      activeRequest &&
      (!pagesRef.current.includes(activeRequest.pageUrl) ||
        (cancelOnPageChangeRef.current && pageChanged))
    ) {
      if (oldUrl) {
        pageTokensRef.current.set(oldUrl, (pageTokensRef.current.get(oldUrl) ?? 0) + 1);
      }
      setProgressState((previous) =>
        previous?.pageUrl === activeRequest.pageUrl ? undefined : previous,
      );
    }
  }, [currentPageUrl, pages]);

  const revokeResult = useCallback((result: PageCleaningResult) => {
    URL.revokeObjectURL(result.cleanUrl);
    URL.revokeObjectURL(result.maskUrl);
    URL.revokeObjectURL(result.reviewMaskUrl);
    URL.revokeObjectURL(result.protectedMaskUrl);
  }, []);

  const replaceResult = useCallback(
    (pageUrl: string, next: PageCleaningResult) => {
      const old = resultsRef.current.get(pageUrl);
      if (old) {
        if (old.cleanUrl !== next.cleanUrl) URL.revokeObjectURL(old.cleanUrl);
        if (old.maskUrl !== next.maskUrl) URL.revokeObjectURL(old.maskUrl);
        if (old.reviewMaskUrl !== next.reviewMaskUrl) URL.revokeObjectURL(old.reviewMaskUrl);
        if (old.protectedMaskUrl !== next.protectedMaskUrl) URL.revokeObjectURL(old.protectedMaskUrl);
      }
      explicitlyApprovedRemnantPagesRef.current.delete(pageUrl);
      const updated = new Map(resultsRef.current);
      updated.set(pageUrl, next);
      resultsRef.current = updated;
      reviewBindingsRef.current.delete(pageUrl);
      const reviews = new Map(remnantReviewsRef.current);
      reviews.delete(pageUrl);
      remnantReviewsRef.current = reviews;
      setRemnantReviews(reviews);
      setResultsByPage(updated);
      setCacheRevision((revision) => revision + 1);
    },
    [],
  );

  const {
    getCurrentRemnantReview,
    inspectPageRemnants,
    setPageRemnantTextEvidence,
    persistCleaningResult,
    registerTextlessCleanResult,
    clearTextlessCleanResult,
    confirmArtworkCandidate,
    unconfirmArtworkCandidate,
    confirmHumanImageInspection,
    confirmAllPageRemnants,
  } = useCleaningRemnantManager({
    pagesRef,
    pageIdsRef,
    resultsRef,
    pageTokensRef,
    remnantReviewsRef,
    textEvidenceRef,
    reviewBindingsRef,
    confirmationsRef,
    humanInspectionsRef,
    inspectionOriginalsRef,
    sessionActiveRef,
    persistenceQueueRef,
    inspectionTokensRef,
    lastSourceRevisionRef,
    explicitlyApprovedRemnantPagesRef,
    setRemnantReviews,
    setResultsByPage,
    setCacheRevision,
    replaceResult,
    revokeResult,
  });

  const {
    cancelPolling,
    hydrateResult,
    runJob,
    handleFailure,
    cleanPage,
    cleanCurrentPage,
  } = useCleaningJobPolling({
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
  });

  const {
    resolveMaskRegion,
    retryRegion,
    cleanupResidues,
  } = useCleaningRegionActions({
    pagesRef,
    pageIdsRef,
    pageUrlRef,
    resultsRef,
    pageTokensRef,
    inspectionTokensRef,
    remnantReviewsRef,
    textEvidenceRef,
    inspectionOriginalsRef,
    sessionActiveRef,
    regionAliasRef,
    cancelOnPageChangeRef,
    activeRequestRef,
    cleaningHistoryHoldersRef,
    setProgressState,
    setError,
    revokeResult,
    replaceResult,
    inspectPageRemnants,
    persistCleaningResult,
    confirmArtworkCandidate,
    cleanPage,
    runJob,
    handleFailure,
  });

  useEffect(() => {
    if (restoreStartedRef.current || pages.length === 0) return;
    restoreStartedRef.current = true;
    let active = true;
    let completed = false;
    void restorePersistedCleaningResults({
      isActive: () => active,
      pagesRef,
      pageIdsRef,
      pageUrlRef,
      resultsRef,
      confirmationsRef,
      humanInspectionsRef,
      replaceResult,
      revokeResult,
      inspectPageRemnants,
      setError,
    }).then((done) => {
      if (done) completed = true;
    });
    return () => {
      active = false;
      if (!completed) restoreStartedRef.current = false;
    };
  }, [hydrateResult, inspectPageRemnants, pages.length, replaceResult, revokeResult]);

  useEffect(() => {
    const retained = new Map<string, PageCleaningResult>();
    let removed = false;
    for (const [pageUrl, result] of resultsRef.current) {
      if (pagesRef.current.includes(pageUrl)) retained.set(pageUrl, result);
      else {
        revokeResult(result);
        removed = true;
      }
    }
    const retainedReviews = new Map(remnantReviewsRef.current);
    for (const pageUrl of inspectionOriginalsRef.current.keys()) {
      if (!pagesRef.current.includes(pageUrl)) {
        inspectionOriginalsRef.current.delete(pageUrl);
        for (const key of humanInspectionsRef.current.keys()) if (key.startsWith(`${pageUrl}:`)) humanInspectionsRef.current.delete(key);
      }
    }
    for (const pageUrl of textEvidenceRef.current.keys()) {
      if (!pagesRef.current.includes(pageUrl)) {
        textEvidenceRef.current.delete(pageUrl);
        inspectionTokensRef.current.set(pageUrl, (inspectionTokensRef.current.get(pageUrl) ?? 0) + 1);
      }
    }
    let reviewRemoved = false;
    for (const pageUrl of retainedReviews.keys()) {
      if (!pagesRef.current.includes(pageUrl)) {
        retainedReviews.delete(pageUrl);
        reviewBindingsRef.current.delete(pageUrl);
        confirmationsRef.current.invalidatePage(pageUrl);
        reviewRemoved = true;
      }
    }
    if (reviewRemoved) {
      remnantReviewsRef.current = retainedReviews;
      setRemnantReviews(retainedReviews);
    }
    if (!removed) return;
    resultsRef.current = retained;
    setResultsByPage(retained);
    setCacheRevision((revision) => revision + 1);
  }, [pages, revokeResult]);

  useEffect(
    () => {
      const pageTokens = pageTokensRef.current;
      sessionActiveRef.current = true;
      return () => {
        sessionActiveRef.current = false;
        for (const [url, t] of pageTokens.entries()) {
          pageTokens.set(url, t + 1);
        }
        for (const result of resultsRef.current.values()) revokeResult(result);
      };
    },
    [revokeResult],
  );

  const currentResult = useMemo(
    () => (currentPageUrl ? resultsByPage.get(currentPageUrl) : undefined),
    [currentPageUrl, resultsByPage],
  );
  const currentRemnantReview = useMemo(
    () => (currentPageUrl ? remnantReviews.get(currentPageUrl) : undefined),
    [currentPageUrl, remnantReviews],
  );
  const progress =
    progressState && progressState.pageUrl === currentPageUrl
      ? progressState.value
      : undefined;

  return {
    cleanPage,
    cleanCurrentPage,
    retryRegion,
    cleanupResidues,
    resolveMaskRegion,
    cancelPolling,
    currentResult,
    currentRemnantReview,
    getCurrentRemnantReview,
    setPageRemnantTextEvidence,
    recheckPageRemnants: async (pageUrl: string) => {
      const result = resultsRef.current.get(pageUrl);
      if (result) await inspectPageRemnants(pageUrl, result);
    },
    registerTextlessCleanResult,
    clearTextlessCleanResult,
    remnantReviews,
    confirmArtworkCandidate,
    unconfirmArtworkCandidate,
    confirmHumanImageInspection,
    confirmAllPageRemnants,
    progress,
    error,
    resultsByPage,
    cacheRevision,
  };
}
