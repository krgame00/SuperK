"use client";

import type { ReactNode } from "react";
import { Globe, Loader2, Sparkles } from "lucide-react";

export interface ReviewIssuePoint {
  index: number;
  pointId: string;
  characters?: string;
  suggestion?: string;
  hasSource?: boolean;
  humanConfirmable?: boolean;
}

export interface ReviewIssuePage {
  pageIndex: number;
  pageUrl: string;
  targetUnconfirmed?: boolean;
  scriptIssues: ReviewIssuePoint[];
  unverified: ReviewIssuePoint[];
}

export interface LegacyTargetConfirmModalProps {
  legacyTargetPages: { pageIndex: number; pageUrl: string }[];
  targetLang: string;
  onPostponeLegacyTarget: () => void;
  onConfirmLegacyTarget: () => void;
}

export function LegacyTargetConfirmModal({
  legacyTargetPages,
  targetLang,
  onPostponeLegacyTarget,
  onConfirmLegacyTarget,
}: LegacyTargetConfirmModalProps): ReactNode {
  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-in fade-in duration-150"
      onClick={onPostponeLegacyTarget}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="ยืนยันภาษาปลายทางของงานเก่า"
        onClick={(e) => e.stopPropagation()}
        className="bg-surface border border-border shadow-2xl rounded-2xl max-w-lg w-full p-5 flex flex-col gap-4"
      >
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-primary/15 text-primary flex-shrink-0">
            <Globe className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-base font-bold text-foreground">ยืนยันภาษาปลายทางของงานเก่า</h2>
            <p className="text-xs text-muted mt-1 leading-relaxed">
              งานเก่าต้องยืนยันภาษาครั้งแรกก่อนตรวจสอบ — ระบบแนะนำภาษาไทย (Thai) หน้าที่เคยบันทึกภาษาไว้แล้วจะคงภาษาของตัวเอง และการเปลี่ยนภาษาในงานถัดไปจะไม่มีผลกับงานที่บันทึกไว้
            </p>
          </div>
        </div>
        <div className="max-h-48 overflow-y-auto border border-border/60 rounded-xl divide-y divide-border/40 bg-background/50">
          {legacyTargetPages.map((page) => (
            <div key={`legacy-page-${page.pageIndex}`} className="px-3 py-2 text-xs text-foreground">
              หน้า {page.pageIndex + 1}
            </div>
          ))}
        </div>
        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-border/50">
          <button
            type="button"
            onClick={onPostponeLegacyTarget}
            className="px-4 py-2 rounded-xl border border-border hover:bg-surface text-xs font-semibold text-muted hover:text-foreground transition-colors cursor-pointer"
          >
            ยืนยันภายหลัง
          </button>
          <button
            type="button"
            onClick={onConfirmLegacyTarget}
            className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-primary-content text-xs font-semibold shadow-md transition-colors cursor-pointer"
          >
            ยืนยันใช้ภาษา {targetLang}
          </button>
        </div>
      </div>
    </div>
  );
}

export interface ActionableReviewListModalProps {
  reviewIssues: ReviewIssuePage[];
  isRepairingBook?: boolean;
  operationBusy?: boolean;
  onCancelWholeBookRepair?: () => void;
  onApplyAllSuggestedReviews?: () => void;
  onRepairWholeBook?: () => void;
  onConfirmLegacyTargetFromReview?: () => void;
  onNavigateToReviewIssuePage?: (pageIndex: number) => void;
  onConfirmPointReview?: (pageUrl: string, pointIndex: number, useSuggestion?: boolean) => void;
  onCloseReviewIssues?: () => void;
}

