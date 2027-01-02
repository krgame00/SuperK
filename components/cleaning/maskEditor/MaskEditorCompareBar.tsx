"use client";

import type { Dispatch, ReactElement, SetStateAction } from "react";
import { Loader2, Sparkles } from "lucide-react";
import type { AiMaskAuditResult, AiMaskViewMode } from "@/lib/cleaning/aiMaskInspector";
import type { CleaningRegion } from "@/lib/cleaning/types";

export interface MaskEditorCompareBarProps {
  sourceUrl: string;
  cleanUrl?: string;
  comparison: "original" | "cleaned";
  setComparison: Dispatch<SetStateAction<"original" | "cleaned">>;
  isSubmitting: boolean;
  isAuditingAi: boolean;
  isRequestingGeminiMask: boolean;
  selectedRegion: CleaningRegion | undefined;
  canvasSize: { width: number; height: number };
  aiAudit: AiMaskAuditResult | null;
  aiViewMode: AiMaskViewMode;
  handleCloseAiAudit: () => void;
  handleRunAiMaskAudit: () => void;
  handleAskGeminiMaskReview: () => void;
  handleSelectAiViewMode: (mode: AiMaskViewMode) => void;
  handleApplyAiSuggestedMask: () => void;
  commitAiSuggestedMaskToCanvas: () => ImageData | null;
  handleOneClickClean: (overrideMask?: ImageData) => Promise<void>;
}

