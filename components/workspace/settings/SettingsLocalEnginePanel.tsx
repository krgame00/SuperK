"use client";

import type { ReactElement } from "react";
import { AlertTriangle } from "lucide-react";
import {
  OPENAI_COMPATIBLE_PRESETS,
  isVisionModelName,
  type ModelPreference,
} from "@/lib/translation/modelPreference";
import {
  DEFAULT_LOCAL_BASE_URL,
  type LocalEngineStatus,
} from "./types";

export interface SettingsLocalEnginePanelProps {
  modelPreference: Extract<ModelPreference, { engine: "local" }>;
  onModelPreferenceChange: (model: ModelPreference) => void;
  localBaseUrlInput: string;
  onLocalBaseUrlInputChange: (value: string) => void;
  localApiKeyInput: string;
  onLocalApiKeyInputChange: (value: string) => void;
  localEngineStatus: LocalEngineStatus;
  onCommitLocalBaseUrl: () => void;
  onProbeLocalEngineStatus: (rawBaseUrl: string, rawApiKey?: string) => Promise<void>;
}

export function SettingsLocalEnginePanel({
  modelPreference,
  onModelPreferenceChange,
  localBaseUrlInput,
  onLocalBaseUrlInputChange,
  localApiKeyInput,
  onLocalApiKeyInputChange,
  localEngineStatus,
  onCommitLocalBaseUrl,
  onProbeLocalEngineStatus,
}: SettingsLocalEnginePanelProps): ReactElement {
  const localEngineModels =
    localEngineStatus.state === "connected" ? localEngineStatus.models : [];
  const localModelOptions =
    modelPreference.model &&
    !localEngineModels.some((model) => model.id === modelPreference.model)
      ? [{ id: modelPreference.model }, ...localEngineModels]
      : localEngineModels;
  const localStatusView = (() => {
    switch (localEngineStatus.state) {
      case "idle":
        return { dot: "bg-muted", text: "ยังไม่ได้ตรวจสถานะ" };
      case "checking":
        return { dot: "bg-amber-400 animate-pulse", text: "กำลังตรวจสอบ..." };
      case "connected":
        return { dot: "bg-emerald-400", text: `เชื่อมต่อแล้ว · ${localEngineStatus.models.length} โมเดล` };
      case "unreachable":
        return { dot: "bg-red-400", text: localEngineStatus.message };
    }
  })();

  return (
    <div className="mt-2 rounded-lg border border-border/70 bg-background/60 p-2.5">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <label htmlFor="settings-local-base-url" className="block text-[11px] font-medium text-muted">
          Local Engine (Ollama / llama.cpp)
        </label>
        <button
          type="button"
          aria-label="รีเฟรชสถานะ Local Engine"
          onClick={onCommitLocalBaseUrl}
          disabled={localEngineStatus.state === "checking"}
          className="rounded px-2 py-1 text-[10px] font-medium text-primary hover:bg-surface-hover disabled:cursor-wait disabled:opacity-60"
        >
          {localEngineStatus.state === "checking" ? "กำลังตรวจสอบ..." : "รีเฟรช"}
        </button>
      </div>
      <div className="mb-1.5 flex flex-wrap gap-1">
        {OPENAI_COMPATIBLE_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => {
              onLocalBaseUrlInputChange(preset.baseUrl);
              const trimmedKey = localApiKeyInput.trim();
              onModelPreferenceChange({
                engine: "local",
                baseUrl: preset.baseUrl,
                model: preset.defaultModel,
                ...(trimmedKey ? { apiKey: trimmedKey } : {}),
              });
              void onProbeLocalEngineStatus(preset.baseUrl, trimmedKey);
            }}
            className="rounded border border-surface-hover bg-background px-1.5 py-0.5 text-[10px] text-muted hover:border-primary/50 hover:text-foreground"
          >
            {preset.label}
          </button>
        ))}
      </div>
      <input
        id="settings-local-base-url"
        type="text"
        value={localBaseUrlInput}
        onChange={(event) => onLocalBaseUrlInputChange(event.target.value)}
        onBlur={onCommitLocalBaseUrl}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            onCommitLocalBaseUrl();
          }
        }}
        placeholder={DEFAULT_LOCAL_BASE_URL}
        className="w-full rounded-md border border-surface-hover bg-background px-2 py-1.5 text-xs text-foreground placeholder:text-muted/80 focus:outline-none focus:ring-1 focus:ring-primary"
      />
      <input
        id="settings-local-api-key"
        type="password"
        aria-label="API Key สำหรับ OpenAI-Compatible Endpoint"
        value={localApiKeyInput}
        onChange={(event) => onLocalApiKeyInputChange(event.target.value)}
        onBlur={onCommitLocalBaseUrl}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            onCommitLocalBaseUrl();
          }
        }}
        placeholder="API Key (เว้นว่างได้สำหรับ Ollama / LM Studio)"
        className="mt-1.5 w-full rounded-md border border-surface-hover bg-background px-2 py-1.5 text-xs text-foreground placeholder:text-muted/80 focus:outline-none focus:ring-1 focus:ring-primary"
      />
      <div className="mt-1.5 flex items-center gap-1.5 text-[10px] text-muted">
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${localStatusView.dot}`} />
        <span className="truncate">{localStatusView.text}</span>
      </div>
      <select
        aria-label="โมเดลของ Local Engine"
        value={modelPreference.model}
        onChange={(event) =>
          onModelPreferenceChange({ ...modelPreference, model: event.target.value })
        }
        disabled={localEngineStatus.state !== "connected"}
        className="mt-2 w-full rounded border border-surface-hover bg-surface px-2 py-1 text-[11px] text-foreground disabled:opacity-60"
      >
        {!modelPreference.model && <option value="">เลือกโมเดล...</option>}
        {localModelOptions.map((model) => {
          const isVision = isVisionModelName(model.id);
          return (
            <option key={model.id} value={model.id}>
              {model.id} {isVision ? "· [👁️ Vision/แปลภาพ]" : "· [📝 ข้อความเท่านั้น]"}
            </option>
          );
        })}
      </select>
      {modelPreference.model && !isVisionModelName(modelPreference.model) && (
        <div className="mt-2 rounded border border-amber-500/30 bg-amber-500/10 p-2 text-[10px] text-amber-500">
          <div className="font-semibold flex items-center gap-1">
            <AlertTriangle className="h-3 w-3 shrink-0" />
            โมเดลนี้เป็นโมเดลข้อความเท่านั้น (Text-only)
          </div>
          <p className="mt-0.5 text-foreground/80 leading-normal">
            ไม่สามารถแปลภาพมังงะทั้งหน้าได้ หากต้องการแปลภาพมังงะ กรุณาเลือกโมเดลสายวิชั่น เช่น <strong>qwen2.5vl:7b</strong>
          </p>
          {localModelOptions.some((m) => isVisionModelName(m.id)) && (
            <button
              type="button"
              onClick={() => {
                const visionModel = localModelOptions.find((m) => isVisionModelName(m.id));
                if (visionModel) {
                  onModelPreferenceChange({ ...modelPreference, model: visionModel.id });
                }
              }}
              className="mt-1.5 inline-flex items-center gap-1 rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-medium text-amber-300 hover:bg-amber-500/30"
            >
              สลับไปใช้ {localModelOptions.find((m) => isVisionModelName(m.id))?.id} ทันที
            </button>
          )}
        </div>
      )}
      {localEngineStatus.state !== "connected" && (
        <p className="mt-1 text-[10px] text-muted">กดรีเฟรชเพื่อโหลดรายการโมเดลจาก Local Engine</p>
      )}
      <p className="mt-1.5 text-[10px] leading-relaxed text-muted">
        การแปลภาพมังงะทั้งหน้าต้องใช้โมเดลสายวิชั่น (เช่น qwen2.5vl, llama3.2-vision) ส่วนโมเดลข้อความทั่วไปใช้ได้กับการแปลเฉพาะข้อความในบอลลูน
      </p>
    </div>
  );
}
