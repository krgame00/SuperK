import { ArrowDown, ArrowUp, Brush, ChevronDown, ChevronUp, Eraser } from "lucide-react";

import type { CleaningHookError } from "@/hooks/useCleaning";
import type { CleaningProgress } from "@/lib/cleaning/types";
import {
  WORKSPACE_LAYER_LABELS,
  type WorkspaceLayer,
} from "@/lib/workspace/layerLabels";

export type { WorkspaceLayer };

interface CleaningToolbarProps {
  hasPage: boolean;
  hasResult: boolean;
  hasTranslated: boolean;
  layer: WorkspaceLayer;
  onClean: () => void;
  onEditMask: () => void;
  onLayerChange: (layer: WorkspaceLayer) => void;
  progress?: CleaningProgress;
  error?: CleaningHookError;
  className?: string;
  position?: "top" | "bottom";
  onTogglePosition?: () => void;
  onCollapse?: () => void;
  /** On desktop outside focus mode, header owns layer switching and clean run commands. */
  desktopOwnedByHeader?: boolean;
  children?: React.ReactNode;
}

const primaryLayers: Array<{
  value: Exclude<WorkspaceLayer, "mask">;
  label: string;
  shortLabel: string;
  title: string;
}> = [
  { value: "original", ...WORKSPACE_LAYER_LABELS.original },
  { value: "clean", ...WORKSPACE_LAYER_LABELS.clean },
  { value: "translated", ...WORKSPACE_LAYER_LABELS.translated },
];

const tabBaseClass =
  "relative h-7 rounded-md px-2 sm:px-2.5 text-xs font-medium transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-35 select-none shrink-0";

