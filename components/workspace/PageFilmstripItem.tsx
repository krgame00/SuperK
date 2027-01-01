"use client";

import type { DragEvent, ReactElement } from "react";
import { AlertCircle, ArrowDown, ArrowUp, Check, Circle, Copy, Sparkles, Trash2 } from "lucide-react";
import type {
  PageTranslationFailure,
  PageTranslationSuccess,
} from "@/hooks/useTranslation";
import type { PageDuplicateInfo } from "@/lib/workspace/duplicateImageDetector";
import {
  PAGE_READINESS_META,
  type PageReadinessInfo,
} from "@/lib/workspace/pageReadiness";

export type PageFilmstripLayout = "bottom" | "left-rail" | "responsive";

export interface WorkspacePageItem {
  url: string;
  name: string;
}

export interface PageFilmstripItemProps {
  page: WorkspacePageItem;
  index: number;
  totalPages: number;
  isSelected: boolean;
  thumbnailSrc: string;
  layout: PageFilmstripLayout;
  isDraggingThis: boolean;
  dropIndicator: "before" | "after" | null;
  isVerticalDrag: boolean;
  readiness?: PageReadinessInfo;
  showTranslatedFallback: boolean;
  translationSuccess?: PageTranslationSuccess;
  translationFailure?: PageTranslationFailure;
  duplicateInfo?: PageDuplicateInfo;
  onSelect: (index: number) => void;
  onDelete: (index: number) => void;
  onMovePage?: (fromIndex: number, toIndex: number) => void;
  onDragStart: (index: number, event: DragEvent<HTMLButtonElement>) => void;
  onDragOver: (index: number, event: DragEvent<HTMLButtonElement>) => void;
  onDragLeave: () => void;
  onDrop: (index: number, event: DragEvent<HTMLButtonElement>) => void;
  onDragEnd: () => void;
}

