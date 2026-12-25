"use client";

import { type ChangeEvent, type ReactElement } from "react";
import { PageFilmstrip } from "@/components/workspace/PageFilmstrip";
import { DuplicatePagesModal } from "@/components/workspace/DuplicatePagesModal";
import { BookReadinessSummaryModal } from "@/components/workspace/BookReadinessSummaryModal";
import { RemnantReviewPanel } from "@/components/cleaning/RemnantReviewPanel";
import type {
  PageTranslationFailure,
  PageTranslationSuccess,
} from "@/hooks/useTranslation";
import type { WorkspaceExportPage } from "@/hooks/useExportOrchestrator";
import type { PageCleaningResult } from "@/hooks/useCleaning";
import type { PixelRect, CleaningRegion } from "@/lib/cleaning/types";
import type {
  BackgroundInspectionResult,
  RemnantCandidate,
} from "@/lib/cleaning/backgroundRemnantInspection";
import type {
  DuplicatePageGroup,
  PageDuplicateInfo,
} from "@/lib/workspace/duplicateImageDetector";
import type { BookReadinessSummary } from "@/lib/workspace/pageReadiness";

export interface WorkspaceBottomStripHostProps {
  // PageFilmstrip props
  pages: WorkspaceExportPage[];
  currentPage: number;
  onSelectPage: (index: number) => void;
  onDeletePage: (index: number) => void;
  onReorderPages: (pages: WorkspaceExportPage[]) => void;
  onAddImages: (event: ChangeEvent<HTMLInputElement>) => void;
  onClearAll: () => void;
  isThumbnailsCollapsed: boolean;
  onToggleCollapse: () => void;
  isFocusMode: boolean;

  // RemnantReviewPanel props
  currentCleaningResult: PageCleaningResult | null | undefined;
  currentPageUrl?: string;
  canConfirmHumanInspection?: boolean;
  remnantInspection?: BackgroundInspectionResult;
  onOpenMaskCandidate: (candidate: { id?: string; rect: PixelRect }) => void;
  onRestoreOriginalRemnant?: (
    candidate: RemnantCandidate,
    region: CleaningRegion | undefined,
  ) => Promise<void> | void;
  onCleanRemnantCandidate?: (
    candidate: RemnantCandidate,
    region: CleaningRegion | undefined,
    options?: { silentToast?: boolean },
  ) => Promise<void> | void;
  onConfirmArtworkCandidate: (candidateId: string, rect?: PixelRect) => void;
  onUnconfirmArtworkCandidate?: (candidate: RemnantCandidate) => void;
  onConfirmAllPageRemnants: () => void;
  onConfirmHumanInspection: (
    revisionKey: string,
    sourceUrl: string,
    cleanUrl: string,
  ) => void;
  onRecheckPageRemnants: () => void;
  toolbarPosition?: "top" | "bottom";
  isPageReviewRequired?: boolean;
  isInspectorOpen?: boolean;
  pageTranslationFailures?: Record<string, PageTranslationFailure>;
  pageTranslationSuccesses?: Record<string, PageTranslationSuccess>;
  onTranslateCurrentPage?: () => void;
  // Duplicate page detection & resolution props
  duplicateGroups?: DuplicatePageGroup[];
  duplicateInfoByIndex?: Record<number, PageDuplicateInfo>;
  isDuplicateModalOpen?: boolean;
  onOpenDuplicateModal?: () => void;
  onCloseDuplicateModal?: () => void;
  onShareDuplicateTranslation?: (canonicalIndex: number, duplicateIndex: number) => void;
  onSeparateDuplicateTranslation?: (duplicateIndex: number) => void;
  onDeleteDuplicatePage?: (duplicateIndex: number) => void;
  // Per-page readiness summary props
  readinessSummary?: BookReadinessSummary;
  isReadinessModalOpen?: boolean;
  onOpenReadinessModal?: () => void;
  onCloseReadinessModal?: () => void;
  /** Hide desktop floating RemnantReviewPanel when it is docked inside RightStudioPane. */
  suppressFloatingRemnantPanel?: boolean;
  /** Suppress rendering PageFilmstrip here when mounted as a responsive left rail inside WorkspaceCanvasHost. */
  suppressFilmstrip?: boolean;
}

