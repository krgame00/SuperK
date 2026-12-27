"use client";

import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { Eraser, Loader2, RotateCcw, Sparkles } from "lucide-react";
import type { RemnantCandidate } from "@/lib/cleaning/backgroundRemnantInspection";
import type { CleaningRegion } from "@/lib/cleaning/types";
import {
  DETAIL_LABELS,
  STATE_LABELS,
  type RemnantComparisonState,
} from "./RemnantUnverifiedBanner";

export interface RemnantCandidateCardProps {
  candidate: RemnantCandidate;
  region: CleaningRegion | undefined;
  revisionKey: string;
  sourceUrl?: string;
  cleanUrl?: string;
  dimensions?: { width: number; height: number };
  isHighlighted: boolean;
  busyCandidateId: string | null;
  busyAction: "restore" | "clean" | null;
  isBulkCleaning: boolean;
  setBusyCandidateId: Dispatch<SetStateAction<string | null>>;
  setBusyAction: Dispatch<SetStateAction<"restore" | "clean" | null>>;
  setComparison: Dispatch<SetStateAction<RemnantComparisonState | undefined>>;
  returnFocusRef: MutableRefObject<HTMLButtonElement | null>;
  onSelect: (candidate: RemnantCandidate) => void;
  onRestoreOriginal?: (candidate: RemnantCandidate, region: CleaningRegion | undefined) => Promise<void> | void;
  onCleanCandidate?: (
    candidate: RemnantCandidate,
    region: CleaningRegion | undefined,
    options?: { silentToast?: boolean },
  ) => Promise<void> | void;
  onOpenMask?: (candidate: RemnantCandidate, region: CleaningRegion | undefined) => void;
  onConfirmArtwork?: (candidate: RemnantCandidate) => void;
  onUnconfirmArtwork?: (candidate: RemnantCandidate) => void;
}

