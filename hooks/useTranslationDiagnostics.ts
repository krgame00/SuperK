"use client";

import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { applyTranslationOverlay, type TranslatedBubble } from "@/lib/translationOverlay";
import { prepareNewSourceSizing } from "@/lib/sourceTextSizeClient";
import {
  isManualSized,
  resetSizingToAuto,
  restoreSizing,
  snapshotSizing,
  type SizeSnapshot,
} from "@/lib/savedTextSizing";
import { deleteAsset } from "@/lib/projectStore";
import type { LRUMap } from "@/lib/lruMap";
import { undoManager } from "@/lib/undoManager";
import { inspectTargetText } from "@/lib/languagePolicy";
import {
  createPageTargetIdentity,
  type PageTargetIdentity,
} from "@/lib/translation/pageEligibility";
import { waitForImageReady } from "@/lib/translation/runtimeHelpers";
import type { LegacyTargetPage } from "@/lib/translation/types";
import {
  reviewApiKeyProvider,
  type TranslationTextStyle,
} from "@/hooks/useTranslationPreferences";

export interface UseTranslationDiagnosticsOptions {
  pages: string[];
  currentPage: number;
  viewMode: "single" | "scroll";
  activeBubbles: TranslatedBubble[];
  isTranslating: boolean;
  isTranslatingAll: boolean;
  pagesRef: MutableRefObject<string[]>;
  currentPageRef: MutableRefObject<number>;
  activePageRef: MutableRefObject<string>;
  targetLangRef: MutableRefObject<string>;
  textStyleRef: MutableRefObject<TranslationTextStyle>;
  bubbleCacheRef: MutableRefObject<Map<string, TranslatedBubble[]>>;
  pageTargetCacheRef: MutableRefObject<Map<string, PageTargetIdentity>>;
  translatedImageCacheRef: MutableRefObject<LRUMap<string, string>>;
  completedPagesRef: MutableRefObject<Set<string>>;
  pageRevisionsRef: MutableRefObject<Map<string, number>>;
  suppressedOverlayPagesRef: MutableRefObject<Set<string>>;
  translationOperationLockRef: MutableRefObject<boolean>;
  setTranslatedImages: Dispatch<SetStateAction<Map<string, string>>>;
  setCacheRevision: Dispatch<SetStateAction<number>>;
  setActiveBubbles: Dispatch<SetStateAction<TranslatedBubble[]>>;
  setTranslationResult: Dispatch<SetStateAction<string | null>>;
  getPageTargetLanguage: (pageUrl: string) => string | undefined;
  getPageRevision: (pageUrl: string) => number;
  markPageDirty: (pageUrl: string, evictRenderCache?: boolean) => void;
  renderAndCacheTranslation: (
    bubbles: TranslatedBubble[],
    backgroundUrl: string,
    pageUrl: string,
    pageIndex: number,
    targetIdentity?: PageTargetIdentity,
    signal?: AbortSignal,
  ) => Promise<void>;
}

