"use client";

import { useCallback } from "react";
import { createRegionMaskBlob, createInkMaskBlob } from "@/lib/cleaning/maskUtils";
import { findRegionForCandidate } from "@/lib/cleaning/remnantReview";
import type { RemnantCandidate } from "@/lib/cleaning/backgroundRemnantInspection";
import type { PageCleaningResult } from "@/hooks/useCleaning";
import type {
  CleanerOverride,
  CleaningRegion,
  ManualRegionAction,
  PixelRect,
} from "@/lib/cleaning/types";

export interface UseWorkspaceRemnantActionsOptions {
  currentPageUrl?: string;
  currentCleaningResult?: PageCleaningResult;
  cleaningResultsByPage: Map<string, PageCleaningResult>;
  handleRetryRegion: (
    regionId: string,
    mask: Blob,
    cleaner: CleanerOverride,
    action: ManualRegionAction,
  ) => Promise<PageCleaningResult | undefined>;
  confirmArtworkCandidate: (pageUrl: string, candidateId: string, rect?: PixelRect) => boolean;
  unconfirmArtworkCandidate: (pageUrl: string, candidate: RemnantCandidate) => void;
}

export function useWorkspaceRemnantActions({
  currentPageUrl,
  currentCleaningResult,
  cleaningResultsByPage,
  handleRetryRegion,
  confirmArtworkCandidate,
  unconfirmArtworkCandidate,
}: UseWorkspaceRemnantActionsOptions) {
  const handleRestoreCandidate = useCallback(
    async (candidate: RemnantCandidate, region?: CleaningRegion) => {
      const pageUrl = currentPageUrl;
      if (!pageUrl || !currentCleaningResult) return;
      confirmArtworkCandidate(pageUrl, candidate.id, candidate.rect);
      const targetRegion =
        region ??
        findRegionForCandidate(currentCleaningResult.regions, candidate.rect) ??
        currentCleaningResult.regions.find((r) =>
          candidate.evidence.removalRegionIds.includes(r.id),
        );

      if (!targetRegion) {
        return;
      }

      const { width, height } = currentCleaningResult;
      const maskBlob = await createRegionMaskBlob(width, height, targetRegion.rect);
      const outcome = await handleRetryRegion(targetRegion.id, maskBlob, "auto", "protect");
      if (!outcome) {
        void import("react-hot-toast").then((m) => m.default.error("กู้คืนจุดนี้ไม่สำเร็จ กรุณาลองอีกครั้ง"));
        return;
      }
      confirmArtworkCandidate(pageUrl, candidate.id, candidate.rect);
      void import("react-hot-toast").then((m) => m.default.success("กู้คืนภาพเดิมเรียบร้อย"));
    },
    [currentPageUrl, currentCleaningResult, handleRetryRegion, confirmArtworkCandidate],
  );

  const handleCleanCandidate = useCallback(
    async (
      candidate: RemnantCandidate,
      region?: CleaningRegion,
      options?: { silentToast?: boolean },
    ) => {
      const pageUrl = currentPageUrl;
      const cleaning = pageUrl ? cleaningResultsByPage.get(pageUrl) : undefined;
      const activeCleaning = cleaning ?? currentCleaningResult;
      if (!pageUrl || !activeCleaning) return;
      unconfirmArtworkCandidate(pageUrl, candidate);
      const targetRegion =
        region ??
        findRegionForCandidate(activeCleaning.regions, candidate.rect) ??
        activeCleaning.regions.find((r) =>
          candidate.evidence.removalRegionIds.includes(r.id),
        );

      if (!targetRegion) return;

      const { width, height } = activeCleaning;
      // Extract ONLY dark text ink pixels from candidate.rect with 2px dilation
      // Never use a solid bounding box, which causes inpainting to erase characters and artwork!
      const maskBlob = await createInkMaskBlob(pageUrl, width, height, candidate.rect);
      if (targetRegion.textConfirmed !== true) {
        await handleRetryRegion(targetRegion.id, maskBlob, "auto", "confirm-text");
      }
      const outcome = await handleRetryRegion(targetRegion.id, maskBlob, "auto", "force-clean");
      if (!outcome) {
        if (!options?.silentToast) {
          void import("react-hot-toast").then((m) => m.default.error("คลีนจุดนี้ไม่สำเร็จ กรุณาลองอีกครั้ง"));
        }
        return;
      }
      if (!options?.silentToast) {
        void import("react-hot-toast").then((m) => m.default.success("คลีนจุดนี้เรียบร้อย"));
      }
    },
    [currentPageUrl, cleaningResultsByPage, currentCleaningResult, handleRetryRegion, unconfirmArtworkCandidate],
  );

  return {
    handleRestoreCandidate,
    handleCleanCandidate,
  };
}
