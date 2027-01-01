"use client";

import {
  useRef,
  useEffect,
  useState,
  useCallback,
  type ReactElement,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PageZoomToolbar } from "@/components/workspace/PageZoomToolbar";
import { usePageZoom } from "@/hooks/usePageZoom";
import { emitWorkspaceEvent, onWorkspaceEvent } from "@/lib/state/workspaceEventBus";
import type { PageCleaningResult } from "@/hooks/useCleaning";
import type { WorkspaceLayer } from "@/components/cleaning/CleaningToolbar";
import type { TranslatedBubble, OverlayTextStyle } from "@/lib/translationOverlay";
import type { PixelRect } from "@/lib/cleaning/types";
import { VirtualPageItem } from "./PageViewerVirtualItem";
import {
  BrokenPageFallback,
  CandidateHighlightBox,
  PageCleaningMaskOverlay,
} from "./PageViewerOverlays";
import { PageViewerSplitStage } from "./PageViewerSplitStage";

export interface PageViewerProps {
  pages: { url: string; name: string }[];
  currentPage: number;
  viewLayout: "single" | "scroll";
  workspaceLayer: WorkspaceLayer;
  currentCleaningResult: PageCleaningResult | null | undefined;
  cleaningResultsByPage: Map<string, PageCleaningResult>;
  translatedImagesMap?: Map<string, string>;
  brokenPages: Set<string>;
  onPageChange: (index: number | ((prev: number) => number)) => void;
  onViewLayoutChange: (layout: "single" | "scroll") => void;
  onRemovePage: (index: number) => void;
  onImageError: (url: string) => void;
  isFocusMode?: boolean;
  onToggleFocusMode?: () => void;
  isFilmstripVisible?: boolean;
  hasInspectorOpen?: boolean;
  hasDockedRightPane?: boolean;
  isSplitView?: boolean;
  comparisonMode?: "side-by-side" | "slider";
  onComparisonModeChange?: (mode: "side-by-side" | "slider") => void;
  getBubblesForPage?: (pageUrl: string) => TranslatedBubble[];
  textStyleRef?: React.MutableRefObject<OverlayTextStyle>;
  targetLang?: string;
}

