"use client";

import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import { type GlossaryEntry } from "@/lib/translation/glossary";
import {
  type PronounRelation,
  COMMON_PRONOUN_PRESETS,
  mergePronounRelations,
} from "@/lib/translation/pronounMatrix";
import { TARGET_LANGUAGES, resolveTargetLanguage, getAllowedThaiTokens, saveCustomAllowedThaiTokens, removeAllowedThaiTokens } from "@/lib/languagePolicy";
import { MANUAL_IMAGE_MODEL_IDS } from "@/lib/translation/imageModelChoices";
import {
  AUTO_MODEL_PREFERENCE,
  OPENAI_COMPATIBLE_PRESETS,
  isVisionModelName,
  normalizeLocalBaseUrl,
  type ModelPreference,
} from "@/lib/translation/modelPreference";
import { workspaceResourceManager } from "@/lib/lifecycle/workspaceResourceManager";
import { Plus, Trash2, BookText, Users, Flame, X, ChevronDown, Download, Folder, Search, Check, Sparkles, Power, AlertTriangle, Loader2, Upload, Type, ScrollText, Layers } from "lucide-react";
import {
  BUILTIN_MANGA_FONTS,
  BUILTIN_CANVAS_FONT_VARS,
  MANGA_FONT_CATEGORIES,
  hydrateStoredCustomFonts,
  listCustomFonts,
  registerCustomFontFromFile,
  removeCustomFont,
  subscribeCustomFonts,
  type CustomUploadedFont,
} from "@/lib/customFonts";
import {
  getAskExportDirectory,
  setAskExportDirectory,
  getRememberedDirectoryName,
  pickAndRememberExportDirectory,
  clearRememberedDirectory,
  openRememberedDesktopDirectory,
  isDesktopMode,
  isDirectoryPickerSupported,
  isBraveBrowser,
} from "@/lib/export/saveLocation";

const DEFAULT_LOCAL_BASE_URL = "http://localhost:11434";

// Component-local only: the status light is a probe view, never persisted.
type LocalEngineStatus =
  | { state: "idle" }
  | { state: "checking" }
  | { state: "connected"; models: Array<{ id: string }> }
  | { state: "unreachable"; message: string };

export interface WorkspaceTextStyle {
  fontFamily: string;
  fontSizeMultiplier: number;
  textColor: string;
  textOutline: string;
  categoryFonts?: Partial<Record<string, string>>;
}

interface GeminiCatalogModelView {
  id: string;
  displayName: string;
  description?: string;
  releaseChannel: "stable" | "preview" | "experimental";
  availabilityCount: number;
  totalKeys: number;
  cooldownKeys: number;
  status: "ready" | "partial_quota" | "quota_cooldown" | "high_demand" | "recovery";
  overloadUntil?: number;
  nextRetryAt?: number;
  recoveryInFlight: boolean;
  compatibility: {
    text: "unverified" | "compatible" | "incompatible";
    image: "unverified" | "compatible" | "incompatible";
  };
}

interface GeminiCatalogView {
  owner: "user" | "server" | "mixed";
  source: "live" | "cache" | "bootstrap";
  stale: boolean;
  totalKeys: number;
  maxKeys: number;
  validKeys: number;
  keys: Array<{
    slot: number;
    owner: "user" | "server";
    valid: boolean;
    modelCount: number;
    errorCode?: string;
  }>;
  models: GeminiCatalogModelView[];
}

function splitApiKeySlots(raw: string, limit = 10): string[] {
  const safeLimit = Math.max(1, Math.floor(limit));
  const values = raw
    .split(/[,;\n]+/)
    .map((value) => value.trim())
    .filter(Boolean)
    .slice(0, safeLimit);
  return Array.from({ length: safeLimit }, (_, index) => values[index] ?? "");
}

function joinApiKeySlots(values: string[], limit = 10): string {
  return values
    .map((value) => value.trim())
    .filter(Boolean)
    .slice(0, Math.max(1, Math.floor(limit)))
    .join(",");
}

const UNSTABLE_IMAGE_MODEL_IDS = new Set(["gemini-3.6-flash"]);

function isUnstableImageModel(modelId: string): boolean {
  return UNSTABLE_IMAGE_MODEL_IDS.has(modelId);
}

function catalogModelMeta(model: GeminiCatalogModelView): string {
  const tags = [`${model.availabilityCount}/${model.totalKeys} Keys`];
  const healthLabel: Record<GeminiCatalogModelView["status"], string> = {
    ready: "Ready",
    partial_quota: "Quota limited",
    quota_cooldown: "Quota cooldown",
    high_demand: "High demand",
    recovery: "Recovery",
  };
  tags.push(healthLabel[model.status]);
  if (model.releaseChannel !== "stable") tags.push(model.releaseChannel === "preview" ? "Preview" : "Experimental");
  if (isUnstableImageModel(model.id)) tags.push("Experimental / Unstable");
  if (model.compatibility.image === "compatible") tags.push("Compatible");
  else if (model.compatibility.image === "incompatible") tags.push("Incompatible");
  else tags.push("Unverified");
  return tags.join(" · ");
}

export interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  sourceLang: string;
  onSourceLangChange: (lang: string) => void;
  targetLang?: string;
  onTargetLangChange?: (lang: string) => void;
  textStyle: WorkspaceTextStyle;
  onTextStyleChange: (style: WorkspaceTextStyle | ((prev: WorkspaceTextStyle) => WorkspaceTextStyle)) => void;
  modelPreference: ModelPreference;
  onModelPreferenceChange: (model: ModelPreference) => void;
  allowPreviewModels?: boolean;
  onAllowPreviewModelsChange?: (enabled: boolean) => void;
  userApiKey: string;
  onUserApiKeyChange: (key: string) => void;
  focusApiKey?: boolean;
  onValidateApiKey?: (key: string) => Promise<{ ok: boolean; message?: string }>;
  onApiKeyValidated?: () => void;
  glossary?: GlossaryEntry[];
  onGlossaryChange?: (glossary: GlossaryEntry[]) => void;
  autoLearnGlossary?: boolean;
  onAutoLearnGlossaryChange?: (enabled: boolean) => void;
  pronounMatrix?: PronounRelation[];
  onPronounMatrixChange?: (matrix: PronounRelation[]) => void;
  autoFitBubbleContour?: boolean;
  onAutoFitBubbleContourChange?: (enabled: boolean) => void;
  parallelPages?: number;
  onParallelPagesChange?: (count: number) => void;
  nsfwBypassMode?: boolean;
  onNsfwBypassModeChange?: (enabled: boolean) => void;
  autoProceedOnReview?: boolean;
  onAutoProceedOnReviewChange?: (enabled: boolean) => void;
  sfxMode?: "ignore" | "preserve" | "translate";
  onSfxModeChange?: (mode: "ignore" | "preserve" | "translate") => void;
  onAutoExtractGlossary?: () => void;
  onOpenLogs?: () => void;
}

