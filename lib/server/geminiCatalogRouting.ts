import { FIXED_IMAGE_MODELS, PAID_ONLY_IMAGE_MODELS } from "@/lib/translation/imageModelChoices";
import {
  GeminiRoutingError,
  routeKey,
  type GeminiCatalogModel,
  type GeminiCatalogResult,
  type GeminiCompatibility,
  type GeminiModelHealth,
  type GeminiModelHealthStatus,
  type GeminiReleaseChannel,
  type GeminiRoute,
  type ModelOverloadState,
  type PlanGeminiRoutesOptions,
  type PoolState,
} from "./geminiCatalogTypes";

const LAST_KNOWN_GOOD_TTL_MS = 24 * 60 * 60 * 1000;

export type OverloadLookup = (poolId: string, model: string) => ModelOverloadState | undefined;

export function routesForGeminiModel(
  catalog: GeminiCatalogResult,
  model: GeminiCatalogModel,
  state: PoolState,
  now: number,
  getOverloadState: OverloadLookup,
): GeminiRoute[] {
  const overload = getOverloadState(catalog.pool.id, model.id);
  if (overload && overload.cooldownUntil > now) return [];

  const eligible = catalog.pool.keys.flatMap((key, keyIndex) => {
    if (!model.keyIds.includes(key.id)) return [];
    const cooldownUntil = state.cooldowns[routeKey(model.id, key.id)] ?? 0;
    if (cooldownUntil > now) return [];
    return [
      {
        model: model.id,
        apiKey: key.apiKey,
        keyId: key.id,
        keyIndex,
        keySlot: key.slot,
        keyOwner: key.owner,
      } satisfies GeminiRoute,
    ];
  });

  if (!overload) return eligible;
  if (overload.halfOpenInFlight) return [];
  return eligible.length > 0 ? [{ ...eligible[0], recoveryTrial: true }] : [];
}

export function earliestGeminiRetryAt(
  catalog: GeminiCatalogResult,
  modelId: string,
  state: PoolState,
  now: number,
  getOverloadState: OverloadLookup,
): number | undefined {
  const model = catalog.snapshot.models.find((entry) => entry.id === modelId);
  const overload = getOverloadState(catalog.pool.id, modelId);
  if (overload?.halfOpenInFlight) return undefined;
  const modelReadyAt = overload?.cooldownUntil ?? now;
  const candidates = (model?.keyIds ?? []).map((keyId) =>
    Math.max(modelReadyAt, state.cooldowns[routeKey(modelId, keyId)] ?? now),
  );
  return candidates.filter((until) => until > now).sort((a, b) => a - b)[0];
}

