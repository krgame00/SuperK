"use client";

import type { ReactElement } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Brush,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
  XCircle,
} from "lucide-react";
import { CleaningToolbar } from "@/components/cleaning/CleaningToolbar";
import {
  WORKSPACE_LAYER_LABELS,
  type WorkspaceLayer,
} from "@/lib/workspace/layerLabels";
import type { WorkspaceExportPage } from "@/hooks/useExportOrchestrator";
import type { WorkspaceCanvasHostProps } from "./types";
import { CanvasOrganizeAndBwMenus } from "./CanvasOrganizeAndBwMenus";
import { CanvasFailureBanners } from "./CanvasFailureBanners";

export type CanvasTopControlsBarProps = Pick<
  WorkspaceCanvasHostProps,
  | "isFocusMode"
  | "isFocusToolbarVisible"
  | "pages"
  | "currentPage"
  | "isThumbnailsCollapsed"
  | "toolbarPosition"
  | "onToggleToolbarPosition"
  | "isToolbarCollapsed"
  | "onToggleToolbarCollapsed"
  | "workspaceLayer"
  | "onLayerChange"
  | "operationBusy"
  | "currentCleaningResult"
  | "hasCurrentTranslation"
  | "cleaningProgress"
  | "cleaningError"
  | "onCleanCurrentPage"
  | "onEditMask"
  | "onAutoOrganizeCurrentPage"
  | "onAutoOrganizeAllPages"
  | "onApplyBwContrastCurrentPage"
  | "onApplyBwContrastAllPages"
  | "isPageReviewRequired"
  | "batchFailures"
  | "pageTranslationFailures"
  | "onTranslateCurrentPage"
  | "onOpenDiagnostics"
  | "onRetryFailedPages"
> & {
  activePage: WorkspaceExportPage | undefined;
};