export function WorkspaceBottomStripHost({
  pages,
  currentPage,
  onSelectPage,
  onDeletePage,
  onReorderPages,
  onAddImages,
  onClearAll,
  isThumbnailsCollapsed,
  onToggleCollapse,
  isFocusMode,
  currentCleaningResult,
  currentPageUrl,
  canConfirmHumanInspection,
  remnantInspection,
  onOpenMaskCandidate,
  onRestoreOriginalRemnant,
  onCleanRemnantCandidate,
  onConfirmArtworkCandidate,
  onUnconfirmArtworkCandidate,
  onConfirmAllPageRemnants,
  onConfirmHumanInspection,
  onRecheckPageRemnants,
  toolbarPosition,
  isPageReviewRequired,
  isInspectorOpen,
  pageTranslationFailures,
  pageTranslationSuccesses,
  onTranslateCurrentPage,
  duplicateGroups,
  duplicateInfoByIndex,
  isDuplicateModalOpen,
  onOpenDuplicateModal,
  onCloseDuplicateModal,
  onShareDuplicateTranslation,
  onSeparateDuplicateTranslation,
  onDeleteDuplicatePage,
  readinessSummary,
  isReadinessModalOpen,
  onOpenReadinessModal,
  onCloseReadinessModal,
  suppressFloatingRemnantPanel = false,
  suppressFilmstrip = false,
}: WorkspaceBottomStripHostProps): ReactElement {
  const activePage = pages[currentPage];

  return (
    <>
      {!suppressFilmstrip && (
        <PageFilmstrip
          pages={pages}
          currentPage={currentPage}
          onSelectPage={onSelectPage}
          onDeletePage={onDeletePage}
          onReorderPages={onReorderPages}
          onAddImages={onAddImages}
          onClearAll={onClearAll}
          isCollapsed={isThumbnailsCollapsed}
          onToggleCollapse={onToggleCollapse}
          isFocusMode={isFocusMode}
          pageTranslationFailures={pageTranslationFailures}
          pageTranslationSuccesses={pageTranslationSuccesses}
          duplicateInfoByIndex={duplicateInfoByIndex}
          onOpenDuplicateModal={onOpenDuplicateModal}
          readinessSummary={readinessSummary}
          onOpenReadinessModal={onOpenReadinessModal}
        />
      )}

      {readinessSummary && onCloseReadinessModal && (
        <BookReadinessSummaryModal
          isOpen={Boolean(isReadinessModalOpen)}
          summary={readinessSummary}
          onClose={onCloseReadinessModal}
          onJumpToPage={onSelectPage}
        />
      )}

      {duplicateGroups && duplicateInfoByIndex && onCloseDuplicateModal && onShareDuplicateTranslation && onSeparateDuplicateTranslation && onDeleteDuplicatePage && (
        <DuplicatePagesModal
          isOpen={Boolean(isDuplicateModalOpen)}
          groups={duplicateGroups}
          duplicateInfoByIndex={duplicateInfoByIndex}
          onClose={onCloseDuplicateModal}
          onJumpToPage={onSelectPage}
          onShareTranslation={onShareDuplicateTranslation}
          onSeparateTranslation={onSeparateDuplicateTranslation}
          onDeleteDuplicatePage={onDeleteDuplicatePage}
        />
      )}

      <div className={suppressFloatingRemnantPanel ? "lg:hidden" : undefined}>
        <RemnantReviewPanel
          sourceUrl={activePage?.url}
          cleanUrl={currentCleaningResult?.cleanUrl}
          dimensions={
            currentCleaningResult
              ? {
                  width: currentCleaningResult.width,
                  height: currentCleaningResult.height,
                }
              : undefined
          }
          canConfirmHumanInspection={canConfirmHumanInspection ?? false}
          inspection={remnantInspection}
          regions={currentCleaningResult?.regions ?? []}
          pageTranslationFailure={activePage?.url ? pageTranslationFailures?.[activePage.url] : undefined}
          pageTranslationSuccess={activePage?.url ? pageTranslationSuccesses?.[activePage.url] : undefined}
          onRetryTranslation={onTranslateCurrentPage}
          onOpenMask={onOpenMaskCandidate}
          onRestoreOriginal={onRestoreOriginalRemnant}
          onCleanCandidate={onCleanRemnantCandidate}
          onConfirmArtwork={(candidate) => {
            if (currentPageUrl) onConfirmArtworkCandidate(candidate.id, candidate.rect);
          }}
          onUnconfirmArtwork={onUnconfirmArtworkCandidate}
          onConfirmAllArtwork={() => {
            if (currentPageUrl) {
              onConfirmAllPageRemnants();
            }
          }}
          onConfirmHumanInspection={(revisionKey, sourceUrl, cleanUrl) => {
            if (currentPageUrl) {
              onConfirmHumanInspection(revisionKey, sourceUrl, cleanUrl);
            }
          }}
          onReimportSource={() =>
            document
              .querySelector<HTMLInputElement>(
                'input[aria-label="เลือกไฟล์มังงะเพื่อเพิ่ม"]',
              )
              ?.click()
          }
          onRecheck={() => {
            if (currentPageUrl) void onRecheckPageRemnants();
          }}
          toolbarPosition={toolbarPosition}
          isPageReviewRequired={isPageReviewRequired}
          isInspectorOpen={isInspectorOpen}
          emitDockState={!suppressFloatingRemnantPanel}
        />
      </div>
    </>
  );
}
