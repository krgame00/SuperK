"use client";

import { useCallback, useEffect, useState } from "react";
import {
  collectExportReviewPagesData,
  computePageApprovalRevision,
} from "@/lib/export/exportReviewCollector";
import { missingTranslationSignature, type PageReviewInfo } from "@/lib/export/reviewGate";
import type { BackgroundInspectionResult } from "@/lib/cleaning/backgroundRemnantInspection";
import type { PageTargetIdentity } from "@/lib/translation/pageEligibility";
import type { PageCleaningResult, PageRemnantTextEvidence } from "@/hooks/useCleaning";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import type { WorkspaceExportPage } from "@/lib/export/types";

export interface UseExportReviewGateOptions {
  pages: WorkspaceExportPage[];
  setCurrentPage: (index: number) => void;
  setIsChoosingExport: (value: boolean) => void;
  cleaningResultsByPage: Map<string, PageCleaningResult>;
  bubbleCacheRef: React.MutableRefObject<Map<string, TranslatedBubble[]>>;
  setConfirmedPages: (update: (previous: Set<string>) => Set<string>) => void;
  confirmedPagesRef: React.MutableRefObject<Set<string>>;
  confirmedMissingTranslationsRef: React.MutableRefObject<Map<string, string>>;
  pageTargetCacheRef: React.MutableRefObject<Map<string, PageTargetIdentity>>;
  getPageSourceRevision?: (pageUrl: string) => string | undefined;
  getCurrentRemnantReview?: (
    pageUrl: string,
    evidence: PageRemnantTextEvidence,
  ) => { inspection: BackgroundInspectionResult } | undefined;
  getExpectedRemnantEvidence: (pageUrl: string) => PageRemnantTextEvidence;
  confirmAllPageReviews?: (pageUrl: string) => void;
  confirmAllPageRemnants?: (
    pageUrl: string,
    evidence: PageRemnantTextEvidence,
  ) => void;
  translationCacheRevision: number;
  cleaningCacheRevision: number;
  exportSnapshotRef: React.MutableRefObject<{ pages: WorkspaceExportPage[]; currentPage: number } | null>;
  allowUnreviewedExportRef: React.MutableRefObject<boolean>;
  pendingReviewIndicesRef: React.MutableRefObject<number[] | undefined>;
  explicitlyApprovedExportPagesRef: React.MutableRefObject<Map<string, string>>;
}

