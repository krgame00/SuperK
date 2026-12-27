import { useState, useRef, useEffect, useCallback } from "react";
import { TRANSLATION_ABORT_REASON } from "@/lib/translation/requestError";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import { undoManager } from "@/lib/undoManager";
import { useBatchTranslationOrchestrator } from "@/lib/translation/batchOrchestrator";
import { useReviewRepairActions } from "@/lib/translation/reviewRepair";

export type {
  SaveStatus,
  TranslationWorkflowPhase,
  BatchPageFailure,
  PageTranslationFailure,
  PageTranslationSuccess,
  BatchPerformanceMetrics,
  TranslateAllSummary,
  LegacyTargetPage,
  PreparedTranslationPage,
} from "@/lib/translation/types";
import {
  deduplicateBubbleSFX,
  sendDesktopNotification,
  enrichBubblesWithColorProfiles,
} from "@/lib/translation/runtimeHelpers";
import { useTranslationPreferences } from "@/hooks/useTranslationPreferences";
import { useTranslationBatchRuntime } from "@/hooks/useTranslationBatchRuntime";
import { useTranslationDiagnostics } from "@/hooks/useTranslationDiagnostics";
import { useTranslationPageRunner } from "@/hooks/useTranslationPageRunner";
import { useTranslationSessionPersistence } from "@/hooks/useTranslationSessionPersistence";
import { useTranslationCropAndRender } from "@/hooks/useTranslationCropAndRender";
import { useTranslationOverlaySync } from "@/hooks/useTranslationOverlaySync";
import { useTranslationPageCaches } from "@/hooks/useTranslationPageCaches";
import {
  runTranslationResidueCleanup,
  useTranslationSinglePageAction,
} from "@/hooks/useTranslationSinglePageAction";
import { preserveManualStyleProfiles } from "@/lib/colorMatching/resolveTextStyle";
import type { UseTranslationProps } from "@/hooks/useTranslationTypes";

export {
  deduplicateBubbleSFX,
  sendDesktopNotification,
  enrichBubblesWithColorProfiles,
  preserveManualStyleProfiles,
};

