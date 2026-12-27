"use client";

import {
  useState,
  useRef,
  useEffect,
  useCallback,
} from "react";
import { getWorkspaceSetting, hasStoredWorkspaceSetting, setWorkspaceSetting } from "@/lib/state/workspaceSettingsStore";
import {
  normalizeExportImageFormat,
  type ExportImageFormat,
} from "@/lib/export/pageSource";
import type { BackgroundInspectionResult } from "@/lib/cleaning/backgroundRemnantInspection";
import type { PageTargetIdentity } from "@/lib/translation/pageEligibility";
import type { PageCleaningResult, PageRemnantTextEvidence } from "@/hooks/useCleaning";
import type { WorkspaceLayer } from "@/components/cleaning/CleaningToolbar";
import type { TranslatedBubble, OverlayTextStyle } from "@/lib/translationOverlay";
import type { WorkspaceExportPage } from "@/lib/export/types";
import { useExportReadabilityReport } from "@/hooks/useExportReadabilityReport";
import { useExportReviewGate } from "@/hooks/useExportReviewGate";
import { useExportExecution } from "@/hooks/useExportExecution";

export type { WorkspaceExportPage };

export interface UseExportOrchestratorOptions {
  pages: WorkspaceExportPage[];
  currentPage: number;
  setCurrentPage: (index: number) => void;
  workspaceLayer: WorkspaceLayer;
  setWorkspaceLayer: (layer: WorkspaceLayer) => void;
  setViewLayout: (layout: "single" | "scroll") => void;

  cleaningResultsByPage: Map<string, PageCleaningResult>;
  bubbleCacheRef: React.MutableRefObject<Map<string, TranslatedBubble[]>>;
  textStyleRef: React.MutableRefObject<OverlayTextStyle | undefined>;

  confirmedPages: Set<string>;
  setConfirmedPages: (update: (previous: Set<string>) => Set<string>) => void;
  confirmedPagesRef: React.MutableRefObject<Set<string>>;
  confirmedMissingTranslationsRef: React.MutableRefObject<Map<string, string>>;
  pageTargetCacheRef: React.MutableRefObject<Map<string, PageTargetIdentity>>;

  getPageTargetLanguage: (pageUrl: string) => string | undefined;
  getPageSourceRevision?: (pageUrl: string) => string | undefined;
  getPageSignature?: (pageUrl: string) => string;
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

  inspectTranslatedPages: () => {
    pageIndex: number;
    total: number;
    contaminated: number;
    invalidBoxes: number;
  }[];
  setTranslationResult: (msg: string | null) => void;

  translationCacheRevision: number;
  cleaningCacheRevision: number;

  translatedImageCacheRef: React.MutableRefObject<Map<string, string>>;
  dirtyExportPagesRef: React.MutableRefObject<Set<string>>;

  exportSnapshotRef?: React.MutableRefObject<{ pages: WorkspaceExportPage[]; currentPage: number } | null>;
  allowUnreviewedExportRef?: React.MutableRefObject<boolean>;
  pendingReviewIndicesRef?: React.MutableRefObject<number[] | undefined>;
  explicitlyApprovedExportPagesRef?: React.MutableRefObject<Set<string>>;
}

function resetExportSnapshotRef(
  ref: React.MutableRefObject<{ pages: WorkspaceExportPage[]; currentPage: number } | null>,
): void {
  ref.current = null;
}

