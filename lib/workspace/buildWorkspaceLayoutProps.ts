import type { Dispatch, RefObject, SetStateAction } from "react";
import type { WorkspaceHeaderHostProps } from "@/components/workspace/WorkspaceHeaderHost";
import type { WorkspaceCanvasHostProps } from "@/components/workspace/WorkspaceCanvasHost";
import type { WorkspaceBottomStripHostProps } from "@/components/workspace/WorkspaceBottomStripHost";
import type { useWorkspaceDocumentManager } from "@/hooks/useWorkspaceDocumentManager";
import type { useWorkspaceToolbarView } from "@/hooks/useWorkspaceToolbarView";
import type { useWorkspaceModalsState } from "@/hooks/useWorkspaceModalsState";
import type { useCleaningOrchestrator } from "@/hooks/useCleaningOrchestrator";
import type { useTranslationOrchestrator } from "@/hooks/useTranslationOrchestrator";
import type { useExportOrchestrator } from "@/hooks/useExportOrchestrator";
import type { useExtensionWorkspaceBridge } from "@/hooks/useExtensionWorkspaceBridge";
import type { useWorkspaceTextActions } from "@/hooks/useWorkspaceTextActions";
import type { useTranslationWorkspaceCoordinator } from "@/hooks/useTranslationWorkspaceCoordinator";
import type { useWorkspaceCanvasCallbacks } from "@/hooks/useWorkspaceCanvasCallbacks";
import type { useWorkspaceRemnantActions } from "@/hooks/useWorkspaceRemnantActions";
import type { useDuplicatePageManager } from "@/hooks/useDuplicatePageManager";
import type { BookReadinessSummary } from "@/lib/workspace/pageReadiness";
import { resolveTextSizePointsForPage } from "@/lib/workspace/workspaceCanvasActions";
import { doesPageRequireReview } from "@/lib/export/reviewGate";
import { AUTO_MODEL_PREFERENCE } from "@/lib/translation/modelPreference";

export type WorkspaceDocumentState = ReturnType<typeof useWorkspaceDocumentManager>;
export type WorkspaceToolbarState = ReturnType<typeof useWorkspaceToolbarView>;
export type WorkspaceModalsState = ReturnType<typeof useWorkspaceModalsState>;
export type WorkspaceCleaningState = ReturnType<typeof useCleaningOrchestrator>;
export type WorkspaceTranslationState = ReturnType<typeof useTranslationOrchestrator>;
export type WorkspaceExportState = ReturnType<typeof useExportOrchestrator>;
export type WorkspaceExtensionState = ReturnType<typeof useExtensionWorkspaceBridge>;
export type WorkspaceTextActionsState = ReturnType<typeof useWorkspaceTextActions>;
export type WorkspaceCoordinatorState = ReturnType<typeof useTranslationWorkspaceCoordinator>;
export type WorkspaceCanvasCallbacksState = ReturnType<typeof useWorkspaceCanvasCallbacks>;
export type WorkspaceRemnantActionsState = ReturnType<typeof useWorkspaceRemnantActions>;
export type WorkspaceDuplicateManagerState = ReturnType<typeof useDuplicatePageManager>;

export interface BuildWorkspaceHeaderPropsInput {
  doc: WorkspaceDocumentState;
  toolbar: WorkspaceToolbarState;
  modals: WorkspaceModalsState;
  cleaning: WorkspaceCleaningState;
  translation: WorkspaceTranslationState;
  exportOrch: WorkspaceExportState;
  extension: WorkspaceExtensionState;
  textActions: WorkspaceTextActionsState;
  coordinator: WorkspaceCoordinatorState;
  canUndo: boolean;
  canRedo: boolean;
  operationBusy: boolean;
  exportTriggerRef: RefObject<HTMLButtonElement | null>;
  advancedToolsTriggerRef: RefObject<HTMLButtonElement | null>;
}