export function useTranslation({
  pageSourceFingerprints,
  currentPage,
  pages,
  pageIds,
  pageNames,
  pageExportSources,
  pageOriginUrls,
  pageReaderImageUrls,
  pageDuplicateMeta,
  viewMode,
  preparePageForTranslation,
  getCleanedPageUrl,
  onPageDirtied,
  onTranslationResidueCleanup,
  parallelPages,
  cleaningResultsByPage,
  prefetchCap,
}: UseTranslationProps) {
  const prefetchCapRef = useRef(prefetchCap);
  const cleaningResultsByPageRef = useRef(cleaningResultsByPage);
  const getCleanedPageUrlRef = useRef(getCleanedPageUrl);
  const onTranslationResidueCleanupRef = useRef(onTranslationResidueCleanup);
  const preparedSourceFingerprintsRef = useRef(new Map<string, string>());
  const suppliedSourceFingerprintsRef = useRef(pageSourceFingerprints);
  useEffect(() => {
    prefetchCapRef.current = prefetchCap;
    cleaningResultsByPageRef.current = cleaningResultsByPage;
    getCleanedPageUrlRef.current = getCleanedPageUrl;
    onTranslationResidueCleanupRef.current = onTranslationResidueCleanup;
    suppliedSourceFingerprintsRef.current = pageSourceFingerprints;
  }, [prefetchCap, cleaningResultsByPage, getCleanedPageUrl, onTranslationResidueCleanup, pageSourceFingerprints]);
  const getPageSourceRevision = useCallback(
    (pageUrl: string): string | undefined =>
      suppliedSourceFingerprintsRef.current?.get(pageUrl) ??
      preparedSourceFingerprintsRef.current.get(pageUrl),
    [],
  );
  const lastCropOutcomeRef = useRef<string | undefined>(undefined);

  const {
    isTranslatingAll,
    setIsTranslatingAll,
    isTranslatingAllRef,
    translateAllProgress,
    setTranslateAllProgress,
    translationStopwatchRef,
    cancelTranslateAllRef,
    batchFailures,
    setBatchFailures,
    batchPerformanceMetrics,
    setBatchPerformanceMetrics,
    failureGroupSequenceRef,
    quotaCooldownByGroup,
    setQuotaCooldownByGroup,
    workflowPhase,
    setWorkflowPhase,
    autoProceedOnReview,
    setAutoProceedOnReview,
    reviewFlaggedPages,
    setReviewFlaggedPages,
    userApprovedReviewPagesRef,
    inFlightConcurrentPagesRef,
    lastTranslateAllSummaryRef,
    handleTranslateAllRef,
    failureGroups,
  } = useTranslationBatchRuntime();

  const runResidueCleanup = (
    pageUrl: string,
    bubbles: ReadonlyArray<{ box?: unknown }>,
  ) =>
    runTranslationResidueCleanup(
      pageUrl,
      bubbles,
      onTranslationResidueCleanupRef,
      isTranslatingAllRef,
    );

  const translationOperationLockRef = useRef(false);
  const suppressedOverlayPagesRef = useRef(new Set<string>());
  // Aborts in-flight fetches as soon as the user cancels (or unmounts),
  // instead of letting the current page run to completion.
  const translationAbortRef = useRef<AbortController | null>(null);
  // Aborts the explicit whole-book repair; independent from translation runs.
  const bookRepairAbortRef = useRef<AbortController | null>(null);

  const [targetLang, setTargetLang] = useState("Thai");
  const targetLangRef = useRef(targetLang);
  useEffect(() => { targetLangRef.current = targetLang; }, [targetLang]);
  const [sourceLang, setSourceLang] = useState("auto");

  const {
    modelPreference,
    setModelPreference,
    allowPreviewModels,
    setAllowPreviewModels,
    textStyle,
    setTextStyleState,
    textStyleRef,
    sfxMode,
    setSfxModeState,
    sfxModeRef,
    applySfxPolicyToBubbles,
    userApiKey,
    setUserApiKey,
    glossary,
    glossaryRef,
    updateGlossary,
    autoLearnGlossary,
    updateAutoLearnGlossary,
    pronounMatrix,
    pronounMatrixRef,
    updatePronounMatrix,
    autoFitBubbleContour,
    updateAutoFitBubbleContour,
    batchParallelPages,
    batchParallelPagesRef,
    updateBatchParallelPages,
    autoLearnCandidates,
  } = useTranslationPreferences({ parallelPages });

  const [nsfwBypassMode, setNsfwBypassMode] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const [translationResult, setTranslationResult] = useState<string | null>(null);
  const [showTranslate, setShowTranslate] = useState(false);
  const [activeBubbles, setActiveBubbles] = useState<TranslatedBubble[]>([]);
  const [cacheRevision, setCacheRevision] = useState(0);

  const {
    pageTranslationFailures,
    setPageTranslationFailures,
    pageTranslationSuccesses,
    setPageTranslationSuccesses,
    clearPageTranslationFailure,
    activePageRef,
    bubbleCacheRef,
    bubbleCacheSnapshot,
    pageTargetCacheRef,
    renderedOutputEvidenceRef,
    renderedSignature,
    getCurrentRenderedOutput,
    getPageTargetLanguage,
    translatedImageCacheRef,
    completedPagesRef,
    pageRevisionsRef,
    translatedImages,
    setTranslatedImages,
    markPageDirty,
    getPageRevision,
    getPageSignature,
    getManualBubblesForPage,
    inspectPageOutputEligibilityForUrl,
  } = useTranslationPageCaches({
    pages,
    currentPage,
    activeBubbles,
    setCacheRevision,
    getPageSourceRevision,
    textStyleRef,
    onPageDirtied,
  });

  const pagesRef = useRef(pages);
  const currentPageRef = useRef(currentPage);
  useEffect(() => { pagesRef.current = pages; currentPageRef.current = currentPage; }, [pages, currentPage]);

  const { setTextStyle, setSfxMode, clearVisibleTranslation } = useTranslationOverlaySync({
    pages,
    pagesRef,
    currentPage,
    viewMode,
    isTranslating,
    isTranslatingAll,
    textStyle,
    setTextStyleState,
    textStyleRef,
    sfxModeRef,
    setSfxModeState,
    activeBubbles,
    setActiveBubbles,
    activePageRef,
    bubbleCacheRef,
    translatedImageCacheRef,
    suppressedOverlayPagesRef,
    targetLangRef,
    setTranslationResult,
    setCacheRevision,
    markPageDirty,
    getPageTargetLanguage,
  });

  const {
    saveStatus,
    saveError,
    restoreSavedSession,
    retrySaveSession,
    clearSavedSession,
  } = useTranslationSessionPersistence({
    pages,
    pagesRef,
    currentPage,
    currentPageRef,
    pageIds,
    pageNames,
    pageExportSources,
    pageOriginUrls,
    pageReaderImageUrls,
    pageDuplicateMeta,
    activeBubbles,
    setActiveBubbles,
    cacheRevision,
    setCacheRevision,
    activePageRef,
    bubbleCacheRef,
    pageTargetCacheRef,
    translatedImageCacheRef,
    setTranslatedImages,
    pageRevisionsRef,
    completedPagesRef,
    getPageSourceRevision,
    getPageTargetLanguage,
    markPageDirty,
  });

  const {
    sizeNewTranslatedBubbles,
    translateCrop,
    renderAndCacheTranslation,
    cacheBackgroundOnly,
  } = useTranslationCropAndRender({
    pages,
    pagesRef,
    currentPage,
    viewMode,
    activeBubbles,
    setActiveBubbles,
    activePageRef,
    bubbleCacheRef,
    pageTargetCacheRef,
    translatedImageCacheRef,
    setTranslatedImages,
    renderedOutputEvidenceRef,
    renderedSignature,
    pageRevisionsRef,
    completedPagesRef,
    suppressedOverlayPagesRef,
    cleaningResultsByPageRef,
    targetLangRef,
    sfxModeRef,
    textStyleRef,
    glossaryRef,
    pronounMatrixRef,
    sourceLang,
    modelPreference,
    userApiKey,
    allowPreviewModels,
    setIsTranslating,
    setTranslationResult,
    setShowTranslate,
    setCacheRevision,
    getPageRevision,
    markPageDirty,
  });

  const buildPreviousPagesContext = useCallback((): string | undefined => {
    return undefined;
  }, []);

  const { performTranslation } = useTranslationPageRunner({
    activePageRef,
    allowPreviewModels,
    applySfxPolicyToBubbles,
    autoLearnCandidates,
    bubbleCacheRef,
    cacheBackgroundOnly,
    cleaningResultsByPageRef,
    clearPageTranslationFailure,
    completedPagesRef,
    getManualBubblesForPage,
    getPageSourceRevision,
    glossaryRef,
    lastCropOutcomeRef,
    markPageDirty,
    modelPreference,
    nsfwBypassMode,
    pageTargetCacheRef,
    pagesRef,
    preparedSourceFingerprintsRef,
    pronounMatrixRef,
    renderAndCacheTranslation,
    renderedOutputEvidenceRef,
    runResidueCleanup,
    setPageTranslationFailures,
    setPageTranslationSuccesses,
    setShowTranslate,
    setTranslationResult,
    sfxModeRef,
    sizeNewTranslatedBubbles,
    sourceLang,
    targetLangRef,
    translatedImageCacheRef,
    userApiKey,
  });

  const { handleTranslate } = useTranslationSinglePageAction({
    pages,
    currentPage,
    isTranslating,
    isTranslatingAll,
    modelPreference,
    nsfwBypassMode,
    translationOperationLockRef,
    translationAbortRef,
    targetLangRef,
    suppressedOverlayPagesRef,
    setIsTranslating,
    setWorkflowPhase,
    setTranslationResult,
    clearVisibleTranslation,
    preparePageForTranslation,
    performTranslation,
  });

  // Wave 0 Phase 3 (God-file split): batch orchestration lives in
  // lib/translation/batchOrchestrator.ts; state/refs stay in this hook.
  const {
    handleTranslateAll,
    retryFailedPages,
    retryFailureGroup,
    cancelTranslateAll,
  } = useBatchTranslationOrchestrator({
    setTranslationResult,
    translationAbortRef,
    translationOperationLockRef,
    translationStopwatchRef,
    cancelTranslateAllRef,
    lastTranslateAllSummaryRef,
    handleTranslateAllRef,
    failureGroupSequenceRef,
    isTranslatingAll,
    isTranslatingAllRef,
    setIsTranslatingAll,
    setTranslateAllProgress,
    setBatchPerformanceMetrics,
    batchFailures,
    setBatchFailures,
    quotaCooldownByGroup,
    setQuotaCooldownByGroup,
    pagesRef,
    preparePageForTranslation,
    performTranslation,
    targetLangRef,
    userApiKey,
    modelPreference,
    allowPreviewModels,
    nsfwBypassMode,
    isTranslating,
    glossaryRef,
    pronounMatrixRef,
    sfxModeRef,
    clearVisibleTranslation,
    suppressedOverlayPagesRef,
    pages,
    bubbleCacheRef,
    setActiveBubbles,
    activeBubbles,
    markPageDirty,
    undoManager,
    completedPagesRef,
    inFlightConcurrentPagesRef,
    prefetchCapRef,
    batchParallelPagesRef,
    parallelPages,
    userApprovedReviewPagesRef,
    autoProceedOnReview,
    setReviewFlaggedPages,
  });

  // Unmount: stop in-flight translation and repair work immediately.
  useEffect(() => () => {
    translationAbortRef.current?.abort(TRANSLATION_ABORT_REASON.unmount);
    bookRepairAbortRef.current?.abort(TRANSLATION_ABORT_REASON.unmount);
  }, []);
  // Keep the retry callbacks targeting the latest batch runner.
  useEffect(() => {
    handleTranslateAllRef.current = handleTranslateAll;
  });

  const {
    invalidatePageTranslation,
    refreshPageTranslation,
    inspectTranslatedPages,
    scanTranslatedPages,
    inspectLegacyTargets,
    confirmLegacyTarget,
    flushMemory,
    resizeSavedText,
  } = useTranslationDiagnostics({
    pages,
    currentPage,
    viewMode,
    activeBubbles,
    isTranslating,
    isTranslatingAll,
    pagesRef,
    currentPageRef,
    activePageRef,
    targetLangRef,
    textStyleRef,
    bubbleCacheRef,
    pageTargetCacheRef,
    translatedImageCacheRef,
    completedPagesRef,
    pageRevisionsRef,
    suppressedOverlayPagesRef,
    translationOperationLockRef,
    setTranslatedImages,
    setCacheRevision,
    setActiveBubbles,
    setTranslationResult,
    getPageTargetLanguage,
    getPageRevision,
    markPageDirty,
    renderAndCacheTranslation,
  });

  // Wave 0 Phase 2 (God-file split): review/repair actions live in
  // lib/translation/reviewRepair.ts and receive this hook's refs/values.
  const {
    inspectReviewIssues,
    confirmPointReview,
    repairWholeBook,
    cancelWholeBookRepair,
    applyAllSuggestedReviews,
    confirmAllPageReviews,
    replaceBubbleText,
    isRepairingBook,
  } = useReviewRepairActions({
    setCacheRevision,
    bubbleCacheRef,
    translatedImageCacheRef,
    activePageRef,
    pageTargetCacheRef,
    glossaryRef,
    bookRepairAbortRef,
    pagesRef,
    preparedSourceFingerprintsRef,
    translationOperationLockRef,
    getCleanedPageUrlRef,
    activeBubbles,
    setActiveBubbles,
    setTranslatedImages,
    targetLang,
    userApiKey,
    modelPreference,
    allowPreviewModels,
    glossary,
    isTranslating,
    isTranslatingAll,
    markPageDirty,
    getPageSourceRevision,
    getPageTargetLanguage,
    renderAndCacheTranslation,
  });

  return {
    targetLang, setTargetLang,
    sourceLang, setSourceLang,
    modelPreference, setModelPreference,
    allowPreviewModels,
    setAllowPreviewModels,
    textStyle, setTextStyle,
    sfxMode, setSfxMode,
    buildPreviousPagesContext,
    nsfwBypassMode, setNsfwBypassMode,
    isTranslating,
    translationResult, setTranslationResult,
    showTranslate, setShowTranslate,
    handleTranslate,
    isTranslatingAll,
    translateAllProgress,
    batchPerformanceMetrics,
    handleTranslateAll,
    lastTranslateAllSummaryRef,
    cancelTranslateAll,
    translateCrop,
    activeBubbles, setActiveBubbles,
    pageTranslationFailures,
    pageTranslationSuccesses,
    clearPageTranslationFailure,
    cacheRevision,
    translatedImages,
    translatedImageCacheRef,
    bubbleCacheRef,
    pageTargetCacheRef,
    bubbleCacheSnapshot,
    getPageTargetLanguage,
    inspectPageOutputEligibility: inspectPageOutputEligibilityForUrl,
    textStyleRef,
    userApiKey,
    setUserApiKey,
    glossary,
    setGlossary: updateGlossary,
    autoLearnGlossary,
    setAutoLearnGlossary: updateAutoLearnGlossary,
    pronounMatrix,
    setPronounMatrix: updatePronounMatrix,
    autoFitBubbleContour,
    setAutoFitBubbleContour: updateAutoFitBubbleContour,
    parallelPages: batchParallelPages,
    setParallelPages: updateBatchParallelPages,
    restoreSavedSession,
    clearSavedSession,
    saveStatus,
    saveError,
    retrySaveSession,
    workflowPhase,
    batchFailures,
    failureGroups,
    retryFailedPages,
    retryFailureGroup,
    quotaCooldownByGroup,
    autoProceedOnReview,
    setAutoProceedOnReview,
    invalidatePageTranslation,
    refreshPageTranslation,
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
    reviewFlaggedPages,
    replaceBubbleText,
    markPageDirty,
    getPageRevision,
    getPageSignature,
    flushMemory,
    resizeSavedText,
    getPageSourceRevision,
    getCurrentRenderedOutput,
  };
}
