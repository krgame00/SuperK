"use client";

import type { ReactElement, RefObject } from "react";
import { joinApiKeySlots } from "@/lib/translation/modelPreference";

export interface ApiKeyValidationState {
  status: "idle" | "checking" | "valid" | "invalid";
  message?: string;
}

export interface SettingsGeminiApiKeysCardProps {
  apiKeySlots: string[];
  apiKeyLimit: number;
  apiKeyInputRef: RefObject<HTMLInputElement | null>;
  apiKeyValidation: ApiKeyValidationState;
  onUserApiKeyChange: (key: string) => void;
  onResetValidation: () => void;
  focusApiKey: boolean;
  hasValidateHandler: boolean;
  onValidateApiKey: () => Promise<void>;
}

export function SettingsGeminiApiKeysCard({
  apiKeySlots,
  apiKeyLimit,
  apiKeyInputRef,
  apiKeyValidation,
  onUserApiKeyChange,
  onResetValidation,
  focusApiKey,
  hasValidateHandler,
  onValidateApiKey,
}: SettingsGeminiApiKeysCardProps): ReactElement {
  return (
    <div className="rounded-xl border border-border/70 bg-background/45 p-3">
      <div className="mb-2 flex items-center justify-between gap-3">
        <span className="block text-xs font-medium text-muted">
          Gemini API Keys
        </span>
        <span className="rounded-full border border-border/70 bg-surface px-2 py-0.5 text-[10px] font-medium text-muted">
          เชื่อมต่อ {apiKeySlots.filter(Boolean).length}/{apiKeyLimit} Keys
        </span>
      </div>
      <div className="space-y-1.5">
        {apiKeySlots.map((value, index) => {
          const slot = index + 1;
          const isPrimary = index === 0;
          return (
            <input
              key={slot}
              ref={isPrimary ? apiKeyInputRef : undefined}
              id={isPrimary ? "settings-api-key" : `settings-api-key-${slot}`}
              aria-label={isPrimary ? "Gemini API Key" : `API Key ${slot}`}
              aria-describedby={isPrimary && apiKeyValidation.status === "invalid" ? "settings-api-key-error" : undefined}
              aria-invalid={isPrimary ? apiKeyValidation.status === "invalid" : undefined}
              type="password"
              value={value}
              onChange={(event) => {
                const next = [...apiKeySlots];
                next[index] = event.target.value;
                onUserApiKeyChange(joinApiKeySlots(next, apiKeyLimit));
                if (apiKeyValidation.status !== "idle") {
                  onResetValidation();
                }
              }}
              placeholder={`API Key ${slot}${isPrimary ? " (หลัก)" : ""}`}
              className="w-full rounded-md border border-surface-hover bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            />
          );
        })}
      </div>
      <p className="mt-1 text-[10px] leading-relaxed text-muted">
        ใส่ได้สูงสุด {apiKeyLimit} Keys ระบบจะตรวจแยก Credential validity ออกจากสถานะโมเดล และใช้ Key ผู้ใช้ก่อน Server fallback โดยไม่เปิดเผยค่า Key หากไม่ใส่จะใช้ Key จาก{" "}
        <code className="text-foreground">.env.local</code>. สร้าง Key ได้ที่{" "}
        <a
          href="https://aistudio.google.com/app/apikey"
          target="_blank"
          rel="noreferrer"
          className="text-primary-text hover:underline"
        >
          Google AI Studio
        </a>
        .
      </p>
      {focusApiKey && hasValidateHandler && (
        <div className="mt-2 space-y-1.5">
          <button
            type="button"
            onClick={() => void onValidateApiKey()}
            disabled={apiKeyValidation.status === "checking"}
            className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-content hover:bg-primary-hover disabled:cursor-wait disabled:opacity-60"
          >
            {apiKeyValidation.status === "checking"
              ? "กำลังตรวจสอบ API Key..."
              : "บันทึกและตรวจสอบ API Key"}
          </button>
          {apiKeyValidation.status === "invalid" && (
            <p id="settings-api-key-error" role="alert" className="text-xs text-red-400">
              {apiKeyValidation.message}
            </p>
          )}
          {apiKeyValidation.status === "valid" && (
            <p role="status" className="text-xs text-emerald-400">
              {apiKeyValidation.message}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
