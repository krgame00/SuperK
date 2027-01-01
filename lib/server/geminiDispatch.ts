import {
  requestGemini,
  type GeminiRequestResult,
  type GeminiResponseValidationResult,
} from "@/lib/server/geminiRequest";
import { executeGeminiTranslation } from "@/lib/server/geminiTranslationRouter";
import { getSyncedExtensionSettings } from "@/lib/server/extensionSettingsStore";
import { parseModelPreference } from "@/lib/translation/modelPreference";
import { isCloudDeployMode } from "@/lib/server/localRequest";
import type { FlexibleGlossaryEntry } from "@/lib/translation/glossary";
import type { TranslationObservabilityMeta } from "@/lib/translation/requestError";

/** Caps upstream request budgets under Vercel's 60s maxDuration in Cloud Mode (COST-F03). */
export const CLOUD_SERVERLESS_BUDGET_CAP_MS = 55_000;

export function resolveCloudSafeBudgetMs(
  localBudgetMs: number,
  cloudCapMs = CLOUD_SERVERLESS_BUDGET_CAP_MS,
): number {
  return isCloudDeployMode() ? Math.min(localBudgetMs, cloudCapMs) : localBudgetMs;
}

export interface EffectiveTranslationContextInput<TGlossary = FlexibleGlossaryEntry> {
  apiKey?: string;
  glossary?: TGlossary[];
  modelPreference?: string;
  allowPreview?: boolean;
  /** When true, ignore a synced `"local"` preference unless explicitly passed in the request. */
  geminiOnly?: boolean;
}

export interface EffectiveTranslationContext<TGlossary = FlexibleGlossaryEntry> {
  effectiveUserApiKey?: string;
  effectiveGlossary?: TGlossary[];
  effectiveModelPreference: string;
  effectiveAllowPreview: boolean;
}

/**
 * Single server-side source of truth for merging request-level AI parameters
 * with synced extension settings (eliminates cross-route handler imports and
 * duplicated precedence logic across /api/translate, /api/translation-review,
 * /api/story-summary, and /api/mask-review).
 */
export function resolveEffectiveTranslationContext<TGlossary = FlexibleGlossaryEntry>(
  input: EffectiveTranslationContextInput<TGlossary>,
): EffectiveTranslationContext<TGlossary> {
  const synced = getSyncedExtensionSettings();

  const effectiveUserApiKey =
    input.apiKey && input.apiKey.trim().length > 0
      ? input.apiKey
      : synced.geminiApiKey && synced.geminiApiKey.trim().length > 0
        ? synced.geminiApiKey
        : input.apiKey;

  const effectiveGlossary =
    input.glossary && input.glossary.length > 0
      ? input.glossary
      : synced.glossary.length > 0
        ? (synced.glossary as unknown as TGlossary[])
        : input.glossary;

  const syncedPref = typeof synced.modelPreference === "string" ? synced.modelPreference.trim() : "";
  const syncedParsed = parseModelPreference(synced.modelPreference);
  const isSyncedLocal =
    syncedParsed?.engine === "local" ||
    syncedPref.toLowerCase() === "local" ||
    syncedPref.toLowerCase().startsWith("local:");
  const safeSyncedPref =
    input.geminiOnly && isSyncedLocal
      ? "auto"
      : syncedPref || "auto";

  const effectiveModelPreference =
    input.modelPreference !== undefined && String(input.modelPreference).trim().length > 0
      ? String(input.modelPreference)
      : safeSyncedPref;

  const effectiveAllowPreview =
    input.allowPreview !== undefined
      ? input.allowPreview === true
      : synced.allowPreviewModels === true;

  return {
    effectiveUserApiKey,
    effectiveGlossary,
    effectiveModelPreference,
    effectiveAllowPreview,
  };
}

export interface DispatchGeminiImageOptions<T> {
  useFixedRouter: boolean;
  keyPool: string[];
  models: string[];
  initialKeyIndex: number;
  effectiveUserApiKey?: string;
  serverApiKeyRaw?: string;
  modelPreference: string;
  isRetry: boolean;
  allowPreview: boolean;
  payload: unknown;
  signal?: AbortSignal;
  onModelSwitch?: (event: { model: string; fallbackCount: number }) => void;
  validateFixed: (resp: T) => GeminiResponseValidationResult;
}

/**
 * Unified Gemini dispatch boundary for image translation.
 * Preserves the verified fixed `requestGemini()` baseline by default
 * (per GEMINI.md) while allowing opt-in dynamic catalog routing via
 * `SUPERK_GEMINI_IMAGE_ROUTER=dynamic`.
 */
export async function dispatchGeminiImage<T>(
  options: DispatchGeminiImageOptions<T>,
): Promise<{ data: T; meta?: TranslationObservabilityMeta; keyIndex: number }> {
  if (options.useFixedRouter) {
    const result: GeminiRequestResult<T> = await requestGemini<T>({
      apiKeys: options.keyPool,
      models: options.models,
      payload: options.payload,
      initialKeyIndex: options.initialKeyIndex,
      attemptTimeoutMs: 28_000,
      totalBudgetMs: resolveCloudSafeBudgetMs(120_000),
      signal: options.signal,
      onModelSwitch: options.onModelSwitch,
      validateResponse: (data) => options.validateFixed(data as T),
      maxValidationHops: 3,
    });
    return { data: result.data, meta: result.meta, keyIndex: result.keyIndex };
  }

  const result = await executeGeminiTranslation<T>({
    workflow: "image",
    signal: options.signal,
    userApiKeyRaw: options.effectiveUserApiKey,
    serverApiKeyRaw: options.serverApiKeyRaw,
    modelPreference: options.modelPreference || (options.isRetry ? "gemini-3.5-flash-lite" : "auto"),
    allowPreview: options.allowPreview,
    payload: options.payload,
    attemptTimeoutMs: 25_000,
    totalBudgetMs: resolveCloudSafeBudgetMs(60_000),
    onModelSwitch: options.onModelSwitch,
    validateSuccess: (response) => {
      const check = options.validateFixed(response);
      return typeof check === "boolean" ? check : check.valid;
    },
  });
  return { data: result.data, meta: result.meta, keyIndex: 0 };
}
