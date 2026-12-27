"use client";

import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { ImageOff } from "lucide-react";
import type {
  BackgroundInspectionResult,
  BackgroundInspectionUnverifiedReason,
  RemnantCandidate,
} from "@/lib/cleaning/backgroundRemnantInspection";
import { findRegionForCandidate } from "@/lib/cleaning/remnantReview";
import type { CleaningRegion } from "@/lib/cleaning/types";
import { CandidateComparison, WholeImageComparison } from "./RemnantComparisonModals";

export const UNVERIFIED_LABELS: Record<BackgroundInspectionUnverifiedReason, string> = {
  "missing-revisions": "ข้อมูลรอบการแก้ไขของภาพไม่ครบ จึงตรวจสอบอัตโนมัติไม่ได้",
  "missing-original": "ไม่พบภาพต้นฉบับที่ใช้เปรียบเทียบ จึงตรวจสอบอัตโนมัติไม่ได้",
  "missing-clean": "ไม่พบภาพพื้นหลังที่คลีนแล้ว จึงตรวจสอบอัตโนมัติไม่ได้",
  "dimension-mismatch": "ขนาดภาพต้นฉบับกับภาพที่คลีนไม่ตรงกัน จึงตรวจสอบอัตโนมัติไม่ได้",
  "detection-failed": "การตรวจสอบอัตโนมัติล้มเหลว",
  "no-removal-evidence": "ไม่มีขอบเขตข้อความหรือพื้นที่คลีนให้ตรวจสอบ",
};

export const STATE_LABELS: Record<RemnantCandidate["state"], string> = {
  "suspected-remnant": "สงสัยว่าเป็นข้อความต้นฉบับที่ยังเหลืออยู่",
  "unchanged-candidate": "ข้อความต้นฉบับที่ยังไม่ได้ถูกคลีน",
  uncertain: "ไม่แน่ใจ อาจเป็นลายเส้นหรือเงาของภาพ",
  "human-confirmed-artwork": "ยืนยันลายภาพแล้ว",
};

export const DETAIL_LABELS: Record<RemnantCandidate["detail"], string> = {
  "full-glyph": "เหลือทั้งอักขระ",
  "partial-glyph": "เหลือบางส่วนของอักขระ",
  unchanged: "ยังไม่ถูกลบเลย",
  "line-like": "เป็นเส้นบาง/ลายเส้น",
};

export interface RemnantComparisonState {
  candidate: RemnantCandidate;
  revisionKey: string;
  sourceUrl: string;
  cleanUrl: string;
}

export interface RemnantWholeComparisonState {
  revisionKey: string;
  sourceUrl: string;
  cleanUrl: string;
  loaded: number;
}

export interface RemnantUnverifiedBannerProps {
  inspection: BackgroundInspectionResult;
  regions: CleaningRegion[];
  sourceUrl?: string;
  cleanUrl?: string;
  dimensions?: { width: number; height: number };
  canConfirmHumanInspection?: boolean;
  onConfirmHumanInspection?: (revisionKey: string, sourceUrl: string, cleanUrl: string) => void;
  onReimportSource?: () => void;
  onOpenMask?: (candidate: RemnantCandidate, region: CleaningRegion | undefined) => void;
  onRestoreOriginal?: (candidate: RemnantCandidate, region: CleaningRegion | undefined) => Promise<void> | void;
  onCleanCandidate?: (
    candidate: RemnantCandidate,
    region: CleaningRegion | undefined,
    options?: { silentToast?: boolean },
  ) => Promise<void> | void;
  onConfirmArtwork?: (candidate: RemnantCandidate) => void;
  onConfirmAllArtwork?: () => void;
  onRecheck?: () => void;
  busyCandidateId: string | null;
  busyAction: "restore" | "clean" | null;
  setBusyCandidateId: Dispatch<SetStateAction<string | null>>;
  setBusyAction: Dispatch<SetStateAction<"restore" | "clean" | null>>;
  comparison: RemnantComparisonState | undefined;
  setComparison: Dispatch<SetStateAction<RemnantComparisonState | undefined>>;
  wholeComparison: RemnantWholeComparisonState | undefined;
  setWholeComparison: Dispatch<SetStateAction<RemnantWholeComparisonState | undefined>>;
  returnFocusRef: MutableRefObject<HTMLButtonElement | null>;
  closeComparison: () => void;
}

