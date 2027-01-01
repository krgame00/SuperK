"use client";

import { useRef, useState, type ReactElement } from "react";
import { AlertTriangle, CheckCircle2, ClipboardCheck, X } from "lucide-react";
import { useModalDialogA11y } from "@/hooks/useModalDialogA11y";
import {
  PAGE_READINESS_META,
  PAGE_READINESS_ORDER,
  type BookReadinessSummary,
  type PageReadinessStatus,
} from "@/lib/workspace/pageReadiness";

export interface BookReadinessSummaryModalProps {
  isOpen: boolean;
  summary: BookReadinessSummary;
  onClose: () => void;
  onJumpToPage: (pageIndex: number) => void;
}

export function BookReadinessSummaryModal({
  isOpen,
  summary,
  onClose,
  onJumpToPage,
}: BookReadinessSummaryModalProps): ReactElement | null {
  const [filterStatus, setFilterStatus] = useState<PageReadinessStatus | "all" | "pending">("pending");
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalDialogA11y(isOpen, onClose, dialogRef);

  if (!isOpen) return null;

  const filteredPages = summary.pages.filter((page) => {
    if (filterStatus === "all") return true;
    if (filterStatus === "pending") return page.status !== "ready";
    return page.status === filterStatus;
  });

  const pendingCount = summary.totalPages - summary.counts.ready;

  return (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-[105] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="book-readiness-modal-title"
      onClick={onClose}
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="bg-surface border border-border shadow-2xl rounded-2xl max-w-2xl w-full max-h-[82vh] flex flex-col overflow-hidden"
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-border/60">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-xl bg-primary/15 text-primary-text flex-shrink-0">
              <ClipboardCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="book-readiness-modal-title" className="text-base font-bold text-foreground">
                สรุปความสมบูรณ์ทั้งเล่ม ({summary.totalPages} หน้า)
              </h2>
              <p className="text-xs text-muted mt-0.5">
                {pendingCount === 0
                  ? "ทุกหน้าพร้อมส่งออกแล้ว"
                  : `ยังเหลืออีก ${pendingCount} หน้าที่ยังไม่พร้อมส่งออก — กดที่รายการเพื่อกระโดดไปหน้านั้นทันที`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างสรุปความสมบูรณ์"
            className="p-1.5 rounded-lg text-muted hover:text-foreground hover:bg-background transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Status counts summary cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 px-5 pt-4 pb-3 border-b border-border/40 bg-background/40">
          {PAGE_READINESS_ORDER.map((status) => {
            const meta = PAGE_READINESS_META[status];
            const count = summary.counts[status];
            const isActive = filterStatus === status;
            return (
              <button
                key={status}
                type="button"
                data-testid={`readiness-summary-card-${status}`}
                onClick={() => setFilterStatus(isActive ? "all" : status)}
                className={`flex flex-col items-start rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer ${
                  isActive
                    ? "border-primary bg-primary/10"
                    : "border-border/60 bg-surface hover:border-border"
                }`}
              >
                <span className="flex items-center gap-1.5 text-[11px] font-medium text-muted">
                  <span className={`h-2 w-2 rounded-full ${meta.dotClassName}`} aria-hidden="true" />
                  {meta.label}
                </span>
                <span className="mt-1 text-lg font-bold text-foreground tabular-nums">
                  {count} <span className="text-xs font-normal text-muted">หน้า</span>
                </span>
              </button>
            );
          })}
        </div>

        {/* Filter bar */}
        <div className="flex items-center justify-between gap-2 px-5 py-2.5 border-b border-border/40 text-xs">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFilterStatus("pending")}
              className={`px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer ${
                filterStatus === "pending"
                  ? "bg-primary text-primary-content"
                  : "bg-background text-muted hover:text-foreground"
              }`}
            >
              เฉพาะหน้าที่ยังค้าง ({pendingCount})
            </button>
            <button
              type="button"
              onClick={() => setFilterStatus("all")}
              className={`px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer ${
                filterStatus === "all"
                  ? "bg-primary text-primary-content"
                  : "bg-background text-muted hover:text-foreground"
              }`}
            >
              ทั้งหมด ({summary.totalPages})
            </button>
          </div>
          {summary.blockingPagesForTranslatedExport.length > 0 && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-400">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              ติดเงื่อนไขส่งออก {summary.blockingPagesForTranslatedExport.length} หน้า
            </span>
          )}
        </div>

        {/* Page rows */}
        <div className="flex-1 overflow-y-auto px-5 py-3 space-y-2">
          {filteredPages.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 text-center text-xs text-muted gap-2">
              <CheckCircle2 className="h-7 w-7 text-emerald-500" aria-hidden="true" />
              <p>ไม่มีหน้าค้างในหมวดนี้</p>
            </div>
          ) : (
            filteredPages.map((page) => {
              const meta = PAGE_READINESS_META[page.status];
              return (
                <button
                  key={`readiness-row-${page.pageIndex}`}
                  type="button"
                  data-testid={`readiness-jump-page-${page.pageIndex}`}
                  onClick={() => {
                    onJumpToPage(page.pageIndex);
                    onClose();
                  }}
                  className="w-full flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-background/60 hover:bg-background hover:border-primary/60 px-3.5 py-2.5 text-left transition-colors cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-foreground">
                        หน้า {page.pageNumber}
                      </span>
                      <span className="text-[11px] text-muted truncate max-w-[180px]">
                        ({page.pageName})
                      </span>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${meta.badgeClassName}`}
                      >
                        {meta.label}
                      </span>
                    </div>
                    <p className="text-[11px] text-muted mt-1 leading-relaxed">
                      {page.pendingSummary}
                    </p>
                  </div>
                  <span className="flex-shrink-0 text-[11px] font-semibold text-primary-text">
                    ไปที่หน้านี้ →
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
