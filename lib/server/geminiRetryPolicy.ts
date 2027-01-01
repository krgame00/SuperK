import {
  type TranslationObservabilityMeta,
  parseRetryAfter,
} from "@/lib/translation/requestError";
import type { GeminiRoute } from "@/lib/server/geminiCatalog";

export type GeminiErrorCode =
  | "GEMINI_TIMEOUT"
  | "GEMINI_QUOTA"
  | "GEMINI_UPSTREAM"
  | "REQUEST_ABORTED"
  | "SAFETY_BLOCKED"
  | "PROVIDER_RESPONSE_INVALID";

export class GeminiRequestError extends Error {
  readonly code: GeminiErrorCode;
  readonly status: number;
  readonly retryable: boolean;
  readonly retryAfterMs?: number;
  readonly nextRetryAt?: number;
  readonly model?: string;
  readonly keyId?: string;
  readonly keySlot?: number;
  readonly keyOwner?: "user" | "server";
  readonly meta?: TranslationObservabilityMeta;
  /** True when the failure happened before the upstream answered (connection refused, abort). */
  readonly transport?: boolean;

  constructor(
    message: string,
    code: GeminiErrorCode,
    status: number,
    retryable: boolean,
    retryAfterMs?: number,
    route?: Partial<Pick<GeminiRoute, "model" | "keyId" | "keySlot" | "keyOwner">>,
    meta?: TranslationObservabilityMeta,
    nextRetryAt?: number,
    transport?: boolean,
  ) {
    super(message);
    this.name = "GeminiRequestError";
    this.code = code;
    this.status = status;
    this.retryable = retryable;
    this.retryAfterMs = retryAfterMs;
    this.nextRetryAt = nextRetryAt;
    this.transport = transport;
    this.model = route?.model;
    this.keyId = route?.keyId;
    this.keySlot = route?.keySlot;
    this.keyOwner = route?.keyOwner;
    this.meta = meta;
  }
}

export interface GeminiRequestResult<T> {
  data: T;
  keyIndex: number;
  model: string;
  keyId?: string;
  keySlot?: number;
  meta: TranslationObservabilityMeta;
}

export type GeminiRouteFailureDirective = "continue" | "skip-model";

export interface GeminiRouteRequestOptions {
  routes: GeminiRoute[];
  payload: unknown;
  attemptTimeoutMs?: number;
  totalBudgetMs?: number;
  startedAt?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (milliseconds: number) => Promise<void>;
  /** Aborts the in-flight upstream attempt and stops further routes. */
  signal?: AbortSignal;
  beforeRoute?: (
    route: GeminiRoute,
  ) => GeminiRouteFailureDirective | void | Promise<GeminiRouteFailureDirective | void>;
  onRouteFailure?: (
    route: GeminiRoute,
    error: GeminiRequestError,
  ) => GeminiRouteFailureDirective | void | Promise<GeminiRouteFailureDirective | void>;
  onModelSwitch?: (event: { model: string; fallbackCount: number }) => void;
  /** Optional response validator for content safety, empty output, or echo. Return false or { valid: false } to rotate. */
  validateResponse?: (data: unknown) => GeminiResponseValidationResult;
  /** Maximum number of model hops allowed when validateResponse fails (default: 3). */
  maxValidationHops?: number;
  /** When true, return the invalid response on the final route instead of throwing so the caller can inspect it without recording success. */
  returnInvalidOnLastRoute?: boolean;
}

export interface OpenAICompatibleResult<T> {
  data: T;
  model: string;
  meta: TranslationObservabilityMeta;
}

export const defaultKeyCooldowns = new Map<string, number>();

export const throwIfRequestAborted = (signal?: AbortSignal): void => {
  if (signal?.aborted) {
    throw new GeminiRequestError(
      "Translation request was aborted",
      "REQUEST_ABORTED",
      499,
      false,
    );
  }
};

export const linkExternalAbort = (
  controller: AbortController,
  signal?: AbortSignal,
  onAbort?: () => void,
): (() => void) => {
  if (!signal) return () => undefined;
  const abort = () => {
    controller.abort();
    onAbort?.();
  };
  if (signal.aborted) {
    abort();
    return () => undefined;
  }
  signal.addEventListener("abort", abort, { once: true });
  return () => signal.removeEventListener("abort", abort);
};

/** Bound the complete operation even if its implementation ignores abort. */
export async function withGeminiDeadline<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<T> {
  throwIfRequestAborted(signal);
  const controller = new AbortController();
  let detachAbort = () => undefined as void;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    detachAbort = linkExternalAbort(controller, signal, () => {
      reject(new DOMException("Translation request was aborted", "AbortError"));
    });
    timer = setTimeout(() => {
      controller.abort();
      reject(new DOMException("Gemini deadline exceeded", "TimeoutError"));
    }, timeoutMs);
  });
  try {
    return await Promise.race([operation(controller.signal), deadline]);
  } finally {
    clearTimeout(timer);
    detachAbort();
  }
}