export function RemnantUnverifiedBanner({
  inspection,
  regions,
  sourceUrl,
  cleanUrl,
  dimensions,
  canConfirmHumanInspection,
  onConfirmHumanInspection,
  onReimportSource,
  onOpenMask,
  onRestoreOriginal,
  onCleanCandidate,
  onConfirmArtwork,
  onConfirmAllArtwork,
  onRecheck,
  busyCandidateId,
  busyAction,
  setBusyCandidateId,
  setBusyAction,
  comparison,
  setComparison,
  wholeComparison,
  setWholeComparison,
  returnFocusRef,
  closeComparison,
}: RemnantUnverifiedBannerProps) {
  const humanConfirmed = inspection.humanImageInspection?.revisionKey === inspection.revisionKey;

  return (
    <div
      role="alert"
      className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs"
      data-testid="remnant-review-unverified"
    >
      <span className="flex items-center gap-2 font-medium text-amber-500">
        <ImageOff className="h-3.5 w-3.5" aria-hidden="true" />
        {humanConfirmed
          ? "ตรวจภาพต้นฉบับเทียบภาพคลีนด้วยตนเองแล้ว สำหรับภาพและ Mask รอบนี้"
          : (
            <>
              {inspection.unverifiedReason ? UNVERIFIED_LABELS[inspection.unverifiedReason] : "ตรวจสอบพื้นหลังอัตโนมัติไม่ได้"}{" "}
              ต้องตรวจสอบภาพด้วยตนเองก่อนใช้งาน
            </>
          )}
        {inspection.unverifiedReason === "missing-original" && " กรุณานำเข้าหน้านี้ใหม่เพื่อให้มีภาพต้นฉบับ"}
        {inspection.unverifiedReason === "missing-original" && onReimportSource && (
          <button type="button" onClick={onReimportSource} className="rounded bg-primary px-3 py-1.5 font-semibold text-primary-content">
            นำภาพต้นฉบับเข้ามาใหม่
          </button>
        )}
      </span>
      {onRecheck && (
        <button
          type="button"
          onClick={onRecheck}
          className="rounded bg-amber-700 px-3 py-1.5 font-semibold text-white hover:bg-amber-600 focus-visible:outline-2"
        >
          ตรวจสอบอีกครั้ง
        </button>
      )}
      {!humanConfirmed && onConfirmAllArtwork && (
        <button
          type="button"
          onClick={onConfirmAllArtwork}
          className="rounded bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-500 focus-visible:outline-2 cursor-pointer"
        >
          อนุมัติพื้นหลังหน้านี้
        </button>
      )}
      {sourceUrl && cleanUrl && dimensions?.width && dimensions.height && (
        <button
          type="button"
          onClick={() => setWholeComparison({ revisionKey: inspection.revisionKey, sourceUrl, cleanUrl, loaded: 0 })}
          className="rounded bg-surface px-3 py-1.5 font-semibold text-foreground hover:bg-surface-hover"
        >
          เทียบภาพต้นฉบับกับภาพคลีนทั้งหน้า
        </button>
      )}
      {!humanConfirmed && canConfirmHumanInspection && sourceUrl && cleanUrl && (
        <span className="text-muted">ตรวจภาพทั้งหน้าแล้วกดยืนยันได้หลังภาพทั้งสองโหลดครบ</span>
      )}
      {inspection.candidates.length > 0 && (
        <ul className="flex w-full flex-col gap-2" aria-label="จุดที่ยังต้องแก้แยกจุด">
          {inspection.candidates.map((candidate) => {
            const region = findRegionForCandidate(regions, candidate.rect);
            const confirmed = candidate.state === "human-confirmed-artwork";
            return (
              <li key={candidate.id} className="flex flex-wrap items-center gap-2 rounded border border-border/60 p-2">
                <span>
                  ตำแหน่ง x{candidate.rect.x} y{candidate.rect.y} ({candidate.rect.width}×{candidate.rect.height}) · {STATE_LABELS[candidate.state]}
                </span>
                {sourceUrl && cleanUrl && (
                  <button
                    type="button"
                    className="rounded bg-surface px-2 py-1"
                    onClick={(event) => {
                      returnFocusRef.current = event.currentTarget;
                      setComparison({ candidate, revisionKey: inspection.revisionKey, sourceUrl, cleanUrl });
                    }}
                  >
                    เทียบจุดนี้
                  </button>
                )}
                {!confirmed && (
                  <>
                    <button
                      type="button"
                      disabled={!region || Boolean(busyCandidateId)}
                      className="rounded bg-emerald-600 hover:bg-emerald-500 px-2 py-1 text-white text-xs disabled:opacity-40 cursor-pointer"
                      onClick={async () => {
                        if (!region || busyCandidateId) return;
                        setBusyCandidateId(candidate.id);
                        setBusyAction("restore");
                        try {
                          await onRestoreOriginal?.(candidate, region);
                        } finally {
                          setBusyCandidateId(null);
                          setBusyAction(null);
                        }
                      }}
                    >
                      {busyCandidateId === candidate.id && busyAction === "restore" ? "กำลังกู้คืน…" : "กู้คืนภาพเดิม"}
                    </button>
                    <button
                      type="button"
                      disabled={!region || Boolean(busyCandidateId)}
                      className="rounded bg-primary hover:bg-primary-hover px-2 py-1 text-primary-content text-xs disabled:opacity-40 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      onClick={async () => {
                        if (!region || busyCandidateId) return;
                        setBusyCandidateId(candidate.id);
                        setBusyAction("clean");
                        try {
                          await onCleanCandidate?.(candidate, region);
                        } finally {
                          setBusyCandidateId(null);
                          setBusyAction(null);
                        }
                      }}
                    >
                      {busyCandidateId === candidate.id && busyAction === "clean" ? "กำลังคลีน…" : "คลีนจุดนี้"}
                    </button>
                    <button
                      type="button"
                      disabled={!region || Boolean(busyCandidateId)}
                      className="rounded bg-primary px-2 py-1 text-primary-content text-xs disabled:opacity-40 cursor-pointer"
                      onClick={() => region && onOpenMask?.(candidate, region)}
                    >
                      แก้ Mask จุดนี้
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyCandidateId)}
                      className="rounded bg-surface px-2 py-1 text-xs cursor-pointer"
                      onClick={() => onConfirmArtwork?.(candidate)}
                    >
                      ยืนยันจุดนี้เป็นลายภาพ
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {wholeComparison && dimensions && wholeComparison.revisionKey === inspection.revisionKey && wholeComparison.sourceUrl === sourceUrl && wholeComparison.cleanUrl === cleanUrl && (
        <WholeImageComparison
          comparison={wholeComparison}
          dimensions={dimensions}
          canConfirm={!!canConfirmHumanInspection}
          onLoaded={() =>
            setWholeComparison((current) =>
              current?.revisionKey === inspection.revisionKey
                ? { ...current, loaded: Math.min(2, current.loaded + 1) }
                : current,
            )
          }
          onConfirm={() => {
            onConfirmHumanInspection?.(inspection.revisionKey, sourceUrl!, cleanUrl!);
            setWholeComparison(undefined);
          }}
          onClose={() => setWholeComparison(undefined)}
        />
      )}
      {comparison && dimensions && comparison.revisionKey === inspection.revisionKey && comparison.sourceUrl === sourceUrl && comparison.cleanUrl === cleanUrl && (
        <CandidateComparison
          candidate={comparison.candidate}
          sourceUrl={comparison.sourceUrl}
          cleanUrl={comparison.cleanUrl}
          dimensions={dimensions}
          onClose={closeComparison}
        />
      )}
    </div>
  );
}
