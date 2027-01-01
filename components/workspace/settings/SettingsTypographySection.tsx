"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type ReactElement,
  type SetStateAction,
} from "react";
import { Trash2, Sparkles, Upload, Type } from "lucide-react";
import {
  BUILTIN_MANGA_FONTS,
  BUILTIN_CANVAS_FONT_VARS,
  listCustomFonts,
  registerCustomFontFromFile,
  removeCustomFont,
  type CustomUploadedFont,
} from "@/lib/customFonts";
import type { FontCategoryFilter, WorkspaceTextStyle } from "./types";
import { SettingsFontPickerDropdown } from "./SettingsFontPickerDropdown";

export {
  SettingsCategoryFontsCard,
  type SettingsCategoryFontsCardProps,
} from "./SettingsCategoryFontsCard";

export interface SettingsTypographySectionProps {
  isOpen: boolean;
  textStyle: WorkspaceTextStyle;
  onTextStyleChange: (style: WorkspaceTextStyle | ((prev: WorkspaceTextStyle) => WorkspaceTextStyle)) => void;
  autoFitBubbleContour: boolean;
  onAutoFitBubbleContourChange?: (enabled: boolean) => void;
  customFonts: CustomUploadedFont[];
  onCustomFontsChange: (fonts: CustomUploadedFont[]) => void;
  fontPickerOpen: boolean;
  setFontPickerOpen: Dispatch<SetStateAction<boolean>>;
  fontSearch: string;
  setFontSearch: Dispatch<SetStateAction<string>>;
  onCloseModelPicker: () => void;
}

