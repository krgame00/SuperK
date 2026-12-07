"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type ReactElement,
  type RefObject,
  type SetStateAction,
} from "react";
import { AlertTriangle, Check, ChevronDown, Loader2, Search } from "lucide-react";
import {
  MANUAL_IMAGE_MODEL_IDS,
  catalogModelMeta,
  isUnstableImageModel,
} from "@/lib/translation/imageModelChoices";
import {
  AUTO_MODEL_PREFERENCE,
  OPENAI_COMPATIBLE_PRESETS,
  isVisionModelName,
  joinApiKeySlots,
  normalizeLocalBaseUrl,
  splitApiKeySlots,
  type ModelPreference,
} from "@/lib/translation/modelPreference";
import {
  DEFAULT_LOCAL_BASE_URL,
  type GeminiCatalogView,
  type LocalEngineStatus,
} from "./types";

export interface SettingsAiModelSectionProps {
  isOpen: boolean;
  focusApiKey: boolean;
  modelPreference: ModelPreference;
  onModelPreferenceChange: (model: ModelPreference) => void;
  allowPreviewModels: boolean;
  onAllowPreviewModelsChange?: (enabled: boolean) => void;
  userApiKey: string;
  onUserApiKeyChange: (key: string) => void;
  apiKeyInputRef: RefObject<HTMLInputElement | null>;
  onValidateApiKey?: (key: string) => Promise<{ ok: boolean; message?: string }>;
  onApiKeyValidated?: () => void;
  modelPickerOpen: boolean;
  setModelPickerOpen: Dispatch<SetStateAction<boolean>>;
  modelSearch: string;
  setModelSearch: Dispatch<SetStateAction<string>>;
  onCloseFontPicker: () => void;
}

