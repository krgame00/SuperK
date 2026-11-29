"use client";

import React from "react";
import { createPortal } from "react-dom";
import { useDismissable } from "@/hooks/useDismissable";
import { MobileMenuDrawer } from "@/components/workspace/header/MobileMenuDrawer";
import { HeaderSaveStatus } from "@/components/workspace/header/HeaderSaveStatus";
import { DesktopEmptyStateControls } from "@/components/workspace/header/DesktopEmptyStateControls";
import { DesktopUtilitiesGroup } from "@/components/workspace/header/DesktopUtilitiesGroup";
import { DesktopPrimaryActions } from "@/components/workspace/header/DesktopPrimaryActions";
import { MobileHeaderControls } from "@/components/workspace/header/MobileHeaderControls";
import type { SavedSizeAction } from "@/components/workspace/SavedTextSizeControls";
import type { WorkspaceLayer } from "@/components/cleaning/CleaningToolbar";
import type { PageExportSource } from "@/lib/export/pageSource";
import { undoManager } from "@/lib/undoManager";
import type { WorkspacePrimaryActionState } from "@/lib/workspacePrimaryAction";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import type { PageCleaningResult } from "@/hooks/useCleaning";

export { formatStopwatchTime } from "./header/MobileMenuDrawer";

export interface WorkspaceHeaderHostProps {
  isFocusMode: boolean;
  pages: Array<{
    url: string;
    name?: string;
    originUrl?: string;
    exportSource?: PageExportSource;
  }>;
  currentPage: number;
  currentPageUrl?: string;
  saveStatus: "idle" | "saving" | "saved" | "error";
  saveError?: string | null;
  onRetrySaveSession: () => void | Promise<void>;

  isSettingsOpen: boolean;
  onToggleSettings: () => void;
  onOpenSettings: () => void;

  canUndo: boolean;
  canRedo: boolean;
  onUndo?: () => void;
  onRedo?: () => void;

  workspaceLayer: WorkspaceLayer;
  hasCurrentTranslation: boolean;
  onToggleOriginalTranslated: () => void;

  viewLayout: "single" | "scroll";
  onToggleViewLayout: () => void;
  isSplitView?: boolean;
  onToggleSplitView?: () => void;

  textSizePoints: TranslatedBubble[];
  operationBusy: boolean;
  onResizeSavedText: (options: SavedSizeAction) => Promise<number>;

  // WorkspaceAdvancedTools props
  currentCleaningResult?: PageCleaningResult | null;
  batchFailureCount: number;
  contaminatedPageCount: number;
  canOrganizeAll: boolean;
  onCleanCurrentPage: () => void | Promise<void>;
  onEditMask: () => void;
  onTranslateBook: () => void | Promise<void>;
  onTranslateCurrent: () => void | Promise<void>;
  onOrganizeAllPages: () => void | Promise<void>;
  onRetryFailedPages: () => void | Promise<void>;
  onScanTranslations: () => void;
  onRetranslateContaminated: () => void | Promise<void>;
  onOpenExportReport: () => void;
  onOpenFindReplace: () => void;
  onOpenShortcuts: () => void;
  onExportProjectFile?: () => void | Promise<void>;
  onImportProjectFile?: () => void;
  onOpenLogs?: () => void;
  advancedToolsTriggerRef?: React.RefObject<HTMLButtonElement | null>;

  // Primary action & export
  primaryAction: WorkspacePrimaryActionState;
  onPrimaryAction: () => void | Promise<void>;
  onCancelPrimaryAction: () => void;
  exportTriggerRef?: React.RefObject<HTMLButtonElement | null>;
  isZipping: boolean;
  exportRenderProgress?: { completed: number; total: number } | null;
  isChoosingExport: boolean;
  activeBubbles: TranslatedBubble[];
  onRequestSinglePageExport: () => void | Promise<void>;
  onRequestBookExport: (kind: "strip" | "zip" | "cbz" | "pdf" | "layered") => void | Promise<void>;

  // Reading view return
  isPublishingBack: boolean;
  onPublishBackToReadingView: () => void | Promise<void>;