export function MaskEditorCompareBar({
  sourceUrl,
  cleanUrl,
  comparison,
  setComparison,
  isSubmitting,
  isAuditingAi,
  isRequestingGeminiMask,
  selectedRegion,
  canvasSize,
  aiAudit,
  aiViewMode,
  handleCloseAiAudit,
  handleRunAiMaskAudit,
  handleAskGeminiMaskReview,
  handleSelectAiViewMode,
  handleApplyAiSuggestedMask,
  commitAiSuggestedMaskToCanvas,
  handleOneClickClean,
}: MaskEditorCompareBarProps): ReactElement {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 border-b border-border px-2.5 py-1.5 sm:px-4 sm:py-2" aria-label="เปรียบเทียบภาพ">
        <div className="flex flex-wrap items-center gap-2">
          {cleanUrl && (["original", "cleaned"] as const).map(view => (
            <button
              key={view}
              type="button"
              aria-pressed={comparison === view}
              onClick={() => setComparison(view)}
              className={comparison === view ? "rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-content" : "rounded-md px-3 py-1.5 text-xs text-muted hover:bg-surface-hover hover:text-foreground"}
            >
              {view === "original" ? "ภาพเดิม" : "ภาพที่คลีนแล้ว"}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isSubmitting || isAuditingAi || !selectedRegion || !canvasSize.width}
            onClick={aiAudit ? handleCloseAiAudit : handleRunAiMaskAudit}
            title={
              !selectedRegion
                ? "กรุณาเลือกพื้นที่ข้อความ (Region) ก่อนกดตรวจ"
                : aiAudit
                ? "ปิดโหมดเปรียบเทียบ AI Mask"
                : "วิเคราะห์และตรวจเทียบ Mask อัตโนมัติด้วย AI"
            }
            aria-label={aiAudit ? "ปิดโหมดเปรียบเทียบ AI Mask" : "AI ตรวจ/เทียบ Mask"}
            className={`flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              aiAudit
                ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30"
                : "border-primary/40 bg-primary/10 text-primary-text hover:bg-primary/20"
            } disabled:opacity-40 disabled:cursor-not-allowed`}
          >
            {isAuditingAi ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            <span>
              {isAuditingAi
                ? "กำลังตรวจ AI Mask…"
                : aiAudit
                ? "กำลังเทียบ AI Mask"
                : "AI ตรวจ/เทียบ Mask"}
            </span>
          </button>

          <button
            type="button"
            disabled={isSubmitting || isRequestingGeminiMask || isAuditingAi || !selectedRegion || !canvasSize.width}
            onClick={handleAskGeminiMaskReview}
            title={
              !selectedRegion
                ? "กรุณาเลือกพื้นที่ข้อความ (Region) ก่อนขอคำแนะนำจาก Gemini"
                : isRequestingGeminiMask
                ? "Gemini กำลังวิเคราะห์จุดนี้…"
                : "ส่งภาพจุดนี้ให้ Gemini Vision วิเคราะห์"
            }
            aria-label="ให้ Gemini วิเคราะห์จุดนี้"
            className="flex items-center gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary-text transition-colors hover:bg-primary/20 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {isRequestingGeminiMask ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            <span>{isRequestingGeminiMask ? "Gemini กำลังดู…" : "ให้ Gemini วิเคราะห์จุดนี้"}</span>
          </button>
        </div>
      </div>

      {aiAudit && (
        <div
          role="region"
          aria-label="ผลเปรียบเทียบ AI Mask"
          className="flex max-h-[28dvh] overflow-y-auto sm:max-h-none sm:overflow-visible flex-col gap-2 border-b border-emerald-500/30 bg-emerald-950/25 px-2.5 py-2 sm:px-4 sm:py-2.5 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-emerald-500/20 px-2 py-0.5 font-semibold text-emerald-300">
                {aiAudit.source === "hybrid-gemini" ? "Hybrid (Local + Gemini Vision)" : "Local Smart AI"}
              </span>
              <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-emerald-200">
                สีเขียว = ควรลบเพิ่ม +{aiAudit.stats.addedCount.toLocaleString()} px
              </span>
              <span className="rounded bg-sky-500/15 px-2 py-0.5 text-sky-200">
                สีฟ้า = ควรเว้น/กู้คืน -{aiAudit.stats.removedCount.toLocaleString()} px
              </span>
              <span className="text-muted">
                (ตรงกัน {aiAudit.stats.matchPercent}%)
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex items-center gap-1 rounded-md border border-border/80 bg-background/80 p-0.5">
                {([
                  { id: "diff", label: "เทียบจุดต่าง (Diff)" },
                  { id: "current", label: "Mask เดิม" },
                  { id: "ai", label: "Mask ของ AI" },
                ] as const).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={aiViewMode === tab.id}
                    onClick={() => handleSelectAiViewMode(tab.id)}
                    className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      aiViewMode === tab.id
                        ? "bg-emerald-500 text-emerald-950 font-bold"
                        : "text-muted hover:text-foreground"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleApplyAiSuggestedMask}
                className="rounded-md bg-emerald-500/25 border border-emerald-400/50 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/35"
              >
                นำ Mask ของ AI มาใช้
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  const committed = commitAiSuggestedMaskToCanvas();
                  if (committed) void handleOneClickClean(committed);
                }}
                className="rounded-md bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-emerald-950 hover:brightness-110"
              >
                ใช้ AI + คลีนจุดนี้เลย
              </button>
              <button
                type="button"
                onClick={handleCloseAiAudit}
                className="rounded-md px-2 py-1 text-[11px] text-muted hover:bg-surface hover:text-foreground"
              >
                ปิดผลเทียบ
              </button>
            </div>
          </div>
          <p className="text-[11px] text-emerald-100/90">
            {aiAudit.summary}
          </p>
          {cleanUrl && selectedRegion && canvasSize.width > 0 && canvasSize.height > 0 && (() => {
            const r = selectedRegion.rect;
            const maxW = 160;
            const maxH = 92;
            const scale = Math.min(
              1.25,
              maxW / Math.max(1, r.width),
              maxH / Math.max(1, r.height),
            );
            const previewW = Math.max(32, Math.round(r.width * scale));
            const previewH = Math.max(28, Math.round(r.height * scale));
            const bgW = Math.round(canvasSize.width * scale);
            const bgH = Math.round(canvasSize.height * scale);
            const bgX = -Math.round(r.x * scale);
            const bgY = -Math.round(r.y * scale);
            return (
              <div
                data-testid="ai-mask-inline-comparison"
                className="flex flex-wrap items-center gap-3 pt-1"
              >
                {([
                  ["ภาพเดิม (จุดที่เลือก)", sourceUrl, "original"],
                  ["ภาพคลีนปัจจุบัน", cleanUrl, "cleaned"],
                ] as const).map(([label, url, modeKey]) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setComparison(modeKey)}
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                      comparison === modeKey
                        ? "border-emerald-400/70 bg-emerald-500/15"
                        : "border-border/60 bg-background/70 hover:border-emerald-400/40"
                    }`}
                  >
                    <div
                      aria-hidden="true"
                      className="rounded border border-border/70 bg-neutral-900 shrink-0"
                      style={{
                        width: `${previewW}px`,
                        height: `${previewH}px`,
                        backgroundImage: `url("${url}")`,
                        backgroundRepeat: "no-repeat",
                        backgroundSize: `${bgW}px ${bgH}px`,
                        backgroundPosition: `${bgX}px ${bgY}px`,
                      }}
                    />
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[11px] font-semibold text-emerald-100">{label}</span>
                      <span className="text-[10px] text-muted">คลิกเพื่อสลับภาพหลัก</span>
                    </div>
                  </button>
                ))}
              </div>
            );
          })()}
        </div>
      )}
    </>
  );
}
