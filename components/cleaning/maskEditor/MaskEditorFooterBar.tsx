"use client";

import type { Dispatch, ReactElement, SetStateAction } from "react";
import { Eraser, Paintbrush, RotateCcw, Sparkles, Square, Trash2, Zap } from "lucide-react";
import type { BrushMode } from "@/lib/cleaning/maskEdits";
import type {
  CleanerOverride,
  CleaningRegion,
  ManualRegionAction,
} from "@/lib/cleaning/types";

const cleaners: { value: CleanerOverride; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "flat", label: "Flat" },
  { value: "opencv", label: "OpenCV" },
  { value: "aot", label: "AOT" },
  { value: "anime-lama", label: "AnimeLaMa" },
  { value: "lama-large", label: "LaMa Large" },
];

export interface MaskEditorFooterBarProps {
  instructionsId: string;
  selectedRegion: CleaningRegion | undefined;
  currentIndex: number;
  statusMessage: string;
  mode: BrushMode;
  isSubmitting: boolean;
  isFastInpainting: boolean;
  radius: number;
  dilationRadius: number;
  regionId: string;
  cleaner: CleanerOverride;
  isRestoreWholeRegionDisabled: boolean;
  handleModeChange: (mode: BrushMode) => void;
  setRadius: Dispatch<SetStateAction<number>>;
  setStatusMessage: Dispatch<SetStateAction<string>>;
  handleUndoMask: () => void;
  handleDilationChange: (newDilation: number) => void;
  handleRestoreWholeRegion: () => void;
  handleFastCropInpaint: () => void;
  handleOneClickClean: (overrideMask?: ImageData) => Promise<void>;
  submit: (action: ManualRegionAction, restoreOnly?: boolean, excludedOnly?: boolean) => Promise<void>;
  setCleaner: Dispatch<SetStateAction<CleanerOverride>>;
  handleFillRegion: () => void;
  handleClearRegion: () => void;
}