export function SettingsModal({
  isOpen,
  onClose,
  sourceLang,
  onSourceLangChange,
  targetLang = "th",
  onTargetLangChange,
  textStyle,
  onTextStyleChange,
  modelPreference,
  onModelPreferenceChange,
  allowPreviewModels = false,
  onAllowPreviewModelsChange,
  userApiKey,
  onUserApiKeyChange,
  focusApiKey = false,
  onValidateApiKey,
  onApiKeyValidated,
  glossary = [],
  onGlossaryChange,
  autoLearnGlossary = true,
  onAutoLearnGlossaryChange,
  pronounMatrix = [],
  onPronounMatrixChange,
  autoFitBubbleContour = true,
  onAutoFitBubbleContourChange,
  parallelPages = 2,
  onParallelPagesChange,
  nsfwBypassMode = false,
  onNsfwBypassModeChange,
  autoProceedOnReview = true,
  onAutoProceedOnReviewChange,
  sfxMode = "ignore",
  onSfxModeChange,
  onAutoExtractGlossary,
  onOpenLogs,
}: SettingsModalProps): ReactElement | null {
  const targetResolution = resolveTargetLanguage(targetLang);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const apiKeyInputRef = useRef<HTMLInputElement>(null);
  const previousActiveElementRef = useRef<HTMLElement | null>(null);
  const [apiKeyValidation, setApiKeyValidation] = useState<{
    status: "idle" | "checking" | "valid" | "invalid";
    message?: string;
  }>({ status: "idle" });
  const [geminiCatalog, setGeminiCatalog] = useState<GeminiCatalogView | null>(null);
  const [catalogStatus, setCatalogStatus] = useState<"idle" | "loading" | "error">("idle");
  const apiKeyLimit = geminiCatalog?.maxKeys ?? 10;
  const apiKeySlots = splitApiKeySlots(userApiKey, apiKeyLimit);
  const [newSource, setNewSource] = useState("");
  const [newTarget, setNewTarget] = useState("");
  const [newNote, setNewNote] = useState("");
  const [pronounSpeaker, setPronounSpeaker] = useState("");
  const [pronounListener, setPronounListener] = useState("");
  const [pronounFirstPerson, setPronounFirstPerson] = useState("");
  const [pronounSecondPerson, setPronounSecondPerson] = useState("");
  const [pronounNote, setPronounNote] = useState("");
  const [pronounFilter, setPronounFilter] = useState("");
  const [customTokens, setCustomTokens] = useState<readonly string[]>(() => getAllowedThaiTokens());
  const [newCustomToken, setNewCustomToken] = useState("");
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [modelSearch, setModelSearch] = useState("");
  const [localBaseUrlInput, setLocalBaseUrlInput] = useState(() =>
    modelPreference.engine === "local" ? modelPreference.baseUrl : DEFAULT_LOCAL_BASE_URL,
  );
  const [localApiKeyInput, setLocalApiKeyInput] = useState(() =>
    modelPreference.engine === "local" ? (modelPreference.apiKey ?? "") : "",
  );
  const [localEngineStatus, setLocalEngineStatus] = useState<LocalEngineStatus>({ state: "idle" });
  const localProbeSeqRef = useRef(0);
  const [fontPickerOpen, setFontPickerOpen] = useState(false);
  const [fontSearch, setFontSearch] = useState("");
  const [fontCategoryFilter, setFontCategoryFilter] = useState<
    "all" | "custom" | "manga" | "dialogue" | "action" | "narration"
  >("all");
  const [draftTextColor, setDraftTextColor] = useState(textStyle.textColor || "#000000");
  const [draftTextOutline, setDraftTextOutline] = useState(textStyle.textOutline || "#ffffff");
  const colorCommitTimersRef = useRef<Record<"textColor" | "textOutline", number | null>>({
    textColor: null,
    textOutline: null,
  });
  const [isPurging, setIsPurging] = useState(false);
  const isPurgingBrowserRef = useRef(false);
  const [memoryUsage, setMemoryUsage] = useState<{ usedMB: number; budgetMB: number } | null>(null);
  const [askExportDirectory, setAskExportDirectoryState] = useState(
    () => getAskExportDirectory(),
  );
  const [rememberedDirName, setRememberedDirName] = useState(
    () => getRememberedDirectoryName(),
  );
  const [isDirSupported, setIsDirSupported] = useState(
    () => isDirectoryPickerSupported(),
  );
  const [isBrave, setIsBrave] = useState(false);
  const [customFonts, setCustomFonts] = useState<CustomUploadedFont[]>([]);
  const [customFontMessage, setCustomFontMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const customFontInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void hydrateStoredCustomFonts().then((fonts) => {
      setCustomFonts(fonts);
    });
    return subscribeCustomFonts(() => {
      void listCustomFonts().then((fonts) => {
        setCustomFonts(fonts);
      });
    });
  }, []);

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
      setCustomFonts(updated);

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
    [onTextStyleChange],
  );

  const handleRemoveCustomFont = useCallback(
    async (font: CustomUploadedFont) => {
      await removeCustomFont(font.id);
      const updated = await listCustomFonts();
      setCustomFonts(updated);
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
    [onTextStyleChange, textStyle.fontFamily],
  );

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

  const [pairingToken, setPairingToken] = useState<string>("");
  const [isCopiedToken, setIsCopiedToken] = useState(false);

  // Live page-cache memory readout while the modal is open.
  useEffect(() => {
    if (!isOpen) {
      setMemoryUsage(null);
      return;
    }
    const read = () => {
      try {
        setMemoryUsage({
          usedMB: Math.round(workspaceResourceManager.getCurrentUsageMB()),
          budgetMB: Math.round(workspaceResourceManager.getBudgetMB()),
        });
      } catch {
        // Manager not ready yet — the next tick retries.
      }
    };
    read();
    const timer = window.setInterval(read, 2000);
    return () => window.clearInterval(timer);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const refreshFrame = window.requestAnimationFrame(() => {
      setRememberedDirName(getRememberedDirectoryName());
      setAskExportDirectoryState(getAskExportDirectory());
      setIsDirSupported(isDirectoryPickerSupported());
      setDraftTextColor(textStyle.textColor || "#000000");
      setDraftTextOutline(textStyle.textOutline || "#ffffff");
    });
    void isBraveBrowser().then((brave) => {
      if (brave) setIsBrave(true);
    });
    void fetch("/api/extension/pair")
      .then((res) => res.json())
      .then((data) => {
        if (data.pairingToken) setPairingToken(data.pairingToken);
      })
      .catch(() => {});
    const timer = window.setTimeout(() => {
      void loadGeminiCatalog(false);
    }, 150);

    return () => {
      window.cancelAnimationFrame(refreshFrame);
      window.clearTimeout(timer);
    };
  }, [isOpen, loadGeminiCatalog, textStyle.textColor, textStyle.textOutline]);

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

  const handlePurgeServerCache = async () => {
    if (isPurging) return;
    setIsPurging(true);
    const toast = (await import("react-hot-toast")).default;
    try {
      const res = await fetch("/api/clean/v1/jobs/purge", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { deleted?: number };
      if (res.ok) {
        toast.success(`ล้างภาพค้างบนเซิร์ฟเวอร์แล้ว ${data.deleted ?? 0} งาน`);
      } else {
        toast.error("ล้างแคชเซิร์ฟเวอร์ไม่สำเร็จ (เซิร์ฟเวอร์คลีนอาจไม่ได้เปิด)");
      }
    } catch {
      toast.error("ล้างแคชเซิร์ฟเวอร์ไม่สำเร็จ (เซิร์ฟเวอร์คลีนอาจไม่ได้เปิด)");
    } finally {
      setIsPurging(false);
    }
  };

  const [isPurgingOldCache, setIsPurgingOldCache] = useState(false);

  const handlePurgeOldCache30Days = async () => {
    if (isPurgingOldCache) return;
    setIsPurgingOldCache(true);
    const toast = (await import("react-hot-toast")).default;
    try {
      const res = await fetch("/api/clean/v1/jobs/purge?days=30", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { deleted?: number };
      if (res.ok) {
        const count = data.deleted ?? 0;
        toast.success(
          count > 0
            ? `ล้างแคชเก่าเกิน 30 วัน (F:\\manga-cache) แล้ว ${count} งาน`
            : "ไม่พบแคชเก่าเกิน 30 วัน — พื้นที่สะอาดอยู่แล้ว",
        );
      } else {
        toast.error("ล้างแคชเก่าไม่สำเร็จ (เซิร์ฟเวอร์คลีนอาจไม่ได้เปิด)");
      }
    } catch {
      toast.error("ล้างแคชเก่าไม่สำเร็จ (เซิร์ฟเวอร์คลีนอาจไม่ได้เปิด)");
    } finally {
      setIsPurgingOldCache(false);
    }
  };

  const [isConfirmingShutdown, setIsConfirmingShutdown] = useState(false);
  const [isShuttingDown, setIsShuttingDown] = useState(false);
  const [isShutdownComplete, setIsShutdownComplete] = useState(false);

  const handleShutdownSystem = async () => {
    setIsShuttingDown(true);
    try {
      await fetch("/api/system/shutdown", { method: "POST" });
      setIsShutdownComplete(true);
    } catch {
      // In case server dropped connection immediately on exit, treat as success
      setIsShutdownComplete(true);
    }
  };

  const handlePurgeBrowserCache = async () => {
    if (isPurgingBrowserRef.current) return;
    isPurgingBrowserRef.current = true;
    const toast = (await import("react-hot-toast")).default;
    try {
      const { purgeOrphanAssets } = await import("@/lib/projectStore");
      const removed = await purgeOrphanAssets();
      toast.success(
        removed > 0
          ? `ลบภาพแปลที่ไม่ถูกใช้แล้ว ${removed} ไฟล์ในเบราว์เซอร์`
          : "ไม่พบไฟล์แคชที่ไม่ถูกใช้ — พื้นที่สะอาดอยู่แล้ว",
      );
    } catch {
      toast.error("ล้างแคชเบราว์เซอร์ไม่สำเร็จ");
    } finally {
      isPurgingBrowserRef.current = false;
    }
  };

  useEffect(() => {
    if (isOpen) {
      previousActiveElementRef.current = document.activeElement as HTMLElement | null;
      if (focusApiKey) {
        const focusFrame = window.requestAnimationFrame(() => {
          setApiKeyValidation({ status: "idle" });
          apiKeyInputRef.current?.focus();
          apiKeyInputRef.current?.select();
        });
        return () => window.cancelAnimationFrame(focusFrame);
      }

      closeRef.current?.focus();
      const resetFrame = window.requestAnimationFrame(() => {
        setApiKeyValidation({ status: "idle" });
      });
      return () => window.cancelAnimationFrame(resetFrame);
    }

    if (previousActiveElementRef.current) {
      previousActiveElementRef.current.focus?.();
      previousActiveElementRef.current = null;
    }
  }, [isOpen, focusApiKey]);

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

  const handleAddGlossary = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSource.trim() || !newTarget.trim()) return;
    const updated = [
      ...glossary,
      {
        source: newSource.trim(),
        target: newTarget.trim(),
        ...(newNote.trim() ? { note: newNote.trim() } : {}),
      },
    ];
    onGlossaryChange?.(updated);
    setNewSource("");
    setNewTarget("");
    setNewNote("");
  };

  const handleRemoveGlossary = (index: number) => {
    const updated = glossary.filter((_, i) => i !== index);
    onGlossaryChange?.(updated);
  };

  const handleAddPronounRelation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pronounSpeaker.trim() || !pronounListener.trim()) return;
    if (!pronounFirstPerson.trim() && !pronounSecondPerson.trim()) return;

    const newRelation: PronounRelation = {
      speaker: pronounSpeaker.trim(),
      listener: pronounListener.trim(),
      firstPerson: pronounFirstPerson.trim(),
      secondPerson: pronounSecondPerson.trim(),
      note: pronounNote.trim() || undefined,
    };

    const { merged } = mergePronounRelations(pronounMatrix, [newRelation]);
    onPronounMatrixChange?.(merged);
    setPronounSpeaker("");
    setPronounListener("");
    setPronounFirstPerson("");
    setPronounSecondPerson("");
    setPronounNote("");
  };

  const handleRemovePronounRelation = (index: number) => {
    const updated = pronounMatrix.filter((_, i) => i !== index);
    onPronounMatrixChange?.(updated);
  };

  const handleApplyPronounPreset = (preset: (typeof COMMON_PRONOUN_PRESETS)[number]) => {
    setPronounFirstPerson(preset.firstPerson);
    setPronounSecondPerson(preset.secondPerson);
    if (!pronounNote.trim()) {
      setPronounNote(preset.note);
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

  const resolveFontPreviewCss = (cssVal: string) => {
    const primary = (cssVal || "Itim, sans-serif")
      .split(",")[0]
      .replace(/^["']|["']$/g, "")
      .trim();
    const cssVar = BUILTIN_CANVAS_FONT_VARS[primary.toLowerCase()];
    return cssVar ? `var(${cssVar}), "${primary}", sans-serif` : `"${primary}", sans-serif`;
  };

  const extractFontSubtitle = (label: string, familyName: string) => {
    const prefix = `${familyName} (`;
    if (label.startsWith(prefix) && label.endsWith(")")) {
      return label.slice(prefix.length, -1);
    }
    return label;
  };

  const selectedBuiltinFont = BUILTIN_MANGA_FONTS.find((f) => f.cssValue === textStyle.fontFamily);
  const selectedCustomFont = customFonts.find((cf) => cf.cssValue === textStyle.fontFamily);
  const selectedFontDisplayName =
    selectedBuiltinFont?.familyName ??
    selectedCustomFont?.familyName ??
    (textStyle.fontFamily || "Itim, sans-serif")
      .split(",")[0]
      .replace(/^["']|["']$/g, "")
      .trim();
  const selectedFontCategoryShort = selectedBuiltinFont
    ? selectedBuiltinFont.categoryLabel.split(" (")[0]
    : selectedCustomFont
      ? "⭐ ฟอนต์ของคุณ"
      : "ฟอนต์ที่เลือก";
  const selectedFontSubtitle = selectedBuiltinFont
    ? `${extractFontSubtitle(selectedBuiltinFont.label, selectedBuiltinFont.familyName)} · ${selectedFontCategoryShort}`
    : selectedCustomFont
      ? "⭐ ฟอนต์ที่คุณอัปโหลดเอง · บันทึกในเบราว์เซอร์"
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
    id: "all" | "custom" | "manga" | "dialogue" | "action" | "narration";
    label: string;
  }> = [
    { id: "all", label: `ทั้งหมด (${BUILTIN_MANGA_FONTS.length + customFonts.length})` },
    ...(customFonts.length > 0
      ? [{ id: "custom" as const, label: `⭐ ของคุณ (${customFonts.length})` }]
      : []),
    { id: "manga", label: "🎨 มังงะ/ลายมือ" },
    { id: "dialogue", label: "💬 บทพูด" },
    { id: "action", label: "⚡ แอ็กชัน/SFX" },
    { id: "narration", label: "📖 บรรยาย" },
  ];

  // Document-level Escape (checklist P1-4): the dialog's own onKeyDown only
  // fires for events that bubble through the dialog subtree, so Escape could
  // appear broken when focus sat in a picker or another nested control.
  // Layered order: close an open picker first, then the modal.
  useEffect(() => {
    if (!isOpen) return;
    const handleDocumentEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (fontPickerOpen) {
        setFontPickerOpen(false);
        setFontSearch("");
        return;
      }
      if (modelPickerOpen) {
        setModelPickerOpen(false);
        setModelSearch("");
        return;
      }
      onClose();
    };
    document.addEventListener("keydown", handleDocumentEscape);
    return () => document.removeEventListener("keydown", handleDocumentEscape);
  }, [isOpen, fontPickerOpen, modelPickerOpen, onClose]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") return;

    const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    if (!focusable?.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  if (!isOpen) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-xs animate-in fade-in duration-200"
        onClick={onClose}
      />
      <div
        ref={dialogRef}
        id="settings-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        onKeyDown={handleKeyDown}
        className="fixed inset-x-4 top-16 z-[100] mx-auto max-h-[85vh] w-auto max-w-lg overflow-y-auto rounded-2xl border border-surface-hover bg-surface/95 p-4 shadow-2xl backdrop-blur-xl animate-in fade-in zoom-in-95 duration-200 sm:absolute sm:inset-auto sm:right-6 sm:top-14 sm:w-[30rem]"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h3 id="settings-title" className="text-base font-semibold text-foreground">
              ตั้งค่า
            </h3>
            <p className="mt-0.5 text-[11px] text-muted">
              ภาษา รูปแบบข้อความ AI และการจัดเก็บ
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            aria-label="ปิด Settings"
            onClick={onClose}
            className="rounded-md p-1 text-muted hover:bg-surface hover:text-foreground"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3">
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
                    className="inline-flex items-center gap-1 rounded-md border border-primary/40 bg-primary/10 px-2 py-1 text-[11px] font-medium text-primary hover:bg-primary/20 transition-colors cursor-pointer"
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
                      setModelPickerOpen(false);
                      setFontSearch("");
                    }}
                    className="flex w-full min-w-0 items-center justify-between gap-3 rounded-md border border-surface-hover bg-background px-3 py-2 text-left text-sm text-foreground transition-colors hover:border-primary/40 focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className="truncate text-sm font-semibold text-foreground"
                          style={{ fontFamily: resolveFontPreviewCss(textStyle.fontFamily) }}
                        >
                          {selectedFontDisplayName}
                        </span>
                        <span
                          className="shrink-0 rounded bg-surface-hover/80 px-1.5 py-0.5 text-[11px] text-foreground/85"
                          style={{ fontFamily: resolveFontPreviewCss(textStyle.fontFamily) }}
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
                                    ? "border-primary/60 bg-primary/15 text-primary"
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
                            <div className="px-2 py-1 text-[10px] font-semibold tracking-wide text-muted/80 uppercase">
                              📁 ฟอนต์ที่อัปโหลดเอง (Custom Fonts)
                            </div>
                            {visibleCustomFonts.map((cf) => {
                              const isSelected = textStyle.fontFamily === cf.cssValue;
                              return (
                                <button
                                  key={cf.id}
                                  type="button"
                                  role="option"
                                  aria-selected={isSelected}
                                  onClick={() => {
                                    onTextStyleChange((prev: WorkspaceTextStyle) => ({
                                      ...prev,
                                      fontFamily: cf.cssValue,
                                    }));
                                    setFontPickerOpen(false);
                                    setFontSearch("");
                                  }}
                                  className={`flex w-full min-w-0 items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left transition-colors cursor-pointer ${
                                    isSelected
                                      ? "bg-primary/15 text-primary"
                                      : "text-foreground hover:bg-surface-hover"
                                  }`}
                                >
                                  <span className="min-w-0 flex-1">
                                    <span className="flex min-w-0 items-baseline justify-between gap-2">
                                      <span
                                        className="truncate text-sm font-semibold"
                                        style={{ fontFamily: resolveFontPreviewCss(cf.cssValue) }}
                                      >
                                        ⭐ {cf.familyName}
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
                                const isSelected = textStyle.fontFamily === font.cssValue;
                                const subtitle = extractFontSubtitle(font.label, font.familyName);
                                const fontCss = resolveFontPreviewCss(font.cssValue);
                                return (
                                  <button
                                    key={font.id}
                                    type="button"
                                    role="option"
                                    aria-selected={isSelected}
                                    onClick={() => {
                                      onTextStyleChange((prev: WorkspaceTextStyle) => ({
                                        ...prev,
                                        fontFamily: font.cssValue,
                                      }));
                                      setFontPickerOpen(false);
                                      setFontSearch("");
                                    }}
                                    className={`flex w-full min-w-0 items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left transition-colors cursor-pointer ${
                                      isSelected
                                        ? "bg-primary/15 text-primary"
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

                {(() => {
                  const primaryName = (textStyle.fontFamily || "Itim, sans-serif")
                    .split(",")[0]
                    .replace(/^["']|["']$/g, "")
                    .trim();
                  const cssVar = BUILTIN_CANVAS_FONT_VARS[primaryName.toLowerCase()];
                  const previewFontFamily = cssVar
                    ? `var(${cssVar}), "${primaryName}", sans-serif`
                    : `"${primaryName}", sans-serif`;
                  return (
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
                        {primaryName}
                      </span>
                    </div>
                  );
                })()}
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
                  className="w-full accent-primary"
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
                  className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-1 focus:ring-primary ${
                    autoFitBubbleContour ? "bg-primary" : "bg-muted/40"
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                      autoFitBubbleContour ? "translate-x-4" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border/70 bg-background/45 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-medium text-muted">
                <BookText className="h-3.5 w-3.5 text-primary" />
                <span>Glossary & ล็อกชื่อตัวละคร</span>
              </span>
              <span className="text-[10px] text-muted">
                {glossary.length} คำ
              </span>
            </div>
            <p className="mb-2 text-[11px] text-muted">
              ระบบจะส่งชื่อและคำแปลเหล่านี้ล็อกใน Gemini Prompt เพื่อให้การแปลชื่อตัวละครถูกต้องตรงกันทั้งเรื่อง
            </p>

            {/* Quick-add manga archetypes */}
            <div className="mb-2.5 flex flex-wrap items-center gap-1">
              <span className="text-[10px] text-muted mr-0.5">คำเรียกพบบ่อย:</span>
              {[
                { source: "先生", target: "อาจารย์" },
                { source: "先輩", target: "รุ่นพี่" },
                { source: "後輩", target: "รุ่นน้อง" },
              ].map((archetype) => (
                <button
                  key={archetype.source}
                  type="button"
                  onClick={() => {
                    if (!glossary.some((g) => g.source === archetype.source)) {
                      onGlossaryChange?.([...glossary, archetype]);
                    }
                  }}
                  className="rounded bg-surface px-1.5 py-0.5 text-[10px] text-foreground border border-surface-hover hover:border-primary/40 hover:text-primary transition-colors cursor-pointer"
                >
                  +{archetype.source} ({archetype.target})
                </button>
              ))}
            </div>

            {/* Auto-learn Character Names toggle */}
            <div className="flex items-center justify-between py-1.5 px-2.5 rounded-lg bg-surface/70 border border-surface-hover mb-2.5">
              <div>
                <div className="text-xs font-medium text-foreground">
                  Auto-learn Character Names
                </div>
                <div className="text-[10px] text-muted">
                  เรียนรู้และบันทึกชื่อตัวละครเข้า Glossary อัตโนมัติขณะแปล
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoLearnGlossary}
                aria-label="เปิดปิดการบันทึกชื่อตัวละครอัตโนมัติ"
                onClick={() => onAutoLearnGlossaryChange?.(!autoLearnGlossary)}
                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-1 focus:ring-primary ${
                  autoLearnGlossary ? "bg-primary" : "bg-muted/40"
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                    autoLearnGlossary ? "translate-x-4" : "translate-x-0"
                  }`}
                />
              </button>
            </div>

            {glossary.length > 0 && (
              <div className="mb-2 max-h-28 space-y-1 overflow-y-auto rounded-md border border-surface-hover bg-background/50 p-1.5 text-xs">
                {glossary.map((entry, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between rounded bg-surface px-2 py-1 text-foreground"
                  >
                    <div className="truncate flex-1">
                      <span className="font-medium text-primary">{entry.source}</span>
                      <span className="mx-1 text-muted">➔</span>
                      <span>{entry.target}</span>
                      {entry.note && (
                        <span className="ml-1.5 text-[10px] text-muted-foreground/75 italic">
                          ({entry.note})
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveGlossary(idx)}
                      className="ml-1 text-muted hover:text-red-400"
                      title="ลบคำศัพท์"
                      aria-label={`ลบคำศัพท์ ${entry.source}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handleAddGlossary} className="space-y-1.5" aria-label="เพิ่มคำศัพท์ใหม่">
              <div className="flex gap-1.5">
                <input
                  id="settings-glossary-source"
                  aria-label="คำต้นฉบับ เช่น Luffy"
                  type="text"
                  value={newSource}
                  onChange={(e) => setNewSource(e.target.value)}
                  placeholder="ชื่อต้นฉบับ (Luffy)"
                  className="w-1/2 rounded border border-surface-hover bg-background px-2 py-1 text-xs text-foreground placeholder:text-muted/60 focus:outline-none focus:ring-1 focus:ring-primary"
                />
                <input
                  id="settings-glossary-target"
                  aria-label="คำแปลที่ต้องการ เช่น ลูฟี่"
                  type="text"
                  value={newTarget}
                  onChange={(e) => setNewTarget(e.target.value)}
                  placeholder="คำแปล (ลูฟี่)"
                  className="w-1/2 rounded border border-surface-hover bg-background px-2 py-1 text-xs text-foreground placeholder:text-muted/60 focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>
              <div className="flex gap-1.5">
                <input
                  id="settings-glossary-note"
                  aria-label="คำอธิบายหรือความสัมพันธ์ เช่น เพื่อนร่วมทีม (ไม่บังคับ)"
                  type="text"
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  placeholder="คำอธิบายหรือความสัมพันธ์ เช่น เพื่อนร่วมทีม (ไม่บังคับ)"
                  className="flex-1 rounded border border-surface-hover bg-background px-2 py-1 text-xs text-foreground placeholder:text-muted/60 focus:outline-none focus:ring-1 focus:ring-primary"
                />
                <button
                  type="submit"
                  className="flex items-center justify-center rounded bg-primary px-3 py-1 text-primary-content hover:bg-primary-hover shrink-0"
                  title="เพิ่มคำศัพท์"
                  aria-label="เพิ่มคำศัพท์ลงใน Glossary"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </form>

            <div className="mt-2 flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-border/50">
              {onAutoExtractGlossary && (
                <button
                  type="button"
                  aria-label="สกัดคำศัพท์จากหน้าที่แปลแล้ว"
                  onClick={onAutoExtractGlossary}
                  className="w-full rounded border border-primary/40 bg-primary/10 px-2 py-1 text-[11px] font-medium text-primary hover:bg-primary/20 transition-colors cursor-pointer"
                >
                  ✨ สกัดชื่อเฉพาะ/คำศัพท์จากหน้าที่แปลแล้ว
                </button>
              )}
              <button
                type="button"
                aria-label="ส่งออกคลังคำศัพท์ (.json)"
                disabled={glossary.length === 0}
                onClick={() => {
                  const blob = new Blob([JSON.stringify(glossary, null, 2)], {
                    type: "application/json;charset=utf-8",
                  });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = `superk-glossary-${new Date().toISOString().slice(0, 10)}.json`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="flex-1 rounded border border-surface-hover bg-surface px-2 py-1 text-[11px] font-medium text-foreground hover:bg-surface-hover disabled:opacity-40 transition-colors cursor-pointer"
              >
                📤 ส่งออก (.json)
              </button>
              <label className="flex-1 rounded border border-surface-hover bg-surface px-2 py-1 text-center text-[11px] font-medium text-foreground hover:bg-surface-hover transition-colors cursor-pointer">
                📥 นำเข้า (.json)
                <input
                  type="file"
                  aria-label="นำเข้าคลังคำศัพท์ (.json)"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      const raw = await file.text();
                      const parsed = JSON.parse(raw);
                      if (!Array.isArray(parsed)) throw new Error("Invalid format");
                      const { mergeGlossaryEntries } = await import("@/lib/translation/glossary");
                      const { merged, addedCount, updatedCount } = mergeGlossaryEntries(glossary, parsed);
                      onGlossaryChange?.(merged);
                      const toast = (await import("react-hot-toast")).default;
                      if (addedCount > 0 || updatedCount > 0) {
                        toast.success(`✨ นำเข้าคลังคำศัพท์สำเร็จ (เพิ่มใหม่ ${addedCount} คำ, ปรับปรุง ${updatedCount} คำ)`);
                      } else {
                        toast("คำศัพท์ทั้งหมดมีอยู่ในคลังแล้ว", { icon: "ℹ️" });
                      }
                    } catch {
                      const toast = (await import("react-hot-toast")).default;
                      toast.error("รูปแบบไฟล์คลังคำศัพท์ไม่ถูกต้อง");
                    } finally {
                      e.target.value = "";
                    }
                  }}
                />
              </label>
            </div>
          </div>

          {/* Character Relationship & Pronoun Matrix Section */}
          <div className="rounded-xl border border-border/70 bg-background/45 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Users className="h-4 w-4 text-primary" />
                <span>ตารางความสัมพันธ์สรรพนาม (Pronoun & Relationship Matrix)</span>
              </span>
              <span className="rounded-full bg-primary/10 border border-primary/30 px-2 py-0.5 text-[10px] font-medium text-primary">
                {pronounMatrix.length} คู่
              </span>
            </div>

            {/* Lock Indicator Banner */}
            <div className="mb-2.5 flex items-start gap-2 rounded-lg border border-purple-500/30 bg-purple-500/10 p-2 text-xs text-purple-300">
              <span className="text-sm">🔒</span>
              <div className="flex-1 text-[11px] leading-relaxed text-purple-200">
                <strong className="text-purple-100 font-semibold">ล็อกสรรพนามใน AI Prompt:</strong> กำหนดสรรพนามที่ตัวละครใช้เรียกตัวเองและเรียกอีกฝ่าย เพื่อความคงเส้นคงวาของบทสนทนาตลอดทั้งเรื่อง
              </div>
            </div>

            {/* Quick Presets */}
            <div className="mb-2.5">
              <div className="text-[10px] text-muted mb-1 font-medium">แม่แบบสรรพนามยอดนิยม (คลิกเพื่อใส่ค่า):</div>
              <div className="flex flex-wrap gap-1">
                {COMMON_PRONOUN_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => handleApplyPronounPreset(preset)}
                    className="rounded border border-surface-hover bg-surface/80 hover:bg-surface-hover/80 px-2 py-0.5 text-[10px] text-muted-foreground hover:text-primary transition-colors cursor-pointer"
                    title={preset.description}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Filter Search Box when many entries */}
            {pronounMatrix.length > 3 && (
              <div className="relative mb-2">
                <Search className="absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-muted" />
                <input
                  type="text"
                  value={pronounFilter}
                  onChange={(e) => setPronounFilter(e.target.value)}
                  placeholder="ค้นหาตามชื่อตัวละครหรือสรรพนาม..."
                  className="w-full rounded border border-surface-hover bg-background/60 py-1 pl-7 pr-2 text-xs text-foreground placeholder:text-muted/60 focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>
            )}

            {/* Relations List */}
            {pronounMatrix.length > 0 && (
              <div className="mb-2.5 max-h-40 space-y-1 overflow-y-auto rounded-md border border-surface-hover bg-background/50 p-1.5 text-xs">
                {pronounMatrix
                  .map((entry, originalIndex) => ({ entry, originalIndex }))
                  .filter(({ entry }) => {
                    if (!pronounFilter.trim()) return true;
                    const query = pronounFilter.trim().toLowerCase();
                    return (
                      entry.speaker.toLowerCase().includes(query) ||
                      entry.listener.toLowerCase().includes(query) ||
                      entry.firstPerson.toLowerCase().includes(query) ||
                      entry.secondPerson.toLowerCase().includes(query) ||
                      (entry.note && entry.note.toLowerCase().includes(query))
                    );
                  })
                  .map(({ entry, originalIndex }) => (
                    <div
                      key={`${entry.speaker}-${entry.listener}-${originalIndex}`}
                      className="flex items-center justify-between rounded bg-surface px-2.5 py-1.5 text-foreground hover:bg-surface-hover/70 transition-colors"
                    >
                      <div className="min-w-0 flex-1 truncate pr-2 text-[11px]">
                        <span className="font-semibold text-primary">{entry.speaker}</span>
                        <span className="mx-1 text-muted">พูดกับ</span>
                        <span className="font-semibold text-primary">{entry.listener}</span>
                        <span className="mx-1.5 text-muted/60">|</span>
                        <span className="text-muted">แทนตัว:</span>
                        <span className="ml-1 font-medium text-foreground">&quot;{entry.firstPerson}&quot;</span>
                        <span className="mx-1 text-muted">/</span>
                        <span className="text-muted">เรียก:</span>
                        <span className="ml-1 font-medium text-foreground">&quot;{entry.secondPerson}&quot;</span>
                        {entry.note && (
                          <span className="ml-1.5 text-[10px] text-muted italic">({entry.note})</span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemovePronounRelation(originalIndex)}
                        className="ml-1 text-muted hover:text-red-400 p-0.5 rounded transition-colors"
                        title="ลบความสัมพันธ์"
                        aria-label={`ลบความสัมพันธ์ ${entry.speaker} ถึง ${entry.listener}`}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
              </div>
            )}

            {/* Input Form */}
            <form onSubmit={handleAddPronounRelation} className="space-y-1.5" aria-label="เพิ่มความสัมพันธ์สรรพนาม">
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  id="settings-pronoun-speaker"
                  aria-label="ผู้พูด เช่น นารูโตะ"
                  type="text"
                  value={pronounSpeaker}
                  onChange={(e) => setPronounSpeaker(e.target.value)}
                  placeholder="ผู้พูด (เช่น นารูโตะ)"
                  className="rounded border border-surface-hover bg-background/60 px-2 py-1 text-xs text-foreground placeholder:text-muted/60 focus:outline-none focus:ring-1 focus:ring-primary"
                />
                <input
                  id="settings-pronoun-listener"
                  aria-label="ผู้ฟัง เช่น ซาสึเกะ"
                  type="text"
                  value={pronounListener}
                  onChange={(e) => setPronounListener(e.target.value)}
                  placeholder="ผู้ฟัง (เช่น ซาสึเกะ)"
                  className="rounded border border-surface-hover bg-background/60 px-2 py-1 text-xs text-foreground placeholder:text-muted/60 focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <input
                  id="settings-pronoun-first"
                  aria-label="สรรพนามแทนตัว เช่น ฉัน, ข้า"
                  type="text"
                  value={pronounFirstPerson}
                  onChange={(e) => setPronounFirstPerson(e.target.value)}
                  placeholder="แทนตัวเอง (เช่น ฉัน, ข้า, เรา)"
                  className="rounded border border-surface-hover bg-background/60 px-2 py-1 text-xs text-foreground placeholder:text-muted/60 focus:outline-none focus:ring-1 focus:ring-primary"
                />
                <input
                  id="settings-pronoun-second"
                  aria-label="สรรพนามเรียกอีกฝ่าย เช่น นาย, แก, เจ้า"
                  type="text"
                  value={pronounSecondPerson}
                  onChange={(e) => setPronounSecondPerson(e.target.value)}
                  placeholder="เรียกอีกฝ่าย (เช่น นาย, แก, เจ้า)"
                  className="rounded border border-surface-hover bg-background/60 px-2 py-1 text-xs text-foreground placeholder:text-muted/60 focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>

              <div className="flex gap-1.5">
                <input
                  id="settings-pronoun-note"
                  aria-label="โทนหรือหมายเหตุ เช่น เพื่อนสนิทกึ่งคู่แข่ง"
                  type="text"
                  value={pronounNote}
                  onChange={(e) => setPronounNote(e.target.value)}
                  placeholder="โทน / หมายเหตุ (เช่น เพื่อนสนิทกึ่งคู่แข่ง, สุภาพมาก)"
                  className="flex-1 rounded border border-surface-hover bg-background/60 px-2 py-1 text-xs text-foreground placeholder:text-muted/60 focus:outline-none focus:ring-1 focus:ring-primary"
                />
                <button
                  type="submit"
                  aria-label="เพิ่มความสัมพันธ์ลงในตาราง"
                  disabled={!pronounSpeaker.trim() || !pronounListener.trim() || (!pronounFirstPerson.trim() && !pronounSecondPerson.trim())}
                  className="flex items-center gap-1 rounded bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-40 transition-colors cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  เพิ่ม
                </button>
              </div>
            </form>

            {/* Export & Import Buttons */}
            <div className="mt-2.5 flex gap-1.5">
              <button
                type="button"
                aria-label="ส่งออกตารางสรรพนาม (.json)"
                disabled={pronounMatrix.length === 0}
                onClick={() => {
                  const blob = new Blob([JSON.stringify(pronounMatrix, null, 2)], {
                    type: "application/json;charset=utf-8",
                  });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = `superk-pronoun-matrix-${new Date().toISOString().slice(0, 10)}.json`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="flex-1 rounded border border-surface-hover bg-surface px-2 py-1.5 text-[11px] font-medium text-foreground hover:bg-surface-hover disabled:opacity-40 transition-colors cursor-pointer"
              >
                📤 ส่งออก (.json)
              </button>
              <label className="flex-1 rounded border border-surface-hover bg-surface px-2 py-1.5 text-center text-[11px] font-medium text-foreground hover:bg-surface-hover transition-colors cursor-pointer">
                📥 นำเข้า (.json)
                <input
                  type="file"
                  aria-label="นำเข้าตารางสรรพนาม (.json)"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      const raw = await file.text();
                      const parsed = JSON.parse(raw);
                      if (!Array.isArray(parsed)) throw new Error("Invalid format");
                      const { mergePronounRelations } = await import("@/lib/translation/pronounMatrix");
                      const { merged, addedCount, updatedCount } = mergePronounRelations(pronounMatrix, parsed);
                      onPronounMatrixChange?.(merged);
                      const toast = (await import("react-hot-toast")).default;
                      if (addedCount > 0 || updatedCount > 0) {
                        toast.success(`✨ นำเข้าตารางสรรพนามสำเร็จ (เพิ่มใหม่ ${addedCount} คู่, ปรับปรุง ${updatedCount} คู่)`);
                      } else {
                        toast("ความสัมพันธ์ทั้งหมดมีอยู่ในตารางแล้ว", { icon: "ℹ️" });
                      }
                    } catch {
                      const toast = (await import("react-hot-toast")).default;
                      toast.error("รูปแบบไฟล์ตารางสรรพนามไม่ถูกต้อง");
                    } finally {
                      e.target.value = "";
                    }
                  }}
                />
              </label>
            </div>
          </div>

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
                className="flex-1 rounded border border-surface-hover bg-background px-2 py-1 text-xs text-foreground placeholder:text-muted/60 focus:outline-none focus:ring-1 focus:ring-primary"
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
                <span className="text-[10px] text-primary font-semibold">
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
                        ? "border-primary bg-primary/15 text-primary"
                        : "border-surface-hover bg-surface text-muted hover:text-foreground"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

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
                  setFontPickerOpen(false);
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
                        className="w-full rounded-md border border-border bg-background py-2 pl-8 pr-3 text-xs text-foreground placeholder:text-muted/60 focus:outline-none focus:ring-1 focus:ring-primary"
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
                  className="w-full rounded-md border border-surface-hover bg-background px-2 py-1.5 text-xs text-foreground placeholder:text-muted/60 focus:outline-none focus:ring-1 focus:ring-primary"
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
                  className="mt-1.5 w-full rounded-md border border-surface-hover bg-background px-2 py-1.5 text-xs text-foreground placeholder:text-muted/60 focus:outline-none focus:ring-1 focus:ring-primary"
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

          {memoryUsage && memoryUsage.budgetMB > 0 && (
            <div className="rounded-xl border border-border/70 bg-background/45 p-3">
              <span className="mb-1 block text-xs font-medium text-muted">
                Memory (แรมแคชหน้าภาพในเบราว์เซอร์)
              </span>
              <div aria-label="การใช้หน่วยความจำแคชหน้าภาพ">
                <div className="flex items-center justify-between text-[10px] text-muted">
                  <span>
                    {memoryUsage.usedMB} MB จาก {memoryUsage.budgetMB} MB
                  </span>
                  <span>
                    {Math.round((memoryUsage.usedMB / memoryUsage.budgetMB) * 100)}%
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-hover">
                  <div
                    className={`h-full rounded-full transition-all ${
                      memoryUsage.usedMB / memoryUsage.budgetMB > 0.9
                        ? "bg-red-500"
                        : "bg-primary"
                    }`}
                    style={{
                      width: `${Math.min(100, Math.round((memoryUsage.usedMB / memoryUsage.budgetMB) * 100))}%`,
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          <div className="rounded-xl border border-border/70 bg-background/45 p-3">
            <span className="mb-1 block text-xs font-medium text-muted">
              Maintenance (ล้างข้อมูลค้าง)
            </span>
            <p className="mb-2 text-[10px] leading-relaxed text-muted">
              ลบภาพที่เซิร์ฟเวอร์คลีนเก็บค้างไว้หลังประมวลผล
              (ระบบล้างอัตโนมัติเมื่อของเก่าเกิน 24 ชั่วโมง)
            </p>
            <button
              type="button"
              onClick={() => void handlePurgeServerCache()}
              disabled={isPurging}
              aria-label="ล้างภาพค้างบนเซิร์ฟเวอร์คลีน"
              className="w-full rounded-md border border-surface-hover bg-background px-3 py-2 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover disabled:opacity-50"
            >
              {isPurging ? "กำลังล้าง..." : "🧹 ล้างภาพค้างบนเซิร์ฟเวอร์ (ทั้งหมด)"}
            </button>
            <button
              type="button"
              onClick={() => void handlePurgeOldCache30Days()}
              disabled={isPurgingOldCache}
              aria-label="ล้างแคชเก่าเกิน 30 วันใน F:\manga-cache"
              className="mt-1.5 w-full rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-300 transition-colors hover:bg-amber-500/20 disabled:opacity-50"
            >
              {isPurgingOldCache ? "กำลังล้างแคชเก่า..." : "🧹 ล้างแคชเก่าเกิน 30 วัน (F:\\manga-cache)"}
            </button>
            <button
              type="button"
              onClick={() => void handlePurgeBrowserCache()}
              aria-label="ล้างภาพแปลค้างในพื้นที่เก็บข้อมูลเบราว์เซอร์"
              className="mt-1.5 w-full rounded-md border border-surface-hover bg-background px-3 py-2 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover"
            >
              🗃️ ล้างแคชเบราว์เซอร์ (ภาพที่ไม่ถูกใช้)
            </button>
          </div>

          <div className="rounded-xl border border-border/70 bg-background/45 p-3">
            <div className="flex items-center justify-between">
              <div>
                <label className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                  <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                  <span>แปลต่อเนื่องอัตโนมัติ (Auto-proceed on Review)</span>
                </label>
                <p className="mt-0.5 text-[10px] text-muted">
                  แปลต่อเนื่องทุกหน้าทันทีแม้ระบบคลีนจะแนะนำให้ตรวจสอบ SFX หรือฉากหลังซับซ้อน
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={autoProceedOnReview}
                aria-label="เปิด/ปิดการแปลต่อเนื่องอัตโนมัติ"
                onClick={() => onAutoProceedOnReviewChange?.(!autoProceedOnReview)}
                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  autoProceedOnReview ? "bg-amber-500" : "bg-surface-hover"
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                    autoProceedOnReview ? "translate-x-4" : "translate-x-0"
                  }`}
                />
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-border/70 bg-background/45 p-3">
            <div className="flex items-center justify-between">
              <div>
                <label className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                  <Flame className="h-3.5 w-3.5 text-red-400" />
                  <span>โหมด 18+ (NSFW Bypass)</span>
                </label>
                <p className="mt-0.5 text-[10px] text-muted">
                  หั่นภาพหลบการตรวจจับเนื้อหา 18+ ของ Gemini
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={nsfwBypassMode}
                aria-label="เปิด/ปิดโหมด 18+ หั่นภาพหลบเซนเซอร์"
                onClick={() => onNsfwBypassModeChange?.(!nsfwBypassMode)}
                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  nsfwBypassMode ? "bg-red-500" : "bg-surface-hover"
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                    nsfwBypassMode ? "translate-x-4" : "translate-x-0"
                  }`}
                />
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-border/70 bg-background/45 p-3">
            <div className="flex items-center justify-between">
              <div>
                <label className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                  <Download className="h-3.5 w-3.5 text-primary" />
                  <span>บันทึกลงโฟลเดอร์ที่กำหนด (จำตำแหน่งโฟลเดอร์)</span>
                </label>
                <p className="mt-0.5 text-[10px] text-muted">
                  {isDesktopMode()
                    ? "บันทึกไฟล์ Export ลงโฟลเดอร์ที่จำไว้โดยอัตโนมัติ ไม่ต้องเลือกโฟลเดอร์ซ้ำ"
                    : "เลือกโฟลเดอร์ปลายทางเพียงครั้งเดียว ไม่ต้องเลือกซ้ำทุกรอบ (รองรับ Chrome/Edge)"}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={askExportDirectory}
                aria-label="เปิด/ปิดการบันทึกลงโฟลเดอร์ที่กำหนด"
                onClick={() => {
                  const next = !askExportDirectory;
                  if (next && !isDirSupported) {
                    import("react-hot-toast").then((m) =>
                      m.default(
                        isBrave
                          ? "เบราว์เซอร์ Brave ปิดการเลือกโฟลเดอร์ไว้เป็นค่าเริ่มต้น (เปิดได้ที่ brave://flags/#file-system-access-api) หากไม่เปิด SuperK จะบันทึกลง Downloads ปกติ"
                          : "เบราว์เซอร์นี้ยังไม่รองรับการจำโฟลเดอร์ตรง ระบบจะดาวน์โหลดลงโฟลเดอร์ Downloads ให้ตามปกติ",
                        { duration: 5000, icon: "ℹ️" },
                      ),
                    );
                  }
                  setAskExportDirectory(next);
                  setAskExportDirectoryState(next);
                }}
                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  askExportDirectory ? "bg-primary" : "bg-surface-hover"
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                    askExportDirectory ? "translate-x-4" : "translate-x-0"
                  }`}
                />
              </button>
            </div>

            {askExportDirectory && (
              <>
                {!isDirSupported && (
                  <div className="mt-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-200">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
                      <div className="space-y-1">
                        <p className="font-semibold text-amber-300">
                          {isBrave
                            ? "เบราว์เซอร์ Brave ปิดการเข้าถึงโฟลเดอร์ไว้เป็นค่าเริ่มต้น"
                            : "เบราว์เซอร์นี้ไม่รองรับการเลือกโฟลเดอร์ตรง (File System Access API)"}
                        </p>
                        <p className="text-[11px] leading-relaxed text-amber-200/90">
                          {isBrave ? (
                            <>
                              Brave ปิดฟังก์ชันนี้เพื่อความปลอดภัย หากต้องการให้ SuperK จำโฟลเดอร์ ให้พิมพ์{" "}
                              <code className="rounded bg-black/40 px-1 py-0.5 font-mono text-[10px] text-amber-300 select-all">
                                brave://flags/#file-system-access-api
                              </code>{" "}
                              ในช่อง URL แล้วเปลี่ยนเป็น <strong>Enabled</strong> จากนั้นกด Relaunch เบราว์เซอร์
                            </>
                          ) : (
                            "ฟังก์ชันจำโฟลเดอร์รองรับเฉพาะ Chrome และ Edge (หรือ Brave ที่เปิด flag) หากไม่ได้เปิด ระบบจะดาวน์โหลดไฟล์ลงโฟลเดอร์ Downloads อัตโนมัติ"
                          )}
                        </p>
                        <div className="pt-1 flex flex-wrap items-center gap-2">
                          {isBrave && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await navigator.clipboard.writeText("brave://flags/#file-system-access-api");
                                  const toast = (await import("react-hot-toast")).default;
                                  toast.success("คัดลอกลิงก์แล้ว! นำไปวางในช่อง URL ของ Brave ได้เลย");
                                } catch {
                                  // ignore
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 px-2 py-0.5 text-[10px] font-medium text-amber-200 transition-colors cursor-pointer"
                            >
                              📋 คัดลอกลิงก์ตั้งค่า Brave
                            </button>
                          )}
                          <span className="text-[10px] text-amber-300/70">
                            (ยังสามารถกดปุ่ม Export เพื่อดาวน์โหลดไฟล์ได้ตามปกติ)
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                <div className="mt-2.5 flex items-center justify-between rounded-lg bg-surface border border-surface-hover px-3 py-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0 pr-2">
                    <Folder className="h-4 w-4 shrink-0 text-primary" />
                    <div className="min-w-0 truncate">
                      <span className="text-[10px] text-muted block">โฟลเดอร์ที่จำไว้:</span>
                      <span
                        className="font-medium text-foreground truncate block font-mono text-[11px]"
                        title={rememberedDirName}
                      >
                        {rememberedDirName ||
                          (!isDirSupported
                            ? isBrave
                              ? "ยังไม่ได้เลือก (Brave ต้องเปิด flag ก่อน หรือดาวน์โหลดลง Downloads ปกติ)"
                              : "ยังไม่ได้เลือก (เบราว์เซอร์นี้ไม่รองรับ จะดาวน์โหลดลง Downloads ปกติ)"
                            : "ยังไม่ได้เลือก (จะถามครั้งแรกตอน Export หรือกดเลือกตอนนี้ได้เลย)")}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isDesktopMode() && rememberedDirName && (
                      <button
                        type="button"
                        onClick={async () => {
                          await openRememberedDesktopDirectory();
                        }}
                        className="rounded bg-surface-hover hover:bg-surface-active px-2.5 py-1 text-[11px] font-medium text-foreground hover:text-primary transition-colors cursor-pointer"
                        title="เปิดโฟลเดอร์นี้ใน File Explorer"
                      >
                        เปิดโฟลเดอร์
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        if (!isDirectoryPickerSupported()) {
                          const toast = (await import("react-hot-toast")).default;
                          toast.error(
                            isBrave
                              ? "เบราว์เซอร์ Brave ปิดการเลือกโฟลเดอร์ไว้เป็นค่าเริ่มต้น เปิดได้ที่ brave://flags/#file-system-access-api หรือใช้ Chrome/Edge"
                              : "เบราว์เซอร์นี้ไม่รองรับการจำโฟลเดอร์ปลายทาง (รองรับ Chrome/Edge)",
                            { duration: 5000 },
                          );
                          return;
                        }
                        try {
                          const handle = await pickAndRememberExportDirectory();
                          if (handle) {
                            setRememberedDirName(handle.name || "โฟลเดอร์ที่เลือก");
                            const toast = (await import("react-hot-toast")).default;
                            toast.success(`จำตำแหน่งโฟลเดอร์ "${handle.name || "ที่เลือก"}" แล้ว`);
                          }
                        } catch (err: unknown) {
                          const error = err instanceof Error ? err : undefined;
                          if (error?.name !== "AbortError") {
                            const toast = (await import("react-hot-toast")).default;
                            toast.error(`ไม่สามารถเปิดโฟลเดอร์ได้: ${error?.message || "เกิดข้อผิดพลาด"}`);
                          }
                        }
                      }}
                      className="rounded bg-surface-hover hover:bg-surface-active px-2.5 py-1 text-[11px] font-medium text-foreground hover:text-primary transition-colors cursor-pointer"
                      title={!isDirSupported ? (isBrave ? "Brave ต้องเปิด flag ก่อน" : "เบราว์เซอร์นี้ไม่รองรับ") : undefined}
                    >
                      {rememberedDirName ? "เปลี่ยนโฟลเดอร์" : "เลือกโฟลเดอร์"}
                    </button>
                    {rememberedDirName && (
                      <button
                        type="button"
                        onClick={async () => {
                          await clearRememberedDirectory();
                          setRememberedDirName("");
                        }}
                        className="rounded hover:bg-surface-hover px-2 py-1 text-[11px] text-muted hover:text-red-400 transition-colors cursor-pointer"
                        title="ล้างตำแหน่งโฟลเดอร์ที่จำไว้"
                      >
                        ล้างค่า
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="rounded-xl border border-border/70 bg-background/45 p-3">
            <span className="mb-1 block text-xs font-medium text-muted">
              Chrome Extension Pairing (จับคู่ส่วนเสริม)
            </span>
            <div className="rounded-lg bg-surface border border-surface-hover p-2.5 space-y-2">
              <p className="text-[11px] text-muted leading-relaxed">
                คัดลอกรหัส Pairing Token นี้ไปใส่ในเมนูตั้งค่าของ SuperK Extension เพื่อเชื่อมต่อระบบอย่างปลอดภัย
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="password"
                  readOnly
                  aria-label="Pairing Token สำหรับ Chrome Extension"
                  value={pairingToken || "กำลังโหลด..."}
                  className="w-full rounded bg-background px-2.5 py-1 text-xs font-mono text-muted select-all border border-surface-hover focus:outline-none"
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (pairingToken) {
                      await navigator.clipboard.writeText(pairingToken);
                      setIsCopiedToken(true);
                      setTimeout(() => setIsCopiedToken(false), 2000);
                    }
                  }}
                  className="shrink-0 rounded bg-primary/20 hover:bg-primary/30 text-primary px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer"
                >
                  {isCopiedToken ? "คัดลอกแล้ว!" : "คัดลอก"}
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border/70 bg-background/45 p-3">
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="settings-parallel-pages" className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                <Layers className="h-3.5 w-3.5 text-primary" />
                <span>การแปลหลายหน้าแบบคู่ขนาน (Bounded Parallel Translation)</span>
              </label>
              <span className="rounded-full bg-primary/10 border border-primary/30 px-2 py-0.5 text-[10px] font-medium text-primary">
                {parallelPages} หน้าพร้อมกัน
              </span>
            </div>
            <p className="mb-2 text-[10px] leading-relaxed text-muted">
              กระจายงานแปลหลายหน้าพร้อมกันด้วย Concurrency Worker Pool โดยมีระบบควบคุม Rate Limiter และ Backoff อัตโนมัติเมื่อเจอโควตาจำกัด
            </p>
            <select
              id="settings-parallel-pages"
              aria-label="การแปลหลายหน้าแบบคู่ขนาน (Parallel Translation)"
              value={String(parallelPages)}
              onChange={(e) => onParallelPagesChange?.(Number(e.target.value))}
              className="w-full rounded-md border border-surface-hover bg-background px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer"
            >
              <option value="1">1 หน้า (ตามลำดับ — ปลอดภัยสูงสุด ประหยัดโควตา API)</option>
              <option value="2">2 หน้า (แนะนำ — เร็วขึ้น 2 เท่า สมดุลความเร็วและโควตา Gemini Flash)</option>
              <option value="3">3 หน้า (เร็วพิเศษ — เร็วขึ้น 3 เท่า สำหรับงานแปลหลายสิบหน้า)</option>
              <option value="4">4 หน้า (เทอร์โบ — สำหรับผู้ใช้ที่มีหลาย API Key)</option>
            </select>
          </div>

          <div className="rounded-xl border border-red-500/30 bg-red-500/5 p-3 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Power className="w-4 h-4 text-red-400" />
                <span className="text-xs font-semibold text-red-400">
                  จัดการระบบและการปิดโปรแกรม (System Shutdown)
                </span>
              </div>
              <span className="text-[10px] bg-red-500/20 text-red-300 px-2 py-0.5 rounded-full font-medium">
                คืน RAM & CPU
              </span>
            </div>

            <p className="text-[11px] text-muted leading-relaxed">
              เมื่อใช้งานเสร็จแล้ว สามารถสั่งปิดการทำงานของ Background Service (Python OCR และ Next.js) ทั้งหมดได้ทันทีเพื่อประหยัดทรัพยากรเครื่อง
            </p>

            {isConfirmingShutdown ? (
              <div className="rounded-lg bg-surface border border-red-500/40 p-3 space-y-2.5 animate-in fade-in duration-150">
                <div className="flex items-start gap-2 text-xs text-foreground">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>ยืนยันที่จะปิดการทำงานของระบบ SuperK ทั้งหมดใช่หรือไม่?</span>
                </div>
                <div className="flex items-center gap-2 justify-end">
                  <button
                    type="button"
                    disabled={isShuttingDown}
                    onClick={() => setIsConfirmingShutdown(false)}
                    className="rounded px-3 py-1.5 text-xs text-muted hover:text-foreground hover:bg-surface-hover transition-colors cursor-pointer"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="button"
                    disabled={isShuttingDown}
                    onClick={handleShutdownSystem}
                    className="rounded bg-red-500 hover:bg-red-600 text-white font-semibold px-3 py-1.5 text-xs transition-colors flex items-center gap-1.5 cursor-pointer shadow-sm"
                  >
                    {isShuttingDown ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>กำลังปิดระบบ...</span>
                      </>
                    ) : (
                      <>
                        <Power className="w-3.5 h-3.5" />
                        <span>ยืนยันปิดระบบ</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {onOpenLogs && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenLogs();
                    }}
                    className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-surface-hover hover:bg-surface-active text-foreground border border-border text-xs font-semibold transition-all cursor-pointer"
                  >
                    <ScrollText className="w-4 h-4 text-primary" />
                    <span>ดูบันทึกข้อผิดพลาดและสถานะระบบ (System Logs)</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsConfirmingShutdown(true)}
                  className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-400 border border-red-500/30 text-xs font-semibold transition-all cursor-pointer"
                >
                  <Power className="w-4 h-4" />
                  <span>ปิดระบบ SuperK ทั้งหมด (Shutdown)</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {isShutdownComplete && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-in fade-in duration-200">
          <div className="max-w-md w-full rounded-2xl bg-surface border border-surface-hover p-6 text-center space-y-4 shadow-2xl">
            <div className="w-14 h-14 mx-auto rounded-full bg-red-500/15 text-red-400 flex items-center justify-center">
              <Power className="w-7 h-7" />
            </div>
            <h3 className="text-lg font-bold text-foreground">ปิดระบบ SuperK เรียบร้อยแล้ว</h3>
            <p className="text-sm text-muted leading-relaxed">
              ระบบได้สั่งหยุดการทำงานของทั้ง Backend และ Frontend ในพื้นหลังเพื่อคืน RAM และ CPU ให้เครื่องเรียบร้อยแล้วครับ
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => window.close()}
                className="w-full py-2.5 px-4 rounded-xl bg-surface-hover hover:bg-surface-active text-foreground font-semibold text-sm transition-colors cursor-pointer border border-border"
              >
                ปิดแท็บนี้ (Close Tab)
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
