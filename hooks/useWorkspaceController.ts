"use client";

import { useState, useRef, useCallback, useEffect, useMemo, type DragEvent } from "react";
import { DIAGNOSTIC_TAXONOMY } from "@/lib/translation/diagnostics";
import { buildFailureGroups, type FailureGroupSource } from "@/lib/translation/failureGroups";
import type { WorkspaceHeaderHostProps } from "@/components/workspace/WorkspaceHeaderHost";
import type { WorkspaceCanvasHostProps } from "@/components/workspace/WorkspaceCanvasHost";
import type { WorkspaceBottomStripHostProps } from "@/components/workspace/WorkspaceBottomStripHost";
import type { WorkspaceModalsHostProps } from "@/components/workspace/WorkspaceModalsHost";
import {
  useExportOrchestrator,
  type WorkspaceExportPage,
} from "@/hooks/useExportOrchestrator";
import {
  useWorkspaceDocumentManager,
  type WorkspaceDocumentSessionBridge,
} from "@/hooks/useWorkspaceDocumentManager";
import { useWorkspaceToolbarView } from "@/hooks/useWorkspaceToolbarView";
import { useWorkspaceModalsState } from "@/hooks/useWorkspaceModalsState";
import { useCleaningOrchestrator } from "@/hooks/useCleaningOrchestrator";
import { useTranslationOrchestrator, type TranslationBridge } from "@/hooks/useTranslationOrchestrator";
import { useExtensionWorkspaceBridge } from "@/hooks/useExtensionWorkspaceBridge";
import { useWorkspaceTextActions } from "@/hooks/useWorkspaceTextActions";
import { useTranslationWorkspaceCoordinator } from "@/hooks/useTranslationWorkspaceCoordinator";
import { useWorkspaceShortcuts } from "@/hooks/useWorkspaceShortcuts";
import { useWorkspaceRemnantActions } from "@/hooks/useWorkspaceRemnantActions";
import {
  applyWorkspaceTranscriptUpdates,
  batchApplyWorkspaceTypography,
  detectAndTranslateOcrRegion,
  exportWorkspaceLayeredArchive,
  resolveTextSizePointsForPage,
} from "@/lib/workspace/workspaceCanvasActions";
import {
  doesPageRequireReview,
  missingTranslationSignature,
} from "@/lib/export/reviewGate";
import {
  AUTO_MODEL_PREFERENCE,
  modelPreferenceToString,
} from "@/lib/translation/modelPreference";

export interface WorkspaceControllerOutput {
  headerProps: WorkspaceHeaderHostProps;
  canvasProps: WorkspaceCanvasHostProps;
  bottomStripProps: WorkspaceBottomStripHostProps;
  modalsProps: WorkspaceModalsHostProps;
  rootProps: {
    onDragOver: (e: DragEvent<HTMLDivElement>) => void;
    onDragLeave: (e: DragEvent<HTMLDivElement>) => void;
    onDrop: (e: DragEvent<HTMLDivElement>) => void;
  };
  translateAllProgress: { current: number; total: number } | null;
  isFocusMode: boolean;
}

