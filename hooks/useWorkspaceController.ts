"use client";

import {
  useState,
  useRef,
  useMemo,
  useEffect,
  useSyncExternalStore,
  type DragEvent,
} from "react";
import { createObservableRef } from "@/lib/state/observableRef";
import { EMPTY_BUBBLE_MAP } from "@/lib/translation/observableBubbleMap";
import type { WorkspaceHeaderHostProps } from "@/components/workspace/WorkspaceHeaderHost";
import type { WorkspaceCanvasHostProps } from "@/components/workspace/WorkspaceCanvasHost";
import type { WorkspaceBottomStripHostProps } from "@/components/workspace/WorkspaceBottomStripHost";
import type { WorkspaceModalsHostProps } from "@/components/workspace/WorkspaceModalsHost";
import { useExportOrchestrator, type WorkspaceExportPage } from "@/hooks/useExportOrchestrator";
import { useWorkspaceDocumentManager, type WorkspaceDocumentSessionBridge } from "@/hooks/useWorkspaceDocumentManager";
import { useWorkspaceToolbarView } from "@/hooks/useWorkspaceToolbarView";
import { useWorkspaceModalsState } from "@/hooks/useWorkspaceModalsState";
import { useCleaningOrchestrator } from "@/hooks/useCleaningOrchestrator";
import { useTranslationOrchestrator, type TranslationBridge } from "@/hooks/useTranslationOrchestrator";
import { useExtensionWorkspaceBridge } from "@/hooks/useExtensionWorkspaceBridge";
import { useWorkspaceTextActions } from "@/hooks/useWorkspaceTextActions";
import { useTranslationWorkspaceCoordinator } from "@/hooks/useTranslationWorkspaceCoordinator";
import { useWorkspaceShortcuts } from "@/hooks/useWorkspaceShortcuts";
import { useWorkspaceRemnantActions } from "@/hooks/useWorkspaceRemnantActions";
import { useDuplicatePageManager } from "@/hooks/useDuplicatePageManager";
import { computeBookReadinessSummary } from "@/lib/workspace/pageReadiness";
import { modelPreferenceToString } from "@/lib/translation/modelPreference";
import { useWorkspaceCanvasCallbacks } from "@/hooks/useWorkspaceCanvasCallbacks";
import {
  buildWorkspaceBottomStripProps,
  buildWorkspaceCanvasProps,
  buildWorkspaceHeaderProps,
} from "@/lib/workspace/buildWorkspaceLayoutProps";
import {
  buildWorkspaceModalsProps,
  resolveEffectiveFailureGroups,
} from "@/lib/workspace/buildWorkspaceModalsProps";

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
  const [exportSnapshotStore] = useState(() =>
    createObservableRef<{ pages: WorkspaceExportPage[]; currentPage: number } | null>(null),
  );
  const exportSnapshot = useSyncExternalStore(
    exportSnapshotStore.subscribe,
    exportSnapshotStore.getSnapshot,
    exportSnapshotStore.getSnapshot,
  );
  const sessionBridgeRef = useRef<WorkspaceDocumentSessionBridge>({});

  const doc = useWorkspaceDocumentManager({
    exportSnapshotRef: exportSnapshotStore,
    sessionBridgeRef,
  });

  const toolbar = useWorkspaceToolbarView();
  const modals = useWorkspaceModalsState();

  const uiOperationLockRef = useRef(false);
  const dirtyExportPagesRef = useRef<Set<string>>(new Set());
  const [isUiOperationBusy, setIsUiOperationBusy] = useState(false);
  const [isInspectorOpen, setIsInspectorOpen] = useState(false);
  const [reviewedPageUrls, setReviewedPageUrls] = useState<Set<string>>(() => new Set());
  const translationBridgeRef = useRef<TranslationBridge>({});

  const cleaning = useCleaningOrchestrator({
    pages: doc.pages,
    currentPage: doc.currentPage,
    uiOperationLockRef,
    setIsUiOperationBusy,
    setWorkspaceLayer: toolbar.setWorkspaceLayer,
    setReviewedPageUrls,
    translationBridgeRef,
  });

  const translation = useTranslationOrchestrator({
    pages: doc.pages,
    currentPage: doc.currentPage,
    currentPageRef: doc.currentPageRef,
    pagesRef: doc.pagesRef,
    dirtyExportPagesRef,
    setConfirmedPages: doc.setConfirmedPages,
    viewLayout: toolbar.viewLayout,
    currentCleaningResult: cleaning.currentCleaningResult,
    cleaningResultsByPage: cleaning.cleaningResultsByPage,
    preparePageForTranslation: cleaning.preparePageForTranslation,
    syncCleaningEvidence: cleaning.syncCleaningEvidence,
    translationBridgeRef,
    onTranslationResidueCleanup: cleaning.handleCleanupResidues,
  });

  const exportOrch = useExportOrchestrator({
    pages: doc.pages,
    currentPage: doc.currentPage,
    setCurrentPage: doc.setCurrentPage,
    workspaceLayer: toolbar.workspaceLayer,
    setWorkspaceLayer: toolbar.setWorkspaceLayer,
    setViewLayout: toolbar.setViewLayout,
    cleaningResultsByPage: cleaning.cleaningResultsByPage,
    bubbleCacheRef: translation.bubbleCacheRef,
    textStyleRef: translation.textStyleRef,
    confirmedPages: doc.confirmedPages,
    setConfirmedPages: doc.setConfirmedPages,
    confirmedPagesRef: doc.confirmedPagesRef,
    confirmedMissingTranslationsRef: doc.confirmedMissingTranslationsRef,
    pageTargetCacheRef: translation.pageTargetCacheRef,
    getPageTargetLanguage: translation.getPageTargetLanguage,
    getPageSourceRevision: translation.getPageSourceRevision,
    getPageSignature: translation.getPageSignature,
    getCurrentRemnantReview: cleaning.getCurrentRemnantReview,
    getExpectedRemnantEvidence: cleaning.getExpectedRemnantEvidence,
    confirmAllPageReviews: translation.confirmAllPageReviews,
    confirmAllPageRemnants: cleaning.confirmAllPageRemnants,
    inspectTranslatedPages: translation.inspectTranslatedPages,
    setTranslationResult: translation.setTranslationResult,
    translationCacheRevision: translation.translationCacheRevision,
    cleaningCacheRevision: cleaning.cleaningCacheRevision,
    translatedImageCacheRef: translation.translatedImageCacheRef,
    dirtyExportPagesRef,
    exportSnapshotRef: exportSnapshotStore,
  });

  const extension = useExtensionWorkspaceBridge({
    pages: doc.pages,
    currentPage: doc.currentPage,
    userApiKey: translation.userApiKey,
    // Extension sync stays string-encoded; the local config is browser-scoped.
    modelPreference: modelPreferenceToString(translation.modelPreference),
    allowPreviewModels: translation.allowPreviewModels,
    glossary: translation.glossary,
    textStyle: translation.textStyle,
    targetLang: translation.targetLang,
    sourceLang: translation.sourceLang,
    bubbleCacheRef: translation.bubbleCacheRef,
    pageTargetCacheRef: translation.pageTargetCacheRef,
    getCurrentRemnantReview: cleaning.getCurrentRemnantReview,
    getExpectedRemnantEvidence: cleaning.getExpectedRemnantEvidence,
    getPageSourceRevision: translation.getPageSourceRevision,
    cleaningResultsByPage: cleaning.cleaningResultsByPage,
    translatedImages: translation.translatedImages,
    exportInputSignature: exportOrch.exportInputSignature,
    collectExportReviewPages: exportOrch.collectExportReviewPages,
  });

  const bubbleCacheSnapshot = translation.bubbleCacheSnapshot ?? EMPTY_BUBBLE_MAP;
  const textActions = useWorkspaceTextActions({
    pages: doc.pages,
    currentPage: doc.currentPage,
    activeBubbles: translation.activeBubbles,
    bubbleCacheRef: translation.bubbleCacheRef,
    bubbleCacheSnapshot,
    translatedImages: translation.translatedImages,
    translationCacheRevision: translation.translationCacheRevision,
    setWorkspaceLayer: toolbar.setWorkspaceLayer,
    glossary: translation.glossary,
    setGlossary: translation.setGlossary,
    cleaningResultsByPage: cleaning.cleaningResultsByPage,
    replaceBubbleText: translation.replaceBubbleText,
  });

  const translationBusy = translation.isTranslating || translation.isTranslatingAll;
  const operationBusy =
    isUiOperationBusy ||
    translationBusy ||
    Boolean(cleaning.cleaningProgress) ||
    exportOrch.isZipping ||
    exportOrch.isChoosingExport;
  const exportTriggerRef = useRef<HTMLButtonElement>(null);
  const advancedToolsTriggerRef = useRef<HTMLButtonElement>(null);

  const coordinator = useTranslationWorkspaceCoordinator({
    currentPageUrl: textActions.currentPageUrl,
    currentPageIndex: doc.currentPage,
    pagesCount: doc.pages.length,
    currentCleaningResult: cleaning.currentCleaningResult,
    hasCurrentTranslation: textActions.hasCurrentTranslation,
    reviewedPageUrls,
    setReviewedPageUrls,
    setWorkspaceLayer: toolbar.setWorkspaceLayer,
    onNavigatePage: doc.setCurrentPage,
    operationBusy,
    uiOperationLockRef,
    setIsUiOperationBusy,
    isTranslating: translation.isTranslating,
    isTranslatingAll: translation.isTranslatingAll,
    translateAllProgress: translation.translateAllProgress,
    cleaningProgress: cleaning.cleaningProgress,
    workflowPhase: translation.workflowPhase,
    translationResult: translation.translationResult,
    setTranslationResult: translation.setTranslationResult,
    importStatusMessage: doc.importStatusMessage,
    handleTranslate: translation.handleTranslate,
    handleTranslateAll: translation.handleTranslateAll,
    handleAutoOrganizeAllPages: translation.handleAutoOrganizeAllPages,
    scanTranslatedPages: translation.scanTranslatedPages,
    inspectLegacyTargets: translation.inspectLegacyTargets,
    confirmLegacyTarget: translation.confirmLegacyTarget,
    inspectReviewIssues: translation.inspectReviewIssues,
    confirmPointReview: translation.confirmPointReview,
    applyAllSuggestedReviews: translation.applyAllSuggestedReviews,
    repairWholeBook: translation.repairWholeBook,
    targetLang: translation.targetLang,
    isFocusMode: toolbar.isFocusMode,
    isFocusToolbarVisible: toolbar.isFocusToolbarVisible,
    exportTriggerRef,
    setIsMobileMenuOpen: toolbar.setIsMobileMenuOpen,
  });

  useEffect(() => {
    sessionBridgeRef.current = {
      restoreSavedSession: translation.restoreSavedSession,
      clearSavedSession: translation.clearSavedSession,
      setActiveBubbles: translation.setActiveBubbles,
      setWorkspaceLayer: toolbar.setWorkspaceLayer,
      inspectLegacyTargets: translation.inspectLegacyTargets,
      setLegacyTargetPages: coordinator.setLegacyTargetPages,
    };
  }, [
    translation.restoreSavedSession,
    translation.clearSavedSession,
    translation.setActiveBubbles,
    toolbar.setWorkspaceLayer,
    translation.inspectLegacyTargets,
    coordinator.setLegacyTargetPages,
  ]);

  const { canUndo, canRedo } = useWorkspaceShortcuts({
    pagesCount: doc.pages.length,
    onNavigatePage: doc.setCurrentPage,
    onToggleLayer: textActions.toggleOriginalTranslated,
    onTranslateCurrent: () => {
      void coordinator.handleTranslateCurrent();
    },
    canTranslate:
      !operationBusy &&
      doc.pages.length > 0,
    onOpenFindReplace: modals.openFindReplace,
    onOpenShortcuts: modals.openShortcuts,
    isFocusMode: toolbar.isFocusMode,
    onToggleFocusMode: toolbar.toggleFocusMode,
    onExitFocusMode: toolbar.exitFocusMode,
    onToggleFocusToolbar: toolbar.toggleFocusToolbar,
    onEditMask: () => modals.openMaskEditor(),
    onToggleSplitView: toolbar.toggleSplitView,
  });

  const canvasCallbacks = useWorkspaceCanvasCallbacks({
    pages: doc.pages,
    currentPage: doc.currentPage,
    currentPageUrl: textActions.currentPageUrl,
    activeBubbles: translation.activeBubbles,
    setActiveBubbles: translation.setActiveBubbles,
    bubbleCacheRef: translation.bubbleCacheRef,
    bubbleCacheSnapshot,
    cleaningResultsByPage: cleaning.cleaningResultsByPage,
    dirtyExportPagesRef,
    confirmedMissingTranslationsRef: doc.confirmedMissingTranslationsRef,
    setConfirmedPages: doc.setConfirmedPages,
    markPageDirty: translation.markPageDirty,
    setWorkspaceLayer: toolbar.setWorkspaceLayer,
    replaceBubbleText: translation.replaceBubbleText,
    translateCrop: translation.translateCrop,
    pendingTextlessMatches: doc.pendingTextlessMatches,
    setPendingTextlessMatches: doc.setPendingTextlessMatches,
    registerTextlessCleanResult: cleaning.registerTextlessCleanResult,
  });

  const remnantActions = useWorkspaceRemnantActions({
    currentPageUrl: textActions.currentPageUrl,
    currentCleaningResult: cleaning.currentCleaningResult,
    cleaningResultsByPage: cleaning.cleaningResultsByPage,
    handleRetryRegion: cleaning.handleRetryRegion,
    confirmArtworkCandidate: cleaning.confirmArtworkCandidate,
    unconfirmArtworkCandidate: cleaning.unconfirmArtworkCandidate,
  });

  const duplicateManager = useDuplicatePageManager({
    pages: doc.pages,
    setPages: doc.setPages,
    currentPage: doc.currentPage,
    bubbleCacheRef: translation.bubbleCacheRef,
    bubbleCacheSnapshot,
    translationCacheRevision: translation.translationCacheRevision,
    setActiveBubbles: translation.setActiveBubbles,
    onPageBubblesSynced: (targetUrl) => {
      translation.markPageDirty(targetUrl);
      dirtyExportPagesRef.current.add(targetUrl);
    },
    onDeletePage: doc.handleDeletePage,
  });

  const [isReadinessModalOpen, setIsReadinessModalOpen] = useState(false);
  const readinessSummary = useMemo(() => {
    void translation.translationCacheRevision;
    void cleaning.cleaningCacheRevision;
    return computeBookReadinessSummary({
      pages: doc.pages,
      bubbleCache: bubbleCacheSnapshot,
      cleaningResultsByPage: cleaning.cleaningResultsByPage,
      confirmedPages: doc.confirmedPages,
      pageTranslationFailures: translation.pageTranslationFailures,
      getRemnantInspection: (pageUrl) =>
        cleaning.getCurrentRemnantReview?.(
          pageUrl,
          cleaning.getExpectedRemnantEvidence(pageUrl),
        )?.inspection,
    });
  }, [
    doc.pages,
    doc.confirmedPages,
    bubbleCacheSnapshot,
    translation.translationCacheRevision,
    translation.pageTranslationFailures,
    cleaning,
  ]);

  const effectiveFailureGroups = useMemo(
    () =>
      resolveEffectiveFailureGroups(
        translation.failureGroups,
        translation.pageTranslationFailures,
        doc.pages,
      ),
    [translation.failureGroups, translation.pageTranslationFailures, doc.pages],
  );

  const headerProps: WorkspaceHeaderHostProps = {
    ...buildWorkspaceHeaderProps({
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
    }),
    exportTriggerRef,
    advancedToolsTriggerRef,
  };

  const canvasProps = buildWorkspaceCanvasProps({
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
  });

  const bottomStripProps = buildWorkspaceBottomStripProps({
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
    onOpenReadinessModal: () => setIsReadinessModalOpen(true),
    onCloseReadinessModal: () => setIsReadinessModalOpen(false),
    isInspectorOpen,
  });

  const modalsProps = buildWorkspaceModalsProps({
    doc,
    modals,
    cleaning,
    translation,
    exportOrch,
    textActions,
    coordinator,
    operationBusy,
    effectiveFailureGroups,
    exportSnapshotPages: exportSnapshot?.pages,
  });

  return {
    headerProps,
    canvasProps,
    bottomStripProps,
    modalsProps,
    rootProps: {
      onDragOver: doc.handleDragOver,
      onDragLeave: doc.handleDragLeave,
      onDrop: doc.handleDrop,
    },
    translateAllProgress: translation.translateAllProgress,
    isFocusMode: toolbar.isFocusMode,
  };
}
