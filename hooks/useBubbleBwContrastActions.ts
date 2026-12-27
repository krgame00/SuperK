import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { PageCleaningResult } from "@/hooks/useCleaning";
import type { WorkspaceExportPage } from "@/lib/export/types";
import {
  applyTranslationOverlay,
  syncPageOverlayAdjustments,
  type OverlayTextStyle,
  type TranslatedBubble,
} from "@/lib/translationOverlay";
import type { BwContrastMode } from "@/lib/colorMatching/types";
import { undoManager } from "@/lib/undoManager";
import {
  applyBwContrastWithLayoutSync,
  bwContrastModeLabel,
  cloneBubblesWithStyleProfile,
} from "@/lib/layout/bubbleOrganizeHelpers";

export interface UseBubbleBwContrastActionsOptions {
  pages: WorkspaceExportPage[];
  currentPage: number;
  effectiveCurrentPageUrl?: string;
  activeBubbles: TranslatedBubble[];
  setActiveBubbles: Dispatch<SetStateAction<TranslatedBubble[]>>;
  bubbleCacheRef: MutableRefObject<Map<string, TranslatedBubble[]>>;
  pagesRef: MutableRefObject<WorkspaceExportPage[]>;
  currentPageRef: MutableRefObject<number>;
  safeTextStyleRef: MutableRefObject<OverlayTextStyle | undefined>;
  targetLang?: string;
  getPageTargetLanguage?: (url: string) => string | undefined;
  dirtyExportPagesRef: MutableRefObject<Set<string>>;
  markPageDirty?: (pageUrl: string) => void;
  viewLayout: "single" | "scroll";
  notifyTranslationResult: (msg: string | null) => void;
  refreshPageTranslation: (pageUrl: string, cleanUrl?: string) => Promise<unknown>;
  currentCleaningResult?: PageCleaningResult;
  cleaningResultsByPage?: Map<string, PageCleaningResult>;
  translatedImagesMap?: Map<string, string>;
}

