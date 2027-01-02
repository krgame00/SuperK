"use client";

import { useState, type ReactElement } from "react";
import { ChevronDown, Plus } from "lucide-react";
import {
  TARGET_LANGUAGES,
  resolveTargetLanguage,
  getAllowedThaiTokens,
  saveCustomAllowedThaiTokens,
  removeAllowedThaiTokens,
} from "@/lib/languagePolicy";

export interface SettingsLanguageCardsProps {
  sourceLang: string;
  onSourceLangChange: (lang: string) => void;
  targetLang: string;
  onTargetLangChange?: (lang: string) => void;
}

export function SettingsLanguageCards({
  sourceLang,
  onSourceLangChange,
  targetLang,
  onTargetLangChange,
}: SettingsLanguageCardsProps): ReactElement {
  const targetResolution = resolveTargetLanguage(targetLang);

  return (
    <>
      <div className="rounded-xl border border-border/70 bg-background/45 p-3">
        <label htmlFor="settings-source-lang" className="mb-1 block text-xs font-medium text-muted">
          Source Language (ภาษาต้นฉบับ)
        </label>
        <div className="relative">
          <select
            id="settings-source-lang"
            aria-label="Source Language (ภาษาต้นฉบับ)"
            value={sourceLang}
            onChange={(e) => onSourceLangChange(e.target.value)}
            className="w-full appearance-none rounded-md border border-surface-hover bg-background px-3 py-2 pr-8 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
          >
            <option value="auto">Auto Detect (ตรวจจับอัตโนมัติ)</option>
            <option value="Japanese">Japanese (日本語)</option>
            <option value="Korean">Korean (한국어)</option>
            <option value="Chinese">Chinese (中文)</option>
            <option value="English">English</option>
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
        </div>
      </div>

      <div className="rounded-xl border border-border/70 bg-background/45 p-3">
        <label htmlFor="settings-target-lang" className="mb-1 block text-xs font-medium text-muted">
          Target Language (ภาษาปลายทาง)
        </label>
        <div className="relative">
          <select id="settings-target-lang" aria-label="Target Language (ภาษาปลายทาง)"
            value={targetResolution.status === "resolved" ? targetResolution.profile.id : ""}
            onChange={(event) => onTargetLangChange?.(event.target.value)}
            disabled={!onTargetLangChange}
            className="w-full appearance-none rounded-md border border-surface-hover bg-background px-3 py-2 pr-8 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary">
            {targetResolution.status === "blocked" && <option value="">เลือกภาษาและระบบอักษร</option>}
            {TARGET_LANGUAGES.map((target) => <option key={target.id} value={target.id}>{target.label}</option>)}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
        </div>
        <p className="mt-2 text-xs text-muted">ใช้สำหรับงานแปลถัดไป ภาษาของหน้าที่แปลแล้วจะเปลี่ยนเมื่อแปลหน้านั้นใหม่</p>
        {targetResolution.status === "blocked" && <p role="alert" className="mt-2 text-xs text-amber-500">{targetResolution.message}</p>}
      </div>

    </>
  );
}

export interface SettingsWhitelistAndSfxSectionProps {
  sfxMode: "ignore" | "preserve" | "translate";
  onSfxModeChange?: (mode: "ignore" | "preserve" | "translate") => void;
}

export function SettingsWhitelistAndSfxSection({
  sfxMode,
  onSfxModeChange,
}: SettingsWhitelistAndSfxSectionProps): ReactElement {
  const [customTokens, setCustomTokens] = useState<readonly string[]>(() => getAllowedThaiTokens());
  const [newCustomToken, setNewCustomToken] = useState("");

  return (
    <>
      <div className="rounded-xl border border-border/70 bg-background/45 p-3">
        <div className="mb-2 flex items-center justify-between">
          <div>
            <span className="text-xs font-medium text-foreground">คำ/ตัวย่อภาษาอังกฤษที่อนุญาต (Whitelist)</span>
            <p className="text-[11px] text-muted">คำที่ไม่ต้องการให้ระบบแจ้งเตือนว่ามีภาษาอื่นปน เช่น AV, NTR, 3D, Vivi</p>
          </div>
          <span className="text-[10px] text-muted">{customTokens.length} คำ</span>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newCustomToken.trim()) return;
            saveCustomAllowedThaiTokens([newCustomToken.trim()]);
            setCustomTokens(getAllowedThaiTokens());
            setNewCustomToken("");
          }}
          className="flex gap-2 mb-2"
        >
          <input
            id="settings-custom-token-input"
            aria-label="เพิ่มคำที่อนุญาต"
            type="text"
            value={newCustomToken}
            onChange={(e) => setNewCustomToken(e.target.value)}
            placeholder="เช่น AV, NTR, Vivi"
            className="flex-1 rounded border border-surface-hover bg-background px-2 py-1 text-xs text-foreground placeholder:text-muted/80 focus:outline-none focus:ring-1 focus:ring-primary"
          />
          <button
            type="submit"
            className="flex items-center justify-center rounded bg-primary px-2.5 py-1 text-xs text-primary-content hover:bg-primary-hover cursor-pointer"
            title="เพิ่มคำที่อนุญาต"
            aria-label="เพิ่มคำที่อนุญาต"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </form>

        {customTokens.length > 0 && (
          <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pt-1">
            {customTokens.map((token) => (
              <span
                key={token}
                className="inline-flex items-center gap-1 rounded bg-surface px-2 py-0.5 text-[11px] font-medium text-foreground border border-border/60"
              >
                {token}
                <button
                  type="button"
                  aria-label={`ลบคำ ${token}`}
                  onClick={() => {
                    removeAllowedThaiTokens(token);
                    setCustomTokens(getAllowedThaiTokens());
                  }}
                  className="text-muted hover:text-destructive cursor-pointer ml-0.5"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {onSfxModeChange && (
        <div className="rounded-xl border border-border/70 bg-background/45 p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-muted">โหมดเสียงเอฟเฟกต์ (SFX Policy)</span>
            <span className="text-[10px] text-primary-text font-semibold">
              {sfxMode === "translate" ? "แปลเป็นไทย (*ตู้ม*)" : sfxMode === "preserve" ? "คงต้นฉบับ" : "ข้าม SFX"}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {([
              { id: "ignore", label: "ข้าม SFX" },
              { id: "preserve", label: "คงต้นฉบับ" },
              { id: "translate", label: "แปล (*ตู้ม*)" },
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-label={`โหมด SFX: ${opt.label}`}
                onClick={() => onSfxModeChange(opt.id)}
                className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                  sfxMode === opt.id
                    ? "border-primary bg-primary/15 text-primary-text"
                    : "border-surface-hover bg-surface text-muted hover:text-foreground"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

    </>
  );
}
