"use client";

import { useRef, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { useModalDialogA11y } from "@/hooks/useModalDialogA11y";
import type { PageCleaningResult } from "@/hooks/useCleaning";
import type { PageReviewInfo } from "@/lib/export/reviewGate";
import { normalizePageExportSource, type PageExportSource } from "@/lib/export/pageSource";

export interface WorkspaceExportPageItem {
  id?: string;
  url: string;
  name: string;
  originUrl?: string;
  readerImageUrl?: string;
  exportSource?: PageExportSource;
  exportExcluded?: boolean;
  sourceFingerprint?: string;
}

export interface WorkspaceExportReviewModalProps {
  unconfirmedReviewPages: PageReviewInfo[];
  pendingExportAction?: (() => void) | null;
  pages: WorkspaceExportPageItem[];
  cleaningResultsByPage: Map<string, PageCleaningResult>;
  exportSnapshotPages?: WorkspaceExportPageItem[] | null;
  pendingReviewIndices?: number[];
  onApproveExportPageInPlace: (pageUrl: string) => void;
  onSubstituteExportPageWithOriginal: (pageUrl: string) => void;
  onExcludeExportPage: (pageUrl: string) => void;
  onNavigateToReviewPage: (pageIndex: number) => void;
  onCancelReview: () => void;
  onProceedWithHold: () => void;
  onApproveAllPagesInPlace: () => void;
  onProceedWithExport: () => void;
}

export function WorkspaceExportReviewModal({
  unconfirmedReviewPages,
  pendingExportAction,
  pages,
  cleaningResultsByPage,
  exportSnapshotPages,
  pendingReviewIndices,
  onApproveExportPageInPlace,
  onSubstituteExportPageWithOriginal,
  onExcludeExportPage,
  onNavigateToReviewPage,
  onCancelReview,
  onProceedWithHold,
  onApproveAllPagesInPlace,
  onProceedWithExport,
}: WorkspaceExportReviewModalProps): ReactNode {
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalDialogA11y(true, onCancelReview, dialogRef);

  return (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-label="ยืนยันก่อนส่งออก"
      onClick={onCancelReview}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-surface border border-border shadow-2xl rounded-2xl max-w-2xl w-full p-5 flex flex-col gap-4"
      >
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-amber-500/15 text-amber-400 flex-shrink-0">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-base font-bold text-foreground">
              มีหน้าที่ต้องได้รับการยืนยันก่อน Export
            </h2>
            <p className="text-xs text-muted mt-1 leading-relaxed">
              ตรวจหน้าที่ระบุหรือกลับไปแก้ก่อนก็ได้ หากต้องการไฟล์ทันที เลือกส่งออกภาพและคำแปลปัจจุบันทั้งที่มีจุดค้างได้
            </p>
          </div>
        </div>

        <div className="max-h-60 overflow-y-auto border border-border/60 rounded-xl divide-y divide-border/40 bg-background/50">
          {unconfirmedReviewPages.map((p) => (
            <div key={`export-page-${p.pageIndex}`} className="flex items-center justify-between p-3 text-xs">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="font-semibold text-foreground">
                  หน้า {p.pageIndex + 1}
                </span>
                <span className="text-muted truncate max-w-[150px]">
                  ({p.pageName})
                </span>
                <div className="flex flex-wrap items-center gap-1">
                  {p.hasNoTranslation && (
                    <span
                      data-testid={`export-no-translation-${p.pageIndex}`}
                      className="px-1.5 py-0.5 rounded bg-red-500/15 text-red-500 text-[10px] font-medium"
                    >
                      หน้า {p.pageIndex + 1} ยังไม่มีคำแปล
                    </span>
                  )}
                  {(p.severeRemnantCount ?? 0) > 0 && (
                    <span
                      data-testid={`export-severe-remnant-${p.pageIndex}`}
                      className="px-1.5 py-0.5 rounded bg-red-500/15 text-red-500 text-[10px] font-medium"
                    >
                      ข้อความต้นฉบับหลงเหลือระดับรุนแรง {p.severeRemnantCount} จุด
                    </span>
                  )}
                  {p.scriptIssueCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-red-500/15 text-red-500 text-[10px] font-medium">
                      ตัวอักษรภาษาอื่นปน {p.scriptIssueCount} จุด (ยืนยันผ่านไม่ได้)
                    </span>
                  )}
                  {p.unverifiedReviewCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-orange-500/15 text-orange-500 text-[10px] font-medium">
                      ยังไม่ได้ตรวจกับต้นฉบับ {p.unverifiedReviewCount} จุด
                    </span>
                  )}
                  {p.targetUnconfirmed && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 text-[10px] font-medium">
                      ยังไม่ยืนยันภาษาของหน้า
                    </span>
                  )}
                  {p.backgroundBlocked && !(p.severeRemnantCount ?? 0) && (
                    <span className="px-1.5 py-0.5 rounded bg-red-500/15 text-red-500 text-[10px] font-medium">
                      {cleaningResultsByPage.get(p.pageUrl)?.cleanUrl
                        ? "พบร่องรอยต้องตรวจในภาพพื้นหลัง"
                        : `หน้า ${p.pageIndex + 1} ยังไม่ได้คลีนภาพ`}
                    </span>
                  )}
                  {p.missingTranslationCount > 0 && !p.hasNoTranslation && (
                    <span className="px-1.5 py-0.5 rounded bg-red-500/15 text-red-500 text-[10px] font-medium">
                      ยังไม่มีคำแปล {p.missingTranslationCount} บริเวณ
                    </span>
                  )}
                  {p.hasUncertainCleaning && (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 text-[10px] font-medium">
                      การคลีนไม่แน่นอน
                    </span>
                  )}
                  {p.hasUncertainTranslation && (
                    <span className="px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-500 text-[10px] font-medium">
                      คำแปลควรตรวจสอบ
                    </span>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-1.5 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => onApproveExportPageInPlace(p.pageUrl)}
                  className="px-2 py-1 rounded border border-emerald-500/50 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-[11px] font-semibold transition-colors cursor-pointer"
                >
                  อนุมัติหน้านี้
                </button>
                {p.hasHardBlockers && (
                  <button
                    type="button"
                    onClick={() => onSubstituteExportPageWithOriginal(p.pageUrl)}
                    className="px-2 py-1 rounded border border-border hover:bg-surface text-[11px] font-medium transition-colors cursor-pointer"
                  >
                    ส่งออกเป็นต้นฉบับ
                  </button>
                )}
                {p.hasHardBlockers && pendingReviewIndices === undefined && (
                  <button
                    type="button"
                    onClick={() => onExcludeExportPage(p.pageUrl)}
                    className="px-2 py-1 rounded border border-border hover:bg-surface text-[11px] font-medium transition-colors cursor-pointer"
                  >
                    ตัดหน้านี้ออก
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onNavigateToReviewPage(p.pageIndex)}
                  className="px-2 py-1 rounded border border-border hover:bg-surface text-[11px] font-medium transition-colors cursor-pointer"
                >
                  ไปที่หน้านี้
                </button>
              </div>
            </div>
          ))}
        </div>

        {unconfirmedReviewPages.length === 0 && (
          <p className="text-xs text-muted">
            ทั้งหมดถูกตรวจเรียบร้อยแล้ว กดปุ่มส่งออกเพื่อดำเนินการต่อ
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-border/50">
          <button
            type="button"
            onClick={onCancelReview}
            className="px-4 py-2 rounded-xl border border-border hover:bg-surface text-xs font-semibold text-muted hover:text-foreground transition-colors cursor-pointer"
          >
            ยกเลิก
          </button>
          {pendingExportAction && unconfirmedReviewPages.length > 0 && (
            <button
              type="button"
              onClick={onProceedWithHold}
              className="px-3 py-2 rounded-xl border border-amber-500/60 bg-amber-500/10 hover:bg-amber-500/20 text-amber-200 text-xs font-semibold transition-colors cursor-pointer"
            >
              ส่งออกภาพและคำแปลปัจจุบัน แม้มีจุดค้าง
            </button>
          )}
          {unconfirmedReviewPages.some((p) => p.hasHardBlockers) && (
            <button
              type="button"
              onClick={onApproveAllPagesInPlace}
              className="px-3.5 py-2 rounded-xl border border-emerald-500/60 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-xs font-semibold transition-colors cursor-pointer"
            >
              อนุมัติจุดค้างทุกหน้า
            </button>
          )}
          {unconfirmedReviewPages.some((p) => p.hasHardBlockers) && (
            <p className="text-[11px] text-muted max-w-[220px] text-right">
              ทางเลือกส่งออกปัจจุบันจะรวมหน้าที่มีจุดค้างตามภาพและคำแปลที่เห็น
            </p>
          )}
          <button
            type="button"
            disabled={unconfirmedReviewPages.some((p) => {
              const snapshotList = exportSnapshotPages ?? pages;
              const pageItem = snapshotList[p.pageIndex];
              const missingCleanAsset =
                normalizePageExportSource(pageItem?.exportSource) === "clean" &&
                !cleaningResultsByPage.get(p.pageUrl)?.cleanUrl;
              return (
                p.scriptIssueCount > 0 ||
                p.targetUnconfirmed ||
                p.unverifiedReviewCount > 0 ||
                missingCleanAsset
              );
            })}
            onClick={onProceedWithExport}
            className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-primary-content text-xs font-semibold shadow-md transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {unconfirmedReviewPages.length === 0 ? "ดำเนินการ Export ต่อ" : "ยืนยันทุกหน้าและดำเนินการ Export"}
          </button>
        </div>
      </div>
    </div>
  );
}
