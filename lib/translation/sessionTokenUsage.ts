import type { TranslationObservabilityMeta } from "@/lib/translation/requestError";

export interface ModelTokenTotals {
  calls: number;
  promptTokens: number;
  candidatesTokens: number;
  thoughtsTokens: number;
  cachedTokens: number;
  retryTokens: number;
  totalTokens: number;
}

export interface SessionTokenUsageSnapshot {
  startedAt: number;
  updatedAt: number;
  calls: number;
  promptTokens: number;
  candidatesTokens: number;
  thoughtsTokens: number;
  cachedTokens: number;
  retryTokens: number;
  totalTokens: number;
  byModel: Record<string, ModelTokenTotals>;
}

type TokenUsageListener = (snapshot: SessionTokenUsageSnapshot) => void;

const listeners = new Set<TokenUsageListener>();

function createEmptySnapshot(now = Date.now()): SessionTokenUsageSnapshot {
  return {
    startedAt: now,
    updatedAt: now,
    calls: 0,
    promptTokens: 0,
    candidatesTokens: 0,
    thoughtsTokens: 0,
    cachedTokens: 0,
    retryTokens: 0,
    totalTokens: 0,
    byModel: {},
  };
}

let state: SessionTokenUsageSnapshot = createEmptySnapshot();

const safeCount = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.trunc(value)
    : 0;

function cloneSnapshot(): SessionTokenUsageSnapshot {
  const byModel: Record<string, ModelTokenTotals> = {};
  for (const [model, totals] of Object.entries(state.byModel)) {
    byModel[model] = { ...totals };
  }
  return { ...state, byModel };
}

/**
 * Records token usage metadata emitted by translation, review, summary, or mask-review routes
 * so operators can track cumulative session cost and retry amplification (COST-F02).
 */
export function recordSessionTokenUsage(
  meta: Pick<TranslationObservabilityMeta, "model" | "usageMetadata"> | undefined,
  now = Date.now(),
): SessionTokenUsageSnapshot {
  const usage = meta?.usageMetadata;
  const model = (meta?.model || "unknown").trim() || "unknown";
  const prompt = safeCount(usage?.promptTokenCount);
  const candidates = safeCount(usage?.candidatesTokenCount);
  const thoughts = safeCount(usage?.thoughtsTokenCount);
  const cached = safeCount(usage?.cachedContentTokenCount);
  const retry = safeCount(usage?.retryTokenCount);
  const explicitTotal = safeCount(usage?.totalTokenCount);
  const computedTotal = explicitTotal > 0 ? explicitTotal : prompt + candidates + thoughts;

  state.updatedAt = now;
  state.calls += 1;
  state.promptTokens += prompt;
  state.candidatesTokens += candidates;
  state.thoughtsTokens += thoughts;
  state.cachedTokens += cached;
  state.retryTokens += retry;
  state.totalTokens += computedTotal;

  const existing = state.byModel[model] ?? {
    calls: 0,
    promptTokens: 0,
    candidatesTokens: 0,
    thoughtsTokens: 0,
    cachedTokens: 0,
    retryTokens: 0,
    totalTokens: 0,
  };
  state.byModel[model] = {
    calls: existing.calls + 1,
    promptTokens: existing.promptTokens + prompt,
    candidatesTokens: existing.candidatesTokens + candidates,
    thoughtsTokens: existing.thoughtsTokens + thoughts,
    cachedTokens: existing.cachedTokens + cached,
    retryTokens: existing.retryTokens + retry,
    totalTokens: existing.totalTokens + computedTotal,
  };

  const snapshot = cloneSnapshot();
  for (const listener of listeners) {
    listener(snapshot);
  }
  return snapshot;
}

export function getSessionTokenUsageSnapshot(): SessionTokenUsageSnapshot {
  return cloneSnapshot();
}

export function resetSessionTokenUsage(now = Date.now()): void {
  state = createEmptySnapshot(now);
  const snapshot = cloneSnapshot();
  for (const listener of listeners) {
    listener(snapshot);
  }
}

export function subscribeSessionTokenUsage(listener: TokenUsageListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getConfiguredSessionTokenBudget(
  rawEnv: string | undefined = typeof process !== "undefined"
    ? process.env?.SUPERK_SESSION_TOKEN_BUDGET
    : undefined,
): number {
  if (!rawEnv) return 0;
  const parsed = Number.parseInt(rawEnv.trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function checkSessionTokenBudget(
  maxTotalTokens: number,
): { exceeded: boolean; totalTokens: number; remainingTokens: number } {
  const cap = safeCount(maxTotalTokens);
  if (cap === 0) {
    return { exceeded: false, totalTokens: state.totalTokens, remainingTokens: Number.POSITIVE_INFINITY };
  }
  return {
    exceeded: state.totalTokens >= cap,
    totalTokens: state.totalTokens,
    remainingTokens: Math.max(0, cap - state.totalTokens),
  };
}
