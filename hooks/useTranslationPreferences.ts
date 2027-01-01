"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import {
  applyLiveSfxPolicy,
  type SfxMode,
} from "@/lib/translation/sfxPolicy";
import {
  readPersistedModelPreference,
  writePersistedModelPreference,
  type ModelPreference,
} from "@/lib/translation/modelPreference";
import {
  GLOSSARY_STORAGE_KEY,
  type GlossaryEntry,
  extractGlossaryCandidatesFromBubbles,
  getGlossaryStorageKey,
  mergeGlossaryEntries,
} from "@/lib/translation/glossary";
import {
  PRONOUN_MATRIX_STORAGE_KEY,
  getPronounMatrixStorageKey,
  type PronounRelation,
} from "@/lib/translation/pronounMatrix";
import {
  getWorkspaceSetting,
  hasStoredWorkspaceSetting,
  setWorkspaceSetting,
  useWorkspaceSetting,
} from "@/lib/state/workspaceSettingsStore";
import {
  clearStoredGeminiApiKey,
  getCachedGeminiApiKeySync,
  getStoredGeminiApiKey,
  isTauriDesktop,
  setStoredGeminiApiKey,
} from "@/lib/desktop/tauriBridge";

export interface TranslationTextStyle {
  fontFamily: string;
  textColor: string;
  textOutline: string;
  fontSizeMultiplier: number;
  categoryFonts?: Partial<Record<string, string>>;
}

// The overlay's AI-review action reads the key at click time through this
// provider; this module is the boundary that owns localStorage access for
// gemini_api_key, manga_glossary, and superk:pronoun-matrix (outside workspaceSettingsStore).
export const reviewApiKeyProvider = (): string => {
  return getCachedGeminiApiKeySync();
};

export interface UseTranslationPreferencesOptions {
  parallelPages?: number;
}

