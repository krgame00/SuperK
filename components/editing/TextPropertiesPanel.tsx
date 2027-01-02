"use client";

import { useState, useEffect, useCallback, type ReactElement } from "react";
import {
  Copy,
  Trash2,
  Type,
  User,
  X,
  Zap,
} from "lucide-react";
import type { TextLayer } from "@/lib/editing/commands";
import {
  TYPOGRAPHY_PRESETS,
  detectActiveTypographyPreset,
} from "@/lib/editing/typographyPresets";
import {
  listCustomFonts,
  registerCustomFontFromFile,
  subscribeCustomFonts,
  type CustomUploadedFont,
} from "@/lib/customFonts";
import { TextPropertiesTypographyTab } from "./TextPropertiesTypographyTab";
import {
  TextPropertiesAppearanceTab,
  TextPropertiesBoxTab,
} from "./TextPropertiesAppearanceTabs";

export interface TextPropertiesPanelProps {
  layer: TextLayer | null;
  onChange: (updates: Partial<TextLayer>) => void;
  onDelete?: (id: string) => void;
  onDuplicate?: (id: string) => void;
  scope?: "this-page" | "all-pages";
  onScopeChange?: (scope: "this-page" | "all-pages") => void;
  onBatchApplyTypography?: (updates: { fontFamily?: string; isBold?: boolean; isItalic?: boolean }) => void;
  onAutoFitBubble?: () => void;
  onClose?: () => void;
}