export function SettingsTypographySection({
  isOpen,
  textStyle,
  onTextStyleChange,
  autoFitBubbleContour,
  onAutoFitBubbleContourChange,
  customFonts,
  onCustomFontsChange,
  fontPickerOpen,
  setFontPickerOpen,
  fontSearch,
  setFontSearch,
  onCloseModelPicker,
}: SettingsTypographySectionProps): ReactElement {
  const [fontCategoryFilter, setFontCategoryFilter] = useState<FontCategoryFilter>("all");
  const [draftTextColor, setDraftTextColor] = useState(textStyle.textColor || "#000000");
  const [draftTextOutline, setDraftTextOutline] = useState(textStyle.textOutline || "#ffffff");
  const colorCommitTimersRef = useRef<Record<"textColor" | "textOutline", number | null>>({
    textColor: null,
    textOutline: null,
  });
  const [customFontMessage, setCustomFontMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const customFontInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const refreshFrame = window.requestAnimationFrame(() => {
      setDraftTextColor(textStyle.textColor || "#000000");
      setDraftTextOutline(textStyle.textOutline || "#ffffff");
    });
    return () => {
      window.cancelAnimationFrame(refreshFrame);
    };
  }, [isOpen, textStyle.textColor, textStyle.textOutline]);

  useEffect(() => {
    const timers = colorCommitTimersRef.current;
    return () => {
      Object.values(timers).forEach((timerId) => {
        if (timerId !== null) window.clearTimeout(timerId);
      });
    };
  }, []);

  const commitColor = useCallback((key: "textColor" | "textOutline", value: string) => {
    const timerId = colorCommitTimersRef.current[key];
    if (timerId !== null) {
      window.clearTimeout(timerId);
      colorCommitTimersRef.current[key] = null;
    }
    onTextStyleChange((prev: WorkspaceTextStyle) => ({ ...prev, [key]: value }));
  }, [onTextStyleChange]);

  const queueColorCommit = useCallback((key: "textColor" | "textOutline", value: string) => {
    const timerId = colorCommitTimersRef.current[key];
    if (timerId !== null) {
      window.clearTimeout(timerId);
    }
    colorCommitTimersRef.current[key] = window.setTimeout(() => {
      colorCommitTimersRef.current[key] = null;
      onTextStyleChange((prev: WorkspaceTextStyle) => ({ ...prev, [key]: value }));
    }, 180);
  }, [onTextStyleChange]);

  const handleUploadCustomFont = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.target.files ?? []);
      event.target.value = "";
      if (files.length === 0) return;

      setCustomFontMessage(null);
      let lastUploaded: CustomUploadedFont | null = null;
      const errors: string[] = [];

      for (const file of files) {
        try {
          lastUploaded = await registerCustomFontFromFile(file);
        } catch (err) {
          errors.push(
            err instanceof Error ? err.message : `อัปโหลด ${file.name} ไม่สำเร็จ`,
          );
        }
      }

      const updated = await listCustomFonts();
      onCustomFontsChange(updated);

      if (lastUploaded) {
        const selectedCssValue = lastUploaded.cssValue;
        onTextStyleChange((prev: WorkspaceTextStyle) => ({
          ...prev,
          fontFamily: selectedCssValue,
        }));
        setCustomFontMessage({
          type: "success",
          text: `เพิ่มและเลือกฟอนต์ "${lastUploaded.familyName}" เรียบร้อยแล้ว`,
        });
      } else if (errors.length > 0) {
        setCustomFontMessage({
          type: "error",
          text: errors[0],
        });
      }
    },
    [onCustomFontsChange, onTextStyleChange],
  );

  const handleRemoveCustomFont = useCallback(
    async (font: CustomUploadedFont) => {
      await removeCustomFont(font.id);
      const updated = await listCustomFonts();
      onCustomFontsChange(updated);
      if (
        textStyle.fontFamily === font.cssValue ||
        textStyle.fontFamily.toLowerCase().startsWith(font.familyName.toLowerCase())
      ) {
        onTextStyleChange((prev: WorkspaceTextStyle) => ({
          ...prev,
          fontFamily: "Itim, sans-serif",
        }));
      }
      setCustomFontMessage({
        type: "success",
        text: `ลบฟอนต์ "${font.familyName}" แล้ว`,
      });
    },
    [onCustomFontsChange, onTextStyleChange, textStyle.fontFamily],
  );

  const primaryFontName = (textStyle.fontFamily || "Itim, sans-serif")
    .split(",")[0]
    .replace(/^["']|["']$/g, "")
    .trim();
  const primaryFontCssVar = BUILTIN_CANVAS_FONT_VARS[primaryFontName.toLowerCase()];
  const previewFontFamily = primaryFontCssVar
    ? `var(${primaryFontCssVar}), "${primaryFontName}", sans-serif`
    : `"${primaryFontName}", sans-serif`;

  return (
    <div className="rounded-xl border border-border/70 bg-background/45 p-3">
      <span className="mb-2 block text-xs font-medium text-muted">
        Typography (รูปแบบข้อความ)
      </span>
      <div className="space-y-3">
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label htmlFor="settings-font-family" className="block text-xs text-muted">
              Font Family (แบบอักษร — {BUILTIN_MANGA_FONTS.length + customFonts.length} แบบ)
            </label>
            <button
              type="button"
              onClick={() => customFontInputRef.current?.click()}
              className="inline-flex min-h-6 items-center gap-1 rounded-md border border-primary/40 bg-primary/10 px-2 py-1 text-[11px] font-medium text-primary-text hover:bg-primary/20 transition-colors cursor-pointer"
              title="อัปโหลดไฟล์ฟอนต์ .ttf, .otf, .woff หรือ .woff2 จากคอมพิวเตอร์ของคุณ"
            >
              <Upload className="h-3 w-3" />
              <span>อัปโหลดฟอนต์ (.ttf/.otf)</span>
            </button>
            <input
              ref={customFontInputRef}
              data-testid="custom-font-upload-input"
              type="file"
              accept=".ttf,.otf,.woff,.woff2"
              multiple
              onChange={handleUploadCustomFont}
              className="hidden"
            />
          </div>

          <SettingsFontPickerDropdown
            fontFamily={textStyle.fontFamily}
            onSelectFontFamily={(cssValue) =>
              onTextStyleChange((prev: WorkspaceTextStyle) => ({
                ...prev,
                fontFamily: cssValue,
              }))
            }
            customFonts={customFonts}
            fontPickerOpen={fontPickerOpen}
            setFontPickerOpen={setFontPickerOpen}
            fontSearch={fontSearch}
            setFontSearch={setFontSearch}
            fontCategoryFilter={fontCategoryFilter}
            setFontCategoryFilter={setFontCategoryFilter}
            onCloseModelPicker={onCloseModelPicker}
          />

          {customFontMessage && (
            <p
              role="status"
              className={`mt-1.5 text-[11px] ${
                customFontMessage.type === "error" ? "text-amber-400" : "text-emerald-400"
              }`}
            >
              {customFontMessage.text}
            </p>
          )}

          {customFonts.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {customFonts.map((cf) => {
                const isSelected = textStyle.fontFamily === cf.cssValue;
                return (
                  <div
                    key={cf.id}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] transition-colors ${
                      isSelected
                        ? "border-primary/60 bg-primary/15 text-foreground font-medium"
                        : "border-border/70 bg-surface/70 text-muted hover:text-foreground"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onTextStyleChange((prev: WorkspaceTextStyle) => ({
                          ...prev,
                          fontFamily: cf.cssValue,
                        }))
                      }
                      className="truncate max-w-[10rem] cursor-pointer"
                      title={`เลือกใช้ฟอนต์ ${cf.familyName}`}
                    >
                      {cf.familyName}
                    </button>
                    <button
                      type="button"
                      aria-label={`ลบฟอนต์ ${cf.familyName}`}
                      onClick={() => void handleRemoveCustomFont(cf)}
                      className="ml-0.5 rounded-full p-0.5 text-muted hover:bg-red-500/20 hover:text-red-400 cursor-pointer"
                      title={`ลบฟอนต์ ${cf.familyName}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          <div
            data-testid="font-preview-box"
            className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-white/95 px-3 py-2 text-center shadow-inner"
          >
            <Type className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
            <span
              className="flex-1 truncate text-base font-bold leading-snug"
              style={{
                fontFamily: previewFontFamily,
                color: draftTextColor || "#000000",
                textShadow:
                  draftTextOutline && draftTextOutline !== "none"
                    ? `-1px -1px 0 ${draftTextOutline}, 1px -1px 0 ${draftTextOutline}, -1px 1px 0 ${draftTextOutline}, 1px 1px 0 ${draftTextOutline}`
                    : undefined,
              }}
            >
              เดี๋ยวก่อนสิ! นี่มันเรื่องอะไรกันแน่!? 123
            </span>
            <span className="shrink-0 rounded bg-neutral-200/80 px-1.5 py-0.5 text-[10px] font-medium text-neutral-700">
              {primaryFontName}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between">
          <label htmlFor="settings-text-color" className="text-sm text-muted cursor-pointer">
            Text Color (สีข้อความ)
          </label>
          <input
            id="settings-text-color"
            aria-label="Text Color (สีข้อความ)"
            type="color"
            value={draftTextColor}
            onChange={(e) => {
              const next = e.target.value;
              setDraftTextColor(next);
              queueColorCommit("textColor", next);
            }}
            onBlur={() => commitColor("textColor", draftTextColor)}
            className="h-8 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
          />
        </div>

        <div className="flex items-center justify-between">
          <label htmlFor="settings-text-outline" className="text-sm text-muted cursor-pointer">
            Outline Color (สีขอบตัวอักษร)
          </label>
          <input
            id="settings-text-outline"
            aria-label="Outline Color (สีขอบตัวอักษร)"
            type="color"
            value={draftTextOutline}
            onChange={(e) => {
              const next = e.target.value;
              setDraftTextOutline(next);
              queueColorCommit("textOutline", next);
            }}
            onBlur={() => commitColor("textOutline", draftTextOutline)}
            className="h-8 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="settings-font-size" className="flex items-center justify-between text-sm text-muted cursor-pointer">
            <span>Font Size Multiplier (ขนาดตัวอักษร)</span>
            <span className="font-semibold text-foreground">{textStyle.fontSizeMultiplier.toFixed(1)}x</span>
          </label>
          <input
            id="settings-font-size"
            aria-label="Font Size Multiplier (ขนาดตัวอักษร)"
            type="range"
            min="0.5"
            max="2.0"
            step="0.1"
            value={textStyle.fontSizeMultiplier}
            onChange={(e) =>
              onTextStyleChange((prev: WorkspaceTextStyle) => ({
                ...prev,
                fontSizeMultiplier: parseFloat(e.target.value),
              }))
            }
            className="h-6 w-full accent-primary cursor-pointer"
          />
        </div>

        <div
          aria-label="ตัวอย่างรูปแบบข้อความ"
          className="rounded-lg border border-border/70 bg-surface/70 px-4 py-3 text-center"
        >
          <span className="mb-1 block text-[10px] font-medium uppercase tracking-wide text-muted">
            Live Preview
          </span>
          <span
            className="inline-block"
            style={{
              fontFamily: textStyle.fontFamily,
              fontSize: `${Math.round(18 * textStyle.fontSizeMultiplier)}px`,
              color: draftTextColor,
              WebkitTextStroke: `1px ${draftTextOutline}`,
              paintOrder: "stroke fill",
            }}
          >
            ตัวอย่างข้อความแปล
          </span>
        </div>

        {/* Contour Auto-Fit toggle switch */}
        <div className="flex items-center justify-between py-1.5 px-2.5 rounded-lg bg-surface/70 border border-surface-hover mt-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" />
            <div>
              <div className="text-xs font-medium text-foreground">
                ปรับขนาดฟอนต์ให้พอดีรูปทรงบอลลูนอัตโนมัติ (Contour Auto-Fit)
              </div>
              <div className="text-[10px] text-muted">
                ใช้ BubbleTypesetEngine คำนวณความโค้งเว้าของบอลลูน จัดวางข้อความและตัดคำภาษาไทยให้เต็มพื้นที่ ไม่ล้นกรอบ
              </div>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoFitBubbleContour}
            aria-label="เปิดปิดการปรับขนาดฟอนต์ให้พอดีรูปทรงบอลลูนอัตโนมัติ (Contour Auto-Fit)"
            onClick={() => onAutoFitBubbleContourChange?.(!autoFitBubbleContour)}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              autoFitBubbleContour ? "bg-primary" : "bg-muted/40"
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                autoFitBubbleContour ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
        </div>
      </div>
    </div>
  );
}
