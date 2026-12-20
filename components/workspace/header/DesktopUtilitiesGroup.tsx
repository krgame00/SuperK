import {
  Columns,
  Eye,
  EyeOff,
  GalleryVertical,
  RectangleHorizontal,
  Redo2,
  Settings,
  Undo2,
} from "lucide-react";
import { SavedTextSizeControls } from "@/components/workspace/SavedTextSizeControls";
import { WorkspaceAdvancedTools } from "@/components/workspace/WorkspaceAdvancedTools";
import type { WorkspaceHeaderHostProps } from "./types";

type DesktopUtilitiesGroupProps = Pick<
  WorkspaceHeaderHostProps,
  | "pages"
  | "currentPageUrl"
  | "textSizePoints"
  | "operationBusy"
  | "currentCleaningResult"
  | "batchFailureCount"
  | "contaminatedPageCount"
  | "canOrganizeAll"
  | "workspaceLayer"
  | "hasCurrentTranslation"
  | "viewLayout"
  | "isSplitView"
  | "isSettingsOpen"
  | "canUndo"
  | "canRedo"
  | "onToggleOriginalTranslated"
  | "onToggleViewLayout"
  | "onToggleSplitView"
  | "onToggleSettings"
  | "onCleanCurrentPage"
  | "onCleanAllPages"
  | "onEditMask"
  | "onTranslateBook"
  | "onTranslateAllPages"
  | "onTranslateCurrent"
  | "onOrganizeAllPages"
  | "onRetryFailedPages"
  | "onScanTranslations"
  | "onRetranslateContaminated"
  | "onOpenExportReport"
  | "onOpenFindReplace"
  | "onOpenShortcuts"
  | "onExportProjectFile"
  | "onImportProjectFile"
  | "onOpenLogs"
  | "advancedToolsTriggerRef"
  | "onResizeSavedText"
> & {
  handleUndo: () => void;
  handleRedo: () => void;
};

export function DesktopUtilitiesGroup({
  pages,
  currentPageUrl,
  textSizePoints,
  operationBusy,
  currentCleaningResult,
  batchFailureCount,
  contaminatedPageCount,
  canOrganizeAll,
  workspaceLayer,
  hasCurrentTranslation,
  viewLayout,
  isSplitView,
  isSettingsOpen,
  canUndo,
  canRedo,
  onToggleOriginalTranslated,
  onToggleViewLayout,
  onToggleSplitView,
  onToggleSettings,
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
  onResizeSavedText,
  handleUndo,
  handleRedo,
}: DesktopUtilitiesGroupProps) {
  return (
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
                onCleanAllPages={onCleanAllPages ? () => void onCleanAllPages() : undefined}
                onEditMask={onEditMask}
                onTranslateBook={() => void onTranslateBook()}
                onTranslateAllPages={onTranslateAllPages ? () => void onTranslateAllPages() : undefined}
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
  );
}