export function buildWorkspaceHeaderProps({
  doc,
  toolbar,
  modals,
  cleaning,
  translation,
  exportOrch,
  extension,
  textActions,
  coordinator,
  canUndo,
  canRedo,
  operationBusy,
  exportTriggerRef,
  advancedToolsTriggerRef,
}: BuildWorkspaceHeaderPropsInput): WorkspaceHeaderHostProps {
  const resolvedTextSizePoints = resolveTextSizePointsForPage({
    currentPageUrl: textActions.currentPageUrl,
    page: doc.pages[doc.currentPage],
    activeBubbles: translation.activeBubbles,
    bubbleCacheRef: translation.bubbleCacheRef,
  });

  return {
    isFocusMode: toolbar.isFocusMode,
    pages: doc.pages,
    currentPage: doc.currentPage,
    currentPageUrl: textActions.currentPageUrl,
    saveStatus: translation.saveStatus,
    saveError: translation.saveError,
    onRetrySaveSession: () => void translation.retrySaveSession(),
    isSettingsOpen: modals.isSettingsOpen,
    onToggleSettings: () => modals.setIsSettingsOpen((prev) => !prev),
    onOpenSettings: modals.openSettings,
    canUndo,
    canRedo,
    workspaceLayer: toolbar.workspaceLayer,
    hasCurrentTranslation: textActions.hasCurrentTranslation,
    onToggleOriginalTranslated: textActions.toggleOriginalTranslated,
    onLayerChange: toolbar.setWorkspaceLayer,
    viewLayout: toolbar.viewLayout,
    onToggleViewLayout: toolbar.toggleViewLayout,
    isSplitView: toolbar.isSplitView,
    onToggleSplitView: toolbar.toggleSplitView,
    textSizePoints: resolvedTextSizePoints,
    operationBusy,
    onResizeSavedText: translation.resizeSavedText,
    currentCleaningResult: cleaning.currentCleaningResult,
    batchFailureCount: translation.batchFailures?.length ?? 0,
    contaminatedPageCount: coordinator.contaminatedScan?.length ?? 0,
    canOrganizeAll:
      doc.pages?.some(
        (p) => (translation.bubbleCacheRef?.current?.get(p.url)?.length ?? 0) > 0,
      ) ?? false,
    onCleanCurrentPage: () => void cleaning.handleCleanCurrentPage(),
    onCleanAllPages: () => void cleaning.handleCleanAllPages(),
    onEditMask: () => modals.openMaskEditor(),
    onTranslateBook: () => void coordinator.handleTranslateBook(),
    onTranslateAllPages: () => void coordinator.handleTranslateAllPages(),
    onTranslateCurrent: () => void coordinator.handleTranslateCurrent(),
    onOrganizeAllPages: () => void translation.handleAutoOrganizeAllPages(),
    onRetryFailedPages: () => void translation.retryFailedPages(),
    onScanTranslations: coordinator.handleScanTranslations,
    onRetranslateContaminated: () => void coordinator.handleRetranslateContaminated(),
    onOpenExportReport: exportOrch.handleOpenExportReport,
    onOpenFindReplace: modals.openFindReplace,
    onOpenShortcuts: modals.openShortcuts,
    onExportProjectFile: () => void doc.handleExportProjectFile(),
    onImportProjectFile: doc.handleImportProjectFile,
    onOpenLogs: modals.openLogs,
    advancedToolsTriggerRef,
    primaryAction: coordinator.primaryAction,
    onPrimaryAction: () => void coordinator.handlePrimaryAction(),
    onCancelPrimaryAction: translation.cancelTranslateAll,
    exportTriggerRef,
    isZipping: exportOrch.isZipping,
    exportRenderProgress: exportOrch.exportRenderProgress,
    isChoosingExport: exportOrch.isChoosingExport,
    activeBubbles: translation.activeBubbles,
    onRequestSinglePageExport: () => void exportOrch.requestSinglePageExport(),
    onRequestBookExport: (kind) => void exportOrch.requestBookExport(kind),
    isExportBusy:
      exportOrch.isZipping ||
      exportOrch.isChoosingExport ||
      Boolean(exportOrch.pendingExportAction) ||
      Boolean(exportOrch.pendingReadabilityExport),
    onPageExportSourceChange: doc.handlePageExportSourceChange,
    exportImageFormat: exportOrch.exportImageFormat,
    onExportImageFormatChange: exportOrch.setExportImageFormat,
    isPublishingBack: extension.isPublishingBack,
    onPublishBackToReadingView: () => void extension.handlePublishBackToReadingView(),
    isMobileMenuOpen: toolbar.isMobileMenuOpen,
    onToggleMobileMenu: toolbar.toggleMobileMenu,
    onCloseMobileMenu: toolbar.closeMobileMenu,
    isTranslatingAll: translation.isTranslatingAll,
    translateAllProgress: translation.translateAllProgress,
    nsfwBypassMode: translation.nsfwBypassMode,
    onToggleNsfwBypassMode: () => translation.setNsfwBypassMode((prev) => !prev),
  };
}

