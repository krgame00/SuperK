"use client";

import type { ReactElement } from "react";
import { AlertTriangle, Trash2 } from "lucide-react";
import { MaskLegend } from "@/components/cleaning/MaskLegend";
import type { PageCleaningResult } from "@/hooks/useCleaning";
import type { PixelRect } from "@/lib/cleaning/types";

export interface BrokenPageFallbackProps {
  pageName: string;
  onRemove: () => void;
}

export function BrokenPageFallback({
  pageName,
  onRemove,
}: BrokenPageFallbackProps): ReactElement {
  return (
    <div className="flex flex-col items-center justify-center p-8 bg-surface/40 border border-red-500/30 rounded-xl text-center gap-3 my-8">
      <div className="inline-flex items-center gap-2 text-red-400 font-medium text-base">
        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>รูปภาพนี้เสีย หรือโหลดไม่สมบูรณ์ ({pageName})</span>
      </div>
      <p className="text-muted text-xs max-w-sm">
        รูปนี้อาจมาจากไฟล์ทอร์เรนต์ที่โหลดไม่ครบ 100% ทำให้ไม่สามารถแสดงผลได้
      </p>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`ลบรูปภาพที่เสียออก: ${pageName}`}
        className="inline-flex items-center gap-1.5 bg-red-500/20 text-red-400 hover:bg-red-500/30 px-4 py-2 rounded-md text-sm font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
      >
        <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>ลบรูปพังนี้ออก</span>
      </button>
    </div>
  );
}

export interface PageCleaningMaskOverlayProps {
  cleaningResult: PageCleaningResult;
}

export function PageCleaningMaskOverlay({
  cleaningResult,
}: PageCleaningMaskOverlayProps): ReactElement {
  const maskLayers = [
    {
      url: cleaningResult.maskUrl,
      color: "rgba(255, 55, 80, .58)",
      label: "Eligible cleaning mask",
    },
    {
      url: cleaningResult.reviewMaskUrl,
      color: "rgba(255, 190, 40, .58)",
      label: "Review mask",
    },
    {
      url: cleaningResult.protectedMaskUrl,
      color: "rgba(45, 145, 255, .58)",
      label: "Protected mask",
    },
  ];

  return (
    <>
      {maskLayers.map((maskLayer) => (
        <span
          key={maskLayer.label}
          role="img"
          aria-label={maskLayer.label}
          className="pointer-events-none absolute inset-0 mix-blend-screen"
          style={{
            backgroundColor: maskLayer.color,
            maskImage: `url(${maskLayer.url})`,
            WebkitMaskImage: `url(${maskLayer.url})`,
            maskPosition: "center",
            WebkitMaskPosition: "center",
            maskRepeat: "no-repeat",
            WebkitMaskRepeat: "no-repeat",
            maskSize: "100% 100%",
            WebkitMaskSize: "100% 100%",
          }}
        />
      ))}
      <MaskLegend regions={cleaningResult.regions} />
    </>
  );
}

export interface CandidateHighlightBoxProps {
  id: string;
  rect: PixelRect;
}

export function CandidateHighlightBox({
  id,
  rect,
}: CandidateHighlightBoxProps): ReactElement {
  return (
    <div
      data-testid="candidate-highlight-box"
      className="absolute pointer-events-none rounded-lg border-2 border-amber-400 bg-amber-400/25 ring-4 ring-amber-400/40 animate-pulse z-50 transition-all duration-200"
      style={{
        left: `${rect.x}px`,
        top: `${rect.y}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
      }}
    >
      <span className="absolute -top-6 left-0 px-1.5 py-0.5 rounded bg-amber-500 text-black font-bold text-[10px] shadow whitespace-nowrap">
        จุดตรวจ #{id}
      </span>
    </div>
  );
}
