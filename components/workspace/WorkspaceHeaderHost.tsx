"use client";

import React from "react";
import { createPortal } from "react-dom";
import { useDismissable } from "@/hooks/useDismissable";
import {
  Loader2,
  Check,
  AlertCircle,
  RefreshCw,
  Settings,
  Undo2,
  Redo2,
  Eye,
  EyeOff,
  GalleryVertical,
  RectangleHorizontal,
  Columns,
  Sparkles,
  Menu,
  X,
} from "lucide-react";
import {
  SavedTextSizeControls,
  type SavedSizeAction,
} from "@/components/workspace/SavedTextSizeControls";
import { WorkspaceAdvancedTools } from "@/components/workspace/WorkspaceAdvancedTools";
import { WorkspacePrimaryAction } from "@/components/workspace/WorkspacePrimaryAction";
import { WorkspaceExportMenu } from "@/components/workspace/WorkspaceExportMenu";
import { MobileMenuDrawer } from "@/components/workspace/header/MobileMenuDrawer";
import type { WorkspaceLayer } from "@/components/cleaning/CleaningToolbar";
import {
  normalizePageExportSource,
  type PageExportSource,
} from "@/lib/export/pageSource";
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
        {pages.length > 0 && saveStatus !== "idle" && (
          <div className="hidden sm:flex items-center ml-1 sm:ml-2">
            {saveStatus === "saving" && (
              <span
                className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] text-muted font-medium bg-surface/60 border border-border/60 rounded-full select-none"
                title="กำลังบันทึกข้อมูลล่าสุดลง IndexedDB..."
              >
                <Loader2 className="w-3 h-3 animate-spin text-primary" />
                <span className="hidden xl:inline">กำลังบันทึก...</span>
              </span>
            )}
            {saveStatus === "saved" && (
              <span
                className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] text-emerald-500/90 dark:text-emerald-400 font-medium bg-emerald-500/10 border border-emerald-500/20 rounded-full select-none"
                title="บันทึกข้อมูลล่าสุดลงเครื่องเรียบร้อยแล้ว"
              >
                <Check className="w-3 h-3 text-emerald-500" />
                <span className="hidden xl:inline">บันทึกแล้ว</span>
              </span>
            )}
            {saveStatus === "error" && (
              <div
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] text-amber-500 dark:text-amber-400 font-medium bg-amber-500/10 border border-amber-500/30 rounded-full shadow-xs"
                role="alert"
              >
                <AlertCircle className="w-3.5 h-3.5 text-amber-500 flex-shrink-0" />
                <span className="hidden xl:inline truncate max-w-[150px]">
                  {saveError || "บันทึกไม่สำเร็จ"}
                </span>
                <button
                  type="button"
                  onClick={() => void onRetrySaveSession()}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer ml-1 pl-1.5 border-l border-amber-500/30 focus-visible:outline-none"
                  title="ลองบันทึกอีกครั้ง"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>ลองใหม่</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Desktop Menu */}
      <div
        data-workspace-header-desktop
        className="hidden lg:flex min-w-0 items-center gap-1.5 xl:gap-2.5 flex-nowrap"
      >
        {pages.length === 0 ? (
          /* ── Empty State Header Controls: Clean & Minimal ── */
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleSettings}
              aria-label="เปิดหน้าต่างตั้งค่า"
              className={`h-8.5 px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-all border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                isSettingsOpen
                  ? "text-primary bg-primary/10 border-primary/30"
                  : "text-foreground border-border hover:bg-surface-hover"
              }`}
              title="ตั้งค่า API & ฟอนต์"
            >
              <Settings className="w-4 h-4 text-muted" aria-hidden="true" />
              <span>ตั้งค่า</span>
            </button>
          </div>
        ) : (
          /* ── Active Workspace Controls: Grouped & Unified ── */
          <>
            {/* ── Utilities Group (Undo, Redo, Eye, Layout, Tools) ── */}
            <div
              className="flex items-center gap-1.5"
              role="group"
              aria-label="เครื่องมือและมุมมอง"
            >
              <div className="flex items-center bg-surface/80 rounded-lg p-0.5 border border-border/70 gap-0.5">
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={!canUndo}
                  aria-label="เลิกทำ (Undo, Ctrl+Z)"
                  className="h-7.5 w-7.5 rounded-md flex items-center justify-center text-muted hover:text-foreground hover:bg-surface-hover/80 disabled:opacity-25 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  title="Undo (Ctrl+Z)"
                >
                  <Undo2 className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={handleRedo}
                  disabled={!canRedo}
                  aria-label="ทำซ้ำ (Redo, Ctrl+Shift+Z)"
                  className="h-7.5 w-7.5 rounded-md flex items-center justify-center text-muted hover:text-foreground hover:bg-surface-hover/80 disabled:opacity-25 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  title="Redo (Ctrl+Shift+Z)"
                >
                  <Redo2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              {/* Layer toggle for quickly peeking translation */}
              <button
                type="button"
                onClick={onToggleOriginalTranslated}
                disabled={workspaceLayer === "original" ? (!hasCurrentTranslation && !currentCleaningResult) : false}
                aria-label={
                  workspaceLayer === "original"
                    ? "สลับไปแสดงคำแปล"
                    : "สลับไปดูภาพต้นฉบับ"
                }
                className={`h-8.5 w-8.5 rounded-lg border border-border flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  workspaceLayer === "original"
                    ? "text-muted hover:text-foreground hover:bg-surface-hover/80 bg-surface"
                    : "text-primary bg-primary/10"
                } disabled:opacity-30`}
                title={workspaceLayer === "original" ? "แสดงคำแปล" : "ดูต้นฉบับ"}
              >
                {workspaceLayer === "original" ? (
                  <Eye className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                )}
              </button>

              {/* Layout toggle (Single / Scroll) */}
              <button
                type="button"
                onClick={onToggleViewLayout}
                disabled={pages.length === 0}
                aria-label={
                  viewLayout === "scroll"
                    ? "เปลี่ยนเป็นโหมดอ่านทีละหน้า"
                    : "เปลี่ยนเป็นโหมดเลื่อนอ่าน"
                }
                className={`h-8.5 w-8.5 rounded-lg border border-border flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  viewLayout === "scroll"
                    ? "text-primary bg-primary/10"
                    : "text-muted hover:text-foreground hover:bg-surface-hover/80 bg-surface"
                } disabled:opacity-30`}
                title={
                  viewLayout === "scroll" ? "โหมดเลื่อนอ่าน" : "โหมดทีละหน้า"
                }
              >
                {viewLayout === "scroll" ? (
                  <GalleryVertical className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <RectangleHorizontal className="w-4 h-4" aria-hidden="true" />
                )}
              </button>

              {/* Split View toggle */}
              <button
                type="button"
                onClick={onToggleSplitView}
                disabled={pages.length === 0}
                aria-pressed={isSplitView}
                aria-label={
                  isSplitView
                    ? "ปิดโหมดเปรียบเทียบสองฝั่ง (Split View)"
                    : "เปิดโหมดเปรียบเทียบสองฝั่ง (Split View)"
                }
                className={`h-8.5 w-8.5 rounded-lg border border-border flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  isSplitView
                    ? "text-primary bg-primary/15 border-primary/40 shadow-sm"
                    : "text-muted hover:text-foreground hover:bg-surface-hover/80 bg-surface"
                } disabled:opacity-30`}
                title={
                  isSplitView
                    ? "ปิดโหมดเทียบสองฝั่ง (Split View)"
                    : "โหมดเทียบสองฝั่ง (Split View)"
                }
              >
                <Columns className="w-4 h-4" aria-hidden="true" />
              </button>

              {/* Advanced Tools dropdown */}
              <SavedTextSizeControls
                key={currentPageUrl}
                pageUrl={currentPageUrl}
                points={textSizePoints}
                busy={operationBusy}
                onResize={onResizeSavedText}
              />
              <WorkspaceAdvancedTools
                canClean={Boolean(currentPageUrl)}
                canEditMask={Boolean(currentCleaningResult)}
                busy={operationBusy}
                batchFailureCount={batchFailureCount}
                contaminatedPageCount={contaminatedPageCount}
                onClean={() => void onCleanCurrentPage()}
                onEditMask={onEditMask}
                onTranslateBook={() => void onTranslateBook()}
                onTranslateCurrent={() => void onTranslateCurrent()}
                onOrganizeAllPages={() => void onOrganizeAllPages()}
                canOrganizeAll={canOrganizeAll}
                onRetryFailedPages={() => void onRetryFailedPages()}
                onScanTranslations={onScanTranslations}
                onRetranslateContaminated={() => void onRetranslateContaminated()}
                onOpenExportReport={onOpenExportReport}
                onOpenFindReplace={onOpenFindReplace}
                onOpenShortcuts={onOpenShortcuts}
                onExportProjectFile={onExportProjectFile}
                onImportProjectFile={onImportProjectFile}
                onOpenLogs={onOpenLogs}
                triggerRef={advancedToolsTriggerRef}
              />

              {/* Settings button (always accessible in desktop header) */}
              <button
                type="button"
                onClick={onToggleSettings}
                aria-label="เปิดหน้าต่างตั้งค่า"
                className={`h-8.5 w-8.5 rounded-lg border flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  isSettingsOpen
                    ? "text-primary bg-primary/10 border-primary/30"
                    : "text-muted hover:text-foreground hover:bg-surface-hover/80 bg-surface border-border"
                }`}
                title="ตั้งค่า API, ฟอนต์, คำศัพท์"
              >
                <Settings className="w-4 h-4" aria-hidden="true" />
              </button>

              {/* Keyboard shortcuts helper button */}
              <button
                type="button"
                onClick={onOpenShortcuts}
                aria-label="ดูปุ่มลัดคีย์บอร์ด (?)"
                className="h-8.5 w-8.5 rounded-lg border border-border flex items-center justify-center text-muted hover:text-foreground hover:bg-surface-hover/80 bg-surface transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary text-xs font-semibold"
                title="ปุ่มลัดคีย์บอร์ด (?)"
              >
                ?
              </button>
            </div>

            {/* ── Primary Action Buttons ── */}
            <div className="flex items-center gap-2">
              {/* ── One-Click Complete Project (Whole book clean + translate + typeset) ── */}
              {pages.length > 1 && !operationBusy && primaryAction.kind !== "busy" && (
                <button
                  type="button"
                  onClick={() => void onTranslateBook()}
                  disabled={operationBusy}
                  className="h-8.5 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 hover:from-amber-400 hover:to-orange-500 text-white shadow-sm hover:shadow active:scale-95 disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                  title={`คลีนภาพ แปลภาษา และจัดหน้าครบทั้ง ${pages.length} หน้าอัตโนมัติ (One-Click)`}
                  aria-label={`One-Click Complete Project แปลและจัดหน้าทั้งเล่ม ${pages.length} หน้า`}
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">⚡ จบทั้งเล่ม</span>
                  <span className="sm:hidden">⚡ ทั้งเล่ม</span>
                  <span className="text-[10px] bg-black/20 px-1.5 py-0.5 rounded-full tabular-nums">
                    {pages.length}
                  </span>
                </button>
              )}

              {primaryAction.kind !== "export" && (
                <WorkspacePrimaryAction
                  state={primaryAction}
                  onAction={() => void onPrimaryAction()}
                  onCancel={onCancelPrimaryAction}
                />
              )}

              {/* ── Export Menu Dropdown ── */}
              <WorkspaceExportMenu
                triggerRef={exportTriggerRef}
                variant={primaryAction.kind === "export" ? "primary" : "default"}
                disabled={pages.length === 0}
                disabledKinds={{
                  image:
                    isZipping ||
                    isChoosingExport ||
                    (normalizePageExportSource(pages[currentPage]?.exportSource) ===
                      "translated" &&
                      activeBubbles.length > 0 &&
                      workspaceLayer !== "translated"),
                  pdf: isZipping || isChoosingExport || pages.length === 0,
                  strip: isZipping || isChoosingExport || pages.length === 0,
                  zip: isZipping || isChoosingExport || pages.length === 0,
                  cbz: isZipping || isChoosingExport || pages.length === 0,
                  layered: isZipping || isChoosingExport || pages.length === 0,
                }}
                onExport={(kind) => {
                  if (kind === "image") {
                    void onRequestSinglePageExport();
                  } else {
                    void onRequestBookExport(kind);
                  }
                }}
              />

              {/* ── Batch export render progress ── */}
              {isZipping && exportRenderProgress && exportRenderProgress.total > 1 && (
                <span
                  className="text-[11px] font-medium text-sky-300 whitespace-nowrap tabular-nums"
                  role="status"
                  aria-live="polite"
                >
                  กำลังสร้างภาพหน้า {exportRenderProgress.completed}/{exportRenderProgress.total}…
                </span>
              )}

              {/* Send Back to Reading View (if page came from extension) */}
              {pages[currentPage]?.originUrl && (
                <button
                  type="button"
                  onClick={() => void onPublishBackToReadingView()}
                  disabled={isPublishingBack}
                  aria-label="ส่งคำแปลกลับไปยังหน้าอ่านบนเว็บ"
                  className="h-8.5 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                  title={`ส่งกลับหน้าอ่าน ${pages[currentPage]?.originUrl}`}
                >
                  {isPublishingBack ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <span>🚀 ส่งกลับหน้าอ่าน</span>
                  )}
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {/* Mobile Header Controls */}
      <div
        data-workspace-header-mobile
        className="flex lg:hidden min-w-0 items-center gap-1.5 sm:gap-2"
      >
        {pages[currentPage]?.originUrl && (
          <button
            type="button"
            onClick={() => void onPublishBackToReadingView()}
            disabled={isPublishingBack}
            aria-label="ส่งคำแปลกลับไปยังหน้าอ่านบนเว็บ"
            className="h-8.5 px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1 transition-all bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm disabled:opacity-50 cursor-pointer"
            title="ส่งกลับหน้าอ่าน"
          >
            {isPublishingBack ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <span>🚀 ส่งกลับ</span>
            )}
          </button>
        )}
        {pages.length > 0 && (
          <div className="hidden sm:inline-flex">
            <WorkspaceAdvancedTools
              canClean={Boolean(currentPageUrl)}
            canEditMask={Boolean(currentCleaningResult)}
            busy={operationBusy}
            batchFailureCount={batchFailureCount}
            contaminatedPageCount={contaminatedPageCount}
            onClean={() => void onCleanCurrentPage()}
            onEditMask={onEditMask}
            onTranslateBook={() => void onTranslateBook()}
            onTranslateCurrent={() => void onTranslateCurrent()}
            onOrganizeAllPages={() => void onOrganizeAllPages()}
            canOrganizeAll={canOrganizeAll}
            onRetryFailedPages={() => void onRetryFailedPages()}
            onScanTranslations={onScanTranslations}
            onRetranslateContaminated={() => void onRetranslateContaminated()}
            onOpenExportReport={onOpenExportReport}
            onOpenFindReplace={onOpenFindReplace}
            onOpenShortcuts={onOpenShortcuts}
            onExportProjectFile={onExportProjectFile}
            onImportProjectFile={onImportProjectFile}
            onOpenLogs={onOpenLogs}
          />
          </div>
        )}
        {pages.length > 0 && (
          <WorkspacePrimaryAction
            state={primaryAction}
            onAction={() => void onPrimaryAction()}
            onCancel={onCancelPrimaryAction}
          />
        )}
        <button
          type="button"
          onClick={onToggleMobileMenu}
          aria-expanded={isMobileMenuOpen}
          aria-label={isMobileMenuOpen ? "ปิดเมนู" : "เปิดเมนู"}
          className={`p-1.5 rounded-md transition-colors ${
            isMobileMenuOpen
              ? "bg-surface text-foreground"
              : "text-muted hover:text-foreground hover:bg-surface"
          }`}
        >
          {isMobileMenuOpen ? (
            <X className="w-5 h-5" />
          ) : (
            <Menu className="w-5 h-5" />
          )}
        </button>
      </div>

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
