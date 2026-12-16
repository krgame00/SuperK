import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  applyStateToSnapshot,
  emptyCompatibility,
  GeminiDiscoveryError,
  GeminiRoutingError,
  releaseChannelFor,
  resolveActiveGeminiKeyPool,
  routeKey,
  type GeminiCatalogModel,
  type GeminiCatalogResult,
  type GeminiCatalogSnapshot,
  type GeminiModelHealth,
  type GeminiRoute,
  type GeminiRouteFailure,
  type GeminiRouteOutcome,
  type GeminiWorkflow,
  type LastKnownGoodState,
  type ModelOverloadState,
  type PersistedState,
  type PlanGeminiRoutesOptions,
  type PoolState,
} from "./geminiCatalogTypes";
import {
  buildBootstrapGeminiCatalog,
  discoverGeminiCatalogPool,
  discoverGeminiModelsForKey,
} from "./geminiCatalogDiscovery";
import {
  computeGeminiModelHealth,
  planGeminiRoutes,
} from "./geminiCatalogRouting";

export {
  GeminiDiscoveryError,
  GeminiRoutingError,
  getGeminiKeyLimit,
  resolveActiveGeminiKeyPool,
  splitGeminiApiKeys,
  type ActiveGeminiKeyPool,
  type GeminiCatalogKeyStatus,
  type GeminiCatalogModel,
  type GeminiCatalogResult,
  type GeminiCatalogSnapshot,
  type GeminiCatalogSource,
  type GeminiCompatibility,
  type GeminiEffectivePoolOwner,
  type GeminiKeyCredential,
  type GeminiKeyPoolOwner,
  type GeminiModelHealth,
  type GeminiModelHealthStatus,
  type GeminiReleaseChannel,
  type GeminiRoute,
  type GeminiRouteFailure,
  type GeminiRouteFailureKind,
  type GeminiRouteOutcome,
  type GeminiRoutingErrorCode,
  type GeminiWorkflow,
  type PlanGeminiRoutesOptions,
} from "./geminiCatalogTypes";

interface ManagerOptions {
  fetchImpl?: typeof fetch;
  now?: () => number;
  persistPath?: string | null;
  cacheTtlMs?: number;
}

const DEFAULT_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const DEFAULT_ROUTE_COOLDOWN_MS = 60_000;
const MAX_ROUTE_COOLDOWN_MS = 30 * 60_000;
const MODEL_OVERLOAD_COOLDOWN_MS = 30_000;
const LATENCY_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const LATENCY_EWMA_ALPHA = 0.35;

function cloneSnapshot(snapshot: GeminiCatalogSnapshot): GeminiCatalogSnapshot {
  return structuredClone(snapshot);
}

export class GeminiCatalogManager {
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly persistPath: string | null;
  private readonly cacheTtlMs: number;
  private readonly states = new Map<string, PoolState>();
  private readonly overloads = new Map<string, Record<string, ModelOverloadState>>();
  private loadPromise?: Promise<void>;
  private persistenceQueue: Promise<void> = Promise.resolve();

  constructor(options: ManagerOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.now = options.now ?? Date.now;
    this.persistPath =
      options.persistPath === undefined
        ? process.env.SUPERK_GEMINI_STATE_FILE || join(tmpdir(), "superk-gemini-state.json")
        : options.persistPath;
    this.cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
  }

  async validateKey(apiKey: string, signal?: AbortSignal): Promise<{ valid: true; modelCount: number }> {
    const models = await discoverGeminiModelsForKey(this.fetchImpl, apiKey, signal);
    const modelCount = models.filter((candidate) =>
      candidate.supportedGenerationMethods?.includes("generateContent"),
    ).length;
    if (modelCount === 0) {
      throw new GeminiDiscoveryError(
        "Gemini API key exposes no generateContent model",
        "NO_GENERATE_CONTENT_MODEL",
      );
    }
    return { valid: true, modelCount };
  }

  async getCatalog(input: {
    userApiKeyRaw?: string | null;
    serverApiKeyRaw?: string | null;
    force?: boolean;
    signal?: AbortSignal;
  }): Promise<GeminiCatalogResult> {
    input.signal?.throwIfAborted();
    await this.ensureLoaded();
    input.signal?.throwIfAborted();
    const pool = resolveActiveGeminiKeyPool(input.userApiKeyRaw, input.serverApiKeyRaw);
    if (pool.keys.length === 0) {
      throw new GeminiRoutingError("Gemini API Key is required", "GEMINI_API_KEY_MISSING");
    }

    const state = this.getState(pool.id);
    const current = state.catalog;
    if (!input.force && current && current.expiresAt > this.now()) {
      const snapshot = applyStateToSnapshot(
        { ...cloneSnapshot(current), source: "cache", stale: false },
        state,
      );
      return { pool, snapshot };
    }

    try {
      const snapshot = await discoverGeminiCatalogPool({
        fetchImpl: this.fetchImpl,
        pool,
        state,
        now: this.now(),
        cacheTtlMs: this.cacheTtlMs,
        signal: input.signal,
      });
      input.signal?.throwIfAborted();
      state.catalog = cloneSnapshot(snapshot);
      await this.persist();
      input.signal?.throwIfAborted();
      return { pool, snapshot };
    } catch {
      input.signal?.throwIfAborted();
      if (current) {
        const snapshot = applyStateToSnapshot(
          { ...cloneSnapshot(current), source: "cache", stale: true },
          state,
        );
        return { pool, snapshot };
      }
      const snapshot = buildBootstrapGeminiCatalog(pool, state, this.now());
      return { pool, snapshot };
    }
  }