export function useExportReviewGate({
  pages,
  setCurrentPage,
  setIsChoosingExport,
  cleaningResultsByPage,
  bubbleCacheRef,
  setConfirmedPages,
  confirmedPagesRef,
  confirmedMissingTranslationsRef,
  pageTargetCacheRef,
  getPageSourceRevision,
  getCurrentRemnantReview,
  getExpectedRemnantEvidence,
  confirmAllPageReviews,
  confirmAllPageRemnants,
  translationCacheRevision,
  cleaningCacheRevision,
  exportSnapshotRef,
  allowUnreviewedExportRef,
  pendingReviewIndicesRef,
  explicitlyApprovedExportPagesRef,
}: UseExportReviewGateOptions) {
  const [unconfirmedReviewPages, setUnconfirmedReviewPages] = useState<PageReviewInfo[] | null>(null);
  const [pendingExportAction, setPendingExportAction] = useState<(() => void) | null>(null);

  const collectExportReviewPages = useCallback(
    (snapshotPages: WorkspaceExportPage[], targetIndices?: number[], allowUnreviewedExport = false) =>
      collectExportReviewPagesData({
        snapshotPages,
        targetIndices,
        allowUnreviewedExport,
        cleaningResultsByPage,
        explicitlyApprovedExportPages: explicitlyApprovedExportPagesRef.current,
        confirmedPages: confirmedPagesRef.current,
        bubbleCache: bubbleCacheRef.current,
        confirmedMissingTranslations: confirmedMissingTranslationsRef.current,
        pageTargetCache: pageTargetCacheRef.current,
        getPageSourceRevision,
        getCurrentRemnantReview,
        getExpectedRemnantEvidence,
      }),
    [
      cleaningResultsByPage,
      getPageSourceRevision,
      confirmedPagesRef,
      bubbleCacheRef,
      confirmedMissingTranslationsRef,
      pageTargetCacheRef,
      getCurrentRemnantReview,
      getExpectedRemnantEvidence,
      explicitlyApprovedExportPagesRef,
    ],
  );

  const substituteExportPageWithOriginal = useCallback(
    (pageUrl: string) => {
      const snapshot = exportSnapshotRef.current;
      if (!snapshot) return;
      snapshot.pages = snapshot.pages.map((page) =>
        page.url === pageUrl ? { ...page, exportSource: "original" as const } : page,
      );
      setUnconfirmedReviewPages(collectExportReviewPages(snapshot.pages, pendingReviewIndicesRef.current));
    },
    [collectExportReviewPages, exportSnapshotRef, pendingReviewIndicesRef],
  );

  const excludeExportPage = useCallback(
    (pageUrl: string) => {
      const snapshot = exportSnapshotRef.current;
      if (!snapshot) return;
      snapshot.pages = snapshot.pages.map((page) =>
        page.url === pageUrl ? { ...page, exportExcluded: true } : page,
      );
      const remainingIndices = pendingReviewIndicesRef.current?.filter(
        (index) => snapshot.pages[index]?.url !== pageUrl,
      );
      setUnconfirmedReviewPages(collectExportReviewPages(snapshot.pages, remainingIndices));
    },
    [collectExportReviewPages, exportSnapshotRef, pendingReviewIndicesRef],
  );

  const recordRevisionBoundApproval = useCallback(
    (pageUrl: string) => {
      const rev = computePageApprovalRevision(pageUrl, {
        cleaningResultsByPage,
        bubbleCache: bubbleCacheRef.current,
        pageTargetCache: pageTargetCacheRef.current,
        getPageSourceRevision,
        getCurrentRemnantReview,
        getExpectedRemnantEvidence,
      });
      explicitlyApprovedExportPagesRef.current.set(pageUrl, rev);
    },
    [
      bubbleCacheRef,
      cleaningResultsByPage,
      explicitlyApprovedExportPagesRef,
      getCurrentRemnantReview,
      getExpectedRemnantEvidence,
      getPageSourceRevision,
      pageTargetCacheRef,
    ],
  );

  const approveExportPageInPlace = useCallback(
    (pageUrl: string) => {
      confirmAllPageReviews?.(pageUrl);
      confirmAllPageRemnants?.(pageUrl, getExpectedRemnantEvidence(pageUrl));
      recordRevisionBoundApproval(pageUrl);
      const missingSig = missingTranslationSignature(
        cleaningResultsByPage?.get?.(pageUrl),
        bubbleCacheRef.current.get(pageUrl),
      );
      confirmedMissingTranslationsRef.current.set(pageUrl, missingSig);
      confirmedPagesRef.current.add(pageUrl);
      setConfirmedPages((prev) => {
        const next = new Set(prev);
        next.add(pageUrl);
        return next;
      });
      const snapshotPages = exportSnapshotRef.current?.pages ?? pages;
      setUnconfirmedReviewPages(collectExportReviewPages(snapshotPages, pendingReviewIndicesRef.current));
    },
    [
      bubbleCacheRef,
      cleaningResultsByPage,
      collectExportReviewPages,
      confirmAllPageRemnants,
      confirmAllPageReviews,
      confirmedMissingTranslationsRef,
      confirmedPagesRef,
      exportSnapshotRef,
      getExpectedRemnantEvidence,
      pages,
      pendingReviewIndicesRef,
      recordRevisionBoundApproval,
      setConfirmedPages,
    ],
  );

  const approveAllExportPagesInPlace = useCallback(() => {
    if (!unconfirmedReviewPages || unconfirmedReviewPages.length === 0) return;
    for (const p of unconfirmedReviewPages) {
      confirmAllPageReviews?.(p.pageUrl);
      confirmAllPageRemnants?.(p.pageUrl, getExpectedRemnantEvidence(p.pageUrl));
      recordRevisionBoundApproval(p.pageUrl);
      const missingSig = missingTranslationSignature(
        cleaningResultsByPage?.get?.(p.pageUrl),
        bubbleCacheRef.current.get(p.pageUrl),
      );
      confirmedMissingTranslationsRef.current.set(p.pageUrl, missingSig);
      confirmedPagesRef.current.add(p.pageUrl);
    }
    setConfirmedPages((prev) => {
      const next = new Set(prev);
      for (const p of unconfirmedReviewPages) {
        next.add(p.pageUrl);
      }
      return next;
    });
    const snapshotPages = exportSnapshotRef.current?.pages ?? pages;
    setUnconfirmedReviewPages(collectExportReviewPages(snapshotPages, pendingReviewIndicesRef.current));
  }, [
    bubbleCacheRef,
    cleaningResultsByPage,
    collectExportReviewPages,
    confirmAllPageRemnants,
    confirmAllPageReviews,
    confirmedMissingTranslationsRef,
    confirmedPagesRef,
    exportSnapshotRef,
    getExpectedRemnantEvidence,
    pages,
    pendingReviewIndicesRef,
    recordRevisionBoundApproval,
    setConfirmedPages,
    unconfirmedReviewPages,
  ]);

  useEffect(() => {
    void translationCacheRevision;
    void cleaningCacheRevision;
    const snapshot = exportSnapshotRef.current;
    if (!snapshot) return;
    setUnconfirmedReviewPages((prev) =>
      prev ? collectExportReviewPages(snapshot.pages, pendingReviewIndicesRef.current) : prev,
    );
  }, [
    translationCacheRevision,
    cleaningCacheRevision,
    collectExportReviewPages,
    exportSnapshotRef,
    pendingReviewIndicesRef,
  ]);

  const handleCancelReview = useCallback(() => {
    setUnconfirmedReviewPages(null);
    setPendingExportAction(null);
    setIsChoosingExport(false);
    allowUnreviewedExportRef.current = false;
    explicitlyApprovedExportPagesRef.current.clear();
    exportSnapshotRef.current = null;
  }, [allowUnreviewedExportRef, explicitlyApprovedExportPagesRef, exportSnapshotRef, setIsChoosingExport]);

  const handleProceedWithHold = useCallback(() => {
    const action = pendingExportAction;
    allowUnreviewedExportRef.current = true;
    setUnconfirmedReviewPages(null);
    setPendingExportAction(null);
    action?.();
  }, [allowUnreviewedExportRef, pendingExportAction]);

  const handleProceedWithExport = useCallback(() => {
    const currentReview = collectExportReviewPages(
      exportSnapshotRef.current?.pages ?? pages,
      pendingReviewIndicesRef.current,
    );
    const shown = new Map(unconfirmedReviewPages?.map((p) => [p.pageUrl, p]) ?? []);
    const hasNewWarning = currentReview.some((p) => {
      const previous = shown.get(p.pageUrl);
      return (
        !previous ||
        previous.missingTranslationSignature !== p.missingTranslationSignature ||
        previous.hasUncertainCleaning !== p.hasUncertainCleaning ||
        previous.hasUncertainTranslation !== p.hasUncertainTranslation ||
        previous.hasHardBlockers !== p.hasHardBlockers ||
        previous.scriptIssueCount !== p.scriptIssueCount ||
        previous.unverifiedReviewCount !== p.unverifiedReviewCount ||
        previous.targetUnconfirmed !== p.targetUnconfirmed ||
        previous.backgroundBlocked !== p.backgroundBlocked
      );
    });
    if (hasNewWarning) {
      setUnconfirmedReviewPages(currentReview);
      return;
    }
    unconfirmedReviewPages?.forEach((p) => {
      confirmAllPageReviews?.(p.pageUrl);
      confirmAllPageRemnants?.(p.pageUrl, getExpectedRemnantEvidence(p.pageUrl));
      recordRevisionBoundApproval(p.pageUrl);
      confirmedMissingTranslationsRef.current.set(p.pageUrl, p.missingTranslationSignature);
      confirmedPagesRef.current.add(p.pageUrl);
    });
    setConfirmedPages((prev) => {
      const next = new Set(prev);
      unconfirmedReviewPages?.forEach((p) => next.add(p.pageUrl));
      return next;
    });
    const action = pendingExportAction;
    setUnconfirmedReviewPages(null);
    setPendingExportAction(null);
    action?.();
  }, [
    collectExportReviewPages,
    pages,
    unconfirmedReviewPages,
    confirmAllPageReviews,
    confirmAllPageRemnants,
    getExpectedRemnantEvidence,
    confirmedMissingTranslationsRef,
    confirmedPagesRef,
    exportSnapshotRef,
    pendingReviewIndicesRef,
    recordRevisionBoundApproval,
    setConfirmedPages,
    pendingExportAction,
  ]);

  const handleNavigateToReviewPage = useCallback(
    (pageIndex: number) => {
      exportSnapshotRef.current = null;
      setIsChoosingExport(false);
      setCurrentPage(pageIndex);
      setUnconfirmedReviewPages(null);
      setPendingExportAction(null);
    },
    [exportSnapshotRef, setCurrentPage, setIsChoosingExport],
  );

  return {
    unconfirmedReviewPages,
    setUnconfirmedReviewPages,
    pendingExportAction,
    setPendingExportAction,
    collectExportReviewPages,
    substituteExportPageWithOriginal,
    excludeExportPage,
    approveExportPageInPlace,
    approveAllExportPagesInPlace,
    handleCancelReview,
    handleProceedWithHold,
    handleProceedWithExport,
    handleNavigateToReviewPage,
  };
}