export function PageFilmstripItem({
  page,
  index,
  totalPages,
  isSelected,
  thumbnailSrc,
  layout,
  isDraggingThis,
  dropIndicator,
  isVerticalDrag,
  readiness,
  showTranslatedFallback,
  translationSuccess,
  translationFailure,
  duplicateInfo,
  onSelect,
  onDelete,
  onMovePage,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
}: PageFilmstripItemProps): ReactElement {
  const dropIndicatorClass =
    dropIndicator === "before"
      ? isVerticalDrag
        ? "before:absolute before:-top-1 before:inset-x-1 before:z-20 before:h-0.5 before:rounded-full before:bg-primary"
        : "before:absolute before:-left-1.5 before:inset-y-1 before:z-20 before:w-0.5 before:rounded-full before:bg-primary"
      : dropIndicator === "after"
        ? isVerticalDrag
          ? "after:absolute after:-bottom-1 after:inset-x-1 after:z-20 after:h-0.5 after:rounded-full after:bg-primary"
          : "after:absolute after:-right-1.5 after:inset-y-1 after:z-20 after:w-0.5 after:rounded-full after:bg-primary"
        : "";

  const wrapperLayoutClass =
    layout === "left-rail"
      ? "w-full gap-0.5"
      : layout === "responsive"
        ? "gap-1 lg:w-full lg:gap-0.5"
        : "gap-1";

  const buttonLayoutClass =
    layout === "left-rail"
      ? "w-full"
      : layout === "responsive"
        ? "min-w-[48px] sm:min-w-[56px] lg:w-full lg:min-w-0"
        : "min-w-[48px] sm:min-w-[56px]";

  const imageLayoutClass =
    layout === "left-rail"
      ? "h-[92px] w-full"
      : layout === "responsive"
        ? "h-14 w-auto sm:h-[72px] lg:h-[92px] lg:w-full"
        : "h-14 w-auto sm:h-[72px]";

  const readinessMeta = readiness ? PAGE_READINESS_META[readiness.status] : null;

  return (
    <div
      className={`group relative flex flex-col items-center flex-shrink-0 ${wrapperLayoutClass} ${dropIndicatorClass}`}
    >
      <button
        type="button"
        draggable
        data-page-index={index}
        aria-label={`หน้า ${index + 1} จาก ${totalPages}: ${page.name}${isSelected ? ", หน้าที่เลือกอยู่" : ""}`}
        aria-current={isSelected ? "page" : undefined}
        onFocus={(e) => {
          if (typeof e.currentTarget.scrollIntoView === "function") {
            e.currentTarget.scrollIntoView({
              behavior: "smooth",
              inline: "nearest",
              block: "nearest",
            });
          }
        }}
        onDragStart={(e) => onDragStart(index, e)}
        onDragOver={(e) => onDragOver(index, e)}
        onDragLeave={onDragLeave}
        onDrop={(e) => onDrop(index, e)}
        onDragEnd={onDragEnd}
        onClick={() => onSelect(index)}
        className={`relative flex-shrink-0 cursor-grab overflow-hidden rounded-lg border transition-all duration-150 active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 focus-visible:ring-offset-background motion-reduce:transition-none ${buttonLayoutClass} ${
          isSelected
            ? "border-primary ring-2 ring-primary ring-offset-1 ring-offset-background opacity-100"
            : "border-border opacity-80 hover:opacity-100 hover:border-muted"
        } ${isDraggingThis ? "scale-95 opacity-30" : ""}`}
        title={`${page.name} (หน้า ${index + 1}/${totalPages}) · ลากเพื่อสลับหน้า`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={thumbnailSrc}
          alt={`หน้า ${index + 1}: ${page.name}`}
          loading="lazy"
          decoding="async"
          className={`pointer-events-none block object-cover ${imageLayoutClass}`}
        />

        {isSelected && (
          <span
            className="absolute top-1 left-1 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-primary-content"
            aria-hidden="true"
          >
            <Check className="h-3 w-3 stroke-[3]" />
          </span>
        )}

        {readiness && readinessMeta && !translationFailure && (
          <span
            data-testid={`page-readiness-badge-${index}`}
            data-readiness-status={readiness.status}
            className={`absolute top-1 ${isSelected ? "right-1" : "left-1"} flex h-4 w-4 items-center justify-center rounded-full ${readinessMeta.badgeClassName}`}
            title={`${readiness.label} · ${readiness.pendingSummary}`}
            aria-label={`หน้า ${index + 1}: ${readiness.label}`}
          >
            {readiness.status === "ready" && (
              <Check className="h-2.5 w-2.5 stroke-[3]" aria-hidden="true" />
            )}
            {readiness.status === "cleaned_pending_review" && (
              <AlertCircle className="h-2.5 w-2.5 stroke-[2.5]" aria-hidden="true" />
            )}
            {readiness.status === "translated_uncleaned" && (
              <Sparkles className="h-2.5 w-2.5 stroke-[2.5]" aria-hidden="true" />
            )}
            {readiness.status === "untranslated" && (
              <Circle className="h-2 w-2 stroke-[2.5]" aria-hidden="true" />
            )}
          </span>
        )}

        {showTranslatedFallback && translationSuccess && !translationFailure && (
          <span
            data-testid={`page-translated-badge-${index}`}
            className={`absolute top-1 ${isSelected ? "right-1" : "left-1"} flex h-4 w-4 items-center justify-center rounded-full bg-emerald-600 text-white`}
            title={`แปลแล้ว (${translationSuccess.ladderStep || "full"}${translationSuccess.model ? ` · ${translationSuccess.model}` : ""})`}
            aria-label={`หน้า ${index + 1} แปลแล้ว`}
          >
            <Check className="h-3 w-3 stroke-[3]" />
          </span>
        )}

        {translationFailure && (
          <span
            data-testid={`page-failure-badge-${index}`}
            className="absolute top-1 right-1 flex h-4 w-4 items-center justify-center rounded-full bg-red-600 text-white font-bold text-xs"
            title={`แปลหน้านี้ไม่สำเร็จ (${translationFailure.code || "ERROR"}): ${translationFailure.message}`}
            aria-label={`การแปลหน้า ${index + 1} ล้มเหลว`}
          >
            !
          </span>
        )}

        {duplicateInfo && (
          <span
            data-testid={`page-duplicate-badge-${index}`}
            className={`absolute bottom-5 left-0.5 flex items-center gap-0.5 rounded px-1 py-0.25 text-xs font-bold ${duplicateInfo.hasTranslationDrift ? "bg-red-600 text-white" : "bg-amber-500 text-black"}`}
            title={
              duplicateInfo.hasTranslationDrift
                ? `ภาพซ้ำกับหน้า ${duplicateInfo.peerPageNumbers.join(", ")} (คำแปลเริ่มต่างกัน)`
                : `ภาพซ้ำกับหน้า ${duplicateInfo.peerPageNumbers.join(", ")}${duplicateInfo.policy === "shared" ? " · ใช้คำแปลร่วมกัน" : duplicateInfo.policy === "independent" ? " · แยกแปลอิสระ" : ""}`
            }
            aria-label={`หน้า ${index + 1} ภาพซ้ำกับหน้า ${duplicateInfo.peerPageNumbers.join(", ")}`}
          >
            <Copy className="h-2.5 w-2.5" aria-hidden="true" />
            <span>ซ้ำ</span>
          </span>
        )}

        <span
          className={`absolute inset-x-0 bottom-0 py-0.5 px-1 text-center text-xs font-semibold tracking-wider tabular-nums ${
            isSelected
              ? "bg-primary text-primary-content font-bold"
              : "bg-black/85 text-foreground border-t border-black/50 group-hover:text-white"
          }`}
        >
          {index + 1}
        </span>
      </button>

      <div className="flex min-h-6 w-full items-center justify-center gap-0.5">
        {onMovePage && totalPages > 1 && (
          <>
            <button
              type="button"
              disabled={index === 0}
              data-testid={`page-move-prev-${index}`}
              aria-label={`ย้ายหน้า ${index + 1} ขึ้น`}
              onClick={(e) => {
                e.stopPropagation();
                onMovePage(index, index - 1);
              }}
              className="inline-flex min-h-6 min-w-6 items-center justify-center rounded text-muted opacity-0 [@media(hover:none)]:opacity-100 transition-opacity duration-150 hover:bg-surface-hover hover:text-foreground disabled:opacity-20 disabled:cursor-not-allowed group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary motion-reduce:transition-none cursor-pointer"
              title={`ย้ายหน้า ${index + 1} ขึ้น`}
            >
              <ArrowUp className="h-3 w-3" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={index >= totalPages - 1}
              data-testid={`page-move-next-${index}`}
              aria-label={`ย้ายหน้า ${index + 1} ลง`}
              onClick={(e) => {
                e.stopPropagation();
                onMovePage(index, index + 1);
              }}
              className="inline-flex min-h-6 min-w-6 items-center justify-center rounded text-muted opacity-0 [@media(hover:none)]:opacity-100 transition-opacity duration-150 hover:bg-surface-hover hover:text-foreground disabled:opacity-20 disabled:cursor-not-allowed group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary motion-reduce:transition-none cursor-pointer"
              title={`ย้ายหน้า ${index + 1} ลง`}
            >
              <ArrowDown className="h-3 w-3" aria-hidden="true" />
            </button>
          </>
        )}
        <button
          type="button"
          data-testid={`page-delete-btn-${index}`}
          aria-label={`ลบหน้า ${index + 1}: ${page.name}`}
          onClick={(e) => {
            e.stopPropagation();
            onDelete(index);
          }}
          className="inline-flex min-h-6 min-w-6 items-center justify-center gap-0.5 rounded px-1.5 text-xs font-medium text-muted opacity-0 [@media(hover:none)]:opacity-100 transition-opacity duration-150 hover:bg-red-600/20 hover:text-red-400 group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-red-400 motion-reduce:transition-none cursor-pointer"
          title={`ลบหน้า ${index + 1}`}
        >
          <Trash2 className="h-2.5 w-2.5" aria-hidden="true" />
          <span>ลบ</span>
        </button>
      </div>
    </div>
  );
}
