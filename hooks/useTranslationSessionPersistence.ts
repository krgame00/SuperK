"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { PageExportSource } from "@/lib/export/pageSource";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import {
  saveProjectSession,
  loadProjectSession,
  clearProjectSession,
} from "@/lib/projectStore";
import { LRUMap } from "@/lib/lruMap";
import { inspectTargetText } from "@/lib/languagePolicy";
import { inspectPageOutputEligibility, type PageTargetIdentity } from "@/lib/translation/pageEligibility";
import { sampleBubbleRegion } from "@/lib/colorMatching/canvasSampler";
import { needsSourceOutlineRefresh, refreshSourceOutline } from "@/lib/colorMatching/outlineMigration";
import { waitForImageReady } from "@/lib/translation/runtimeHelpers";
import {
  getLastAutoBackupKind,
  getLastAutoBackupSkipReason,
  pushRollingProjectBackup,
} from "@/lib/storage/projectBackupClient";

export const TRANSLATED_IMAGE_CACHE_LIMIT = 8;

export interface UseTranslationSessionPersistenceOptions {
  pages: string[];
  pagesRef: MutableRefObject<string[]>;
  currentPage: number;
  currentPageRef: MutableRefObject<number>;
  pageIds?: (string | undefined)[];
  pageNames?: string[];
  pageExportSources?: PageExportSource[];
  pageOriginUrls?: (string | undefined)[];
  pageReaderImageUrls?: (string | undefined)[];
  pageDuplicateMeta?: ReadonlyArray<{
    imageHash?: string;
    duplicatePolicy?: "shared" | "independent";
    duplicateOfPageId?: string;
  }>;
  activeBubbles: TranslatedBubble[];
  setActiveBubbles: Dispatch<SetStateAction<TranslatedBubble[]>>;
  cacheRevision: number;
  setCacheRevision: Dispatch<SetStateAction<number>>;
  activePageRef: MutableRefObject<string>;
  bubbleCacheRef: MutableRefObject<Map<string, TranslatedBubble[]>>;
  pageTargetCacheRef: MutableRefObject<Map<string, PageTargetIdentity>>;
  translatedImageCacheRef: MutableRefObject<LRUMap<string, string>>;
  setTranslatedImages: Dispatch<SetStateAction<Map<string, string>>>;
  pageRevisionsRef: MutableRefObject<Map<string, number>>;
  completedPagesRef: MutableRefObject<Set<string>>;
  getPageSourceRevision: (pageUrl: string) => string | undefined;
  getPageTargetLanguage: (pageUrl: string) => string | undefined;
  markPageDirty: (pageUrl: string, evictRenderCache?: boolean) => void;
}