export function TextPropertiesPanel({
  layer,
  onChange,
  onDelete,
  onDuplicate,
  scope = "this-page",
  onScopeChange,
  onBatchApplyTypography,
  onAutoFitBubble,
  onClose,
}: TextPropertiesPanelProps): ReactElement | null {
  const [activeTab, setActiveTab] = useState<"typography" | "appearance" | "box">("typography");
  const [customFonts, setCustomFonts] = useState<CustomUploadedFont[]>([]);

  useEffect(() => {
    void listCustomFonts().then(setCustomFonts);
    return subscribeCustomFonts(() => {
      void listCustomFonts().then(setCustomFonts);
    });
  }, []);

  const handleUploadFont = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const registered = await registerCustomFontFromFile(file);
        const nextFont = registered.cssValue;
        onChange({ fontFamily: nextFont });
        if (scope === "all-pages" && onBatchApplyTypography) {
          onBatchApplyTypography({ fontFamily: nextFont });
        }
      } catch (err) {
        console.error("Failed to upload custom font", err);
      } finally {
        e.target.value = "";
      }
    },
    [onChange, onBatchApplyTypography, scope],
  );

  const activePresetId = layer ? detectActiveTypographyPreset(layer) : null;
  const activePreset = TYPOGRAPHY_PRESETS.find((p) => p.id === activePresetId);

  if (!layer) return null;

  return (
    <aside
      aria-label="คุณสมบัติข้อความ"
      data-testid="text-properties-panel"
      data-inspector-panel="true"
      className="flex flex-col gap-3 bg-surface/95 border border-surface-hover rounded-xl p-3 shadow-xl w-full sm:w-72 text-foreground select-none text-xs"
    >
      {/* Header & Quick Action Buttons */}
      <div className="flex items-center justify-between border-b border-surface-hover/60 pb-2">
        <div className="flex items-center gap-1.5 font-medium text-sm">
          <Type className="w-5 h-5 text-primary" />
          <span>แก้ไขข้อความ</span>
        </div>
        <div className="flex items-center gap-1">
          {onDuplicate && (
            <button
              type="button"
              onClick={() => onDuplicate(layer.id)}
              className="flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-lg hover:bg-surface-hover text-muted hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer"
              title="คัดลอกกล่องนี้"
              aria-label="คัดลอกกล่อง"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              onClick={() => onDelete(layer.id)}
              className="flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-lg hover:bg-red-500/20 text-red-400 hover:text-red-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 cursor-pointer"
              title="ลบกล่องข้อความ"
              aria-label="ลบกล่องข้อความ"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="flex h-7 w-7 sm:h-8 sm:w-8 items-center justify-center rounded-lg hover:bg-surface-hover text-muted hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer"
              title="ปิดแผงแก้ไขข้อความ"
              aria-label="ปิดแผงแก้ไขข้อความ"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Speaker / Character Recognition */}
      <div className="flex flex-col gap-1.5 pb-2 border-b border-surface-hover/60">
        <div className="flex items-center justify-between">
          <label htmlFor="bubble-speaker-input" className="text-[11px] font-medium text-muted flex items-center gap-1">
            <User className="w-3.5 h-3.5 text-primary" />
            <span>ผู้พูด / ตัวละคร (Speaker)</span>
          </label>
          {layer.speaker ? (
            <span
              className={`text-[9px] px-1.5 py-0.5 rounded font-medium ${
                layer.speakerConfirmed
                  ? "bg-green-500/15 text-green-400 border border-green-500/30"
                  : "bg-primary/15 text-primary-text border border-primary/30"
              }`}
            >
              {layer.speakerConfirmed ? "ยืนยันแล้ว" : "AI ระบุ"}
            </span>
          ) : (
            <span className="text-[9px] text-muted">ยังไม่ระบุ</span>
          )}
        </div>
        <input
          id="bubble-speaker-input"
          type="text"
          value={layer.speaker ?? ""}
          onChange={(e) => onChange({ speaker: e.target.value, speakerConfirmed: true })}
          placeholder="เช่น พระเอก, นางเอก, ซาโตรุ..."
          className="bg-background border border-surface-hover rounded-md px-2 py-1 text-xs text-foreground placeholder:text-muted/80 focus:border-primary outline-none"
        />
      </div>

      {/* 1-Click Typography Presets */}
      <div className="flex flex-col gap-1.5 pb-2 border-b border-surface-hover/60">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-muted">สไตล์คำพูดสำเร็จรูป</span>
          {activePreset && (
            <span className="text-[10px] text-primary-text font-medium flex items-center gap-1">
              <span>{activePreset.emoji}</span>
              <span>{activePreset.nameTh}</span>
            </span>
          )}
        </div>
        <div className="grid grid-cols-5 gap-1" role="group" aria-label="สไตล์คำพูดสำเร็จรูป">
          {TYPOGRAPHY_PRESETS.map((preset) => {
            const isSelected = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  onChange(preset.style);
                  if (scope === "all-pages" && onBatchApplyTypography) {
                    onBatchApplyTypography({
                      fontFamily: preset.style.fontFamily,
                      isBold: preset.style.isBold,
                      isItalic: preset.style.isItalic,
                    });
                  }
                }}
                title={`${preset.nameTh} (${preset.name}): ${preset.description}`}
                aria-label={`ใช้สไตล์ ${preset.nameTh}`}
                aria-pressed={isSelected}
                className={`flex flex-col items-center justify-center py-1.5 px-0.5 rounded-lg border transition-all cursor-pointer text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  isSelected
                    ? "border-primary bg-primary/15 text-primary-text shadow-xs font-semibold ring-1 ring-primary/40"
                    : "border-surface-hover bg-background/60 hover:bg-surface-hover text-muted hover:text-foreground"
                }`}
              >
                <span className="text-sm leading-none">{preset.emoji}</span>
                <span className="text-[9px] mt-0.5 truncate max-w-full font-medium">
                  {preset.nameTh.split(" ")[0]}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tabs */}
      <div role="tablist" aria-label="หมวดหมู่การตั้งค่าข้อความ" className="flex rounded-lg bg-surface-hover/50 p-0.5 text-[11px] font-medium">
        <button
          type="button"
          onClick={() => setActiveTab("typography")}
          className={`flex-1 py-1 rounded-md transition-colors ${
            activeTab === "typography"
              ? "bg-background text-foreground shadow-sm"
              : "text-muted hover:text-foreground"
          }`}
        >
          ฟอนต์
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("appearance")}
          className={`flex-1 py-1 rounded-md transition-colors ${
            activeTab === "appearance"
              ? "bg-background text-foreground shadow-sm"
              : "text-muted hover:text-foreground"
          }`}
        >
          สี & ขอบ
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("box")}
          className={`flex-1 py-1 rounded-md transition-colors ${
            activeTab === "box"
              ? "bg-background text-foreground shadow-sm"
              : "text-muted hover:text-foreground"
          }`}
        >
          กล่องพื้นหลัง
        </button>
      </div>

      {activeTab === "typography" && (
        <TextPropertiesTypographyTab
          layer={layer}
          customFonts={customFonts}
          scope={scope}
          onChange={onChange}
          onUploadFont={handleUploadFont}
          onBatchApplyTypography={onBatchApplyTypography}
          onAutoFitBubble={onAutoFitBubble}
        />
      )}

      {activeTab === "appearance" && (
        <TextPropertiesAppearanceTab layer={layer} onChange={onChange} />
      )}

      {activeTab === "box" && (
        <TextPropertiesBoxTab layer={layer} onChange={onChange} />
      )}

      {/* Scope Selector */}
      {onScopeChange && (
        <div className="border-t border-surface-hover/60 pt-2 flex flex-col gap-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-muted">ขอบเขตการแก้ไข:</span>
            <select
              value={scope}
              onChange={(e) => onScopeChange(e.target.value as "this-page" | "all-pages")}
              className="bg-background border border-surface-hover rounded px-1.5 py-0.5 text-[11px]"
            >
              <option value="this-page">เฉพาะหน้านี้</option>
              <option value="all-pages">ทุกหน้าทั้งเล่ม</option>
            </select>
          </div>
          {scope === "all-pages" && onBatchApplyTypography && (
            <button
              type="button"
              onClick={() =>
                onBatchApplyTypography({
                  fontFamily: layer.fontFamily,
                  isBold: layer.isBold,
                  isItalic: layer.isItalic,
                })
              }
              className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg bg-primary/20 hover:bg-primary/30 active:scale-98 text-primary-text border border-primary/40 font-semibold text-xs transition-all cursor-pointer shadow-xs"
              title="กระจายแบบอักษรและสไตล์ตัวหนา/เอียงของกล่องนี้ไปยังทุกบับเบิลในทุกหน้าทั้งเล่ม"
            >
              <Zap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>กระจายฟอนต์นี้ไปยังทุกหน้าทั้งเล่ม</span>
            </button>
          )}
        </div>
      )}
    </aside>
  );
}
