import type { FlexibleGlossaryEntry } from "@/lib/translation/glossary";
import { getServerEphemeralStore } from "@/lib/server/ephemeralStore";

export interface ExtensionSettingsPayload {
  geminiApiKey: string;
  modelPreference: string;
  modelHierarchy: string[];
  allowPreviewModels: boolean;
  modelCatalog?: {
    source: string;
    stale: boolean;
    models: Array<{
      id: string;
      displayName: string;
      releaseChannel: "stable" | "preview" | "experimental";
      availabilityCount: number;
      totalKeys: number;
    }>;
  };
  glossary: FlexibleGlossaryEntry[];
  textStyle: {
    fontFamily: string;
    fontSizeMultiplier: number;
    textColor: string;
    textOutline: string;
  };
  ocrServiceUrl: string;
  targetLang: string;
  sourceLang: string;
  cleanMode: "inpainting" | "stroke" | "solid";
}

const SETTINGS_STORE_KEY = "ext:settings:current";

export function createDefaultExtensionSettings(): ExtensionSettingsPayload {
  return {
    geminiApiKey: "", // Never use server key as default!
    modelPreference: "auto",
    // Compatibility field for older extension builds. The dynamic catalog/router is authoritative.
    modelHierarchy: [],
    allowPreviewModels: false,
    glossary: [],
    textStyle: {
      fontFamily: "Itim, sans-serif",
      fontSizeMultiplier: 1.0,
      textColor: "#000000",
      textOutline: "#FFFFFF",
    },
    ocrServiceUrl:
      process.env.SUPERK_CLEANER_URL ||
      process.env.OCR_SERVICE_URL ||
      "http://127.0.0.1:8765",
    targetLang: "Thai",
    sourceLang: "auto",
    cleanMode: "inpainting",
  };
}

export function getSyncedExtensionSettings(): Readonly<ExtensionSettingsPayload> {
  const store = getServerEphemeralStore();
  const existing = store.get<ExtensionSettingsPayload>(SETTINGS_STORE_KEY);
  if (existing) return existing;
  const fresh = createDefaultExtensionSettings();
  store.set(SETTINGS_STORE_KEY, fresh);
  return fresh;
}

export function updateSyncedExtensionSettings(
  updater: (current: ExtensionSettingsPayload) => ExtensionSettingsPayload,
): Readonly<ExtensionSettingsPayload> {
  const store = getServerEphemeralStore();
  const current = store.get<ExtensionSettingsPayload>(SETTINGS_STORE_KEY) ?? createDefaultExtensionSettings();
  const next = updater({
    ...current,
    textStyle: { ...current.textStyle },
    glossary: [...current.glossary],
    modelHierarchy: [...current.modelHierarchy],
  });
  store.set(SETTINGS_STORE_KEY, next);
  return next;
}

export function _resetSettingsForTest(): void {
  const store = getServerEphemeralStore();
  store.set(SETTINGS_STORE_KEY, createDefaultExtensionSettings());
}
