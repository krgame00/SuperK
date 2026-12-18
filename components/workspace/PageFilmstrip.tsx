"use client";

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ReactElement,
  type WheelEvent,
} from "react";
import { AlertCircle, Check, ChevronDown, ChevronUp, Circle, ClipboardCheck, Copy, Sparkles, Trash2, Upload } from "lucide-react";
import { generateThumbnail } from "@/lib/thumbnail";
import type {
  PageTranslationFailure,
  PageTranslationSuccess,
} from "@/hooks/useTranslation";
import type { PageDuplicateInfo } from "@/lib/workspace/duplicateImageDetector";
import {
  PAGE_READINESS_META,
  type BookReadinessSummary,
} from "@/lib/workspace/pageReadiness";

export interface WorkspacePageItem {
  url: string;
  name: string;
}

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
  const [dragPosition, setDragPosition] = useState<"left" | "right" | null>(
    null,
  );
  // Downscaled thumbnails (~160px) instead of decoding full-res multi-MB
  // pages for 72px strip items — the big memory sink for long books.
  const [thumbnailSrcs, setThumbnailSrcs] = useState<Map<string, string>>(
    () => new Map(),
  );
  const thumbnailSrcsRef = useRef(thumbnailSrcs);

  useEffect(() => {
    let cancelled = false;
    const activeUrls = new Set(pages.map((p) => p.url));
    let pruned = false;
    const initialMap = new Map(thumbnailSrcsRef.current);
    for (const url of initialMap.keys()) {
      if (!activeUrls.has(url)) {
        initialMap.delete(url);
        pruned = true;
      }
    }
    if (pruned) {
      thumbnailSrcsRef.current = initialMap;
      setThumbnailSrcs(initialMap);
    }
    const generate = async () => {
      for (const page of pages) {
        if (cancelled) return;
        if (thumbnailSrcsRef.current.has(page.url)) continue;
        // Resolves with the source URL on failure — graceful fallback.
        const thumb = await generateThumbnail(page.url);
        if (cancelled) return;
        const next = new Map(thumbnailSrcsRef.current);
        next.set(page.url, thumb);
        thumbnailSrcsRef.current = next;
        setThumbnailSrcs(next);
      }
    };
    void generate();
    return () => {
      cancelled = true;
    };
  }, [pages]);

  const handleThumbnailWheel = (event: WheelEvent<HTMLDivElement>): void => {
    if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;

    const container = event.currentTarget;
    const maxScrollLeft = Math.max(
      0,
      container.scrollWidth - container.clientWidth,
    );
    const nextScrollLeft = Math.min(
      maxScrollLeft,
      Math.max(0, container.scrollLeft + event.deltaY),
    );

    if (nextScrollLeft !== container.scrollLeft) {
      event.preventDefault();
      container.scrollLeft = nextScrollLeft;
    }
  };

  if (pages.length === 0) return null;

  return (
    <nav
      role="region"
      aria-label="รายการหน้ามังงะและเครื่องมือจัดการหน้า"
      className={`fixed right-0 bottom-0 left-0 z-30 flex min-w-0 flex-col items-center border-t border-surface-hover/80 bg-background/95 backdrop-blur-md transition-all duration-200 ease-out ${
        isFocusMode
          ? "translate-y-[150%] opacity-0 pointer-events-none"
          : isCollapsed
            ? "translate-y-[calc(100%_-_2.25rem)]"
            : "translate-y-0"
      }`}
    >
      <div className="flex h-9 w-full shrink-0 items-center justify-between border-b border-border/50 px-3 sm:px-4">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-medium text-muted">
            หน้า {currentPage + 1} / {pages.length}
          </span>
          {readinessSummary && readinessSummary.totalPages > 0 && (
            <button
              type="button"
              data-testid="filmstrip-readiness-summary"
              onClick={onOpenReadinessModal}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                readinessSummary.counts.ready === readinessSummary.totalPages
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                  : "border-sky-500/40 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25"
              }`}
              title={`พร้อมส่งออก ${readinessSummary.counts.ready}/${readinessSummary.totalPages} หน้า · กดดูสรุปทั้งเล่ม`}
            >
              <ClipboardCheck className="h-3 w-3" aria-hidden="true" />
              <span>
                พร้อม {readinessSummary.counts.ready}/{readinessSummary.totalPages}
              </span>
            </button>
          )}
          {duplicateInfoByIndex && Object.keys(duplicateInfoByIndex).length > 0 && (
            <button
              type="button"
              data-testid="filmstrip-duplicate-summary"
              onClick={onOpenDuplicateModal}
              className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300 transition-colors hover:bg-amber-500/25"
              title="พบภาพซ้ำในเล่ม — กดเพื่อจัดการ"
            >
              <Copy className="h-3 w-3" aria-hidden="true" />
              <span>
                ภาพซ้ำ {Object.values(duplicateInfoByIndex).filter((d) => !d.isCanonical).length} หน้า
              </span>
            </button>
          )}
        </div>
        <button
          type="button"
          aria-expanded={!isCollapsed}
          aria-controls="page-filmstrip"
          aria-label={isCollapsed ? `แสดงหน้าตัวอย่าง ทั้งหมด ${pages.length} หน้า` : "ซ่อนแถบหน้าตัวอย่าง"}
          onClick={onToggleCollapse}
          className="flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          title={isCollapsed ? "Show Thumbnails" : "Hide Thumbnails"}
        >
          {isCollapsed ? (
            <>
              <ChevronUp className="h-3.5 w-3.5 text-muted" />
              <span>แสดงหน้าตัวอย่าง</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5 text-muted" />
              <span>ซ่อนหน้าตัวอย่าง</span>
            </>
          )}
        </button>
      </div>

      <div
        id="page-filmstrip"
        ref={thumbnailContainerRef}
        onWheel={handleThumbnailWheel}
        className="flex h-20 w-full max-w-full min-w-0 touch-pan-x items-center gap-3 overflow-x-auto overscroll-x-contain px-4 sm:h-22 [scrollbar-width:thin]"
      >
        {pages.map((page, i) => {
          const isSelected = i === currentPage;
          return (
            <div
              key={i}
              className={`group relative flex-shrink-0 ${
                dragOverIndex === i && dragIndex !== i
                  ? dragPosition === "left"
                    ? "before:absolute before:-left-1.5 before:inset-y-1 before:z-20 before:w-0.5 before:rounded-full before:bg-primary"
                    : "after:absolute after:-right-1.5 after:inset-y-1 after:z-20 after:w-0.5 after:rounded-full after:bg-primary"
                  : ""
              }`}
            >
              <button
                type="button"
                draggable
                data-page-index={i}
                aria-label={`หน้า ${i + 1} จาก ${pages.length}: ${page.name}${isSelected ? ", หน้าที่เลือกอยู่" : ""}`}
                aria-current={isSelected ? "page" : undefined}
                onFocus={(e) => {
                  e.currentTarget.scrollIntoView({
                    behavior: "smooth",
                    inline: "nearest",
                    block: "nearest",
                  });
                }}
                onDragStart={(e) => {
                  setDragIndex(i);
                  e.dataTransfer.effectAllowed = "move";
                  e.stopPropagation();
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDragOverIndex(i);
                  const rect = e.currentTarget.getBoundingClientRect();
                  setDragPosition(
                    e.clientX - rect.left > rect.width / 2 ? "right" : "left",
                  );
                }}
                onDragLeave={() => {
                  setDragOverIndex(null);
                  setDragPosition(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (dragIndex !== null) {
                    const targetIndex = dragPosition === "right" ? i + 1 : i;

                    if (dragIndex !== targetIndex && dragIndex !== targetIndex - 1) {
                      const updated = [...pages];
                      const [moved] = updated.splice(dragIndex, 1);
                      const finalIndex =
                        dragIndex < targetIndex ? targetIndex - 1 : targetIndex;
                      updated.splice(finalIndex, 0, moved);
                      onReorderPages(updated);
                      if (currentPage === dragIndex) {
                        onSelectPage(finalIndex);
                      } else if (
                        dragIndex < currentPage &&
                        finalIndex >= currentPage
                      ) {
                        onSelectPage(currentPage - 1);
                      } else if (
                        dragIndex > currentPage &&
                        finalIndex <= currentPage
                      ) {
                        onSelectPage(currentPage + 1);
                      }
                    }
                  }
                  setDragIndex(null);
                  setDragOverIndex(null);
                  setDragPosition(null);
                }}
                onDragEnd={() => {
                  setDragIndex(null);
                  setDragOverIndex(null);
                  setDragPosition(null);
                }}
                onClick={() => {
                  onSelectPage(i);
                }}
                className={`relative flex-shrink-0 min-w-[48px] sm:min-w-[56px] cursor-grab overflow-hidden rounded-lg border transition-all duration-150 active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-reduce:transition-none ${
                  isSelected
                    ? "border-primary ring-2 ring-primary ring-offset-2 ring-offset-background shadow-md opacity-100"
                    : "border-border opacity-80 hover:opacity-100 hover:border-muted"
                } ${dragIndex === i ? "scale-90 opacity-30" : ""}`}
                title={`${page.name} (หน้า ${i + 1}/${pages.length}) — ลากเพื่อสลับหน้า`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={thumbnailSrcs.get(page.url) ?? page.url}
                  alt={`หน้า ${i + 1}: ${page.name}`}
                  loading="lazy"
                  decoding="async"
                  className="pointer-events-none h-14 w-auto object-cover sm:h-[72px]"
                />

                {/* Selected Checkmark Badge (Non-color reliant state) */}
                {isSelected && (
                  <span
                    className="absolute top-1 left-1 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-primary-content shadow-xs"
                    aria-hidden="true"
                  >
                    <Check className="h-3 w-3 stroke-[3]" />
                  </span>
                )}

                {/* Per-page Readiness Status Badge (4-level derived status) */}
                {readinessSummary?.byIndex[i] && !pageTranslationFailures?.[page.url] && (() => {
                  const readiness = readinessSummary.byIndex[i];
                  const meta = PAGE_READINESS_META[readiness.status];
                  return (
                    <span
                      data-testid={`page-readiness-badge-${i}`}
                      data-readiness-status={readiness.status}
                      className={`absolute top-1 ${isSelected ? "right-1" : "left-1"} flex h-4 w-4 items-center justify-center rounded-full shadow-xs ${meta.badgeClassName}`}
                      title={`${readiness.label} — ${readiness.pendingSummary}`}
                      aria-label={`หน้า ${i + 1}: ${readiness.label}`}
                    >
                      {readiness.status === "ready" && <Check className="h-2.5 w-2.5 stroke-[3]" aria-hidden="true" />}
                      {readiness.status === "cleaned_pending_review" && <AlertCircle className="h-2.5 w-2.5 stroke-[2.5]" aria-hidden="true" />}
                      {readiness.status === "translated_uncleaned" && <Sparkles className="h-2.5 w-2.5 stroke-[2.5]" aria-hidden="true" />}
                      {readiness.status === "untranslated" && <Circle className="h-2 w-2 stroke-[2.5]" aria-hidden="true" />}
                    </span>
                  );
                })()}

                {/* Translated Badge (per-page status, checklist P2-3). Kept when readinessSummary is not passed. */}
                {!readinessSummary &&
                  pageTranslationSuccesses?.[page.url] &&
                  !pageTranslationFailures?.[page.url] && (
                    <span
                      data-testid={`page-translated-badge-${i}`}
                      className={`absolute top-1 ${isSelected ? "right-1" : "left-1"} flex h-4 w-4 items-center justify-center rounded-full bg-emerald-600 text-white shadow-xs`}
                      title={`แปลแล้ว (${pageTranslationSuccesses[page.url].ladderStep || "full"}${pageTranslationSuccesses[page.url].model ? ` · ${pageTranslationSuccesses[page.url].model}` : ""})`}
                      aria-label={`หน้า ${i + 1} แปลแล้ว`}
                    >
                      <Check className="h-3 w-3 stroke-[3]" />
                    </span>
                  )}

                {/* Translation Failure Badge */}
                {pageTranslationFailures?.[page.url] && (
                  <span
                    data-testid={`page-failure-badge-${i}`}
                    className="absolute top-1 right-1 flex h-4 w-4 items-center justify-center rounded-full bg-red-600 text-white shadow-xs font-bold text-[10px]"
                    title={`แปลหน้านี้ไม่สำเร็จ (${pageTranslationFailures[page.url].code || "ERROR"}): ${pageTranslationFailures[page.url].message}`}
                    aria-label={`การแปลหน้า ${i + 1} ล้มเหลว`}
                  >
                    !
                  </span>
                )}

                {/* Duplicate Image Badge (visible immediately on thumbnail strip) */}
                {duplicateInfoByIndex?.[i] && (
                  <span
                    data-testid={`page-duplicate-badge-${i}`}
                    className={`absolute bottom-5 left-0.5 flex items-center gap-0.5 rounded px-1 py-0.25 text-[9px] font-bold shadow-xs ${duplicateInfoByIndex[i].hasTranslationDrift ? "bg-red-600 text-white" : "bg-amber-500 text-black"}`}
                    title={
                      duplicateInfoByIndex[i].hasTranslationDrift
                        ? `ภาพซ้ำกับหน้า ${duplicateInfoByIndex[i].peerPageNumbers.join(", ")} (คำแปลเริ่มต่างกัน)`
                        : `ภาพซ้ำกับหน้า ${duplicateInfoByIndex[i].peerPageNumbers.join(", ")}${duplicateInfoByIndex[i].policy === "shared" ? " · ใช้คำแปลร่วมกัน" : duplicateInfoByIndex[i].policy === "independent" ? " · แยกแปลอิสระ" : ""}`
                    }
                    aria-label={`หน้า ${i + 1} ภาพซ้ำกับหน้า ${duplicateInfoByIndex[i].peerPageNumbers.join(", ")}`}
                  >
                    <Copy className="h-2.5 w-2.5" aria-hidden="true" />
                    <span>ซ้ำ</span>
                  </span>
                )}

                {/* High-Contrast Page Number Caption */}
                <span
                  className={`absolute inset-x-0 bottom-0 py-0.5 px-1 text-center text-xs font-semibold tracking-wider ${
                    isSelected
                      ? "bg-primary text-primary-content font-bold"
                      : "bg-black/85 text-foreground border-t border-black/50 group-hover:text-white"
                  }`}
                >
                  {i + 1}
                </span>
              </button>

              {/* Remove Page Button */}
              <button
                type="button"
                aria-label={`ลบหน้า ${i + 1}: ${page.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onDeletePage(i);
                }}
                className="absolute -top-1.5 -right-1.5 z-10 flex h-6 w-6 items-center justify-center rounded-full border-2 border-background bg-red-600 text-white opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white motion-reduce:transition-none shadow-sm"
                title="Remove image"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
          );
        })}

        {/* Add more pages button */}
        <label
          className="flex h-15 min-w-[52px] flex-shrink-0 cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-border border-dashed bg-surface/50 text-foreground transition-colors duration-150 hover:border-primary hover:text-primary focus-within:ring-2 focus-within:ring-primary focus-within:ring-offset-2"
          title="Add more pages"
          aria-label="เพิ่มรูปภาพมังงะ"
        >
          <Upload className="mb-0.5 h-4 w-4 text-muted" aria-hidden="true" />
          <span className="text-[10px] font-medium">Add</span>
          <input
            type="file"
            multiple
            accept="image/*,.zip,.cbz,.pdf"
            className="sr-only"
            aria-label="เลือกไฟล์มังงะเพื่อเพิ่ม"
            onChange={onAddImages}
          />
        </label>

        {/* Clear All button */}
        {pages.length > 1 && (
          <button
            type="button"
            onClick={() => {
              if (confirm("ลบรูปภาพทั้งหมดใช่ไหม?")) {
                onClearAll();
              }
            }}
            aria-label="ลบรูปภาพมังงะทั้งหมดในโปรเจกต์"
            className="flex h-15 min-w-[52px] flex-shrink-0 cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-border border-dashed bg-surface/50 text-muted transition-colors duration-150 hover:border-red-500/80 hover:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2"
            title="ลบรูปทั้งหมด"
          >
            <Trash2 className="mb-0.5 h-4 w-4" aria-hidden="true" />
            <span className="text-[10px] font-medium">Clear</span>
          </button>
        )}
      </div>
    </nav>
  );
}
