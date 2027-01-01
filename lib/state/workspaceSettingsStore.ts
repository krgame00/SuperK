"use client";

import { useCallback, useSyncExternalStore } from "react";

export type SfxPolicy = "ignore" | "preserve" | "translate";
export type ExportImageFormat = "jpg" | "png" | "webp" | "auto";
export type ToolbarPosition = "top" | "bottom";
export type RemnantPanelSide = "left" | "right";

export interface WorkspaceSettingsSnapshot {
  sfxPolicy: SfxPolicy;
  exportImageFormat: ExportImageFormat;
  autoProceedReview: boolean;
  autoLearnGlossary: boolean;
  autoFitContour: boolean;
  allowPreviewModels: boolean;
  parallelPages: number;
  cleanToolbarPosition: ToolbarPosition;
  cleanToolbarCollapsed: boolean;
  remnantPanelSide: RemnantPanelSide;
}

const DEFAULTS: WorkspaceSettingsSnapshot = {
  sfxPolicy: "ignore",
  exportImageFormat: "jpg",
  autoProceedReview: false,
  autoLearnGlossary: false,
  autoFitContour: true,
  allowPreviewModels: false,
  parallelPages: 1,
  cleanToolbarPosition: "top",
  cleanToolbarCollapsed: false,
  remnantPanelSide: "right",
};

interface KeySpec<K extends keyof WorkspaceSettingsSnapshot> {
  canonicalKey: string;
  legacyKeys?: readonly string[];
  parse: (raw: string | null) => WorkspaceSettingsSnapshot[K];
  serialize: (val: WorkspaceSettingsSnapshot[K]) => string;
}

// Booleans: autoFitContour persists in the compact "1"/"0" wire format (the
// Wave-1 migration contract); the other boolean keys keep "true"/"false".
// Both formats are readable everywhere for migration.
const parseBool = (fallback: boolean) => (raw: string | null): boolean => {
  if (raw === "true" || raw === "1") return true;
  if (raw === "false" || raw === "0") return false;
  return fallback;
};

const KEY_SPECS: { [K in keyof WorkspaceSettingsSnapshot]: KeySpec<K> } = {
  sfxPolicy: {
    canonicalKey: "superk:sfx-policy",
    parse: (raw) => (raw === "ignore" || raw === "preserve" || raw === "translate" ? raw : DEFAULTS.sfxPolicy),
    serialize: (v) => v,
  },
  exportImageFormat: {
    canonicalKey: "superk:export-image-format",
    parse: (raw) => {
      if (raw === "jpg" || raw === "png" || raw === "webp" || raw === "auto") return raw;
      if (raw === "jpeg") return "jpg";
      return DEFAULTS.exportImageFormat;
    },
    serialize: (v) => v,
  },
  autoProceedReview: {
    canonicalKey: "superk:auto-proceed-review",
    parse: parseBool(DEFAULTS.autoProceedReview),
    serialize: (v) => String(v),
  },
  autoLearnGlossary: {
    canonicalKey: "superk:auto-learn-glossary",
    parse: parseBool(DEFAULTS.autoLearnGlossary),
    serialize: (v) => String(v),
  },
  autoFitContour: {
    canonicalKey: "superk:auto-fit-contour",
    parse: parseBool(DEFAULTS.autoFitContour),
    serialize: (v) => (v ? "1" : "0"),
  },
  allowPreviewModels: {
    canonicalKey: "superk:allow-preview-models",
    legacyKeys: ["gemini_allow_preview_models"],
    parse: parseBool(DEFAULTS.allowPreviewModels),
    serialize: (v) => String(v),
  },
  parallelPages: {
    canonicalKey: "superk:parallel-pages",
    parse: (raw) => {
      if (!raw) return DEFAULTS.parallelPages;
      const n = Number.parseInt(raw, 10);
      return Number.isFinite(n) && n >= 1 && n <= 5 ? n : DEFAULTS.parallelPages;
    },
    serialize: (v) => String(Math.max(1, Math.min(5, Math.round(v)))),
  },
  cleanToolbarPosition: {
    canonicalKey: "superk:clean-toolbar-position",
    legacyKeys: ["manga_clean_toolbar_position"],
    parse: (raw) => (raw === "top" || raw === "bottom" ? raw : DEFAULTS.cleanToolbarPosition),
    serialize: (v) => v,
  },
  cleanToolbarCollapsed: {
    canonicalKey: "superk:clean-toolbar-collapsed",
    legacyKeys: ["manga_clean_toolbar_collapsed"],
    parse: parseBool(DEFAULTS.cleanToolbarCollapsed),
    serialize: (v) => String(v),
  },
  remnantPanelSide: {
    canonicalKey: "superk:remnant-panel-side",
    legacyKeys: ["remnantPanelSide"],
    parse: (raw) => (raw === "left" || raw === "right" ? raw : DEFAULTS.remnantPanelSide),
    serialize: (v) => v,
  },
};

type Listener = () => void;
const listeners = new Set<Listener>();
let cachedSnapshot: WorkspaceSettingsSnapshot | null = null;
let storageListenerBound = false;

