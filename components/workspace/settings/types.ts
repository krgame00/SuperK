import type { GlossaryEntry } from "@/lib/translation/glossary";
import type { PronounRelation } from "@/lib/translation/pronounMatrix";
import type { GeminiCatalogModelView } from "@/lib/translation/imageModelChoices";
import type { ModelPreference } from "@/lib/translation/modelPreference";

export const DEFAULT_LOCAL_BASE_URL = "http://localhost:11434";

// Component-local only: the status light is a probe view, never persisted.
export type LocalEngineStatus =
  | { state: "idle" }
  | { state: "checking" }
  | { state: "connected"; models: Array<{ id: string }> }
  | { state: "unreachable"; message: string };

export type FontCategoryFilter =
  | "all"
  | "custom"
  | "manga"
  | "dialogue"
  | "action"
  | "narration";

export interface WorkspaceTextStyle {
  fontFamily: string;
  fontSizeMultiplier: number;
  textColor: string;
  textOutline: string;
  categoryFonts?: Partial<Record<string, string>>;
}

export interface GeminiCatalogView {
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
