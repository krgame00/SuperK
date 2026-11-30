import type { PageExportSource } from "@/lib/export/pageSource";
import { outsideProtectedAreas, withinTranslationScope } from "@/lib/cleaning/textAuthorization";
import { useState, useRef, useEffect, useCallback } from "react";
import {
  getTranslationRetryDelay,
  isExplicitUserCancelError,
  isSilentAbortError,
  isUserCancelledError,
  readTranslationResponse,
  TRANSLATION_ABORT_REASON,
  TranslationRequestError,
  type TranslationObservabilityMeta,
} from "@/lib/translation/requestError";

import { applyTranslationOverlay } from "@/lib/translationOverlay";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import {
  applyLiveSfxPolicy,
  isSfxBubble,
  type SfxMode,
} from "@/lib/translation/sfxPolicy";
import { prepareNewSourceSizing } from '@/lib/sourceTextSizeClient';
import { manualSourceSizing } from '@/lib/sourceTextSize';
import { restoreSizing, snapshotSizing, type SizeSnapshot } from '@/lib/savedTextSizing';
import {
  saveProjectSession,
  loadProjectSession,
  clearProjectSession,
} from "@/lib/projectStore";
import { LRUMap } from "@/lib/lruMap";
import { resolveTranslationOutcome } from "@/lib/translationPipeline";
import { parseLLMJSON } from "@/lib/parseLLMJSON";
import { deduplicateOverlappingTranslations, excludeDeletedTranslations, findMissingTranslationRegions, recoverMissingTranslations } from "@/lib/translation/completeness";
import { reviewTranslatedBubbles, type ReviewFailure } from "@/lib/translation/qualityReviewClient";
import { showSupplementFailureToast } from "@/lib/notify/supplementFailureToast";
import { canvasToBase64Async } from "@/lib/translation/canvasEncode";
import { needsQualityReview } from "@/lib/translation/qualityReview";
import { undoManager } from "@/lib/undoManager";
import { LANGUAGE_POLICY_VERSION, inspectTargetText, normalizeTargetTranslationPayload, formatOffendingCharacters } from "@/lib/languagePolicy";
import { createPageTargetIdentity, inspectPageOutputEligibility, type PageTargetIdentity } from "@/lib/translation/pageEligibility";
import { useBatchTranslationOrchestrator } from "@/lib/translation/batchOrchestrator";
import { useReviewRepairActions } from "@/lib/translation/reviewRepair";
import { sampleBubbleRegion } from "@/lib/colorMatching/canvasSampler";
import { needsSourceOutlineRefresh, refreshSourceOutline } from "@/lib/colorMatching/outlineMigration";
import { auditBubbleWithPersona } from "@/lib/proofreading/personaGuard";
import { runAdaptiveSlicing, type SliceTranslator } from "@/lib/translation/adaptiveSlicing";
import { planBubbleCrops, remapCropBubbleBox } from "@/lib/translation/bubbleCropPack";
import {
  classifyTranslationError,
} from "@/lib/translation/diagnostics";
import type { PageCleaningResult } from "./useCleaning";
import { collectPreviousPagesContext } from "@/lib/translation/crossPageContext";
import {
  isWebtoonStrip,
  planWebtoonChunking,
  remapChunkBubbleToGlobal,
  deduplicateGlobalBubbles,
  type GlobalBubbleRecord,
} from "@/lib/webtoon";
import { logError, logWarn, logInfo } from "@/lib/logger/clientLogger";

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
  formatElapsedClock,
  waitForRetry,
  deduplicateBubbleSFX,
  sendDesktopNotification,
  waitForImageReady,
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

const TRANSLATED_IMAGE_CACHE_LIMIT = 8;

