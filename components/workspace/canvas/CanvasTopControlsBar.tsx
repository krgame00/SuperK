"use client";

import type { ReactElement } from "react";
import {
  ArrowDown,
  ArrowUp,
  Brush,
  ChevronDown,
  ChevronUp,
  Eraser,
} from "lucide-react";
import { CleaningToolbar } from "@/components/cleaning/CleaningToolbar";
import {
  WORKSPACE_LAYER_LABELS,
  type WorkspaceLayer,
} from "@/lib/workspace/layerLabels";
import {
  normalizePageExportSource,
  type ExportImageFormat,
} from "@/lib/export/pageSource";
import { resolveTargetLanguage } from "@/lib/languagePolicy";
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
  | "targetLang"
  | "pageTargetCache"
  | "isExportBusy"
  | "onPageExportSourceChange"
  | "exportImageFormat"
  | "onExportImageFormatChange"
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
  targetLang,
  pageTargetCache,
  isExportBusy,
  onPageExportSourceChange,
  exportImageFormat,
  onExportImageFormatChange,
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
      className={`w-full z-[55] flex justify-center pointer-events-none px-2 transition-all duration-300 ease-out ${
        toolbarPosition === "top"
          ? "relative shrink-0"
          : `absolute ${
              isFocusMode
                ? "bottom-3 sm:bottom-4"
                : isThumbnailsCollapsed
                  ? "bottom-12 sm:bottom-12"
                  : "bottom-32 sm:bottom-34"
            } left-1/2 -translate-x-1/2`
      } ${
        isFocusMode && !isFocusToolbarVisible
          ? `${toolbarPosition === "top" ? "-translate-y-24" : "translate-y-24"} opacity-0 pointer-events-none max-h-0 py-0 overflow-hidden`
          : `${toolbarPosition === "top" ? "translate-y-0 py-1" : "translate-y-0 py-0"} opacity-100`
      }`}
    >
      <div
        className={`pointer-events-auto w-full max-w-7xl flex ${
          toolbarPosition === "bottom" ? "flex-col-reverse" : "flex-col"
        } items-stretch gap-1.5 px-2 sm:px-4`}
      >
        {isToolbarCollapsed ? (
          <div
            className="self-center flex flex-wrap items-center gap-1.5 rounded-full border border-border/80 bg-surface/92 px-2.5 py-1 shadow-xl backdrop-blur-md transition-all hover:bg-surface"
            role="region"
            aria-label="แถบเครื่องมือแบบย่อ"
          >
            <div
              className="inline-flex items-center gap-0.5 rounded-full bg-background/80 p-0.5 border border-border/70"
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
                    className={`h-6 rounded-full px-2 text-[11px] font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-35 ${
                      isSelected
                        ? "bg-primary text-primary-content font-semibold shadow-xs"
                        : "text-muted hover:text-foreground hover:bg-surface-hover/80"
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
                className="inline-flex h-6 items-center gap-1 rounded-full border border-border/70 bg-background/80 px-2 text-[11px] font-medium text-foreground hover:bg-surface-hover hover:text-primary transition-colors cursor-pointer"
              >
                <Brush className="h-3 w-3 text-muted" aria-hidden="true" />
                <span className="hidden sm:inline">แก้ Mask</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleToolbarCollapsed}
              className="inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11px] font-medium text-muted hover:text-primary hover:bg-surface-hover/80 transition-colors cursor-pointer"
              title="ขยายแถบเครื่องมือคลีนและส่งออก (กด Ctrl+B)"
              aria-label="ขยายแถบเครื่องมือ (กด Ctrl+B)"
            >
              <Eraser className="h-3 w-3 text-primary" aria-hidden="true" />
              <span className="hidden md:inline">เครื่องมือคลีน</span>
              {toolbarPosition === "top" ? (
                <ChevronDown className="h-3 w-3" />
              ) : (
                <ChevronUp className="h-3 w-3" />
              )}
            </button>

            {isPageReviewRequired && (
              <button
                type="button"
                onClick={onToggleToolbarCollapsed}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-500 bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 rounded-full hover:bg-amber-500/20 transition-colors cursor-pointer"
                title="หน้านี้ต้องการการตรวจทาน (คลิกเพื่อดู)"
              >
                <span>⚠️ ตรวจทาน</span>
              </button>
            )}

            {batchFailures.length > 0 && (
              <button
                type="button"
                onClick={onToggleToolbarCollapsed}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-red-400 bg-red-500/10 border border-red-500/30 px-2 py-0.5 rounded-full hover:bg-red-500/20 transition-colors cursor-pointer"
                title={`แปลไม่สำเร็จ ${batchFailures.length} หน้า (คลิกเพื่อดู)`}
              >
                <span>❌ {batchFailures.length}</span>
              </button>
            )}

            <div className="h-3.5 w-px bg-border/60 mx-0.5" />

            <button
              type="button"
              onClick={onToggleToolbarPosition}
              className="inline-flex h-6 w-6 items-center justify-center rounded-full text-muted hover:text-foreground hover:bg-surface-hover transition-colors cursor-pointer"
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
                <ArrowDown className="h-3 w-3" />
              ) : (
                <ArrowUp className="h-3 w-3" />
              )}
            </button>

            <kbd className="hidden sm:inline-flex px-1.5 py-0.5 text-[10px] font-semibold bg-background/80 rounded border border-border/60 text-muted">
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
              className="relative z-30 flex flex-wrap w-full items-center justify-between gap-x-1.5 gap-y-1.5 sm:gap-x-2 rounded-xl border border-border/80 bg-surface/90 px-2 sm:px-3 py-1.5 shadow-xl backdrop-blur-md transition-all overflow-visible"
            >
              {activePage && (
                <div className="flex flex-wrap min-w-0 items-center gap-1.5 sm:gap-2 text-xs select-none">
                  <label className="flex flex-nowrap items-center gap-1.5 sm:gap-2 text-xs shrink-0 select-none">
                    <span className="sr-only">
                      หน้า {currentPage + 1} · ส่งออกหน้านี้เป็น
                    </span>
                    <span
                      aria-hidden="true"
                      className="font-medium text-foreground/70 whitespace-nowrap hidden lg:inline text-xs"
                    >
                      ส่งออก:
                    </span>
                    {(() => {
                      const cachedTargetId = pageTargetCache.get(
                        activePage.url,
                      )?.targetId;
                      const target = resolveTargetLanguage(
                        cachedTargetId ?? targetLang,
                      );
                      const isResolved = target.status === "resolved";
                      const langLabel = isResolved
                        ? target.profile.label
                        : targetLang || "ไทย";
                      return (
                        <span
                          aria-label="ภาษาคำแปลของหน้า"
                          className="hidden 2xl:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-primary/10 text-primary border border-primary/20 shadow-xs whitespace-nowrap shrink-0"
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-primary shrink-0" />
                          <span>{langLabel}</span>
                        </span>
                      );
                    })()}
                    <div className="relative inline-flex items-center shrink-0">
                      <select
                        aria-label="ส่งออกหน้านี้เป็น"
                        className="appearance-none cursor-pointer rounded-lg border border-border/80 bg-background/90 hover:bg-surface-hover active:bg-surface-active px-2 sm:px-2.5 py-1 pr-5.5 text-xs font-semibold text-foreground transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-40 disabled:cursor-not-allowed shadow-xs shrink-0"
                        value={normalizePageExportSource(
                          activePage.exportSource,
                        )}
                        disabled={isExportBusy}
                        onChange={(event) => {
                          if (isExportBusy) return;
                          const source = normalizePageExportSource(
                            event.target.value,
                          );
                          onPageExportSourceChange(currentPage, source);
                        }}
                      >
                        <option value="translated">พร้อมคำแปล</option>
                        <option value="original">ต้นฉบับ</option>
                        <option
                          value="clean"
                          disabled={!currentCleaningResult?.cleanUrl}
                        >
                          ภาพคลีน
                        </option>
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-1.5 h-3 w-3 text-muted" />
                    </div>
                  </label>
                  <div className="relative items-center shrink-0 hidden 2xl:inline-flex">
                    <select
                      aria-label="สกุลไฟล์ภาพส่งออก"
                      title="กำหนดให้ไฟล์ภาพตอนส่งออก (ZIP / CBZ / รูปหน้านี้) มีนามสกุลเดียวกันทั้งหมด"
                      className="appearance-none cursor-pointer rounded-lg border border-border/80 bg-background/90 hover:bg-surface-hover active:bg-surface-active px-2 py-1 pr-5 text-xs font-semibold text-foreground transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-40 disabled:cursor-not-allowed shadow-xs shrink-0"
                      value={exportImageFormat}
                      disabled={isExportBusy}
                      onChange={(event) => {
                        if (isExportBusy) return;
                        onExportImageFormatChange(
                          event.target.value as ExportImageFormat,
                        );
                      }}
                    >
                      <option value="jpg">สกุล .JPG ทั้งหมด</option>
                      <option value="png">สกุล .PNG ทั้งหมด</option>
                      <option value="webp">สกุล .WEBP ทั้งหมด</option>
                      <option value="auto">สกุลตามไฟล์จริง</option>
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-1.5 h-3 w-3 text-muted" />
                  </div>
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
