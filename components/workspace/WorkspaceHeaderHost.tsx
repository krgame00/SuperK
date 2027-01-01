"use client";

import { createPortal } from "react-dom";
import { Redo2, Undo2 } from "lucide-react";
import { useDismissable } from "@/hooks/useDismissable";
import { MobileMenuDrawer } from "@/components/workspace/header/MobileMenuDrawer";
import { HeaderSaveStatus } from "@/components/workspace/header/HeaderSaveStatus";
import { DesktopEmptyStateControls } from "@/components/workspace/header/DesktopEmptyStateControls";
import { DesktopUtilitiesGroup } from "@/components/workspace/header/DesktopUtilitiesGroup";
import { DesktopPrimaryActions } from "@/components/workspace/header/DesktopPrimaryActions";
import { MobileHeaderControls } from "@/components/workspace/header/MobileHeaderControls";
import { undoManager } from "@/lib/undoManager";
import type { WorkspaceHeaderHostProps } from "./header/types";

export { formatStopwatchTime } from "./header/MobileMenuDrawer";
export type { WorkspaceHeaderHostProps };

export function WorkspaceHeaderHost({
  isFocusMode,
  pages,
  currentPage,
  currentPageUrl,
  saveStatus,
  saveError,
  onRetrySaveSession,
  isSettingsOpen,
  onToggleSettings,
  onOpenSettings,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  workspaceLayer,
  hasCurrentTranslation,
  onToggleOriginalTranslated,
  onLayerChange,
  viewLayout,
  onToggleViewLayout,
  isSplitView = false,
  onToggleSplitView,
  textSizePoints,
  operationBusy,
  onResizeSavedText,
  currentCleaningResult,
  batchFailureCount,
  contaminatedPageCount,
  canOrganizeAll,
  onCleanCurrentPage,
  onCleanAllPages,
  onEditMask,
  onTranslateBook,
  onTranslateAllPages,
  onTranslateCurrent,
  onOrganizeAllPages,
  onRetryFailedPages,
  onScanTranslations,
  onRetranslateContaminated,
  onOpenExportReport,
  onOpenFindReplace,
  onOpenShortcuts,
  onExportProjectFile,
  onImportProjectFile,
  onOpenLogs,
  advancedToolsTriggerRef,
  primaryAction,
  onPrimaryAction,
  onCancelPrimaryAction,
  exportTriggerRef,
  isZipping,
  exportRenderProgress,
  isChoosingExport,
  activeBubbles,
  onRequestSinglePageExport,
  onRequestBookExport,
  isExportBusy,
  onPageExportSourceChange,
  exportImageFormat,
  onExportImageFormatChange,
  isPublishingBack,
  onPublishBackToReadingView,
  isMobileMenuOpen,
  onToggleMobileMenu,
  onCloseMobileMenu,
  isTranslatingAll,
  translateAllProgress,
  nsfwBypassMode,
  onToggleNsfwBypassMode,
}: WorkspaceHeaderHostProps) {
  useDismissable(isMobileMenuOpen, onCloseMobileMenu);
  const handleUndo = () => {
    if (onUndo) {
      onUndo();
      return;
    }
    const label = undoManager.undo();
    if (label) {
      import("react-hot-toast").then((m) =>
        m.default(`Undo: ${label}`, { duration: 1500 })
      );
    }
  };

  const handleRedo = () => {
    if (onRedo) {
      onRedo();
      return;
    }
    const label = undoManager.redo();
    if (label) {
      import("react-hot-toast").then((m) =>
        m.default(`Redo: ${label}`, { duration: 1500 })
      );
    }
  };

  return (
    <header
      className={`w-full bg-background border-b border-border h-12 flex justify-between items-center gap-2 sm:gap-3 px-2.5 sm:px-4 z-[60] fixed top-0 select-none transition-transform duration-150 ${
        isFocusMode ? "-translate-y-full pointer-events-none" : "translate-y-0"
      }`}
    >
      <div className="flex items-center gap-1.5 sm:gap-2.5 flex-shrink-0">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/icon-512.png"
          alt="SuperK Logo"
          className="w-7 h-7 rounded-md border border-border object-cover flex-shrink-0"
        />
        <h1 className="text-base font-semibold tracking-tight text-foreground flex items-center whitespace-nowrap">
          <span className="flex items-center gap-0.5">
            Super<span className="text-primary-text font-bold">K</span>
          </span>
          <span
            className={`text-muted text-xs font-normal hidden ${
              pages.length === 0 ? "xl:inline-block" : "2xl:inline-block"
            } pl-2.5 ml-2.5 border-l border-border tracking-wide uppercase whitespace-nowrap`}
          >
            Manga Translator
          </span>
        </h1>
        {/* Save Status Indicator */}
        <HeaderSaveStatus
          pages={pages}
          saveStatus={saveStatus}
          saveError={saveError}
          onRetrySaveSession={onRetrySaveSession}
        />
      </div>

      {/* Desktop Header: 3-Group Studio Bar (Status+History | View | Act) */}
      <div
        data-workspace-header-desktop
        className={`hidden lg:flex flex-1 min-w-0 items-center overflow-x-auto no-scrollbar ${
          pages.length === 0 ? "justify-end" : "justify-between"
        } gap-2 flex-nowrap`}
      >
        {pages.length === 0 ? (
          <DesktopEmptyStateControls
            isSettingsOpen={isSettingsOpen}
            onToggleSettings={onToggleSettings}
          />
        ) : (
          <>
            {/* Left-attached History controls (Undo / Redo) */}
            <div
              className="flex items-center gap-0.5 pl-2 border-l border-border shrink-0"
              role="group"
              aria-label="ประวัติการแก้ไข"
            >
              <button
                type="button"
                onClick={handleUndo}
                disabled={!canUndo}
                aria-label="เลิกทำ (Undo, Ctrl+Z)"
                className="h-8 w-8 rounded-md flex items-center justify-center text-muted hover:text-foreground hover:bg-surface-hover disabled:opacity-25 disabled:cursor-not-allowed transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                title="Undo (Ctrl+Z)"
              >
                <Undo2 className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={!canRedo}
                aria-label="ทำซ้ำ (Redo, Ctrl+Shift+Z)"
                className="h-8 w-8 rounded-md flex items-center justify-center text-muted hover:text-foreground hover:bg-surface-hover disabled:opacity-25 disabled:cursor-not-allowed transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                title="Redo (Ctrl+Shift+Z)"
              >
                <Redo2 className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Center View Group (Layers, Single/Scroll, Split, Text Size) */}
            <DesktopUtilitiesGroup
              pages={pages}
              currentPageUrl={currentPageUrl}
              textSizePoints={textSizePoints}
              operationBusy={operationBusy}
              currentCleaningResult={currentCleaningResult}
              workspaceLayer={workspaceLayer}
              hasCurrentTranslation={hasCurrentTranslation}
              viewLayout={viewLayout}
              isSplitView={isSplitView}
              onToggleOriginalTranslated={onToggleOriginalTranslated}
              onLayerChange={onLayerChange}
              onToggleViewLayout={onToggleViewLayout}
              onToggleSplitView={onToggleSplitView}
              onResizeSavedText={onResizeSavedText}
            />

            {/* Right Act Group (Primary Split + Run Menu, Export Menu, Overflow Menu) */}
            <DesktopPrimaryActions
              pages={pages}
              currentPage={currentPage}
              currentPageUrl={currentPageUrl}
              currentCleaningResult={currentCleaningResult}
              operationBusy={operationBusy}
              batchFailureCount={batchFailureCount}
              contaminatedPageCount={contaminatedPageCount}
              canOrganizeAll={canOrganizeAll}
              primaryAction={primaryAction}
              isZipping={isZipping}
              isChoosingExport={isChoosingExport}
              isExportBusy={isExportBusy}
              activeBubbles={activeBubbles}
              workspaceLayer={workspaceLayer}
              exportRenderProgress={exportRenderProgress}
              exportImageFormat={exportImageFormat}
              isPublishingBack={isPublishingBack}
              exportTriggerRef={exportTriggerRef}
              advancedToolsTriggerRef={advancedToolsTriggerRef}
              onToggleSettings={onToggleSettings}
              onCleanCurrentPage={onCleanCurrentPage}
              onCleanAllPages={onCleanAllPages}
              onEditMask={onEditMask}
              onTranslateBook={onTranslateBook}
              onTranslateAllPages={onTranslateAllPages}
              onTranslateCurrent={onTranslateCurrent}
              onOrganizeAllPages={onOrganizeAllPages}
              onRetryFailedPages={onRetryFailedPages}
              onScanTranslations={onScanTranslations}
              onRetranslateContaminated={onRetranslateContaminated}
              onOpenExportReport={onOpenExportReport}
              onOpenFindReplace={onOpenFindReplace}
              onOpenShortcuts={onOpenShortcuts}
              onExportProjectFile={onExportProjectFile}
              onImportProjectFile={onImportProjectFile}
              onOpenLogs={onOpenLogs}
              onPrimaryAction={onPrimaryAction}
              onCancelPrimaryAction={onCancelPrimaryAction}
              onRequestSinglePageExport={onRequestSinglePageExport}
              onRequestBookExport={onRequestBookExport}
              onPageExportSourceChange={onPageExportSourceChange}
              onExportImageFormatChange={onExportImageFormatChange}
              onPublishBackToReadingView={onPublishBackToReadingView}
            />
          </>
        )}
      </div>

      {/* Mobile Header Controls */}
      <MobileHeaderControls
        pages={pages}
        currentPage={currentPage}
        currentPageUrl={currentPageUrl}
        currentCleaningResult={currentCleaningResult}
        operationBusy={operationBusy}
        batchFailureCount={batchFailureCount}
        contaminatedPageCount={contaminatedPageCount}
        canOrganizeAll={canOrganizeAll}
        primaryAction={primaryAction}
        isMobileMenuOpen={isMobileMenuOpen}
        isPublishingBack={isPublishingBack}
        onToggleMobileMenu={onToggleMobileMenu}
        onCleanCurrentPage={onCleanCurrentPage}
        onCleanAllPages={onCleanAllPages}
        onEditMask={onEditMask}
        onTranslateBook={onTranslateBook}
        onTranslateAllPages={onTranslateAllPages}
        onTranslateCurrent={onTranslateCurrent}
        onOrganizeAllPages={onOrganizeAllPages}
        onRetryFailedPages={onRetryFailedPages}
        onScanTranslations={onScanTranslations}
        onRetranslateContaminated={onRetranslateContaminated}
        onOpenExportReport={onOpenExportReport}
        onOpenFindReplace={onOpenFindReplace}
        onOpenShortcuts={onOpenShortcuts}
        onExportProjectFile={onExportProjectFile}
        onImportProjectFile={onImportProjectFile}
        onOpenLogs={onOpenLogs}
        onPrimaryAction={onPrimaryAction}
        onCancelPrimaryAction={onCancelPrimaryAction}
        onPublishBackToReadingView={onPublishBackToReadingView}
      />

      {/* Mobile Dropdown Menu with Backdrop (portaled to body so header backdrop-blur never traps fixed inset-0) */}
      {isMobileMenuOpen && typeof document !== "undefined" && createPortal(
        <MobileMenuDrawer
          pages={pages}
          currentPage={currentPage}
          currentPageUrl={currentPageUrl}
          currentCleaningResult={currentCleaningResult}
          operationBusy={operationBusy}
          batchFailureCount={batchFailureCount}
          workspaceLayer={workspaceLayer}
          hasCurrentTranslation={hasCurrentTranslation}
          viewLayout={viewLayout}
          isSplitView={isSplitView}
          activeBubbles={activeBubbles}
          isZipping={isZipping}
          isChoosingExport={isChoosingExport}
          isTranslatingAll={isTranslatingAll}
          translateAllProgress={translateAllProgress}
          canUndo={canUndo}
          canRedo={canRedo}
          nsfwBypassMode={nsfwBypassMode}
          onCloseMobileMenu={onCloseMobileMenu}
          onCancelPrimaryAction={onCancelPrimaryAction}
          onTranslateCurrent={onTranslateCurrent}
          onTranslateBook={onTranslateBook}
          onTranslateAllPages={onTranslateAllPages}
          onCleanCurrentPage={onCleanCurrentPage}
          onCleanAllPages={onCleanAllPages}
          onEditMask={onEditMask}
          onRetryFailedPages={onRetryFailedPages}
          onScanTranslations={onScanTranslations}
          onToggleViewLayout={onToggleViewLayout}
          onToggleSplitView={onToggleSplitView}
          onToggleOriginalTranslated={onToggleOriginalTranslated}
          onToggleNsfwBypassMode={onToggleNsfwBypassMode}
          onOpenSettings={onOpenSettings}
          onRequestSinglePageExport={onRequestSinglePageExport}
          onRequestBookExport={onRequestBookExport}
          handleUndo={handleUndo}
          handleRedo={handleRedo}
        />,
        document.body,
      )}
    </header>
  );
}