const RECOVERY_MAX_ATTEMPTS = 3;
const RECOVERY_SLOW_NOTICE_MS = 15_000;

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
  const lastSavedRevisionsRef = useRef<Map<string, number>>(new Map());
  const initialSavePendingRef = useRef(true);
  const pendingSaveRevisionRef = useRef<number | null>(null);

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

  // Save status and revision management for session reliability
  const saveRevisionRef = useRef(0);
  const lastSavedRevisionRef = useRef(0);
  const isSavingRef = useRef(false);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [saveError, setSaveError] = useState<string | null>(null);

  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const stablePagesRef = useRef(pages);
  if (
    stablePagesRef.current.length !== pages.length ||
    pages.some((page, index) => page !== stablePagesRef.current[index])
  ) {
    stablePagesRef.current = pages;
  }
  const pageIdsRef = useRef(pageIds);
  pageIdsRef.current = pageIds;
  const sourceSelectionKey = JSON.stringify(pageExportSources);
  const pageExportSourcesRef = useRef(pageExportSources);
  pageExportSourcesRef.current = pageExportSources;
  const pageNamesRef = useRef(pageNames);
  useEffect(() => {
    pageNamesRef.current = pageNames;
  }, [pageNames]);
  const pageOriginUrlsRef = useRef(pageOriginUrls);
  const pageReaderImageUrlsRef = useRef(pageReaderImageUrls);
  useEffect(() => {
    pageOriginUrlsRef.current = pageOriginUrls;
  }, [pageOriginUrls]);
  useEffect(() => {
    pageReaderImageUrlsRef.current = pageReaderImageUrls;
  }, [pageReaderImageUrls]);
  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;

  const performSaveRef = useRef<(targetRevision: number) => Promise<boolean>>(
    async () => false,
  );

  const performSave = useCallback(async (targetRevision: number): Promise<boolean> => {
    const currentPages = pagesRef.current;
    if (currentPages.length === 0) return false;
    if (isSavingRef.current) {
      // A newer state change arrived mid-save — don't drop it, reschedule.
      pendingSaveRevisionRef.current = Math.max(
        pendingSaveRevisionRef.current ?? 0,
        targetRevision,
      );
      return false;
    }

    isSavingRef.current = true;
    setSaveStatus("saving");
    setSaveError(null);

    // Ensure all current pages have an initial revision
    for (const p of currentPages) {
      if (!pageRevisionsRef.current.has(p)) {
        pageRevisionsRef.current.set(p, 1);
      }
    }

    // Snapshot exact monotonic revision per page at the moment save starts
    const revisionSnapshot = new Map(pageRevisionsRef.current);
    const isInitial = initialSavePendingRef.current;

    const dirtyPageUrls = new Set<string>();
    if (isInitial) {
      for (const p of currentPages) {
        dirtyPageUrls.add(p);
      }
    } else {
      for (const [pageUrl, rev] of revisionSnapshot.entries()) {
        const lastSaved = lastSavedRevisionsRef.current.get(pageUrl) ?? 0;
        if (rev > lastSaved) {
          dirtyPageUrls.add(pageUrl);
        }
      }
    }

    try {
      await saveProjectSession(
        {
          pages: currentPages.map(
            (p, i) => ({
              id: pageIdsRef.current?.[i],
              url: p,
              name: pageNamesRef.current?.[i] || `Page ${i + 1}`,
              originUrl: pageOriginUrlsRef.current?.[i],
              readerImageUrl: pageReaderImageUrlsRef.current?.[i],
              sourceFingerprint: getPageSourceRevision(p),
              exportSource: pageExportSourcesRef.current?.[i],
            }),
          ),
          currentPage: currentPageRef.current,
          bubbleCache: bubbleCacheRef.current,
          pageTargetCache: pageTargetCacheRef.current,
          translatedImageCache: translatedImageCacheRef.current,
        },
        { dirtyPageUrls: isInitial ? undefined : dirtyPageUrls },
      );

      initialSavePendingRef.current = false;

      // Upon successful persistence, advance lastSavedRevisions to the snapshot revision
      for (const [pageUrl, snapshotRev] of revisionSnapshot.entries()) {
        const currentSaved = lastSavedRevisionsRef.current.get(pageUrl) ?? 0;
        lastSavedRevisionsRef.current.set(pageUrl, Math.max(currentSaved, snapshotRev));
      }

      // Check if any page was modified while this save was in flight
      let hasPendingEdits = false;
      for (const [pageUrl, currentRev] of pageRevisionsRef.current.entries()) {
        const savedRev = lastSavedRevisionsRef.current.get(pageUrl) ?? 0;
        if (currentRev > savedRev) {
          hasPendingEdits = true;
          break;
        }
      }

      lastSavedRevisionRef.current = targetRevision;
      if (!hasPendingEdits && saveRevisionRef.current === targetRevision) {
        setSaveStatus("saved");
        setSaveError(null);
      } else {
        // Newer revision or in-flight edits arrived; remain saving until debounced catchup fires
        setSaveStatus("saving");
      }
      return true;
    } catch (err) {
      console.error("Auto-save session failed:", err);
      setSaveStatus("error");
      setSaveError(err instanceof Error ? err.message : "บันทึกข้อมูลไม่สำเร็จ");
      return false;
    } finally {
      isSavingRef.current = false;
      // A revision arrived while this save was in flight — run the catch-up
      // save only after the saving lock is released.
      const pending = pendingSaveRevisionRef.current;
      if (pending !== null && pending > lastSavedRevisionRef.current) {
        pendingSaveRevisionRef.current = null;
        void performSaveRef.current(pending);
      }
    }
  }, [getPageSourceRevision]);
  useEffect(() => {
    performSaveRef.current = performSave;
  }, [performSave]);

  // Auto-save session to IndexedDB (debounced)
  useEffect(() => {
    if (pages.length === 0) {
      setSaveStatus("idle");
      setSaveError(null);
      return;
    }

    saveRevisionRef.current += 1;
    const currentRevision = saveRevisionRef.current;
    setSaveStatus("saving");

    const timer = setTimeout(() => {
      void performSave(currentRevision);
    }, 1000);

    return () => clearTimeout(timer);
  }, [pages.length, currentPage, activeBubbles, cacheRevision, sourceSelectionKey, performSave]);

  // Restore saved session helper
  const restoreSavedSession = useCallback(async () => {
    const saved = await loadProjectSession();
    if (!saved) return null;
    const outlineRefreshedPages = new Set<string>();
    for (const page of saved.pages) {
      if (page.unrecoverableSource) continue;
      const bubbles = saved.bubbleCache.get(page.url);
      if (!bubbles?.some(needsSourceOutlineRefresh)) continue;
      try {
        // Stored pages contain the original source, never the cleaned render or removal mask.
        const original = await waitForImageReady(page.url);
        const refreshed = bubbles.map((bubble) => {
          if (!needsSourceOutlineRefresh(bubble) || !bubble.box || bubble.box.length < 4 || bubble.isInvalidBox) return bubble;
          return refreshSourceOutline(bubble, sampleBubbleRegion(original, bubble.box));
        });
        if (refreshed.some((bubble, index) => bubble !== bubbles[index])) {
          saved.bubbleCache.set(page.url, refreshed);
          saved.translatedImageCache.delete(page.url);
          outlineRefreshedPages.add(page.url);
        }
      } catch {
        // Retain the only useful render when originals cannot decode or sampling fails.
      }
    }
    bubbleCacheRef.current = saved.bubbleCache;
    pageTargetCacheRef.current = new Map(saved.pageTargetCache ?? []);
    // Older baked images cannot be selectively erased. Rebuild from the retained points.
    for (const pageUrl of saved.translatedImageCache.keys()) {
      const eligibility = inspectPageOutputEligibility({targetIdentity:pageTargetCacheRef.current.get(pageUrl),points:(saved.bubbleCache.get(pageUrl) ?? []).map((bubble,index)=>({id:String(index),text:bubble.t || bubble.translated || "",deleted:bubble.deleted})),requirements:{contextual:false,background:false}});
      const needsNormalizedRendition = (saved.bubbleCache.get(pageUrl) ?? []).some(bubble => {
        const text = bubble.t || bubble.translated || "";
        return !bubble.deleted && inspectTargetText(text, getPageTargetLanguage(pageUrl)).normalizedText !== text;
      });
      if (eligibility.scriptStatus === "blocked" || needsNormalizedRendition) {
        saved.translatedImageCache.delete(pageUrl);
        outlineRefreshedPages.add(pageUrl);
      }
    }
    const restoredImages = new LRUMap<string, string>(
      TRANSLATED_IMAGE_CACHE_LIMIT,
      (pageUrl) => pageUrl === activePageRef.current,
    );
    for (const [pageUrl, dataUrl] of saved.translatedImageCache) {
      restoredImages.set(pageUrl, dataUrl);
    }
    translatedImageCacheRef.current = restoredImages;
    setTranslatedImages(new Map(saved.translatedImageCache));
    // Restored assets are already persisted under the same deterministic ids
    initialSavePendingRef.current = false;
    pageRevisionsRef.current.clear();
    lastSavedRevisionsRef.current.clear();
    for (const key of saved.bubbleCache.keys()) {
      pageRevisionsRef.current.set(key, 1);
      lastSavedRevisionsRef.current.set(key, 1);
    }
    completedPagesRef.current = new Set(saved.bubbleCache.keys());
    lastSavedRevisionRef.current = saveRevisionRef.current;
    setSaveStatus("saved");
    setSaveError(null);
    for (const pageUrl of outlineRefreshedPages) markPageDirty(pageUrl);
    setCacheRevision((r) => r + 1);
    const restoredCurrentUrl = saved.pages[saved.currentPage || 0]?.url;
    if (restoredCurrentUrl) {
      const restoredActive = saved.bubbleCache.get(restoredCurrentUrl);
      if (restoredActive && restoredActive.length > 0) {
        setActiveBubbles(restoredActive);
      }
    }
    return saved;
  }, [markPageDirty, getPageTargetLanguage]);

  const retrySaveSession = useCallback(async (): Promise<boolean> => {
    if (pages.length === 0 || isSavingRef.current) return false;
    saveRevisionRef.current += 1;
    const currentRevision = saveRevisionRef.current;
    return await performSave(currentRevision);
  }, [pages.length, performSave]);

  const clearSavedSession = async () => {
    bubbleCacheRef.current.clear();
    pageTargetCacheRef.current.clear();
    translatedImageCacheRef.current.clear();
    setTranslatedImages(new Map());
    pageRevisionsRef.current.clear();
    lastSavedRevisionsRef.current.clear();
    initialSavePendingRef.current = true;
    completedPagesRef.current = new Set();
    saveRevisionRef.current = 0;
    lastSavedRevisionRef.current = 0;
    setSaveStatus("idle");
    setSaveError(null);
    await clearProjectSession();
  };

  const sizeNewTranslatedBubbles = async (bubbles: TranslatedBubble[], originalUrl: string, signal?: AbortSignal) => {
    const revision = pageRevisionsRef.current.get(originalUrl);
    const ownsPage = () => !signal?.aborted && pagesRef.current.includes(originalUrl)
      && pageRevisionsRef.current.get(originalUrl) === revision;
    if (!ownsPage()) return false;
    const original = await waitForImageReady(originalUrl, 2000).catch(() => document.createElement('img'));
    if (!ownsPage()) return false;
    await prepareNewSourceSizing(bubbles, original, textStyleRef.current.fontFamily || 'Itim, sans-serif');
    // Best-effort contour scanline ratio extraction when original image dimensions are available
    if (original.naturalWidth > 0 && original.naturalHeight > 0 && bubbles.length > 0) {
      try {
        const iw = original.naturalWidth;
        const ih = original.naturalHeight;
        const preloadedRegions = cleaningResultsByPageRef.current?.get(originalUrl)?.regions ?? [];
        const validIndices: number[] = [];
        const boxes: Array<[number, number, number, number]> = [];
        bubbles.forEach((b, idx) => {
          if (Array.isArray(b.box) && b.box.length === 4 && !b.isInvalidBox) {
            const [ymin, xmin, ymax, xmax] = b.box;
            const x = Math.max(0, Math.round((xmin / 1000) * iw));
            const y = Math.max(0, Math.round((ymin / 1000) * ih));
            const w = Math.max(8, Math.round(((xmax - xmin) / 1000) * iw));
            const h = Math.max(8, Math.round(((ymax - ymin) / 1000) * ih));

            // Fast-path: Check if pre-extracted scanline_ratios exist in preloadedRegions
            let matchedRatios: number[] | undefined;
            for (const r of preloadedRegions) {
              if (r.scanlineRatios && r.scanlineRatios.length > 0) {
                const rx0 = r.rect.x;
                const ry0 = r.rect.y;
                const rx1 = r.rect.x + r.rect.width;
                const ry1 = r.rect.y + r.rect.height;
                const ix0 = Math.max(x, rx0);
                const iy0 = Math.max(y, ry0);
                const ix1 = Math.min(x + w, rx1);
                const iy1 = Math.min(y + h, ry1);
                const interW = Math.max(0, ix1 - ix0);
                const interH = Math.max(0, iy1 - iy0);
                const interArea = interW * interH;
                if (interArea > 0) {
                  const bubbleArea = w * h;
                  const regionArea = r.rect.width * r.rect.height;
                  const overlapRatio = interArea / Math.min(bubbleArea, regionArea);
                  if (overlapRatio > 0.45) {
                    matchedRatios = r.scanlineRatios;
                    break;
                  }
                }
              }
            }

            if (matchedRatios) {
              b.scanlineRatios = matchedRatios;
            } else {
              validIndices.push(idx);
              boxes.push([x, y, w, h]);
            }
          }
        });
        if (boxes.length > 0 && typeof fetch === "function" && originalUrl.startsWith("blob:")) {
          const blobRes = await fetch(originalUrl);
          if (blobRes.ok) {
            const imgBlob = await blobRes.blob();
            const { detectBubbleProfiles } = await import("@/lib/cleaning/client");
            const profiles = await detectBubbleProfiles(imgBlob, boxes, 20, signal);
            for (const prof of profiles) {
              const targetIdx = validIndices[prof.text_box_id];
              if (targetIdx !== undefined && bubbles[targetIdx] && Array.isArray(prof.scanline_ratios)) {
                bubbles[targetIdx].scanlineRatios = prof.scanline_ratios;
              }
            }
          }
        }
      } catch {
        // Fallback to analytical ellipse chord ratios when local cleaner service is offline or in unit tests
      }
    }
    return ownsPage();
  };

  const translateCrop = async (cropBox: { x: number, y: number, w: number, h: number }, cropBase64: string, fullWidth: number, fullHeight: number) => {
    const pageUrl = pages[currentPage];
    const jobTargetIdentity = createPageTargetIdentity(targetLangRef.current);
    const existingTarget = pageTargetCacheRef.current.get(pageUrl);
    if (!jobTargetIdentity || (activeBubbles.length > 0 && (!existingTarget || existingTarget.targetId !== jobTargetIdentity.targetId || existingTarget.policyVersion !== jobTargetIdentity.policyVersion))) {
      setTranslationResult("❌ ภาษาของจุดใหม่ต้องตรงกับภาษาที่บันทึกไว้ของหน้า กรุณาแปลทั้งหน้าเพื่อเปลี่ยนภาษา");
      return;
    }
    const targetLang = jobTargetIdentity.targetId;
    const pointContext = collectPreviousPagesContext(
      pagesRef.current,
      currentPage,
      (url) => bubbleCacheRef.current.get(url),
    );
    setIsTranslating(true);
    setTranslationResult("กำลังแปลเฉพาะจุดที่เลือก...");
    try {
      const res = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: cropBase64,
          mimeType: "image/jpeg",
          targetLang,
          sourceLang,
          modelPreference,
          apiKey: userApiKey,
          allowPreview: allowPreviewModels, isRetry: true, glossary: glossaryRef.current, pronounMatrix: pronounMatrixRef.current,
          policy: { sfx: sfxModeRef.current },
          context: pointContext || undefined,
        }),
      });
      const data = await readTranslationResponse<{ text: string }>(res);
      const rawParsed = (data.text ? parseLLMJSON(data.text) : data) as
        | ({ bubbles?: unknown[] } & Record<string, unknown>)
        | null;
      const parsed = rawParsed
        ? normalizeTargetTranslationPayload(rawParsed as { bubbles?: TranslatedBubble[] }, targetLang)
        : null;
      if (!parsed || !parsed.bubbles || parsed.bubbles.length === 0) {
        setTranslationResult("❌ ไม่พบข้อความในจุดที่เลือก");
        return;
      }

      const personaAuditedBubbles =
        pronounMatrixRef.current && pronounMatrixRef.current.length > 0
          ? (parsed.bubbles as TranslatedBubble[]).map(
              (b) => auditBubbleWithPersona(b, pronounMatrixRef.current).bubble,
            )
          : (parsed.bubbles as TranslatedBubble[]);

      const newBubbles = personaAuditedBubbles.map((b: TranslatedBubble) => {
        if (!b.box || b.box.length !== 4) return b;
        const cropYminPx = (b.box[0] / 1000) * cropBox.h;
        const cropXminPx = (b.box[1] / 1000) * cropBox.w;
        const cropYmaxPx = (b.box[2] / 1000) * cropBox.h;
        const cropXmaxPx = (b.box[3] / 1000) * cropBox.w;
        return {
          ...b,
          box: [
            ((cropBox.y + cropYminPx) / fullHeight) * 1000,
            ((cropBox.x + cropXminPx) / fullWidth) * 1000,
            ((cropBox.y + cropYmaxPx) / fullHeight) * 1000,
            ((cropBox.x + cropXmaxPx) / fullWidth) * 1000
          ],
          isManual: true
        };
      });

      const coloredNewBubbles = await enrichBubblesWithColorProfiles(
        newBubbles,
        pages[currentPage],
      );
      if (!await sizeNewTranslatedBubbles(coloredNewBubbles, pages[currentPage])) return;
      const updatedBubbles = [...activeBubbles, ...coloredNewBubbles];
      bubbleCacheRef.current.set(pages[currentPage], updatedBubbles);
      pageTargetCacheRef.current.set(pageUrl, jobTargetIdentity);
      markPageDirty(pages[currentPage]);

      if (activePageRef.current === pages[currentPage]) {
        setActiveBubbles(updatedBubbles);
        applyTranslationOverlay({
          bubbles: updatedBubbles,
          viewMode,
          currentPage,
          setTranslationResult,
          onComplete: (dataUrl) => {
            translatedImageCacheRef.current.set(pages[currentPage], dataUrl);
            markPageDirty(pages[currentPage], false);
            setTranslatedImages(new Map(translatedImageCacheRef.current));
          },
          textStyleRef,
          pageKeyOverride: pages[currentPage],
          onBubblesMutated: () => markPageDirty(pages[currentPage]),
          targetLanguage: targetLang,
          reviewApiKeyProvider,
        });
        setTranslationResult("✅ แปลเฉพาะจุดสำเร็จ!");
      }
      completedPagesRef.current.add(pages[currentPage]);

    } catch (error: unknown) {
      setTranslationResult("❌ Error: " + (error instanceof Error ? error.message : String(error)));
    } finally {
      setIsTranslating(false);
      setTimeout(() => setTranslationResult(null), 4000);
    }
  };

  const renderAndCacheTranslation = useCallback(
    async (
      bubbles: TranslatedBubble[],
      backgroundUrl: string,
      pageUrl: string,
      pageIndex: number,
      targetIdentity = pageTargetCacheRef.current.get(pageUrl),
      signal?: AbortSignal,
    ): Promise<void> => {
      if (targetIdentity) pageTargetCacheRef.current.set(pageUrl, targetIdentity);
      const startRevision = getPageRevision(pageUrl);
      const startStyle = JSON.stringify(textStyleRef.current);
      const bubbleRenderSnapshot = (list: TranslatedBubble[]) =>
        JSON.stringify(
          list.map((b) => [
            b.t,
            b.translated,
            b.original_text,
            b.deleted,
            b.rotation,
            b.isItalic ?? b.italic,
            b.layoutAdjustment?.rotation,
            b.layoutAdjustment?.isItalic,
            b.styleProfile?.bwContrastMode,
            b.styleProfile?.fill,
            b.styleProfile?.outline,
          ]),
        );
      const startText = bubbleRenderSnapshot(bubbles);
      const renderTarget = targetIdentity?.policyVersion === LANGUAGE_POLICY_VERSION ? targetIdentity.targetId : undefined;
      const offscreenContainer = document.createElement("div");
      offscreenContainer.dataset.translationOffscreen = pageUrl;
      offscreenContainer.style.cssText =
        "position:fixed;left:-100000px;top:0;pointer-events:none;";
      const image = document.createElement("img");
      image.src = backgroundUrl;
      offscreenContainer.appendChild(image);
      document.body.appendChild(offscreenContainer);

      try {
        await new Promise<void>((resolve, reject) => {
          let settled = false;
          const cleanup = () => clearTimeout(watchdog);
          const rejectOnce = (error: unknown) => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(error);
          };
          const complete = (dataUrl: string) => {
            if (settled) return;
            settled = true;
            cleanup();
            if (!pagesRef.current.includes(pageUrl) || getPageRevision(pageUrl) !== startRevision ||
              signal?.aborted ||
              JSON.stringify(textStyleRef.current) !== startStyle ||
              bubbleRenderSnapshot(bubbles) !== startText) {
              resolve();return;
            }
            bubbleCacheRef.current.set(pageUrl, bubbles);
            if (targetIdentity) pageTargetCacheRef.current.set(pageUrl, targetIdentity);
            translatedImageCacheRef.current.set(pageUrl, dataUrl);
            renderedOutputEvidenceRef.current.set(pageUrl,{url:dataUrl,backgroundUrl,signature:renderedSignature(pageUrl,bubbles,backgroundUrl)});
            markPageDirty(pageUrl, false);
            setTranslatedImages(new Map(translatedImageCacheRef.current));
            setCacheRevision((revision) => revision + 1);
            resolve();
          };
          const watchdog = setTimeout(
            () => rejectOnce(new Error("สร้างภาพคำแปลไม่สำเร็จ")),
            30_000,
          );
          void Promise.resolve()
            .then(() =>
              applyTranslationOverlay({
                bubbles,
                viewMode: "offscreen",
                currentPage: pageIndex,
                setTranslationResult: () => {},
                onComplete: complete,
                textStyleRef,
                containerOverride: offscreenContainer,
                pageKeyOverride: pageUrl,
                targetLanguage: renderTarget,
                reviewApiKeyProvider,
              }),
            )
            .catch(rejectOnce);
        });
      } finally {
        image.onload = null;
        image.onerror = null;
        offscreenContainer.querySelectorAll(".tl-overlay,.tl-canvas").forEach((el) => {
          const cleanup = (el as unknown as { _cleanupListeners?: () => void })._cleanupListeners;
          if (typeof cleanup === "function") cleanup();
        });
        offscreenContainer.querySelectorAll("canvas").forEach((c) => {
          c.width = 0;
          c.height = 0;
        });
        offscreenContainer.remove();
      }

      suppressedOverlayPagesRef.current.delete(pageUrl);
      if (activePageRef.current === pageUrl) {
        setActiveBubbles(bubbles);
        void applyTranslationOverlay({
          bubbles,
          viewMode,
          currentPage: pageIndex,
          setTranslationResult,
          textStyleRef,
          pageKeyOverride: pageUrl,
          onBubblesMutated: () => markPageDirty(pageUrl),
          targetLanguage: renderTarget,
          reviewApiKeyProvider,
        });
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; textStyleRef is a stable ref from useTranslationPreferences.
    [viewMode, markPageDirty,getPageRevision,renderedSignature],
  );

async function readBlobAsDataUrl(blob: Blob): Promise<string> {
  if (typeof blob.arrayBuffer === "function") {
    const buffer = await blob.arrayBuffer();
    const mimeType = blob.type && blob.type.startsWith("image/") ? blob.type : "image/jpeg";
    if (typeof Buffer !== "undefined") {
      return `data:${mimeType};base64,${Buffer.from(buffer).toString("base64")}`;
    }
    const bytes = new Uint8Array(buffer);
    let binary = "";
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return `data:${mimeType};base64,${btoa(binary)}`;
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("อ่านรูปภาพคลีนไม่สำเร็จ"));
    reader.readAsDataURL(blob);
  });
}

