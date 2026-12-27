"use client";

import {
  AlertCircle,
  ArrowLeftRight,
  CheckCircle2,
  ChevronDown,
  Loader2,
  Minimize2,
  Sparkles,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { BackgroundInspectionResult, RemnantCandidate } from "@/lib/cleaning/backgroundRemnantInspection";
import { findRegionForCandidate } from "@/lib/cleaning/remnantReview";
import type { CleaningRegion } from "@/lib/cleaning/types";
import { emitWorkspaceEvent, onWorkspaceEvent } from "@/lib/state/workspaceEventBus";
import { getWorkspaceSetting, setWorkspaceSetting } from "@/lib/state/workspaceSettingsStore";
import { CandidateComparison } from "./RemnantComparisonModals";
import {
  RemnantUnverifiedBanner,
  type RemnantComparisonState,
  type RemnantWholeComparisonState,
} from "./RemnantUnverifiedBanner";
import { RemnantCandidateCard } from "./RemnantCandidateCard";

export function isSevereFinding(candidate: RemnantCandidate): boolean {
  return (
    candidate.state !== "human-confirmed-artwork" &&
    (candidate.detail === "unchanged" || candidate.detail === "full-glyph")
  );
}

export interface RemnantReviewPanelProps {
  inspection?: BackgroundInspectionResult;
  regions: CleaningRegion[];
  sourceUrl?: string;
  cleanUrl?: string;
  dimensions?: { width: number; height: number };
  canConfirmHumanInspection?: boolean;
  onConfirmHumanInspection?: (revisionKey: string, sourceUrl: string, cleanUrl: string) => void;
  onReimportSource?: () => void;
  /** Open the mask editor on the candidate's authorized removal region. */
  onOpenMask?: (candidate: RemnantCandidate, region: CleaningRegion | undefined) => void;
  /** Revert / restore original artwork pixels for this candidate or its enclosing region. */
  onRestoreOriginal?: (candidate: RemnantCandidate, region: CleaningRegion | undefined) => Promise<void> | void;
  /** Immediately inpaint / clean this remnant candidate or its enclosing region. */
  onCleanCandidate?: (
    candidate: RemnantCandidate,
    region: CleaningRegion | undefined,
    options?: { silentToast?: boolean },
  ) => Promise<void> | void;
  /** Confirm this exact candidate (this revision) is artwork. */
  onConfirmArtwork?: (candidate: RemnantCandidate) => void;
  /** Unconfirm / revert artwork confirmation for a candidate spot. */
  onUnconfirmArtwork?: (candidate: RemnantCandidate) => void;
  /** Confirm all open candidates / background on the current page. */
  onConfirmAllArtwork?: () => void;
  /** Re-run local inspection for unverified evidence. */
  onRecheck?: () => void;
  /** Active position of the workspace cleaning toolbar. */
  toolbarPosition?: "top" | "bottom";
  /** Whether the active page requires review before export (displays PageReviewNotice below toolbar). */
  isPageReviewRequired?: boolean;
  isInspectorOpen?: boolean;
  pageTranslationFailure?: {
    status: "failed";
    code?: string;
    message: string;
    at: number;
    cropOutcome?: string;
  };
  pageTranslationSuccess?: {
    status: "translated";
    model?: string;
    ladderStep?: string;
    cropOutcome?: string;
    totalTokens?: number;
    elapsedMs?: number;
    at: number;
  };
  onRetryTranslation?: () => void;
  /** Render inline inside the docked right studio pane instead of a fixed floating card. */
  mode?: "floating" | "docked";
  /** Emit superk:remnant-state events to reserve floating dock space on PageViewer. */
  emitDockState?: boolean;
}

/**
 * Review chrome for background-remnant findings on the current page.
 * Findings are locations + evidence only: resolution is either a bounded mask
 * correction in the mask editor or an artwork confirmation scoped to the exact
 * candidate and image revision. Unverified evidence always asks for explicit
 * human image inspection and is never presented as clean.
 */
export function RemnantReviewPanel({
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
  onUnconfirmArtwork,
  onConfirmAllArtwork,
  onRecheck,
  toolbarPosition = "top",
  isPageReviewRequired = false,
  isInspectorOpen = false,
  pageTranslationFailure,
  pageTranslationSuccess,
  onRetryTranslation,
  mode = "floating",
  emitDockState = true,
}: RemnantReviewPanelProps) {
  const [side, setSide] = useState<"right" | "left">(() => getWorkspaceSetting("remnantPanelSide"));
  const [isCollapsed, setIsCollapsed] = useState(() => typeof window !== "undefined" && window.innerWidth > 0 && window.innerWidth < 640);
  const [isBubbleSelected, setIsBubbleSelected] = useState(false);
  const effectiveSide = isInspectorOpen || isBubbleSelected ? "left" : side;
  useEffect(() => {
    setWorkspaceSetting("remnantPanelSide", side);
  }, [side]);
  const [busyCandidateId, setBusyCandidateId] = useState<string | null>(null);
  const [bulkCleaningProgress, setBulkCleaningProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const bulkCancelRef = useRef<boolean>(false);

  // Auto-collapse when the user selects a text bubble or when the inspector is open:
  // effectiveSide docks left while the inspector is open or a bubble is selected,
  // without overwriting the user's saved side preference.
  const [prevInspectorOpen, setPrevInspectorOpen] = useState(isInspectorOpen);
  if (isInspectorOpen !== prevInspectorOpen) {
    setPrevInspectorOpen(isInspectorOpen);
    if (isInspectorOpen) {
      setIsCollapsed(true);
    }
  }

  useEffect(() => {
    const unsubBubble = onWorkspaceEvent("superk:bubble-selected", (detail) => {
      if (detail) {
        setIsCollapsed(true);
        setIsBubbleSelected(true);
      } else {
        // selectionChrome dispatches detail: null when the selection clears.
        setIsBubbleSelected(false);
      }
    });
    const unsubInspector = onWorkspaceEvent("superk:inspector-toggle", (detail) => {
      if (detail?.isOpen) {
        setIsCollapsed(true);
      }
    });
    return () => {
      unsubBubble();
      unsubInspector();
    };
  }, []);

  const [busyAction, setBusyAction] = useState<"restore" | "clean" | null>(null);
  const [comparison, setComparison] = useState<RemnantComparisonState>();
  const [wholeComparison, setWholeComparison] = useState<RemnantWholeComparisonState>();
  const [highlightedCandidateId, setHighlightedCandidateId] = useState<string | null>(null);
  const [prevPageIdentity, setPrevPageIdentity] = useState({ sourceUrl, cleanUrl });
  if (prevPageIdentity.sourceUrl !== sourceUrl || prevPageIdentity.cleanUrl !== cleanUrl) {
    const switchedPage = Boolean(prevPageIdentity.sourceUrl && sourceUrl && prevPageIdentity.sourceUrl !== sourceUrl);
    setPrevPageIdentity({ sourceUrl, cleanUrl });
    setHighlightedCandidateId(null);
    // Auto-collapse when switching to another page so the panel never blocks the newly opened page.
    if (switchedPage) setIsCollapsed(true);
  }
  const returnFocusRef = useRef<HTMLButtonElement | null>(null);
  const closeComparison = () => { setComparison(undefined); returnFocusRef.current?.focus(); };

  const isDocked = mode === "docked";
  const shouldEmitDockState = !isDocked && emitDockState;
  useEffect(() => {
    if (!shouldEmitDockState) return;
    emitWorkspaceEvent("superk:remnant-state", { open: !isCollapsed, side: effectiveSide });
    return () => {
      emitWorkspaceEvent("superk:remnant-state", { open: false, side: effectiveSide });
    };
  }, [shouldEmitDockState, isCollapsed, effectiveSide]);
  if (!inspection) {
    if (mode !== "docked") return null;
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-10 px-4 text-center text-xs text-muted">
        <CheckCircle2 className="h-6 w-6 text-emerald-500/80" aria-hidden="true" />
        <p className="font-medium text-foreground">ยังไม่มีจุดสงสัยในหน้านี้</p>
        <p className="text-[11px] leading-relaxed">เมื่อคลีนข้อความแล้ว ระบบจะแสดงจุดตรวจคราบหลงเหลือที่นี่</p>
      </div>
    );
  }

  if (inspection.status === "unverified") {
    return (
      <RemnantUnverifiedBanner
        inspection={inspection} regions={regions} sourceUrl={sourceUrl} cleanUrl={cleanUrl} dimensions={dimensions}
        canConfirmHumanInspection={canConfirmHumanInspection} onConfirmHumanInspection={onConfirmHumanInspection}
        onReimportSource={onReimportSource} onOpenMask={onOpenMask} onRestoreOriginal={onRestoreOriginal}
        onCleanCandidate={onCleanCandidate} onConfirmArtwork={onConfirmArtwork} onConfirmAllArtwork={onConfirmAllArtwork}
        onRecheck={onRecheck} busyCandidateId={busyCandidateId} busyAction={busyAction}
        setBusyCandidateId={setBusyCandidateId} setBusyAction={setBusyAction} comparison={comparison}
        setComparison={setComparison} wholeComparison={wholeComparison} setWholeComparison={setWholeComparison}
        returnFocusRef={returnFocusRef} closeComparison={closeComparison}
      />
    );
  }

  const openCandidates = inspection.candidates.filter((candidate) => candidate.state !== "human-confirmed-artwork");
  const confirmedCandidates = inspection.candidates.filter((candidate) => candidate.state === "human-confirmed-artwork");
  const severeCandidates = openCandidates.filter(isSevereFinding);
  const moderateCandidates = openCandidates.filter((candidate) => !isSevereFinding(candidate));

  const handleSelectCandidate = (candidate: RemnantCandidate) => {
    setHighlightedCandidateId(candidate.id);
    emitWorkspaceEvent("superk:focus-candidate-region", {
      id: candidate.id,
      rect: candidate.rect,
    });
  };

  const handleCleanAllSevere = async () => {
    if (!onCleanCandidate || severeCandidates.length === 0) return;
    bulkCancelRef.current = false;
    const targetCandidates = [...severeCandidates];
    setBulkCleaningProgress({ current: 0, total: targetCandidates.length });
    let completedCount = 0;
    try {
      for (let i = 0; i < targetCandidates.length; i++) {
        if (bulkCancelRef.current) break;
        setBulkCleaningProgress({ current: i + 1, total: targetCandidates.length });
        const candidate = targetCandidates[i];
        const region = findRegionForCandidate(regions, candidate.rect);
        await onCleanCandidate(candidate, region, { silentToast: true });
        completedCount++;
      }
    } finally {
      const wasCancelled = bulkCancelRef.current;
      setBulkCleaningProgress(null);
      bulkCancelRef.current = false;
      if (wasCancelled) {
        void import("react-hot-toast").then((m) =>
          m.default(`หยุดการคลีนซ้ำแล้ว (ทำไป ${completedCount}/${targetCandidates.length} จุด)`, { icon: "⏹️" })
        );
      } else if (completedCount > 0) {
        void import("react-hot-toast").then((m) =>
          m.default.success(`คลีนซ้ำจุดรุนแรงเสร็จสิ้น (${completedCount} จุด)`)
        );
      }
    }
  };
  if (inspection.candidates.length === 0) return (
    <p role="status" className="w-full rounded-lg border border-border/70 bg-surface/90 px-3 py-2 text-xs text-muted">
      {inspection.truncated
        ? "ตรวจสอบได้ไม่ครบ ต้องตรวจสอบภาพด้วยตนเอง"
        : "ไม่พบจุดสงสัยในขอบเขตที่ตรวจสอบ การเปรียบเทียบภาพอาจพลาดข้อความจางหรือข้อความที่คล้ายลายภาพ"}
    </p>
  );

  const topPositionClass =
    toolbarPosition === "bottom"
      ? "top-14 sm:top-16"
      : isPageReviewRequired
        ? "top-[168px] sm:top-[172px]"
        : "top-28 sm:top-32";

  const maxHeightClass = isCollapsed
    ? ""
    : toolbarPosition === "bottom"
      ? "max-h-[calc(100dvh-18.5rem)]"
      : isPageReviewRequired
        ? "max-h-[calc(100dvh-25rem)]"
        : "max-h-[calc(100dvh-22rem)]";

  const innerListMaxHeightClass =
    toolbarPosition === "bottom"
      ? "max-h-[calc(100dvh-22.5rem)]"
      : isPageReviewRequired
        ? "max-h-[calc(100dvh-29rem)]"
        : "max-h-[calc(100dvh-26rem)]";

  return (
    <div
      role="region"
      aria-label="รายการจุดตรวจข้อความที่เหลือ"
      className={
        isDocked
          ? "w-full h-full flex flex-col overflow-y-auto p-3 text-xs"
          : `fixed ${topPositionClass} z-40 flex flex-col overflow-hidden rounded-lg transition-[opacity,transform] duration-150 ease-out ${
              effectiveSide === "right" ? "right-3 sm:right-4 origin-top-right" : "left-3 sm:left-4 lg:left-20 origin-top-left"
            } ${
              isCollapsed
                ? "w-auto max-w-[280px] border border-primary/50 bg-surface px-3 py-1.5 shadow-sm"
                : `w-[min(calc(100%-2rem),340px)] sm:w-[340px] ${maxHeightClass} border border-border bg-surface p-3 text-xs shadow-md`
            }`
      }
      data-testid="remnant-review-findings"
      data-remnant-side={effectiveSide}
    >
      {!isDocked && isCollapsed ? (
        <div className="flex items-center gap-2 animate-in fade-in zoom-in-95 duration-200 select-none">
          <span className="relative flex h-2.5 w-2.5 items-center justify-center">
            {openCandidates.length > 0 ? (
              <span className="relative inline-flex rounded-full h-2 w-2 bg-primary" />
            ) : (
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
            )}
          </span>
          <span className="font-semibold text-foreground text-xs whitespace-nowrap">
            {openCandidates.length > 0
              ? `จุดสงสัย ${openCandidates.length} จุด`
              : `อนุมัติแล้ว ${confirmedCandidates.length} จุด ✓`}
          </span>
          <button
            type="button"
            onClick={() => {
              // Claim the side panel: the canvas host hides the inspector
              // while this panel is expanded, and restores it on collapse.
              emitWorkspaceEvent("superk:remnant-toggle", { open: true });
              setIsCollapsed(false);
            }}
            className="inline-flex items-center gap-1 rounded-xl bg-primary/15 hover:bg-primary/25 active:scale-95 text-primary px-2.5 py-0.5 font-semibold text-xs transition-all cursor-pointer ml-1"
            aria-label="ขยายพาเนล"
          >
            <span>แสดง</span>
            <ChevronDown className="h-3 w-3" />
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5 animate-in fade-in zoom-in-95 duration-200">
          {pageTranslationFailure && (
            <div
              role="alert"
              data-testid="remnant-translation-failure"
              className="p-2.5 rounded-xl border border-red-500/40 bg-red-500/10 text-xs flex flex-col gap-1.5"
            >
              <div className="flex items-center justify-between gap-1 font-semibold text-red-400">
                <span className="inline-flex items-center gap-1.5"><AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span>แปลหน้านี้ไม่สำเร็จ{pageTranslationFailure.code ? ` (${pageTranslationFailure.code})` : ""}</span></span>
                {onRetryTranslation && (
                  <button
                    type="button"
                    onClick={onRetryTranslation}
                    className="px-2 py-0.5 rounded bg-red-600 hover:bg-red-500 text-white text-[11px] font-medium transition-colors cursor-pointer"
                  >
                    ลองใหม่
                  </button>
                )}
              </div>
              <p className="text-[11px] text-muted leading-tight">
                {pageTranslationFailure.message}
              </p>
              {pageTranslationFailure.cropOutcome && (
                <div
                  data-testid="remnant-failure-crop-outcome"
                  className="text-[10px] text-red-400 font-mono bg-red-950/40 px-1.5 py-0.5 rounded border border-red-500/20"
                >
                  Ladder: {pageTranslationFailure.cropOutcome}
                </div>
              )}
            </div>
          )}
          {!pageTranslationFailure && pageTranslationSuccess && (
            <div
              data-testid="remnant-translation-success"
              className="px-2.5 py-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-[11px] text-emerald-300 flex flex-wrap items-center gap-x-1.5 gap-y-0.5"
            >
              <span className="inline-flex items-center gap-1 font-semibold">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>แปลล่าสุด: {pageTranslationSuccess.ladderStep || "full"}</span>
              </span>
              {pageTranslationSuccess.model && (
                <span className="text-muted">· {pageTranslationSuccess.model}</span>
              )}
              {typeof pageTranslationSuccess.totalTokens === "number" && (
                <span className="text-muted">
                  · {pageTranslationSuccess.totalTokens.toLocaleString()} tokens
                </span>
              )}
              {pageTranslationSuccess.cropOutcome && (
                <span className="font-mono text-[10px]">
                  · {pageTranslationSuccess.cropOutcome}
                </span>
              )}
            </div>
          )}
          <div className="flex flex-col gap-2 border-b border-border/60 pb-2">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2 flex-1 min-w-0">
                <span className="relative flex h-2.5 w-2.5 shrink-0 mt-1">
                  {openCandidates.length > 0 ? (
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-primary" />
                  ) : (
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
                  )}
                </span>
                <div className="flex flex-col gap-0.5 min-w-0">
                  <p className="font-semibold text-foreground text-xs leading-snug">
                    {openCandidates.length > 0 ? (
                      <>
                        พบจุดสงสัยว่ามีข้อความต้นฉบับหลงเหลือบนภาพคลีน {openCandidates.length} จุด
                        {confirmedCandidates.length > 0 && ` (ยืนยันลายภาพแล้ว ${confirmedCandidates.length} จุด)`}
                      </>
                    ) : (
                      <span className="text-emerald-400 font-semibold">
                        อนุมัติลายภาพเรียบร้อยแล้วทั้งหมด ({confirmedCandidates.length} จุด)
                      </span>
                    )}
                  </p>
                  {openCandidates.length > 0 && (
                    <div
                      data-testid="remnant-severity-summary"
                      className="mt-1 flex flex-wrap items-center gap-1 text-[10px] font-medium"
                    >
                      {severeCandidates.length > 0 && (
                        <span className="rounded-full bg-red-500/15 px-2 py-0.5 text-red-400">
                          รุนแรงต้องแก้ {severeCandidates.length} จุด
                        </span>
                      )}
                      {moderateCandidates.length > 0 && (
                        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-amber-300">
                          ควรตรวจสอบ {moderateCandidates.length} จุด
                        </span>
                      )}
                      {confirmedCandidates.length > 0 && (
                        <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-emerald-400">
                          ผ่านแล้ว {confirmedCandidates.length} จุด
                        </span>
                      )}
                    </div>
                  )}
                  {openCandidates.length > 4 && (
                    <span className="text-[11px] font-normal text-muted">
                      เลื่อนภายในกรอบเพื่อดูรายการที่เหลือ
                    </span>
                  )}
                </div>
              </div>
              {!isDocked && (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (isInspectorOpen) {
                      void import("react-hot-toast").then((m) =>
                        m.default("พาเนลตรวจจุดสงสัยต้องอยู่ฝั่งซ้ายเนื่องจากพาเนลแก้ไขข้อความเปิดอยู่", { id: "remnant-dock-hint" })
                      );
                      return;
                    }
                    setSide((s) => (s === "right" ? "left" : "right"));
                  }}
                  title={effectiveSide === "right" ? "สลับพาเนลไปฝั่งซ้าย" : "สลับพาเนลไปฝั่งขวา"}
                  aria-label={effectiveSide === "right" ? "สลับพาเนลไปฝั่งซ้าย" : "สลับพาเนลไปฝั่งขวา"}
                  className="rounded-lg p-1 text-muted hover:bg-surface-hover hover:text-foreground transition-all hover:scale-105 active:scale-95 cursor-pointer"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsCollapsed(true)}
                  title="ย่อพาเนล"
                  aria-label="ย่อพาเนล"
                  className="rounded-lg p-1 text-muted hover:bg-surface-hover hover:text-foreground transition-all hover:scale-105 active:scale-95 cursor-pointer"
                >
                  <Minimize2 className="h-3.5 w-3.5" />
                </button>
              </div>
              )}
            </div>
            {((severeCandidates.length > 0 && onCleanCandidate) ||
              bulkCleaningProgress !== null ||
              (openCandidates.length > 0 && onConfirmAllArtwork)) && (
              <div className="flex items-center gap-1.5 flex-wrap">
                {severeCandidates.length > 0 && onCleanCandidate && (
                  <button
                    type="button"
                    data-testid="bulk-clean-severe-btn"
                    disabled={Boolean(busyCandidateId) || bulkCleaningProgress !== null}
                    onClick={() => void handleCleanAllSevere()}
                    className="rounded-lg bg-red-600 hover:bg-red-500 active:bg-red-700 disabled:opacity-50 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm transition-all cursor-pointer flex items-center gap-1 whitespace-nowrap"
                  >
                    {bulkCleaningProgress !== null ? (
                      <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    ) : (
                      <Sparkles className="h-3 w-3" aria-hidden="true" />
                    )}
                    <span>
                      {bulkCleaningProgress !== null
                        ? `กำลังคลีน ${bulkCleaningProgress.current}/${bulkCleaningProgress.total}…`
                        : `คลีนซ้ำจุดรุนแรงทั้งหมด (${severeCandidates.length} จุด)`}
                    </span>
                  </button>
                )}
                {bulkCleaningProgress !== null && (
                  <button
                    type="button"
                    data-testid="cancel-bulk-clean-btn"
                    onClick={() => {
                      bulkCancelRef.current = true;
                    }}
                    className="rounded-lg bg-surface hover:bg-surface-hover px-2 py-1 text-[11px] font-medium text-foreground transition-all cursor-pointer border border-border"
                  >
                    หยุด
                  </button>
                )}
                {openCandidates.length > 0 && onConfirmAllArtwork && (
                  <button
                    type="button"
                    disabled={bulkCleaningProgress !== null}
                    onClick={() => {
                      onConfirmAllArtwork();
                      setIsCollapsed(true);
                    }}
                    title="อนุมัติทุกจุดในหน้านี้ว่าเป็นลายภาพ/คลีนผ่านแล้ว"
                    className="rounded-lg bg-emerald-600/90 hover:bg-emerald-500 disabled:opacity-50 px-2 py-1 text-[11px] font-semibold text-white shadow-sm transition-all cursor-pointer"
                  >
                    อนุมัติลายภาพทั้งหน้า
                  </button>
                )}
              </div>
            )}
          </div>

          {openCandidates.length === 0 && (
            <div className="flex flex-col items-center justify-center p-3 text-center gap-1.5 bg-emerald-500/10 rounded-xl border border-emerald-500/20">
              <div className="flex items-center gap-1.5 text-emerald-400 font-semibold text-xs">
                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500/20 text-[11px] font-bold">
                  ✓
                </span>
                <span>อนุมัติลายภาพครบทุกจุดเรียบร้อยแล้ว</span>
              </div>
              <p className="text-[11px] text-muted">
                หน้านี้ผ่านการตรวจทานแล้ว สามารถแปลหรือส่งออกต่อได้ทันที
              </p>
              {!isDocked && (
              <button
                type="button"
                onClick={() => setIsCollapsed(true)}
                className="mt-1 rounded-lg bg-surface hover:bg-surface-hover border border-border/80 px-3 py-1 text-xs font-medium text-foreground transition-all cursor-pointer shadow-xs"
              >
                ย่อหน้าต่างนี้
              </button>
              )}
            </div>
          )}

          <ul
            data-testid="remnant-candidate-list"
            aria-label="จุดข้อความที่เหลือ · เลื่อนเพื่อดูทั้งหมด"
            tabIndex={0}
            className={
              isDocked
                ? "flex flex-col gap-2.5"
                : `flex ${innerListMaxHeightClass} flex-col gap-2.5 overflow-y-auto overscroll-contain pr-1 [scrollbar-width:thin]`
            }
          >
            {[...severeCandidates, ...moderateCandidates, ...confirmedCandidates].map((candidate) => (
              <RemnantCandidateCard
                key={candidate.id} candidate={candidate} region={findRegionForCandidate(regions, candidate.rect)}
                revisionKey={inspection.revisionKey} sourceUrl={sourceUrl} cleanUrl={cleanUrl} dimensions={dimensions}
                isHighlighted={highlightedCandidateId === candidate.id} busyCandidateId={busyCandidateId}
                busyAction={busyAction} isBulkCleaning={bulkCleaningProgress !== null}
                setBusyCandidateId={setBusyCandidateId} setBusyAction={setBusyAction} setComparison={setComparison}
                returnFocusRef={returnFocusRef} onSelect={handleSelectCandidate} onRestoreOriginal={onRestoreOriginal}
                onCleanCandidate={onCleanCandidate} onOpenMask={onOpenMask}
                onConfirmArtwork={onConfirmArtwork} onUnconfirmArtwork={onUnconfirmArtwork}
              />
            ))}
          </ul>
        </div>
      )}

      {comparison && dimensions && comparison.revisionKey === inspection.revisionKey && comparison.sourceUrl === sourceUrl && comparison.cleanUrl === cleanUrl && (
        <CandidateComparison candidate={comparison.candidate} sourceUrl={comparison.sourceUrl} cleanUrl={comparison.cleanUrl} dimensions={dimensions} onClose={closeComparison} />
      )}
    </div>
  );
}