export function markKeyCooldown(
  apiKey: string,
  cooldownUntilMs: number,
  cooldowns: Map<string, number> = defaultKeyCooldowns,
): void {
  if (!apiKey) return;
  cooldowns.set(apiKey, Math.max(cooldowns.get(apiKey) ?? 0, cooldownUntilMs));
}

export function isKeyInCooldown(
  apiKey: string,
  nowMs: number = Date.now(),
  cooldowns: Map<string, number> = defaultKeyCooldowns,
): boolean {
  if (!apiKey) return false;
  const expiry = cooldowns.get(apiKey);
  if (!expiry) return false;
  if (nowMs >= expiry) {
    cooldowns.delete(apiKey);
    return false;
  }
  return true;
}

export function clearKeyCooldowns(
  cooldowns: Map<string, number> = defaultKeyCooldowns,
): void {
  cooldowns.clear();
}

export type GeminiResponseValidationResult =
  | boolean
  | {
      valid: boolean;
      reason?: "safety" | "empty" | "echo" | "malformed";
      blockReason?: string;
    };

export function extractUsageMetadata(
  data: unknown,
): TranslationObservabilityMeta["usageMetadata"] {
  const usage = (
    data as {
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        totalTokenCount?: number;
        cachedContentTokenCount?: number;
        thoughtsTokenCount?: number;
      };
    }
  )?.usageMetadata;
  if (!usage) return undefined;
  return {
    promptTokenCount: usage.promptTokenCount,
    candidatesTokenCount: usage.candidatesTokenCount,
    totalTokenCount: usage.totalTokenCount,
    ...(typeof usage.cachedContentTokenCount === "number"
      ? { cachedContentTokenCount: usage.cachedContentTokenCount }
      : {}),
    ...(typeof usage.thoughtsTokenCount === "number"
      ? { thoughtsTokenCount: usage.thoughtsTokenCount }
      : {}),
  };
}

export function extractOpenAIUsageMetadata(
  data: unknown,
): TranslationObservabilityMeta["usageMetadata"] {
  const usage = (
    data as {
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        total_tokens?: number;
        prompt_tokens_details?: { cached_tokens?: number };
      };
    }
  )?.usage;
  if (!usage) return undefined;
  const promptTokenCount =
    typeof usage.prompt_tokens === "number" ? usage.prompt_tokens : undefined;
  const candidatesTokenCount =
    typeof usage.completion_tokens === "number" ? usage.completion_tokens : undefined;
  const totalTokenCount =
    typeof usage.total_tokens === "number"
      ? usage.total_tokens
      : promptTokenCount !== undefined || candidatesTokenCount !== undefined
        ? (promptTokenCount ?? 0) + (candidatesTokenCount ?? 0)
        : undefined;
  const cachedContentTokenCount =
    typeof usage.prompt_tokens_details?.cached_tokens === "number"
      ? usage.prompt_tokens_details.cached_tokens
      : undefined;
  if (
    promptTokenCount === undefined &&
    candidatesTokenCount === undefined &&
    totalTokenCount === undefined
  ) {
    return undefined;
  }
  return {
    promptTokenCount,
    candidatesTokenCount,
    totalTokenCount,
    ...(cachedContentTokenCount !== undefined ? { cachedContentTokenCount } : {}),
  };
}

export function accumulateUsageMetadata(
  prior: TranslationObservabilityMeta["usageMetadata"],
  current: TranslationObservabilityMeta["usageMetadata"],
  isRetryAttempt: boolean,
): TranslationObservabilityMeta["usageMetadata"] {
  if (!prior) return current;
  if (!current) return prior;
  const retryTokens =
    (prior.retryTokenCount ?? 0) +
    (isRetryAttempt ? (prior.totalTokenCount ?? 0) : 0);
  return {
    promptTokenCount: current.promptTokenCount ?? prior.promptTokenCount,
    candidatesTokenCount: current.candidatesTokenCount ?? prior.candidatesTokenCount,
    totalTokenCount: current.totalTokenCount ?? prior.totalTokenCount,
    ...((current.cachedContentTokenCount ?? prior.cachedContentTokenCount) !== undefined
      ? { cachedContentTokenCount: current.cachedContentTokenCount ?? prior.cachedContentTokenCount }
      : {}),
    ...((current.thoughtsTokenCount ?? prior.thoughtsTokenCount) !== undefined
      ? { thoughtsTokenCount: current.thoughtsTokenCount ?? prior.thoughtsTokenCount }
      : {}),
    ...(retryTokens > 0 ? { retryTokenCount: retryTokens } : {}),
  };
}

