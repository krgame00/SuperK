"use client";

import type { ReactElement } from "react";
import { BUILTIN_MANGA_FONTS, type CustomUploadedFont } from "@/lib/customFonts";
import type { WorkspaceTextStyle } from "./types";

export interface SettingsCategoryFontsCardProps {
  textStyle: WorkspaceTextStyle;
  onTextStyleChange: (style: WorkspaceTextStyle | ((prev: WorkspaceTextStyle) => WorkspaceTextStyle)) => void;
  customFonts: CustomUploadedFont[];
}

export function SettingsCategoryFontsCard({
  textStyle,
  onTextStyleChange,
  customFonts,
}: SettingsCategoryFontsCardProps): ReactElement {
  return (
    <div className="rounded-xl border border-border/70 bg-background/45 p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-medium text-muted">ฟอนต์แยกตามประเภทข้อความ (Category Fonts)</span>
        <span className="text-[10px] text-muted">เลือกแยกจากบทพูดหลัก</span>
      </div>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div>
          <label htmlFor="settings-cat-font-narration" className="mb-1 block text-[11px] text-muted">
            ช่องบรรยาย (Narration)
          </label>
          <select
            id="settings-cat-font-narration"
            aria-label="ฟอนต์ช่องบรรยาย (Narration)"
            value={textStyle.categoryFonts?.narration || ""}
            onChange={(e) => {
              const val = e.target.value;
              onTextStyleChange((prev) => ({
                ...prev,
                categoryFonts: { ...(prev.categoryFonts || {}), narration: val || undefined },
              }));
            }}
            className="w-full rounded border border-surface-hover bg-surface px-2 py-1 text-[11px] text-foreground"
          >
            <option value="">ใช้ฟอนต์หลัก ({textStyle.fontFamily.split(",")[0]})</option>
            {BUILTIN_MANGA_FONTS.map((f) => (
              <option key={`nar-${f.id}`} value={f.cssValue}>{f.familyName}</option>
            ))}
            {customFonts.map((cf) => (
              <option key={`nar-custom-${cf.id}`} value={cf.cssValue}>⭐ {cf.familyName}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="settings-cat-font-sfx" className="mb-1 block text-[11px] text-muted">
            เสียงเอฟเฟกต์ (SFX / Shout)
          </label>
          <select
            id="settings-cat-font-sfx"
            aria-label="ฟอนต์เสียงเอฟเฟกต์ (SFX)"
            value={textStyle.categoryFonts?.sfx || ""}
            onChange={(e) => {
              const val = e.target.value;
              onTextStyleChange((prev) => ({
                ...prev,
                categoryFonts: { ...(prev.categoryFonts || {}), sfx: val || undefined },
              }));
            }}
            className="w-full rounded border border-surface-hover bg-surface px-2 py-1 text-[11px] text-foreground"
          >
            <option value="">ใช้ฟอนต์หลัก ({textStyle.fontFamily.split(",")[0]})</option>
            {BUILTIN_MANGA_FONTS.map((f) => (
              <option key={`sfx-${f.id}`} value={f.cssValue}>{f.familyName}</option>
            ))}
            {customFonts.map((cf) => (
              <option key={`sfx-custom-${cf.id}`} value={cf.cssValue}>⭐ {cf.familyName}</option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
}