export function useWorkspaceController(): WorkspaceControllerOutput {
  const exportSnapshotRef = useRef<{ pages: WorkspaceExportPage[]; currentPage: number } | null>(null);
  const sessionBridgeRef = useRef<WorkspaceDocumentSessionBridge>({});

  const {
    pages,
    currentPage,
    setCurrentPage,
    currentPageRef,
    pagesRef,
    confirmedPages,
    setConfirmedPages,
    confirmedPagesRef,
    confirmedMissingTranslationsRef,
    brokenPages,
    isDragging,
    isImporting,
    importStatusMessage,
    savedSessionData,
    diskBackupSummary,
    isRestoringDiskBackup,
    handleRestoreDiskBackup,
    handleDismissDiskBackup,
    handleImageUpload,
    handleDragOver,
    handleDragLeave,
    handleDrop,
    handleDeletePage,
    handleRemovePage,
    handleReorderPages,
    handleClearAllPages,
    handleImageError,
    handlePageExportSourceChange,
    handleRestoreSavedSession,
    handleClearSavedSession,
    handleExportProjectFile,
    handleImportProjectFile,
    pendingTextlessMatches,
    setPendingTextlessMatches,
  } = useWorkspaceDocumentManager({
    exportSnapshotRef,
    sessionBridgeRef,
  });

  const {
    workspaceLayer,
    setWorkspaceLayer,
    viewLayout,
    setViewLayout,
    toggleViewLayout,
    isSplitView,
    toggleSplitView,
    isMobileMenuOpen,
    setIsMobileMenuOpen,
    toggleMobileMenu,
    closeMobileMenu,
    isThumbnailsCollapsed,
    toggleThumbnailsCollapse,
    isFocusMode,
    toggleFocusMode,
    exitFocusMode,
    isFocusToolbarVisible,
    setIsFocusToolbarVisible,
    toggleFocusToolbar,
    toolbarPosition,
    toggleToolbarPosition,
    isToolbarCollapsed,
    toggleToolbarCollapsed,
  } = useWorkspaceToolbarView();

  const {
    isSettingsOpen,
    setIsSettingsOpen,
    openSettings,
    closeSettings,
    settingsFocusTarget,
    openSettingsApiKey,
    handleApiKeyValidated,
    isMaskEditorOpen,
    openMaskEditor,
    closeMaskEditor,
    openMaskCandidate,
    maskFocusRect,
    isFindReplaceOpen,
    openFindReplace,
    closeFindReplace,
    isShortcutsOpen,
    openShortcuts,
    closeShortcuts,
    isDiagnosticModalOpen,
    openDiagnostics,
    closeDiagnostics,
    isLogsOpen,
    openLogs,
    closeLogs,
    cleanerRecoveryByGroup,
    handleRecoverCleaner,
    validateRecoveryApiKey,
    apiKeyReadyByGroup,
  } = useWorkspaceModalsState();

  const uiOperationLockRef = useRef(false);
  const dirtyExportPagesRef = useRef<Set<string>>(new Set());
  const [isUiOperationBusy, setIsUiOperationBusy] = useState(false);
  const [isInspectorOpen, setIsInspectorOpen] = useState(false);

  const [reviewedPageUrls, setReviewedPageUrls] = useState<Set<string>>(
    () => new Set(),
  );

  const translationBridgeRef = useRef<TranslationBridge>({});

  const {
    currentCleaningResult,
    cleaningProgress,
    cleaningError,
    cleaningResultsByPage,
    cleaningCacheRevision,
    getCurrentRemnantReview,
    confirmArtworkCandidate,
    unconfirmArtworkCandidate,
    confirmHumanImageInspection,
    confirmAllPageRemnants,
    recheckPageRemnants,
    handleCleanCurrentPage,
    handleRetryRegion,
    handleCleanupResidues,
    resolveMaskRegion,
    refreshMaskProposal,
    preparePageForTranslation,
    getExpectedRemnantEvidence,
    syncCleaningEvidence,
    registerTextlessCleanResult,
  } = useCleaningOrchestrator({
    pages,
    currentPage,
    uiOperationLockRef,
    setIsUiOperationBusy,
    setWorkspaceLayer,
    setReviewedPageUrls,
    translationBridgeRef,
  });

  // Detached textless pairs arrive as pending matches; each registers the
  // no-text image as its text page's clean base, then leaves the batch queue.
  const registeringTextlessRef = useRef(false);
  useEffect(() => {
    if (pendingTextlessMatches.length === 0 || registeringTextlessRef.current) return;
    const batch = pendingTextlessMatches;
    registeringTextlessRef.current = true;
    void (async () => {
      try {
        for (const match of batch) {
          try {
            await registerTextlessCleanResult(match.textPageUrl, match.scaledCleanBlob, match.detectedBoxes);
          } catch (error) {
            console.warn("Failed to register the textless clean base:", error);
            const toast = (await import("react-hot-toast")).default;
            toast.error("ไม่สามารถใช้ภาพ no-text เป็นพื้นหลังของหน้านี้ได้");
          }
        }
      } finally {
        registeringTextlessRef.current = false;
        setPendingTextlessMatches((current) =>
          current.filter((match) => !batch.includes(match)),
        );
      }
    })();
  }, [pendingTextlessMatches, registerTextlessCleanResult, setPendingTextlessMatches]);

  const {
    isTranslating,
    translationResult,
    setTranslationResult,
    handleTranslate,
    isTranslatingAll,
    translateAllProgress,
    handleTranslateAll,
    cancelTranslateAll,
    activeBubbles,
    setActiveBubbles,
    nsfwBypassMode,
    setNsfwBypassMode,
    autoLearnGlossary,
    setAutoLearnGlossary,
    translatedImages,
    translatedImageCacheRef,
    bubbleCacheRef,
    textStyleRef,
    userApiKey,
    setUserApiKey,
    glossary,
    setGlossary,
    pronounMatrix,
    setPronounMatrix,
    autoFitBubbleContour,
    setAutoFitBubbleContour,
    parallelPages,
    setParallelPages,
    modelPreference,
    setModelPreference,
    allowPreviewModels,
    setAllowPreviewModels,
    targetLang,
    setTargetLang,
    pageTargetCacheRef,
    getPageTargetLanguage,
    sourceLang,
    setSourceLang,
    textStyle,
    setTextStyle,
    sfxMode,
    setSfxMode,
    restoreSavedSession,
    clearSavedSession,
    saveStatus,
    saveError,
    retrySaveSession,
    workflowPhase,
    batchFailures,
    failureGroups: diagnosticFailureGroups,
    retryFailedPages,
    retryFailureGroup,
    autoProceedOnReview,
    setAutoProceedOnReview,
    scanTranslatedPages,
    inspectTranslatedPages,
    inspectLegacyTargets,
    confirmLegacyTarget,
    inspectReviewIssues,
    confirmPointReview,
    confirmAllPageReviews,
    applyAllSuggestedReviews,
    repairWholeBook,
    cancelWholeBookRepair,
    isRepairingBook,
    replaceBubbleText,
    getPageSignature,
    getPageSourceRevision,
    resizeSavedText,
    markPageDirty,
    translationCacheRevision,
    pageTranslationFailures,
    pageTranslationSuccesses,
    handleAutoOrganizeCurrentPage,
    handleAutoOrganizeAllPages,
    handleApplyBwContrastCurrentPage,
    handleApplyBwContrastAllPages,
    translateCrop,
  } = useTranslationOrchestrator({
    pages,
    currentPage,
    currentPageRef,
    pagesRef,
    dirtyExportPagesRef,
    setConfirmedPages,
    viewLayout,
    currentCleaningResult,
    cleaningResultsByPage,
    preparePageForTranslation,
    syncCleaningEvidence,
    translationBridgeRef,
    onTranslationResidueCleanup: handleCleanupResidues,
  });

  const {
    isChoosingExport,
    isZipping,
    unconfirmedReviewPages,
    pendingExportAction,
    pendingReviewIndicesRef,
    exportImageFormat,
    setExportImageFormat,
    isExportReportOpen,
    exportReportRows,
    exportScanProgress,
    exportRenderProgress,
    pendingReadabilityExport,
    handleOpenExportReport,
    continueReadabilityExport,
    selectReadabilityFinding,
    collectExportReviewPages,
    exportInputSignature,
    substituteExportPageWithOriginal,
    excludeExportPage,
    approveExportPageInPlace,
    approveAllExportPagesInPlace,
    requestSinglePageExport,
    requestBookExport,
    handleCancelReview,
    handleProceedWithHold,
    handleProceedWithExport,
    handleNavigateToReviewPage,
    handleCloseExportReport,
    handleSelectReportPage,
  } = useExportOrchestrator({
    pages,
    currentPage,
    setCurrentPage,
    workspaceLayer,
    setWorkspaceLayer,
    setViewLayout,
    cleaningResultsByPage,
    bubbleCacheRef,
    textStyleRef,
    confirmedPages,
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
    exportSnapshotRef,
  });

  const { isPublishingBack, handlePublishBackToReadingView } =
    useExtensionWorkspaceBridge({
      pages,
      currentPage,
      userApiKey,
      // Extension sync stays string-encoded; the local config is browser-scoped.
      modelPreference: modelPreferenceToString(modelPreference),
      allowPreviewModels,
      glossary,
      textStyle,
      targetLang,
      sourceLang,
      bubbleCacheRef,
      pageTargetCacheRef,
      getCurrentRemnantReview,
      getExpectedRemnantEvidence,
      getPageSourceRevision,
      cleaningResultsByPage,
      translatedImages,
      exportInputSignature,
      collectExportReviewPages,
    });

  const {
    currentPageUrl,
    translatedImagesMap,
    hasCurrentTranslation,
    toggleOriginalTranslated,
    handleAutoExtractGlossary,
    handleFindReplace,
  } = useWorkspaceTextActions({
    pages,
    currentPage,
    activeBubbles,
    bubbleCacheRef,
    translatedImages,
    translationCacheRevision,
    setWorkspaceLayer,
    glossary,
    setGlossary,
    cleaningResultsByPage,
    replaceBubbleText,
  });

  const translationBusy = isTranslating || isTranslatingAll;
  const operationBusy =
    isUiOperationBusy || translationBusy || Boolean(cleaningProgress) || isZipping || isChoosingExport;
  const exportTriggerRef = useRef<HTMLButtonElement>(null);
  const advancedToolsTriggerRef = useRef<HTMLButtonElement>(null);

  const {
    primaryAction,
    handlePrimaryAction,
    handleTranslateCurrent,
    handleTranslateBook,
    isTranslateBookConfirmOpen,
    closeTranslateBookConfirm,
    confirmTranslateBook,
    workflowMessage,
    contaminatedScan,
    reviewIssues,
    legacyTargetPages,
    setLegacyTargetPages,
    handleScanTranslations,
    handleRepairWholeBook,
    handleRetranslateContaminated,
    handlePostponeLegacyTarget,
    handleConfirmLegacyTarget,
    handleConfirmLegacyTargetFromReview,
    handleApplyAllSuggestedReviews,
    handleConfirmPointReview,
    handleCloseReviewIssues,
    handleNavigateToReviewIssuePage,
  } = useTranslationWorkspaceCoordinator({
    currentPageUrl,
    currentPageIndex: currentPage,
    pagesCount: pages.length,
    currentCleaningResult,
    hasCurrentTranslation,
    reviewedPageUrls,
    setReviewedPageUrls,
    setWorkspaceLayer,
    onNavigatePage: setCurrentPage,
    operationBusy,
    uiOperationLockRef,
    setIsUiOperationBusy,
    isTranslating,
    isTranslatingAll,
    translateAllProgress,
    cleaningProgress,
    workflowPhase,
    translationResult,
    setTranslationResult,
    importStatusMessage,
    handleTranslate,
    handleTranslateAll,
    handleAutoOrganizeAllPages,
    scanTranslatedPages,
    inspectLegacyTargets,
    confirmLegacyTarget,
    inspectReviewIssues,
    confirmPointReview,
    applyAllSuggestedReviews,
    repairWholeBook,
    targetLang,
    isFocusMode,
    isFocusToolbarVisible,
    exportTriggerRef,
    setIsMobileMenuOpen,
  });

  sessionBridgeRef.current = {
    restoreSavedSession,
    clearSavedSession,
    setActiveBubbles,
    setWorkspaceLayer,
    inspectLegacyTargets,
    setLegacyTargetPages,
  };

  const { canUndo, canRedo } = useWorkspaceShortcuts({
    pagesCount: pages.length,
    onNavigatePage: setCurrentPage,
    onToggleLayer: toggleOriginalTranslated,
    onTranslateCurrent: () => {
      void handleTranslateCurrent();
    },
    canTranslate:
      !uiOperationLockRef.current &&
      !operationBusy &&
      pages.length > 0,
    onOpenFindReplace: openFindReplace,
    onOpenShortcuts: openShortcuts,
    isFocusMode,
    onToggleFocusMode: toggleFocusMode,
    onExitFocusMode: exitFocusMode,
    onToggleFocusToolbar: toggleFocusToolbar,
    onEditMask: () => openMaskEditor(),
    onToggleSplitView: toggleSplitView,
  });

  const resolvedTextSizePoints = resolveTextSizePointsForPage({
    currentPageUrl,
    page: pages[currentPage],
    activeBubbles,
    bubbleCacheRef,
  });

  const headerProps: WorkspaceHeaderHostProps = {
    isFocusMode,
    pages,
    currentPage,
    currentPageUrl,
    saveStatus,
    saveError,
    onRetrySaveSession: () => void retrySaveSession(),
    isSettingsOpen,
    onToggleSettings: () => setIsSettingsOpen((prev) => !prev),
    onOpenSettings: openSettings,
    canUndo,
    canRedo,
    workspaceLayer,
    hasCurrentTranslation,
    onToggleOriginalTranslated: toggleOriginalTranslated,
    viewLayout,
    onToggleViewLayout: toggleViewLayout,
    isSplitView,
    onToggleSplitView: toggleSplitView,
    textSizePoints: resolvedTextSizePoints,
    operationBusy,
    onResizeSavedText: resizeSavedText,
    currentCleaningResult,
    batchFailureCount: batchFailures?.length ?? 0,
    contaminatedPageCount: contaminatedScan?.length ?? 0,
    canOrganizeAll: pages?.some(
      (p) => (bubbleCacheRef?.current?.get(p.url)?.length ?? 0) > 0,
    ) ?? false,
    onCleanCurrentPage: () => void handleCleanCurrentPage(),
    onEditMask: () => openMaskEditor(),
    onTranslateBook: () => void handleTranslateBook(),
    onTranslateCurrent: () => void handleTranslateCurrent(),
    onOrganizeAllPages: () => void handleAutoOrganizeAllPages(),
    onRetryFailedPages: () => void retryFailedPages(),
    onScanTranslations: handleScanTranslations,
    onRetranslateContaminated: () => void handleRetranslateContaminated(),
    onOpenExportReport: handleOpenExportReport,
    onOpenFindReplace: openFindReplace,
    onOpenShortcuts: openShortcuts,
    onExportProjectFile: () => void handleExportProjectFile(),
    onImportProjectFile: handleImportProjectFile,
    onOpenLogs: openLogs,
    advancedToolsTriggerRef,
    primaryAction,
    onPrimaryAction: () => void handlePrimaryAction(),
    onCancelPrimaryAction: cancelTranslateAll,
    exportTriggerRef,
    isZipping,
    exportRenderProgress,
    isChoosingExport,
    activeBubbles,
    onRequestSinglePageExport: () => void requestSinglePageExport(),
    onRequestBookExport: (kind) => void requestBookExport(kind),
    isPublishingBack,
    onPublishBackToReadingView: () => void handlePublishBackToReadingView(),
    isMobileMenuOpen,
    onToggleMobileMenu: toggleMobileMenu,
    onCloseMobileMenu: closeMobileMenu,
    isTranslatingAll,
    translateAllProgress,
    nsfwBypassMode,
    onToggleNsfwBypassMode: () => setNsfwBypassMode((prev) => !prev),
  };

  const handleBatchApplyTypography = useCallback(
    async (updates: { fontFamily?: string; isBold?: boolean; isItalic?: boolean }) => {
      await batchApplyWorkspaceTypography({
        updates,
        pages,
        currentPageUrl,
        bubbleCacheRef,
        dirtyExportPagesRef,
        setActiveBubbles,
        markPageDirty,
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Intentional: bubbleCacheRef is a stable ref whose identity never changes, so it is deliberately omitted from this dependency list. Do not add it.
    [pages, currentPageUrl, dirtyExportPagesRef, setActiveBubbles, markPageDirty],
  );

  const getBubblesForPage = useCallback(
    (pageUrl: string) => {
      if (pageUrl === currentPageUrl && activeBubbles.length > 0) {
        return activeBubbles;
      }
      return bubbleCacheRef?.current?.get(pageUrl) ?? [];
    },
    [currentPageUrl, activeBubbles, bubbleCacheRef],
  );

  const canvasProps: WorkspaceCanvasHostProps = {
    isFocusMode,
    isFocusToolbarVisible,
    onToggleFocusToolbar: () => setIsFocusToolbarVisible((prev) => !prev),
    onExitFocusMode: exitFocusMode,
    pages,
    currentPage,
    onPageChange: setCurrentPage,
    onRemovePage: handleRemovePage,
    onImageError: handleImageError,
    viewLayout,
    onViewLayoutChange: setViewLayout,
    isSplitView,
    onToggleSplitView: toggleSplitView,
    onToggleFocusMode: toggleFocusMode,
    isThumbnailsCollapsed,
    isDragging,
    isImporting,
    importStatusMessage: importStatusMessage ?? undefined,
    onImageUpload: handleImageUpload,
    savedSessionData,
    onRestoreSavedSession: handleRestoreSavedSession,
    onClearSavedSession: handleClearSavedSession,
    diskBackupSummary,
    isRestoringDiskBackup,
    onRestoreDiskBackup: handleRestoreDiskBackup,
    onDismissDiskBackup: handleDismissDiskBackup,
    workflowMessage,
    translationResult,
    onDismissTranslationResult: () => setTranslationResult(null),
    isTranslating,
    onCancelTranslation: cancelTranslateAll,
    modelPreference,
    onSwitchToAutoModel: () => {
      setModelPreference(AUTO_MODEL_PREFERENCE);
      setTranslationResult("เปลี่ยนเป็น Auto แล้ว กดลองแปลอีกครั้ง");
    },
    toolbarPosition,
    onToggleToolbarPosition: toggleToolbarPosition,
    isToolbarCollapsed,
    onToggleToolbarCollapsed: toggleToolbarCollapsed,
    workspaceLayer,
    onLayerChange: setWorkspaceLayer,
    operationBusy,
    currentCleaningResult,
    hasCurrentTranslation,
    cleaningProgress,
    cleaningError,
    onCleanCurrentPage: () => void handleCleanCurrentPage(),
    onEditMask: () => openMaskEditor(),
    targetLang,
    pageTargetCache: pageTargetCacheRef?.current ?? new Map(),
    isExportBusy: isZipping || isChoosingExport || Boolean(pendingExportAction) || Boolean(pendingReadabilityExport),
    onPageExportSourceChange: handlePageExportSourceChange,
    exportImageFormat,
    onExportImageFormatChange: setExportImageFormat,
    onAutoOrganizeCurrentPage: (mode) => void handleAutoOrganizeCurrentPage(mode),
    onAutoOrganizeAllPages: (mode) => void handleAutoOrganizeAllPages(mode),
    onApplyBwContrastCurrentPage: (mode) => void handleApplyBwContrastCurrentPage(mode),
    onApplyBwContrastAllPages: (mode) => void handleApplyBwContrastAllPages(mode),
    isPageReviewRequired: Boolean(
      currentPageUrl &&
      !confirmedPages.has(currentPageUrl) &&
      doesPageRequireReview(currentCleaningResult, activeBubbles),
    ),
    onConfirmPageReview: () => {
      if (!currentPageUrl) return;
      confirmedMissingTranslationsRef.current.set(
        currentPageUrl,
        missingTranslationSignature(
          cleaningResultsByPage.get(currentPageUrl),
          bubbleCacheRef?.current?.get(currentPageUrl),
        ),
      );
      setConfirmedPages((prev) => new Set(prev).add(currentPageUrl));
    },
    batchFailures,
    pageTranslationFailures,
    onTranslateCurrentPage: () => void handleTranslate(),
    onOpenDiagnostics: openDiagnostics,
    onRetryFailedPages: () => void retryFailedPages(),
    cleaningResultsByPage,
    translatedImagesMap,
    getBubblesForPage,
    textStyleRef,
    brokenPages,
    onOpenFindReplace: openFindReplace,
    onOpenShortcuts: openShortcuts,
    onAddManualTextBubble: () => {
      if (!currentPageUrl) return;
      const newBubble = {
        t: "ข้อความใหม่",
        translated: "ข้อความใหม่",
        original_text: "",
        box: [420, 380, 540, 620],
        isManual: true,
      };
      const next = [...activeBubbles, newBubble];
      bubbleCacheRef?.current?.set(currentPageUrl, next);
      markPageDirty(currentPageUrl);
      setActiveBubbles(next);
      setWorkspaceLayer("translated");
    },
    onDetectOcrRegion: async (rect) => {
      await detectAndTranslateOcrRegion({
        rect,
        currentPageUrl,
        translateCrop,
      });
    },
    transcriptPagesData: pages.map((p, idx) => ({
      pageIndex: idx,
      pageName: p.name,
      pageUrl: p.url,
      bubbles:
        idx === currentPage && activeBubbles.length > 0
          ? activeBubbles
          : (bubbleCacheRef?.current?.get(p.url) ?? []),
    })),
    onApplyTranscriptUpdates: (updatesByPageUrl) => {
      applyWorkspaceTranscriptUpdates({
        updatesByPageUrl,
        currentPageUrl,
        activeBubbles,
        bubbleCacheRef,
        cleaningResultsByPage,
        setActiveBubbles,
        replaceBubbleText,
      });
    },
    onExportLayeredArchive: async () => {
      await exportWorkspaceLayeredArchive({
        pages,
        currentPage,
        activeBubbles,
        bubbleCacheRef,
        cleaningResultsByPage,
      });
    },
    glossary,
    onGlossaryChange: setGlossary,
    onAutoExtractGlossary: () => void handleAutoExtractGlossary(),
    onInspectorOpenChange: setIsInspectorOpen,
    onBatchApplyTypography: handleBatchApplyTypography,
    onQuickExport: (kind) => {
      if (kind === "image") {
        void requestSinglePageExport();
      } else if (kind === "layered") {
        void canvasProps.onExportLayeredArchive?.();
      } else {
        void requestBookExport(kind);
      }
    },
  };

  const { handleRestoreCandidate, handleCleanCandidate } = useWorkspaceRemnantActions({
    currentPageUrl,
    currentCleaningResult,
    cleaningResultsByPage,
    handleRetryRegion,
    confirmArtworkCandidate,
    unconfirmArtworkCandidate,
  });

  const bottomStripProps: WorkspaceBottomStripHostProps = {
    pages,
    currentPage,
    onSelectPage: setCurrentPage,
    onDeletePage: handleDeletePage,
    onReorderPages: handleReorderPages,
    onAddImages: handleImageUpload,
    onClearAll: handleClearAllPages,
    isThumbnailsCollapsed,
    onToggleCollapse: toggleThumbnailsCollapse,
    isFocusMode,
    pageTranslationFailures,
    pageTranslationSuccesses,
    onTranslateCurrentPage: () => void handleTranslate(),
    currentCleaningResult,
    currentPageUrl,
    canConfirmHumanInspection: pages[currentPage]
      ? getCurrentRemnantReview?.(
          pages[currentPage].url,
          getExpectedRemnantEvidence(pages[currentPage].url),
        )?.canConfirmHumanInspection
      : false,
    remnantInspection: pages[currentPage]
      ? getCurrentRemnantReview?.(
          pages[currentPage].url,
          getExpectedRemnantEvidence(pages[currentPage].url),
        )?.inspection
      : undefined,
    onOpenMaskCandidate: openMaskCandidate,
    onRestoreOriginalRemnant: handleRestoreCandidate,
    onCleanRemnantCandidate: handleCleanCandidate,
    onConfirmArtworkCandidate: (candidateId, rect) => {
      if (!currentPageUrl) return;
      if (!confirmArtworkCandidate(currentPageUrl, candidateId, rect)) {
        void import("react-hot-toast").then((m) => m.default.error("กำลังตรวจสอบพื้นหลังอยู่ ลองกดยืนยันอีกครั้งหลังตรวจเสร็จ"));
      }
    },
    onUnconfirmArtworkCandidate: (candidate) => {
      if (currentPageUrl) unconfirmArtworkCandidate(currentPageUrl, candidate);
    },
    onConfirmAllPageRemnants: () => {
      if (currentPageUrl) {
        confirmAllPageRemnants?.(currentPageUrl, getExpectedRemnantEvidence(currentPageUrl));
        setConfirmedPages((prev) => new Set(prev).add(currentPageUrl));
        void import("react-hot-toast").then((m) => m.default.success("อนุมัติลายภาพทั้งหน้าเรียบร้อย"));
      }
    },
    onConfirmHumanInspection: (revisionKey, sourceUrl, cleanUrl) => {
      if (currentPageUrl) {
        confirmHumanImageInspection(currentPageUrl, revisionKey, sourceUrl, cleanUrl);
      }
    },
    onRecheckPageRemnants: () => {
      if (currentPageUrl) void recheckPageRemnants(currentPageUrl);
    },
    toolbarPosition,
    isInspectorOpen,
    isPageReviewRequired: Boolean(
      currentPageUrl &&
      !confirmedPages.has(currentPageUrl) &&
      doesPageRequireReview(currentCleaningResult, activeBubbles),
    ),
  };

  const effectiveFailureGroups = useMemo(() => {
    const baseGroups = diagnosticFailureGroups ?? [];
    if (baseGroups.length > 0) return baseGroups;
    const entries = Object.entries(pageTranslationFailures ?? {});
    if (entries.length === 0) return baseGroups;
    const sources: FailureGroupSource[] = [];
    for (const [pageUrl, failure] of entries) {
      const pageIndex = pages.findIndex((p) => p.url === pageUrl);
      if (pageIndex === -1) continue;
      const diagnostic =
        (failure.code &&
          DIAGNOSTIC_TAXONOMY[
            failure.code as keyof typeof DIAGNOSTIC_TAXONOMY
          ]) ||
        DIAGNOSTIC_TAXONOMY.UNKNOWN_ERROR;
      sources.push({
        failureGroupId: `single-page:${diagnostic.code}`,
        pageIndex,
        diagnostic,
        message: failure.message,
      });
    }
    return buildFailureGroups(sources);
  }, [diagnosticFailureGroups, pageTranslationFailures, pages]);

  const modalsProps: WorkspaceModalsHostProps = {
    isMaskEditorOpen,
    currentCleaningResult,
    currentPageItem: pages[currentPage],
    maskFocusRect,
    onCloseMaskEditor: closeMaskEditor,
    onRetryRegion: handleRetryRegion,
    onResolveRegion: resolveMaskRegion,
    onRefreshProposal: refreshMaskProposal,

    isSettingsOpen,
    onCloseSettings: closeSettings,
    sourceLang,
    targetLang,
    onTargetLangChange: setTargetLang,
    onSourceLangChange: setSourceLang,
    textStyle,
    onTextStyleChange: setTextStyle,
    modelPreference,
    onModelPreferenceChange: setModelPreference,
    allowPreviewModels,
    onAllowPreviewModelsChange: setAllowPreviewModels,
    userApiKey,
    onUserApiKeyChange: setUserApiKey,
    focusApiKey: settingsFocusTarget === "apiKey",
    onValidateApiKey: validateRecoveryApiKey,
    onApiKeyValidated: handleApiKeyValidated,
    glossary,
    onGlossaryChange: setGlossary,
    onAutoExtractGlossary: () => void handleAutoExtractGlossary(),
    sfxMode,
    onSfxModeChange: setSfxMode,
    nsfwBypassMode,
    onNsfwBypassModeChange: setNsfwBypassMode,
    autoProceedOnReview,
    onAutoProceedOnReviewChange: setAutoProceedOnReview,
    autoLearnGlossary,
    onAutoLearnGlossaryChange: setAutoLearnGlossary,
    pronounMatrix,
    onPronounMatrixChange: setPronounMatrix,
    autoFitBubbleContour,
    onAutoFitBubbleContourChange: setAutoFitBubbleContour,
    parallelPages,
    onParallelPagesChange: setParallelPages,

    isFindReplaceOpen,
    onCloseFindReplace: closeFindReplace,
    onReplaceText: handleFindReplace,

    isShortcutsOpen,
    onCloseShortcuts: closeShortcuts,

    legacyTargetPages,
    onPostponeLegacyTarget: handlePostponeLegacyTarget,
    onConfirmLegacyTarget: handleConfirmLegacyTarget,

    reviewIssues,
    isRepairingBook,
    operationBusy,
    onCancelWholeBookRepair: cancelWholeBookRepair,
    onApplyAllSuggestedReviews: handleApplyAllSuggestedReviews,
    onRepairWholeBook: () => void handleRepairWholeBook(),
    onConfirmLegacyTargetFromReview: handleConfirmLegacyTargetFromReview,
    onNavigateToReviewIssuePage: handleNavigateToReviewIssuePage,
    onConfirmPointReview: handleConfirmPointReview,
    onCloseReviewIssues: handleCloseReviewIssues,

    unconfirmedReviewPages,
    pendingExportAction,
    pages,
    cleaningResultsByPage,
    exportSnapshotPages: exportSnapshotRef.current?.pages,
    pendingReviewIndices: pendingReviewIndicesRef.current,
    onApproveExportPageInPlace: approveExportPageInPlace,
    onSubstituteExportPageWithOriginal: substituteExportPageWithOriginal,
    onExcludeExportPage: excludeExportPage,
    onNavigateToReviewPage: handleNavigateToReviewPage,
    onCancelReview: handleCancelReview,
    onProceedWithHold: handleProceedWithHold,
    onApproveAllPagesInPlace: approveAllExportPagesInPlace,
    onProceedWithExport: handleProceedWithExport,

    isExportReportOpen,
    exportReportRows,
    isZipping,
    onCloseExportReport: handleCloseExportReport,
    onSelectReadabilityFinding: selectReadabilityFinding,
    onSelectReportPage: handleSelectReportPage,
    onContinueExport: pendingReadabilityExport ? continueReadabilityExport : undefined,
    hasPendingReadabilityExport: Boolean(pendingReadabilityExport),
    exportScanProgress,
    exportImageFormat,
    onExportImageFormatChange: setExportImageFormat,

    isDiagnosticModalOpen,
    onCloseDiagnosticModal: closeDiagnostics,
    failureGroups: effectiveFailureGroups,
    onRetryFailureGroup: (failureGroupId) =>
      failureGroupId.startsWith("single-page:")
        ? handleTranslate().then(() => undefined)
        : retryFailureGroup(failureGroupId),
    onEnableNsfwBypassAndRetry: (failureGroupId) => {
      setNsfwBypassMode(true);
      return failureGroupId.startsWith("single-page:")
        ? handleTranslate().then(() => undefined)
        : retryFailureGroup(failureGroupId, { forceNsfw: true });
    },
    onOpenSettingsApiKey: openSettingsApiKey,
    onRecoverCleaner: handleRecoverCleaner,
    cleanerRecoveryByGroup,
    apiKeyReadyByGroup,
    isLogsOpen,
    onCloseLogs: closeLogs,
    onOpenLogs: openLogs,
    isTranslateBookConfirmOpen,
    translateBookPagesCount: pages.length,
    onConfirmTranslateBook: () => void confirmTranslateBook(),
    onCloseTranslateBookConfirm: closeTranslateBookConfirm,
  };

  return {
    headerProps,
    canvasProps,
    bottomStripProps,
    modalsProps,
    rootProps: {
      onDragOver: handleDragOver,
      onDragLeave: handleDragLeave,
      onDrop: handleDrop,
    },
    translateAllProgress,
    isFocusMode,
  };
}