export function MaskEditorFooterBar({
  instructionsId,
  selectedRegion,
  currentIndex,
  statusMessage,
  mode,
  isSubmitting,
  isFastInpainting,
  radius,
  dilationRadius,
  regionId,
  cleaner,
  isRestoreWholeRegionDisabled,
  handleModeChange,
  setRadius,
  setStatusMessage,
  handleUndoMask,
  handleDilationChange,
  handleRestoreWholeRegion,
  handleFastCropInpaint,
  handleOneClickClean,
  submit,
  setCleaner,
  handleFillRegion,
  handleClearRegion,
}: MaskEditorFooterBarProps): ReactElement {
  return (
    <div className="shrink-0 max-h-[44dvh] overflow-y-auto sm:max-h-none sm:overflow-visible">
      {/* Instruction Tips */}
      <div className="border-t border-border/80 bg-surface/50 px-2.5 py-1 sm:px-4 sm:py-1.5">
        <p id={instructionsId} className="text-[11px] text-muted flex items-center justify-between flex-wrap gap-2">
          <span>
            <b>สีแดง = พื้นที่ที่จะลบ</b> · สีฟ้า = จุดที่จะกู้ภาพเดิม<span className="hidden sm:inline"> · บันทึกเฉพาะในกรอบที่เลือก · <b>Space + ลาก</b> เลื่อนภาพ · <b>Ctrl+Z</b> เลิกทำ</span>
          </span>
          {selectedRegion && (
            <span className="text-[11px] font-medium text-cyan-400">
              เลือกอยู่: จุดที่ {currentIndex + 1}
            </span>
          )}
        </p>
      </div>

      <div role="status" aria-live="polite" className={statusMessage ? "px-4 py-2 text-sm text-amber-300" : "sr-only"}>
        {statusMessage}
      </div>

      {/* Footer Actions & Tools */}
      <footer className="flex flex-col gap-2 sm:gap-3 border-t border-border/80 bg-surface/90 px-2.5 py-2 sm:px-4 sm:py-3 sm:flex-row sm:items-center sm:justify-between">
        {/* Left: Tools, Quick Fills, Radius */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Paint / Erase / Restore Mode Buttons */}
          <div className="flex items-center gap-1 rounded-lg border border-border/80 bg-background/80 p-0.5">
            {(["paint", "restore", "erase"] as const).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => handleModeChange(item)}
                aria-pressed={mode === item}
                disabled={isSubmitting}
                className={`flex min-h-9 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
                  mode === item
                    ? "bg-primary text-primary-content font-semibold"
                    : item === "erase" ? "text-muted hover:bg-surface hover:text-foreground" : "bg-surface text-foreground hover:bg-surface-hover"
                }`}
              >
                {item === "paint" && <Paintbrush className="h-3.5 w-3.5" />}
                {item === "erase" && <Eraser className="h-3.5 w-3.5" />}
                {item === "restore" && <RotateCcw className="h-3.5 w-3.5" />}
                <span>{item === "paint" ? "ลบข้อความ" : item === "erase" ? "ไม่ลบตรงนี้" : "กู้เฉพาะส่วน"}</span>
              </button>
            ))}
          </div>

          {/* Radius Slider & Undo */}
          <div className="flex items-center gap-2 border-l border-border/80 pl-2">
            <label className="flex items-center gap-2 text-xs text-muted">
              <span>ขนาด {radius}px</span>
              <input
                type="range"
                min="2"
                max="48"
                disabled={isSubmitting}
                value={radius}
                onChange={(event) => {
                  const newRad = Number(event.target.value);
                  setRadius(newRad);
                  setStatusMessage(`ขนาดแปรง ${newRad} พิกเซล`);
                }}
                className="w-20 accent-primary cursor-pointer"
              />
            </label>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={handleUndoMask}
              className="flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-md border border-border/80 bg-surface text-muted transition-colors hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              aria-label="Undo Mask"
              title="เลิกทำ (Ctrl+Z)"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Mask Dilation Multiplier */}
          <div className="flex items-center gap-1.5 border-l border-border/80 pl-2">
            <label className="flex items-center gap-1.5 text-xs text-muted" title="ขยายขอบ Mask อัตโนมัติ (Dilation) เพื่อลบคราบเงาและเส้นขอบตัวหนังสือ">
              <span className="text-foreground font-medium">ขยายขอบ:</span>
              <select
                disabled={isSubmitting || isFastInpainting}
                value={dilationRadius}
                onChange={(event) => handleDilationChange(Number(event.target.value))}
                className="h-7 rounded-md border border-border/80 bg-surface px-1.5 text-xs font-medium text-amber-300 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary cursor-pointer"
                aria-label="ขยายขอบ Mask"
              >
                <option value={0} className="bg-surface text-foreground">ปกติ (0px)</option>
                <option value={1} className="bg-surface text-foreground">+1px</option>
                <option value={2} className="bg-surface text-foreground">+2px</option>
                <option value={3} className="bg-surface text-foreground">+3px</option>
                <option value={4} className="bg-surface text-foreground">+4px</option>
                <option value={6} className="bg-surface text-foreground">+6px</option>
                <option value={8} className="bg-surface text-foreground">+8px</option>
                <option value={12} className="bg-surface text-foreground">+12px</option>
              </select>
            </label>
          </div>
        </div>

        {/* Right: One-Click Clean, Fallback Buttons */}
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:items-end">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isRestoreWholeRegionDisabled}
              onClick={handleRestoreWholeRegion}
              className="flex h-8 items-center gap-1.5 rounded-lg bg-blue-500/20 px-3.5 text-xs font-bold text-blue-200 hover:bg-blue-500/30 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>กู้ภาพเดิมทั้งจุด</span>
            </button>
            {/* ⚡ Fast-Path Instant Crop Inpaint */}
            <button
              type="button"
              disabled={isSubmitting || isFastInpainting || !regionId || !selectedRegion}
              onClick={handleFastCropInpaint}
              title="คลีนเฉพาะจุดทันทีแบบ Real-time (200ms) โดยใช้ LaMa ผ่านระบบ Fast-Path"
              className="flex h-8 items-center gap-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 px-3 text-xs font-bold text-emerald-200 transition-[background-color,transform] duration-150 hover:bg-emerald-500/30 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <Zap className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
              <span>{isFastInpainting ? "กำลังคลีน…" : "คลีนทันที"}</span>
            </button>
            {/* 🪄 Instant 1-Click Clean Button */}
            <button
              type="button"
              disabled={isSubmitting || !regionId}
              onClick={() => mode === "restore" ? submit("protect", true) : handleOneClickClean()}
              title="ใช้การแก้ไขเฉพาะจุดที่เลือก"
              className="flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-bold text-primary-content transition-[filter,transform] duration-150 hover:brightness-110 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{isSubmitting ? "กำลังใช้…" : "ใช้กับจุดนี้"}</span>
            </button>
          </div>


        </div>
      </footer>
      <details className="max-h-40 overflow-y-auto border-t border-border/80 bg-surface px-4 py-2 text-xs text-muted">
        <summary className="w-fit cursor-pointer rounded py-1 focus-visible:outline-2 focus-visible:outline-primary">ตัวเลือกเพิ่มเติม</summary>
        <div className="flex flex-wrap items-center gap-3 py-2">
            <select
              aria-label="Cleaner"
              disabled={isSubmitting}
              value={cleaner}
              onChange={(event) => setCleaner(event.target.value as CleanerOverride)}
              className="h-8 rounded-md border border-border/80 bg-background px-2.5 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-primary"
            >
              {cleaners.map((item) => (
                <option key={item.value} value={item.value}>
                  อัลกอริทึม: {item.label}
                </option>
              ))}
            </select>

          {/* Smart Fill & Clear Box Shortcuts */}
          <div className="flex items-center gap-1 border-l border-border/80 pl-2">
            <button
              type="button"
              onClick={handleFillRegion}
              disabled={isSubmitting}
              title="ระบายมาร์กสีแดงเต็มกรอบบอลลูนนี้ทันที"
              className="flex h-7 items-center gap-1.5 rounded-md border border-red-500/30 bg-red-500/15 px-2.5 text-xs font-semibold text-red-300 transition-colors hover:bg-red-500/25 active:scale-95"
            >
              <Square className="h-3.5 w-3.5" />
              <span>เติมเต็มกรอบ</span>
            </button>
            <button
              type="button"
              onClick={handleClearRegion}
              disabled={isSubmitting}
              title="ล้างมาร์กเฉพาะในกรอบบอลลูนนี้"
              className="flex h-7 items-center gap-1.5 rounded-md border border-border/80 bg-surface px-2.5 text-xs font-medium text-muted transition-colors hover:bg-surface-hover hover:text-foreground active:scale-95"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>ล้างกรอบนี้</span>
            </button>
          </div>

          {/* Granular authorization buttons (kept for testing & power users) */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] text-red-300 hidden xl:inline">
              ยืนยันข้อความก่อน แล้วตรวจพื้นที่สีแดงที่จะลบเฉพาะบริเวณที่เลือก
            </span>
            <button
              type="button"
              disabled={isSubmitting || !regionId}
              onClick={() => submit("confirm-text")}
              className="h-7 rounded-md bg-surface px-2.5 text-[11px] font-medium text-foreground transition-colors hover:bg-surface-hover disabled:opacity-40"
            >
              ยืนยันว่าเป็นข้อความ
            </button>
            <button
              type="button"
              disabled={isSubmitting || !regionId}
              onClick={() => submit("protect")}
              className="h-7 rounded-md bg-blue-500/20 px-2.5 text-[11px] font-semibold text-blue-200 transition-colors hover:bg-blue-500/30 disabled:opacity-40"
            >
              Protect
            </button>
            <button
              type="button"
              disabled={isSubmitting || !regionId || selectedRegion?.textConfirmed !== true}
              onClick={() => submit("force-clean")}
              className="h-7 rounded-md bg-primary/20 border border-primary/40 px-2.5 text-[11px] font-semibold text-primary-text transition-colors hover:bg-primary/30 disabled:opacity-40"
            >
              อนุมัติ Mask และลบ
            </button>
          </div>
        </div>
      </details>
    </div>
  );
}
