import { useState, useRef, useEffect, useCallback, useSyncExternalStore, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import { ObservableBubbleMap } from "@/lib/translation/observableBubbleMap";
import type { OverlayTextStyle } from "@/lib/overlay/overlayTypes";
import { LRUMap } from "@/lib/lruMap";
import { LANGUAGE_POLICY_VERSION } from "@/lib/languagePolicy";
import { inspectPageOutputEligibility, type PageTargetIdentity } from "@/lib/translation/pageEligibility";
import type { PageTranslationFailure, PageTranslationSuccess } from "@/lib/translation/types";
import { TRANSLATED_IMAGE_CACHE_LIMIT } from "@/hooks/useTranslationSessionPersistence";
import { syncPageMemoryFromBubbles } from "@/lib/storyContextStore";

export interface UseTranslationPageCachesOptions {
  pages: string[];
  currentPage: number;
  activeBubbles: TranslatedBubble[];
  setCacheRevision: Dispatch<SetStateAction<number>>;
  getPageSourceRevision: (pageUrl: string) => string | undefined;
  textStyleRef: MutableRefObject<OverlayTextStyle>;
  onPageDirtied?: (pageUrl: string) => void;
}

export function useTranslationPageCaches({
  pages,
  currentPage,
  activeBubbles,
  setCacheRevision,
  getPageSourceRevision,
  textStyleRef,
  onPageDirtied,
}: UseTranslationPageCachesOptions) {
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

  const pagesLatestRef = useRef(pages);
  const activePageRef = useRef("");
  useEffect(() => {
    pagesLatestRef.current = pages;
    if (pages.length > 0) {
      activePageRef.current = pages[currentPage];
    }
  }, [currentPage, pages]);

  // Per-page bubble cache, keyed by image data URL so it survives reordering
  const [bubbleCacheStore] = useState(() => new ObservableBubbleMap());
  const bubbleCacheRef = useRef<Map<string, TranslatedBubble[]>>(bubbleCacheStore);
  const bubbleCacheSnapshot = useSyncExternalStore(
    bubbleCacheStore.subscribe,
    bubbleCacheStore.getSnapshot,
    bubbleCacheStore.getSnapshot,
  );
  const pageTargetCacheRef = useRef<Map<string, PageTargetIdentity>>(new Map());
  const renderedOutputEvidenceRef = useRef(
    new Map<string, { url: string; signature: string; backgroundUrl: string }>(),
  );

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

  const markPageDirty = useCallback((pageUrl: string, evictRenderCache: boolean = true) => {
    const nextRev = (pageRevisionsRef.current.get(pageUrl) ?? 0) + 1;
    pageRevisionsRef.current.set(pageUrl, nextRev);
    if (evictRenderCache) {
      renderedOutputEvidenceRef.current.delete(pageUrl);
      translatedImageCacheRef.current.delete(pageUrl);
      setTranslatedImages(new Map(translatedImageCacheRef.current));
    }
    const dirtyPageIndex = pagesLatestRef.current.indexOf(pageUrl);
    const dirtyBubbles = bubbleCacheRef.current.get(pageUrl);
    if (dirtyPageIndex >= 0 && dirtyBubbles) {
      syncPageMemoryFromBubbles(dirtyPageIndex, pageUrl, dirtyBubbles);
    }
    setCacheRevision((rev) => rev + 1);
    onPageDirtiedRef.current?.(pageUrl);
  }, [setCacheRevision]);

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

  const inspectPageOutputEligibilityForUrl = (pageUrl: string) =>
    inspectPageOutputEligibility({
      targetIdentity: pageTargetCacheRef.current.get(pageUrl),
      points: (bubbleCacheRef.current.get(pageUrl) ?? []).map((bubble, index) => ({
        id: String(index),
        text: bubble.t || bubble.translated || "",
        sourceText: bubble.original_text,
        deleted: bubble.deleted,
      })),
      sourceRevision: getPageSourceRevision(pageUrl),
    });

  return {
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
  };
}
