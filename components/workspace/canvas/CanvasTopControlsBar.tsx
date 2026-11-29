"use client";

import { useEffect, useRef, useState, type ReactElement } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Contrast,
  Eraser,
  Sparkles,
} from "lucide-react";
import { CleaningToolbar } from "@/components/cleaning/CleaningToolbar";
import {
  normalizePageExportSource,
  type ExportImageFormat,
} from "@/lib/export/pageSource";
import { resolveTargetLanguage } from "@/lib/languagePolicy";
import type { WorkspaceExportPage } from "@/hooks/useExportOrchestrator";
import type { WorkspaceCanvasHostProps } from "../WorkspaceCanvasHost";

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
  const [isOrganizeMenuOpen, setIsOrganizeMenuOpen] = useState(false);
  const organizeMenuRef = useRef<HTMLDivElement>(null);
  const [isBwContrastMenuOpen, setIsBwContrastMenuOpen] = useState(false);
  const bwContrastMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOrganizeMenuOpen && !isBwContrastMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        organizeMenuRef.current &&
        !organizeMenuRef.current.contains(e.target as Node)
      ) {
        setIsOrganizeMenuOpen(false);
      }
      if (
        bwContrastMenuRef.current &&
        !bwContrastMenuRef.current.contains(e.target as Node)
      ) {
        setIsBwContrastMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOrganizeMenuOpen(false);
        setIsBwContrastMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOrganizeMenuOpen, isBwContrastMenuOpen]);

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
            className="self-center flex items-center gap-1.5 rounded-full border border-border/80 bg-surface/90 px-3 py-1.5 shadow-xl backdrop-blur-md transition-all hover:bg-surface"
            role="region"
            aria-label="แถบเครื่องมือแบบย่อ"
          >
            <button
              type="button"
              onClick={onToggleToolbarCollapsed}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground hover:text-primary transition-colors cursor-pointer"
              title="ขยายแถบเครื่องมือ (กด Ctrl+B)"
              aria-label="ขยายแถบเครื่องมือ (กด Ctrl+B)"
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary/15 text-primary">
                <Eraser className="h-3 w-3" />
              </span>
              <span className="font-semibold text-xs capitalize text-foreground">
                {workspaceLayer}
              </span>
              {toolbarPosition === "top" ? (
                <ChevronDown className="h-3.5 w-3.5 text-muted" />
              ) : (
                <ChevronUp className="h-3.5 w-3.5 text-muted" />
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
              className="relative z-30 flex flex-nowrap w-full items-center justify-between gap-1.5 sm:gap-2 rounded-xl border border-border/80 bg-surface/90 px-2 sm:px-3 py-1.5 shadow-xl backdrop-blur-md transition-all overflow-x-auto lg:overflow-visible scrollbar-none"
            >
              {activePage && (
                <div className="flex flex-nowrap items-center gap-1.5 sm:gap-2 text-xs shrink-0 select-none">
                  <label className="flex flex-nowrap items-center gap-1.5 sm:gap-2 text-xs shrink-0 select-none">
                    <span className="sr-only">
                      หน้า {currentPage + 1} · ส่งออกหน้านี้เป็น
                    </span>
                    <span
                      aria-hidden="true"
                      className="font-medium text-foreground/70 whitespace-nowrap hidden sm:inline text-xs"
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
                      <>
                        <div
                          ref={organizeMenuRef}
                          className="relative inline-flex items-center rounded-lg border border-primary/40 bg-primary/10 shadow-xs shrink-0"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setIsOrganizeMenuOpen(false);
                              onAutoOrganizeCurrentPage();
                            }}
                            disabled={operationBusy}
                            aria-label="จัดระเบียบข้อความออโต้"
                            title="จัดระเบียบบับเบิลหน้านี้ให้อัตโนมัติ (Auto-Fit & De-overlap)"
                            className="inline-flex h-7 sm:h-7.5 items-center gap-1 hover:bg-primary/20 active:bg-primary/30 px-2 text-xs font-semibold text-primary transition-all duration-150 cursor-pointer select-none rounded-l-lg disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Sparkles
                              className="h-3 w-3 text-primary shrink-0"
                              aria-hidden="true"
                            />
                            <span className="hidden xl:inline">
                              จัดระเบียบ
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setIsBwContrastMenuOpen(false);
                              setIsOrganizeMenuOpen((prev) => !prev);
                            }}
                            disabled={operationBusy}
                            aria-label="ตัวเลือกจัดระเบียบบับเบิล"
                            title="ตัวเลือกจัดระเบียบหน้านี้ หรือทุกหน้า"
                            className="inline-flex h-7 sm:h-7.5 items-center px-1 border-l border-primary/30 hover:bg-primary/20 active:bg-primary/30 text-primary transition-all duration-150 cursor-pointer rounded-r-lg disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <ChevronDown className="h-3 w-3 shrink-0" />
                          </button>
                          {isOrganizeMenuOpen && (
                            <div
                              role="menu"
                              aria-label="เมนูตัวเลือกจัดระเบียบบับเบิล"
                              className={`absolute ${
                                toolbarPosition === "bottom"
                                  ? "bottom-full mb-1.5"
                                  : "top-full mt-1.5"
                              } right-0 sm:left-0 z-50 min-w-[235px] py-1 bg-surface border border-border rounded-lg shadow-2xl text-xs font-medium`}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setIsOrganizeMenuOpen(false);
                                  onAutoOrganizeCurrentPage("original");
                                }}
                                className="w-full text-left px-3 py-1.5 hover:bg-surface-hover flex items-center gap-2 text-foreground transition-colors cursor-pointer"
                              >
                                <Sparkles className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                                <span>
                                  จัดตำแหน่งตามต้นฉบับ (หน้านี้)
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setIsOrganizeMenuOpen(false);
                                  onAutoOrganizeCurrentPage("readable");
                                }}
                                className="w-full text-left px-3 py-1.5 hover:bg-surface-hover flex items-center gap-2 text-foreground transition-colors cursor-pointer"
                              >
                                <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" />
                                <span>
                                  จัดระเบียบหน้านี้ (ตัวใหญ่อ่านง่าย)
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setIsOrganizeMenuOpen(false);
                                  onAutoOrganizeCurrentPage("xlarge");
                                }}
                                className="w-full text-left px-3 py-1.5 hover:bg-surface-hover flex items-center gap-2 text-foreground transition-colors cursor-pointer"
                              >
                                <Sparkles className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                                <span>ขยายตัวใหญ่พิเศษ (หน้านี้)</span>
                              </button>
                              <div className="my-1 border-t border-border/60" />
                              <button
                                type="button"
                                onClick={() => {
                                  setIsOrganizeMenuOpen(false);
                                  onAutoOrganizeAllPages("original");
                                }}
                                className="w-full text-left px-3 py-1.5 hover:bg-surface-hover flex items-center gap-2 text-foreground transition-colors cursor-pointer"
                              >
                                <Sparkles className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                                <span>
                                  จัดตำแหน่งตามต้นฉบับ (ทุกหน้า)
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setIsOrganizeMenuOpen(false);
                                  onAutoOrganizeAllPages("readable");
                                }}
                                className="w-full text-left px-3 py-1.5 hover:bg-surface-hover flex items-center gap-2 text-foreground transition-colors cursor-pointer"
                              >
                                <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" />
                                <span>
                                  จัดระเบียบทุกหน้า ({pages.length} หน้า)
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setIsOrganizeMenuOpen(false);
                                  onAutoOrganizeAllPages("xlarge");
                                }}
                                className="w-full text-left px-3 py-1.5 hover:bg-surface-hover flex items-center gap-2 text-foreground transition-colors cursor-pointer"
                              >
                                <Sparkles className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                                <span>ขยายตัวใหญ่พิเศษ (ทุกหน้า)</span>
                              </button>
                            </div>
                          )}
                        </div>

                        <div
                          ref={bwContrastMenuRef}
                          className="relative inline-flex items-center rounded-lg border border-border/80 bg-background/90 shadow-xs shrink-0"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setIsBwContrastMenuOpen(false);
                              onApplyBwContrastCurrentPage("black_on_white");
                            }}
                            disabled={operationBusy}
                            aria-label="ปรับข้อความขาว-ดำให้อ่านง่าย"
                            title="ปรับหน้านี้เป็นโหมด ดำ-ขาว (ตัวดำ ขอบขาวหนา) ให้อ่านง่ายบนพื้นหลังมืด/เทา"
                            className="inline-flex h-7 sm:h-7.5 items-center gap-1 hover:bg-surface-hover active:bg-surface-active px-2 text-xs font-semibold text-foreground transition-all duration-150 cursor-pointer select-none rounded-l-lg disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Contrast
                              className="h-3 w-3 text-foreground shrink-0"
                              aria-hidden="true"
                            />
                            <span className="hidden xl:inline">
                              ขาว-ดำ
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setIsOrganizeMenuOpen(false);
                              setIsBwContrastMenuOpen((prev) => !prev);
                            }}
                            disabled={operationBusy}
                            aria-label="ตัวเลือกโหมดสีขาว-ดำ"
                            title="เลือกโหมดสี ขาว-ดำ / ดำ-ขาว สำหรับหน้านี้หรือทุกหน้า"
                            className="inline-flex h-7 sm:h-7.5 items-center px-1 border-l border-border/60 hover:bg-surface-hover active:bg-surface-active text-foreground transition-all duration-150 cursor-pointer rounded-r-lg disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <ChevronDown className="h-3 w-3 shrink-0" />
                          </button>
                          {isBwContrastMenuOpen && (
                            <div
                              role="menu"
                              aria-label="เมนูตัวเลือกโหมดสีขาว-ดำ"
                              className={`absolute ${
                                toolbarPosition === "bottom"
                                  ? "bottom-full mb-1.5"
                                  : "top-full mt-1.5"
                              } right-0 sm:left-0 z-50 min-w-[240px] py-1.5 bg-surface border border-border rounded-lg shadow-2xl text-xs font-medium`}
                            >
                              <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted">
                                หน้านี้ (หน้า {currentPage + 1})
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setIsBwContrastMenuOpen(false);
                                  onApplyBwContrastCurrentPage("black_on_white");
                                }}
                                className="w-full text-left px-3 py-1.5 hover:bg-surface-hover flex items-center gap-2 text-foreground transition-colors cursor-pointer"
                              >
                                <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-black text-white border border-white text-[9px] font-bold shrink-0">
                                  ก
                                </span>
                                <span>ดำ-ขาว (ตัวดำ ขอบขาวหนา)</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setIsBwContrastMenuOpen(false);
                                  onApplyBwContrastCurrentPage("white_on_black");
                                }}
                                className="w-full text-left px-3 py-1.5 hover:bg-surface-hover flex items-center gap-2 text-foreground transition-colors cursor-pointer"
                              >
                                <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-white text-black border border-black text-[9px] font-bold shrink-0">
                                  ก
                                </span>
                                <span>ขาว-ดำ (ตัวขาว ขอบดำหนา)</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setIsBwContrastMenuOpen(false);
                                  onApplyBwContrastCurrentPage("auto");
                                }}
                                className="w-full text-left px-3 py-1.5 hover:bg-surface-hover flex items-center gap-2 text-foreground transition-colors cursor-pointer"
                              >
                                <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" />
                                <span>
                                  ออโต้ ขาว-ดำ (แยกตามพื้นหลัง)
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setIsBwContrastMenuOpen(false);
                                  onApplyBwContrastCurrentPage("pure_black");
                                }}
                                className="w-full text-left px-3 py-1.5 hover:bg-surface-hover flex items-center gap-2 text-foreground transition-colors cursor-pointer"
                              >
                                <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-zinc-900 text-white text-[9px] font-bold shrink-0">
                                  ก
                                </span>
                                <span>ดำล้วน (ไม่มีขอบขาว)</span>
                              </button>

                              <div className="my-1 border-t border-border/60" />
                              <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted">
                                ทุกหน้าในเล่ม ({pages.length} หน้า)
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setIsBwContrastMenuOpen(false);
                                  onApplyBwContrastAllPages("black_on_white");
                                }}
                                className="w-full text-left px-3 py-1.5 hover:bg-surface-hover flex items-center gap-2 text-foreground transition-colors cursor-pointer"
                              >
                                <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-black text-white border border-white text-[9px] font-bold shrink-0">
                                  ก
                                </span>
                                <span>
                                  ดำ-ขาว ทุกหน้า (ตัวดำ ขอบขาวหนา)
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setIsBwContrastMenuOpen(false);
                                  onApplyBwContrastAllPages("white_on_black");
                                }}
                                className="w-full text-left px-3 py-1.5 hover:bg-surface-hover flex items-center gap-2 text-foreground transition-colors cursor-pointer"
                              >
                                <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-white text-black border border-black text-[9px] font-bold shrink-0">
                                  ก
                                </span>
                                <span>
                                  ขาว-ดำ ทุกหน้า (ตัวขาว ขอบดำหนา)
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setIsBwContrastMenuOpen(false);
                                  onApplyBwContrastAllPages("auto");
                                }}
                                className="w-full text-left px-3 py-1.5 hover:bg-surface-hover flex items-center gap-2 text-foreground transition-colors cursor-pointer"
                              >
                                <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" />
                                <span>ออโต้ ขาว-ดำ ทุกหน้า</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </>
                    )}
                </div>
              )}
            </CleaningToolbar>
            {(() => {
              const activeFailure = activePage?.url ? pageTranslationFailures?.[activePage.url] : undefined;
              if (!activeFailure) return null;
              return (
                <div
                  role="alert"
                  data-testid="page-translation-failure-bar"
                  className="w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg border border-red-500/40 bg-red-500/15 text-xs backdrop-blur-md shadow-md animate-in fade-in"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-red-400 font-semibold shrink-0">
                      ❌ แปลหน้านี้ไม่สำเร็จ{activeFailure.code ? ` (${activeFailure.code})` : ""}
                    </span>
                    <span className="text-muted text-[11px] truncate">
                      {activeFailure.message}
                    </span>
                    {activeFailure.cropOutcome && (
                      <span
                        data-testid="page-failure-crop-outcome"
                        className="text-red-400 font-mono text-[10px] bg-red-950/40 px-1 py-0.5 rounded border border-red-500/30 shrink-0"
                      >
                        {activeFailure.cropOutcome}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={onOpenDiagnostics}
                      className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-500 text-white font-medium text-xs transition-colors cursor-pointer shadow-sm"
                    >
                      ดูสาเหตุและแก้ไข
                    </button>
                    <button
                      type="button"
                      onClick={() => void onTranslateCurrentPage?.()}
                      className="px-2 py-1 rounded bg-surface-hover hover:bg-surface-active text-foreground text-xs transition-colors cursor-pointer border border-surface-hover"
                    >
                      ลองใหม่
                    </button>
                  </div>
                </div>
              );
            })()}
            {batchFailures.length > 0 && (
              <div className="w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg border border-red-500/40 bg-red-500/15 text-xs backdrop-blur-md shadow-md animate-in fade-in">
                <div className="flex items-center gap-2">
                  <span className="text-red-400 font-semibold">
                    ❌ แปลไม่สำเร็จ {batchFailures.length} หน้า
                  </span>
                  <span className="text-muted text-[11px] hidden sm:inline">
                    (หน้า{" "}
                    {batchFailures
                      .map((f) => f.pageIndex + 1)
                      .join(", ")}
                    )
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onOpenDiagnostics}
                    className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-500 text-white font-medium text-xs transition-colors cursor-pointer shadow-sm"
                  >
                    ดูสาเหตุและแก้ไข
                  </button>
                  <button
                    type="button"
                    onClick={onRetryFailedPages}
                    className="px-2 py-1 rounded bg-surface-hover hover:bg-surface-active text-foreground text-xs transition-colors cursor-pointer border border-surface-hover"
                  >
                    ลองใหม่
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