async function readBlobAsBase64(blob: Blob): Promise<string> {
  const dataUrl = await readBlobAsDataUrl(blob);
  const commaIndex = dataUrl.indexOf(",");
  return commaIndex !== -1 ? dataUrl.slice(commaIndex + 1) : dataUrl;
}

async function compressImageForTranslation(
  blob: Blob,
): Promise<{ base64: string; mimeType: string }> {
  // If already WebP, read directly without recompression
  if (blob.type === "image/webp") {
    const base64 = await readBlobAsBase64(blob);
    return { base64, mimeType: "image/webp" };
  }

  // JSDOM in test environment does not implement canvas.toBlob or image loading
  if (typeof navigator !== "undefined" && navigator.userAgent.includes("jsdom")) {
    const base64 = await readBlobAsBase64(blob);
    const mimeType = blob.type && blob.type.startsWith("image/") ? blob.type : "image/jpeg";
    return { base64, mimeType };
  }

  // Compress to WebP (0.85 quality) using canvas to reduce payload by 50-70% (WP-4.5)
  if (typeof document !== "undefined") {
    try {
      const img = new Image();
      const objectUrl = URL.createObjectURL(blob);
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("Image decode failed for translation compression"));
        img.src = objectUrl;
      });
      URL.revokeObjectURL(objectUrl);

      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext("2d");
      if (ctx && typeof canvas.toBlob === "function") {
        ctx.drawImage(img, 0, 0);
        const webpBlob = await new Promise<Blob | null>((resolve) => {
          const timeout = setTimeout(() => resolve(null), 1000);
          try {
            canvas.toBlob((b) => {
              clearTimeout(timeout);
              resolve(b);
            }, "image/webp", 0.85);
          } catch {
            clearTimeout(timeout);
            resolve(null);
          }
        });
        canvas.width = 0;
        canvas.height = 0;
        if (webpBlob && webpBlob.type === "image/webp" && webpBlob.size > 0) {
          const base64 = await readBlobAsBase64(webpBlob);
          return { base64, mimeType: "image/webp" };
        }
      }
    } catch {
      // Fall through to raw blob if canvas or WebP encoding fails
    }
  }

  const base64 = await readBlobAsBase64(blob);
  const mimeType = blob.type && blob.type.startsWith("image/") ? blob.type : "image/jpeg";
  return { base64, mimeType };
}

  const cacheBackgroundOnly = useCallback(
    async (backgroundUrl: string, pageUrl: string, targetIdentity?: PageTargetIdentity): Promise<void> => {
      const response = await fetch(backgroundUrl);
      if (!response.ok) {
        throw new Error(`ไม่สามารถโหลดรูปภาพคลีนได้ (HTTP ${response.status})`);
      }
      const blob = await response.blob();
      const dataUrl = await readBlobAsDataUrl(blob);

      translatedImageCacheRef.current.set(pageUrl, dataUrl);
      bubbleCacheRef.current.set(pageUrl, []);
      if (targetIdentity) pageTargetCacheRef.current.set(pageUrl, targetIdentity);
      completedPagesRef.current.add(pageUrl);
      suppressedOverlayPagesRef.current.delete(pageUrl);
      markPageDirty(pageUrl, false);
      setTranslatedImages(new Map(translatedImageCacheRef.current));
      setCacheRevision((revision) => revision + 1);
      if (activePageRef.current === pageUrl) {
        setActiveBubbles([]);
        setTranslationResult("ไม่พบประโยคที่ต้องแปล");
        setShowTranslate(false);
      }
    },
    [markPageDirty],
  );

  const buildPreviousPagesContext = useCallback((): string | undefined => {
    return undefined;
  }, []);

   
  const performTranslation = async (
    preparedPage: PreparedTranslationPage,
    pageUrl: string,
    pageIndex: number,
    forceNsfwBypass: boolean = false,
    isAutoRetry: boolean = false,
    signal?: AbortSignal,
    requestedTarget = targetLangRef.current,
    skipFullPagePrePass: boolean = false,
  ): Promise<boolean> => {
    const jobTargetIdentity = createPageTargetIdentity(requestedTarget);
    if (!jobTargetIdentity) throw new Error("กรุณาเลือกภาษาปลายทางที่รองรับพร้อมรูปแบบอักษร");
    // The optimistic preview is fire-and-forget: its render guard refuses to
    // write once the run is aborted or the page is gone, and the finally below
    // is the single place that deletes residue when the run settles without a
    // final render. A revision invalidation is not residue —
    // invalidatePageTranslation already deletes the caches itself.
    let discardOptimisticResidue = false;
    clearPageTranslationFailure(pageUrl);
    if (!forceNsfwBypass) {
      lastCropOutcomeRef.current = undefined;
    }
    try {
      const targetLang = jobTargetIdentity.targetId;
      const priorContext = collectPreviousPagesContext(
        pagesRef.current,
        pageIndex,
        (url) => bubbleCacheRef.current.get(url),
      );
      const { backgroundUrl, textScope } = preparedPage;
      if (preparedPage.sourceFingerprint) preparedSourceFingerprintsRef.current.set(pageUrl,preparedPage.sourceFingerprint);
      const recognitionUrl = preparedPage.recognitionUrl;
      const resImg = await fetch(recognitionUrl, signal ? { signal } : undefined);
      if (!resImg.ok) throw new Error(`ไม่สามารถโหลดรูปภาพได้ (HTTP ${resImg.status})`);
      const blob = await resImg.blob();
      const { base64, mimeType: actualMimeType } = await compressImageForTranslation(blob);

      // Set once the final bubbles are cached, so a failed checker can offer a
      // retry that only re-runs the review instead of re-translating the page.
      let rerunReview: (() => Promise<void>) | null = null;
      const reportReviewFailure = (failure: ReviewFailure) => {
        if (activePageRef.current !== pageUrl) return;
        const chunkNote = failure.chunkCount > 1
          ? ` · ชิ้นที่ ${failure.chunkIndex}/${failure.chunkCount}`
          : "";
        void showSupplementFailureToast({
          id: "quality-review",
          title: failure.scope === "repair" ? "ซ่อมคำแปลที่ปนภาษาอื่นไม่สำเร็จ" : "ตรวจคำแปลไม่สำเร็จ",
          detail: `${failure.message}${chunkNote} · ใช้ผลแปลปกติ`,
          // Resolved lazily: the retry is installed only after the page renders.
          onRetry: () => {
            if (rerunReview) {
              void rerunReview();
              return;
            }
            setTranslationResult("⚠️ ยังไม่มีผลแปลให้ตรวจซ้ำ กรุณาแปลหน้านี้ใหม่");
          },
        });
      };
      const reviewPage = async (bubbles: TranslatedBubble[]) => {
        if (activePageRef.current === pageUrl && bubbles.some(b => !b.isManual && !b.deleted)) {
          setTranslationResult("กำลังตรวจความหมายและสำนวนคำแปล…");
        }
        return reviewTranslatedBubbles(bubbles,{targetLang,apiKey:userApiKey,modelPreference,
          allowPreview:allowPreviewModels,glossary:glossaryRef.current,signal,
          sourceRevision:getPageSourceRevision(pageUrl),repairContamination:true,
          onFailure:reportReviewFailure});
      };
      const unresolvedScriptWarning = (bubbles: TranslatedBubble[]) => {
        const points = bubbles.flatMap((bubble,index) => {
          if (bubble.deleted) return [];
          const foreign = inspectTargetText(bubble.t || bubble.translated || "", targetLang).offendingCharacters;
          return foreign.length ? [`#${index+1}: ${formatOffendingCharacters(foreign)}`] : [];
        });
        return points.length ? `⚠️ ยังมีตัวอักษรภาษาอื่นปน ${points.length} จุด (${points.slice(0,5).join(" · ")}) เปิดแก้ไขข้อความเพื่อเทียบต้นฉบับ` : null;
      };

      const recoverDetectedOmissions = async (initial: TranslatedBubble[]) => {
        const manual = getManualBubblesForPage(pageUrl);
        initial = excludeDeletedTranslations(initial, manual);
        const seed = [...initial, ...manual];
        const missingTargets = findMissingTranslationRegions(seed, textScope);
        if (missingTargets.length === 0) return {bubbles:initial,missing:[] as number[][]};
        // recoverMissingTranslations caps the work at six targets; mirror the cap
        // so the progress label never promises more points than it will visit.
        const totalTargets = Math.min(missingTargets.length, 6);
        let targetIndex = 0;
        let original: HTMLImageElement | undefined;
        const reportRecovery = (message: string) => {
          if (activePageRef.current === pageUrl) setTranslationResult(message);
        };
        const isTestRuntime =
          typeof process !== "undefined" && process.env?.NODE_ENV === "test";
        const recovered = await recoverMissingTranslations(seed, textScope, async target => {
          targetIndex += 1;
          const label = `จุด ${Math.min(targetIndex, totalTargets)}/${totalTargets}`;
          const startedAt = Date.now();
          const elapsed = () => formatElapsedClock(Date.now() - startedAt);
          original ??= await waitForImageReady(recognitionUrl);
          const width = original.naturalWidth;
          const height = original.naturalHeight;
          if (!(width > 0 && height > 0)) throw new Error("Cannot load original image for missing translation recovery.");
          const paddingX = Math.max(4, (target[3]-target[1])*width/1000*.125);
          const paddingY = Math.max(4, (target[2]-target[0])*height/1000*.125);
          const sx = Math.max(0, Math.round(target[1]*width/1000-paddingX));
          const sy = Math.max(0, Math.round(target[0]*height/1000-paddingY));
          const ex = Math.min(width, Math.round(target[3]*width/1000+paddingX));
          const ey = Math.min(height, Math.round(target[2]*height/1000+paddingY));
          const crop = document.createElement("canvas");
          crop.width = ex-sx; crop.height = ey-sy;
          const context = crop.getContext("2d");
          if (!context) throw new Error("Canvas unavailable for missing translation recovery.");
          context.drawImage(original, sx, sy, crop.width, crop.height, 0, 0, crop.width, crop.height);
          context.fillStyle = "white";
          for (const protectedBox of textScope?.excluded ?? []) {
            context.fillRect(protectedBox[1]*width/1000-sx, protectedBox[0]*height/1000-sy,
              (protectedBox[3]-protectedBox[1])*width/1000, (protectedBox[2]-protectedBox[0])*height/1000);
          }
          const cropW = crop.width;
          const cropH = crop.height;
          let cropBase64 = "";
          try {
            // JPEG 0.95 keeps the crop visually lossless for the retry prompt
            // while cutting the upload payload ~60% vs PNG.
            cropBase64 = await canvasToBase64Async(crop, "image/jpeg", 0.95);
          } finally {
            crop.width = 0;
            crop.height = 0;
          }
          // A single model call can sit for two minutes. Tick the elapsed clock
          // so the pill never looks frozen, and switch to the "still waiting"
          // wording at 15 s — long before the server's 120 s timeout.
          let isWaitingOnRetry = false;
          const slowTimer = isTestRuntime
            ? null
            : setInterval(() => {
                if (isWaitingOnRetry) return;
                const waitedMs = Date.now() - startedAt;
                reportRecovery(waitedMs >= RECOVERY_SLOW_NOTICE_MS
                  ? `⏳ โมเดลยังไม่ตอบ — กำลังลองใหม่… (${label} · ${formatElapsedClock(waitedMs)} · กดยกเลิกได้)`
                  : `กำลังตรวจและเติมคำแปลที่ตกหล่น… (${label} · ${formatElapsedClock(waitedMs)})`);
              }, 1_000);
          let lastError: unknown = new Error("Missing translation recovery failed.");
          try {
            for (let attempt = 1; attempt <= RECOVERY_MAX_ATTEMPTS; attempt++) {
              reportRecovery(`กำลังตรวจและเติมคำแปลที่ตกหล่น… (${label}${
                attempt > 1 ? ` · ลองครั้งที่ ${attempt}/${RECOVERY_MAX_ATTEMPTS}` : ""
              } · ${elapsed()})`);
              try {
                const response = await fetch("/api/translate", {
                  method:"POST", headers:{"Content-Type":"application/json"}, signal,
                  // isRetry: the full-page pass already missed this region, so the
                  // crop gets the high-precision retry prompt and model rotation.
                  body:JSON.stringify({imageBase64:cropBase64,mimeType:"image/jpeg",
                    targetLang,sourceLang,modelPreference,apiKey:userApiKey,allowPreview:allowPreviewModels,glossary:glossaryRef.current,pronounMatrix:pronounMatrixRef.current,isRetry:true,policy:{sfx:sfxModeRef.current},context:priorContext || undefined}),
                });
                const data = await readTranslationResponse<{text:string}>(response);
                const parsed = parseLLMJSON(data.text) as {bubbles?:TranslatedBubble[]} | null;
                if (!Array.isArray(parsed?.bubbles)) throw new Error("Missing translation recovery response malformed.");
                const candidates = normalizeTargetTranslationPayload(parsed!, targetLang).bubbles ?? [];
                return candidates.filter(b=>b.box?.length===4 && b.box.every(Number.isFinite)).map(b=>({...b,box:[
                  Math.round((sy+b.box![0]*cropH/1000)/height*1000),
                  Math.round((sx+b.box![1]*cropW/1000)/width*1000),
                  Math.round((sy+b.box![2]*cropH/1000)/height*1000),
                  Math.round((sx+b.box![3]*cropW/1000)/width*1000),
                ]}));
              } catch (error) {
                lastError = error;
                if (signal?.aborted || isUserCancelledError(error)) throw error;
                // Only retry failures the transport layer marks as transient.
                const delay = getTranslationRetryDelay(error, attempt - 1);
                if (attempt >= RECOVERY_MAX_ATTEMPTS || delay === null) throw error;
                reportRecovery(`⚠️ เติมคำแปลไม่สำเร็จ (${label}) — กำลังลองใหม่ครั้งที่ ${attempt + 1}/${RECOVERY_MAX_ATTEMPTS} · ${elapsed()}`);
                isWaitingOnRetry = true;
                await waitForRetry(Math.min(delay, 8_000), signal);
                isWaitingOnRetry = false;
              }
            }
            throw lastError;
          } finally {
            if (slowTimer) clearInterval(slowTimer);
          }
        }, signal);
        return {...recovered,bubbles:recovered.bubbles.filter(b=>!manual.includes(b))};
      };

      /**
       * The checker runs after the page is already rendered, so a failure must
       * not force a full re-translation. This retry re-runs only the review on
       * the cached bubbles and re-renders the overlay.
       */
      const installReviewRetry = () => {
        rerunReview = async () => {
          const cached = bubbleCacheRef.current.get(pageUrl);
          if (!cached || activePageRef.current !== pageUrl) return;
          try {
            setTranslationResult("กำลังตรวจคำแปลใหม่…");
            const reviewed = await reviewPage(cached);
            const styled = preserveManualStyleProfiles(reviewed, cached);
            await renderAndCacheTranslation(
              styled,
              backgroundUrl,
              pageUrl,
              pageIndex,
              jobTargetIdentity,
            );
            bubbleCacheRef.current.set(pageUrl, styled);
            markPageDirty(pageUrl, true);
            setTranslationResult(styled.some(needsQualityReview)
              ? "⚠️ ตรวจใหม่แล้ว แต่ยังมีคำแปลที่ต้องตรวจ"
              : "✅ ตรวจคำแปลใหม่แล้ว");
          } catch (error) {
            if (isUserCancelledError(error)) {
              setTranslationResult("⏹ ยกเลิกการตรวจคำแปลแล้ว");
              return;
            }
            setTranslationResult(
              `❌ ตรวจคำแปลใหม่ไม่สำเร็จ: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        };
      };

      if (preparedPage.isLongStrip || nsfwBypassMode || forceNsfwBypass) {
        let allBubbles: TranslatedBubble[] = [];
        let successCount = 0;
        let validPayloadCount = 0;
        let fullPageUsed = false;
        // Token saver: one full-page attempt first if not already escalated via skipFullPagePrePass.
        // Only when it comes back empty (soft refusal / recognition miss) do we pay the slicing cost.
        if (!skipFullPagePrePass) {
          try {
            if (activePageRef.current === pageUrl) {
              setTranslationResult("กำลังแปลทั้งหน้าก่อน (ประหยัดโทเคน) — จะซอยเฉพาะเมื่อโมเดลปฏิเสธ…");
            }
            const fullRes = await fetch("/api/translate", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                imageBase64: base64,
                mimeType: actualMimeType,
                targetLang,
                sourceLang,
                modelPreference,
                apiKey: userApiKey,
                allowPreview: allowPreviewModels, glossary: glossaryRef.current, pronounMatrix: pronounMatrixRef.current,
                policy: { sfx: sfxModeRef.current },
                context: priorContext || undefined,
              }),
              signal,
            });
            const fullData = await readTranslationResponse<{ text: string }>(fullRes);
            const fullParsed = (fullData.text ? parseLLMJSON(fullData.text) : null) as
              | { bubbles?: TranslatedBubble[] }
              | null;
            const fullBubbles = fullParsed && Array.isArray(fullParsed.bubbles)
              ? normalizeTargetTranslationPayload(fullParsed, targetLang).bubbles ?? []
              : [];
            if (fullBubbles.length > 0) {
              allBubbles = fullBubbles.filter((b) => b.box?.length === 4 && b.box.every(Number.isFinite));
              successCount = 1;
              validPayloadCount = 1;
              fullPageUsed = true;
            }
          } catch (err: unknown) {
            console.warn("Full-page pre-pass failed; falling back to NSFW slicing:", err);
            if (isUserCancelledError(err)) throw err;
          }
        }
        if (!fullPageUsed) {
        const imgEl = await waitForImageReady(recognitionUrl);
        const isLongStrip = isWebtoonStrip(imgEl.naturalWidth, imgEl.naturalHeight);

        if (isLongStrip) {
          const chunkPlan = planWebtoonChunking(imgEl.naturalWidth, imgEl.naturalHeight);
          const chunkSlices: { chunk: (typeof chunkPlan.chunks)[number]; base64: string }[] = [];

          for (const chunk of chunkPlan.chunks) {
            const canvas = document.createElement("canvas");
            canvas.width = chunk.width;
            canvas.height = chunk.height;
            const ctx = canvas.getContext("2d");
            if (!ctx) {
              throw new Error("Canvas 2D context is unavailable for Webtoon chunk slicing");
            }
            ctx.drawImage(imgEl, 0, chunk.sourceY, chunk.width, chunk.height, 0, 0, chunk.width, chunk.height);
            const chunkBase64 = await canvasToBase64Async(canvas, "image/jpeg", 0.95);
            canvas.width = 0;
            canvas.height = 0;
            chunkSlices.push({ chunk, base64: chunkBase64 });
          }

          setTranslationResult(`กำลังแปลเว็บตูนขนาดยาวทั้งหมด ${chunkSlices.length} ชิ้นส่วนพร้อมกัน...`);
          const chunkResults = await Promise.all(
            chunkSlices.map(async ({ chunk, base64: chunkBase64 }) => {
              try {
                const res = await fetch("/api/translate", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    imageBase64: chunkBase64,
                    mimeType: "image/jpeg",
                    targetLang,
                    sourceLang,
                    modelPreference,
                    apiKey: userApiKey,
                    allowPreview: allowPreviewModels,
                    glossary: glossaryRef.current,
                    pronounMatrix: pronounMatrixRef.current,
                    policy: { sfx: sfxModeRef.current },
                    context: priorContext || undefined,
                  }),
                  signal,
                });
                const data = await readTranslationResponse<{ text: string }>(res);

                let parsed = parseLLMJSON(data.text) as
                  | { bubbles?: TranslatedBubble[] }
                  | null;
                if (!parsed || !Array.isArray(parsed.bubbles)) {
                  throw new Error("Translation response malformed: bubbles array missing.");
                }
                parsed = normalizeTargetTranslationPayload(parsed, targetLang);
                const sliceBubbles =
                  pronounMatrixRef.current && pronounMatrixRef.current.length > 0 && Array.isArray(parsed.bubbles)
                    ? parsed.bubbles.map((b) => auditBubbleWithPersona(b, pronounMatrixRef.current).bubble)
                    : (parsed.bubbles ?? []);
                return { ok: true as const, chunk, sliceBubbles };
              } catch (err: unknown) {
                console.warn(`Webtoon chunk ${chunk.index} failed:`, err);
                return { ok: false as const, err };
              }
            }),
          );

          const rawGlobalBubbles: GlobalBubbleRecord[] = [];
          for (const result of chunkResults) {
            if (!result.ok) {
              const err = result.err;
              if (isUserCancelledError(err)) throw err;
              if (getTranslationRetryDelay(err) !== null) {
                throw err;
              }
              continue;
            }
            const { chunk, sliceBubbles } = result;
            for (const b of sliceBubbles) {
              const validBox: [number, number, number, number] =
                b.box && b.box.length === 4
                  ? [b.box[0], b.box[1], b.box[2], b.box[3]]
                  : [0, 0, 1000, 1000];
              const remapped = remapChunkBubbleToGlobal(
                { ...b, box: validBox, chunkIndex: chunk.index },
                chunk,
                imgEl.naturalWidth,
                imgEl.naturalHeight,
              );
              rawGlobalBubbles.push(remapped);
            }
            validPayloadCount++;
            successCount++;
          }

          if (validPayloadCount === 0) {
            throw new Error("Translation failed: no valid webtoon chunk responses.");
          }

          const dedupedGlobal = deduplicateGlobalBubbles(rawGlobalBubbles);
          for (const b of dedupedGlobal) {
            allBubbles.push(b as TranslatedBubble);
          }
        } else {
          // Adaptive Slicing (Ladder Plan Phase 3):
          // Begins with 2 horizontal slices (Level 1). Subdivides only slices that
          // encounter SAFETY_BLOCKED, errors, or empty bubbles down to Level 2 (columns).
          setTranslationResult("กำลังเริ่มแปลด้วย Adaptive Slicing...");
          const sliceTranslator: SliceTranslator = async (slice) => {
            const canvas = document.createElement("canvas");
            canvas.width = slice.sWidth;
            canvas.height = slice.sHeight;
            const ctx = canvas.getContext("2d");
            if (!ctx) {
              throw new Error("Canvas 2D context is unavailable for adaptive slicing");
            }
            ctx.drawImage(imgEl, slice.sx, slice.sy, slice.sWidth, slice.sHeight, 0, 0, slice.sWidth, slice.sHeight);
            const sliceBase64 = await canvasToBase64Async(canvas, "image/jpeg", 0.95);
            canvas.width = 0;
            canvas.height = 0;

            try {
              const res = await fetch("/api/translate", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  imageBase64: sliceBase64,
                  mimeType: "image/jpeg",
                  targetLang,
                  sourceLang,
                  modelPreference,
                  apiKey: userApiKey,
                  allowPreview: allowPreviewModels,
                  glossary: glossaryRef.current,
                  pronounMatrix: pronounMatrixRef.current,
                  policy: { sfx: sfxModeRef.current },
                  context: priorContext || undefined,
                }),
                signal,
              });
              const data = await readTranslationResponse<{ text: string }>(res);

              let parsed = parseLLMJSON(data.text) as
                | { bubbles?: TranslatedBubble[] }
                | null;
              if (!parsed || !Array.isArray(parsed.bubbles)) {
                throw new Error("Translation response malformed: bubbles array missing.");
              }
              parsed = normalizeTargetTranslationPayload(parsed, targetLang);
              const sliceBubbles =
                pronounMatrixRef.current && pronounMatrixRef.current.length > 0 && Array.isArray(parsed.bubbles)
                  ? parsed.bubbles.map((b) => auditBubbleWithPersona(b, pronounMatrixRef.current).bubble)
                  : (parsed.bubbles ?? []);

              validPayloadCount++;
              successCount++;
              return {
                ok: true,
                bubbles: sliceBubbles,
                isBlockedOrEmpty: sliceBubbles.length === 0,
              };
            } catch (err: unknown) {
              if (isUserCancelledError(err)) throw err;
              if (getTranslationRetryDelay(err) !== null) {
                throw err;
              }
              console.warn(`Adaptive slice ${slice.id} failed:`, err);
              return {
                ok: false,
                bubbles: [],
                isBlockedOrEmpty: true,
                error: err,
              };
            }
          };

          const adaptiveResult = await runAdaptiveSlicing({
            pageWidth: imgEl.naturalWidth || 1000,
            pageHeight: imgEl.naturalHeight || 1600,
            translator: sliceTranslator,
            onSliceStart: (slice, totalSoFar) => {
              setTranslationResult(`กำลังแปลชิ้นส่วน Adaptive Slicing (${slice.id}, รวม ${totalSoFar} ชิ้น)...`);
            },
          });

          if (adaptiveResult.successfulSlices.length === 0 && adaptiveResult.bubbles.length === 0) {
            throw new TranslationRequestError(
              "Translation failed: no valid NSFW slice responses.",
              400,
              "SAFETY_BLOCKED",
            );
          }

          for (const b of adaptiveResult.bubbles) {
            allBubbles.push(b);
          }
        }
        }

        allBubbles = applySfxPolicyToBubbles(
          deduplicateOverlappingTranslations(deduplicateBubbleSFX(allBubbles, 3)),
        ).filter(b =>
          withinTranslationScope(b.box, textScope) || outsideProtectedAreas(b.box, textScope));
        const completeness = await recoverDetectedOmissions(allBubbles);
        console.info("[Translation Coverage]", {page:pageIndex+1, detected:textScope?.allowed.length ?? null,
          retained:allBubbles.length, recovered:completeness.bubbles.length-allBubbles.length, missing:completeness.missing.length});

        const outcome = resolveTranslationOutcome(
          completeness.bubbles,
          getManualBubblesForPage(pageUrl),
        );
        if (outcome.kind === "clean-only") {
          await cacheBackgroundOnly(backgroundUrl, pageUrl, jobTargetIdentity);
          if (completeness.missing.length > 0 && activePageRef.current === pageUrl) {
            setTranslationResult(`⚠️ ยังขาดคำแปล ${completeness.missing.length} จุด กรุณาตรวจหน้านี้ก่อนส่งออก`);
          }
          return true;
        }

        const reviewedBubbles = await reviewPage(outcome.bubbles);
        const styledBubbles = preserveManualStyleProfiles(
          reviewedBubbles,
          bubbleCacheRef.current.get(pageUrl) ?? [],
        );
        const coloredBubbles = await enrichBubblesWithColorProfiles(
          styledBubbles,
          recognitionUrl,
        );
        if (!await sizeNewTranslatedBubbles(coloredBubbles.filter(bubble => !bubble.isManual), pageUrl, signal)) return false;
        await renderAndCacheTranslation(
          coloredBubbles,
          backgroundUrl,
          pageUrl,
          pageIndex,
          jobTargetIdentity,
        );
        bubbleCacheRef.current.set(pageUrl, coloredBubbles);
        installReviewRetry();
        autoLearnCandidates(coloredBubbles);
        pageTargetCacheRef.current.set(pageUrl, jobTargetIdentity);
        completedPagesRef.current.add(pageUrl);
        markPageDirty(pageUrl, false);
        void runResidueCleanup(pageUrl, coloredBubbles);

        if (activePageRef.current === pageUrl) {
          const scriptWarning = unresolvedScriptWarning(coloredBubbles);
          setTranslationResult(scriptWarning ?? (completeness.missing.length > 0
            ? `⚠️ ยังขาดคำแปล ${completeness.missing.length} จุด กรุณาตรวจหน้านี้ก่อนส่งออก`
            : coloredBubbles.some(needsQualityReview)
              ? "⚠️ แปลสำเร็จ แต่มีคำแปลที่ต้องตรวจ เปิดแก้ไขข้อความเพื่อเทียบต้นฉบับและดูคำแนะนำ"
              : `✅ แปลสำเร็จ!${fullPageUsed ? " (ทั้งหน้า — ไม่ต้องซอย)" : ` (ได้ ${successCount}/6 ส่วน)`}`));
          setShowTranslate(false);
        }
        return true;
      }

      let res: Response;
      if (
        activePageRef.current === pageUrl &&
        modelPreference.engine === "auto"
      ) {
        setTranslationResult("กำลังแปลด้วย Auto · จะสลับโมเดลที่พร้อมใช้เมื่อจำเป็น…");
      } else if (
        activePageRef.current === pageUrl &&
        modelPreference.engine === "local"
      ) {
        setTranslationResult(
          `กำลังแปลด้วยโมเดลโลคอล ${modelPreference.model || "Ollama"} บนเครื่องของคุณ (อาจใช้เวลา 30-90 วินาที)…`,
        );
      }
      const reportModelSwitch = (event: { model: string; fallbackCount: number }) => {
        if (activePageRef.current === pageUrl) {
          setTranslationResult(`กำลังแปลด้วย Auto · สลับไป ${event.model} (fallback ${event.fallbackCount} ครั้ง)…`);
        }
      };
      const wantsProgress = modelPreference.engine === "auto";
      // Ladder Phase 2: one crop-pack request (low-res page thumbnail as
      // context + one tight crop per pre-detected text region from the
      // cleaning pipeline). Tried when the whole-page attempt is
      // safety-blocked on every model, before escalating to slicing.
      // Returns a response payload shaped like a normal translation
      // response (boxes already remapped to page coordinates), or null
      // when the rung is not viable for this page.
      const attemptBubbleCropPack = async (): Promise<{
        text: string;
        meta?: TranslationObservabilityMeta;
      } | null> => {
        try {
          const cleaningResult =
            cleaningResultsByPageRef.current?.get(pageUrl) ??
            (pagesRef.current?.[pageIndex]
              ? cleaningResultsByPageRef.current?.get(pagesRef.current[pageIndex])
              : undefined);
          const regions = cleaningResult?.regions ?? [];
          if (regions.length === 0) {
            logWarn(
              "translate",
              `แปลหน้า ${pageIndex + 1}: ข้าม Bubble Crop Pack (ไม่มี text regions ในผลคลีน)`,
              {
                page: pageIndex + 1,
                pageUrl,
                reason: "crop:skipped-no-regions",
              },
            );
            lastCropOutcomeRef.current = "crop:skipped-no-regions";
            return null;
          }
          const imgEl = await waitForImageReady(preparedPage.recognitionUrl, 2000);
          const pageW = imgEl.naturalWidth;
          const pageH = imgEl.naturalHeight;
          if (!pageW || !pageH) {
            logWarn(
              "translate",
              `แปลหน้า ${pageIndex + 1}: ข้าม Bubble Crop Pack (ขนาดภาพไม่ถูกต้อง)`,
              {
                page: pageIndex + 1,
                pageUrl,
                reason: "crop:skipped-no-plan",
              },
            );
            lastCropOutcomeRef.current = "crop:skipped-no-plan";
            return null;
          }
          // Region rects live in cleaning-source pixel space; rescale to
          // the recognition image if its dimensions differ.
          const scaleX = cleaningResult?.width ? pageW / cleaningResult.width : 1;
          const scaleY = cleaningResult?.height ? pageH / cleaningResult.height : 1;
          const rects = regions.map((r) => ({
            x: r.rect.x * scaleX,
            y: r.rect.y * scaleY,
            width: r.rect.width * scaleX,
            height: r.rect.height * scaleY,
          }));
          const plan = planBubbleCrops(rects, pageW, pageH);
          if (!plan) {
            logWarn(
              "translate",
              `แปลหน้า ${pageIndex + 1}: ข้าม Bubble Crop Pack (planBubbleCrops คืนค่า null)`,
              {
                page: pageIndex + 1,
                pageUrl,
                reason: "crop:skipped-no-plan",
                regionsCount: regions.length,
              },
            );
            lastCropOutcomeRef.current = "crop:skipped-no-plan";
            return null;
          }
          const renderCrop = (
            rect: { x: number; y: number; width: number; height: number },
            maxDim?: number,
          ): string => {
            const scale = maxDim
              ? Math.min(1, maxDim / Math.max(rect.width, rect.height))
              : 1;
            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.round(rect.width * scale));
            canvas.height = Math.max(1, Math.round(rect.height * scale));
            const ctx = canvas.getContext("2d");
            if (!ctx) throw new Error("Canvas 2D context is unavailable for crop pack");
            ctx.drawImage(
              imgEl,
              rect.x,
              rect.y,
              rect.width,
              rect.height,
              0,
              0,
              canvas.width,
              canvas.height,
            );
            const data = canvas.toDataURL("image/jpeg", 0.9).split(",")[1];
            canvas.width = 0;
            canvas.height = 0;
            return data;
          };
          const crops = plan.crops.map((c) => ({ base64: renderCrop(c.rect) }));

          const executeCropRequest = async (omitContextThumbnail: boolean) => {
            const thumbnailBase64 = omitContextThumbnail
              ? undefined
              : renderCrop({ x: 0, y: 0, width: pageW, height: pageH }, 640);
            const cropRes = await fetch("/api/translate", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                ...(wantsProgress ? { Accept: "application/x-ndjson" } : {}),
              },
              body: JSON.stringify({
                imageBase64: thumbnailBase64,
                mimeType: "image/jpeg",
                targetLang,
                sourceLang,
                modelPreference,
                apiKey: userApiKey,
                allowPreview: allowPreviewModels,
                glossary: glossaryRef.current,
                pronounMatrix: pronounMatrixRef.current,
                policy: { sfx: sfxModeRef.current },
                context: priorContext || undefined,
                cropPack: { crops, omitContextThumbnail },
              }),
              signal,
            });
            return await readTranslationResponse<{
              text: string;
              meta?: TranslationObservabilityMeta;
            }>(cropRes, wantsProgress ? reportModelSwitch : undefined);
          };

          let cropData: { text: string; meta?: TranslationObservabilityMeta } | null = null;
          let omittedContext = false;
          try {
            cropData = await executeCropRequest(false);
          } catch (firstErr) {
            const isSafety =
              (firstErr instanceof TranslationRequestError && firstErr.code === "SAFETY_BLOCKED") ||
              classifyTranslationError(firstErr).code === "SAFETY_BLOCKED";
            if (isSafety) {
              logWarn(
                "translate",
                `แปลหน้า ${pageIndex + 1}: Crop Pack ติดคัดกรอง (SAFETY_BLOCKED) มีแนวโน้มเกิดจากภาพบริบททั้งหน้า — กำลังลองใหม่แบบตัด context thumbnail ออก...`,
                { page: pageIndex + 1, pageUrl },
              );
              try {
                cropData = await executeCropRequest(true);
                omittedContext = true;
              } catch (secondErr) {
                const classified = classifyTranslationError(secondErr);
                const code =
                  (secondErr instanceof TranslationRequestError &&
                  secondErr.code &&
                  secondErr.code !== "bad_request"
                    ? secondErr.code
                    : classified.code) || "UNKNOWN";
                const outcome = `crop:request-failed:${code}`;
                logWarn("translate", `แปลหน้า ${pageIndex + 1}: Crop Pack ล้มเหลว (${outcome})`, {
                  page: pageIndex + 1,
                  pageUrl,
                  reason: outcome,
                  error: secondErr instanceof Error ? secondErr.message : String(secondErr),
                });
                lastCropOutcomeRef.current = outcome;
                return null;
              }
            } else {
              const classified = classifyTranslationError(firstErr);
              const code =
                (firstErr instanceof TranslationRequestError &&
                firstErr.code &&
                firstErr.code !== "bad_request"
                  ? firstErr.code
                  : classified.code) || "UNKNOWN";
              const outcome = `crop:request-failed:${code}`;
              logWarn("translate", `แปลหน้า ${pageIndex + 1}: Crop Pack ล้มเหลว (${outcome})`, {
                page: pageIndex + 1,
                pageUrl,
                reason: outcome,
                error: firstErr instanceof Error ? firstErr.message : String(firstErr),
              });
              lastCropOutcomeRef.current = outcome;
              return null;
            }
          }

          if (!cropData) return null;
          const cropParsed = (cropData.text ? parseLLMJSON(cropData.text) : cropData) as
            | { bubbles?: unknown[] }
            | null;
          if (!cropParsed || !Array.isArray(cropParsed.bubbles)) {
            const outcome = "crop:invalid-response";
            logWarn("translate", `แปลหน้า ${pageIndex + 1}: Crop Pack ตอบกลับไม่ถูกต้อง (${outcome})`, {
              page: pageIndex + 1,
              pageUrl,
              reason: outcome,
            });
            lastCropOutcomeRef.current = outcome;
            return null;
          }
          const remapped: Record<string, unknown>[] = [];
          for (const raw of cropParsed.bubbles) {
            if (!raw || typeof raw !== "object") continue;
            const bubble = raw as Record<string, unknown>;
            const cropIndex = typeof bubble.crop === "number" ? bubble.crop : NaN;
            const item = plan.crops.find((c) => c.index === cropIndex);
            if (!item || !Array.isArray(bubble.box) || bubble.box.length !== 4) continue;
            const rest: Record<string, unknown> = { ...bubble };
            delete rest.crop;
            remapped.push({
              ...rest,
              box: remapCropBubbleBox(
                bubble.box as number[],
                item.rect,
                pageW,
                pageH,
              ),
            });
          }
          if (remapped.length === 0) {
            const outcome = "crop:invalid-response";
            logWarn("translate", `แปลหน้า ${pageIndex + 1}: Crop Pack ไม่มีบับเบิลที่ remap ได้ (${outcome})`, {
              page: pageIndex + 1,
              pageUrl,
              reason: outcome,
            });
            lastCropOutcomeRef.current = outcome;
            return null;
          }
          logInfo(
            "translate",
            `แปลหน้า ${pageIndex + 1}: กู้คืนสำเร็จด้วย Bubble Crop Pack (crop:recovered)`,
            {
              page: pageIndex + 1,
              pageUrl,
              reason: "crop:recovered",
              bubbleCount: remapped.length,
              omittedContext,
            },
          );
          lastCropOutcomeRef.current = "crop:recovered";
          return {
            text: JSON.stringify({ bubbles: remapped }),
            meta: cropData.meta,
          };
        } catch (unhandledErr) {
          const outcome = "crop:invalid-response";
          logWarn("translate", `แปลหน้า ${pageIndex + 1}: Crop Pack ขัดข้อง (${outcome})`, {
            page: pageIndex + 1,
            pageUrl,
            reason: outcome,
            error: unhandledErr instanceof Error ? unhandledErr.message : String(unhandledErr),
          });
          lastCropOutcomeRef.current = outcome;
          return null;
        }
      };
      try {
        res = await fetch("/api/translate", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(wantsProgress ? { Accept: "application/x-ndjson" } : {}),
          },
          body: JSON.stringify({
            imageBase64: base64,
            mimeType: actualMimeType,
            targetLang,
            sourceLang,
            modelPreference,
            apiKey: userApiKey,
            allowPreview: allowPreviewModels, glossary: glossaryRef.current, pronounMatrix: pronounMatrixRef.current,
            policy: { sfx: sfxModeRef.current },
            context: priorContext || undefined,
          }),
          signal,
        });
      } catch (err) {
        if (isUserCancelledError(err)) throw err;
        // Network-level failure ("Failed to fetch"): transient, retryable.
        throw new TranslationRequestError(
          "Network error: ลองใหม่อีกครั้ง",
          0,
          "NETWORK",
          true,
        );
      }

      let data: { text: string; meta?: TranslationObservabilityMeta } = { text: "" };
      try {
        data = await readTranslationResponse<{
          text: string;
          meta?: TranslationObservabilityMeta;
        }>(res, wantsProgress ? reportModelSwitch : undefined);
      } catch (err: unknown) {
        if (!forceNsfwBypass && !nsfwBypassMode) {
          const isSafety =
            (err instanceof TranslationRequestError && err.code === "SAFETY_BLOCKED") ||
            classifyTranslationError(err).code === "SAFETY_BLOCKED";
          if (isSafety) {
            // Ladder Phase 2 sits between the model hop (server-side) and
            // adaptive slicing: try one crop-pack request first.
            const cropData = await attemptBubbleCropPack();
            if (cropData) {
              console.log(
                `[Auto-Ladder] Page ${pageIndex + 1} safety-blocked on whole-page attempt. Recovered via bubble crop pack.`,
              );
              if (activePageRef.current === pageUrl) {
                setTranslationResult(
                  "🛡️ ติดระบบคัดกรองเนื้อหา — แปลสำเร็จด้วยชุดภาพตัดบับเบิล (Crop Pack)...",
                );
              }
              data = cropData;
            } else {
              console.log(
                `[Auto-Ladder] Page ${pageIndex + 1} safety-blocked on whole-page attempt. Escalating to Adaptive Slicing...`
              );
              if (activePageRef.current === pageUrl) {
                setTranslationResult(
                  "🛡️ ติดระบบคัดกรองเนื้อหา — กำลังไต่บันไดไป Adaptive Slicing อัตโนมัติ...",
                );
              }
              return await performTranslation(
                preparedPage,
                pageUrl,
                pageIndex,
                true, // forceNsfwBypass = true
                isAutoRetry,
                signal,
                requestedTarget,
                true, // skipFullPagePrePass = true
              );
            }
          } else {
            throw err;
          }
        } else {
          throw err;
        }
      }
      let responseMeta = data.meta;
      let parsed = (data.text ? parseLLMJSON(data.text) : data) as
        | ({ bubbles?: unknown[] } & Record<string, unknown>)
        | null;
      // Gemini sometimes returns a valid JSON object that omits "bubbles"
      // (e.g. an explanatory reply or an empty-scan response). Treat that as
      // "no text found" instead of a hard failure so the page can fall
      // through to clean-only / auto-retry handling below.
      if (!parsed || typeof parsed !== "object") {
        throw new Error("Translation response malformed: invalid JSON.");
      }
      if (!Array.isArray(parsed.bubbles)) {
        parsed = { ...parsed, bubbles: [] as TranslatedBubble[] };
      }
      const typedParsed = parsed as { bubbles?: TranslatedBubble[] } & Record<string, unknown>;
      const normalized = normalizeTargetTranslationPayload(typedParsed, targetLang);
      let pageBubbles: TranslatedBubble[] = normalized.bubbles ?? [];
      // Foreign-script leakage is repaired per point by the single bounded
      // repair round inside reviewPage below. A whole-image retry here would
      // stack a second automatic correction pass on top of point repair, so
      // only the genuinely distinct 0-bubble recognition failure retries the
      // enhanced image.
      if (
        pageBubbles.length === 0
        && !isAutoRetry
        && !nsfwBypassMode
        && !forceNsfwBypass
      ) {
        console.log(`[Auto-Retry] 0 bubbles found for page ${pageIndex + 1}. Retrying with enhanced single image...`);
        if (activePageRef.current === pageUrl) {
          setTranslationResult(
            "⏳ ไม่พบข้อความ! กำลังปรับความคมชัดภาพและ Auto-Retry...",
          );
        }

        const imgEl = await waitForImageReady(recognitionUrl);
        const canvas = document.createElement("canvas");
        canvas.width = imgEl.naturalWidth;
        canvas.height = imgEl.naturalHeight;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          throw new Error("Translation failed: enhanced image canvas unavailable.");
        }
        ctx.filter = "contrast(1.35) brightness(1.05)";
        ctx.drawImage(imgEl, 0, 0);
        let enhancedBase64 = "";
        let enhancedMime = "image/jpeg";
        if (typeof navigator === "undefined" || !navigator.userAgent.includes("jsdom")) {
          const enhancedBlob = await new Promise<Blob | null>((resolve) => {
            const timeout = setTimeout(() => resolve(null), 500);
            try {
              canvas.toBlob((b) => {
                clearTimeout(timeout);
                resolve(b);
              }, "image/webp", 0.85);
            } catch {
              clearTimeout(timeout);
              resolve(null);
            }
          });
          if (enhancedBlob && enhancedBlob.type === "image/webp" && enhancedBlob.size > 0) {
            enhancedBase64 = await readBlobAsBase64(enhancedBlob);
            enhancedMime = "image/webp";
          }
        }
        if (!enhancedBase64) {
          enhancedBase64 = await canvasToBase64Async(canvas, "image/jpeg", 0.95);
          enhancedMime = "image/jpeg";
        }
        canvas.width = 0;
        canvas.height = 0;
        if (!enhancedBase64) {
          throw new Error("Translation failed: enhanced image encoding failed.");
        }

        const retryRes = await fetch("/api/translate", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(wantsProgress ? { Accept: "application/x-ndjson" } : {}),
          },
          body: JSON.stringify({
            imageBase64: enhancedBase64,
            mimeType: enhancedMime,
            targetLang,
            sourceLang,
            modelPreference,
            apiKey: userApiKey,
            allowPreview: allowPreviewModels, isRetry: true, glossary: glossaryRef.current, pronounMatrix: pronounMatrixRef.current,
            policy: { sfx: sfxModeRef.current },
            context: priorContext || undefined,
          }),
          signal,
        });
        const retryData =
          await readTranslationResponse<{
            text: string;
            meta?: TranslationObservabilityMeta;
          }>(retryRes, wantsProgress ? reportModelSwitch : undefined);
        responseMeta = retryData.meta;
        const retryParsed = (retryData.text
          ? parseLLMJSON(retryData.text)
          : retryData) as { bubbles?: unknown[] } | null;
        if (!retryParsed || !Array.isArray(retryParsed.bubbles)) {
          throw new Error("Translation retry response malformed: bubbles array missing.");
        }
        const retryNormalized = normalizeTargetTranslationPayload(
          retryParsed as { bubbles?: unknown[] } & Record<string, unknown>,
          targetLang,
        );
        const retryBubbles: TranslatedBubble[] =
          (retryNormalized as { bubbles?: TranslatedBubble[] }).bubbles ?? [];
        // The retry replaced the first response only when the first pass had
        // nothing to keep (0 bubbles); contamination is handled per point by
        // the bounded repair round, not by swapping whole-image passes.
        if (pageBubbles.length === 0) {
          parsed = retryNormalized;
          pageBubbles = retryBubbles;
        }
      }

      if (pronounMatrixRef.current && pronounMatrixRef.current.length > 0) {
        pageBubbles = pageBubbles.map((bubble) => {
          return auditBubbleWithPersona(bubble, pronounMatrixRef.current).bubble;
        });
      }

      const dedupedBubbles = deduplicateOverlappingTranslations(deduplicateBubbleSFX(pageBubbles, 3));
      const withPolicy = applySfxPolicyToBubbles(dedupedBubbles);
      const filteredParsed = withPolicy.filter(
        (b) => isSfxBubble(b) || withinTranslationScope(b.box, textScope) ||
          outsideProtectedAreas(b.box, textScope),
      );

      // Fast optimistic render: display the primary translated bubbles on the canvas
      // immediately (~3.5s) so the user never sees a bare English page while omission
      // checks or style enrichments finish.
      const initialOutcome = resolveTranslationOutcome(
        filteredParsed,
        getManualBubblesForPage(pageUrl),
      );
      if (initialOutcome.kind !== "clean-only" && initialOutcome.bubbles.length > 0) {
        // Preserve manual style overrides from the previous generation — the
        // optimistic cache write would otherwise clobber them before the final
        // render's own preservation runs.
        const previousCached = bubbleCacheRef.current.get(pageUrl) ?? [];
        const optimisticPreserved = preserveManualStyleProfiles(
          initialOutcome.bubbles,
          previousCached,
        );
        discardOptimisticResidue = true;
        void renderAndCacheTranslation(
          optimisticPreserved,
          backgroundUrl,
          pageUrl,
          pageIndex,
          jobTargetIdentity,
          signal,
        )
          .catch(() => {
            // Non-blocking optimistic preview: final renderAndCacheTranslation handles full delivery
          });
      }

      const completeness = await recoverDetectedOmissions(filteredParsed);
      console.info("[Translation Coverage]", {page:pageIndex+1, detected:textScope?.allowed.length ?? null,
        received:pageBubbles.length, retained:filteredParsed.length, recovered:completeness.bubbles.length-filteredParsed.length,
        missing:completeness.missing.length});

      const outcome = resolveTranslationOutcome(
        completeness.bubbles,
        getManualBubblesForPage(pageUrl),
      );
      if (outcome.kind === "clean-only") {
        // cacheBackgroundOnly owns this page's caches from here on.
        discardOptimisticResidue = false;
        await cacheBackgroundOnly(backgroundUrl, pageUrl, jobTargetIdentity);
        if (completeness.missing.length > 0 && activePageRef.current === pageUrl) {
          setTranslationResult(`⚠️ ยังขาดคำแปล ${completeness.missing.length} จุด กรุณาตรวจหน้านี้ก่อนส่งออก`);
        }
        return true;
      }

      const reviewedBubbles = await reviewPage(outcome.bubbles);
      const styledBubbles = preserveManualStyleProfiles(
        reviewedBubbles,
        bubbleCacheRef.current.get(pageUrl) ?? [],
      );
      const coloredBubbles = await enrichBubblesWithColorProfiles(
        styledBubbles,
        recognitionUrl,
      );
      if (!await sizeNewTranslatedBubbles(coloredBubbles.filter(bubble => !bubble.isManual), pageUrl, signal)) return false;
      await renderAndCacheTranslation(
        coloredBubbles,
        backgroundUrl,
        pageUrl,
        pageIndex,
        jobTargetIdentity,
      );
      discardOptimisticResidue = false;
      bubbleCacheRef.current.set(pageUrl, coloredBubbles);
      installReviewRetry();
        autoLearnCandidates(coloredBubbles);
      pageTargetCacheRef.current.set(pageUrl, jobTargetIdentity);
      completedPagesRef.current.add(pageUrl);
      markPageDirty(pageUrl, false);
      void runResidueCleanup(pageUrl, coloredBubbles);

      if (activePageRef.current === pageUrl) {
        const scriptWarning = unresolvedScriptWarning(coloredBubbles);
        if (scriptWarning) {
          setTranslationResult(scriptWarning);
        } else if (completeness.missing.length > 0) {
          setTranslationResult(`⚠️ ยังขาดคำแปล ${completeness.missing.length} จุด กรุณาตรวจหน้านี้ก่อนส่งออก`);
        } else if (coloredBubbles.some(needsQualityReview)) {
          setTranslationResult("⚠️ แปลสำเร็จ แต่มีคำแปลที่ต้องตรวจ เปิดแก้ไขข้อความเพื่อเทียบต้นฉบับและดูคำแนะนำ");
        } else if (responseMeta) {
          const elapsedSeconds = Math.max(0, responseMeta.elapsedMs / 1000).toFixed(1);
          const stepLabel = responseMeta.ladderStep || (forceNsfwBypass ? "slice" : "full");
          const tokensText = responseMeta.usageMetadata?.totalTokenCount
            ? ` · ${responseMeta.usageMetadata.totalTokenCount.toLocaleString()} tokens`
            : "";
          const fallbackText = responseMeta.fallbackCount > 0
            ? ` · fallback ${responseMeta.fallbackCount} ครั้ง`
            : "";
          setTranslationResult(
            `✅ แปลล่าสุด: ${stepLabel} · ${responseMeta.model}${tokensText} · ${elapsedSeconds} วิ${fallbackText}`,
          );
        } else {
          setTranslationResult("✅ แปลสำเร็จ! ข้อความถูกวาดทับลงบนภาพแล้ว");
        }
        setShowTranslate(false);
      }

      logInfo(
        "translate",
        `แปลหน้า ${pageIndex + 1} สำเร็จ (${responseMeta?.model || "unknown"}, ladder=${responseMeta?.ladderStep || (forceNsfwBypass ? "slice" : "full")}${responseMeta?.usageMetadata ? `, tokens=${responseMeta.usageMetadata.totalTokenCount}` : ""})`,
        {
          page: pageIndex + 1,
          model: responseMeta?.model,
          ladderStep: responseMeta?.ladderStep || (forceNsfwBypass ? "slice" : "full"),
          usageMetadata: responseMeta?.usageMetadata,
          elapsedMs: responseMeta?.elapsedMs,
        },
      );

      setPageTranslationSuccesses((prev) => ({
        ...prev,
        [pageUrl]: {
          status: "translated",
          model: responseMeta?.model,
          ladderStep:
            responseMeta?.ladderStep || (forceNsfwBypass ? "slice" : "full"),
          cropOutcome: lastCropOutcomeRef.current,
          totalTokens: responseMeta?.usageMetadata?.totalTokenCount,
          elapsedMs: responseMeta?.elapsedMs,
          at: Date.now(),
        },
      }));
      clearPageTranslationFailure(pageUrl);
    if (!forceNsfwBypass) {
      lastCropOutcomeRef.current = undefined;
    }
      return true;
    } catch (error: unknown) {
      // Only aborts this app initiated on purpose (user cancel, unmount,
      // quota stop, batch teardown) stay silent. A bare AbortError from
      // the request layer is an unexpected interruption: record it as a
      // page failure so the UI can show what happened (checklist P0-5).
      const silentAbort = isSilentAbortError(error, signal);
      if (!silentAbort) {
        const classified = classifyTranslationError(error);
        const failure: PageTranslationFailure = {
          status: "failed",
          code: classified.code,
          message:
            classified.description ||
            (error instanceof Error ? error.message : String(error)),
          // eslint-disable-next-line react-hooks/purity
          at: Date.now(),
          cropOutcome: lastCropOutcomeRef.current,
        };
        setPageTranslationFailures((prev) => ({
          ...prev,
          [pageUrl]: failure,
        }));
        setPageTranslationSuccesses((prev) => {
          if (!prev[pageUrl]) return prev;
          const next = { ...prev };
          delete next[pageUrl];
          return next;
        });
        logError(
          "translate",
          `แปลหน้า ${pageIndex + 1} ไม่สำเร็จ (${classified.code || "ERROR"}): ${failure.message}`,
          {
            page: pageIndex + 1,
            code: classified.code,
            cropOutcome: lastCropOutcomeRef.current,
          },
        );
      }
      if (
        activePageRef.current === pageUrl
        && !silentAbort
      ) {
        setTranslationResult("❌ Error: " + (error instanceof Error ? error.message : String(error)));
      }
      throw error; // Rethrow so the caller can handle 429
    } finally {
      if (discardOptimisticResidue) {
        bubbleCacheRef.current.delete(pageUrl);
        translatedImageCacheRef.current.delete(pageUrl);
        renderedOutputEvidenceRef.current.delete(pageUrl);
      }
    }
  };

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