export function RemnantCandidateCard({
  candidate,
  region,
  revisionKey,
  sourceUrl,
  cleanUrl,
  dimensions,
  isHighlighted,
  busyCandidateId,
  busyAction,
  isBulkCleaning,
  setBusyCandidateId,
  setBusyAction,
  setComparison,
  returnFocusRef,
  onSelect,
  onRestoreOriginal,
  onCleanCandidate,
  onOpenMask,
  onConfirmArtwork,
  onUnconfirmArtwork,
}: RemnantCandidateCardProps) {
  const confirmed = candidate.state === "human-confirmed-artwork";

  return (
    <li
      data-testid={`remnant-candidate-${candidate.id}`}
      onClick={() => onSelect(candidate)}
      className={`flex flex-col gap-2 rounded-xl border p-2.5 text-xs shadow-sm transition-all cursor-pointer ${
        isHighlighted
          ? "border-amber-500/80 bg-amber-500/10 ring-1 ring-amber-500/50"
          : "border-border/70 bg-background/80 hover:border-border"
      }`}
    >
      <div className="flex flex-col gap-1 min-w-0">
        <div className="flex items-center justify-between gap-1.5 flex-wrap">
          <span className="font-semibold text-foreground">
            {confirmed
              ? "ยืนยันเป็นลายภาพแล้ว"
              : candidate.detail === "unchanged" || candidate.detail === "full-glyph"
                ? "จุดรุนแรง · ข้อความต้นฉบับยังหลงเหลือ"
                : "จุดควรตรวจสอบ · อาจมีรอยข้อความ"}
          </span>
          <span
            className={`rounded-lg px-1.5 py-0.5 text-[10px] font-semibold border ${
              confirmed
                ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                : candidate.detail === "unchanged" || candidate.detail === "full-glyph"
                  ? "bg-red-500/15 text-red-400 border-red-500/30"
                  : "bg-amber-500/15 text-amber-300 border-amber-500/30"
            }`}
          >
            {DETAIL_LABELS[candidate.detail]}
          </span>
        </div>
        <div className="text-[11px] text-muted leading-tight">
          <div>{STATE_LABELS[candidate.state]} — กดที่การ์ดเพื่อไฮไลต์ตำแหน่งบนภาพ</div>
        </div>
        <details
          data-testid={`remnant-tech-details-${candidate.id}`}
          onClick={(event) => event.stopPropagation()}
          className="mt-0.5 rounded-lg border border-border/50 bg-surface/50 px-2 py-1 text-[10px] text-muted"
        >
          <summary className="cursor-pointer select-none font-medium text-muted hover:text-foreground">
            รายละเอียดเทคนิคและพิกัดพิกเซล
          </summary>
          <div className="mt-1 space-y-0.5 font-mono text-[10px] text-muted/90">
            <div>
              ตำแหน่ง x{candidate.rect.x} y{candidate.rect.y} ({candidate.rect.width}×{candidate.rect.height}) · ความมั่นใจ {Math.round(candidate.confidence * 100)}%
            </div>
            <div>
              ความมืดต้นฉบับ/หลังคลีน {candidate.evidence.meanLumaOriginal}/{candidate.evidence.meanLumaClean} · หมึกที่ยังเหลือ {candidate.evidence.survivingInkPixels} พิกเซล
            </div>
          </div>
        </details>
      </div>

      {sourceUrl && cleanUrl && dimensions?.width && dimensions?.height && (() => {
        const maxW = 148;
        const maxH = 112;
        const scale = Math.min(
          1.5,
          maxW / Math.max(1, candidate.rect.width),
          maxH / Math.max(1, candidate.rect.height),
        );
        const previewW = Math.max(28, Math.round(candidate.rect.width * scale));
        const previewH = Math.max(28, Math.round(candidate.rect.height * scale));
        const bgW = Math.round(dimensions.width * scale);
        const bgH = Math.round(dimensions.height * scale);
        const bgX = -Math.round(candidate.rect.x * scale);
        const bgY = -Math.round(candidate.rect.y * scale);
        return (
          <div
            data-testid={`remnant-inline-preview-${candidate.id}`}
            className="grid grid-cols-2 gap-2 rounded-lg border border-border/60 bg-surface/60 p-2"
          >
            {([
              ["ต้นฉบับ (ก่อนคลีน)", sourceUrl],
              ["หลังคลีน", cleanUrl],
            ] as const).map(([label, url]) => (
              <div key={label} className="flex flex-col items-center gap-1 min-w-0">
                <span className="text-[10px] font-medium text-muted truncate">{label}</span>
                <div
                  aria-hidden="true"
                  className="rounded border border-border/70 bg-background/80 shadow-inner"
                  style={{
                    width: `${previewW}px`,
                    height: `${previewH}px`,
                    backgroundImage: `url("${url}")`,
                    backgroundRepeat: "no-repeat",
                    backgroundSize: `${bgW}px ${bgH}px`,
                    backgroundPosition: `${bgX}px ${bgY}px`,
                  }}
                />
              </div>
            ))}
          </div>
        );
      })()}

      <div className="flex flex-col gap-1.5 pt-1 border-t border-border/50">
        <button
          type="button"
          disabled={!sourceUrl || !cleanUrl || !dimensions?.width || !dimensions?.height}
          className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-surface px-2.5 py-1.5 font-medium text-foreground hover:bg-surface-hover disabled:opacity-40 border border-border/60 transition-colors cursor-pointer text-xs"
          onClick={(event) => {
            if (!sourceUrl || !cleanUrl) return;
            returnFocusRef.current = event.currentTarget;
            setComparison({ candidate, revisionKey, sourceUrl, cleanUrl });
          }}
        >
          เปรียบเทียบภาพเดิม/ภาพคลีน
        </button>
        {!confirmed ? (
          <div className="flex flex-col gap-1.5">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={!region || Boolean(busyCandidateId) || isBulkCleaning}
                title={region ? "กู้คืนลายเส้น/ภาพเดิมของบริเวณนี้กลับมา" : "จุดนี้ไม่อยู่ในพื้นที่คลีนที่อนุมัติ จึงกู้คืนไม่ได้"}
                onClick={async () => {
                  if (!region || busyCandidateId || isBulkCleaning) return;
                  setBusyCandidateId(candidate.id);
                  setBusyAction("restore");
                  try {
                    await onRestoreOriginal?.(candidate, region);
                  } finally {
                    setBusyCandidateId(null);
                    setBusyAction(null);
                  }
                }}
                className="flex items-center justify-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 px-2 py-1.5 font-semibold text-white text-xs shadow-sm transition-colors disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
              >
                {busyCandidateId === candidate.id && busyAction === "restore" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{busyCandidateId === candidate.id && busyAction === "restore" ? "กำลังกู้คืน…" : "กู้คืนภาพเดิม"}</span>
              </button>

              <button
                type="button"
                disabled={!region || Boolean(busyCandidateId) || isBulkCleaning}
                title={region ? "คลีน/ลบข้อความที่ยังเหลือในจุดนี้ทันที" : "จุดนี้ไม่อยู่ในพื้นที่คลีนที่อนุมัติ จึงคลีนอัตโนมัติไม่ได้"}
                onClick={async () => {
                  if (!region || busyCandidateId || isBulkCleaning) return;
                  setBusyCandidateId(candidate.id);
                  setBusyAction("clean");
                  try {
                    await onCleanCandidate?.(candidate, region);
                  } finally {
                    setBusyCandidateId(null);
                    setBusyAction(null);
                  }
                }}
                className="flex items-center justify-center gap-1 rounded-lg bg-primary hover:bg-primary-hover active:bg-primary/80 px-2 py-1.5 font-semibold text-primary-content text-xs shadow-sm transition-colors disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {busyCandidateId === candidate.id && busyAction === "clean" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{busyCandidateId === candidate.id && busyAction === "clean" ? "กำลังคลีน…" : "คลีนจุดนี้"}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={!region || Boolean(busyCandidateId) || isBulkCleaning}
                title={region ? "เปิดแก้ Mask ที่บริเวณนี้ (เทียบภาพเดิม/ภาพคลีน พร้อมเครื่องมือแปรง)" : "จุดนี้ไม่อยู่ในพื้นที่คลีนที่อนุมัติ จึงแก้ Mask ไม่ได้"}
                onClick={() => region && onOpenMask?.(candidate, region)}
                className="flex items-center justify-center gap-1 rounded-lg bg-surface hover:bg-surface-hover active:bg-surface/80 px-2 py-1.5 font-medium text-foreground text-xs border border-border/60 transition-colors disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
              >
                แก้ Mask ที่จุดนี้
              </button>
              <button
                type="button"
                disabled={Boolean(busyCandidateId) || isBulkCleaning}
                title="อนุมัติว่าจุดนี้คือลายเส้นภาพที่ถูกต้องแล้ว โดยไม่ต้องเปลี่ยนพิกเซล"
                onClick={() => onConfirmArtwork?.(candidate)}
                className="flex items-center justify-center gap-1 rounded-lg bg-surface hover:bg-surface-hover active:bg-surface/80 px-2 py-1.5 font-medium text-foreground text-xs border border-border/60 transition-colors disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                ยืนยันเป็นลายภาพ
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between rounded-lg bg-emerald-500/10 px-2.5 py-1.5 text-xs text-emerald-400 border border-emerald-500/20">
            <span>✓ ยืนยันเป็นลายภาพแล้ว</span>
            <button
              type="button"
              disabled={!region || Boolean(busyCandidateId)}
              onClick={async () => {
                if (!region || busyCandidateId) return;
                onUnconfirmArtwork?.(candidate);
                setBusyCandidateId(candidate.id);
                setBusyAction("clean");
                try {
                  await onCleanCandidate?.(candidate, region);
                } finally {
                  setBusyCandidateId(null);
                  setBusyAction(null);
                }
              }}
              className="text-[11px] underline hover:text-emerald-300 cursor-pointer disabled:opacity-40"
            >
              เปลี่ยนใจคลีนจุดนี้
            </button>
          </div>
        )}
      </div>
    </li>
  );
}