// Structural input (keys only): KeySpec<K> is method-invariant, so a
// KeySpec<"sfxPolicy"> does not widen to KeySpec<keyof Snapshot>; reading
// raw strings needs no parse/serialize access.
function readRawFromStorage(spec: {
  canonicalKey: string;
  legacyKeys?: readonly string[];
}): string | null {
  if (typeof window === "undefined" || !window.localStorage) return null;
  try {
    const direct = window.localStorage.getItem(spec.canonicalKey);
    if (direct !== null) return direct;
    if (spec.legacyKeys) {
      for (const legacy of spec.legacyKeys) {
        const legacyVal = window.localStorage.getItem(legacy);
        if (legacyVal !== null) return legacyVal;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function hydrateSnapshot(): WorkspaceSettingsSnapshot {
  return {
    sfxPolicy: KEY_SPECS.sfxPolicy.parse(readRawFromStorage(KEY_SPECS.sfxPolicy)),
    exportImageFormat: KEY_SPECS.exportImageFormat.parse(readRawFromStorage(KEY_SPECS.exportImageFormat)),
    autoProceedReview: KEY_SPECS.autoProceedReview.parse(readRawFromStorage(KEY_SPECS.autoProceedReview)),
    autoLearnGlossary: KEY_SPECS.autoLearnGlossary.parse(readRawFromStorage(KEY_SPECS.autoLearnGlossary)),
    autoFitContour: KEY_SPECS.autoFitContour.parse(readRawFromStorage(KEY_SPECS.autoFitContour)),
    allowPreviewModels: KEY_SPECS.allowPreviewModels.parse(readRawFromStorage(KEY_SPECS.allowPreviewModels)),
    parallelPages: KEY_SPECS.parallelPages.parse(readRawFromStorage(KEY_SPECS.parallelPages)),
    cleanToolbarPosition: KEY_SPECS.cleanToolbarPosition.parse(readRawFromStorage(KEY_SPECS.cleanToolbarPosition)),
    cleanToolbarCollapsed: KEY_SPECS.cleanToolbarCollapsed.parse(readRawFromStorage(KEY_SPECS.cleanToolbarCollapsed)),
    remnantPanelSide: KEY_SPECS.remnantPanelSide.parse(readRawFromStorage(KEY_SPECS.remnantPanelSide)),
  };
}

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

function ensureStorageSync(): void {
  if (storageListenerBound || typeof window === "undefined") return;
  storageListenerBound = true;
  window.addEventListener("storage", () => {
    cachedSnapshot = hydrateSnapshot();
    notifyListeners();
  });
}

export function getWorkspaceSettingsSnapshot(): WorkspaceSettingsSnapshot {
  if (typeof window === "undefined") return DEFAULTS;
  if (!cachedSnapshot) {
    cachedSnapshot = hydrateSnapshot();
  }
  return cachedSnapshot;
}

export function hasStoredWorkspaceSetting<K extends keyof WorkspaceSettingsSnapshot>(
  key: K,
): boolean {
  return readRawFromStorage(KEY_SPECS[key]) !== null;
}

export function getWorkspaceSetting<K extends keyof WorkspaceSettingsSnapshot>(
  key: K,
): WorkspaceSettingsSnapshot[K] {
  return getWorkspaceSettingsSnapshot()[key];
}

export function setWorkspaceSetting<K extends keyof WorkspaceSettingsSnapshot>(
  key: K,
  value: WorkspaceSettingsSnapshot[K],
): void {
  const current = getWorkspaceSettingsSnapshot();
  const spec = KEY_SPECS[key];
  const serialized = spec.serialize(value);
  // An explicit set ALWAYS persists, even when the value is unchanged —
  // callers rely on the key existing after every user action. Only the
  // listener notification is deduplicated to avoid pointless re-renders.
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.setItem(spec.canonicalKey, serialized);
      // Keep legacy keys in sync while callers migrate incrementally.
      // Every legacy key keeps the pre-migration String(value) format, so any
      // legacy reader keeps parsing mirrored values correctly.
      if (spec.legacyKeys) {
        for (const legacy of spec.legacyKeys) {
          window.localStorage.setItem(legacy, serialized);
        }
      }
    } catch {
      // Quota or private-mode failure: keep state live in memory
    }
  }
  if (current[key] === value) return;
  cachedSnapshot = { ...current, [key]: value };
  notifyListeners();
}

export function subscribeWorkspaceSettings(listener: Listener): () => void {
  ensureStorageSync();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Reset in-memory snapshot cache (for tests or full workspace reset). */
export function resetWorkspaceSettingsCache(): void {
  cachedSnapshot = null;
  notifyListeners();
}

export function useWorkspaceSetting<K extends keyof WorkspaceSettingsSnapshot>(
  key: K,
): [WorkspaceSettingsSnapshot[K], (next: WorkspaceSettingsSnapshot[K]) => void] {
  const snapshot = useSyncExternalStore(
    subscribeWorkspaceSettings,
    getWorkspaceSettingsSnapshot,
    () => DEFAULTS,
  );
  const setter = useCallback(
    (next: WorkspaceSettingsSnapshot[K]) => {
      setWorkspaceSetting(key, next);
    },
    [key],
  );
  return [snapshot[key], setter];
}
