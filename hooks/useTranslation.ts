import type { PageExportSource } from "@/lib/export/pageSource";
import { useState, useRef, useEffect, useCallback } from "react";
import {
  isExplicitUserCancelError,
  isSilentAbortError,
  TRANSLATION_ABORT_REASON,
} from "@/lib/translation/requestError";

import { applyTranslationOverlay } from "@/lib/translationOverlay";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import {
  applyLiveSfxPolicy,
  type SfxMode,
} from "@/lib/translation/sfxPolicy";
import { LRUMap } from "@/lib/lruMap";
import { showSupplementFailureToast } from "@/lib/notify/supplementFailureToast";
import { undoManager } from "@/lib/undoManager";
import { manualSourceSizing } from "@/lib/sourceTextSize";
import { restoreSizing, snapshotSizing, type SizeSnapshot } from "@/lib/savedTextSizing";
import { LANGUAGE_POLICY_VERSION } from "@/lib/languagePolicy";
import { inspectPageOutputEligibility, type PageTargetIdentity } from "@/lib/translation/pageEligibility";
import { useBatchTranslationOrchestrator } from "@/lib/translation/batchOrchestrator";
import { useReviewRepairActions } from "@/lib/translation/reviewRepair";
import type { PageCleaningResult } from "./useCleaning";
import { logError } from "@/lib/logger/clientLogger";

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
import { onWorkspaceEvent } from "@/lib/state/workspaceEventBus";
import {
  setWorkspaceSetting,
} from "@/lib/state/workspaceSettingsStore";
import {
  reviewApiKeyProvider,
  useTranslationPreferences,
} from "@/hooks/useTranslationPreferences";
import { useTranslationBatchRuntime } from "@/hooks/useTranslationBatchRuntime";
import { useTranslationDiagnostics } from "@/hooks/useTranslationDiagnostics";
import { useTranslationPageRunner } from "@/hooks/useTranslationPageRunner";
import { useTranslationSessionPersistence, TRANSLATED_IMAGE_CACHE_LIMIT } from "@/hooks/useTranslationSessionPersistence";
import { useTranslationCropAndRender } from "@/hooks/useTranslationCropAndRender";
export { deduplicateBubbleSFX, sendDesktopNotification, enrichBubblesWithColorProfiles };
interface UseTranslationProps {
  pageSourceFingerprints?: Map<string,string>;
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

import { preserveManualStyleProfiles } from "@/lib/colorMatching/resolveTextStyle";
export { preserveManualStyleProfiles };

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
  const runResidueCleanup = async (
    pageUrl: string,
    bubbles: ReadonlyArray<{ box?: unknown }>,
  ) => {
    const cleanup = onTranslationResidueCleanupRef.current;
    if (!cleanup) return;
    const boxes = bubbles
      .map((b) =>
        Array.isArray(b?.box) && b.box.length === 4
          ? ([...b.box] as [number, number, number, number])
          : undefined,
      )
      .filter(
        (b): b is [number, number, number, number] =>
          b !== undefined && b.every((v) => Number.isFinite(v)),
      );
    if (boxes.length === 0) return;
    try {
      await cleanup(pageUrl, boxes);
    } catch (err) {
      console.warn("[Translation] residue cleanup failed:", err);
      // A skipped residue pass still leaves a usable page, but the user must
      // know the cleanup did not run and be able to retry it on demand.
      if (!isTranslatingAllRef.current) {
        void showSupplementFailureToast({
          id: "residue-cleanup",
          title: "ล้างเศษหมึกไม่สำเร็จ",
          detail: `${err instanceof Error ? err.message : "ไม่ทราบสาเหตุ"} · ภาพแปลยังใช้งานได้`,
          onRetry: () => {
            void runResidueCleanup(pageUrl, bubbles);
          },
        });
      }
    }
  };
  const preparedSourceFingerprintsRef = useRef(new Map<string,string>());
  const suppliedSourceFingerprintsRef = useRef(pageSourceFingerprints);
  suppliedSourceFingerprintsRef.current = pageSourceFingerprints;
  const getPageSourceRevision = useCallback((pageUrl:string):string|undefined=>
    suppliedSourceFingerprintsRef.current?.get(pageUrl) ?? preparedSourceFingerprintsRef.current.get(pageUrl),[]);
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