export function useTranslationPreferences({
  parallelPages,
}: UseTranslationPreferencesOptions) {
  const [modelPreference, setModelPreferenceState] = useState<ModelPreference>(() => readPersistedModelPreference());
  const setModelPreference = (pref: ModelPreference) => {
    setModelPreferenceState(pref);
    writePersistedModelPreference(pref);
  };
  const [allowPreviewModels, setAllowPreviewModels] = useWorkspaceSetting("allowPreviewModels");
  const [textStyle, setTextStyleState] = useState<TranslationTextStyle>({
    fontFamily: "Itim, sans-serif",
    textColor: "#000000",
    textOutline: "#FFFFFF",
    fontSizeMultiplier: 1.0,
    categoryFonts: {},
  });
  const [sfxMode, setSfxModeState] = useState<SfxMode>(() => getWorkspaceSetting("sfxPolicy"));
  const sfxModeRef = useRef<SfxMode>(sfxMode);
  useEffect(() => {
    sfxModeRef.current = sfxMode;
  }, [sfxMode]);

  const applySfxPolicyToBubbles = useCallback(
    (bubbles: TranslatedBubble[], mode: SfxMode = sfxModeRef.current): TranslatedBubble[] => {
      return applyLiveSfxPolicy(bubbles, mode);
    },
    [],
  );
  const textStyleRef = useRef(textStyle);

  const [userApiKey, setUserApiKeyState] = useState<string>(() => {
    return getCachedGeminiApiKeySync();
  });
  const userEditedApiKeyRef = useRef(false);

  useEffect(() => {
    if (!isTauriDesktop()) return;
    let cancelled = false;
    void getStoredGeminiApiKey().then((storedKey) => {
      if (cancelled || userEditedApiKeyRef.current) return;
      setUserApiKeyState(storedKey);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const setUserApiKey = (key: string) => {
    userEditedApiKeyRef.current = true;
    setUserApiKeyState(key);
    if (key.trim()) {
      void setStoredGeminiApiKey(key);
    } else {
      void clearStoredGeminiApiKey();
    }
  };

  const [glossary, setGlossary] = useState<GlossaryEntry[]>(() => {
    try {
      if (typeof window !== "undefined") {
        const saved =
          localStorage.getItem(getGlossaryStorageKey()) ??
          localStorage.getItem(GLOSSARY_STORAGE_KEY);
        if (saved) return JSON.parse(saved);
      }
    } catch {}
    return [];
  });

  const glossaryRef = useRef<GlossaryEntry[]>(glossary);
  useEffect(() => {
    glossaryRef.current = glossary;
  }, [glossary]);

  const [autoLearnGlossary, updateAutoLearnGlossary] = useWorkspaceSetting("autoLearnGlossary");
  const autoLearnGlossaryRef = useRef(autoLearnGlossary);
  useEffect(() => {
    autoLearnGlossaryRef.current = autoLearnGlossary;
  }, [autoLearnGlossary]);

  const updateGlossary = useCallback((newGlossary: GlossaryEntry[]) => {
    glossaryRef.current = newGlossary;
    setGlossary(newGlossary);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem(getGlossaryStorageKey(), JSON.stringify(newGlossary));
      } catch {}
    }
  }, []);

  const [pronounMatrix, setPronounMatrix] = useState<PronounRelation[]>(() => {
    try {
      if (typeof window !== "undefined") {
        const saved =
          localStorage.getItem(getPronounMatrixStorageKey()) ??
          localStorage.getItem(PRONOUN_MATRIX_STORAGE_KEY);
        if (saved) return JSON.parse(saved);
      }
    } catch {}
    return [];
  });

  const pronounMatrixRef = useRef<PronounRelation[]>(pronounMatrix);
  useEffect(() => {
    pronounMatrixRef.current = pronounMatrix;
  }, [pronounMatrix]);

  const updatePronounMatrix = useCallback((newMatrix: PronounRelation[]) => {
    pronounMatrixRef.current = newMatrix;
    setPronounMatrix(newMatrix);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem(getPronounMatrixStorageKey(), JSON.stringify(newMatrix));
      } catch {}
    }
  }, []);

  const [autoFitBubbleContour, setAutoFitBubbleContourStore] = useWorkspaceSetting("autoFitContour");
  const autoFitBubbleContourRef = useRef<boolean>(autoFitBubbleContour);
  useEffect(() => {
    autoFitBubbleContourRef.current = autoFitBubbleContour;
  }, [autoFitBubbleContour]);

  const updateAutoFitBubbleContour = useCallback(
    (enabled: boolean) => {
      autoFitBubbleContourRef.current = enabled;
      setAutoFitBubbleContourStore(enabled);
    },
    [setAutoFitBubbleContourStore],
  );

  const [batchParallelPages, setBatchParallelPages] = useState<number>(() => {
    if (hasStoredWorkspaceSetting("parallelPages")) {
      return getWorkspaceSetting("parallelPages");
    }
    return parallelPages ?? 1;
  });

  const batchParallelPagesRef = useRef<number>(batchParallelPages);
  useEffect(() => {
    batchParallelPagesRef.current = batchParallelPages;
  }, [batchParallelPages]);

  const updateBatchParallelPages = useCallback((count: number) => {
    const clamped = Math.max(1, Math.min(5, count));
    batchParallelPagesRef.current = clamped;
    setBatchParallelPages(clamped);
    setWorkspaceSetting("parallelPages", clamped);
  }, []);

  const autoLearnCandidates = useCallback((bubbles: TranslatedBubble[]) => {
    if (!autoLearnGlossaryRef.current || !Array.isArray(bubbles) || bubbles.length === 0) return;
    const candidates = extractGlossaryCandidatesFromBubbles(bubbles, glossaryRef.current);
    if (candidates.length === 0) return;

    const { merged, addedCount } = mergeGlossaryEntries(glossaryRef.current, candidates);
    if (addedCount > 0) {
      updateGlossary(merged);
      if (typeof window !== "undefined") {
        import("react-hot-toast").then(({ default: toast }) => {
          const namesSummary = candidates.slice(0, 3).map((c) => `${c.source} ➔ ${c.target}`).join(", ");
          const moreText = candidates.length > 3 ? ` และอีก ${candidates.length - 3} คำ` : "";
          toast.success(`✨ จำชื่อตัวละครอัตโนมัติ: ${namesSummary}${moreText}`, {
            id: "auto-learn-glossary",
            duration: 4000,
          });
        }).catch(() => {});
      }
    }
  }, [updateGlossary]);

  return {
    modelPreference,
    setModelPreference,
    allowPreviewModels,
    setAllowPreviewModels,
    textStyle,
    setTextStyleState,
    textStyleRef,
    sfxMode,
    setSfxModeState,
    sfxModeRef,
    applySfxPolicyToBubbles,
    userApiKey,
    setUserApiKey,
    glossary,
    glossaryRef,
    updateGlossary,
    autoLearnGlossary,
    autoLearnGlossaryRef,
    updateAutoLearnGlossary,
    pronounMatrix,
    pronounMatrixRef,
    updatePronounMatrix,
    autoFitBubbleContour,
    updateAutoFitBubbleContour,
    batchParallelPages,
    batchParallelPagesRef,
    updateBatchParallelPages,
    autoLearnCandidates,
  };
}