  // Mobile menu / drawer
  isMobileMenuOpen: boolean;
  onToggleMobileMenu: () => void;
  onCloseMobileMenu: () => void;
  isTranslatingAll: boolean;
  translateAllProgress: {
    current: number;
    total: number;
    message?: string;
    secondaryMessage?: string;
    elapsedMs: number;
    pageElapsedMs: number;
  } | null;
  nsfwBypassMode: boolean;
  onToggleNsfwBypassMode: () => void;
}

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
  onEditMask,
  onTranslateBook,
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
        m.default(`↩️ Undo: ${label}`, { duration: 1500 })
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
        m.default(`↪️ Redo: ${label}`, { duration: 1500 })
      );
    }
  };

  return (
    <header
      className={`w-full bg-background/95 backdrop-blur-md border-b border-border/80 h-12 flex justify-between items-center px-3 sm:px-4 z-[60] fixed top-0 select-none transition-transform duration-300 ${
        isFocusMode ? "-translate-y-full pointer-events-none" : "translate-y-0"
      }`}
    >
      <div className="flex items-center gap-2 sm:gap-3 flex-shrink-0">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/icon-512.png"
          alt="SuperK Logo"
          className="w-7 h-7 rounded-lg shadow-sm border border-border/80 object-cover flex-shrink-0"
        />
        <h1 className="text-base font-semibold tracking-tight text-foreground flex items-center">
          <span className="flex items-center gap-0.5">
            Super<span className="text-primary font-bold">K</span>
          </span>
          <span className="text-muted text-xs font-normal hidden xl:inline-block pl-2.5 ml-2.5 border-l border-border/80 tracking-wide uppercase whitespace-nowrap">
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

      {/* Desktop Menu */}
      <div
        data-workspace-header-desktop
        className="hidden lg:flex min-w-0 items-center gap-1.5 xl:gap-2.5 flex-nowrap"
      >
        {pages.length === 0 ? (
          <DesktopEmptyStateControls
            isSettingsOpen={isSettingsOpen}
            onToggleSettings={onToggleSettings}
          />
        ) : (
          /* ── Active Workspace Controls: Grouped & Unified ── */
          <>
            {/* ── Utilities Group (Undo, Redo, Eye, Layout, Tools) ── */}
            <DesktopUtilitiesGroup
              pages={pages}
              currentPageUrl={currentPageUrl}
              textSizePoints={textSizePoints}
              operationBusy={operationBusy}
              currentCleaningResult={currentCleaningResult}
              batchFailureCount={batchFailureCount}
              contaminatedPageCount={contaminatedPageCount}
              canOrganizeAll={canOrganizeAll}
              workspaceLayer={workspaceLayer}
              hasCurrentTranslation={hasCurrentTranslation}
              viewLayout={viewLayout}
              isSplitView={isSplitView}
              isSettingsOpen={isSettingsOpen}
              canUndo={canUndo}
              canRedo={canRedo}
              onToggleOriginalTranslated={onToggleOriginalTranslated}
              onToggleViewLayout={onToggleViewLayout}
              onToggleSplitView={onToggleSplitView}
              onToggleSettings={onToggleSettings}
              onCleanCurrentPage={onCleanCurrentPage}
              onEditMask={onEditMask}
              onTranslateBook={onTranslateBook}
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
              advancedToolsTriggerRef={advancedToolsTriggerRef}
              onResizeSavedText={onResizeSavedText}
              handleUndo={handleUndo}
              handleRedo={handleRedo}
            />

            {/* ── Primary Action Buttons ── */}
            <DesktopPrimaryActions
              pages={pages}
              currentPage={currentPage}
              operationBusy={operationBusy}
              primaryAction={primaryAction}
              isZipping={isZipping}
              isChoosingExport={isChoosingExport}
              activeBubbles={activeBubbles}
              workspaceLayer={workspaceLayer}
              exportRenderProgress={exportRenderProgress}
              isPublishingBack={isPublishingBack}
              exportTriggerRef={exportTriggerRef}
              onTranslateBook={onTranslateBook}
              onPrimaryAction={onPrimaryAction}
              onCancelPrimaryAction={onCancelPrimaryAction}
              onRequestSinglePageExport={onRequestSinglePageExport}
              onRequestBookExport={onRequestBookExport}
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
        onEditMask={onEditMask}
        onTranslateBook={onTranslateBook}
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
          onCleanCurrentPage={onCleanCurrentPage}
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
