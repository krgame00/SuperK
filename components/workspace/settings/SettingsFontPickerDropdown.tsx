"use client";

import type { Dispatch, ReactElement, SetStateAction } from "react";
import { Check, ChevronDown, Folder, Search, Star } from "lucide-react";
import {
  BUILTIN_MANGA_FONTS,
  BUILTIN_CANVAS_FONT_VARS,
  MANGA_FONT_CATEGORIES,
  type CustomUploadedFont,
} from "@/lib/customFonts";
import type { FontCategoryFilter, WorkspaceTextStyle } from "./types";

export function resolveFontPreviewCss(cssVal: string): string {
  const primary = (cssVal || "Itim, sans-serif")
    .split(",")[0]
    .replace(/^["']|["']$/g, "")
    .trim();
  const cssVar = BUILTIN_CANVAS_FONT_VARS[primary.toLowerCase()];
  return cssVar ? `var(${cssVar}), "${primary}", sans-serif` : `"${primary}", sans-serif`;
}

export function extractFontSubtitle(label: string, familyName: string): string {
  const prefix = `${familyName} (`;
  if (label.startsWith(prefix) && label.endsWith(")")) {
    return label.slice(prefix.length, -1);
  }
  return label;
}

export interface SettingsFontPickerDropdownProps {
  fontFamily: string;
  onSelectFontFamily: (cssValue: string) => void;
  customFonts: CustomUploadedFont[];
  fontPickerOpen: boolean;
  setFontPickerOpen: Dispatch<SetStateAction<boolean>>;
  fontSearch: string;
  setFontSearch: Dispatch<SetStateAction<string>>;
  fontCategoryFilter: FontCategoryFilter;
  setFontCategoryFilter: Dispatch<SetStateAction<FontCategoryFilter>>;
  onCloseModelPicker: () => void;
}

export function SettingsFontPickerDropdown({
  fontFamily,
  onSelectFontFamily,
  customFonts,
  fontPickerOpen,
  setFontPickerOpen,
  fontSearch,
  setFontSearch,
  fontCategoryFilter,
  setFontCategoryFilter,
  onCloseModelPicker,
}: SettingsFontPickerDropdownProps): ReactElement {
  const selectedBuiltinFont = BUILTIN_MANGA_FONTS.find((f) => f.cssValue === fontFamily);
  const selectedCustomFont = customFonts.find((cf) => cf.cssValue === fontFamily);
  const selectedFontDisplayName =
    selectedBuiltinFont?.familyName ??
    selectedCustomFont?.familyName ??
    (fontFamily || "Itim, sans-serif")
      .split(",")[0]
      .replace(/^["']|["']$/g, "")
      .trim();
  const selectedFontCategoryShort = selectedBuiltinFont
    ? selectedBuiltinFont.categoryLabel.split(" (")[0]
    : selectedCustomFont
      ? "ฟอนต์ของคุณ"
      : "ฟอนต์ที่เลือก";
  const selectedFontSubtitle = selectedBuiltinFont
    ? `${extractFontSubtitle(selectedBuiltinFont.label, selectedBuiltinFont.familyName)} · ${selectedFontCategoryShort}`
    : selectedCustomFont
      ? "ฟอนต์ที่คุณอัปโหลดเอง · บันทึกในเบราว์เซอร์"
      : "แบบอักษรสำหรับกล่องข้อความคำแปล";

  const normalizedFontSearch = fontSearch.trim().toLowerCase();
  const visibleCustomFonts = customFonts.filter((cf) => {
    if (fontCategoryFilter !== "all" && fontCategoryFilter !== "custom") return false;
    if (!normalizedFontSearch) return true;
    return [cf.familyName, cf.fileName, "custom ฟอนต์ของคุณ อัปโหลด"].some((v) =>
      v.toLowerCase().includes(normalizedFontSearch),
    );
  });
  const visibleBuiltinFonts = BUILTIN_MANGA_FONTS.filter((font) => {
    if (fontCategoryFilter !== "all" && fontCategoryFilter !== font.category) return false;
    if (!normalizedFontSearch) return true;
    return [font.familyName, font.label, font.categoryLabel, font.category].some((v) =>
      v.toLowerCase().includes(normalizedFontSearch),
    );
  });

  const fontCategoryPills: Array<{
    id: FontCategoryFilter;
    label: string;
  }> = [
    { id: "all", label: `ทั้งหมด (${BUILTIN_MANGA_FONTS.length + customFonts.length})` },
    ...(customFonts.length > 0
      ? [{ id: "custom" as const, label: `ของคุณ (${customFonts.length})` }]
      : []),
    { id: "manga", label: "มังงะ/ลายมือ" },
    { id: "dialogue", label: "บทพูด" },
    { id: "action", label: "แอ็กชัน/SFX" },
    { id: "narration", label: "บรรยาย" },
  ];

  return (
    <div className="w-full max-w-full">
      <button
        id="settings-font-family"
        type="button"
        aria-label="Font Family (แบบอักษร)"
        aria-haspopup="listbox"
        aria-expanded={fontPickerOpen}
        aria-controls="settings-font-listbox"
        onClick={() => {
          setFontPickerOpen((open) => !open);
          onCloseModelPicker();
          setFontSearch("");
        }}
        className="flex w-full min-w-0 items-center justify-between gap-3 rounded-md border border-surface-hover bg-background px-3 py-2 text-left text-sm text-foreground transition-colors hover:border-primary/40 focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
      >
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-2">
            <span
              className="truncate text-sm font-semibold text-foreground"
              style={{ fontFamily: resolveFontPreviewCss(fontFamily) }}
            >
              {selectedFontDisplayName}
            </span>
            <span
              className="shrink-0 rounded bg-surface-hover/80 px-1.5 py-0.5 text-[11px] text-foreground/85"
              style={{ fontFamily: resolveFontPreviewCss(fontFamily) }}
            >
              สวัสดี 123
            </span>
          </span>
          <span className="mt-0.5 block truncate text-[10px] font-normal text-muted">
            {selectedFontSubtitle}
          </span>
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-muted transition-transform ${fontPickerOpen ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>

      {fontPickerOpen && (
        <div className="mt-2 overflow-hidden rounded-lg border border-border bg-surface shadow-lg">
          <div className="space-y-2 border-b border-border/70 p-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                type="search"
                role="searchbox"
                aria-label="ค้นหาฟอนต์"
                autoFocus
                value={fontSearch}
                onChange={(event) => setFontSearch(event.target.value)}
                placeholder="ค้นหาชื่อฟอนต์ หรือสไตล์ (เช่น โชเน็น, ลายมือ, แอ็กชัน)..."
                className="w-full rounded-md border border-border bg-background py-1.5 pl-8 pr-3 text-xs text-foreground placeholder:text-muted/60 focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            <div className="flex flex-wrap gap-1">
              {fontCategoryPills.map((pill) => {
                const active = fontCategoryFilter === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setFontCategoryFilter(pill.id)}
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                      active
                        ? "border-primary/60 bg-primary/15 text-primary-text"
                        : "border-border/70 bg-background/60 text-muted hover:bg-surface-hover hover:text-foreground"
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            id="settings-font-listbox"
            role="listbox"
            aria-label="รายการแบบอักษร"
            className="max-h-72 overflow-y-auto p-1.5 [scrollbar-width:thin]"
          >
            {visibleCustomFonts.length > 0 && (
              <div className="mb-1.5">
                <div className="flex items-center gap-1 px-2 py-1 text-[10px] font-semibold tracking-wide text-muted/80 uppercase">
                  <Folder className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>ฟอนต์ที่อัปโหลดเอง (Custom Fonts)</span>
                </div>
                {visibleCustomFonts.map((cf) => {
                  const isSelected = fontFamily === cf.cssValue;
                  return (
                    <button
                      key={cf.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        onSelectFontFamily(cf.cssValue);
                        setFontPickerOpen(false);
                        setFontSearch("");
                      }}
                      className={`flex w-full min-w-0 items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left transition-colors cursor-pointer ${
                        isSelected
                          ? "bg-primary/15 text-primary-text"
                          : "text-foreground hover:bg-surface-hover"
                      }`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="flex min-w-0 items-baseline justify-between gap-2">
                          <span
                            className="inline-flex min-w-0 items-center gap-1 truncate text-sm font-semibold"
                            style={{ fontFamily: resolveFontPreviewCss(cf.cssValue) }}
                          >
                            <Star className="h-3 w-3 shrink-0 text-amber-400" aria-hidden="true" />
                            <span className="truncate">{cf.familyName}</span>
                          </span>
                          <span
                            className="shrink-0 text-xs opacity-85"
                            style={{ fontFamily: resolveFontPreviewCss(cf.cssValue) }}
                          >
                            สวัสดี!? 123
                          </span>
                        </span>
                        <span className="mt-0.5 block truncate text-[10px] text-muted">
                          ฟอนต์ของคุณ ({cf.fileName})
                        </span>
                      </span>
                      {isSelected && (
                        <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {MANGA_FONT_CATEGORIES.map((cat) => {
              const catFonts = visibleBuiltinFonts.filter((f) => f.category === cat.id);
              if (catFonts.length === 0) return null;
              return (
                <div key={cat.id} className="mb-1.5 last:mb-0">
                  <div className="px-2 py-1 text-[10px] font-semibold tracking-wide text-muted/80">
                    {cat.label}
                  </div>
                  {catFonts.map((font) => {
                    const isSelected = fontFamily === font.cssValue;
                    const subtitle = extractFontSubtitle(font.label, font.familyName);
                    const fontCss = resolveFontPreviewCss(font.cssValue);
                    return (
                      <button
                        key={font.id}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => {
                          onSelectFontFamily(font.cssValue);
                          setFontPickerOpen(false);
                          setFontSearch("");
                        }}
                        className={`flex w-full min-w-0 items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left transition-colors cursor-pointer ${
                          isSelected
                            ? "bg-primary/15 text-primary-text"
                            : "text-foreground hover:bg-surface-hover"
                        }`}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="flex min-w-0 items-baseline justify-between gap-2">
                            <span
                              className="truncate text-sm font-semibold"
                              style={{ fontFamily: fontCss }}
                            >
                              {font.familyName}
                            </span>
                            <span
                              className="shrink-0 rounded bg-background/70 px-1.5 py-0.5 text-xs text-foreground/90"
                              style={{ fontFamily: fontCss }}
                            >
                              เดี๋ยวก่อน!? 123
                            </span>
                          </span>
                          <span className="mt-0.5 block truncate text-[10px] text-muted">
                            {subtitle}
                          </span>
                        </span>
                        {isSelected && (
                          <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })}

            {visibleCustomFonts.length === 0 && visibleBuiltinFonts.length === 0 && (
              <div className="px-3 py-5 text-center text-xs text-muted">
                ไม่พบฟอนต์ที่ตรงกับคำค้นหา
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export type { WorkspaceTextStyle };