export function ActionableReviewListModal({
  reviewIssues,
  isRepairingBook,
  operationBusy,
  onCancelWholeBookRepair,
  onApplyAllSuggestedReviews,
  onRepairWholeBook,
  onConfirmLegacyTargetFromReview,
  onNavigateToReviewIssuePage,
  onConfirmPointReview,
  onCloseReviewIssues,
}: ActionableReviewListModalProps): ReactNode {
  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-in fade-in duration-150"
      onClick={onCloseReviewIssues}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="รายการตรวจคำแปลที่ต้องดำเนินการ"
        onClick={(e) => e.stopPropagation()}
        className="bg-surface border border-border shadow-2xl rounded-2xl max-w-xl w-full p-5 flex flex-col gap-4"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-bold text-foreground">รายการตรวจคำแปลที่ต้องดำเนินการ</h2>
          <div className="flex items-center gap-2">
            {isRepairingBook && onCancelWholeBookRepair && (
              <button
                type="button"
                onClick={onCancelWholeBookRepair}
                aria-label="ยกเลิกการแก้ทั้งเล่ม"
                className="px-3 py-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-400 text-xs font-semibold cursor-pointer"
              >
                ยกเลิก
              </button>
            )}
            {onApplyAllSuggestedReviews && reviewIssues.some((p) => p.unverified.some((pt) => pt.suggestion)) && (
              <button
                type="button"
                onClick={onApplyAllSuggestedReviews}
                disabled={isRepairingBook || operationBusy}
                aria-label="ใช้คำแปลที่เกลาทั้งหมด"
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-md transition-colors cursor-pointer disabled:opacity-40 flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>ใช้คำแปลที่เกลาทั้งหมด</span>
              </button>
            )}
            {onRepairWholeBook && (
              <button
                type="button"
                onClick={onRepairWholeBook}
                disabled={isRepairingBook || operationBusy}
                aria-label="แก้ตัวอักษรปนทั้งเล่ม"
                className="px-3 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-primary-content text-xs font-semibold shadow-md transition-colors cursor-pointer disabled:opacity-40 flex items-center gap-1.5"
              >
                {isRepairingBook ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                แก้ตัวอักษรปนทั้งเล่ม
              </button>
            )}
          </div>
        </div>
        <p className="text-xs text-muted leading-relaxed">
          จุดที่มีตัวอักษรภาษาอื่นปนต้องแก้ไขหรือสั่งแก้ทั้งเล่มก่อนส่งออก และยืนยันเองไม่ได้ · จุดที่สคริปต์ผ่านแต่ยังไม่ได้ตรวจด้วย AI สามารถยืนยันเองได้เมื่อเทียบกับต้นฉบับแล้ว
        </p>
        <div className="max-h-80 overflow-y-auto border border-border/60 rounded-xl divide-y divide-border/40 bg-background/50">
          {reviewIssues.map((page) => (
            <div key={`review-page-${page.pageIndex}`} className="p-3 flex flex-col gap-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-foreground">หน้า {page.pageIndex + 1}</span>
                <div className="flex items-center gap-1.5">
                  {page.targetUnconfirmed && onConfirmLegacyTargetFromReview && (
                    <>
                      <span className="px-1.5 py-0.5 rounded bg-primary/15 text-primary-text text-[10px] font-medium">
                        ยืนยันภาษาของหน้าก่อน
                      </span>
                      <button
                        type="button"
                        onClick={onConfirmLegacyTargetFromReview}
                        className="px-2 py-1 rounded border border-primary/40 bg-primary/10 hover:bg-primary/20 text-primary-text text-[11px] font-medium transition-colors cursor-pointer"
                      >
                        ยืนยันภาษา
                      </button>
                    </>
                  )}
                  {onNavigateToReviewIssuePage && (
                    <button
                      type="button"
                      onClick={() => onNavigateToReviewIssuePage(page.pageIndex)}
                      className="px-2 py-1 rounded border border-border hover:bg-surface text-[11px] font-medium transition-colors cursor-pointer"
                    >
                      ไปที่หน้านี้
                    </button>
                  )}
                </div>
              </div>
              {page.scriptIssues.map((point) => (
                <div key={`script-${point.index}`} className="flex flex-wrap items-center gap-2 text-red-500">
                  <span className="font-medium">จุด #{point.pointId}</span>
                  <span>ตัวอักษรปน: {point.characters}</span>
                  <span className="text-muted">— เปิดแก้ไขข้อความเพื่อเทียบต้นฉบับ (ยืนยันผ่านไม่ได้)</span>
                </div>
              ))}
              {page.unverified.map((point) => (
                <div key={`unverified-${point.index}`} className="flex flex-wrap items-center gap-2 text-foreground">
                  <span className="font-medium">จุด #{point.pointId}</span>
                  <span className="text-muted">
                    {point.suggestion
                      ? `คำแนะนำ AI: "${point.suggestion}"`
                      : point.hasSource
                      ? "สคริปต์ผ่าน แต่ยังไม่ได้ตรวจบริบท"
                      : "ไม่มีข้อความต้นฉบับ กรุณาตรวจจากภาพ"}
                  </span>
                  {point.suggestion && onConfirmPointReview && (
                    <button
                      type="button"
                      onClick={() => onConfirmPointReview(page.pageUrl, point.index, true)}
                      aria-label={`ใช้คำแปลที่เกลาจุดที่ ${point.pointId}`}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-indigo-600/15 text-indigo-400 border border-indigo-500/30 text-xs font-medium hover:bg-indigo-600/25 transition-colors cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" aria-hidden="true" />
                      <span>ใช้คำแปลที่เกลา</span>
                    </button>
                  )}
                  {point.humanConfirmable && onConfirmPointReview && (
                    <button
                      type="button"
                      onClick={() => onConfirmPointReview(page.pageUrl, point.index)}
                      aria-label={`ยืนยันจุดที่ ${point.pointId} ตรงต้นฉบับ`}
                      className="px-2 py-1 rounded bg-emerald-600/15 text-emerald-500 border border-emerald-500/30 text-[11px] font-medium hover:bg-emerald-600/25 transition-colors cursor-pointer"
                    >
                      ยืนยันว่าตรงกับต้นฉบับ
                    </button>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
        <div className="flex items-center justify-end pt-2 border-t border-border/50">
          <button
            type="button"
            onClick={onCloseReviewIssues}
            className="px-4 py-2 rounded-xl border border-border hover:bg-surface text-xs font-semibold text-muted hover:text-foreground transition-colors cursor-pointer"
          >
            ปิด
          </button>
        </div>
      </div>
    </div>
  );
}

export interface TranslateBookConfirmModalProps {
  translateBookPagesCount?: number;
  onConfirmTranslateBook?: () => void;
  onCloseTranslateBookConfirm?: () => void;
}

export function TranslateBookConfirmModal({
  translateBookPagesCount,
  onConfirmTranslateBook,
  onCloseTranslateBookConfirm,
}: TranslateBookConfirmModalProps): ReactNode {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ยืนยันการแปลทุกหน้า + คลีน"
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in"
      onClick={onCloseTranslateBookConfirm}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-border bg-surface p-5 shadow-2xl flex flex-col gap-4"
      >
        <div className="flex items-center gap-2.5 text-foreground font-semibold text-base">
          <Sparkles className="h-5 w-5 text-amber-400 shrink-0" />
          <span>ยืนยันการแปลทุกหน้า + คลีน</span>
        </div>
        <div className="text-xs text-muted leading-relaxed flex flex-col gap-2">
          <p>ระบบจะทำการคลีนภาพ แปลทุกหน้า และจัดระเบียบบับเบิลทั้งเล่ม</p>
          <div className="rounded-xl border border-border/80 bg-background/80 p-3 flex flex-col gap-1.5 font-medium">
            <div className="flex justify-between text-foreground">
              <span>จำนวนหน้าทั้งหมด:</span>
              <span className="font-semibold">{translateBookPagesCount ?? 0} หน้า</span>
            </div>
            <div className="flex justify-between text-muted text-[11px]">
              <span>ประมาณการใช้ Token (ฐาน):</span>
              <span className="font-mono text-amber-400">
                ~{((translateBookPagesCount ?? 0) * 1500).toLocaleString()} – {((translateBookPagesCount ?? 0) * 3000).toLocaleString()} tokens
              </span>
            </div>
            <p className="text-[10px] text-muted/80">
              * ไม่รวมรอบตรวจคำแปล, ซ่อมสคริปต์, crop recovery และสรุปเรื่องย่ออัตโนมัติ
            </p>
          </div>
          <p className="text-[11px] text-muted/80">สามารถกดปุ่ม &quot;ยกเลิก&quot; บนแถบควบคุมหลักได้ตลอดเวลาเพื่อหยุดการทำงานระหว่างหน้า</p>
        </div>
        <div className="flex items-center justify-end gap-2 pt-1 border-t border-border/60">
          <button
            type="button"
            onClick={onCloseTranslateBookConfirm}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold text-muted hover:text-foreground hover:bg-surface-hover transition-colors cursor-pointer"
          >
            ยกเลิก
          </button>
          <button
            type="button"
            data-testid="confirm-translate-book-btn"
            onClick={() => {
              onCloseTranslateBookConfirm?.();
              onConfirmTranslateBook?.();
            }}
            className="px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-primary-content text-xs font-semibold shadow-md transition-colors cursor-pointer flex items-center gap-1.5"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>เริ่มแปลทุกหน้า + คลีน ({translateBookPagesCount ?? 0} หน้า)</span>
          </button>
        </div>
      </div>
    </div>
  );
}