export function SettingsAiModelSection({
  isOpen,
  focusApiKey,
  modelPreference,
  onModelPreferenceChange,
  allowPreviewModels,
  onAllowPreviewModelsChange,
  userApiKey,
  onUserApiKeyChange,
  apiKeyInputRef,
  onValidateApiKey,
  onApiKeyValidated,
  modelPickerOpen,
  setModelPickerOpen,
  modelSearch,
  setModelSearch,
  onCloseFontPicker,
}: SettingsAiModelSectionProps): ReactElement {
  const [apiKeyValidation, setApiKeyValidation] = useState<{
    status: "idle" | "checking" | "valid" | "invalid";
    message?: string;
  }>({ status: "idle" });
  const [geminiCatalog, setGeminiCatalog] = useState<GeminiCatalogView | null>(null);
  const [catalogStatus, setCatalogStatus] = useState<"idle" | "loading" | "error">("idle");
  const apiKeyLimit = geminiCatalog?.maxKeys ?? 10;
  const apiKeySlots = splitApiKeySlots(userApiKey, apiKeyLimit);
  const [localBaseUrlInput, setLocalBaseUrlInput] = useState(() =>
    modelPreference.engine === "local" ? modelPreference.baseUrl : DEFAULT_LOCAL_BASE_URL,
  );
  const [localApiKeyInput, setLocalApiKeyInput] = useState(() =>
    modelPreference.engine === "local" ? (modelPreference.apiKey ?? "") : "",
  );
  const [localEngineStatus, setLocalEngineStatus] = useState<LocalEngineStatus>({ state: "idle" });
  const localProbeSeqRef = useRef(0);

  const modelPreferenceRef = useRef(modelPreference);
  modelPreferenceRef.current = modelPreference;
  const onModelPreferenceChangeRef = useRef(onModelPreferenceChange);
  onModelPreferenceChangeRef.current = onModelPreferenceChange;

  const probeLocalEngineStatus = useCallback(async (rawBaseUrl: string, rawApiKey?: string) => {
    const seq = ++localProbeSeqRef.current;
    setLocalEngineStatus({ state: "checking" });
    try {
      const trimmedKey = rawApiKey?.trim() || "";
      const response = await fetch("/api/translate/local-models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ baseUrl: rawBaseUrl, ...(trimmedKey ? { apiKey: trimmedKey } : {}) }),
      });
      const data = await response.json() as { ok?: boolean; models?: Array<{ id: string }>; error?: string };
      if (seq !== localProbeSeqRef.current) return;
      if (response.ok && data.ok === true && Array.isArray(data.models)) {
        setLocalEngineStatus({ state: "connected", models: data.models });
        const currentPref = modelPreferenceRef.current;
        if (currentPref.engine === "local") {
          const hasCurrentModel = data.models.some((m) => m.id === currentPref.model);
          if (!hasCurrentModel || !currentPref.model) {
            const preferred =
              data.models.find((m) => isVisionModelName(m.id))?.id || data.models[0]?.id;
            if (preferred) {
              onModelPreferenceChangeRef.current({ ...currentPref, model: preferred });
            }
          }
        }
      } else {
        setLocalEngineStatus({ state: "unreachable", message: data.error || "ตรวจสอบ Local Engine ไม่สำเร็จ" });
      }
    } catch {
      if (seq !== localProbeSeqRef.current) return;
      setLocalEngineStatus({ state: "unreachable", message: "ตรวจสอบ Local Engine ไม่สำเร็จ" });
    }
  }, []);

  const commitLocalBaseUrl = () => {
    const normalized = normalizeLocalBaseUrl(localBaseUrlInput);
    if (!normalized) return;
    const trimmedKey = localApiKeyInput.trim();
    const prevKey = modelPreference.engine === "local" ? (modelPreference.apiKey ?? "") : "";
    if (
      modelPreference.engine !== "local" ||
      modelPreference.baseUrl !== normalized ||
      prevKey !== trimmedKey
    ) {
      onModelPreferenceChange({
        engine: "local",
        baseUrl: normalized,
        model: modelPreference.engine === "local" ? modelPreference.model : "",
        ...(trimmedKey ? { apiKey: trimmedKey } : {}),
      });
    }
    void probeLocalEngineStatus(normalized, trimmedKey);
  };

  const selectLocalPreference = () => {
    const normalized = normalizeLocalBaseUrl(localBaseUrlInput) ?? "";
    const trimmedKey = localApiKeyInput.trim();
    onModelPreferenceChange({
      engine: "local",
      baseUrl: normalized,
      model: modelPreference.engine === "local" ? modelPreference.model : "",
      ...(trimmedKey ? { apiKey: trimmedKey } : {}),
    });
    setModelPickerOpen(false);
    setModelSearch("");
    if (normalized) void probeLocalEngineStatus(normalized, trimmedKey);
  };

  const loadGeminiCatalog = useCallback(async (force: boolean) => {
    setCatalogStatus("loading");
    try {
      const response = await fetch("/api/translate/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: userApiKey, force }),
      });
      if (!response.ok) throw new Error(`Catalog HTTP ${response.status}`);
      const nextCatalog = (await response.json()) as GeminiCatalogView;
      const count = nextCatalog && Array.isArray(nextCatalog.models) ? nextCatalog.models.length : 0;
      if (nextCatalog && Array.isArray(nextCatalog.models)) {
        setGeminiCatalog(nextCatalog);
      }
      setCatalogStatus("idle");
      if (force) {
        const toast = (await import("react-hot-toast")).default;
        toast.success(`รีเฟรชรายการโมเดลสำเร็จ (${count} โมเดล)`);
      }
    } catch {
      setCatalogStatus("error");
      if (force) {
        const toast = (await import("react-hot-toast")).default;
        toast.error("รีเฟรชรายการโมเดลไม่สำเร็จ กรุณาตรวจสอบ API Key หรือการเชื่อมต่อ");
      }
    }
  }, [userApiKey]);

  useEffect(() => {
    if (!isOpen) return;
    const resetFrame = window.requestAnimationFrame(() => {
      setApiKeyValidation({ status: "idle" });
    });
    return () => {
      window.cancelAnimationFrame(resetFrame);
    };
  }, [isOpen, focusApiKey]);

  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => {
      void loadGeminiCatalog(false);
    }, 150);
    return () => {
      window.clearTimeout(timer);
    };
  }, [isOpen, loadGeminiCatalog]);

  const handleValidateApiKey = async () => {
    if (!onValidateApiKey) return;
    if (!userApiKey.trim()) {
      setApiKeyValidation({
        status: "invalid",
        message: "กรุณากรอก Gemini API Key ก่อนตรวจสอบ",
      });
      apiKeyInputRef.current?.focus();
      return;
    }

    setApiKeyValidation({ status: "checking" });
    const result = await onValidateApiKey(userApiKey.trim());
    if (result.ok) {
      setApiKeyValidation({
        status: "valid",
        message: result.message || "API Key พร้อมใช้งาน",
      });
      void loadGeminiCatalog(true);
      onApiKeyValidated?.();
    } else {
      setApiKeyValidation({
        status: "invalid",
        message: result.message || "API Key ใช้งานไม่ได้ กรุณาตรวจสอบอีกครั้ง",
      });
      apiKeyInputRef.current?.focus();
      apiKeyInputRef.current?.select();
    }
  };

  const usableModels =
    geminiCatalog &&
    !geminiCatalog.stale &&
    geminiCatalog.source !== "bootstrap" &&
    Array.isArray(geminiCatalog.models)
      ? geminiCatalog.models.filter((model) =>
          MANUAL_IMAGE_MODEL_IDS.has(model.id) &&
          model.availabilityCount > 0 &&
          model.compatibility.image !== "incompatible" &&
          (model.status === "ready" || model.status === "partial_quota"),
        )
      : [];
  const selectedCatalogModel = usableModels.find((model) => modelPreference.engine === "gemini" && model.id === modelPreference.model);
  const selectedModelNeedsAutoRecovery =
    modelPreference.engine === "gemini" &&
    (
      !selectedCatalogModel ||
      selectedCatalogModel.status === "high_demand" ||
      selectedCatalogModel.status === "quota_cooldown" ||
      selectedCatalogModel.status === "recovery"
    );
  const selectedModelRecoveryMessage = !selectedCatalogModel
    ? "โมเดลที่บันทึกไว้ใช้งานไม่ได้ในตอนนี้"
    : selectedCatalogModel.status === "high_demand"
      ? "โมเดลที่เลือกกำลังมีโหลดสูง"
      : selectedCatalogModel.status === "quota_cooldown"
        ? "คีย์ของโมเดลที่เลือกกำลังอยู่ในช่วงคูลดาวน์"
        : "โมเดลที่เลือกกำลังทดสอบการกู้คืน";
  const normalizedModelSearch = modelSearch.trim().toLowerCase();
  const visibleUsableModels = usableModels.filter((model) => {
    if (!normalizedModelSearch) return true;
    return [
      model.id,
      model.displayName,
      catalogModelMeta(model),
      model.releaseChannel,
    ].some((value) => value.toLowerCase().includes(normalizedModelSearch));
  });
  const autoMatchesSearch =
    !normalizedModelSearch ||
    "auto automatic อัตโนมัติ".includes(normalizedModelSearch);
  const localMatchesSearch =
    !normalizedModelSearch ||
    "local ollama llama โลคอล โดเมนภายใน".includes(normalizedModelSearch);
  const localEngineModels =
    localEngineStatus.state === "connected" ? localEngineStatus.models : [];
  const localModelOptions =
    modelPreference.engine === "local" &&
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
    <>
      <div className="rounded-xl border border-border/70 bg-background/45 p-3">
        <div className="mb-1 flex items-center justify-between gap-2">
          <label htmlFor="settings-model-preference" className="block text-xs font-medium text-muted">
            Model Preference (โมเดล Gemini)
          </label>
          <button
            type="button"
            aria-label="รีเฟรชรายการโมเดล"
            onClick={() => void loadGeminiCatalog(true)}
            disabled={catalogStatus === "loading"}
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-[10px] font-medium text-primary hover:bg-surface-hover disabled:cursor-wait disabled:opacity-60 cursor-pointer"
          >
            {catalogStatus === "loading" ? (
              <>
                <Loader2 className="h-3 w-3 animate-spin" />
                <span>กำลังรีเฟรช...</span>
              </>
            ) : (
              <span>รีเฟรช</span>
            )}
          </button>
        </div>

        <div className="w-full max-w-full">
          <button
            id="settings-model-preference"
            type="button"
            aria-label="Model Preference (โมเดล Gemini)"
            aria-haspopup="listbox"
            aria-expanded={modelPickerOpen}
            aria-controls="settings-model-listbox"
            onClick={() => {
              setModelPickerOpen((open) => !open);
              onCloseFontPicker();
              setModelSearch("");
            }}
            className="flex w-full min-w-0 items-center justify-between gap-3 rounded-md border border-surface-hover bg-background px-3 py-2 text-left text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">
                {modelPreference.engine === "auto"
                  ? "Auto"
                  : modelPreference.engine === "local"
                    ? `Local · ${modelPreference.model || "not configured"}`
                    : selectedCatalogModel?.displayName ?? modelPreference.model}
              </span>
              <span className="block truncate text-[10px] font-normal text-muted">
                {modelPreference.engine === "auto"
                  ? "ใช้โมเดลและ Key ที่พร้อมใช้อัตโนมัติ"
                  : modelPreference.engine === "local"
                    ? modelPreference.baseUrl || "ยังไม่ได้ตั้งค่า base URL"
                    : selectedCatalogModel
                      ? catalogModelMeta(selectedCatalogModel)
                      : "Unavailable · ไม่สามารถเลือกซ้ำได้"}
              </span>
            </span>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-muted transition-transform ${modelPickerOpen ? "rotate-180" : ""}`}
              aria-hidden="true"
            />
          </button>

          {modelPickerOpen && (
            <div className="mt-2 overflow-hidden rounded-lg border border-border bg-surface shadow-lg">
              <div className="border-b border-border/70 p-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" aria-hidden="true" />
                  <input
                    type="search"
                    role="searchbox"
                    aria-label="ค้นหาโมเดล"
                    autoFocus
                    value={modelSearch}
                    onChange={(event) => setModelSearch(event.target.value)}
                    placeholder="ค้นหาโมเดล..."
                    className="w-full rounded-md border border-border bg-background py-2 pl-8 pr-3 text-xs text-foreground placeholder:text-muted/80 focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>
              </div>

              <div
                id="settings-model-listbox"
                role="listbox"
                aria-label="รายการโมเดล Gemini"
                className="max-h-64 overflow-y-auto p-1.5 [scrollbar-width:thin]"
              >
                {autoMatchesSearch && (
                  <button
                    type="button"
                    role="option"
                    aria-selected={modelPreference.engine === "auto"}
                    onClick={() => {
                      onModelPreferenceChange(AUTO_MODEL_PREFERENCE);
                      setModelPickerOpen(false);
                      setModelSearch("");
                    }}
                    className={`flex w-full items-start gap-2 rounded-md px-2.5 py-2 text-left transition-colors ${
                      modelPreference.engine === "auto"
                        ? "bg-primary/15 text-primary"
                        : "text-foreground hover:bg-surface-hover"
                    }`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-semibold">Auto</span>
                      <span className="block text-[10px] text-muted">
                        เลือกโมเดลและ Key ที่พร้อมใช้อัตโนมัติ
                      </span>
                    </span>
                    {modelPreference.engine === "auto" && <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
                  </button>
                )}

                {localMatchesSearch && (
                  <button
                    type="button"
                    role="option"
                    aria-selected={modelPreference.engine === "local"}
                    onClick={selectLocalPreference}
                    className={`flex w-full items-start gap-2 rounded-md px-2.5 py-2 text-left transition-colors ${
                      modelPreference.engine === "local"
                        ? "bg-primary/15 text-primary"
                        : "text-foreground hover:bg-surface-hover"
                    }`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-semibold">Local (โดเมนภายใน)</span>
                      <span className="block text-[10px] text-muted">
                        แปลผ่าน Local LLM บนเครื่องนี้ (เช่น Ollama, llama.cpp) — ไม่ใช้คีย์และไม่ส่งข้อมูลขึ้นคลาวด์
                      </span>
                    </span>
                    {modelPreference.engine === "local" && <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
                  </button>
                )}

                {visibleUsableModels.map((model) => (
                  <button
                    key={model.id}
                    type="button"
                    role="option"
                    aria-selected={modelPreference.engine === "gemini" && modelPreference.model === model.id}
                    aria-label={`${model.displayName} ${catalogModelMeta(model)}`}
                    onClick={() => {
                      onModelPreferenceChange({ engine: "gemini", model: model.id });
                      setModelPickerOpen(false);
                      setModelSearch("");
                    }}
                    className={`flex w-full min-w-0 items-start gap-2 rounded-md px-2.5 py-2 text-left transition-colors ${
                      modelPreference.engine === "gemini" && modelPreference.model === model.id
                        ? "bg-primary/15 text-primary"
                        : "text-foreground hover:bg-surface-hover"
                    }`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="block truncate text-xs font-semibold">{model.displayName}</span>
                        {isUnstableImageModel(model.id) && (
                          <span className="shrink-0 rounded-full border border-amber-400/40 bg-amber-400/10 px-1.5 py-0.5 text-[9px] font-semibold text-amber-300">
                            Experimental / Unstable
                          </span>
                        )}
                      </span>
                      <span className="block truncate text-[10px] text-muted">{catalogModelMeta(model)}</span>
                      {isUnstableImageModel(model.id) && (
                        <span className="mt-0.5 block text-[10px] leading-tight text-amber-300">
                          ยังไม่ยืนยันเสถียรกับงานแปลภาพ
                        </span>
                      )}
                    </span>
                    {modelPreference.engine === "gemini" && modelPreference.model === model.id && <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
                  </button>
                ))}

                {!autoMatchesSearch && visibleUsableModels.length === 0 && (
                  <div className="px-3 py-5 text-center text-xs text-muted">
                    ไม่พบโมเดลที่ใช้งานได้ตรงกับคำค้น
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {selectedModelNeedsAutoRecovery && (
          <div className="mt-1.5 flex items-center justify-between gap-2 rounded-md border border-amber-400/30 bg-amber-400/5 px-2 py-1.5">
            <p className="text-[10px] leading-relaxed text-amber-400">
              {selectedModelRecoveryMessage}
            </p>
            <button
              type="button"
              onClick={() => onModelPreferenceChange(AUTO_MODEL_PREFERENCE)}
              className="shrink-0 rounded border border-amber-400/40 px-2 py-1 text-[10px] font-medium text-amber-300 hover:bg-amber-400/10"
            >
              เปลี่ยนเป็น Auto
            </button>
          </div>
        )}

        {modelPreference.engine === "local" && (
          <div className="mt-2 rounded-lg border border-border/70 bg-background/60 p-2.5">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label htmlFor="settings-local-base-url" className="block text-[11px] font-medium text-muted">
                Local Engine (Ollama / llama.cpp)
              </label>
              <button
                type="button"
                aria-label="รีเฟรชสถานะ Local Engine"
                onClick={commitLocalBaseUrl}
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
                    setLocalBaseUrlInput(preset.baseUrl);
                    const trimmedKey = localApiKeyInput.trim();
                    onModelPreferenceChange({
                      engine: "local",
                      baseUrl: preset.baseUrl,
                      model: preset.defaultModel,
                      ...(trimmedKey ? { apiKey: trimmedKey } : {}),
                    });
                    void probeLocalEngineStatus(preset.baseUrl, trimmedKey);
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
              onChange={(event) => setLocalBaseUrlInput(event.target.value)}
              onBlur={commitLocalBaseUrl}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  commitLocalBaseUrl();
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
              onChange={(event) => setLocalApiKeyInput(event.target.value)}
              onBlur={commitLocalBaseUrl}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  commitLocalBaseUrl();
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
            {modelPreference.engine === "local" && modelPreference.model && !isVisionModelName(modelPreference.model) && (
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
        )}

        <div className="mt-1.5 flex items-start justify-between gap-3 text-[10px] leading-relaxed text-muted">
          <span>
            {catalogStatus === "loading" && !geminiCatalog
              ? "กำลังโหลดโมเดลจาก Gemini..."
              : catalogStatus === "error"
                ? "โหลดรายการโมเดลไม่ได้ ระบบจะใช้ข้อมูลแคชหรือโหมดกู้คืนเมื่อแปล"
                : geminiCatalog
                  ? `Credentials ${geminiCatalog.validKeys}/${geminiCatalog.totalKeys} valid · ${usableModels.length} เลือกได้ จาก ${geminiCatalog.models.length} โมเดล${geminiCatalog.stale ? " · ข้อมูลแคช" : ""}`
                  : "รายการโมเดลจะถูกค้นหาจาก Gemini API Key ที่ใช้งานจริง"}
          </span>
        </div>
        {geminiCatalog && (
          <details className="mt-2 rounded-md border border-border/60 bg-background/40 px-2 py-1.5 text-[10px] text-muted">
            <summary className="cursor-pointer font-medium text-foreground">
              รายละเอียดสถานะ Gemini
            </summary>
            <div className="mt-2 space-y-1.5">
              {geminiCatalog.models.map((model) => (
                <div key={model.id} className="flex items-start justify-between gap-2">
                  <span className="truncate text-foreground">{model.displayName}</span>
                  <span className="shrink-0 text-right">{catalogModelMeta(model)}</span>
                </div>
              ))}
              <div className="border-t border-border/60 pt-1.5">
                {geminiCatalog.keys.map((key) => (
                  <div key={key.slot} className="flex justify-between gap-2">
                    <span>Key {key.slot} · {key.owner}</span>
                    <span>{key.valid ? `Valid · ${key.modelCount} models` : key.errorCode ?? "Invalid"}</span>
                  </div>
                ))}
              </div>
            </div>
          </details>
        )}
        <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs text-muted">
          <input
            type="checkbox"
            aria-label="อนุญาต Preview models ใน Auto"
            checked={allowPreviewModels}
            onChange={(event) => onAllowPreviewModelsChange?.(event.target.checked)}
            className="accent-primary"
          />
          ใช้ Preview / Experimental models ใน Auto
        </label>
      </div>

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
                    setApiKeyValidation({ status: "idle" });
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
            className="text-primary hover:underline"
          >
            Google AI Studio
          </a>
          .
        </p>
        {focusApiKey && onValidateApiKey && (
          <div className="mt-2 space-y-1.5">
            <button
              type="button"
              onClick={() => void handleValidateApiKey()}
              disabled={apiKeyValidation.status === "checking"}
              className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary-hover disabled:cursor-wait disabled:opacity-60"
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

    </>
  );
}
