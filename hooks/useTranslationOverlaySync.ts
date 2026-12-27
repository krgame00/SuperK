"use client";

import {
  useCallback,
  useEffect,
  useRef,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import { applyTranslationOverlay, type TranslatedBubble } from "@/lib/translationOverlay";
import { applyLiveSfxPolicy, type SfxMode } from "@/lib/translation/sfxPolicy";
import { LRUMap } from "@/lib/lruMap";
import { undoManager } from "@/lib/undoManager";
import { manualSourceSizing } from "@/lib/sourceTextSize";
import { restoreSizing, snapshotSizing, type SizeSnapshot } from "@/lib/savedTextSizing";
import { onWorkspaceEvent } from "@/lib/state/workspaceEventBus";
import { setWorkspaceSetting, useWorkspaceSetting } from "@/lib/state/workspaceSettingsStore";
import {
  reviewApiKeyProvider,
  type TranslationTextStyle,
} from "@/hooks/useTranslationPreferences";

function applyManualSizingOverride(bubble: TranslatedBubble): void {
  bubble.sourceSizing = manualSourceSizing(bubble.sourceSizing, bubble.box);
  delete bubble.layoutSnapshot;
}

export interface UseTranslationOverlaySyncOptions {
  pages: string[];
  pagesRef: MutableRefObject<string[]>;
  currentPage: number;
  viewMode: "single" | "scroll";
  isTranslating: boolean;
  isTranslatingAll: boolean;
  textStyle: TranslationTextStyle;
  setTextStyleState: Dispatch<SetStateAction<TranslationTextStyle>>;
  textStyleRef: MutableRefObject<TranslationTextStyle>;
  sfxModeRef: MutableRefObject<SfxMode>;
  setSfxModeState: Dispatch<SetStateAction<SfxMode>>;
  activeBubbles: TranslatedBubble[];
  setActiveBubbles: Dispatch<SetStateAction<TranslatedBubble[]>>;
  activePageRef: MutableRefObject<string>;
  bubbleCacheRef: MutableRefObject<Map<string, TranslatedBubble[]>>;
  translatedImageCacheRef: MutableRefObject<LRUMap<string, string>>;
  suppressedOverlayPagesRef: MutableRefObject<Set<string>>;
  targetLangRef: MutableRefObject<string>;
  setTranslationResult: Dispatch<SetStateAction<string | null>>;
  setCacheRevision: Dispatch<SetStateAction<number>>;
  markPageDirty: (pageUrl: string, evictRenderCache?: boolean) => void;
  getPageTargetLanguage: (pageUrl: string) => string | undefined;
}

export function useTranslationOverlaySync({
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
}: UseTranslationOverlaySyncOptions) {
  const [autoFitBubbleContour] = useWorkspaceSetting("autoFitContour");
  const prevAutoFitContourRef = useRef(autoFitBubbleContour);

  useEffect(() => {
    textStyleRef.current = textStyle;
    activeBubbles.forEach((b) => {
      if (typeof b.render === "function") b.render();
    });
  }, [textStyle, activeBubbles, textStyleRef]);

  useEffect(() => {
    if (prevAutoFitContourRef.current === autoFitBubbleContour) return;
    prevAutoFitContourRef.current = autoFitBubbleContour;
    for (const [pageUrl, bubbles] of bubbleCacheRef.current.entries()) {
      for (const bubble of bubbles) {
        if (!bubble.deleted) {
          delete bubble.layoutSnapshot;
        }
      }
      markPageDirty(pageUrl);
    }
    const currentKey = activePageRef.current || pagesRef.current[currentPage];
    if (!currentKey || suppressedOverlayPagesRef.current.has(currentKey)) return;
    const cached = bubbleCacheRef.current.get(currentKey);
    if (cached && cached.length > 0) {
      const pageIndex = pagesRef.current.indexOf(currentKey);
      void applyTranslationOverlay({
        bubbles: cached,
        viewMode,
        currentPage: pageIndex >= 0 ? pageIndex : currentPage,
        setTranslationResult,
        textStyleRef,
        pageKeyOverride: currentKey,
        onBubblesMutated: () => markPageDirty(currentKey),
        targetLanguage: getPageTargetLanguage(currentKey) || targetLangRef.current || "th",
        reviewApiKeyProvider,
      });
    }
  }, [
    activePageRef,
    autoFitBubbleContour,
    bubbleCacheRef,
    currentPage,
    getPageTargetLanguage,
    markPageDirty,
    pagesRef,
    setTranslationResult,
    suppressedOverlayPagesRef,
    targetLangRef,
    textStyleRef,
    viewMode,
  ]);

  const setTextStyle = useCallback(
    (
      update:
        | TranslationTextStyle
        | ((previous: TranslationTextStyle) => TranslationTextStyle),
    ) => {
      const before = textStyleRef.current;
      const after = typeof update === "function" ? update(before) : update;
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
      const entries: Array<{
        pageUrl: string;
        bubble: TranslatedBubble;
        before: SizeSnapshot;
        after: SizeSnapshot;
      }> = [];
      for (const [pageUrl, bubbles] of bubbleCacheRef.current) {
        for (const bubble of bubbles) {
          if (bubble.deleted) continue;
          const snapshot = snapshotSizing(bubble);
          applyManualSizingOverride(bubble);
          entries.push({ pageUrl, bubble, before: snapshot, after: snapshotSizing(bubble) });
        }
        markPageDirty(pageUrl);
      }
      const apply = (side: "before" | "after", multiplier: number) => {
        const style = { ...textStyleRef.current, fontSizeMultiplier: multiplier };
        textStyleRef.current = style;
        setTextStyleState(style);
        const touched = new Set<string>();
        for (const entry of entries) {
          restoreSizing(entry.bubble, entry[side]);
          entry.bubble.render?.();
          touched.add(entry.pageUrl);
        }
        touched.forEach((url) => markPageDirty(url));
      };
      undoManager.push({
        label: "ปรับขนาดข้อความทั้งหมด",
        undo: () => apply("before", before.fontSizeMultiplier),
        redo: () => apply("after", after.fontSizeMultiplier),
      });
    },
    [bubbleCacheRef, markPageDirty, setTextStyleState, textStyleRef],
  );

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
    [
      activeBubbles,
      activePageRef,
      bubbleCacheRef,
      currentPage,
      getPageTargetLanguage,
      markPageDirty,
      pagesRef,
      setActiveBubbles,
      setCacheRevision,
      setSfxModeState,
      setTranslationResult,
      sfxModeRef,
      targetLangRef,
      textStyleRef,
      viewMode,
    ],
  );

  // When currentPage or typography style changes, restore cached bubbles and re-apply overlay
  useEffect(() => {
    if (pages.length === 0) return;
    const currentKey = pages[currentPage];
    if (suppressedOverlayPagesRef.current.has(currentKey)) {
      setActiveBubbles((previous) => (previous.length > 0 ? [] : previous));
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
  }, [
    activeBubbles,
    bubbleCacheRef,
    currentPage,
    getPageTargetLanguage,
    isTranslating,
    isTranslatingAll,
    markPageDirty,
    pages,
    setActiveBubbles,
    setTranslationResult,
    suppressedOverlayPagesRef,
    targetLangRef,
    textStyle.fontFamily,
    textStyle.textColor,
    textStyle.textOutline,
    textStyleRef,
    translatedImageCacheRef,
    viewMode,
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
  }, [
    activeBubbles,
    activePageRef,
    bubbleCacheRef,
    currentPage,
    getPageTargetLanguage,
    markPageDirty,
    pages,
    pagesRef,
    setTranslationResult,
    suppressedOverlayPagesRef,
    targetLangRef,
    textStyleRef,
    viewMode,
  ]);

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
    const container =
      viewMode === "scroll"
        ? document.getElementById(`spage-${pageIndex}`)
        : document.getElementById("pageContainer");
    const chromeRoot =
      container?.parentElement?.querySelector("[data-overlay-chrome-layer]") ??
      document.getElementById("overlayChromeLayer");
    chromeRoot?.querySelectorAll("[data-translation-chrome]").forEach((element) => element.remove());
  };

  return {
    setTextStyle,
    setSfxMode,
    clearVisibleTranslation,
  };
}
