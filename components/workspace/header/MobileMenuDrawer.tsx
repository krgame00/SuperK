import { useRef } from "react";
import {
  BookOpen,
  Clock,
  Columns,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FileArchive,
  FileText,
  Flame,
  GalleryVertical,
  Paintbrush,
  RectangleHorizontal,
  Redo2,
  RotateCcw,
  ScanSearch,
  Settings,
  Sparkles,
  Square,
  Undo2,
  Zap,
} from "lucide-react";
import type { WorkspaceHeaderHostProps } from "./types";
import { normalizePageExportSource } from "@/lib/export/pageSource";
import { useModalDialogA11y } from "@/hooks/useModalDialogA11y";

export function formatStopwatchTime(elapsedMs: number): string {
  const safeMs = Math.max(0, Number.isFinite(elapsedMs) ? elapsedMs : 0);
  const totalTenths = Math.floor(safeMs / 100);
  const tenths = totalTenths % 10;
  const totalSeconds = Math.floor(totalTenths / 10);
  const seconds = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = totalMinutes % 60;
  const hours = Math.floor(totalMinutes / 60);

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${tenths}`;
  }
  return `${String(totalMinutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${tenths}`;
}

type MobileMenuDrawerProps = Pick<
  WorkspaceHeaderHostProps,
  | "pages"
  | "currentPage"
  | "currentPageUrl"
  | "currentCleaningResult"
  | "operationBusy"
  | "batchFailureCount"
  | "workspaceLayer"
  | "hasCurrentTranslation"
  | "viewLayout"
  | "isSplitView"
  | "activeBubbles"
  | "isZipping"
  | "isChoosingExport"
  | "isTranslatingAll"
  | "translateAllProgress"
  | "canUndo"
  | "canRedo"
  | "nsfwBypassMode"
  | "onCloseMobileMenu"
  | "onCancelPrimaryAction"
  | "onTranslateCurrent"
  | "onTranslateBook"
  | "onTranslateAllPages"
  | "onCleanCurrentPage"
  | "onCleanAllPages"
  | "onEditMask"
  | "onRetryFailedPages"
  | "onScanTranslations"
  | "onToggleViewLayout"
  | "onToggleSplitView"
  | "onToggleOriginalTranslated"
  | "onToggleNsfwBypassMode"
  | "onOpenSettings"
  | "onRequestSinglePageExport"
  | "onRequestBookExport"
> & {
  handleUndo: () => void;
  handleRedo: () => void;
};

export function MobileMenuDrawer({
  pages,
  currentPage,
  currentPageUrl,
  currentCleaningResult,
  operationBusy,
  batchFailureCount,
  workspaceLayer,
  hasCurrentTranslation,
  viewLayout,
  isSplitView,
  activeBubbles,
  isZipping,
  isChoosingExport,
  isTranslatingAll,
  translateAllProgress,
  canUndo,
  canRedo,
  nsfwBypassMode,
  onCloseMobileMenu,
  onCancelPrimaryAction,
  onTranslateCurrent,
  onTranslateBook,
  onTranslateAllPages,
  onCleanCurrentPage,
  onCleanAllPages,
  onEditMask,
  onRetryFailedPages,
  onScanTranslations,
  onToggleViewLayout,
  onToggleSplitView,
  onToggleOriginalTranslated,
  onToggleNsfwBypassMode,
  onOpenSettings,
  onRequestSinglePageExport,
  onRequestBookExport,
  handleUndo,
  handleRedo,
}: MobileMenuDrawerProps) {
  const drawerRef = useRef<HTMLDivElement>(null);
  useModalDialogA11y(true, onCloseMobileMenu, drawerRef);

  return (
        <>
          <div
            data-testid="mobile-menu-backdrop"
            className="fixed inset-x-0 top-12 bottom-0 bg-black/70 z-[59] lg:hidden"
            onClick={onCloseMobileMenu}
          />
          <div
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="เมนูหลัก SuperK"
            className="fixed top-[56px] right-3 left-3 sm:right-6 sm:w-80 sm:left-auto bg-background border border-border shadow-lg rounded-lg p-3.5 pb-10 z-[61] lg:hidden flex flex-col gap-3 max-h-[calc(100dvh-64px)] overflow-y-auto overscroll-contain"
          >
            {/* Section: Translation */}
            <div>
              <div className="text-[11px] font-semibold text-muted uppercase tracking-wider px-1 mb-1.5">
                การแปล
              </div>
              {isTranslatingAll ? (
                <div className="flex flex-col gap-2 p-2.5 bg-primary/5 rounded-lg border border-primary/15">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-primary-text font-semibold flex items-center gap-1.5">
                      <span className="animate-spin h-3 w-3 border-2 border-primary border-t-transparent rounded-full" />
                      {translateAllProgress?.message ?? "กำลังเตรียม..."}
                    </span>
                    {translateAllProgress && (
                      <span className="text-muted font-bold">
                        {Math.round(
                          (translateAllProgress.current /
                            translateAllProgress.total) *
                            100
                        )}
                        %
                      </span>
                    )}
                  </div>
                  <div className="w-full h-2 bg-surface rounded-full overflow-hidden">
                    <div
                      className="h-full bg-primary rounded-full transition-[width] duration-200 ease-out"
                      style={{
                        width: translateAllProgress
                          ? `${(translateAllProgress.current / translateAllProgress.total) * 100}%`
                          : "0%",
                      }}
                    />
                  </div>
                  {translateAllProgress?.secondaryMessage && (
                    <span className="text-[10px] text-primary-text">
                      {translateAllProgress.secondaryMessage}
                    </span>
                  )}
                  {translateAllProgress && (
                    <div className="flex items-center justify-between gap-3 text-[11px] text-muted tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" aria-hidden="true" />
                        หน้านี้{" "}
                        {formatStopwatchTime(
                          translateAllProgress.pageElapsedMs
                        )}
                      </span>
                      <span>
                        รวม{" "}
                        {formatStopwatchTime(translateAllProgress.elapsedMs)}
                      </span>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={onCancelPrimaryAction}
                    className="w-full bg-red-500/15 text-red-400 hover:bg-red-500/25 px-4 py-2 rounded-md text-sm font-semibold flex justify-center items-center gap-2 transition-colors"
                  >
                    <Square className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>หยุดแปล</span>
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      void onTranslateCurrent();
                      onCloseMobileMenu();
                    }}
                    disabled={operationBusy || !currentPageUrl}
                    className="w-full bg-surface hover:bg-surface-hover text-foreground disabled:opacity-50 px-4 py-2.5 rounded-lg text-sm font-semibold flex items-center justify-center gap-2 transition-colors duration-150 border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <Sparkles className="w-5 h-5" />
                    <span>แปลหน้านี้ใหม่</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void onTranslateBook();
                      onCloseMobileMenu();
                    }}
                    disabled={operationBusy || pages.length === 0}
                    className="w-full bg-primary hover:bg-primary-hover text-primary-content font-semibold disabled:opacity-50 px-4 py-2.5 rounded-lg text-sm flex items-center justify-center gap-2 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    aria-label={`แปลทุกหน้า + คลีน ${pages.length} หน้า`}
                  >
                    <Zap className="w-4 h-4" aria-hidden="true" />
                    <span>แปลทุกหน้า + คลีน ({pages.length} หน้า)</span>
                  </button>
                  {(onTranslateAllPages || onCleanAllPages) && (
                    <div className="grid grid-cols-2 gap-1.5">
                      {onTranslateAllPages && (
                        <button
                          type="button"
                          onClick={() => {
                            void onTranslateAllPages();
                            onCloseMobileMenu();
                          }}
                          disabled={operationBusy || pages.length === 0}
                          className="w-full bg-surface hover:bg-surface-hover text-foreground disabled:opacity-50 px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors duration-150 border border-border"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                          <span>แปลทุกหน้า</span>
                        </button>
                      )}
                      {onCleanAllPages && (
                        <button
                          type="button"
                          onClick={() => {
                            void onCleanAllPages();
                            onCloseMobileMenu();
                          }}
                          disabled={operationBusy || pages.length === 0}
                          className="w-full bg-surface hover:bg-surface-hover text-foreground disabled:opacity-50 px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors duration-150 border border-border"
                        >
                          <Eraser className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                          <span>คลีนทุกหน้า</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Section: Tools */}
            <div>
              <div className="text-[11px] font-semibold text-muted uppercase tracking-wider px-1 mb-1.5">
                เครื่องมือ
              </div>
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    void onCleanCurrentPage();
                    onCloseMobileMenu();
                  }}
                  disabled={operationBusy || !currentPageUrl}
                  className="w-full bg-surface text-foreground hover:bg-surface-hover disabled:opacity-40 p-2.5 rounded-lg text-sm font-medium flex items-center gap-3 border border-transparent transition-colors"
                >
                  <Eraser className="w-5 h-5 text-primary" />
                  <span>คลีนข้อความใหม่</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onEditMask();
                    onCloseMobileMenu();
                  }}
                  disabled={operationBusy || !currentCleaningResult}
                  className="w-full bg-surface text-foreground hover:bg-surface-hover disabled:opacity-40 p-2.5 rounded-lg text-sm font-medium flex items-center gap-3 border border-transparent transition-colors"
                >
                  <Paintbrush className="w-5 h-5 text-primary" />
                  <span>แก้ Mask</span>
                </button>
                {batchFailureCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      void onRetryFailedPages();
                      onCloseMobileMenu();
                    }}
                    disabled={operationBusy}
                    className="w-full bg-amber-500/10 text-amber-400 hover:bg-amber-500/20 disabled:opacity-40 p-2.5 rounded-lg text-sm font-medium flex items-center gap-3 border border-amber-500/20 transition-colors"
                  >
                    <RotateCcw className="w-5 h-5 text-amber-400" />
                    <span>ลองใหม่ {batchFailureCount} หน้าที่พลาด</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onScanTranslations();
                    onCloseMobileMenu();
                  }}
                  disabled={operationBusy || pages.length === 0}
                  className="w-full bg-surface text-foreground hover:bg-surface-hover disabled:opacity-40 p-2.5 rounded-lg text-sm font-medium flex items-center gap-3 border border-transparent transition-colors"
                >
                  <ScanSearch className="w-5 h-5 text-primary" />
                  <span>ตรวจคำแปลทั้งเล่ม</span>
                </button>
              </div>
            </div>

            {/* Section: Display */}
            <div>
              <div className="text-[11px] font-semibold text-muted uppercase tracking-wider px-1 mb-1.5">
                การแสดงผล
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onToggleViewLayout();
                    onCloseMobileMenu();
                  }}
                  disabled={pages.length === 0}
                  className={`p-2.5 rounded-lg text-xs font-medium flex flex-col items-center justify-center gap-1.5 transition-all duration-150 border ${
                    viewLayout === "scroll"
                      ? "text-primary-text bg-primary/10 border-primary/20"
                      : "bg-surface text-foreground border-transparent"
                  }`}
                >
                  {viewLayout === "scroll" ? (
                    <GalleryVertical className="w-5 h-5" />
                  ) : (
                    <RectangleHorizontal className="w-5 h-5" />
                  )}
                  <span>
                    {viewLayout === "scroll" ? "เลื่อนอ่าน" : "ทีละหน้า"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onToggleSplitView?.();
                    onCloseMobileMenu();
                  }}
                  disabled={pages.length === 0}
                  className={`p-2.5 rounded-lg text-xs font-medium flex flex-col items-center justify-center gap-1.5 transition-all duration-150 border ${
                    isSplitView
                      ? "text-primary-text bg-primary/10 border-primary/20"
                      : "bg-surface text-foreground border-transparent"
                  }`}
                >
                  <Columns className="w-5 h-5" />
                  <span>เทียบสองฝั่ง</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onToggleOriginalTranslated();
                    onCloseMobileMenu();
                  }}
                  disabled={workspaceLayer === "original" ? !hasCurrentTranslation : false}
                  className={`p-2.5 rounded-lg text-xs font-medium flex flex-col items-center justify-center gap-1.5 transition-all duration-150 border ${
                    workspaceLayer === "original"
                      ? "bg-surface text-foreground border-transparent"
                      : "text-primary-text bg-primary/10 border-primary/20"
                  }`}
                >
                  {workspaceLayer === "original" ? (
                    <Eye className="w-5 h-5" />
                  ) : (
                    <EyeOff className="w-5 h-5" />
                  )}
                  <span>
                    {workspaceLayer === "original"
                      ? "แสดงคำแปล"
                      : "ดูต้นฉบับ"}
                  </span>
                </button>
              </div>
            </div>

            {/* Section: Settings */}
            <div>
              <div className="text-[11px] font-semibold text-muted uppercase tracking-wider px-1 mb-1.5">
                ตั้งค่า
              </div>
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onToggleNsfwBypassMode();
                    onCloseMobileMenu();
                  }}
                  className={`w-full p-2.5 rounded-lg text-sm font-medium flex items-center gap-3 transition-colors duration-150 border ${
                    nsfwBypassMode
                      ? "text-red-400 bg-red-500/10 border-red-500/25"
                      : "bg-surface text-foreground border-transparent"
                  }`}
                >
                  <Flame className="w-5 h-5" />
                  <span>18+ Bypass Mode</span>
                  {nsfwBypassMode && (
                    <span className="ml-auto text-[10px] font-bold bg-red-500/20 text-red-400 px-2 py-0.5 rounded-full">
                      ON
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onOpenSettings();
                    onCloseMobileMenu();
                  }}
                  className="w-full bg-surface text-foreground p-2.5 rounded-lg text-sm font-medium flex items-center gap-3 border border-transparent"
                >
                  <Settings className="w-5 h-5" />
                  <span>API Key & ฟอนต์</span>
                </button>
              </div>
            </div>

            {/* Section: History */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleUndo}
                disabled={!canUndo}
                className="bg-surface text-foreground disabled:opacity-25 p-2.5 rounded-lg text-sm font-medium flex justify-center items-center gap-2 border border-transparent"
              >
                <Undo2 className="w-5 h-5" /> ย้อนกลับ
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={!canRedo}
                className="bg-surface text-foreground disabled:opacity-25 p-2.5 rounded-lg text-sm font-medium flex justify-center items-center gap-2 border border-transparent"
              >
                <Redo2 className="w-5 h-5" /> ทำซ้ำ
              </button>
            </div>

            {/* Section: Export */}
            <div className="bg-surface/50 p-2.5 rounded-lg border border-border">
              <div className="text-[11px] font-semibold text-muted uppercase tracking-wider px-1 mb-2">
                ดาวน์โหลด
              </div>
              <button
                type="button"
                onClick={() => {
                  void onRequestSinglePageExport();
                  onCloseMobileMenu();
                }}
                disabled={
                  pages.length === 0 ||
                  isZipping ||
                  isChoosingExport ||
                  (normalizePageExportSource(pages[currentPage]?.exportSource) ===
                    "translated" &&
                    activeBubbles.length > 0 &&
                    workspaceLayer !== "translated")
                }
                className="w-full bg-surface text-foreground disabled:opacity-40 p-2.5 rounded-lg text-sm font-medium flex items-center justify-center gap-2 mb-2 border border-transparent"
              >
                <Download className="w-5 h-5" /> บันทึกหน้านี้
              </button>
              <div className="grid grid-cols-4 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void onRequestBookExport("strip");
                    onCloseMobileMenu();
                  }}
                  title="Strip ภาพยาว (JPG เดียว หรือ ZIP เมื่อแบ่งหลายส่วน)"
                  disabled={isZipping || isChoosingExport || pages.length === 0}
                  className="bg-surface text-foreground disabled:opacity-40 p-2 rounded-lg text-xs font-bold flex flex-col items-center justify-center gap-1 border border-transparent"
                >
                  {isZipping ? (
                    <span className="animate-spin h-4 w-4 border-2 border-foreground border-t-transparent rounded-full" />
                  ) : (
                    <>
                      <GalleryVertical className="w-5 h-5 text-muted" />
                      <span>Strip</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void onRequestBookExport("zip");
                    onCloseMobileMenu();
                  }}
                  disabled={isZipping || isChoosingExport || pages.length === 0}
                  className="bg-surface text-foreground disabled:opacity-40 p-2 rounded-lg text-xs font-bold flex flex-col items-center justify-center gap-1 border border-transparent"
                >
                  {isZipping ? (
                    <span className="animate-spin h-4 w-4 border-2 border-foreground border-t-transparent rounded-full" />
                  ) : (
                    <>
                      <FileArchive className="w-5 h-5 text-muted" />
                      <span>ZIP</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void onRequestBookExport("cbz");
                    onCloseMobileMenu();
                  }}
                  disabled={isZipping || isChoosingExport || pages.length === 0}
                  className="bg-surface text-foreground disabled:opacity-40 p-2 rounded-lg text-xs font-bold flex flex-col items-center justify-center gap-1 border border-transparent"
                >
                  {isZipping ? (
                    <span className="animate-spin h-4 w-4 border-2 border-foreground border-t-transparent rounded-full" />
                  ) : (
                    <>
                      <BookOpen className="w-5 h-5 text-muted" />
                      <span>CBZ</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void onRequestBookExport("pdf");
                    onCloseMobileMenu();
                  }}
                  disabled={isZipping || isChoosingExport || pages.length === 0}
                  className="bg-surface text-foreground disabled:opacity-40 p-2 rounded-lg text-xs font-bold flex flex-col items-center justify-center gap-1 border border-transparent"
                >
                  {isZipping ? (
                    <span className="animate-spin h-4 w-4 border-2 border-foreground border-t-transparent rounded-full" />
                  ) : (
                    <>
                      <FileText className="w-5 h-5 text-muted" />
                      <span>PDF</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </>
  );
}
