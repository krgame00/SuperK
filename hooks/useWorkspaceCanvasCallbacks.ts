"use client";

import { useRef, useEffect, useCallback, type MutableRefObject } from "react";
import type { PageCleaningResult } from "@/hooks/useCleaning";
import type { useWorkspaceDocumentManager } from "@/hooks/useWorkspaceDocumentManager";
import type { useCleaningOrchestrator } from "@/hooks/useCleaningOrchestrator";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import type { PixelRect } from "@/lib/cleaning/types";
import type { WorkspaceLayer } from "@/components/cleaning/CleaningToolbar";
import {
  applyWorkspaceTranscriptUpdates,
  batchApplyWorkspaceTypography,
  detectAndTranslateOcrRegion,
  exportWorkspaceLayeredArchive,
  type ApplyWorkspaceTranscriptUpdatesParams,
  type BatchApplyWorkspaceTypographyParams,
  type DetectAndTranslateOcrRegionParams,
  type ExportWorkspaceLayeredArchiveParams,
} from "@/lib/workspace/workspaceCanvasActions";
import { missingTranslationSignature } from "@/lib/export/reviewGate";

type DocumentManagerReturn = ReturnType<typeof useWorkspaceDocumentManager>;
type CleaningOrchestratorReturn = ReturnType<typeof useCleaningOrchestrator>;

export interface UseWorkspaceCanvasCallbacksOptions {
  pages: ExportWorkspaceLayeredArchiveParams["pages"];
  currentPage: number;
  currentPageUrl: string | undefined;
  activeBubbles: TranslatedBubble[];
  setActiveBubbles: BatchApplyWorkspaceTypographyParams["setActiveBubbles"];
  bubbleCacheRef: BatchApplyWorkspaceTypographyParams["bubbleCacheRef"];
  cleaningResultsByPage: Map<string, PageCleaningResult>;
  dirtyExportPagesRef: BatchApplyWorkspaceTypographyParams["dirtyExportPagesRef"];
  confirmedMissingTranslationsRef: MutableRefObject<Map<string, string>>;
  setConfirmedPages: (update: (previous: Set<string>) => Set<string>) => void;
  markPageDirty: BatchApplyWorkspaceTypographyParams["markPageDirty"];
  setWorkspaceLayer: (layer: WorkspaceLayer) => void;
  replaceBubbleText: ApplyWorkspaceTranscriptUpdatesParams["replaceBubbleText"];
  translateCrop: DetectAndTranslateOcrRegionParams["translateCrop"];
  pendingTextlessMatches: DocumentManagerReturn["pendingTextlessMatches"];
  setPendingTextlessMatches: DocumentManagerReturn["setPendingTextlessMatches"];
  registerTextlessCleanResult: CleaningOrchestratorReturn["registerTextlessCleanResult"];
}