export function planGeminiRoutes(
  catalog: GeminiCatalogResult,
  options: PlanGeminiRoutesOptions,
  state: PoolState,
  now: number,
  getOverloadState: OverloadLookup,
): GeminiRoute[] {
  const manual =
    options.modelPreference && options.modelPreference !== "auto"
      ? options.modelPreference
      : undefined;

  if (manual) {
    const selected = catalog.snapshot.models.find((entry) => entry.id === manual);
    if (!selected) {
      throw new GeminiRoutingError(
        `Gemini model ${manual} is unavailable for the active key pool`,
        "GEMINI_MODEL_UNAVAILABLE",
        manual,
      );
    }
    if (selected.compatibility[options.workflow] === "incompatible") {
      throw new GeminiRoutingError(
        `Gemini model ${manual} is incompatible with ${options.workflow} translation`,
        "GEMINI_MODEL_INCOMPATIBLE",
        manual,
      );
    }
    const routes = routesForGeminiModel(catalog, selected, state, now, getOverloadState);
    if (routes.length === 0) {
      const nextRetryAt = earliestGeminiRetryAt(
        catalog,
        selected.id,
        state,
        now,
        getOverloadState,
      );
      const retryAfterMs = nextRetryAt ? Math.max(0, nextRetryAt - now) : undefined;
      const overload = getOverloadState(catalog.pool.id, selected.id);
      throw new GeminiRoutingError(
        `Gemini model ${manual} has no eligible key route right now`,
        overload && overload.cooldownUntil > now
          ? "GEMINI_MODEL_OVERLOADED"
          : nextRetryAt
            ? "GEMINI_ROUTE_COOLDOWN"
            : "GEMINI_ROUTE_UNAVAILABLE",
        manual,
        retryAfterMs,
        nextRetryAt,
      );
    }
    return routes;
  }

  const allowPaidTierAuto =
    typeof process !== "undefined" &&
    process.env?.SUPERK_ALLOW_PAID_TIER_AUTO === "1";
  const candidates = catalog.snapshot.models.filter((entry) => {
    if (entry.compatibility[options.workflow] === "incompatible") return false;
    if (!allowPaidTierAuto && PAID_ONLY_IMAGE_MODELS.has(entry.id)) return false;
    return options.allowPreview || entry.releaseChannel === "stable";
  });
  const lastKnownGood = state.lastKnownGood[options.workflow];
  const freshLastKnownGood =
    lastKnownGood && now - lastKnownGood.succeededAt <= LAST_KNOWN_GOOD_TTL_MS
      ? lastKnownGood.model
      : undefined;
  const latency = state.latency[options.workflow] ?? {};
  const releaseRank: Record<GeminiReleaseChannel, number> = {
    stable: 0,
    preview: 1,
    experimental: 2,
  };
  const compatibilityRank = (value: GeminiCompatibility) =>
    value === "compatible" ? 0 : value === "unverified" ? 1 : 2;

  candidates.sort((a, b) => {
    const lastKnownGoodDelta =
      Number(b.id === freshLastKnownGood) - Number(a.id === freshLastKnownGood);
    if (lastKnownGoodDelta !== 0) return lastKnownGoodDelta;

    const compatibilityDelta =
      compatibilityRank(a.compatibility[options.workflow]) -
      compatibilityRank(b.compatibility[options.workflow]);
    if (compatibilityDelta !== 0) return compatibilityDelta;

    const releaseDelta = releaseRank[a.releaseChannel] - releaseRank[b.releaseChannel];
    if (releaseDelta !== 0) return releaseDelta;

    const aLatency = latency[a.id]?.ewmaMs;
    const bLatency = latency[b.id]?.ewmaMs;
    if (aLatency !== undefined && bLatency !== undefined && aLatency !== bLatency) {
      return aLatency - bLatency;
    }
    if (aLatency !== undefined) return -1;
    if (bLatency !== undefined) return 1;

    const aPriority = FIXED_IMAGE_MODELS.indexOf(a.id as (typeof FIXED_IMAGE_MODELS)[number]);
    const bPriority = FIXED_IMAGE_MODELS.indexOf(b.id as (typeof FIXED_IMAGE_MODELS)[number]);
    if (aPriority !== bPriority) {
      const aRank = aPriority === -1 ? Number.MAX_SAFE_INTEGER : aPriority;
      const bRank = bPriority === -1 ? Number.MAX_SAFE_INTEGER : bPriority;
      return aRank - bRank;
    }
    return 0;
  });

  const routes = candidates.flatMap((entry) =>
    routesForGeminiModel(catalog, entry, state, now, getOverloadState),
  );
  // Preserve model ranking inside each ownership domain, while keeping the
  // user's entire route pool ahead of server-owned fallback credentials.
  routes.sort((a, b) =>
    Number(a.keyOwner === "server") - Number(b.keyOwner === "server"),
  );
  if (routes.length === 0) {
    const nextRetryAt = candidates
      .map((entry) => earliestGeminiRetryAt(catalog, entry.id, state, now, getOverloadState))
      .filter((value): value is number => typeof value === "number")
      .sort((a, b) => a - b)[0];
    throw new GeminiRoutingError(
      "No eligible Gemini route is available",
      nextRetryAt ? "GEMINI_ROUTE_COOLDOWN" : "GEMINI_ROUTE_UNAVAILABLE",
      undefined,
      nextRetryAt ? Math.max(0, nextRetryAt - now) : undefined,
      nextRetryAt,
    );
  }
  return routes;
}

export function computeGeminiModelHealth(
  catalog: GeminiCatalogResult,
  modelId: string,
  state: PoolState,
  now: number,
  getOverloadState: OverloadLookup,
): GeminiModelHealth {
  const model = catalog.snapshot.models.find((entry) => entry.id === modelId);
  const overload = getOverloadState(catalog.pool.id, modelId);
  const overloadActive = overload && overload.cooldownUntil > now;
  const recoveryInFlight = Boolean(
    overload && overload.cooldownUntil <= now && overload.halfOpenInFlight,
  );
  const keyIds = model?.keyIds ?? [];
  const cooldowns = keyIds
    .map((keyId) => state.cooldowns[routeKey(modelId, keyId)] ?? 0)
    .filter((until) => until > now);
  const cooldownKeys = cooldowns.length;
  const routeReadyCount = Math.max(0, keyIds.length - cooldownKeys);
  const nextRetryAt = overloadActive
    ? earliestGeminiRetryAt(catalog, modelId, state, now, getOverloadState)
    : cooldowns.sort((a, b) => a - b)[0];

  let status: GeminiModelHealthStatus = "ready";
  if (overloadActive) status = "high_demand";
  else if (recoveryInFlight || (overload && overload.cooldownUntil <= now)) {
    status = "recovery";
  } else if (keyIds.length > 0 && routeReadyCount === 0) status = "quota_cooldown";
  else if (cooldownKeys > 0) status = "partial_quota";

  return {
    status,
    cooldownKeys,
    overloadUntil: overloadActive ? overload.cooldownUntil : undefined,
    nextRetryAt,
    recoveryInFlight,
  };
}