  useEffect(() => {
    textStyleRef.current = textStyle;
    activeBubbles.forEach(b => {
      if (typeof b.render === 'function') b.render();
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; textStyleRef is a stable ref from useTranslationPreferences.
  }, [textStyle, activeBubbles]);


  const activePageRef = useRef("");
  useEffect(() => {
    if (pages.length > 0) {
      activePageRef.current = pages[currentPage];
    }
  }, [currentPage, pages]);

  // Per-page bubble cache, keyed by image data URL so it survives reordering
  const bubbleCacheRef = useRef<Map<string, TranslatedBubble[]>>(new Map());
  const pageTargetCacheRef = useRef<Map<string, PageTargetIdentity>>(new Map());
  const renderedOutputEvidenceRef = useRef(new Map<string,{url:string;signature:string;backgroundUrl:string}>());
  const renderedSignature = useCallback((pageUrl:string,bubbles:TranslatedBubble[],backgroundUrl:string)=>JSON.stringify([
    getPageSourceRevision(pageUrl)??null,pageTargetCacheRef.current.get(pageUrl)??null,LANGUAGE_POLICY_VERSION,
    backgroundUrl,textStyleRef.current,bubbles.map(({render,...bubble})=>{void render;return bubble;}),
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; textStyleRef is a stable ref from useTranslationPreferences.
  ]),[getPageSourceRevision]);
  const getCurrentRenderedOutput = useCallback((pageUrl:string)=>{
    const evidence = renderedOutputEvidenceRef.current.get(pageUrl);
    const bubbles = bubbleCacheRef.current.get(pageUrl);
    if (!evidence || !bubbles || translatedImageCacheRef.current.get(pageUrl) !== evidence.url || evidence.signature !== renderedSignature(pageUrl,bubbles,evidence.backgroundUrl)) return undefined;
    return {url:evidence.url,signature:evidence.signature};
  },[renderedSignature]);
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

  const setTextStyle = useCallback((update: typeof textStyle | ((previous: typeof textStyle)=>typeof textStyle))=>{
    const before = textStyleRef.current;
    const after = typeof update === 'function' ? update(before) : update;
    textStyleRef.current = after;
    setTextStyleState(after);
    if (before.fontSizeMultiplier === after.fontSizeMultiplier) {
      if (
        before.fontFamily !== after.fontFamily ||
        before.textColor !== after.textColor ||
        before.textOutline !== after.textOutline ||
        JSON.stringify(before.categoryFonts ?? {}) !== JSON.stringify(after.categoryFonts ?? {})
      ) {
        for (const pageUrl of bubbleCacheRef.current.keys()) {
          markPageDirty(pageUrl);
        }
      }
      return;
    }
    const entries: Array<{pageUrl:string;bubble:TranslatedBubble;before:SizeSnapshot;after:SizeSnapshot}> = [];
    for (const [pageUrl,bubbles] of bubbleCacheRef.current) {
      for (const bubble of bubbles) {
        if (bubble.deleted) continue;
        const snapshot = snapshotSizing(bubble);
        bubble.sourceSizing = manualSourceSizing(bubble.sourceSizing,bubble.box);
        delete bubble.layoutSnapshot;
        entries.push({pageUrl,bubble,before:snapshot,after:snapshotSizing(bubble)});
      }
      markPageDirty(pageUrl);
    }
    const apply = (side:'before'|'after',multiplier:number)=>{
      const style = {...textStyleRef.current,fontSizeMultiplier:multiplier};
      textStyleRef.current = style;setTextStyleState(style);
      const touched = new Set<string>();
      for (const entry of entries) {restoreSizing(entry.bubble,entry[side]);entry.bubble.render?.();touched.add(entry.pageUrl);}
      touched.forEach(url=>markPageDirty(url));
    };
    undoManager.push({label:'ปรับขนาดข้อความทั้งหมด',undo:()=>apply('before',before.fontSizeMultiplier),redo:()=>apply('after',after.fontSizeMultiplier)});
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; textStyleRef and setTextStyleState have stable identities from useTranslationPreferences.
  }, [markPageDirty]);

  const setSfxMode = useCallback(
    (mode: SfxMode) => {
      sfxModeRef.current = mode;
      setSfxModeState(mode);
      setWorkspaceSetting("sfxPolicy", mode);

      // 1. Immediately apply policy across all pages in the bubble cache
      for (const [pageUrl, bubbles] of bubbleCacheRef.current.entries()) {
        applyLiveSfxPolicy(bubbles, mode);
        markPageDirty(pageUrl);
      }

      // 2. Reactively update activeBubbles state
      setActiveBubbles((prev) => {
        if (!prev || prev.length === 0) return prev;
        return applyLiveSfxPolicy([...prev], mode);
      });

      // 3. Immediately re-render canvas overlay on the active page
      const currentUrl = activePageRef.current;
      if (currentUrl) {
        const currentBubbles = bubbleCacheRef.current.get(currentUrl) ?? activeBubbles;
        const pageIndex = pagesRef.current.indexOf(currentUrl);
        const renderTarget =
          getPageTargetLanguage(currentUrl) || targetLangRef.current || "th";
        void applyTranslationOverlay({
          bubbles: currentBubbles,
          viewMode,
          currentPage: pageIndex >= 0 ? pageIndex : currentPage,
          setTranslationResult,
          textStyleRef,
          pageKeyOverride: currentUrl,
          onBubblesMutated: () => markPageDirty(currentUrl),
          targetLanguage: renderTarget,
          reviewApiKeyProvider,
        });
      }

      setCacheRevision((rev) => rev + 1);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; textStyleRef, sfxModeRef, and setSfxModeState have stable identities from useTranslationPreferences.
    [markPageDirty, getPageTargetLanguage, viewMode, currentPage, activeBubbles],
  );

  const getPageRevision = useCallback((pageUrl: string): number => {
    return pageRevisionsRef.current.get(pageUrl) ?? 0;
  }, []);

  const getPageSignature = useCallback((pageUrl: string): string => {
    const rev = pageRevisionsRef.current.get(pageUrl) ?? 0;
    return `rev-${rev}`;
  }, []);
  const [translatedImages, setTranslatedImages] = useState<Map<string, string>>(
    new Map(),
  );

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

  // When currentPage or typography style changes, restore cached bubbles and re-apply overlay
  useEffect(() => {
    if (pages.length === 0) return;
    const currentKey = pages[currentPage];
    if (suppressedOverlayPagesRef.current.has(currentKey)) {
      setActiveBubbles((previous) => previous.length > 0 ? [] : previous);
      return;
    }
    // Refresh the viewed page's LRU recency so it can't be evicted while
    // the user is looking at it.
    translatedImageCacheRef.current.get(currentKey);
    const cached = bubbleCacheRef.current.get(currentKey);
    if (cached && cached.length > 0) {
      setActiveBubbles(cached);
      // Small delay so the DOM (pageContainer + img) is rendered first
      const timer = setTimeout(() => {
        if (suppressedOverlayPagesRef.current.has(currentKey)) return;
        applyTranslationOverlay({
          bubbles: cached,
          viewMode,
          currentPage,
          setTranslationResult,
          textStyleRef,
          pageKeyOverride: currentKey,
          onBubblesMutated: () => markPageDirty(currentKey),
          targetLanguage: getPageTargetLanguage(currentKey) || targetLangRef.current || "th",
          reviewApiKeyProvider,
        });
      }, 100);
      return () => clearTimeout(timer);
    } else {
      setActiveBubbles((prev) => (prev.length === 0 ? prev : []));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; textStyleRef is a stable ref from useTranslationPreferences.
  }, [
    currentPage,
    pages,
    viewMode,
    getPageTargetLanguage,
    isTranslating,
    isTranslatingAll,
    activeBubbles,
    markPageDirty,
    textStyle.fontFamily,
    textStyle.textColor,
    textStyle.textOutline,
  ]);

  // Handle external overlay refresh requests (e.g. split view toggles, comparison mode switches, panel remounts)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const handleOverlayRefresh = () => {
      if (pages.length === 0) return;
      const currentKey = activePageRef.current || pages[currentPage];
      if (!currentKey || suppressedOverlayPagesRef.current.has(currentKey)) return;
      const cached = bubbleCacheRef.current.get(currentKey) ?? activeBubbles;
      if (cached && cached.length > 0) {
        const pageIndex = pagesRef.current.indexOf(currentKey);
        const effectiveIndex = pageIndex >= 0 ? pageIndex : currentPage;
        const renderTarget =
          getPageTargetLanguage(currentKey) || targetLangRef.current || "th";
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          if (suppressedOverlayPagesRef.current.has(currentKey)) return;
          void applyTranslationOverlay({
            bubbles: cached,
            viewMode,
            currentPage: effectiveIndex,
            setTranslationResult,
            textStyleRef,
            pageKeyOverride: currentKey,
            onBubblesMutated: () => markPageDirty(currentKey),
            targetLanguage: renderTarget,
            reviewApiKeyProvider,
          });
        }, 50);
      }
    };

    const unsubscribeOverlayRefresh = onWorkspaceEvent(
      "superk:request-overlay-refresh",
      handleOverlayRefresh,
    );
    return () => {
      if (timer) clearTimeout(timer);
      unsubscribeOverlayRefresh();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; textStyleRef is a stable ref from useTranslationPreferences.
  }, [
    pages,
    currentPage,
    activeBubbles,
    viewMode,
    setTranslationResult,
    markPageDirty,
    getPageTargetLanguage,
  ]);

  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;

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