  planRoutes(catalog: GeminiCatalogResult, options: PlanGeminiRoutesOptions): GeminiRoute[] {
    const state = this.getState(catalog.pool.id);
    this.dropExpiredCooldowns(state);
    return planGeminiRoutes(
      catalog,
      options,
      state,
      this.now(),
      (poolId, model) => this.getOverloadState(poolId, model),
    );
  }

  claimRecoveryTrial(poolId: string, model: string): boolean {
    const overload = this.getOverloadState(poolId, model);
    if (!overload || overload.cooldownUntil > this.now()) return false;
    if (overload.halfOpenInFlight) return false;
    overload.halfOpenInFlight = true;
    return true;
  }

  releaseRecoveryTrial(poolId: string, model: string): void {
    const overload = this.getOverloadState(poolId, model);
    if (overload) overload.halfOpenInFlight = false;
  }

  async recordSuccess(catalog: GeminiCatalogResult, outcome: GeminiRouteOutcome): Promise<void> {
    await this.ensureLoaded();
    const state = this.getState(catalog.pool.id);
    const compatibility = state.compatibility[outcome.model] ?? emptyCompatibility();
    compatibility[outcome.workflow] = "compatible";
    state.compatibility[outcome.model] = compatibility;
    state.lastKnownGood[outcome.workflow] = {
      model: outcome.model,
      succeededAt: this.now(),
    };
    if (typeof outcome.elapsedMs === "number" && outcome.elapsedMs >= 0) {
      const workflowLatency = state.latency[outcome.workflow] ?? {};
      const current = workflowLatency[outcome.model];
      workflowLatency[outcome.model] = {
        ewmaMs: current
          ? LATENCY_EWMA_ALPHA * outcome.elapsedMs +
            (1 - LATENCY_EWMA_ALPHA) * current.ewmaMs
          : outcome.elapsedMs,
        samples: (current?.samples ?? 0) + 1,
        updatedAt: this.now(),
      };
      state.latency[outcome.workflow] = workflowLatency;
    }
    delete state.cooldowns[routeKey(outcome.model, outcome.keyId)];
    this.clearModelOverload(catalog.pool.id, outcome.model);
    applyStateToSnapshot(catalog.snapshot, state);
    if (state.catalog) applyStateToSnapshot(state.catalog, state);
    await this.persist();
  }

  async recordFailure(catalog: GeminiCatalogResult, failure: GeminiRouteFailure): Promise<void> {
    await this.ensureLoaded();
    const state = this.getState(catalog.pool.id);
    if (failure.kind === "quota") {
      const duration = Math.min(
        Math.max(failure.retryAfterMs ?? DEFAULT_ROUTE_COOLDOWN_MS, 1_000),
        MAX_ROUTE_COOLDOWN_MS,
      );
      const key = routeKey(failure.model, failure.keyId);
      state.cooldowns[key] = Math.max(state.cooldowns[key] ?? 0, this.now() + duration);
      this.releaseRecoveryTrial(catalog.pool.id, failure.model);
    } else if (failure.kind === "overload") {
      this.setModelOverload(catalog.pool.id, failure.model);
    } else if (failure.kind === "capability") {
      const compatibility = state.compatibility[failure.model] ?? emptyCompatibility();
      compatibility[failure.workflow] = "incompatible";
      state.compatibility[failure.model] = compatibility;
      if (state.lastKnownGood[failure.workflow]?.model === failure.model) {
        delete state.lastKnownGood[failure.workflow];
      }
      this.releaseRecoveryTrial(catalog.pool.id, failure.model);
    } else {
      this.releaseRecoveryTrial(catalog.pool.id, failure.model);
    }
    applyStateToSnapshot(catalog.snapshot, state);
    if (state.catalog) applyStateToSnapshot(state.catalog, state);
    await this.persist();
  }

