import type { PageExportSource } from "@/lib/export/pageSource";
import { useState, useRef, useEffect, useCallback } from "react";
import { TRANSLATION_ABORT_REASON } from "@/lib/translation/requestError";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import { LRUMap } from "@/lib/lruMap";
import { undoManager } from "@/lib/undoManager";
import { LANGUAGE_POLICY_VERSION } from "@/lib/languagePolicy";
import { inspectPageOutputEligibility, type PageTargetIdentity } from "@/lib/translation/pageEligibility";
import { useBatchTranslationOrchestrator } from "@/lib/translation/batchOrchestrator";
import { useReviewRepairActions } from "@/lib/translation/reviewRepair";
import type { PageCleaningResult } from "./useCleaning";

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
import type {
  PageTranslationFailure,
  PageTranslationSuccess,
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
import {
  useTranslationSessionPersistence,
  TRANSLATED_IMAGE_CACHE_LIMIT,
} from "@/hooks/useTranslationSessionPersistence";
import { useTranslationCropAndRender } from "@/hooks/useTranslationCropAndRender";
import { useTranslationOverlaySync } from "@/hooks/useTranslationOverlaySync";
import {
  runTranslationResidueCleanup,
  useTranslationSinglePageAction,
} from "@/hooks/useTranslationSinglePageAction";
import { preserveManualStyleProfiles } from "@/lib/colorMatching/resolveTextStyle";

export {
  deduplicateBubbleSFX,
  sendDesktopNotification,
  enrichBubblesWithColorProfiles,
  preserveManualStyleProfiles,
};

interface UseTranslationProps {
  pageSourceFingerprints?: Map<string, string>;
  currentPage: number;
  pages: string[];
  /** Stable identities matching `pages` order, used for compact persistence. */
  pageIds?: (string | undefined)[];
  /** Display names matching `pages` order, persisted with saved sessions. */
  pageNames?: string[];
  pageExportSources?: PageExportSource[];
  /** Origin URLs matching `pages` order, persisted with saved sessions. */
  pageOriginUrls?: (string | undefined)[];
  pageReaderImageUrls?: (string | undefined)[];
  viewMode: "single" | "scroll";
  preparePageForTranslation: (
    pageUrl: string,
    pageIndex: number,
    signal?: AbortSignal,
  ) => Promise<PreparedTranslationPage>;
  getCleanedPageUrl?: (pageUrl: string) => string | undefined;
  onPageDirtied?: (pageUrl: string) => void;
  /** Translation-driven second-pass cleanup: inpaint leftover ink inside these bubble boxes. */
  onTranslationResidueCleanup?: (
    pageUrl: string,
    boxes: readonly (readonly [number, number, number, number])[],
  ) => Promise<unknown> | void;
  /** Batch workers translating pages concurrently. Default 1 (sequential). */
  parallelPages?: number;
  cleaningResultsByPage?: Map<string, PageCleaningResult>;
  /** Maximum pages to clean ahead in batch translation. Default 1 (WP-3.2 1-Step Prefetch Pipeline). */
  prefetchCap?: number;
}

export function useTranslation({
  pageSourceFingerprints,
  currentPage,
  pages,
  pageIds,
  pageNames,
  pageExportSources,
  pageOriginUrls,
  pageReaderImageUrls,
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
  prefetchCapRef.current = prefetchCap;
  const cleaningResultsByPageRef = useRef(cleaningResultsByPage);
  cleaningResultsByPageRef.current = cleaningResultsByPage;
  const getCleanedPageUrlRef = useRef(getCleanedPageUrl);
  getCleanedPageUrlRef.current = getCleanedPageUrl;
  const onTranslationResidueCleanupRef = useRef(onTranslationResidueCleanup);
  onTranslationResidueCleanupRef.current = onTranslationResidueCleanup;

  const preparedSourceFingerprintsRef = useRef(new Map<string, string>());
  const suppliedSourceFingerprintsRef = useRef(pageSourceFingerprints);
  suppliedSourceFingerprintsRef.current = pageSourceFingerprints;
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
  targetLangRef.current = targetLang;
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
  const [pageTranslationFailures, setPageTranslationFailures] = useState<
    Record<string, PageTranslationFailure>
  >({});
  const [pageTranslationSuccesses, setPageTranslationSuccesses] = useState<
    Record<string, PageTranslationSuccess>
  >({});

  const clearPageTranslationFailure = useCallback((pageUrl: string) => {
    setPageTranslationFailures((prev) => {
      if (!prev[pageUrl]) return prev;
      const next = { ...prev };
      delete next[pageUrl];
      return next;
    });
  }, []);

  const activePageRef = useRef("");
  useEffect(() => {
    if (pages.length > 0) {
      activePageRef.current = pages[currentPage];
    }
  }, [currentPage, pages]);

  // Per-page bubble cache, keyed by image data URL so it survives reordering
  const bubbleCacheRef = useRef<Map<string, TranslatedBubble[]>>(new Map());
  const pageTargetCacheRef = useRef<Map<string, PageTargetIdentity>>(new Map());
  const renderedOutputEvidenceRef = useRef(
    new Map<string, { url: string; signature: string; backgroundUrl: string }>(),
  );
  const renderedSignature = useCallback(
    (pageUrl: string, bubbles: TranslatedBubble[], backgroundUrl: string) =>
      JSON.stringify([
        getPageSourceRevision(pageUrl) ?? null,
        pageTargetCacheRef.current.get(pageUrl) ?? null,
        LANGUAGE_POLICY_VERSION,
        backgroundUrl,
        textStyleRef.current,
        bubbles.map(({ render, ...bubble }) => {
          void render;
          return bubble;
        }),
      ]),
    [getPageSourceRevision, textStyleRef],
  );
  const getCurrentRenderedOutput = useCallback(
    (pageUrl: string) => {
      const evidence = renderedOutputEvidenceRef.current.get(pageUrl);
      const bubbles = bubbleCacheRef.current.get(pageUrl);
      if (
        !evidence ||
        !bubbles ||
        translatedImageCacheRef.current.get(pageUrl) !== evidence.url ||
        evidence.signature !== renderedSignature(pageUrl, bubbles, evidence.backgroundUrl)
      ) {
        return undefined;
      }
      return { url: evidence.url, signature: evidence.signature };
    },
    [renderedSignature],
  );
  const getPageTargetLanguage = useCallback((pageUrl: string) => {
    const identity = pageTargetCacheRef.current.get(pageUrl);
    return identity?.policyVersion === LANGUAGE_POLICY_VERSION ? identity.targetId : undefined;
  }, []);

  // Per-page final translated image dataUrl cache — LRU-bounded so very long
  // books don't hold every rendered page in memory; exports re-render evicted
  // pages from the bubble cache on demand.
  const translatedImageCacheRef = useRef<LRUMap<string, string>>(
    new LRUMap<string, string>(TRANSLATED_IMAGE_CACHE_LIMIT),
  );
  // Pages whose translation completed (success or clean-only). Survives LRU
  // eviction so batch re-runs don't re-translate evicted pages.
  const completedPagesRef = useRef<Set<string>>(new Set());

  // Monotonic per-page revision tracking for robust autosave concurrency
  const pageRevisionsRef = useRef<Map<string, number>>(new Map());

  const onPageDirtiedRef = useRef(onPageDirtied);
  useEffect(() => {
    onPageDirtiedRef.current = onPageDirtied;
  }, [onPageDirtied]);

  const [translatedImages, setTranslatedImages] = useState<Map<string, string>>(
    new Map(),
  );

  const markPageDirty = useCallback((pageUrl: string, evictRenderCache: boolean = true) => {
    const nextRev = (pageRevisionsRef.current.get(pageUrl) ?? 0) + 1;
    pageRevisionsRef.current.set(pageUrl, nextRev);
    if (evictRenderCache) {
      renderedOutputEvidenceRef.current.delete(pageUrl);
      translatedImageCacheRef.current.delete(pageUrl);
      setTranslatedImages(new Map(translatedImageCacheRef.current));
    }
    setCacheRevision((rev) => rev + 1);
    onPageDirtiedRef.current?.(pageUrl);
  }, []);

  const getPageRevision = useCallback((pageUrl: string): number => {
    return pageRevisionsRef.current.get(pageUrl) ?? 0;
  }, []);

  const getPageSignature = useCallback((pageUrl: string): string => {
    const rev = pageRevisionsRef.current.get(pageUrl) ?? 0;
    return `rev-${rev}`;
  }, []);

  const getManualBubblesForPage = (pageUrl: string): TranslatedBubble[] => {
    const cachedBubbles = bubbleCacheRef.current.get(pageUrl);
    if (cachedBubbles) {
      return cachedBubbles.filter((bubble) => bubble.isManual || bubble.deleted);
    }
    if (activePageRef.current === pageUrl) {
      return activeBubbles.filter((bubble) => bubble.isManual || bubble.deleted);
    }
    return [];
  };

  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;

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
    getPageTargetLanguage,
    inspectPageOutputEligibility: (pageUrl: string) =>
      inspectPageOutputEligibility({
        targetIdentity: pageTargetCacheRef.current.get(pageUrl),
        points: (bubbleCacheRef.current.get(pageUrl) ?? []).map((bubble, index) => ({
          id: String(index),
          text: bubble.t || bubble.translated || "",
          sourceText: bubble.original_text,
          deleted: bubble.deleted,
        })),
        sourceRevision: getPageSourceRevision(pageUrl),
      }),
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