export function useBubbleBwContrastActions({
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
}: UseBubbleBwContrastActionsOptions) {
  const handleApplyBwContrastCurrentPage = useCallback(
    async (mode: BwContrastMode) => {
      if (!effectiveCurrentPageUrl) return;
      const currentBubbles =
        bubbleCacheRef.current.get(effectiveCurrentPageUrl) ?? activeBubbles;
      if (!currentBubbles || currentBubbles.length === 0) return;

      const beforeBw = cloneBubblesWithStyleProfile(currentBubbles);
      const updated = applyBwContrastWithLayoutSync(currentBubbles, mode);

      const targetUrl = effectiveCurrentPageUrl;
      const applyBwSnapshot = (snapshot: TranslatedBubble[]) => {
        bubbleCacheRef.current.set(targetUrl, snapshot);
        syncPageOverlayAdjustments(targetUrl, snapshot);
        if (pagesRef.current[currentPageRef.current]?.url === targetUrl) {
          setActiveBubbles(snapshot);
        }
        dirtyExportPagesRef.current.add(targetUrl);
        markPageDirty?.(targetUrl);
      };
      undoManager.push({
        label: `ปรับโหมดสี "${bwContrastModeLabel(mode)}" หน้า ${currentPage + 1}`,
        undo: () => applyBwSnapshot(beforeBw),
        redo: () => applyBwSnapshot(updated),
      });

      bubbleCacheRef.current.set(effectiveCurrentPageUrl, updated);
      syncPageOverlayAdjustments(effectiveCurrentPageUrl, updated);
      setActiveBubbles(updated);
      dirtyExportPagesRef.current.add(effectiveCurrentPageUrl);
      markPageDirty?.(effectiveCurrentPageUrl);

      const targetLangCode =
        getPageTargetLanguage?.(effectiveCurrentPageUrl) ?? targetLang ?? "th";
      const pageContainer = typeof document !== "undefined"
        ? document.getElementById("pageContainer")
        : null;
      if (pageContainer) {
        await applyTranslationOverlay(
          updated,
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

      import("react-hot-toast").then((m) =>
        m.default.success(
          `✅ ปรับโหมดสีหน้านี้เป็น "${bwContrastModeLabel(mode)}" เรียบร้อยแล้ว!`,
        ),
      );
    },
    [
      effectiveCurrentPageUrl,
      activeBubbles,
      bubbleCacheRef,
      setActiveBubbles,
      dirtyExportPagesRef,
      markPageDirty,
      getPageTargetLanguage,
      targetLang,
      viewLayout,
      currentPage,
      refreshPageTranslation,
      currentCleaningResult,
      pagesRef,
      currentPageRef,
      notifyTranslationResult,
      safeTextStyleRef,
    ],
  );

  const handleApplyBwContrastAllPages = useCallback(
    async (mode: BwContrastMode) => {
      if (pages.length === 0) return;
      const translatedPages = pages.filter((p) => {
        const b = bubbleCacheRef.current.get(p.url);
        return b && b.length > 0;
      });

      if (translatedPages.length === 0) {
        import("react-hot-toast").then((m) =>
          m.default("ยังไม่มีหน้าที่มีคำแปลให้ปรับสีข้อความ", { icon: "ℹ️" }),
        );
        return;
      }

      try {
        const toastModule = await import("react-hot-toast");
        const toast = toastModule.default;
        const label = bwContrastModeLabel(mode);
        const toastId =
          typeof toast?.loading === "function"
            ? toast.loading(
                `กำลังปรับโหมด "${label}" ทุกหน้า (0/${translatedPages.length})...`,
              )
            : undefined;
        let processedCount = 0;

        for (let i = 0; i < translatedPages.length; i++) {
          const pageItem = translatedPages[i];
          const pageUrl = pageItem.url;
          const currentBubbles = bubbleCacheRef.current.get(pageUrl);
          if (!currentBubbles || currentBubbles.length === 0) continue;

          const updated = applyBwContrastWithLayoutSync(currentBubbles, mode);

          bubbleCacheRef.current.set(pageUrl, updated);
          syncPageOverlayAdjustments(pageUrl, updated);
          dirtyExportPagesRef.current.add(pageUrl);
          markPageDirty?.(pageUrl);
          processedCount++;

          const targetLangCode =
            getPageTargetLanguage?.(pageUrl) ?? targetLang ?? "th";

          if (pageUrl === effectiveCurrentPageUrl) {
            setActiveBubbles(updated);
            const pageContainer = typeof document !== "undefined"
              ? document.getElementById("pageContainer")
              : null;
            if (pageContainer) {
              await applyTranslationOverlay(
                updated,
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
          } else if (
            translatedImagesMap?.has(pageUrl) ||
            viewLayout === "scroll"
          ) {
            await refreshPageTranslation(
              pageUrl,
              cleaningResultsByPage?.get?.(pageUrl)?.cleanUrl ?? pageUrl,
            );
          }

          if (toastId && typeof toast?.loading === "function") {
            toast.loading(
              `กำลังปรับโหมด "${label}" หน้า ${i + 1}/${translatedPages.length}...`,
              { id: toastId },
            );
          }

          await new Promise((resolve) => setTimeout(resolve, 0));
        }

        const summaryMsg = `✅ ปรับโหมด "${label}" ครบทั้ง ${processedCount} หน้าเรียบร้อยแล้ว!`;
        if (typeof toast?.success === "function") {
          toast.success(summaryMsg, toastId ? { id: toastId } : undefined);
        } else if (typeof toast === "function") {
          toast(summaryMsg, toastId ? { id: toastId } : undefined);
        }
      } catch (err) {
        console.error("Apply B&W contrast all pages failed:", err);
      }
    },
    [
      pages,
      bubbleCacheRef,
      effectiveCurrentPageUrl,
      getPageTargetLanguage,
      targetLang,
      dirtyExportPagesRef,
      markPageDirty,
      setActiveBubbles,
      viewLayout,
      currentPage,
      refreshPageTranslation,
      currentCleaningResult,
      cleaningResultsByPage,
      translatedImagesMap,
      notifyTranslationResult,
      safeTextStyleRef,
    ],
  );

  return {
    handleApplyBwContrastCurrentPage,
    handleApplyBwContrastAllPages,
  };
}