export function useWorkspaceCanvasCallbacks({
  pages,
  currentPage,
  currentPageUrl,
  activeBubbles,
  setActiveBubbles,
  bubbleCacheRef,
  cleaningResultsByPage,
  dirtyExportPagesRef,
  confirmedMissingTranslationsRef,
  setConfirmedPages,
  markPageDirty,
  setWorkspaceLayer,
  replaceBubbleText,
  translateCrop,
  pendingTextlessMatches,
  setPendingTextlessMatches,
  registerTextlessCleanResult,
}: UseWorkspaceCanvasCallbacksOptions) {
  // Detached textless pairs arrive as pending matches; each registers the
  // no-text image as its text page's clean base, then leaves the batch queue.
  const registeringTextlessRef = useRef(false);
  useEffect(() => {
    if (pendingTextlessMatches.length === 0 || registeringTextlessRef.current) return;
    const batch = pendingTextlessMatches;
    registeringTextlessRef.current = true;
    void (async () => {
      try {
        for (const match of batch) {
          try {
            await registerTextlessCleanResult(match.textPageUrl, match.scaledCleanBlob, match.detectedBoxes);
          } catch (error) {
            console.warn("Failed to register the textless clean base:", error);
            const toast = (await import("react-hot-toast")).default;
            toast.error("ไม่สามารถใช้ภาพ no-text เป็นพื้นหลังของหน้านี้ได้");
          }
        }
      } finally {
        registeringTextlessRef.current = false;
        setPendingTextlessMatches((current) =>
          current.filter((match) => !batch.includes(match)),
        );
      }
    })();
  }, [pendingTextlessMatches, registerTextlessCleanResult, setPendingTextlessMatches]);

  const handleBatchApplyTypography = useCallback(
    async (updates: { fontFamily?: string; isBold?: boolean; isItalic?: boolean }) => {
      await batchApplyWorkspaceTypography({
        updates,
        pages,
        currentPageUrl,
        bubbleCacheRef,
        dirtyExportPagesRef,
        setActiveBubbles,
        markPageDirty,
      });
    },
    [pages, currentPageUrl, bubbleCacheRef, dirtyExportPagesRef, setActiveBubbles, markPageDirty],
  );

  const getBubblesForPage = useCallback(
    (pageUrl: string) => {
      if (pageUrl === currentPageUrl && activeBubbles.length > 0) {
        return activeBubbles;
      }
      return bubbleCacheRef?.current?.get(pageUrl) ?? [];
    },
    [currentPageUrl, activeBubbles, bubbleCacheRef],
  );

  const handleConfirmPageReview = useCallback(() => {
    if (!currentPageUrl) return;
    confirmedMissingTranslationsRef.current.set(
      currentPageUrl,
      missingTranslationSignature(
        cleaningResultsByPage.get(currentPageUrl),
        bubbleCacheRef?.current?.get(currentPageUrl),
      ),
    );
    setConfirmedPages((prev) => new Set(prev).add(currentPageUrl));
  }, [currentPageUrl, confirmedMissingTranslationsRef, cleaningResultsByPage, bubbleCacheRef, setConfirmedPages]);

  const handleAddManualTextBubble = useCallback(() => {
    if (!currentPageUrl) return;
    const newBubble = {
      t: "ข้อความใหม่",
      translated: "ข้อความใหม่",
      original_text: "",
      box: [420, 380, 540, 620],
      isManual: true,
    };
    const next = [...activeBubbles, newBubble];
    bubbleCacheRef?.current?.set(currentPageUrl, next);
    markPageDirty(currentPageUrl);
    setActiveBubbles(next);
    setWorkspaceLayer("translated");
  }, [currentPageUrl, activeBubbles, bubbleCacheRef, markPageDirty, setActiveBubbles, setWorkspaceLayer]);

  const handleDetectOcrRegion = useCallback(
    async (rect: PixelRect) => {
      await detectAndTranslateOcrRegion({
        rect,
        currentPageUrl,
        translateCrop,
      });
    },
    [currentPageUrl, translateCrop],
  );

  const handleApplyTranscriptUpdates = useCallback(
    (updatesByPageUrl: Map<string, Map<number, string>>) => {
      applyWorkspaceTranscriptUpdates({
        updatesByPageUrl,
        currentPageUrl,
        activeBubbles,
        bubbleCacheRef,
        cleaningResultsByPage,
        setActiveBubbles,
        replaceBubbleText,
      });
    },
    [
      currentPageUrl,
      activeBubbles,
      bubbleCacheRef,
      cleaningResultsByPage,
      setActiveBubbles,
      replaceBubbleText,
    ],
  );

  const handleExportLayeredArchive = useCallback(async () => {
    await exportWorkspaceLayeredArchive({
      pages,
      currentPage,
      activeBubbles,
      bubbleCacheRef,
      cleaningResultsByPage,
    });
  }, [pages, currentPage, activeBubbles, bubbleCacheRef, cleaningResultsByPage]);

  const transcriptPagesData = pages.map((p, idx) => ({
    pageIndex: idx,
    pageName: p.name,
    pageUrl: p.url,
    bubbles:
      idx === currentPage && activeBubbles.length > 0
        ? activeBubbles
        : (bubbleCacheRef?.current?.get(p.url) ?? []),
  }));

  return {
    handleBatchApplyTypography,
    getBubblesForPage,
    handleConfirmPageReview,
    handleAddManualTextBubble,
    handleDetectOcrRegion,
    handleApplyTranscriptUpdates,
    handleExportLayeredArchive,
    transcriptPagesData,
  };
}