export interface BuildWorkspaceCanvasPropsInput {
  doc: WorkspaceDocumentState;
  toolbar: WorkspaceToolbarState;
  modals: WorkspaceModalsState;
  cleaning: WorkspaceCleaningState;
  translation: WorkspaceTranslationState;
  exportOrch: WorkspaceExportState;
  textActions: WorkspaceTextActionsState;
  coordinator: WorkspaceCoordinatorState;
  canvasCallbacks: WorkspaceCanvasCallbacksState;
  operationBusy: boolean;
  setIsInspectorOpen: Dispatch<SetStateAction<boolean>>;
}

export function buildWorkspaceCanvasProps({
  doc,
  toolbar,
  modals,
  cleaning,
  translation,
  exportOrch,
  textActions,
  coordinator,
  canvasCallbacks,
  operationBusy,
  setIsInspectorOpen,
}: BuildWorkspaceCanvasPropsInput): WorkspaceCanvasHostProps {
  return {
    isFocusMode: toolbar.isFocusMode,
    isFocusToolbarVisible: toolbar.isFocusToolbarVisible,
    onToggleFocusToolbar: () => toolbar.setIsFocusToolbarVisible((prev) => !prev),
    onExitFocusMode: toolbar.exitFocusMode,
    pages: doc.pages,
    currentPage: doc.currentPage,
    onPageChange: doc.setCurrentPage,
    onRemovePage: doc.handleRemovePage,
    onImageError: doc.handleImageError,
    viewLayout: toolbar.viewLayout,
    onViewLayoutChange: toolbar.setViewLayout,
    isSplitView: toolbar.isSplitView,
    onToggleSplitView: toolbar.toggleSplitView,
    onToggleFocusMode: toolbar.toggleFocusMode,
    isThumbnailsCollapsed: toolbar.isThumbnailsCollapsed,
    isDragging: doc.isDragging,
    isImporting: doc.isImporting,
    importStatusMessage: doc.importStatusMessage ?? undefined,
    onImageUpload: doc.handleImageUpload,
    savedSessionData: doc.savedSessionData,
    onRestoreSavedSession: doc.handleRestoreSavedSession,
    onClearSavedSession: doc.handleClearSavedSession,
    diskBackupSummary: doc.diskBackupSummary,
    isRestoringDiskBackup: doc.isRestoringDiskBackup,
    onRestoreDiskBackup: doc.handleRestoreDiskBackup,
    onDismissDiskBackup: doc.handleDismissDiskBackup,
    workflowMessage: coordinator.workflowMessage,
    translationResult: translation.translationResult,
    onDismissTranslationResult: () => translation.setTranslationResult(null),
    isTranslating: translation.isTranslating,
    onCancelTranslation: translation.cancelTranslateAll,
    modelPreference: translation.modelPreference,
    onSwitchToAutoModel: () => {
      translation.setModelPreference(AUTO_MODEL_PREFERENCE);
      translation.setTranslationResult("เปลี่ยนเป็น Auto แล้ว กดลองแปลอีกครั้ง");
    },
    toolbarPosition: toolbar.toolbarPosition,
    onToggleToolbarPosition: toolbar.toggleToolbarPosition,
    isToolbarCollapsed: toolbar.isToolbarCollapsed,
    onToggleToolbarCollapsed: toolbar.toggleToolbarCollapsed,
    workspaceLayer: toolbar.workspaceLayer,
    onLayerChange: toolbar.setWorkspaceLayer,
    operationBusy,
    currentCleaningResult: cleaning.currentCleaningResult,
    hasCurrentTranslation: textActions.hasCurrentTranslation,
    cleaningProgress: cleaning.cleaningProgress,
    cleaningError: cleaning.cleaningError,
    onCleanCurrentPage: () => void cleaning.handleCleanCurrentPage(),
    onEditMask: () => modals.openMaskEditor(),
    targetLang: translation.targetLang,
    isExportBusy:
      exportOrch.isZipping ||
      exportOrch.isChoosingExport ||
      Boolean(exportOrch.pendingExportAction) ||
      Boolean(exportOrch.pendingReadabilityExport),
    onAutoOrganizeCurrentPage: (mode) => void translation.handleAutoOrganizeCurrentPage(mode),
    onAutoOrganizeAllPages: (mode) => void translation.handleAutoOrganizeAllPages(mode),
    onApplyBwContrastCurrentPage: (mode) => void translation.handleApplyBwContrastCurrentPage(mode),
    onApplyBwContrastAllPages: (mode) => void translation.handleApplyBwContrastAllPages(mode),
    isPageReviewRequired: Boolean(
      textActions.currentPageUrl &&
      !doc.confirmedPages.has(textActions.currentPageUrl) &&
      doesPageRequireReview(cleaning.currentCleaningResult, translation.activeBubbles),
    ),
    onConfirmPageReview: canvasCallbacks.handleConfirmPageReview,
    batchFailures: translation.batchFailures,
    pageTranslationFailures: translation.pageTranslationFailures,
    onTranslateCurrentPage: () => void translation.handleTranslate(),
    onOpenDiagnostics: modals.openDiagnostics,
    onRetryFailedPages: () => void translation.retryFailedPages(),
    cleaningResultsByPage: cleaning.cleaningResultsByPage,
    translatedImagesMap: textActions.translatedImagesMap,
    getBubblesForPage: canvasCallbacks.getBubblesForPage,
    textStyleRef: translation.textStyleRef,
    brokenPages: doc.brokenPages,
    onOpenFindReplace: modals.openFindReplace,
    onOpenShortcuts: modals.openShortcuts,
    onAddManualTextBubble: canvasCallbacks.handleAddManualTextBubble,
    onDetectOcrRegion: canvasCallbacks.handleDetectOcrRegion,
    transcriptPagesData: canvasCallbacks.transcriptPagesData,
    onApplyTranscriptUpdates: canvasCallbacks.handleApplyTranscriptUpdates,
    onExportLayeredArchive: canvasCallbacks.handleExportLayeredArchive,
    glossary: translation.glossary,
    onGlossaryChange: translation.setGlossary,
    onAutoExtractGlossary: () => void textActions.handleAutoExtractGlossary(),
    onInspectorOpenChange: setIsInspectorOpen,
    onBatchApplyTypography: canvasCallbacks.handleBatchApplyTypography,
    onQuickExport: (kind) => {
      if (kind === "image") {
        void exportOrch.requestSinglePageExport();
      } else if (kind === "layered") {
        void canvasCallbacks.handleExportLayeredArchive?.();
      } else {
        void exportOrch.requestBookExport(kind);
      }
    },
  };
}

