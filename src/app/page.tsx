"use client";

import { Toaster } from "react-hot-toast";
import { RemnantReviewPanel } from "@/components/cleaning/RemnantReviewPanel";
import { PageFilmstrip } from "@/components/workspace/PageFilmstrip";
import { WorkspaceHeaderHost } from "@/components/workspace/WorkspaceHeaderHost";
import { WorkspaceCanvasHost } from "@/components/workspace/WorkspaceCanvasHost";
import { WorkspaceBottomStripHost } from "@/components/workspace/WorkspaceBottomStripHost";
import { WorkspaceModalsHost } from "@/components/workspace/WorkspaceModalsHost";
import { ColabMagicConnectHost } from "@/components/workspace/ColabMagicConnectHost";
import { useWorkspaceController } from "@/hooks/useWorkspaceController";

export default function WorkspacePage() {
  const {
    headerProps,
    canvasProps,
    bottomStripProps,
    modalsProps,
    rootProps,
    translateAllProgress,
    isFocusMode,
  } = useWorkspaceController();

  const activePage = bottomStripProps.pages[bottomStripProps.currentPage];
  const openRemnantCount =
    bottomStripProps.remnantInspection?.status === "inspected"
      ? bottomStripProps.remnantInspection.candidates.filter(
          (c) => c.state !== "human-confirmed-artwork",
        ).length
      : 0;

  const dockedRemnantPanel = (
    <RemnantReviewPanel
      mode="docked"
      sourceUrl={activePage?.url}
      cleanUrl={bottomStripProps.currentCleaningResult?.cleanUrl}
      dimensions={
        bottomStripProps.currentCleaningResult
          ? {
              width: bottomStripProps.currentCleaningResult.width,
              height: bottomStripProps.currentCleaningResult.height,
            }
          : undefined
      }
      canConfirmHumanInspection={bottomStripProps.canConfirmHumanInspection ?? false}
      inspection={bottomStripProps.remnantInspection}
      regions={bottomStripProps.currentCleaningResult?.regions ?? []}
      pageTranslationFailure={
        activePage?.url ? bottomStripProps.pageTranslationFailures?.[activePage.url] : undefined
      }
      pageTranslationSuccess={
        activePage?.url ? bottomStripProps.pageTranslationSuccesses?.[activePage.url] : undefined
      }
      onRetryTranslation={bottomStripProps.onTranslateCurrentPage}
      onOpenMask={bottomStripProps.onOpenMaskCandidate}
      onRestoreOriginal={bottomStripProps.onRestoreOriginalRemnant}
      onCleanCandidate={bottomStripProps.onCleanRemnantCandidate}
      onConfirmArtwork={(candidate) => {
        if (bottomStripProps.currentPageUrl) {
          bottomStripProps.onConfirmArtworkCandidate(candidate.id, candidate.rect);
        }
      }}
      onUnconfirmArtwork={bottomStripProps.onUnconfirmArtworkCandidate}
      onConfirmAllArtwork={() => {
        if (bottomStripProps.currentPageUrl) {
          bottomStripProps.onConfirmAllPageRemnants();
        }
      }}
      onConfirmHumanInspection={(revisionKey, sourceUrl, cleanUrl) => {
        if (bottomStripProps.currentPageUrl) {
          bottomStripProps.onConfirmHumanInspection(revisionKey, sourceUrl, cleanUrl);
        }
      }}
      onReimportSource={() =>
        document
          .querySelector<HTMLInputElement>('input[aria-label="เลือกไฟล์มังงะเพื่อเพิ่ม"]')
          ?.click()
      }
      onRecheck={() => {
        if (bottomStripProps.currentPageUrl) void bottomStripProps.onRecheckPageRemnants();
      }}
      toolbarPosition={bottomStripProps.toolbarPosition}
      isPageReviewRequired={bottomStripProps.isPageReviewRequired}
      isInspectorOpen={bottomStripProps.isInspectorOpen}
    />
  );

  const leftPageRail = (
    <PageFilmstrip
      layout="responsive"
      pages={bottomStripProps.pages}
      currentPage={bottomStripProps.currentPage}
      onSelectPage={bottomStripProps.onSelectPage}
      onDeletePage={bottomStripProps.onDeletePage}
      onReorderPages={bottomStripProps.onReorderPages}
      onAddImages={bottomStripProps.onAddImages}
      onClearAll={bottomStripProps.onClearAll}
      isCollapsed={bottomStripProps.isThumbnailsCollapsed}
      onToggleCollapse={bottomStripProps.onToggleCollapse}
      isFocusMode={bottomStripProps.isFocusMode}
      pageTranslationFailures={bottomStripProps.pageTranslationFailures}
      pageTranslationSuccesses={bottomStripProps.pageTranslationSuccesses}
      duplicateInfoByIndex={bottomStripProps.duplicateInfoByIndex}
      onOpenDuplicateModal={bottomStripProps.onOpenDuplicateModal}
      readinessSummary={bottomStripProps.readinessSummary}
      onOpenReadinessModal={bottomStripProps.onOpenReadinessModal}
    />
  );

  return (
    <div
      className="min-h-dvh bg-background text-foreground flex flex-col font-sans"
      onDragOver={rootProps.onDragOver}
      onDragLeave={rootProps.onDragLeave}
      onDrop={rootProps.onDrop}
    >
      <a
        href="#workspace-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[200] focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-primary-content focus:outline-none focus:ring-2 focus:ring-white"
      >
        ข้ามไปยังพื้นที่ทำงาน
      </a>

      <Toaster
        position="top-center"
        containerStyle={{ top: isFocusMode ? 52 : 56 }}
        toastOptions={{
          style: {
            background: "var(--surface)",
            color: "var(--foreground)",
            border: "1px solid var(--surface-hover)",
          },
        }}
      />

      {/* Batch Progress Bar - Full Width */}
      {translateAllProgress && (
        <div
          className={`fixed left-0 right-0 z-50 transition-all duration-200 ${
            isFocusMode ? "top-0" : "top-12"
          }`}
        >
          <div className="h-1 bg-surface/60 backdrop-blur-xs w-full">
            <div
              className="h-full bg-primary shadow-[0_0_8px_rgba(var(--primary-rgb),0.7)] transition-all duration-500 ease-out"
              style={{
                width: `${(translateAllProgress.current / translateAllProgress.total) * 100}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Header Panel */}
      <WorkspaceHeaderHost {...headerProps} />

      {/* Main Workspace */}
      <WorkspaceCanvasHost
        {...canvasProps}
        leftPageRail={leftPageRail}
        dockedRemnantPanel={dockedRemnantPanel}
        openRemnantCount={openRemnantCount}
      />

      {/* Modals & Mobile Remnant Panel (PageFilmstrip mounted responsively inside WorkspaceCanvasHost) */}
      <WorkspaceBottomStripHost
        {...bottomStripProps}
        suppressFloatingRemnantPanel
        suppressFilmstrip
      />

      {/* Modals & Dialogs */}
      <WorkspaceModalsHost {...modalsProps} />
      <ColabMagicConnectHost />
    </div>
  );
}
