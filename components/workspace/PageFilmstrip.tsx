"use client";

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type ReactElement,
} from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardCheck,
  Copy,
  Trash2,
  Upload,
} from "lucide-react";
import { useFilmstripVirtualization } from "@/hooks/useFilmstripVirtualization";
import type {
  PageTranslationFailure,
  PageTranslationSuccess,
} from "@/hooks/useTranslation";
import type { PageDuplicateInfo } from "@/lib/workspace/duplicateImageDetector";
import type { BookReadinessSummary } from "@/lib/workspace/pageReadiness";
import {
  PageFilmstripItem,
  type PageFilmstripLayout,
  type WorkspacePageItem,
} from "./PageFilmstripItem";

export type { PageFilmstripLayout, WorkspacePageItem };

export interface PageFilmstripProps {
  pages: WorkspacePageItem[];
  currentPage: number;
  onSelectPage: (index: number) => void;
  onDeletePage: (index: number) => void;
  onReorderPages: (pages: WorkspacePageItem[]) => void;
  onAddImages: (event: ChangeEvent<HTMLInputElement>) => void;
  onClearAll: () => void;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  isFocusMode?: boolean;
  /** "bottom" (default horizontal bar), "left-rail" (vertical desktop rail), or "responsive" (bottom <lg, left rail lg+). */
  layout?: PageFilmstripLayout;
  pageTranslationFailures?: Record<string, PageTranslationFailure>;
  pageTranslationSuccesses?: Record<string, PageTranslationSuccess>;
  duplicateInfoByIndex?: Record<number, PageDuplicateInfo>;
  onOpenDuplicateModal?: () => void;
  readinessSummary?: BookReadinessSummary;
  onOpenReadinessModal?: () => void;
}