export function useExportOrchestrator({
  pages,
  currentPage,
  setCurrentPage,
  workspaceLayer,
  setWorkspaceLayer,
  setViewLayout,
  cleaningResultsByPage,
  bubbleCacheRef,
  textStyleRef,
  setConfirmedPages,
  confirmedPagesRef,
  confirmedMissingTranslationsRef,
  pageTargetCacheRef,
  getPageTargetLanguage,
  getPageSourceRevision,
  getPageSignature,
  getCurrentRemnantReview,
  getExpectedRemnantEvidence,
  confirmAllPageReviews,
  confirmAllPageRemnants,
  inspectTranslatedPages,
  setTranslationResult,
  translationCacheRevision,
  cleaningCacheRevision,
  translatedImageCacheRef,
  dirtyExportPagesRef,
  exportSnapshotRef: externalExportSnapshotRef,
  allowUnreviewedExportRef: externalAllowUnreviewedExportRef,
  pendingReviewIndicesRef: externalPendingReviewIndicesRef,
  explicitlyApprovedExportPagesRef: externalExplicitlyApprovedExportPagesRef,
}: UseExportOrchestratorOptions) {
  const [isChoosingExport, setIsChoosingExport] = useState(false);
  const [isZipping, setIsZipping] = useState(false);

  const internalPendingReviewIndicesRef = useRef<number[] | undefined>(undefined);
  const pendingReviewIndicesRef = externalPendingReviewIndicesRef ?? internalPendingReviewIndicesRef;

  const internalExportSnapshotRef = useRef<{ pages: WorkspaceExportPage[]; currentPage: number } | null>(null);
  const exportSnapshotRef = externalExportSnapshotRef ?? internalExportSnapshotRef;
  const clearExportSnapshot = useCallback(() => {
    resetExportSnapshotRef(exportSnapshotRef);
  }, [exportSnapshotRef]);

  const internalAllowUnreviewedExportRef = useRef(false);
  const allowUnreviewedExportRef = externalAllowUnreviewedExportRef ?? internalAllowUnreviewedExportRef;

  const internalExplicitlyApprovedExportPagesRef = useRef<Set<string>>(new Set());
  const explicitlyApprovedExportPagesRef = externalExplicitlyApprovedExportPagesRef ?? internalExplicitlyApprovedExportPagesRef;

  const [exportImageFormat, setExportImageFormatState] = useState<ExportImageFormat>("jpg");
  const exportImageFormatRef = useRef<ExportImageFormat>("jpg");
  const exportFormatExplicitRef = useRef(false);

  useEffect(() => {
    if (hasStoredWorkspaceSetting("exportImageFormat")) {
      const saved = getWorkspaceSetting("exportImageFormat");
      setExportImageFormatState(saved);
      exportImageFormatRef.current = saved;
    }
  }, []);

  const setExportImageFormat = useCallback((nextFormat: ExportImageFormat) => {
    const normalized = normalizeExportImageFormat(nextFormat);
    exportFormatExplicitRef.current = true;
    exportImageFormatRef.current = normalized;
    setExportImageFormatState(normalized);
    setWorkspaceSetting("exportImageFormat", normalized);
  }, []);

  const {
    isExportReportOpen,
    setIsExportReportOpen,
    exportReportRows,
    setExportReportRows,
    pendingReadabilityExport,
    setPendingReadabilityExport,
    setPendingReadabilityAck,
    acknowledgedReadabilityRef,
    exportScanProgress,
    setExportScanProgress,
    exportRenderProgress,
    setExportRenderProgress,
    reportScanGenerationRef,
    buildExportReportRows,
    scanReadabilityPage,
    handleOpenExportReport,
    closeExportReport,
    continueReadabilityExport,
    selectReadabilityFinding,
  } = useExportReadabilityReport({
    pages,
    currentPage,
    setCurrentPage,
    workspaceLayer,
    setWorkspaceLayer,
    setViewLayout,
    cleaningResultsByPage,
    bubbleCacheRef,
    textStyleRef,
    exportSnapshotRef,
    inspectTranslatedPages,
    setIsChoosingExport,
  });

  const {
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
  } = useExportReviewGate({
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
  });

  const {
    exportInputSignature,
    renderExportImage,
    executeDownloadAll,
    handleDownloadAll,
    executeSaveCurrentPageImage,
    saveCurrentPageImage,
    requestSinglePageExport,
    requestBookExport,
  } = useExportExecution({
    pages,
    currentPage,
    isChoosingExport,
    setIsChoosingExport,
    isZipping,
    setIsZipping,
    cleaningResultsByPage,
    bubbleCacheRef,
    textStyleRef,
    pageTargetCacheRef,
    getPageTargetLanguage,
    getPageSourceRevision,
    getPageSignature,
    getCurrentRemnantReview,
    getExpectedRemnantEvidence,
    inspectTranslatedPages,
    setTranslationResult,
    translatedImageCacheRef,
    dirtyExportPagesRef,
    exportSnapshotRef,
    allowUnreviewedExportRef,
    pendingReviewIndicesRef,
    exportImageFormatRef,
    exportFormatExplicitRef,
    collectExportReviewPages,
    setUnconfirmedReviewPages,
    setPendingExportAction,
    setIsExportReportOpen,
    setExportReportRows,
    setPendingReadabilityExport,
    setPendingReadabilityAck,
    acknowledgedReadabilityRef,
    setExportScanProgress,
    setExportRenderProgress,
    reportScanGenerationRef,
    buildExportReportRows,
    scanReadabilityPage,
    closeExportReport,
  });

  const handleCloseExportReport = useCallback(() => {
    if (isZipping) return;
    closeExportReport();
    clearExportSnapshot();
  }, [clearExportSnapshot, isZipping, closeExportReport]);

  const handleSelectReportPage = useCallback(
    (pageIndex: number) => {
      closeExportReport();
      clearExportSnapshot();
      setViewLayout("single");
      setCurrentPage(pageIndex);
    },
    [closeExportReport, clearExportSnapshot, setViewLayout, setCurrentPage],
  );

  return {
    isChoosingExport,
    setIsChoosingExport,
    isZipping,
    setIsZipping,
    unconfirmedReviewPages,
    setUnconfirmedReviewPages,
    pendingExportAction,
    setPendingExportAction,
    pendingReviewIndicesRef,
    exportSnapshotRef,
    allowUnreviewedExportRef,
    explicitlyApprovedExportPagesRef,

    exportImageFormat,
    setExportImageFormat,

    isExportReportOpen,
    exportReportRows,
    exportScanProgress,
    exportRenderProgress,
    pendingReadabilityExport,
    handleOpenExportReport,
    closeExportReport,
    continueReadabilityExport,
    selectReadabilityFinding,

    buildExportReportRows,
    scanReadabilityPage,
    collectExportReviewPages,
    exportInputSignature,
    renderExportImage,

    substituteExportPageWithOriginal,
    excludeExportPage,
    approveExportPageInPlace,
    approveAllExportPagesInPlace,

    executeDownloadAll,
    handleDownloadAll,
    executeSaveCurrentPageImage,
    saveCurrentPageImage,
    requestSinglePageExport,
    requestBookExport,

    handleCancelReview,
    handleProceedWithHold,
    handleProceedWithExport,
    handleNavigateToReviewPage,
    handleCloseExportReport,
    handleSelectReportPage,
  };
}
