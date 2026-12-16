"use client";

import type { ReactElement } from "react";
import type { TextLayer } from "@/lib/editing/commands";

export interface TextPropertiesStyleTabProps {
  layer: TextLayer;
  onChange: (updates: Partial<TextLayer>) => void;
}

export function TextPropertiesAppearanceTab({
  layer,
  onChange,
}: TextPropertiesStyleTabProps): ReactElement {
  return (
    <div className="flex flex-col gap-2.5">
      {/* Text Color */}
      <div className="flex items-center justify-between">
        <label htmlFor="text-color" className="text-muted text-[11px]">
          สีข้อความ
        </label>
        <div className="flex items-center gap-1.5">
          <input
            id="text-color"
            aria-label="สีข้อความ"
            type="color"
            value={layer.color || "#000000"}
            onChange={(e) => onChange({ color: e.target.value })}
            className="w-7 h-7 rounded border border-surface-hover cursor-pointer p-0 bg-transparent"
          />
          <span className="font-mono text-[10px] text-muted">{layer.color || "#000000"}</span>
        </div>
      </div>

      {/* Stroke Color & Width */}
      <div className="flex items-center justify-between">
        <label htmlFor="text-stroke-color" className="text-muted text-[11px]">
          สีขอบตัวอักษร
        </label>
        <div className="flex items-center gap-1.5">
          <input
            id="text-stroke-color"
            aria-label="สีขอบตัวอักษร"
            type="color"
            value={layer.strokeColor || "#ffffff"}
            onChange={(e) => onChange({ strokeColor: e.target.value })}
            className="w-7 h-7 rounded border border-surface-hover cursor-pointer p-0 bg-transparent"
          />
          <span className="font-mono text-[10px] text-muted">{layer.strokeColor || "#ffffff"}</span>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2">
        <label htmlFor="text-stroke-width" className="text-muted text-[11px]">
          ความหนาขอบ
        </label>
        <div className="flex items-center gap-2">
          <input
            id="text-stroke-width"
            aria-label="ความหนาขอบ"
            type="range"
            min="0"
            max="10"
            value={layer.strokeWidth || 0}
            onChange={(e) => onChange({ strokeWidth: Number(e.target.value) })}
            className="w-24 accent-primary"
          />
          <span className="w-6 text-right text-[11px] font-mono">{layer.strokeWidth || 0}px</span>
        </div>
      </div>
    </div>
  );
}

export function TextPropertiesBoxTab({
  layer,
  onChange,
}: TextPropertiesStyleTabProps): ReactElement {
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between">
        <label htmlFor="text-box-fill" className="text-muted text-[11px]">
          สีพื้นหลังกล่อง
        </label>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onChange({ boxFill: undefined })}
            className="text-[10px] text-muted hover:text-foreground underline"
          >
            โปร่งใส
          </button>
          <input
            id="text-box-fill"
            aria-label="สีพื้นหลังกล่อง"
            type="color"
            value={layer.boxFill || "#ffffff"}
            onChange={(e) => onChange({ boxFill: e.target.value })}
            className="w-7 h-7 rounded border border-surface-hover cursor-pointer p-0 bg-transparent"
          />
        </div>
      </div>

      <div className="flex items-center justify-between gap-2">
        <label htmlFor="text-opacity" className="text-muted text-[11px]">
          ความโปร่งใส (Opacity)
        </label>
        <div className="flex items-center gap-2">
          <input
            id="text-opacity"
            aria-label="ความโปร่งใส"
            type="range"
            min="0.1"
            max="1"
            step="0.05"
            value={layer.opacity ?? 1}
            onChange={(e) => onChange({ opacity: Number(e.target.value) })}
            className="w-24 accent-primary"
          />
          <span className="w-8 text-right text-[11px] font-mono">
            {Math.round((layer.opacity ?? 1) * 100)}%
          </span>
        </div>
      </div>
    </div>
  );
}
