"use client";

import { useRef, type ChangeEvent, type ReactElement } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Italic,
  Upload,
  WrapText,
  Zap,
} from "lucide-react";
import { stripManualLineBreaks } from "@/lib/overlay/smartLineBalance";
import type { TextLayer } from "@/lib/editing/commands";
import {
  BUILTIN_MANGA_FONTS,
  type CustomUploadedFont,
} from "@/lib/customFonts";

export interface TextPropertiesTypographyTabProps {
  layer: TextLayer;
  customFonts: CustomUploadedFont[];
  scope: "this-page" | "all-pages";
  onChange: (updates: Partial<TextLayer>) => void;
  onUploadFont: (e: ChangeEvent<HTMLInputElement>) => Promise<void> | void;
  onBatchApplyTypography?: (updates: { fontFamily?: string; isBold?: boolean; isItalic?: boolean }) => void;
  onAutoFitBubble?: () => void;
}

export function TextPropertiesTypographyTab({
  layer,
  customFonts,
  scope,
  onChange,
  onUploadFont,
  onBatchApplyTypography,
  onAutoFitBubble,
}: TextPropertiesTypographyTabProps): ReactElement {
  const fontUploadInputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="flex flex-col gap-2.5">
      {/* Font Family */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-1">
          <label htmlFor="text-font-family" className="text-muted text-[11px]">
            แบบอักษร
          </label>
          <button
            type="button"
            onClick={() => fontUploadInputRef.current?.click()}
            className="text-[10px] text-primary-text hover:underline flex items-center gap-1 cursor-pointer"
            title="ติดตั้งฟอนต์ของคุณ (.ttf, .otf)"
            aria-label="เพิ่มแบบอักษรใหม่"
          >
            <Upload className="w-3 h-3" />
            เพิ่มฟอนต์
          </button>
          <input
            ref={fontUploadInputRef}
            type="file"
            accept=".ttf,.otf,.woff,.woff2"
            className="hidden"
            onChange={onUploadFont}
            aria-label="เลือกไฟล์ฟอนต์"
          />
        </div>
        <select
          id="text-font-family"
          value={
            !layer.fontFamily || layer.fontFamily === "var(--font-manga)"
              ? "Itim, sans-serif"
              : layer.fontFamily
          }
          onChange={(e) => {
            const nextFont = e.target.value;
            onChange({ fontFamily: nextFont });
            if (scope === "all-pages" && onBatchApplyTypography) {
              onBatchApplyTypography({ fontFamily: nextFont });
            }
          }}
          className="bg-background border border-surface-hover rounded-md px-2 py-1 text-xs focus:border-primary outline-none"
        >
          <optgroup label="แบบอักษรมังงะมาตรฐาน">
            {BUILTIN_MANGA_FONTS.map((f) => (
              <option key={f.id} value={f.cssValue}>
                {f.label}
              </option>
            ))}
          </optgroup>
          {customFonts.length > 0 && (
            <optgroup label="ฟอนต์ของคุณ (Custom Fonts)">
              {customFonts.map((cf) => (
                <option key={cf.id} value={cf.cssValue}>
                  {cf.familyName}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </div>

      {/* Auto-Fit Button */}
      {onAutoFitBubble && (
        <button
          type="button"
          onClick={onAutoFitBubble}
          aria-label="ปรับพอดีบอลลูนอัตโนมัติ"
          title="คำนวณและปรับขนาดฟอนต์ให้พอดีรูปทรงบอลลูนอัตโนมัติ (Contour Auto-Fit)"
          className="flex items-center justify-center gap-1.5 w-full py-1.5 px-2 rounded-lg border border-primary/40 bg-primary/10 hover:bg-primary/20 text-primary-text text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <Zap className="w-3.5 h-3.5" aria-hidden="true" />
          <span>ปรับพอดีบอลลูน (Auto Fit)</span>
        </button>
      )}

      {/* Font Size */}
      <div className="flex items-center justify-between gap-2">
        <label htmlFor="text-font-size" className="text-muted text-[11px] flex-shrink-0">
          ขนาดฟอนต์
        </label>
        <div className="flex items-center gap-1.5 flex-1 justify-end">
          <button
            type="button"
            onClick={() => onChange({ fontSize: Math.max(8, (layer.fontSize || 20) - 2) })}
            aria-label="ลดขนาดฟอนต์"
            title="ลดขนาดฟอนต์ (-2)"
            className="w-7.5 h-7.5 sm:w-8 sm:h-8 flex items-center justify-center rounded-lg border border-surface-hover bg-background hover:bg-surface-hover text-muted hover:text-foreground text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer"
          >
            -
          </button>
          <input
            type="range"
            min="10"
            max="72"
            value={layer.fontSize || 20}
            onChange={(e) => onChange({ fontSize: Number(e.target.value) })}
            className="w-20 accent-primary"
          />
          <button
            type="button"
            onClick={() => onChange({ fontSize: Math.min(120, (layer.fontSize || 20) + 2) })}
            aria-label="เพิ่มขนาดฟอนต์"
            title="เพิ่มขนาดฟอนต์ (+2)"
            className="w-7.5 h-7.5 sm:w-8 sm:h-8 flex items-center justify-center rounded-lg border border-surface-hover bg-background hover:bg-surface-hover text-muted hover:text-foreground text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer"
          >
            +
          </button>
          <input
            id="text-font-size"
            aria-label="ขนาดฟอนต์"
            type="number"
            min="8"
            max="120"
            value={layer.fontSize || 20}
            onChange={(e) => onChange({ fontSize: Number(e.target.value) })}
            className="w-12 bg-background border border-surface-hover rounded px-1.5 py-0.5 text-center text-xs"
          />
        </div>
      </div>

      {/* Smart Line-Break Controls (1-click Width Step & Auto-Reflow) */}
      <div className="flex flex-col gap-1.5 pt-0.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted text-[11px] flex items-center gap-1">
            <WrapText className="w-3 h-3" aria-hidden="true" />
            <span>จัดบรรทัด</span>
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                const currentW = Math.max(60, Math.round(layer.width || 160));
                const nextWidth = Math.max(60, Math.round(currentW * 0.88));
                const deltaX = Math.round((currentW - nextWidth) / 2);
                onChange({ width: nextWidth, x: Math.max(0, Math.round((layer.x || 0) + deltaX)) });
              }}
              aria-label="แคบลง (เพิ่มบรรทัด)"
              title="ลดความกว้างกรอบเพื่อให้ตัดบรรทัดมากขึ้น"
              className="h-8 px-2 rounded-lg border border-surface-hover bg-background hover:bg-surface-hover text-[11px] font-medium text-muted hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer"
            >
              แคบลง
            </button>
            <button
              type="button"
              onClick={() => {
                const currentW = Math.max(60, Math.round(layer.width || 160));
                const nextWidth = Math.min(1200, Math.round(currentW * 1.14));
                const deltaX = Math.round((currentW - nextWidth) / 2);
                onChange({ width: nextWidth, x: Math.max(0, Math.round((layer.x || 0) + deltaX)) });
              }}
              aria-label="กว้างขึ้น (ลดบรรทัด)"
              title="เพิ่มความกว้างกรอบเพื่อให้จำนวนบรรทัดลดลง"
              className="h-8 px-2 rounded-lg border border-surface-hover bg-background hover:bg-surface-hover text-[11px] font-medium text-muted hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer"
            >
              กว้างขึ้น
            </button>
          </div>
        </div>
        {layer.text.includes("\n") && (
          <button
            type="button"
            onClick={() => onChange({ text: stripManualLineBreaks(layer.text) })}
            aria-label="ล้างการเว้นบรรทัดเองแล้วจัดอัตโนมัติ"
            title="ลบ Enter ที่เว้นเองเพื่อให้ระบบแบ่งบรรทัดสมดุลอัตโนมัติตามทรงบอลลูน"
            className="flex items-center justify-center gap-1.5 w-full h-8 px-2 rounded-lg border border-surface-hover bg-background hover:bg-surface-hover text-[11px] font-medium text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer"
          >
            <WrapText className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
            <span>จัดบรรทัดอัตโนมัติ (ล้าง Enter)</span>
          </button>
        )}
      </div>

      {/* Alignment & Style Buttons */}
      <div className="flex items-center justify-between gap-1 pt-1">
        <div className="flex rounded-md border border-surface-hover overflow-hidden bg-background">
          <button
            type="button"
            onClick={() => onChange({ align: "left" })}
            aria-label="ชิดซ้าย"
            className={`p-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:z-10 cursor-pointer ${
              layer.align === "left" ? "bg-primary/20 text-primary-text" : "text-muted hover:text-foreground"
            }`}
          >
            <AlignLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onChange({ align: "center" })}
            aria-label="กึ่งกลาง"
            className={`p-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:z-10 cursor-pointer ${
              (layer.align ?? "center") === "center"
                ? "bg-primary/20 text-primary-text"
                : "text-muted hover:text-foreground"
            }`}
          >
            <AlignCenter className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onChange({ align: "right" })}
            aria-label="ชิดขวา"
            className={`p-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:z-10 cursor-pointer ${
              layer.align === "right" ? "bg-primary/20 text-primary-text" : "text-muted hover:text-foreground"
            }`}
          >
            <AlignRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex rounded-md border border-surface-hover overflow-hidden bg-background">
          <button
            type="button"
            onClick={() => onChange({ isBold: !layer.isBold })}
            aria-label="ตัวหนา"
            className={`p-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:z-10 cursor-pointer ${
              layer.isBold ? "bg-primary/20 text-primary-text" : "text-muted hover:text-foreground"
            }`}
          >
            <Bold className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onChange({ isItalic: !layer.isItalic })}
            aria-label="ตัวเอียง"
            className={`p-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:z-10 cursor-pointer ${
              layer.isItalic ? "bg-primary/20 text-primary-text" : "text-muted hover:text-foreground"
            }`}
          >
            <Italic className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
