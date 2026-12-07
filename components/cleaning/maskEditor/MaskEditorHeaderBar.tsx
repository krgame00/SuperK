"use client";

import type { Dispatch, ReactElement, RefObject, SetStateAction } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Paintbrush,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { CleaningRegion } from "@/lib/cleaning/types";

export interface MaskEditorHeaderBarProps {
  titleId: string;
  regions: CleaningRegion[];
  currentIndex: number;
  regionId: string;
  isSubmitting: boolean;
  zoom: number;
  closeRef: RefObject<HTMLButtonElement | null>;
  goToRegion: (index: number) => void;
  setRegionId: Dispatch<SetStateAction<string>>;
  setZoom: Dispatch<SetStateAction<number>>;
  resetZoom: () => void;
  closeAndRestoreFocus: () => void;
}

export function MaskEditorHeaderBar({
  titleId,
  regions,
  currentIndex,
  regionId,
  isSubmitting,
  zoom,
  closeRef,
  goToRegion,
  setRegionId,
  setZoom,
  resetZoom,
  closeAndRestoreFocus,
}: MaskEditorHeaderBarProps): ReactElement {
  return (
    <header className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-3 border-b border-border bg-surface px-2.5 py-1.5 sm:px-4 sm:py-2.5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/20 text-primary">
            <Paintbrush className="h-4 w-4" aria-hidden="true" />
          </span>
          <h2 id={titleId} className="text-sm font-semibold tracking-tight">
            แก้ Mask
          </h2>
        </div>

        {/* Region Stepper & Dropdown */}
        <div className="flex items-center gap-1 rounded-lg border border-border/80 bg-background/80 p-0.5">
          <button
            type="button"
            onClick={() => goToRegion(currentIndex > 0 ? currentIndex - 1 : regions.length - 1)}
            title="จุดก่อนหน้า"
            aria-label="จุดก่อนหน้า"
            disabled={isSubmitting || regions.length < 2}
            className="flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface hover:text-foreground active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="select-none px-2 text-xs font-semibold text-foreground">
            {currentIndex + 1} / {regions.length}
          </span>
          <button
            type="button"
            onClick={() => goToRegion(currentIndex < regions.length - 1 ? currentIndex + 1 : 0)}
            title="จุดถัดไป"
            aria-label="จุดถัดไป"
            disabled={isSubmitting || regions.length < 2}
            className="flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface hover:text-foreground active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <ChevronRight className="h-4 w-4" />
          </button>

          <select
            aria-label="จุดที่แก้ไข"
            disabled={isSubmitting}
            value={regionId}
            onChange={(event) => setRegionId(event.target.value)}
            className="h-7 rounded-md border-0 bg-transparent px-2 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
          >
            {regions.map((region, idx) => (
              <option key={region.id} value={region.id} className="bg-surface text-foreground">
                จุดที่ {idx + 1}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex items-center gap-2">
        {/* Quick Zoom Controls */}
        <div className="flex items-center gap-1 rounded-lg border border-border/80 bg-background/80 p-0.5">
          <button
            type="button"
            onClick={() => setZoom((prev) => Math.max(0.5, Number((prev - 0.25).toFixed(2))))}
            title="ซูมออก (-)"
            aria-label="ซูมออก"
            className="flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={resetZoom}
            title="คลิกเพื่อรีเซ็ตขนาดภาพ"
            className="px-2 text-xs font-semibold text-muted hover:text-foreground"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom((prev) => Math.min(4.0, Number((prev + 0.25).toFixed(2))))}
            title="ซูมเข้า (+)"
            aria-label="ซูมเข้า"
            className="flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={resetZoom}
            title="พอดีหน้าจอ (Fit Screen)"
            aria-label="พอดีหน้าจอ"
            className="flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          ref={closeRef}
          type="button"
          onClick={closeAndRestoreFocus}
          aria-label="ปิดแก้ Mask"
          title="ปิด (Esc)"
          className="flex h-8 w-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