export interface BuildWorkspaceBottomStripPropsInput {
  doc: WorkspaceDocumentState;
  toolbar: WorkspaceToolbarState;
  modals: WorkspaceModalsState;
  cleaning: WorkspaceCleaningState;
  translation: WorkspaceTranslationState;
  textActions: WorkspaceTextActionsState;
  remnantActions: WorkspaceRemnantActionsState;
  duplicateManager?: WorkspaceDuplicateManagerState;
  readinessSummary?: BookReadinessSummary;
  isReadinessModalOpen?: boolean;
  onOpenReadinessModal?: () => void;
  onCloseReadinessModal?: () => void;
  isInspectorOpen: boolean;
}

export function buildWorkspaceBottomStripProps({
  doc,
  toolbar,
  modals,
  cleaning,
  translation,
  textActions,
  remnantActions,
  duplicateManager,
  readinessSummary,
  isReadinessModalOpen,
  onOpenReadinessModal,
  onCloseReadinessModal,
  isInspectorOpen,
}: BuildWorkspaceBottomStripPropsInput): WorkspaceBottomStripHostProps {
  const currentPageUrl = textActions.currentPageUrl;
  const activePage = doc.pages[doc.currentPage];

  return {
    pages: doc.pages,
    currentPage: doc.currentPage,
    onSelectPage: doc.setCurrentPage,
    onDeletePage: doc.handleDeletePage,
    onReorderPages: doc.handleReorderPages,
    onAddImages: doc.handleImageUpload,
    onClearAll: doc.handleClearAllPages,
    isThumbnailsCollapsed: toolbar.isThumbnailsCollapsed,
    onToggleCollapse: toolbar.toggleThumbnailsCollapse,
    isFocusMode: toolbar.isFocusMode,
    pageTranslationFailures: translation.pageTranslationFailures,
    pageTranslationSuccesses: translation.pageTranslationSuccesses,
    onTranslateCurrentPage: () => void translation.handleTranslate(),
    duplicateGroups: duplicateManager?.duplicateGroups,
    duplicateInfoByIndex: duplicateManager?.duplicateInfoByIndex,
    isDuplicateModalOpen: duplicateManager?.isDuplicateModalOpen,
    onOpenDuplicateModal: duplicateManager?.openDuplicateModal,
    onCloseDuplicateModal: duplicateManager?.closeDuplicateModal,
    onShareDuplicateTranslation: duplicateManager?.handleShareTranslation,
    onSeparateDuplicateTranslation: duplicateManager?.handleSeparateTranslation,
    onDeleteDuplicatePage: duplicateManager?.handleDeleteDuplicatePage,
    readinessSummary,
    isReadinessModalOpen,
    onOpenReadinessModal,
    onCloseReadinessModal,
    currentCleaningResult: cleaning.currentCleaningResult,
    currentPageUrl,
    canConfirmHumanInspection: activePage
      ? cleaning.getCurrentRemnantReview?.(
          activePage.url,
          cleaning.getExpectedRemnantEvidence(activePage.url),
        )?.canConfirmHumanInspection
      : false,
    remnantInspection: activePage
      ? cleaning.getCurrentRemnantReview?.(
          activePage.url,
          cleaning.getExpectedRemnantEvidence(activePage.url),
        )?.inspection
      : undefined,
    onOpenMaskCandidate: modals.openMaskCandidate,
    onRestoreOriginalRemnant: remnantActions.handleRestoreCandidate,
    onCleanRemnantCandidate: remnantActions.handleCleanCandidate,
    onConfirmArtworkCandidate: (candidateId, rect) => {
      if (!currentPageUrl) return;
      if (!cleaning.confirmArtworkCandidate(currentPageUrl, candidateId, rect)) {
        void import("react-hot-toast").then((m) =>
          m.default.error("กำลังตรวจสอบพื้นหลังอยู่ ลองกดยืนยันอีกครั้งหลังตรวจเสร็จ"),
        );
      }
    },
    onUnconfirmArtworkCandidate: (candidate) => {
      if (currentPageUrl) cleaning.unconfirmArtworkCandidate(currentPageUrl, candidate);
    },
    onConfirmAllPageRemnants: () => {
      if (currentPageUrl) {
        cleaning.confirmAllPageRemnants?.(
          currentPageUrl,
          cleaning.getExpectedRemnantEvidence(currentPageUrl),
        );
        doc.setConfirmedPages((prev) => new Set(prev).add(currentPageUrl));
        void import("react-hot-toast").then((m) =>
          m.default.success("อนุมัติลายภาพทั้งหน้าเรียบร้อย"),
        );
      }
    },
    onConfirmHumanInspection: (revisionKey, sourceUrl, cleanUrl) => {
      if (currentPageUrl) {
        cleaning.confirmHumanImageInspection(currentPageUrl, revisionKey, sourceUrl, cleanUrl);
      }
    },
    onRecheckPageRemnants: () => {
      if (currentPageUrl) void cleaning.recheckPageRemnants(currentPageUrl);
    },
    toolbarPosition: toolbar.toolbarPosition,
    isInspectorOpen,
    isPageReviewRequired: Boolean(
      currentPageUrl &&
      !doc.confirmedPages.has(currentPageUrl) &&
      doesPageRequireReview(cleaning.currentCleaningResult, translation.activeBubbles),
    ),
  };
}