export function useTranslationSessionPersistence({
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
}: UseTranslationSessionPersistenceOptions) {
  const lastSavedRevisionsRef = useRef<Map<string, number>>(new Map());
  const initialSavePendingRef = useRef(true);
  const pendingSaveRevisionRef = useRef<number | null>(null);

  // Save status and revision management for session reliability
  const saveRevisionRef = useRef(0);
  const lastSavedRevisionRef = useRef(0);
  const isSavingRef = useRef(false);
  const isPositionOnlyPendingRef = useRef(false);
  const hasNotifiedLargeBackupRef = useRef(false);
  const prevContentSignatureRef = useRef<string | null>(null);
  const prevCurrentPageRef = useRef<number>(currentPage);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "position_saved" | "error">("idle");
  const saveStatusRef = useRef(saveStatus);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const pageIdsRef = useRef(pageIds);
  const sourceSelectionKey = JSON.stringify(pageExportSources);
  const pageExportSourcesRef = useRef(pageExportSources);
  const duplicateMetaKey = JSON.stringify(pageDuplicateMeta);
  const pageDuplicateMetaRef = useRef(pageDuplicateMeta);
  const pageNamesRef = useRef(pageNames);
  const pageOriginUrlsRef = useRef(pageOriginUrls);
  const pageReaderImageUrlsRef = useRef(pageReaderImageUrls);
  useEffect(() => {
    saveStatusRef.current = saveStatus;
    pageIdsRef.current = pageIds;
    pageExportSourcesRef.current = pageExportSources;
    pageDuplicateMetaRef.current = pageDuplicateMeta;
    pageNamesRef.current = pageNames;
    pageOriginUrlsRef.current = pageOriginUrls;
    pageReaderImageUrlsRef.current = pageReaderImageUrls;
  }, [saveStatus, pageIds, pageExportSources, pageDuplicateMeta, pageNames, pageOriginUrls, pageReaderImageUrls]);

  const performSaveRef = useRef<(targetRevision: number, options?: { positionOnly?: boolean }) => Promise<boolean>>(
    async () => false,
  );

  const performSave = useCallback(async (targetRevision: number, options?: { positionOnly?: boolean }): Promise<boolean> => {
    const currentPages = pagesRef.current;
    if (currentPages.length === 0) return false;
    const positionOnly = Boolean(options?.positionOnly);
    if (isSavingRef.current) {
      // A newer state change arrived mid-save — don't drop it, reschedule.
      pendingSaveRevisionRef.current = Math.max(
        pendingSaveRevisionRef.current ?? 0,
        targetRevision,
      );
      if (!positionOnly) {
        isPositionOnlyPendingRef.current = false;
      }
      return false;
    }

    isSavingRef.current = true;
    if (!positionOnly) {
      setSaveStatus("saving");
    }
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
              imageHash: pageDuplicateMetaRef.current?.[i]?.imageHash,
              duplicatePolicy: pageDuplicateMetaRef.current?.[i]?.duplicatePolicy,
              duplicateOfPageId: pageDuplicateMetaRef.current?.[i]?.duplicateOfPageId,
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
        setSaveStatus(positionOnly ? "position_saved" : "saved");
        setSaveError(null);
        if (!positionOnly) {
          void pushRollingProjectBackup().then((ok) => {
            if (hasNotifiedLargeBackupRef.current) return;
            const skipReason = getLastAutoBackupSkipReason();
            const backupKind = getLastAutoBackupKind();
            let notice: string | null = null;
            if (ok && backupKind === "metadata-only") {
              notice =
                "ไฟล์ภาพใหญ่เกิน 6 MB ระบบสำรองคำแปลและโครงสร้างลงดิสก์ให้อัตโนมัติแล้ว (แนะนำส่งออก .superk ด้วยตนเองหากต้องการเก็บภาพดิบ)";
            } else if (!ok && skipReason === "too-large") {
              notice =
                "โปรเจกต์ใหญ่เกิน 6 MB ระบบข้ามการสำรองลงดิสก์อัตโนมัติ (สามารถส่งออกไฟล์ .superk ด้วยตนเองได้)";
            } else if (!ok && skipReason === "cloud-disabled") {
              notice =
                "โหมด Cloud ไม่มีระบบสำรองลงดิสก์ฝั่งเซิร์ฟเวอร์ แนะนำส่งออกไฟล์ .superk เก็บไว้เป็นระยะ";
            }
            if (notice) {
              hasNotifiedLargeBackupRef.current = true;
              void import("react-hot-toast")
                .then((m) =>
                  m.default(notice!, { id: "large-auto-backup-skip", duration: 5500 }),
                )
                .catch(() => {});
            }
          });
        }
      } else if (!positionOnly) {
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
  }, [
    bubbleCacheRef,
    currentPageRef,
    getPageSourceRevision,
    pageRevisionsRef,
    pageTargetCacheRef,
    pagesRef,
    translatedImageCacheRef,
  ]);
  useEffect(() => {
    performSaveRef.current = performSave;
  }, [performSave]);

  const isPagesEmpty = pages.length === 0;
  const [wasPagesEmpty, setWasPagesEmpty] = useState(isPagesEmpty);
  if (isPagesEmpty !== wasPagesEmpty) {
    setWasPagesEmpty(isPagesEmpty);
    if (isPagesEmpty) {
      setSaveStatus("idle");
      setSaveError(null);
    }
  }

  // Auto-save session to IndexedDB (debounced)
  useEffect(() => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (pages.length === 0) {
      prevContentSignatureRef.current = null;
      prevCurrentPageRef.current = currentPage;
      isPositionOnlyPendingRef.current = false;
      return;
    }

    const contentSignature = `${pages.length}|${cacheRevision}|${sourceSelectionKey}|${duplicateMetaKey}`;
    const pageChanged = prevCurrentPageRef.current !== currentPage;
    const contentChanged =
      initialSavePendingRef.current ||
      prevContentSignatureRef.current === null ||
      prevContentSignatureRef.current !== contentSignature ||
      !pageChanged;

    prevContentSignatureRef.current = contentSignature;
    prevCurrentPageRef.current = currentPage;

    // Read-only page flip: persist only current page position quietly without flashing "กำลังบันทึก...".
    const positionOnly = pageChanged && !contentChanged;
    isPositionOnlyPendingRef.current = positionOnly;

    saveRevisionRef.current += 1;
    const currentRevision = saveRevisionRef.current;
    if (!positionOnly) {
      setSaveStatus("saving");
    }

    const timer = setTimeout(() => {
      debounceTimerRef.current = null;
      isPositionOnlyPendingRef.current = false;
      void performSave(currentRevision, { positionOnly });
    }, 1000);
    debounceTimerRef.current = timer;

    return () => {
      clearTimeout(timer);
      if (debounceTimerRef.current === timer) {
        debounceTimerRef.current = null;
      }
    };
  }, [pages.length, currentPage, activeBubbles, cacheRevision, sourceSelectionKey, duplicateMetaKey, performSave]);

  // Warn before closing/reloading while autosave is pending, in-flight, or failed,
  // and flush pending debounced saves via the single performSave writer on hide.
  useEffect(() => {
    if (typeof window === "undefined") return;

    const hasUnsavedWork = () => {
      if (pagesRef.current.length === 0) return false;
      if (isPositionOnlyPendingRef.current && saveStatusRef.current !== "saving" && saveStatusRef.current !== "error") {
        return false;
      }
      return (
        debounceTimerRef.current !== null ||
        isSavingRef.current ||
        saveStatusRef.current === "saving" ||
        saveStatusRef.current === "error" ||
        saveRevisionRef.current > lastSavedRevisionRef.current
      );
    };

    const flushPendingSave = () => {
      if (!hasUnsavedWork()) return;
      if (debounceTimerRef.current !== null) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      // Single-writer contract: delegate to performSave (which serializes via
      // isSavingRef + pendingSaveRevisionRef and never spawns a parallel writer).
      void performSaveRef.current(saveRevisionRef.current);
    };

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!hasUnsavedWork()) return;
      event.preventDefault();
      event.returnValue = "";
    };

    const handleVisibilityChange = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        flushPendingSave();
      }
    };

    const handlePageHide = () => {
      flushPendingSave();
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("pagehide", handlePageHide);
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("pagehide", handlePageHide);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
    };
  }, [pagesRef]);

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
    // saved.translatedImageCache is ordered closest-to-currentPage first; insert in
    // reverse so currentPage and its immediate neighbors retain highest LRU recency.
    for (const [pageUrl, dataUrl] of [...saved.translatedImageCache.entries()].reverse()) {
      restoredImages.set(pageUrl, dataUrl);
    }
    translatedImageCacheRef.current = restoredImages;
    setTranslatedImages(new Map(restoredImages));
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
  }, [
    activePageRef,
    bubbleCacheRef,
    completedPagesRef,
    getPageTargetLanguage,
    markPageDirty,
    pageRevisionsRef,
    pageTargetCacheRef,
    setActiveBubbles,
    setCacheRevision,
    setTranslatedImages,
    translatedImageCacheRef,
  ]);

  const retrySaveSession = useCallback(async (): Promise<boolean> => {
    if (pages.length === 0 || isSavingRef.current) return false;
    saveRevisionRef.current += 1;
    const currentRevision = saveRevisionRef.current;
    return await performSave(currentRevision);
  }, [pages.length, performSave]);

  const clearSavedSession = async () => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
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

  return {
    saveStatus,
    saveError,
    restoreSavedSession,
    retrySaveSession,
    clearSavedSession,
  };
}