  registerCustomModel(catalog: GeminiCatalogResult, modelId: string): GeminiCatalogModel {
    const id = modelId.trim().replace(/^models\//, "");
    if (!id) throw new GeminiRoutingError("Custom Gemini model ID is empty", "GEMINI_MODEL_UNAVAILABLE");
    const existing = catalog.snapshot.models.find((entry) => entry.id === id);
    if (existing) return existing;
    const state = this.getState(catalog.pool.id);
    const entry: GeminiCatalogModel = {
      id,
      displayName: id,
      releaseChannel: releaseChannelFor({}, id),
      supportedGenerationMethods: ["generateContent"],
      keyIds: catalog.pool.keys.map((key) => key.id),
      availabilityCount: catalog.pool.keys.length,
      totalKeys: catalog.pool.keys.length,
      compatibility: { ...(state.compatibility[id] ?? emptyCompatibility()) },
    };
    catalog.snapshot.models.push(entry);
    return entry;
  }

  invalidateCatalog(poolId: string): void {
    const state = this.states.get(poolId);
    if (state?.catalog) state.catalog.expiresAt = 0;
  }

  getRouteCooldownUntil(poolId: string, model: string, keyId: string): number | undefined {
    const state = this.getState(poolId);
    const until = state.cooldowns[routeKey(model, keyId)];
    return until && until > this.now() ? until : undefined;
  }

  getModelHealth(catalog: GeminiCatalogResult, modelId: string): GeminiModelHealth {
    const state = this.getState(catalog.pool.id);
    return computeGeminiModelHealth(
      catalog,
      modelId,
      state,
      this.now(),
      (poolId, model) => this.getOverloadState(poolId, model),
    );
  }

  private getState(poolId: string): PoolState {
    let state = this.states.get(poolId);
    if (!state) {
      state = {
        compatibility: {},
        lastKnownGood: {},
        latency: {},
        cooldowns: {},
      };
      this.states.set(poolId, state);
    }
    state.latency ??= {};
    return state;
  }

  private getOverloadState(
    poolId: string,
    model: string,
  ): ModelOverloadState | undefined {
    return this.overloads.get(poolId)?.[model];
  }

  private setModelOverload(poolId: string, model: string): void {
    const byModel = this.overloads.get(poolId) ?? {};
    byModel[model] = {
      cooldownUntil: this.now() + MODEL_OVERLOAD_COOLDOWN_MS,
      halfOpenInFlight: false,
    };
    this.overloads.set(poolId, byModel);
  }

  private clearModelOverload(poolId: string, model: string): void {
    const byModel = this.overloads.get(poolId);
    if (!byModel) return;
    delete byModel[model];
    if (Object.keys(byModel).length === 0) this.overloads.delete(poolId);
  }

  private dropExpiredCooldowns(state: PoolState): void {
    const now = this.now();
    for (const [key, expiry] of Object.entries(state.cooldowns)) {
      if (expiry <= now) delete state.cooldowns[key];
    }
  }

  private dropStaleLatency(state: PoolState): void {
    const now = this.now();
    for (const workflow of ["text", "image"] as const) {
      const values = state.latency[workflow];
      if (!values) continue;
      for (const [model, sample] of Object.entries(values)) {
        if (now - sample.updatedAt > LATENCY_TTL_MS) delete values[model];
      }
    }
  }

  private normalizePersistedState(raw: PoolState): PoolState {
    const rawLastKnownGood =
      (
        raw as unknown as {
          lastKnownGood?: Partial<Record<GeminiWorkflow, string | LastKnownGoodState>>;
        }
      ).lastKnownGood ?? {};
    const lastKnownGood: Partial<Record<GeminiWorkflow, LastKnownGoodState>> = {};
    for (const workflow of ["text", "image"] as const) {
      const value = rawLastKnownGood[workflow];
      if (typeof value === "string") {
        lastKnownGood[workflow] = { model: value, succeededAt: 0 };
      } else if (
        value &&
        typeof value.model === "string" &&
        typeof value.succeededAt === "number"
      ) {
        lastKnownGood[workflow] = value;
      }
    }
    return {
      catalog: raw.catalog,
      compatibility: raw.compatibility ?? {},
      lastKnownGood,
      latency: raw.latency ?? {},
      cooldowns: raw.cooldowns ?? {},
    };
  }

  private ensureLoaded(): Promise<void> {
    this.loadPromise ??= (async () => {
      if (!this.persistPath) return;
      try {
        const parsed = JSON.parse(await readFile(this.persistPath, "utf8")) as PersistedState;
        if ((parsed.version !== 1 && parsed.version !== 2) || !parsed.pools) return;
        for (const [poolId, rawState] of Object.entries(parsed.pools)) {
          const state = this.normalizePersistedState(rawState);
          this.dropExpiredCooldowns(state);
          this.dropStaleLatency(state);
          this.states.set(poolId, state);
        }
      } catch {
        // Missing/corrupt local cache is recoverable through live discovery.
      }
    })();
    return this.loadPromise;
  }

  private persist(): Promise<void> {
    const persistPath = this.persistPath;
    if (!persistPath) return Promise.resolve();
    this.persistenceQueue = this.persistenceQueue.then(async () => {
      try {
        const pools = Object.fromEntries(
          [...this.states.entries()].map(([poolId, state]) => {
            this.dropExpiredCooldowns(state);
            this.dropStaleLatency(state);
            return [poolId, state];
          }),
        );
        const payload: PersistedState = { version: 2, pools };
        await mkdir(dirname(persistPath), { recursive: true });
        await writeFile(persistPath, JSON.stringify(payload), "utf8");
      } catch {
        // Cache writes are advisory. Never expose paths or provider credentials.
        console.warn("GEMINI_STATE_PERSIST_FAILED: Gemini routing state remains in memory");
      }
    });
    return this.persistenceQueue;
  }
}

export const geminiCatalogManager = new GeminiCatalogManager();
