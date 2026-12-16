"use client";

import type { CSSProperties, ReactElement } from "react";
import { CompareSlider } from "@/components/workspace/CompareSlider";
import type { PageCleaningResult } from "@/hooks/useCleaning";
import type { WorkspaceLayer } from "@/components/cleaning/CleaningToolbar";
import {
  BrokenPageFallback,
  PageCleaningMaskOverlay,
} from "./PageViewerOverlays";

export interface PageViewerSplitStageProps {
  currentPage: number;
  currentPageItem: { url: string; name: string } | undefined;
  workspaceLayer: WorkspaceLayer;
  activeComparisonMode: "side-by-side" | "slider";
  onSelectComparisonMode: (mode: "side-by-side" | "slider") => void;
  currentCleaningResult: PageCleaningResult | null | undefined;
  cleaningResultsByPage: Map<string, PageCleaningResult>;
  translatedImagesMap?: Map<string, string>;
  brokenPages: Set<string>;
  naturalDimensions: { width: number; height: number } | null;
  stageStyle: CSSProperties;
  zoomScale: number;
  isTransitionActive: boolean;
  onRemovePage: (index: number) => void;
  onImageError: (url: string) => void;
  onImageLoaded: (url: string, width: number, height: number) => void;
}

export function PageViewerSplitStage({
  currentPage,
  currentPageItem,
  workspaceLayer,
  activeComparisonMode,
  onSelectComparisonMode,
  currentCleaningResult,
  cleaningResultsByPage,
  translatedImagesMap,
  brokenPages,
  naturalDimensions,
  stageStyle,
  zoomScale,
  isTransitionActive,
  onRemovePage,
  onImageError,
  onImageLoaded,
}: PageViewerSplitStageProps): ReactElement {
  return (
    <div className="relative w-full h-full flex flex-col items-center justify-center overflow-hidden z-10">
      {/* Comparison Mode Switcher Header */}
      <div className="absolute top-2 left-1/2 -translate-x-1/2 z-40 flex items-center gap-1 bg-black/80 px-2 py-1 rounded-full border border-border/60 shadow-lg backdrop-blur-md">
        <button
          type="button"
          onClick={() => onSelectComparisonMode("side-by-side")}
          data-testid="compare-mode-side-by-side-btn"
          className={`px-2.5 py-0.5 text-xs font-medium rounded-full transition-all cursor-pointer ${
            activeComparisonMode === "side-by-side"
              ? "bg-primary text-white shadow-sm"
              : "text-muted hover:text-white"
          }`}
          title="แสดงภาพต้นฉบับและภาพแปลคู่กันสองฝั่ง"
        >
          เทียบสองฝั่ง
        </button>
        <button
          type="button"
          onClick={() => onSelectComparisonMode("slider")}
          data-testid="compare-mode-slider-btn"
          className={`px-2.5 py-0.5 text-xs font-medium rounded-full transition-all cursor-pointer ${
            activeComparisonMode === "slider"
              ? "bg-primary text-white shadow-sm"
              : "text-muted hover:text-white"
          }`}
          title="แสดงตัวเลื่อนสไลด์เปรียบเทียบม่านก่อน-หลัง"
        >
          ตัวเลื่อนม่าน (Slider)
        </button>
      </div>

      {activeComparisonMode === "slider" && currentPageItem ? (
        <CompareSlider
          originalUrl={currentPageItem.url}
          translatedUrl={
            workspaceLayer === "original"
              ? currentPageItem.url
              : translatedImagesMap?.get(currentPageItem.url) ??
                currentCleaningResult?.cleanUrl ??
                cleaningResultsByPage.get(currentPageItem.url)?.cleanUrl ??
                currentPageItem.url
          }
          originalAlt={`ต้นฉบับ: ${currentPageItem.name}`}
          translatedAlt={
            workspaceLayer === "clean"
              ? `ภาพคลีนแล้ว: ${currentPageItem.name}`
              : `หน้าแปลแล้ว: ${currentPageItem.name}`
          }
          naturalDimensions={naturalDimensions}
          stageStyle={stageStyle}
          zoomScale={zoomScale}
        />
      ) : (
        <div className="relative w-full h-full flex flex-row items-center justify-center gap-3 p-2 overflow-hidden">
          {/* Left Column: Original Raw Artwork */}
          <div
            data-testid="split-view-original-pane"
            className="relative flex-1 h-full flex items-center justify-center border-r border-border/60 overflow-hidden bg-background/40 rounded-xl"
          >
            <div className="absolute top-2 left-2 z-30 bg-black/75 text-neutral-200 border border-neutral-700/60 px-2.5 py-0.5 rounded-md text-[11px] font-semibold tracking-wide shadow-md pointer-events-none">
              ต้นฉบับ (Original)
            </div>
            {currentPageItem && (
              <div
                className="absolute top-0 left-0 inline-flex shrink-0 justify-center items-center select-none"
                style={{
                  width: naturalDimensions ? `${naturalDimensions.width}px` : "100%",
                  height: naturalDimensions ? `${naturalDimensions.height}px` : "100%",
                  opacity: naturalDimensions ? 1 : 0,
                  ...stageStyle,
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={currentPageItem.url}
                  alt={`ต้นฉบับ: ${currentPageItem.name}`}
                  draggable={false}
                  decoding="async"
                  className="max-w-none max-h-none object-contain drop-shadow-sm select-none block pointer-events-none"
                  style={{
                    width: "100%",
                    height: "100%",
                    userSelect: "none",
                    WebkitUserDrag: "none",
                  } as CSSProperties}
                />
              </div>
            )}
          </div>

          {/* Right Column: Translated & Cleaned Artwork */}
          <div
            data-testid="split-view-translated-pane"
            className={`relative flex-1 h-full flex items-center justify-center overflow-hidden bg-background/40 rounded-xl ${
              workspaceLayer === "translated" ? "" : "hide-translation"
            }`}
          >
            <div className="absolute top-2 left-2 z-30 bg-primary/85 text-white border border-primary/50 px-2.5 py-0.5 rounded-md text-[11px] font-semibold tracking-wide shadow-md pointer-events-none">
              หน้าแปลแล้ว (Translated)
            </div>
            <div
              key={currentPage}
              id="pageContainer"
              onDragStart={(e) => e.preventDefault()}
              className={`absolute top-0 left-0 inline-flex shrink-0 justify-center items-center select-none ${
                isTransitionActive ? "transition-transform duration-150 ease-out" : ""
              }`}
              style={{
                width: naturalDimensions ? `${naturalDimensions.width}px` : "100%",
                height: naturalDimensions ? `${naturalDimensions.height}px` : "100%",
                opacity: naturalDimensions ? 1 : 0,
                transition: isTransitionActive ? undefined : "none",
                ...stageStyle,
              }}
            >
              {currentPageItem && brokenPages.has(currentPageItem.url) ? (
                <BrokenPageFallback
                  pageName={currentPageItem.name}
                  onRemove={() => onRemovePage(currentPage)}
                />
              ) : currentPageItem ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={
                      workspaceLayer === "original"
                        ? currentPageItem.url
                        : currentCleaningResult?.cleanUrl ??
                          cleaningResultsByPage.get(currentPageItem.url)?.cleanUrl ??
                          translatedImagesMap?.get(currentPageItem.url) ??
                          currentPageItem.url
                    }
                    alt={`หน้าแปลแล้ว: ${currentPageItem.name}`}
                    title={currentPageItem.name}
                    draggable={false}
                    decoding="async"
                    onDragStart={(e) => e.preventDefault()}
                    onLoad={(e) => {
                      const img = e.currentTarget;
                      if (img.naturalWidth && img.naturalHeight && currentPageItem) {
                        onImageLoaded(currentPageItem.url, img.naturalWidth, img.naturalHeight);
                      }
                    }}
                    onError={() => onImageError(currentPageItem.url)}
                    className="max-w-none max-h-none object-contain drop-shadow-sm select-none block pointer-events-none"
                    style={{
                      width: "100%",
                      height: "100%",
                      userSelect: "none",
                      WebkitUserDrag: "none",
                    } as CSSProperties}
                  />
                </>
              ) : null}
              {workspaceLayer === "mask" && currentCleaningResult && (
                <PageCleaningMaskOverlay cleaningResult={currentCleaningResult} />
              )}
            </div>
            {/* Dedicated Chrome Overlay Layer inside split translated pane */}
            <div
              data-overlay-chrome-layer="true"
              className="pointer-events-none absolute inset-0 z-40 overflow-visible"
            />
          </div>
        </div>
      )}
    </div>
  );
}