export function PageViewer({
  pages,
  currentPage,
  viewLayout,
  workspaceLayer,
  currentCleaningResult,
  cleaningResultsByPage,
  translatedImagesMap,
  brokenPages,
  onPageChange,
  onViewLayoutChange,
  onRemovePage,
  onImageError,
  isFocusMode = false,
  onToggleFocusMode,
  isFilmstripVisible = false,
  hasInspectorOpen = false,
  hasDockedRightPane = false,
  isSplitView = false,
  comparisonMode: comparisonModeProp,
  onComparisonModeChange,
  getBubblesForPage,
  textStyleRef,
  targetLang = "th",
}: PageViewerProps): ReactElement | null {
  const [localComparisonMode, setLocalComparisonMode] = useState<"side-by-side" | "slider">("side-by-side");
  const activeComparisonMode = comparisonModeProp ?? localComparisonMode;

  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const prevViewLayoutRef = useRef(viewLayout);
  const [naturalDimensionsMap, setNaturalDimensionsMap] = useState<Record<string, { width: number; height: number }>>({});

  // eslint-disable-next-line react-hooks/incompatible-library -- useVirtualizer (TanStack Virtual) cannot be memoized by the React Compiler; it is used as-is intentionally and its output is consumed read-only.
  const virtualizer = useVirtualizer({
    count: pages.length,
    getScrollElement: () => listRef.current,
    enabled: viewLayout === "scroll",
    estimateSize: () => 1000,
    overscan: 2,
    paddingStart: 24,
    paddingEnd: 80,
    initialRect: { width: 800, height: 1000 },
    observeElementRect: (instance, cb) => {
      const element = instance.scrollElement;
      if (!element) return;
      const handler = () => {
        const rect = element.getBoundingClientRect();
        const width = Math.round(rect.width) || element.offsetWidth || 800;
        const height = Math.round(rect.height) || element.offsetHeight || 1000;
        cb({ width, height });
      };
      handler();
      if (typeof ResizeObserver !== "undefined") {
        const observer = new ResizeObserver(handler);
        observer.observe(element);
        return () => observer.disconnect();
      }
    },
  });

  const currentPageItem = pages[currentPage];
  const naturalDimensions = currentPageItem ? naturalDimensionsMap[currentPageItem.url] ?? null : null;

  const [hasSettled, setHasSettled] = useState(false);

  // Suppress transform transitions on initial load, page change, or while natural dimensions are settling
  useEffect(() => {
    setHasSettled(false);
    const timer = setTimeout(() => {
      setHasSettled(true);
    }, 120);
    return () => clearTimeout(timer);
  }, [currentPage, naturalDimensions?.width, naturalDimensions?.height]);

  // Preload natural dimensions in a sliding window around currentPage (currentPage ± 2)
  // so navigating adjacent pages is instantaneous without forcing browser to decode dozens of images at once.
  useEffect(() => {
    if (typeof window === "undefined" || !pages.length) return;

    const windowStart = Math.max(0, currentPage - 2);
    const windowEnd = Math.min(pages.length - 1, currentPage + 2);
    const windowPages = pages.slice(windowStart, windowEnd + 1);

    const activePreloaders: HTMLImageElement[] = [];

    windowPages.forEach((page) => {
      if (naturalDimensionsMap[page.url]) return;
      const preloader = new Image();
      preloader.decoding = "async";
      const onPreload = () => {
        if (preloader.naturalWidth && preloader.naturalHeight) {
          setNaturalDimensionsMap((prev) => {
            if (prev[page.url]) return prev;
            return {
              ...prev,
              [page.url]: {
                width: preloader.naturalWidth,
                height: preloader.naturalHeight,
              },
            };
          });
        }
      };
      if (preloader.complete) {
        onPreload();
      } else {
        preloader.onload = onPreload;
      }
      preloader.src = page.url;
      activePreloaders.push(preloader);
    });

    return () => {
      activePreloaders.forEach((img) => {
        img.onload = null;
      });
    };
  }, [pages, currentPage, naturalDimensionsMap]);

  const zoom = usePageZoom({
    currentPage,
    workspaceLayer,
    viewLayout,
    containerRef: viewportRef,
    imageNaturalWidth: naturalDimensions?.width,
    imageNaturalHeight: naturalDimensions?.height,
    isSplitView: isSplitView && activeComparisonMode === "side-by-side",
  });

  const hasPages = pages.length > 0;
  const { handleWheel: handleZoomWheel } = zoom;
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || !hasPages || viewLayout === "scroll") return;
    const listener = (event: WheelEvent) => {
      handleZoomWheel(event);
    };
    el.addEventListener("wheel", listener, { passive: false });
    return () => el.removeEventListener("wheel", listener);
  }, [viewLayout, hasPages, handleZoomWheel]);

  const isTransitionActive = Boolean(
    naturalDimensions &&
    hasSettled &&
    !zoom.isPanning &&
    !zoom.isInertiaActive &&
    !zoom.isWheelActive
  );

  // Remeasure virtualizer items when scrollZoomMode changes
  useEffect(() => {
    if (viewLayout === "scroll") {
      virtualizer.measure();
    }
  }, [zoom.scrollZoomMode, viewLayout, virtualizer]);

  // Notify translation overlay engine to re-attach whenever split view, comparison mode, or page changes
  useEffect(() => {
    const timer = setTimeout(() => {
      emitWorkspaceEvent("superk:request-overlay-refresh");
    }, 40);
    return () => clearTimeout(timer);
  }, [isSplitView, activeComparisonMode, currentPage]);

  // Auto-scroll to current page when switching from single to scroll mode
  useEffect(() => {
    if (prevViewLayoutRef.current !== "scroll" && viewLayout === "scroll" && currentPage > 0) {
      virtualizer.scrollToIndex(currentPage, { align: "start" });
    }
    prevViewLayoutRef.current = viewLayout;
  }, [viewLayout, currentPage, virtualizer]);

  const [highlightedRegion, setHighlightedRegion] = useState<{
    id: string;
    rect: PixelRect;
    pageIndex: number;
  } | null>(null);

  useEffect(() => {
    setHighlightedRegion(null);
  }, [currentPage, viewLayout, isFocusMode]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubFocus = onWorkspaceEvent("superk:focus-candidate-region", (detail) => {
      if (!detail?.rect) return;
      const { id, rect } = detail;
      setHighlightedRegion({ id, rect, pageIndex: currentPage });

      if (viewLayout === "scroll") {
        const el = document.getElementById(`spage-${currentPage}`);
        el?.scrollIntoView({ behavior: "smooth", block: "center" });
      } else if (zoom.scale > zoom.fitScale + 0.05) {
        // Only pan/focus when already zoomed in; keep full page visible when in fit-to-page view.
        const cx = rect.x + rect.width / 2;
        const cy = rect.y + rect.height / 2;
        zoom.zoomTo(zoom.scale, { x: cx, y: cy });
      }

      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        setHighlightedRegion(null);
      }, 4000);
    });

    return () => {
      unsubFocus();
      if (timer) clearTimeout(timer);
    };
  }, [viewLayout, currentPage, zoom]);

  const [remnantPanelState, setRemnantPanelState] = useState<{ open: boolean; side: "left" | "right" }>({
    open: false,
    side: "right",
  });

  useEffect(() => {
    return onWorkspaceEvent("superk:remnant-state", (detail) => {
      if (detail) {
        setRemnantPanelState(detail);
      }
    });
  }, []);

  const handleImageLoaded = useCallback((url: string, width: number, height: number) => {
    setNaturalDimensionsMap((prev) => ({
      ...prev,
      [url]: { width, height },
    }));
  }, []);

  const handleSelectComparisonMode = useCallback(
    (mode: "side-by-side" | "slider") => {
      setLocalComparisonMode(mode);
      onComparisonModeChange?.(mode);
    },
    [onComparisonModeChange],
  );

  if (pages.length === 0) return null;

  const handleTouchStart = (e: React.TouchEvent) => {
    if (zoom.scale > zoom.fitScale + 0.05) return;
    touchStartXRef.current = e.touches[0].clientX;
    touchStartYRef.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (zoom.scale > zoom.fitScale + 0.05) return;
    if (touchStartXRef.current === null || touchStartYRef.current === null) return;
    const diffX = touchStartXRef.current - e.changedTouches[0].clientX;
    const diffY = touchStartYRef.current - e.changedTouches[0].clientY;

    if (Math.abs(diffX) > 40 && Math.abs(diffX) > Math.abs(diffY) * 1.2) {
      if (diffX > 0 && currentPage < pages.length - 1) {
        onPageChange((prev) => prev + 1);
      } else if (diffX < 0 && currentPage > 0) {
        onPageChange((prev) => prev - 1);
      }
    }
    touchStartXRef.current = null;
    touchStartYRef.current = null;
  };

  const effectiveRemnantDock = hasDockedRightPane ? null : remnantPanelState.open ? remnantPanelState.side : null;

  return (
    <div
      data-remnant-dock-reserve={effectiveRemnantDock ?? "none"}
      className={`relative w-full flex-1 h-full min-h-0 overflow-hidden transition-[padding] duration-150 ${
        viewLayout === "scroll" ? "flex flex-col items-stretch justify-start" : "flex justify-center items-center"
      } ${
        effectiveRemnantDock === "right"
          ? "lg:pr-[356px]"
          : effectiveRemnantDock === "left"
            ? "lg:pl-[356px]"
            : ""
      }`}
    >
      {viewLayout === "scroll" ? (
        <div
          ref={listRef}
          role="region"
          aria-label="พื้นที่เลื่อนอ่านมังงะ"
          tabIndex={0}
          className="relative w-full h-full min-h-0 overflow-auto scroll-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-inset"
        >
          <div
            className={`relative mx-auto ${
              zoom.scrollZoomMode === "actual-size"
                ? "w-full max-w-none px-4 flex flex-col items-center"
                : "w-full max-w-3xl sm:max-w-4xl lg:max-w-5xl"
            }`}
            style={{ height: `${virtualizer.getTotalSize()}px` }}
          >
            {virtualizer.getVirtualItems().map((virtualItem) => {
              const idx = virtualItem.index;
              const p = pages[idx];
              const pageBubbles = getBubblesForPage?.(p.url) ?? [];
              const cachedTranslated = translatedImagesMap?.get(p.url);
              return (
                <div
                  key={virtualItem.key}
                  data-index={virtualItem.index}
                  ref={virtualizer.measureElement}
                  className="absolute top-0 left-0 w-full flex justify-center"
                  style={{
                    transform: `translateY(${virtualItem.start}px)`,
                  }}
                >
                  <VirtualPageItem
                    page={p}
                    index={idx}
                    totalPages={pages.length}
                    bubbles={pageBubbles}
                    cleanedSrc={cleaningResultsByPage.get(p.url)?.cleanUrl ?? p.url}
                    cachedTranslated={cachedTranslated}
                    workspaceLayer={workspaceLayer}
                    scrollZoomMode={zoom.scrollZoomMode}
                    textStyleRef={textStyleRef}
                    targetLang={targetLang}
                    onPageChange={onPageChange}
                    onViewLayoutChange={onViewLayoutChange}
                  />
                </div>
              );
            })}
          </div>

          {/* Floating Zoom Toolbar in Scroll Mode */}
          <PageZoomToolbar
            viewLayout={viewLayout}
            scale={zoom.scale}
            displayPercentage={zoom.displayPercentage}
            isFit={zoom.isFit}
            scrollZoomMode={zoom.scrollZoomMode}
            onZoomIn={zoom.zoomIn}
            onZoomOut={zoom.zoomOut}
            onZoomTo={zoom.zoomTo}
            onResetToFit={zoom.resetToFit}
            onToggleScrollZoomMode={zoom.toggleScrollZoomMode}
            isFocusMode={isFocusMode}
            onToggleFocusMode={onToggleFocusMode}
            avoidBottomChrome={isFilmstripVisible}
          />
        </div>
      ) : (
        <div
          ref={viewportRef}
          onPointerDown={zoom.handlePointerDown}
          onPointerMove={zoom.handlePointerMove}
          onPointerUp={zoom.handlePointerUp}
          onPointerCancel={zoom.handlePointerCancel}
          onDoubleClick={zoom.handleDoubleClick}
          onDragStart={(e) => e.preventDefault()}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className={`relative w-full h-full flex justify-center items-center overflow-hidden select-none ${
            zoom.isPanning
              ? "cursor-grabbing"
              : zoom.isSpacePressed
                ? "cursor-grab"
                : zoom.scale > zoom.fitScale + 0.05
                  ? "cursor-grab"
                  : "cursor-default"
          } ${
            workspaceLayer === "translated" ? "" : "hide-translation"
          }`}
        >
          {/* Left Arrow Floating Button */}
          {currentPage > 0 && (
            <button
              type="button"
              onClick={() => onPageChange((prev) => prev - 1)}
              aria-label={`หน้าที่แล้ว (หน้า ${currentPage} จาก ${pages.length})`}
              className={`absolute top-1/2 -translate-y-1/2 flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full border border-border/80 bg-background/80 text-foreground/90 shadow-xl backdrop-blur-md transition-all duration-150 hover:bg-surface hover:text-white hover:scale-110 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background z-50 ${
                effectiveRemnantDock === "left"
                  ? "left-3 lg:left-[22.5rem] 2xl:left-[28rem]"
                  : isFocusMode
                    ? "left-3 sm:left-6"
                    : "left-3 sm:left-6 lg:left-20"
              }`}
              title="Previous Page (Left Arrow)"
            >
              <ChevronLeft className="w-5 h-5" aria-hidden="true" />
            </button>
          )}

          {/* Inner container that hugs the image tightly with zoom and pan transform */}
          {isSplitView ? (
            <PageViewerSplitStage
              currentPage={currentPage}
              currentPageItem={currentPageItem}
              workspaceLayer={workspaceLayer}
              activeComparisonMode={activeComparisonMode}
              onSelectComparisonMode={handleSelectComparisonMode}
              currentCleaningResult={currentCleaningResult}
              cleaningResultsByPage={cleaningResultsByPage}
              translatedImagesMap={translatedImagesMap}
              brokenPages={brokenPages}
              naturalDimensions={naturalDimensions}
              stageStyle={zoom.stageStyle}
              zoomScale={zoom.scale}
              isTransitionActive={isTransitionActive}
              onRemovePage={onRemovePage}
              onImageError={onImageError}
              onImageLoaded={handleImageLoaded}
            />
          ) : (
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
                ...zoom.stageStyle,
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
                          currentPageItem.url
                    }
                    alt={`หน้า ${currentPage + 1}: ${currentPageItem.name}`}
                    title={currentPageItem.name}
                    draggable={false}
                    decoding="async"
                    onDragStart={(e) => e.preventDefault()}
                    onLoad={(e) => {
                      const img = e.currentTarget;
                      if (img.naturalWidth && img.naturalHeight && currentPageItem) {
                        handleImageLoaded(currentPageItem.url, img.naturalWidth, img.naturalHeight);
                      }
                    }}
                    onError={() => onImageError(currentPageItem.url)}
                    className="max-w-none max-h-none object-contain drop-shadow-sm select-none block pointer-events-none"
                    style={{
                      width: "100%",
                      height: "100%",
                      userSelect: "none",
                      WebkitUserDrag: "none",
                    } as React.CSSProperties}
                  />
                </>
              ) : null}
              {workspaceLayer === "mask" && currentCleaningResult && (
                <PageCleaningMaskOverlay cleaningResult={currentCleaningResult} />
              )}
              {highlightedRegion && highlightedRegion.pageIndex === currentPage && (
                <CandidateHighlightBox
                  id={highlightedRegion.id}
                  rect={highlightedRegion.rect}
                />
              )}
            </div>
          )}

          <div
            id="overlayChromeLayer"
            data-overlay-chrome-layer="true"
            className="pointer-events-none absolute inset-0 z-40 overflow-visible"
          />

          {/* Right Arrow Floating Button */}
          {currentPage < pages.length - 1 && (
            <button
              type="button"
              onClick={() => onPageChange((prev) => prev + 1)}
              aria-label={`หน้าถัดไป (หน้า ${currentPage + 2} จาก ${pages.length})`}
              className={`absolute top-1/2 -translate-y-1/2 flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full border border-border/80 bg-background/80 text-foreground/90 shadow-xl backdrop-blur-md transition-all duration-150 hover:bg-surface hover:text-white hover:scale-110 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background z-50 ${
                hasDockedRightPane
                  ? hasInspectorOpen
                    ? "hidden lg:flex right-3 sm:right-6"
                    : "flex right-3 sm:right-6"
                  : hasInspectorOpen
                    ? "hidden 2xl:flex right-3 2xl:right-[22rem]"
                    : effectiveRemnantDock === "right"
                      ? "flex right-3 lg:right-[22.5rem] 2xl:right-[28rem]"
                      : "flex right-3 sm:right-6"
              }`}
              title="Next Page (Right Arrow)"
            >
              <ChevronRight className="w-5 h-5" aria-hidden="true" />
            </button>
          )}

          {/* Screen-reader text alternative for canvas-rendered translations (WCAG 1.1.1 / ACC-F06) */}
          {workspaceLayer === "translated" && currentPageItem && getBubblesForPage && (
            <div className="sr-only" aria-label={`คำแปลหน้า ${currentPage + 1}`}>
              {getBubblesForPage(currentPageItem.url).filter((b) => !b.deleted && (b.t || b.translated || b.translated_text)?.trim()).map((b, idx) => <p key={b.id || idx}>{b.t || b.translated || b.translated_text}</p>)}
            </div>
          )}

          {/* Floating Page Badge — small, pinned top-left so it never covers the artwork */}
          <div
            className="absolute top-2 left-2 bg-black/60 text-white/90 text-xs font-medium px-2 py-0.5 rounded-md pointer-events-none z-30 tabular-nums"
            aria-live="polite"
          >
            <span className="sr-only">หน้าปัจจุบัน: </span>
            {currentPage + 1} / {pages.length}
          </div>

          {/* Floating Zoom Toolbar in Single Mode */}
          <PageZoomToolbar
            viewLayout={viewLayout}
            scale={zoom.scale}
            displayPercentage={zoom.displayPercentage}
            isFit={zoom.isFit}
            scrollZoomMode={zoom.scrollZoomMode}
            disabled={brokenPages.has(currentPageItem?.url ?? "")}
            onZoomIn={zoom.zoomIn}
            onZoomOut={zoom.zoomOut}
            onZoomTo={zoom.zoomTo}
            onResetToFit={zoom.resetToFit}
            onToggleScrollZoomMode={zoom.toggleScrollZoomMode}
            isFocusMode={isFocusMode}
            onToggleFocusMode={onToggleFocusMode}
            avoidBottomChrome={isFilmstripVisible}
          />
        </div>
      )}
    </div>
  );
}