export function CleaningToolbar({
  hasPage,
  hasResult,
  hasTranslated,
  layer,
  onClean,
  onEditMask,
  onLayerChange,
  progress,
  error,
  className,
  position = "top",
  onTogglePosition,
  onCollapse,
  desktopOwnedByHeader = false,
  children,
}: CleaningToolbarProps) {
  const isRunning = Boolean(progress);
  const hasLeadingStatus = Boolean(progress || error);
  return (
    <section
      aria-label="เครื่องมือคลีนข้อความ"
      className={
        className ??
        "relative z-30 flex flex-wrap w-full max-w-7xl items-center justify-between gap-x-1.5 gap-y-1.5 sm:gap-x-2 rounded-lg border border-border bg-surface px-2 sm:px-3 py-1.5 transition-colors duration-150 overflow-visible"
      }
    >
      <div className="flex flex-wrap min-w-0 items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={onClean}
          disabled={!hasPage || isRunning}
          title="คลีนข้อความออกจากภาพ (Inpainting)"
          aria-label="คลีนข้อความ"
          className={`${desktopOwnedByHeader ? "lg:hidden " : ""}inline-flex h-7.5 items-center gap-1 sm:gap-1.5 rounded-lg border border-border bg-surface-hover px-2.5 text-xs font-semibold text-foreground transition-colors duration-150 hover:bg-surface-active cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-40 shrink-0 whitespace-nowrap`}
        >
          {isRunning ? (
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent motion-reduce:animate-none" />
          ) : (
            <Eraser className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          )}
          <span className="hidden sm:inline">คลีนข้อความ</span>
          <span className="sm:hidden">คลีน</span>
        </button>
        {progress && (
          <p className="text-xs font-medium text-foreground flex items-center gap-1.5 bg-surface-hover/80 px-2 py-0.5 rounded-md shrink-0" aria-live="polite">
            <span className="inline-block w-2 h-2 rounded-full bg-primary animate-pulse" />
            <span>
              {progress.stage === "queued"
                ? `คิวที่ ${progress.queuePosition ?? 1} • รอ ${formatWaitTime(progress.elapsedMs)}`
                : `${stageLabel(progress.stage)} · ${progress.completedRegions}/${progress.totalRegions} · ${(progress.elapsedMs / 1000).toFixed(1)}s`}
            </span>
          </p>
        )}
        {error?.recovery === "start-local-service" && (
          <p className="max-w-[46ch] text-xs font-medium text-red-400 bg-red-500/10 border border-red-500/20 px-2.5 py-1 rounded-md" role="alert">
            เปิด <code>SuperK-Launcher.vbs</code> แล้วลองอีกครั้ง (watchdog จะเฝ้าบริการให้เอง)
          </p>
        )}
        {error && error.recovery === "reclean" && (
          <div className="flex items-center gap-1.5 text-xs font-medium text-amber-300 bg-amber-500/10 border border-amber-500/20 px-2.5 py-1 rounded-md" role="alert">
            <span>{error.message || "ไฟล์ภาพคลีนเดิมไม่อยู่ในเครื่อง กรุณากดคลีนข้อความใหม่อีกครั้ง"}</span>
            <button
              type="button"
              onClick={onClean}
              className="underline hover:text-white font-semibold cursor-pointer ml-1"
            >
              กดคลีนใหม่
            </button>
          </div>
        )}
        {error && error.recovery !== "start-local-service" && error.recovery !== "reclean" && (
          <p className="max-w-[46ch] text-xs font-medium text-red-400 bg-red-500/10 border border-red-500/20 px-2.5 py-1 rounded-md" role="alert">
            {error.message || "การคลีนภาพล้มเหลว กรุณาลองใหม่อีกครั้ง"}
          </p>
        )}
        {children && (
          <div
            className={`flex flex-wrap min-w-0 items-center gap-1.5 sm:gap-2 border-l border-border pl-1.5 sm:pl-2 ${
              desktopOwnedByHeader && !hasLeadingStatus ? "lg:border-l-0 lg:pl-0" : ""
            }`}
          >
            {children}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 ml-auto">
        <div
          className={`${desktopOwnedByHeader ? "lg:hidden " : ""}inline-flex items-center gap-0.5 rounded-lg bg-background p-0.5 border border-border shrink-0`}
          role="tablist"
          aria-label="เลือกเลเยอร์ภาพหลัก"
        >
          {primaryLayers.map((item) => {
            const isSelected = layer === item.value;
            const isDisabled =
              (item.value === "clean" && !hasResult) ||
              (item.value === "translated" && !hasTranslated);
            const disabledReason =
              item.value === "translated" && !hasTranslated
                ? "ยังไม่มีคำแปลสำหรับหน้านี้"
                : item.value === "clean" && !hasResult
                  ? "ยังไม่มีภาพคลีนสำหรับหน้านี้"
                  : item.label;
            return (
              <button
                key={item.value}
                type="button"
                role="tab"
                aria-label={item.label}
                title={disabledReason}
                aria-selected={isSelected}
                onClick={() => onLayerChange(item.value)}
                disabled={isDisabled}
                className={`${tabBaseClass} ${
                  isSelected
                    ? "bg-surface-hover text-foreground font-semibold shadow-[inset_0_-2px_0_var(--primary)]"
                    : "text-muted hover:text-foreground hover:bg-surface-hover/60"
                }`}
              >
                <span className="hidden lg:inline">{item.label}</span>
                <span className="lg:hidden">{item.shortLabel}</span>
              </button>
            );
          })}
          <button
            key="mask"
            type="button"
            role="tab"
            aria-label={WORKSPACE_LAYER_LABELS.mask.label}
            title={!hasResult ? "ยังไม่มีมาสก์สำหรับหน้านี้" : WORKSPACE_LAYER_LABELS.mask.title}
            aria-selected={layer === "mask"}
            onClick={() => onLayerChange("mask")}
            disabled={!hasResult}
            className={`${tabBaseClass} ${
              layer === "mask"
                ? "bg-surface-hover text-foreground font-semibold shadow-[inset_0_-2px_0_var(--primary)]"
                : "text-muted hover:text-foreground hover:bg-surface-hover/60"
            }`}
          >
            {WORKSPACE_LAYER_LABELS.mask.label}
          </button>
        </div>

        {(!desktopOwnedByHeader || hasResult) && (
          <button
            type="button"
            onClick={onEditMask}
            disabled={!hasResult}
            aria-label="เปิดหน้าต่างแก้ไข Mask"
            className="inline-flex h-7.5 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors duration-150 hover:bg-surface-hover cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-35 shrink-0"
          >
            <Brush className="h-3.5 w-3.5 text-muted shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">แก้ Mask</span>
            <span className="sm:hidden">Mask</span>
          </button>
        )}

        {(onTogglePosition || onCollapse) && (
          <div className="flex items-center gap-0.5 border-l border-border pl-1.5 shrink-0">
            {onTogglePosition && (
              <button
                type="button"
                onClick={onTogglePosition}
                title={position === "top" ? "ย้ายแถบไปด้านล่าง" : "ย้ายแถบไปด้านบน"}
                aria-label={position === "top" ? "ย้ายแถบไปด้านล่าง" : "ย้ายแถบไปด้านบน"}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted transition-colors duration-150 hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer shrink-0"
              >
                {position === "top" ? (
                  <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            )}

            {onCollapse && (
              <button
                type="button"
                onClick={onCollapse}
                title="ย่อแถบเครื่องมือ (กด Ctrl+B)"
                aria-label="ย่อแถบเครื่องมือ"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted transition-colors duration-150 hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer shrink-0"
              >
                {position === "top" ? (
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

export function formatWaitTime(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

export function stageLabel(stage: CleaningProgress["stage"]): string {
  const labels = {
    queued: "รอคิว",
    detecting: "ตรวจข้อความ",
    refining: "เก็บขอบ Mask",
    cleaning: "ซ่อมพื้นภาพ",
    verifying: "ตรวจคราบ",
    encoding: "บันทึกภาพ",
    complete: "เสร็จแล้ว",
  };
  return labels[stage];
}