export interface GeminiRequestOptions {
  apiKeys: string[];
  models: string[];
  payload: unknown;
  initialKeyIndex?: number;
  attemptTimeoutMs?: number;
  totalBudgetMs?: number;
  startedAt?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (milliseconds: number) => Promise<void>;
  keyCooldowns?: Map<string, number> | false;
  defaultCooldownMs?: number;
  /** Aborts the in-flight upstream attempt and stops further attempts. */
  signal?: AbortSignal;
  /** Optional response validator for content safety, empty output, or echo. Return false or { valid: false } to rotate. */
  validateResponse?: (data: unknown) => GeminiResponseValidationResult;
  /** Maximum number of model hops allowed when validateResponse fails (default: 3). */
  maxValidationHops?: number;
  /** When true, return the invalid response on the final route instead of throwing so the caller can inspect it without recording success. */
  returnInvalidOnLastRoute?: boolean;
  onModelSwitch?: (event: { model: string; fallbackCount: number }) => void;
}

export interface GeminiErrorBody {
  error?: {
    message?: string;
  };
}

export const TIMEOUT_MESSAGE =
  "Gemini ตอบสนองช้าเกินกำหนด กรุณาลองใหม่หรือเปลี่ยนโมเดล";

export function defaultSleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/**
 * Applies symmetric bounded jitter (±jitterRatio, default ±25%) to retry delays
 * to avoid synchronized retry herds across concurrent pages or clients (REL-F04).
 */
export function computeJitteredDelayMs(
  baseMs: number,
  jitterRatio = 0.25,
  random: () => number = Math.random,
): number {
  const safeBase = Math.max(1, Number.isFinite(baseMs) ? baseMs : 1);
  const clampedRatio = Math.min(0.5, Math.max(0, jitterRatio));
  const sample = Math.min(1, Math.max(0, random()));
  const factor = 1 - clampedRatio + sample * 2 * clampedRatio;
  return Math.max(1, Math.round(safeBase * factor));
}

export async function waitForGeminiRetry(
  sleep: (milliseconds: number) => Promise<void>,
  delayMs: number,
  remainingMs: number,
  signal?: AbortSignal,
  route?: GeminiRoute,
): Promise<void> {
  throwIfRequestAborted(signal);
  try {
    if (remainingMs <= 0) throw new DOMException("Gemini deadline exceeded", "TimeoutError");
    await withGeminiDeadline(
      () => sleep(Math.min(delayMs, remainingMs)), remainingMs, signal,
    );
  } catch (error) {
    throwIfRequestAborted(signal);
    if (errorName(error) === "TimeoutError") {
      throw new GeminiRequestError(TIMEOUT_MESSAGE, "GEMINI_TIMEOUT", 504, true, undefined, route);
    }
    throw error;
  }
}

export function errorName(error: unknown): string | undefined {
  return typeof error === "object" && error !== null &&
    "name" in error && typeof error.name === "string"
    ? error.name
    : undefined;
}

export function errorMessage(error: unknown): string | undefined {
  return typeof error === "object" && error !== null &&
    "message" in error && typeof error.message === "string"
    ? error.message
    : undefined;
}

export function upstreamMessage(data: unknown, status: number): string {
  const body = data as GeminiErrorBody;
  return body?.error?.message || `Gemini request failed (${status})`;
}

export function redactRouteKey(message: string, apiKey: string): string {
  return apiKey ? message.split(apiKey).join("[redacted]") : message;
}

export function upstreamError(
  message: string,
  status: number,
  retryAfterMs?: number,
  model?: string,
): GeminiRequestError {
  return new GeminiRequestError(
    message,
    status === 429 ? "GEMINI_QUOTA" : "GEMINI_UPSTREAM",
    status,
    status === 429 || status >= 500,
    retryAfterMs,
    model ? { model } : undefined,
  );
}

export function retryAfterMsFromHeaders(
  headers: Headers,
  nowMs = Date.now(),
): number | undefined {
  const value = headers.get("retry-after");
  if (!value) return undefined;
  return parseRetryAfter(value, nowMs);
}

export const defaultModelCooldowns = new Map<string, number>();

export function isDailyQuotaExhausted(status: number, message: string): boolean {
  if (status !== 429) return false;
  const normalized = message.toLowerCase();
  if (/\blimit:\s*0\b/.test(normalized)) {
    return true;
  }
  if (
    normalized.includes("per day") ||
    normalized.includes("per_day") ||
    normalized.includes("perday") ||
    normalized.includes("daily")
  ) {
    return true;
  }
  if (
    normalized.includes("per minute") ||
    normalized.includes("per_minute") ||
    normalized.includes("perminute") ||
    normalized.includes("token_count")
  ) {
    return false;
  }
  return /\blimit:\s*(?:20|500)\b/.test(normalized);
}

export function isHighDemandError(status: number, message: string): boolean {
  if (status !== 503) return false;
  const normalized = message.toLowerCase();
  return (
    normalized.includes("high demand") ||
    normalized.includes("overloaded") ||
    normalized.includes("overload") ||
    normalized.includes("temporarily unavailable")
  );
}

export function shouldFastFallbackModel(
  status: number,
  message: string,
  modelIdx: number,
  totalModels: number,
): boolean {
  if (modelIdx >= totalModels - 1) return false;
  if (status === 404) return true;
  if (isHighDemandError(status, message)) return true;
  if (isDailyQuotaExhausted(status, message)) return true;
  return false;
}