export function PageFilmstrip({
  pages,
  currentPage,
  onSelectPage,
  onDeletePage,
  onReorderPages,
  onAddImages,
  onClearAll,
  isCollapsed,
  onToggleCollapse,
  isFocusMode = false,
  layout = "bottom",
  pageTranslationFailures,
  pageTranslationSuccesses,
  duplicateInfoByIndex,
  onOpenDuplicateModal,
  readinessSummary,
  onOpenReadinessModal,
}: PageFilmstripProps): ReactElement | null {
  const thumbnailContainerRef = useRef<HTMLDivElement>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [dragPosition, setDragPosition] = useState<"before" | "after" | null>(null);
  const [isVerticalDrag, setIsVerticalDrag] = useState(layout === "left-rail");

  const {
    isVertical,
    virtualItems,
    totalSize,
    measureElement,
    thumbnailSrcs,
  } = useFilmstripVirtualization({
    pages,
    currentPage,
    layout,
    isCollapsed,
    isFocusMode,
    scrollContainerRef: thumbnailContainerRef,
  });

  const isVerticalLayoutActive = (): boolean => {
    if (isVertical) return true;
    if (layout === "responsive" && typeof window !== "undefined") {
      const el = thumbnailContainerRef.current;
      if (el && window.getComputedStyle?.(el).flexDirection === "column") return true;
    }
    return false;
  };

  const hasPages = pages.length > 0;
  useEffect(() => {
    const container = thumbnailContainerRef.current;
    if (!hasPages || !container) return;
    const handleThumbnailWheel = (event: globalThis.WheelEvent): void => {
      const verticalNow =
        isVertical ||
        (layout === "responsive" &&
          typeof window !== "undefined" &&
          window.getComputedStyle?.(container).flexDirection === "column");
      if (verticalNow) return;
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;

      const maxScrollLeft = Math.max(0, container.scrollWidth - container.clientWidth);
      const nextScrollLeft = Math.min(
        maxScrollLeft,
        Math.max(0, container.scrollLeft + event.deltaY),
      );

      if (nextScrollLeft !== container.scrollLeft) {
        event.preventDefault();
        container.scrollLeft = nextScrollLeft;
      }
    };
    container.addEventListener("wheel", handleThumbnailWheel, { passive: false });
    return () => container.removeEventListener("wheel", handleThumbnailWheel);
  }, [hasPages, isVertical, layout]);

  const handleItemDragStart = (index: number, e: DragEvent<HTMLButtonElement>): void => {
    setDragIndex(index);
    setIsVerticalDrag(isVerticalLayoutActive());
    e.dataTransfer.effectAllowed = "move";
    e.stopPropagation();
  };

  const handleItemDragOver = (index: number, e: DragEvent<HTMLButtonElement>): void => {
    e.preventDefault();
    e.stopPropagation();
    const vertical = isVerticalLayoutActive();
    setIsVerticalDrag(vertical);
    setDragOverIndex(index);
    const rect = e.currentTarget.getBoundingClientRect();
    const isAfter = vertical
      ? e.clientY - rect.top > rect.height / 2
      : e.clientX - rect.left > rect.width / 2;
    setDragPosition(isAfter ? "after" : "before");
  };

  const handleItemDragLeave = (): void => {
    setDragOverIndex(null);
    setDragPosition(null);
  };

  const handleItemDrop = (index: number, e: DragEvent<HTMLButtonElement>): void => {
    e.preventDefault();
    e.stopPropagation();
    if (dragIndex !== null) {
      const targetIndex = dragPosition === "after" ? index + 1 : index;
      if (dragIndex !== targetIndex && dragIndex !== targetIndex - 1) {
        const updated = [...pages];
        const [moved] = updated.splice(dragIndex, 1);
        const finalIndex = dragIndex < targetIndex ? targetIndex - 1 : targetIndex;
        updated.splice(finalIndex, 0, moved);
        onReorderPages(updated);
        if (currentPage === dragIndex) {
          onSelectPage(finalIndex);
        } else if (dragIndex < currentPage && finalIndex >= currentPage) {
          onSelectPage(currentPage - 1);
        } else if (dragIndex > currentPage && finalIndex <= currentPage) {
          onSelectPage(currentPage + 1);
        }
      }
    }
    setDragIndex(null);
    setDragOverIndex(null);
    setDragPosition(null);
  };

  const handleItemDragEnd = (): void => {
    setDragIndex(null);
    setDragOverIndex(null);
    setDragPosition(null);
  };

  /** Single-pointer / keyboard alternative to drag-and-drop page reordering (WCAG 2.5.7 / ACC-F02). */
  const handleMovePage = (fromIndex: number, toIndex: number): void => {
    if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || toIndex >= pages.length) return;
    const updated = [...pages];
    const [moved] = updated.splice(fromIndex, 1);
    updated.splice(toIndex, 0, moved);
    onReorderPages(updated);
    if (currentPage === fromIndex) {
      onSelectPage(toIndex);
    } else if (fromIndex < currentPage && toIndex >= currentPage) {
      onSelectPage(currentPage - 1);
    } else if (fromIndex > currentPage && toIndex <= currentPage) {
      onSelectPage(currentPage + 1);
    }
  };

  if (pages.length === 0) return null;

  const isLeftRail = layout === "left-rail";
  const isResponsive = layout === "responsive";
  const duplicateCount = duplicateInfoByIndex
    ? Object.values(duplicateInfoByIndex).filter((d) => !d.isCanonical).length
    : 0;
  const hasDuplicates =
    Boolean(duplicateInfoByIndex) && Object.keys(duplicateInfoByIndex ?? {}).length > 0;

  const navClass = isLeftRail
    ? `relative z-20 flex h-full min-h-0 min-w-0 shrink-0 flex-col border-r border-border bg-background transition-[width,opacity] duration-150 ease-out ${
        isFocusMode
          ? "w-0 overflow-hidden border-r-0 opacity-0 pointer-events-none"
          : isCollapsed
            ? "w-10 items-center"
            : "w-[104px] items-stretch"
      }`
    : isResponsive
      ? `fixed right-0 bottom-0 left-0 z-30 flex min-w-0 flex-col items-center border-t border-border bg-background transition-all duration-150 ease-out lg:static lg:inset-auto lg:z-20 lg:h-full lg:min-h-0 lg:shrink-0 lg:border-t-0 lg:border-r lg:border-border lg:bg-background lg:translate-y-0 ${
          isFocusMode
            ? "translate-y-[150%] opacity-0 pointer-events-none lg:w-0 lg:overflow-hidden lg:border-r-0 lg:opacity-0 lg:pointer-events-none"
            : isCollapsed
              ? "translate-y-[calc(100%_-_2.25rem)] lg:w-10 lg:items-center"
              : "translate-y-0 lg:w-[104px] lg:items-stretch"
        }`
      : `fixed right-0 bottom-0 left-0 z-30 flex min-w-0 flex-col items-center border-t border-border bg-background transition-all duration-150 ease-out ${
          isFocusMode
            ? "translate-y-[150%] opacity-0 pointer-events-none"
            : isCollapsed
              ? "translate-y-[calc(100%_-_2.25rem)]"
              : "translate-y-0"
        }`;

  const headerClass = isLeftRail
    ? isCollapsed
      ? "flex h-full w-full shrink-0 flex-col items-center justify-start gap-2.5 bg-surface px-1 py-2.5"
      : "grid w-full shrink-0 grid-cols-[1fr_auto] items-center gap-x-1 gap-y-1.5 border-b border-border/80 bg-surface px-2 py-2"
    : isResponsive
      ? isCollapsed
        ? "flex h-9 w-full shrink-0 items-center gap-2 border-b border-border/60 px-3 sm:px-4 lg:h-full lg:flex-col lg:items-center lg:justify-start lg:gap-2.5 lg:border-b-0 lg:bg-surface lg:px-1 lg:py-2.5"
        : "flex h-9 w-full shrink-0 items-center gap-2 border-b border-border/60 px-3 sm:px-4 lg:grid lg:h-auto lg:grid-cols-[1fr_auto] lg:items-center lg:gap-x-1 lg:gap-y-1.5 lg:border-b lg:border-border/80 lg:bg-surface lg:px-2 lg:py-2"
      : "flex h-9 w-full shrink-0 items-center gap-2 border-b border-border/60 px-3 sm:px-4";

  const bodyWrapperClass = isLeftRail
    ? isCollapsed
      ? "hidden"
      : "flex flex-1 min-h-0 w-full flex-col items-stretch"
    : isResponsive
      ? isCollapsed
        ? "flex h-24 w-full min-w-0 items-center sm:h-28 lg:hidden"
        : "flex h-24 w-full min-w-0 items-center sm:h-28 lg:h-auto lg:flex-1 lg:min-h-0 lg:flex-col lg:items-stretch"
      : "flex h-24 w-full min-w-0 items-center sm:h-28";

  const scrollerClass = isLeftRail
    ? "flex flex-1 min-h-0 w-full max-w-full min-w-0 touch-pan-y flex-col items-stretch overflow-x-hidden overflow-y-auto overscroll-y-contain px-2 [scrollbar-width:thin]"
    : isResponsive
      ? "flex h-full flex-1 w-full max-w-full min-w-0 touch-pan-x items-center overflow-x-auto overscroll-x-contain [scrollbar-width:thin] lg:h-auto lg:min-h-0 lg:touch-pan-y lg:flex-col lg:items-stretch lg:overflow-x-hidden lg:overflow-y-auto lg:overscroll-y-contain lg:px-2"
      : "flex h-full flex-1 w-full max-w-full min-w-0 touch-pan-x items-center overflow-x-auto overscroll-x-contain [scrollbar-width:thin]";

  const actionsClass = isLeftRail
    ? "flex w-full shrink-0 flex-col gap-1 border-t border-border/80 bg-surface p-1.5"
    : isResponsive
      ? "flex shrink-0 items-center gap-2 border-l border-border/60 px-2.5 lg:w-full lg:flex-col lg:gap-1 lg:border-l-0 lg:border-t lg:border-border/80 lg:bg-surface lg:p-1.5"
      : "flex shrink-0 items-center gap-2 border-l border-border/60 px-2.5";

  return (
    <nav
      role="region"
      aria-label="รายการหน้ามังงะและเครื่องมือจัดการหน้า"
      data-filmstrip-layout={layout}
      data-collapsed={isCollapsed ? "true" : "false"}
      className={navClass}
    >
      <div className={headerClass}>
        <span
          className={`text-xs font-medium text-muted tabular-nums whitespace-nowrap ${
            isLeftRail
              ? isCollapsed
                ? "order-2 [writing-mode:vertical-rl]"
                : "order-1 font-semibold text-foreground"
              : isResponsive
                ? isCollapsed
                  ? "lg:order-2 lg:[writing-mode:vertical-rl]"
                  : "lg:order-1 lg:font-semibold lg:text-foreground"
                : ""
          }`}
        >
          <span className={isLeftRail ? "hidden" : isResponsive ? "lg:hidden" : ""}>
            หน้า{" "}
          </span>
          {currentPage + 1} / {pages.length}
        </span>

        {readinessSummary && readinessSummary.totalPages > 0 && (
          <button
            type="button"
            data-testid="filmstrip-readiness-summary"
            onClick={onOpenReadinessModal}
            className={`inline-flex min-h-6 items-center justify-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              readinessSummary.counts.ready === readinessSummary.totalPages
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                : "border-sky-500/40 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25"
            } ${
              isLeftRail
                ? isCollapsed
                  ? "order-3 mt-auto h-7 w-7 rounded-md p-0"
                  : "col-span-2 order-3 w-full rounded-md px-1.5"
                : isResponsive
                  ? isCollapsed
                    ? "lg:order-3 lg:mt-auto lg:h-7 lg:w-7 lg:rounded-md lg:p-0"
                    : "lg:col-span-2 lg:order-3 lg:w-full lg:rounded-md lg:px-1.5"
                  : ""
            }`}
            title={`พร้อมส่งออก ${readinessSummary.counts.ready}/${readinessSummary.totalPages} หน้า · กดดูสรุปทั้งเล่ม`}
          >
            <ClipboardCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span
              className={
                isCollapsed
                  ? isLeftRail
                    ? "sr-only"
                    : isResponsive
                      ? "lg:sr-only"
                      : ""
                  : ""
              }
            >
              พร้อม {readinessSummary.counts.ready}/{readinessSummary.totalPages}
            </span>
          </button>
        )}

        {hasDuplicates && (
          <button
            type="button"
            data-testid="filmstrip-duplicate-summary"
            onClick={onOpenDuplicateModal}
            className={`inline-flex min-h-6 items-center justify-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-300 transition-colors hover:bg-amber-500/25 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              isLeftRail
                ? isCollapsed
                  ? "order-4 h-7 w-7 rounded-md p-0"
                  : "col-span-2 order-4 w-full rounded-md px-1.5"
                : isResponsive
                  ? isCollapsed
                    ? "lg:order-4 lg:h-7 lg:w-7 lg:rounded-md lg:p-0"
                    : "lg:col-span-2 lg:order-4 lg:w-full lg:rounded-md lg:px-1.5"
                  : ""
            }`}
            title="พบภาพซ้ำในเล่ม · กดเพื่อจัดการ"
          >
            <Copy className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span
              className={
                isCollapsed
                  ? isLeftRail
                    ? "sr-only"
                    : isResponsive
                      ? "lg:sr-only"
                      : ""
                  : ""
              }
            >
              ภาพซ้ำ {duplicateCount}
              <span className={isLeftRail ? "hidden" : isResponsive ? "lg:hidden" : ""}>
                {" "}
                หน้า
              </span>
            </span>
          </button>
        )}

        <button
          type="button"
          aria-expanded={!isCollapsed}
          aria-controls="page-filmstrip"
          aria-label={
            isCollapsed
              ? `แสดงหน้าตัวอย่าง ทั้งหมด ${pages.length} หน้า`
              : "ซ่อนแถบหน้าตัวอย่าง"
          }
          onClick={onToggleCollapse}
          className={`flex items-center justify-center gap-1.5 rounded-lg text-xs font-medium text-muted transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer ${
            isLeftRail
              ? isCollapsed
                ? "order-1 h-7 w-7 px-0"
                : "order-2 h-6 w-6 px-0"
              : isResponsive
                ? isCollapsed
                  ? "ml-auto h-7 px-2.5 lg:ml-0 lg:order-1 lg:h-7 lg:w-7 lg:px-0"
                  : "ml-auto h-7 px-2.5 lg:ml-0 lg:order-2 lg:h-6 lg:w-6 lg:px-0"
                : "ml-auto h-7 px-2.5"
          }`}
          title={isCollapsed ? "แสดงรางหน้าตัวอย่าง" : "ซ่อนรางหน้าตัวอย่าง"}
        >
          {isLeftRail ? (
            isCollapsed ? (
              <ChevronRight className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
            ) : (
              <ChevronLeft className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
            )
          ) : isResponsive ? (
            isCollapsed ? (
              <>
                <ChevronUp className="h-3.5 w-3.5 text-muted lg:hidden" aria-hidden="true" />
                <ChevronRight className="hidden h-3.5 w-3.5 text-muted lg:block" aria-hidden="true" />
                <span className="lg:hidden">แสดงหน้าตัวอย่าง</span>
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5 text-muted lg:hidden" aria-hidden="true" />
                <ChevronLeft className="hidden h-3.5 w-3.5 text-muted lg:block" aria-hidden="true" />
                <span className="lg:hidden">ซ่อนหน้าตัวอย่าง</span>
              </>
            )
          ) : isCollapsed ? (
            <>
              <ChevronUp className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
              <span>แสดงหน้าตัวอย่าง</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
              <span>ซ่อนหน้าตัวอย่าง</span>
            </>
          )}
        </button>
      </div>

      <div className={bodyWrapperClass}>
        <div
          id="page-filmstrip"
          ref={thumbnailContainerRef}
          data-virtualized="true"
          className={scrollerClass}
        >
          <div
            data-testid="filmstrip-virtual-track"
            className={isVertical ? "relative w-full shrink-0" : "relative h-full shrink-0"}
            style={isVertical ? { height: `${totalSize}px` } : { width: `${totalSize}px` }}
          >
            {virtualItems.map((virtualItem) => {
              const i = virtualItem.index;
              const page = pages[i];
              if (!page) return null;
              return (
                <div
                  key={virtualItem.key}
                  data-index={i}
                  ref={measureElement}
                  style={
                    isVertical
                      ? {
                          position: "absolute",
                          top: 0,
                          left: 0,
                          width: "100%",
                          transform: `translateY(${virtualItem.start}px)`,
                        }
                      : {
                          position: "absolute",
                          top: 0,
                          left: 0,
                          height: "100%",
                          display: "flex",
                          alignItems: "center",
                          transform: `translateX(${virtualItem.start}px)`,
                        }
                  }
                >
                  <PageFilmstripItem
                    page={page}
                    index={i}
                    totalPages={pages.length}
                    isSelected={i === currentPage}
                    thumbnailSrc={thumbnailSrcs.get(page.url) ?? page.url}
                    layout={layout}
                    isDraggingThis={dragIndex === i}
                    dropIndicator={dragOverIndex === i && dragIndex !== i ? dragPosition : null}
                    isVerticalDrag={isVerticalDrag}
                    readiness={readinessSummary?.byIndex[i]}
                    showTranslatedFallback={!readinessSummary}
                    translationSuccess={pageTranslationSuccesses?.[page.url]}
                    translationFailure={pageTranslationFailures?.[page.url]}
                    duplicateInfo={duplicateInfoByIndex?.[i]}
                    onSelect={onSelectPage}
                    onDelete={onDeletePage}
                    onMovePage={handleMovePage}
                    onDragStart={handleItemDragStart}
                    onDragOver={handleItemDragOver}
                    onDragLeave={handleItemDragLeave}
                    onDrop={handleItemDrop}
                    onDragEnd={handleItemDragEnd}
                  />
                </div>
              );
            })}
          </div>
        </div>

        <div className={actionsClass}>
          <label
            className={`flex flex-shrink-0 cursor-pointer items-center justify-center rounded-lg text-foreground transition-colors duration-150 focus-within:ring-2 focus-within:ring-primary focus-within:ring-offset-1 ${
              isLeftRail
                ? "h-7 w-full flex-row gap-1 border border-border bg-background px-2 hover:border-primary hover:bg-surface-hover hover:text-primary-text"
                : isResponsive
                  ? "h-15 min-w-[52px] flex-col border-2 border-dashed border-border bg-surface/50 hover:border-primary hover:text-primary-text lg:h-7 lg:min-w-0 lg:w-full lg:flex-row lg:gap-1 lg:border lg:border-solid lg:bg-background lg:px-2 lg:hover:bg-surface-hover"
                  : "h-15 min-w-[52px] flex-col border-2 border-dashed border-border bg-surface/50 hover:border-primary hover:text-primary-text"
            }`}
            title="เพิ่มหน้ามังงะ"
            aria-label="เพิ่มรูปภาพมังงะ"
          >
            <Upload
              className={`h-3.5 w-3.5 text-muted ${isLeftRail ? "" : isResponsive ? "mb-0.5 lg:mb-0" : "mb-0.5"}`}
              aria-hidden="true"
            />
            <span className="text-xs font-medium">เพิ่ม</span>
            <input
              type="file"
              multiple
              accept="image/*,.zip,.cbz,.pdf"
              className="sr-only"
              aria-label="เลือกไฟล์มังงะเพื่อเพิ่ม"
              onChange={onAddImages}
            />
          </label>

          {pages.length > 1 && (
            <button
              type="button"
              onClick={() => {
                if (confirm("ลบรูปภาพทั้งหมดใช่ไหม?")) {
                  onClearAll();
                }
              }}
              aria-label="ลบรูปภาพมังงะทั้งหมดในโปรเจกต์"
              className={`flex flex-shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-1 ${
                isLeftRail
                  ? "h-6.5 w-full flex-row gap-1 bg-transparent px-2 text-red-400/90 hover:bg-red-500/10 hover:text-red-300"
                  : isResponsive
                    ? "h-15 min-w-[52px] flex-col border-2 border-dashed border-border bg-surface/50 text-muted hover:border-red-500/80 hover:text-red-400 lg:h-6.5 lg:min-w-0 lg:w-full lg:flex-row lg:gap-1 lg:border-0 lg:bg-transparent lg:px-2 lg:text-red-400/90 lg:hover:bg-red-500/10 lg:hover:text-red-300"
                    : "h-15 min-w-[52px] flex-col border-2 border-dashed border-border bg-surface/50 text-muted hover:border-red-500/80 hover:text-red-400"
              }`}
              title="ลบรูปทั้งหมด"
            >
              <Trash2
                className={`h-3.5 w-3.5 ${isLeftRail ? "" : isResponsive ? "mb-0.5 lg:mb-0" : "mb-0.5"}`}
                aria-hidden="true"
              />
              <span className="text-xs font-medium">ล้าง</span>
            </button>
          )}
        </div>
      </div>
    </nav>
  );
}
