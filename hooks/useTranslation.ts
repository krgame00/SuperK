import type { PageExportSource } from "@/lib/export/pageSource";
import { useState, useRef, useEffect, useCallback } from "react";
import {
  isExplicitUserCancelError,
  isSilentAbortError,
  readTranslationResponse,
  TRANSLATION_ABORT_REASON,
} from "@/lib/translation/requestError";

import { applyTranslationOverlay } from "@/lib/translationOverlay";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import {
  applyLiveSfxPolicy,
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
import { parseLLMJSON } from "@/lib/parseLLMJSON";
import { showSupplementFailureToast } from "@/lib/notify/supplementFailureToast";
import { undoManager } from "@/lib/undoManager";
import { LANGUAGE_POLICY_VERSION, inspectTargetText, normalizeTargetTranslationPayload } from "@/lib/languagePolicy";
import { createPageTargetIdentity, inspectPageOutputEligibility, type PageTargetIdentity } from "@/lib/translation/pageEligibility";
import { useBatchTranslationOrchestrator } from "@/lib/translation/batchOrchestrator";
import { useReviewRepairActions } from "@/lib/translation/reviewRepair";
import { sampleBubbleRegion } from "@/lib/colorMatching/canvasSampler";
import { needsSourceOutlineRefresh, refreshSourceOutline } from "@/lib/colorMatching/outlineMigration";
import { auditBubbleWithPersona } from "@/lib/proofreading/personaGuard";
import type { PageCleaningResult } from "./useCleaning";
import { collectPreviousPagesContext } from "@/lib/translation/crossPageContext";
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
  waitForImageReady,
  enrichBubblesWithColorProfiles,
} from "@/lib/translation/runtimeHelpers";
import { readBlobAsDataUrl } from "@/lib/translation/imageCompression";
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
    glossary,
    glossaryRef,
    lastCropOutcomeRef,
    markPageDirty,
    modelPreference,
    nsfwBypassMode,
    pageTargetCacheRef,
    pagesRef,
    preparedSourceFingerprintsRef,
    pronounMatrix,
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