export function CanvasTopControlsBar({
  isFocusMode,
  isFocusToolbarVisible,
  pages,
  currentPage,
  isThumbnailsCollapsed,
  toolbarPosition,
  onToggleToolbarPosition,
  isToolbarCollapsed,
  onToggleToolbarCollapsed,
  workspaceLayer,
  onLayerChange,
  operationBusy,
  currentCleaningResult,
  hasCurrentTranslation,
  cleaningProgress,
  cleaningError,
  onCleanCurrentPage,
  onEditMask,
  onAutoOrganizeCurrentPage,
  onAutoOrganizeAllPages,
  onApplyBwContrastCurrentPage,
  onApplyBwContrastAllPages,
  isPageReviewRequired,
  batchFailures,
  pageTranslationFailures,
  onTranslateCurrentPage,
  onOpenDiagnostics,
  onRetryFailedPages,
  activePage,
}: CanvasTopControlsBarProps): ReactElement {
  // Top controls participate in layout so they never cover manga content.
  return (
    <div
      data-page-controls-dock={toolbarPosition}
      className={`w-full z-[55] flex justify-center pointer-events-none px-2 transition-all duration-150 ease-out ${
        toolbarPosition === "top"
          ? "relative shrink-0"
          : `absolute ${
              isFocusMode
                ? "bottom-3 sm:bottom-4"
                : isThumbnailsCollapsed
                  ? "bottom-12 sm:bottom-12 lg:bottom-3"
                  : "bottom-32 sm:bottom-34 lg:bottom-3"
            } left-1/2 -translate-x-1/2`
      } ${
        isFocusMode && !isFocusToolbarVisible
          ? `${toolbarPosition === "top" ? "-translate-y-24" : "translate-y-24"} opacity-0 pointer-events-none max-h-0 py-0 overflow-hidden`
          : `${toolbarPosition === "top" ? "translate-y-0 py-1.5" : "translate-y-0 py-0"} opacity-100`
      }`}
    >
      <div
        className={`pointer-events-auto w-full max-w-5xl flex ${
          toolbarPosition === "bottom" ? "flex-col-reverse" : "flex-col"
        } items-center gap-1.5 px-2 sm:px-4`}
      >
        {isToolbarCollapsed ? (
          <div
            className="self-center flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-surface px-2 py-1 transition-colors"
            role="region"
            aria-label="แถบเครื่องมือแบบย่อ"
          >
            <div
              className={`${!isFocusMode ? "lg:hidden " : ""}inline-flex items-center gap-0.5 rounded-md bg-background p-0.5 border border-border`}
              role="tablist"
              aria-label="เลือกเลเยอร์ภาพแบบย่อ"
            >
              {(["original", "clean", "translated", "mask"] as WorkspaceLayer[]).map((item) => {
                const meta = WORKSPACE_LAYER_LABELS[item];
                const isSelected = workspaceLayer === item;
                const isDisabled =
                  ((item === "clean" || item === "mask") && !currentCleaningResult) ||
                  (item === "translated" && !hasCurrentTranslation);
                return (
                  <button
                    key={item}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    aria-label={meta.label}
                    title={meta.title}
                    disabled={isDisabled}
                    onClick={() => onLayerChange(item)}
                    className={`h-6 rounded px-2 text-[11px] font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-35 ${
                      isSelected
                        ? "bg-surface-hover text-foreground font-semibold shadow-[inset_0_-2px_0_var(--primary)]"
                        : "text-muted hover:text-foreground hover:bg-surface-hover/60"
                    }`}
                  >
                    {meta.shortLabel}
                  </button>
                );
              })}
            </div>

            {Boolean(currentCleaningResult) && (
              <button
                type="button"
                onClick={onEditMask}
                title="เปิดหน้าต่างแก้ไข Mask"
                aria-label="แก้ Mask"
                className="inline-flex h-6 items-center gap-1 rounded-md border border-border bg-background px-2 text-[11px] font-medium text-foreground hover:bg-surface-hover transition-colors cursor-pointer"
              >
                <Brush className="h-3 w-3 text-muted" aria-hidden="true" />
                <span className="hidden sm:inline">แก้ Mask</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleToolbarCollapsed}
              className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-muted hover:text-foreground hover:bg-surface-hover transition-colors cursor-pointer"
              title="ขยายแถบเครื่องมือหน้านี้ (กด Ctrl+B)"
              aria-label="ขยายแถบเครื่องมือ (กด Ctrl+B)"
            >
              <SlidersHorizontal className="h-3 w-3 text-muted" aria-hidden="true" />
              <span className="hidden md:inline">เครื่องมือหน้านี้</span>
              {toolbarPosition === "top" ? (
                <ChevronDown className="h-3 w-3" aria-hidden="true" />
              ) : (
                <ChevronUp className="h-3 w-3" aria-hidden="true" />
              )}
            </button>

            {isPageReviewRequired && (
              <button
                type="button"
                onClick={onToggleToolbarCollapsed}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-400 bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 rounded-md hover:bg-amber-500/20 transition-colors cursor-pointer"
                title="หน้านี้ต้องการการตรวจทาน (คลิกเพื่อดู)"
              >
                <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>ตรวจทาน</span>
              </button>
            )}

            {batchFailures.length > 0 && (
              <button
                type="button"
                onClick={onToggleToolbarCollapsed}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-red-400 bg-red-500/10 border border-red-500/30 px-2 py-0.5 rounded-md hover:bg-red-500/20 transition-colors cursor-pointer tabular-nums"
                title={`แปลไม่สำเร็จ ${batchFailures.length} หน้า (คลิกเพื่อดู)`}
              >
                <XCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{batchFailures.length}</span>
              </button>
            )}

            <div className="h-3.5 w-px bg-border mx-0.5" aria-hidden="true" />

            <button
              type="button"
              onClick={onToggleToolbarPosition}
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted hover:text-foreground hover:bg-surface-hover transition-colors cursor-pointer"
              title={
                toolbarPosition === "top"
                  ? "ย้ายแถบไปด้านล่าง"
                  : "ย้ายแถบไปด้านบน"
              }
              aria-label={
                toolbarPosition === "top"
                  ? "ย้ายแถบไปด้านล่าง"
                  : "ย้ายแถบไปด้านบน"
              }
            >
              {toolbarPosition === "top" ? (
                <ArrowDown className="h-3 w-3" aria-hidden="true" />
              ) : (
                <ArrowUp className="h-3 w-3" aria-hidden="true" />
              )}
            </button>

            <kbd className="hidden sm:inline-flex px-1.5 py-0.5 text-[10px] font-semibold bg-background rounded border border-border text-muted">
              B
            </kbd>
          </div>
        ) : (
          <>
            <CleaningToolbar
              hasPage={pages.length > 0 && !operationBusy}
              hasResult={Boolean(currentCleaningResult)}
              hasTranslated={hasCurrentTranslation}
              layer={workspaceLayer}
              onClean={onCleanCurrentPage}
              onEditMask={onEditMask}
              onLayerChange={onLayerChange}
              progress={cleaningProgress}
              error={cleaningError}
              position={toolbarPosition}
              onTogglePosition={onToggleToolbarPosition}
              onCollapse={onToggleToolbarCollapsed}
              desktopOwnedByHeader={!isFocusMode}
              className="relative z-30 flex flex-wrap max-w-full items-center justify-between gap-x-2 gap-y-1.5 rounded-lg border border-border bg-surface px-2.5 py-1 transition-colors duration-150 overflow-visible"
            >
              {activePage && (
                <div className="flex flex-wrap min-w-0 items-center gap-1.5 sm:gap-2 text-xs select-none">
                  <span className="hidden lg:inline-flex items-center px-1 text-xs font-medium text-muted tabular-nums whitespace-nowrap">
                    หน้า {currentPage + 1} / {pages.length}
                  </span>
                  {hasCurrentTranslation &&
                    workspaceLayer === "translated" && (
                      <CanvasOrganizeAndBwMenus
                        currentPage={currentPage}
                        pageCount={pages.length}
                        toolbarPosition={toolbarPosition}
                        operationBusy={operationBusy}
                        onAutoOrganizeCurrentPage={onAutoOrganizeCurrentPage}
                        onAutoOrganizeAllPages={onAutoOrganizeAllPages}
                        onApplyBwContrastCurrentPage={onApplyBwContrastCurrentPage}
                        onApplyBwContrastAllPages={onApplyBwContrastAllPages}
                      />
                    )}
                  {isPageReviewRequired && (
                    <span
                      className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-400 whitespace-nowrap"
                      title="หน้านี้ต้องการการตรวจทานก่อนส่งออก"
                    >
                      <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>ต้องตรวจทาน</span>
                    </span>
                  )}
                </div>
              )}
            </CleaningToolbar>
            <CanvasFailureBanners
              activePage={activePage}
              batchFailures={batchFailures}
              pageTranslationFailures={pageTranslationFailures}
              onTranslateCurrentPage={onTranslateCurrentPage}
              onOpenDiagnostics={onOpenDiagnostics}
              onRetryFailedPages={onRetryFailedPages}
            />
          </>
        )}
      </div>
    </div>
  );
}