  const clearVisibleTranslation = (pageUrl: string, pageIndex: number) => {
    suppressedOverlayPagesRef.current.add(pageUrl);
    if (activePageRef.current !== pageUrl) return;
    setActiveBubbles([]);
    // Applying an empty overlay also invalidates pending paints and detaches
    // their listeners. Cached bubbles remain available for manual edit recovery.
    void applyTranslationOverlay({
      bubbles: [],
      viewMode,
      currentPage: pageIndex,
      setTranslationResult,
      textStyleRef,
      pageKeyOverride: pageUrl,
      reviewApiKeyProvider,
    });
    const container = viewMode === "scroll"
      ? document.getElementById(`spage-${pageIndex}`)
      : document.getElementById("pageContainer");
    const chromeRoot = container?.parentElement?.querySelector("[data-overlay-chrome-layer]")
      ?? document.getElementById("overlayChromeLayer");
    chromeRoot?.querySelectorAll("[data-translation-chrome]").forEach((element) => element.remove());
  };

  const handleTranslate = async (): Promise<boolean> => {
    if (
      translationOperationLockRef.current ||
      isTranslating ||
      isTranslatingAll ||
      pages.length === 0
    ) return false;
    translationOperationLockRef.current = true;
    const pageUrl = pages[currentPage];
    const requestedTarget = targetLangRef.current;
    translationAbortRef.current = new AbortController();
    const signal = translationAbortRef.current.signal;

    setIsTranslating(true);
    try {
      clearVisibleTranslation(pageUrl, currentPage);
      setWorkflowPhase("cleaning");
      setTranslationResult(
        `กำลังคลีนหน้า ${currentPage + 1}/${pages.length}`,
      );
      const preparedPage = await preparePageForTranslation(pageUrl, currentPage, signal);
      if (signal.aborted) throw signal.reason;
      setWorkflowPhase("translating");
      if (modelPreference.engine === "local") {
        setTranslationResult(
          `กำลังแปลหน้า ${currentPage + 1}/${pages.length} ด้วยโมเดลโลคอล ${modelPreference.model || "Ollama"} (อาจใช้เวลา 30-90 วินาที)...`,
        );
      } else {
        setTranslationResult(
          `กำลังแปลหน้า ${currentPage + 1}/${pages.length}`,
        );
      }
      return await performTranslation(
        preparedPage,
        pageUrl,
        currentPage,
        nsfwBypassMode,
        false,
        signal,
        requestedTarget,
      );
    } catch (error) {
      if (isExplicitUserCancelError(error, signal)) {
        setTranslationResult("⏹ ยกเลิกการแปลแล้ว");
        return false;
      }
      if (isSilentAbortError(error, signal)) {
        return false;
      }
      const message =
        error instanceof Error ? error.message : "ดำเนินการไม่สำเร็จ";
      logError(
        "translate",
        `แปลหน้า ${currentPage + 1}/${pages.length} ไม่สำเร็จ: ${message}`,
        error instanceof Error ? { message: error.message, stack: error.stack } : error,
        error instanceof Error ? error.stack : undefined,
      );
      setTranslationResult(`❌ Error: ${message}`);
      return false;
    } finally {
      suppressedOverlayPagesRef.current.delete(pageUrl);
      translationOperationLockRef.current = false;
      setWorkflowPhase(null);
      setIsTranslating(false);
      setTimeout(() => {
        setTranslationResult((prev) => (prev?.startsWith("❌ Error:") ? prev : null));
      }, 4000);
      setTimeout(() => {
        setTranslationResult(null);
      }, 15000);
    }
  };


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

  // Local, request-free inspection of every active point. Absent review
  // metadata (legacy/manual points) cannot escape it, and detectable script
  // failures are reported even when a saved snapshot claims accepted/dismissed.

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
    inspectPageOutputEligibility: (pageUrl: string) => inspectPageOutputEligibility({targetIdentity:pageTargetCacheRef.current.get(pageUrl),points:(bubbleCacheRef.current.get(pageUrl) ?? []).map((bubble,index)=>({id:String(index),text:bubble.t || bubble.translated || "",sourceText:bubble.original_text,deleted:bubble.deleted})),sourceRevision:getPageSourceRevision(pageUrl)}),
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