export function useTranslationDiagnostics({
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
}: UseTranslationDiagnosticsOptions) {
  const invalidatePageTranslation = useCallback((pageUrl: string) => {
    bubbleCacheRef.current.delete(pageUrl);
    pageTargetCacheRef.current.delete(pageUrl);
    translatedImageCacheRef.current.delete(pageUrl);
    completedPagesRef.current.delete(pageUrl);
    const nextRev = (pageRevisionsRef.current.get(pageUrl) ?? 0) + 1;
    pageRevisionsRef.current.set(pageUrl, nextRev);
    setTranslatedImages(new Map(translatedImageCacheRef.current));
    setCacheRevision((revision) => revision + 1);
    if (activePageRef.current === pageUrl) setActiveBubbles([]);
    // The persisted blob for this page is orphaned — drop it immediately
    // (it gets re-put on the next save after a fresh translation).
    void deleteAsset(`translated_${encodeURIComponent(pageUrl)}`);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (activePageRef, bubbleCacheRef, pageTargetCacheRef, translatedImageCacheRef, completedPagesRef, pageRevisionsRef, setTranslatedImages, setCacheRevision, setActiveBubbles) have stable identities across renders.
  }, []);

  // A manual cleaning retry replaces the clean image, but the bubble texts
  // and boxes still apply — re-render the translated image over the fresh
  // cleaning instead of dropping the translations entirely (a full
  // re-translate would cost the user real tokens for unchanged text).
  const refreshPageTranslation = useCallback(
    async (pageUrl: string, backgroundUrl?: string) => {
      let bubbles = bubbleCacheRef.current.get(pageUrl);
      if (
        (!bubbles || bubbles.length === 0) &&
        activePageRef.current === pageUrl &&
        activeBubbles.length > 0
      ) {
        bubbles = activeBubbles;
        bubbleCacheRef.current.set(pageUrl, bubbles);
      }
      if (!bubbles || bubbles.length === 0 || !bubbles.some((b) => !b.deleted)) {
        // Nothing to preserve — untranslated pages keep the drop behavior.
        invalidatePageTranslation(pageUrl);
        return;
      }
      const pageIndex = pagesRef.current.indexOf(pageUrl);
      try {
        await renderAndCacheTranslation(
          bubbles,
          backgroundUrl ?? pageUrl,
          pageUrl,
          pageIndex,
        );
      } catch {
        // Drop the stale render; exports re-render it from the bubbles
        // instead of shipping the outdated rendering.
        translatedImageCacheRef.current.delete(pageUrl);
        setTranslatedImages(new Map(translatedImageCacheRef.current));
        setCacheRevision((revision) => revision + 1);
        suppressedOverlayPagesRef.current.delete(pageUrl);
        if (activePageRef.current === pageUrl) {
          setActiveBubbles(bubbles);
          const renderTarget =
            getPageTargetLanguage(pageUrl) || targetLangRef.current || "th";
          void applyTranslationOverlay({
            bubbles,
            viewMode,
            currentPage: pageIndex >= 0 ? pageIndex : currentPageRef.current,
            setTranslationResult,
            textStyleRef,
            pageKeyOverride: pageUrl,
            onBubblesMutated: () => markPageDirty(pageUrl),
            targetLanguage: renderTarget,
            reviewApiKeyProvider,
          });
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (pages, currentPage, pagesRef, currentPageRef, activePageRef, targetLangRef, textStyleRef, bubbleCacheRef, translatedImageCacheRef, suppressedOverlayPagesRef, setTranslatedImages, setCacheRevision, setActiveBubbles, setTranslationResult) have stable identities across renders.
    [
      activeBubbles,
      getPageTargetLanguage,
      invalidatePageTranslation,
      markPageDirty,
      renderAndCacheTranslation,
      viewMode,
    ],
  );

  // Whole-book inspection: per-page bubble stats for every translated page.
  // The script guard only protects pages translated after it landed — older
  // pages keep their contamination until they are re-translated, so the
  // review flow needs this report.
  const inspectTranslatedPages = useCallback(() => {
    const results: Array<{
      pageUrl: string;
      pageIndex: number;
      total: number;
      contaminated: number;
      invalidBoxes: number;
    }> = [];
    pagesRef.current.forEach((pageUrl, pageIndex) => {
      const bubbles = bubbleCacheRef.current.get(pageUrl);
      if (!bubbles || bubbles.length === 0) return;
      results.push({
        pageUrl,
        pageIndex,
        total: bubbles.length,
        contaminated: bubbles.filter(bubble=>!bubble.deleted && !bubble.hidden && inspectTargetText(bubble.t || bubble.translated || "",getPageTargetLanguage(pageUrl)).status === "blocked").length,
        invalidBoxes: bubbles.filter(
          (b) => (b as { isInvalidBox?: boolean }).isInvalidBox === true,
        ).length,
      });
    });
    return results;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (pagesRef, bubbleCacheRef) have stable identities across renders.
  }, [getPageTargetLanguage]);

  const scanTranslatedPages = useCallback(() => {
    return inspectTranslatedPages()
      .filter((page) => page.contaminated > 0)
      .map(({ pageUrl, pageIndex, contaminated, total }) => ({
        pageUrl,
        pageIndex,
        contaminated,
        total,
      }));
  }, [inspectTranslatedPages]);

  // ── Legacy saved work (ticket: saved manual edits + book review) ──────────

  const pageHasTranslatedText = (bubbles: TranslatedBubble[] | undefined): boolean =>
    !!bubbles?.some((bubble) => !bubble.deleted && !!(bubble.t || bubble.translated || "").trim());

  // Old projects never recorded which target language their pages use. They
  // must be confirmed exactly once; pages that already carry a recorded target
  // keep their own identity.
  const inspectLegacyTargets = useCallback((): LegacyTargetPage[] => {
    const pending: LegacyTargetPage[] = [];
    pagesRef.current.forEach((pageUrl, pageIndex) => {
      if (pageTargetCacheRef.current.has(pageUrl)) return;
      if (!pageHasTranslatedText(bubbleCacheRef.current.get(pageUrl))) return;
      pending.push({ pageUrl, pageIndex });
    });
    return pending;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (pagesRef, bubbleCacheRef, pageTargetCacheRef) have stable identities across renders.
  }, []);

  const confirmLegacyTarget = useCallback((confirmedTarget?: string): number => {
    // Thai is the suggested first-use confirmation: the next-job selector defaults to Thai.
    const identity = createPageTargetIdentity(confirmedTarget ?? targetLangRef.current);
    if (!identity) return 0;
    let assigned = 0;
    for (const pageUrl of pagesRef.current) {
      if (pageTargetCacheRef.current.has(pageUrl)) continue;
      if (!pageHasTranslatedText(bubbleCacheRef.current.get(pageUrl))) continue;
      pageTargetCacheRef.current.set(pageUrl, identity);
      assigned++;
    }
    // Persist the labels through autosave; this is metadata only — no rewrites, no requests.
    if (assigned > 0) setCacheRevision((revision) => revision + 1);
    return assigned;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (pagesRef, targetLangRef, bubbleCacheRef, pageTargetCacheRef, setCacheRevision) have stable identities across renders.
  }, []);

  const flushMemory = useCallback(() => {
    const currentKey = pages[currentPage];
    const currentRendered = currentKey ? translatedImageCacheRef.current.get(currentKey) : undefined;
    translatedImageCacheRef.current.clear();
    if (currentKey && currentRendered) {
      translatedImageCacheRef.current.set(currentKey, currentRendered);
    }
    setTranslatedImages(new Map(translatedImageCacheRef.current));
    setCacheRevision((rev) => rev + 1);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (translatedImageCacheRef, setTranslatedImages, setCacheRevision) have stable identities across renders.
  }, [pages, currentPage]);

  const resizeSavedText = useCallback(async (options: {scope: 'point'|'page'|'book';pageUrl?: string;pointIndex?: number;returnToAuto?: boolean}): Promise<number> => {
    if (translationOperationLockRef.current || isTranslating || isTranslatingAll) return 0;
    if (options.returnToAuto && (options.scope !== 'point' || options.pointIndex === undefined)) return 0;
    const urls = options.scope === 'book' ? [...pagesRef.current] : [options.pageUrl ?? pagesRef.current[currentPage]];
    const entries: Array<{pageUrl:string;index:number;before:SizeSnapshot;after:SizeSnapshot}> = [];
    translationOperationLockRef.current = true;
    try {
      for (const pageUrl of urls) {
        if (!pageUrl || !pagesRef.current.includes(pageUrl)) continue;
        const bubbles = bubbleCacheRef.current.get(pageUrl);
        if (!bubbles) continue;
        const revision = getPageRevision(pageUrl);
        const selected = bubbles.map((bubble,index)=>({bubble,index})).filter(({bubble,index})=>!bubble.deleted &&
          (options.scope !== 'point' || index === options.pointIndex) && (options.returnToAuto || !isManualSized(bubble)));
        if (!selected.length) continue;
        const prepared = selected.map(({bubble,index})=>{
          const copy = {...bubble,...snapshotSizing(bubble)};
          resetSizingToAuto(copy);
          return {copy,bubble,index,before:snapshotSizing(bubble)};
        });
        const image = await waitForImageReady(pageUrl);
        const byIndex = new Map(prepared.map(p=>[p.index,p.copy]));
        const context = bubbles.map((bubble,index)=>byIndex.get(index) ?? {...bubble});
        await prepareNewSourceSizing(context,image,textStyleRef.current.fontFamily,new Set(prepared.map(p=>p.copy)));
        if (!pagesRef.current.includes(pageUrl) || bubbleCacheRef.current.get(pageUrl) !== bubbles || getPageRevision(pageUrl) !== revision) continue;
        for (const item of prepared) {
          restoreSizing(item.bubble,snapshotSizing(item.copy));
          entries.push({pageUrl,index:item.index,before:item.before,after:snapshotSizing(item.bubble)});
          item.bubble.render?.();
        }
        markPageDirty(pageUrl);
      }
      if (entries.length) {
        const apply = (side:'before'|'after')=>{
          const touched = new Set<string>();
          for (const entry of entries) {
            const bubble = bubbleCacheRef.current.get(entry.pageUrl)?.[entry.index];
            if (!bubble) continue;
            restoreSizing(bubble,entry[side]);bubble.render?.();touched.add(entry.pageUrl);
          }
          touched.forEach(url=>markPageDirty(url));
          setActiveBubbles(previous=>[...previous]);
        };
        undoManager.push({label:'เทียบขนาดต้นฉบับ',undo:()=>apply('before'),redo:()=>apply('after')});
        setActiveBubbles(previous=>[...previous]);
      }
      return entries.length;
    } finally {translationOperationLockRef.current = false;}
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (pagesRef, textStyleRef, bubbleCacheRef, translationOperationLockRef, setActiveBubbles) have stable identities across renders.
  }, [currentPage,getPageRevision,isTranslating,isTranslatingAll,markPageDirty]);

  return {
    invalidatePageTranslation,
    refreshPageTranslation,
    inspectTranslatedPages,
    scanTranslatedPages,
    inspectLegacyTargets,
    confirmLegacyTarget,
    flushMemory,
    resizeSavedText,
  };
}
