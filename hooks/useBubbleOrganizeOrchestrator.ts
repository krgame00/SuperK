import { useCallback, useRef, useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { PageCleaningResult } from "@/hooks/useCleaning";
import type { WorkspaceExportPage } from "@/hooks/useExportOrchestrator";
import {
  applyTranslationOverlay,
  autoOrganizePageBubbles,
  syncPageOverlayAdjustments,
  type OverlayTextStyle,
  type TranslatedBubble,
} from "@/lib/translationOverlay";
import type { BwContrastMode } from "@/lib/colorMatching/types";
import { undoManager } from "@/lib/undoManager";
import {
  buildAutoOrganizeOptions,
  bwContrastModeLabel,
  cloneBubblesForUndo,
  loadPageDimensions,
  refineBubblesWithBalloonSnap,
} from "@/lib/layout/bubbleOrganizeHelpers";
import { useBubbleBwContrastActions } from "@/hooks/useBubbleBwContrastActions";

export { bwContrastModeLabel };

export interface UseBubbleOrganizeOrchestratorOptions {
  pages: WorkspaceExportPage[];
  currentPage: number;
  currentPageUrl?: string;
  activeBubbles: TranslatedBubble[];
  setActiveBubbles: Dispatch<SetStateAction<TranslatedBubble[]>>;
  bubbleCacheRef: MutableRefObject<Map<string, TranslatedBubble[]>>;
  pagesRef?: MutableRefObject<WorkspaceExportPage[]>;
  currentPageRef?: MutableRefObject<number>;
  textStyleRef: MutableRefObject<OverlayTextStyle | undefined>;
  targetLang?: string;
  getPageTargetLanguage?: (url: string) => string | undefined;
  dirtyExportPagesRef: MutableRefObject<Set<string>>;
  markPageDirty?: (pageUrl: string) => void;
  viewLayout: "single" | "scroll";
  setTranslationResult?: (result: string | null) => void;
  refreshPageTranslation: (pageUrl: string, cleanUrl?: string) => Promise<unknown>;
  currentCleaningResult?: PageCleaningResult;
  cleaningResultsByPage?: Map<string, PageCleaningResult>;
  translatedImages?: Map<string, string>;
}

export interface UseBubbleOrganizeOrchestratorReturn {
  handleAutoOrganizeCurrentPage: (
    mode?: "readable" | "xlarge" | "original",
    overrideManual?: boolean,
  ) => Promise<void>;
  handleAutoOrganizeAllPages: (
    mode?: "readable" | "xlarge" | "original",
  ) => Promise<void>;
  handleApplyBwContrastCurrentPage: (
    mode: BwContrastMode,
  ) => Promise<void>;
  handleApplyBwContrastAllPages: (
    mode: BwContrastMode,
  ) => Promise<void>;
  bwContrastModeLabel: (mode: BwContrastMode) => string;
}

export function useBubbleOrganizeOrchestrator({
  pages,
  currentPage,
  currentPageUrl,
  activeBubbles,
  setActiveBubbles,
  bubbleCacheRef,
  pagesRef: externalPagesRef,
  currentPageRef: externalCurrentPageRef,
  textStyleRef,
  targetLang,
  getPageTargetLanguage,
  dirtyExportPagesRef,
  markPageDirty,
  viewLayout,
  setTranslationResult,
  refreshPageTranslation,
  currentCleaningResult,
  cleaningResultsByPage,
  translatedImages,
}: UseBubbleOrganizeOrchestratorOptions): UseBubbleOrganizeOrchestratorReturn {
  const internalPagesRef = useRef(pages);
  const internalCurrentPageRef = useRef(currentPage);

  useEffect(() => {
    internalPagesRef.current = pages;
  }, [pages]);

  useEffect(() => {
    internalCurrentPageRef.current = currentPage;
  }, [currentPage]);

  const pagesRef = externalPagesRef ?? internalPagesRef;
  const currentPageRef = externalCurrentPageRef ?? internalCurrentPageRef;
  const effectiveCurrentPageUrl = currentPageUrl ?? pages[currentPage]?.url;
  const translatedImagesMap = translatedImages;
  const notifyTranslationResult = useCallback(
    (msg: string | null) => {
      setTranslationResult?.(msg);
    },
    [setTranslationResult],
  );
  const safeTextStyleRef = textStyleRef as unknown as MutableRefObject<OverlayTextStyle>;

  const handleAutoOrganizeCurrentPage = useCallback(
    async (
      mode: "readable" | "xlarge" | "original" = "readable",
      overrideManual = true,
    ) => {
      if (!effectiveCurrentPageUrl) return;
      const currentBubbles =
        bubbleCacheRef.current.get(effectiveCurrentPageUrl) ?? activeBubbles;
      if (!currentBubbles || currentBubbles.length === 0) return;

      const beforeBubbles = cloneBubblesForUndo(currentBubbles);

      const hostImg = typeof document !== "undefined"
        ? (document.querySelector("#pageContainer img") as HTMLImageElement | null)
        : null;
      const iw = hostImg?.naturalWidth || 1200;
      const ih = hostImg?.naturalHeight || 1800;

      const targetLangCode =
        getPageTargetLanguage?.(effectiveCurrentPageUrl) ?? targetLang ?? "th";
      const isXLarge = mode === "xlarge";
      const isOriginalMode = mode === "original";
      const cleanUrl = currentCleaningResult?.cleanUrl
        ?? cleaningResultsByPage?.get?.(effectiveCurrentPageUrl)?.cleanUrl;
      const snappedBubbles = await refineBubblesWithBalloonSnap(
        currentBubbles,
        cleanUrl ?? effectiveCurrentPageUrl,
      );
      const result = autoOrganizePageBubbles(
        snappedBubbles,
        iw,
        ih,
        buildAutoOrganizeOptions(mode, iw, targetLangCode, textStyleRef.current, overrideManual),
      );

      const afterBubbles = cloneBubblesForUndo(result.optimizedBubbles);

      if (result.adjustedCount > 0) {
        const targetUrl = effectiveCurrentPageUrl;
        const restorePageSnapshot = (snapshot: TranslatedBubble[]) => {
          bubbleCacheRef.current.set(targetUrl, snapshot);
          syncPageOverlayAdjustments(targetUrl, snapshot);
          if (pagesRef.current[currentPageRef.current]?.url === targetUrl) {
            setActiveBubbles(snapshot);
          }
          dirtyExportPagesRef.current.add(targetUrl);
          markPageDirty?.(targetUrl);
        };
        undoManager.push({
          label: `จัดระเบียบบับเบิลหน้า ${currentPage + 1}`,
          undo: () => restorePageSnapshot(beforeBubbles),
          redo: () => restorePageSnapshot(afterBubbles),
        });
      }

      bubbleCacheRef.current.set(effectiveCurrentPageUrl, result.optimizedBubbles);
      syncPageOverlayAdjustments(effectiveCurrentPageUrl, result.optimizedBubbles);
      setActiveBubbles(result.optimizedBubbles);
      dirtyExportPagesRef.current.add(effectiveCurrentPageUrl);
      markPageDirty?.(effectiveCurrentPageUrl);

      // 1. Immediately re-render the active visible screen overlay in #pageContainer
      const pageContainer = typeof document !== "undefined"
        ? document.getElementById("pageContainer")
        : null;
      if (pageContainer) {
        await applyTranslationOverlay(
          result.optimizedBubbles,
          viewLayout,
          currentPage,
          notifyTranslationResult,
          undefined,
          safeTextStyleRef,
          pageContainer,
          effectiveCurrentPageUrl,
          () => dirtyExportPagesRef.current.add(effectiveCurrentPageUrl),
          targetLangCode,
        );
      }

      // 2. Also re-rasterize offscreen cache for PDF/ZIP export parity
      await refreshPageTranslation(
        effectiveCurrentPageUrl,
        currentCleaningResult?.cleanUrl ?? effectiveCurrentPageUrl,
      );

      import("react-hot-toast").then((m) =>
        m.default.success(
          result.adjustedCount > 0
            ? `✅ จัดระเบียบบับเบิล (${isOriginalMode ? "ตามตำแหน่งต้นฉบับ" : isXLarge ? "ตัวใหญ่พิเศษ XL" : "สมดุลอ่านง่าย"}) ${result.adjustedCount} จุดเรียบร้อยแล้ว!`
            : `✅ บับเบิลทุกจุดจัดระเบียบเรียบร้อยแล้ว`,
        ),
      );
    },
    [
      effectiveCurrentPageUrl,
      activeBubbles,
      setActiveBubbles,
      bubbleCacheRef,
      getPageTargetLanguage,
      targetLang,
      textStyleRef,
      dirtyExportPagesRef,
      markPageDirty,
      viewLayout,
      currentPage,
      refreshPageTranslation,
      currentCleaningResult,
      cleaningResultsByPage,
      pagesRef,
      currentPageRef,
      notifyTranslationResult,
      safeTextStyleRef,
    ],
  );

  const handleAutoOrganizeAllPages = useCallback(
    async (mode: "readable" | "xlarge" | "original" = "readable") => {
      if (pages.length === 0) return;
      const translatedPages = pages.filter((p) => {
        const b = bubbleCacheRef.current.get(p.url);
        return b && b.length > 0;
      });

      if (translatedPages.length === 0) {
        import("react-hot-toast").then((m) =>
          m.default("ยังไม่มีหน้าที่มีคำแปลให้จัดระเบียบ", { icon: "ℹ️" }),
        );
        return;
      }

      try {
        const toastModule = await import("react-hot-toast");
        const toast = toastModule.default;
        const isOriginalMode = mode === "original";
        const toastId =
          typeof toast?.loading === "function"
            ? toast.loading(`กำลังจัดระเบียบทุกหน้า (0/${translatedPages.length})...`)
            : undefined;
        let totalAdjusted = 0;
        let processedCount = 0;
        const beforeByPage = new Map<string, TranslatedBubble[]>();
        const afterByPage = new Map<string, TranslatedBubble[]>();

        for (let i = 0; i < translatedPages.length; i++) {
          const pageItem = translatedPages[i];
          const pageUrl = pageItem.url;
          const currentBubbles = bubbleCacheRef.current.get(pageUrl);
          if (!currentBubbles || currentBubbles.length === 0) continue;

          const cleanUrl = cleaningResultsByPage?.get?.(pageUrl)?.cleanUrl;
          const { iw, ih } = await loadPageDimensions(
            pageUrl,
            currentBubbles,
            effectiveCurrentPageUrl,
            cleanUrl,
          );
          const snappedBubbles = await refineBubblesWithBalloonSnap(
            currentBubbles,
            cleanUrl ?? pageUrl,
          );

          const targetLangCode =
            getPageTargetLanguage?.(pageUrl) ?? targetLang ?? "th";
          const result = autoOrganizePageBubbles(
            snappedBubbles,
            iw,
            ih,
            buildAutoOrganizeOptions(mode, iw, targetLangCode, textStyleRef.current, isOriginalMode),
          );

          if (result.adjustedCount > 0) {
            beforeByPage.set(pageUrl, cloneBubblesForUndo(currentBubbles));
            afterByPage.set(pageUrl, cloneBubblesForUndo(result.optimizedBubbles));
          }
          bubbleCacheRef.current.set(pageUrl, result.optimizedBubbles);
          syncPageOverlayAdjustments(pageUrl, result.optimizedBubbles);
          dirtyExportPagesRef.current.add(pageUrl);
          markPageDirty?.(pageUrl);
          totalAdjusted += result.adjustedCount;
          processedCount++;

          // If active on screen, live re-render #pageContainer and refresh offscreen bitmap
          if (pageUrl === effectiveCurrentPageUrl) {
            setActiveBubbles(result.optimizedBubbles);
            const pageContainer = typeof document !== "undefined"
              ? document.getElementById("pageContainer")
              : null;
            if (pageContainer) {
              await applyTranslationOverlay(
                result.optimizedBubbles,
                viewLayout,
                currentPage,
                notifyTranslationResult,
                undefined,
                safeTextStyleRef,
                pageContainer,
                effectiveCurrentPageUrl,
                () => dirtyExportPagesRef.current.add(effectiveCurrentPageUrl),
                targetLangCode,
              );
            }
            await refreshPageTranslation(
              effectiveCurrentPageUrl,
              currentCleaningResult?.cleanUrl ?? effectiveCurrentPageUrl,
            );
          } else if (translatedImagesMap?.has(pageUrl) || viewLayout === "scroll") {
            await refreshPageTranslation(
              pageUrl,
              cleaningResultsByPage?.get?.(pageUrl)?.cleanUrl ?? pageUrl,
            );
          }

          if (toastId && typeof toast?.loading === "function") {
            toast.loading(
              `กำลังจัดระเบียบหน้า ${i + 1}/${translatedPages.length}...`,
              { id: toastId },
            );
          }

          // Yield microtask so UI stays responsive
          await new Promise((resolve) => setTimeout(resolve, 0));
        }

        if (totalAdjusted > 0 && afterByPage.size > 0) {
          const applyBookSnapshot = (snapshotMap: Map<string, TranslatedBubble[]>) => {
            snapshotMap.forEach((bubbles, url) => {
              bubbleCacheRef.current.set(url, bubbles);
              syncPageOverlayAdjustments(url, bubbles);
              dirtyExportPagesRef.current.add(url);
              markPageDirty?.(url);
              if (pagesRef.current[currentPageRef.current]?.url === url) {
                setActiveBubbles(bubbles);
              }
            });
          };
          undoManager.push({
            label: `จัดระเบียบทุกหน้า (${totalAdjusted} จุด)`,
            undo: () => applyBookSnapshot(beforeByPage),
            redo: () => applyBookSnapshot(afterByPage),
          });
        }

        const summaryMsg = totalAdjusted > 0
          ? `✅ จัดระเบียบครบทั้ง ${processedCount} หน้า (${totalAdjusted} จุด) เรียบร้อยแล้ว! (กด Ctrl+Z ย้อนกลับได้)`
          : `✅ จัดระเบียบครบทั้ง ${processedCount} หน้าเรียบร้อยแล้ว`;
        if (typeof toast?.success === "function") {
          toast.success(summaryMsg, toastId ? { id: toastId } : undefined);
        } else if (typeof toast === "function") {
          toast(summaryMsg, toastId ? { id: toastId } : undefined);
        }
      } catch (err) {
        console.error("Auto organize all pages failed:", err);
      }
    },
    [
      pages,
      bubbleCacheRef,
      effectiveCurrentPageUrl,
      getPageTargetLanguage,
      targetLang,
      textStyleRef,
      dirtyExportPagesRef,
      markPageDirty,
      setActiveBubbles,
      viewLayout,
      currentPage,
      refreshPageTranslation,
      currentCleaningResult,
      cleaningResultsByPage,
      translatedImagesMap,
      pagesRef,
      currentPageRef,
      notifyTranslationResult,
      safeTextStyleRef,
    ],
  );

  const {
    handleApplyBwContrastCurrentPage,
    handleApplyBwContrastAllPages,
  } = useBubbleBwContrastActions({
    pages,
    currentPage,
    effectiveCurrentPageUrl,
    activeBubbles,
    setActiveBubbles,
    bubbleCacheRef,
    pagesRef,
    currentPageRef,
    safeTextStyleRef,
    targetLang,
    getPageTargetLanguage,
    dirtyExportPagesRef,
    markPageDirty,
    viewLayout,
    notifyTranslationResult,
    refreshPageTranslation,
    currentCleaningResult,
    cleaningResultsByPage,
    translatedImagesMap,
  });

  return {
    handleAutoOrganizeCurrentPage,
    handleAutoOrganizeAllPages,
    handleApplyBwContrastCurrentPage,
    handleApplyBwContrastAllPages,
    bwContrastModeLabel,
  };
}
