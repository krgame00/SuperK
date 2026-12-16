import {
  applyStateToSnapshot,
  emptyCompatibility,
  GeminiDiscoveryError,
  isTranslationGeminiModel,
  releaseChannelFor,
  type ActiveGeminiKeyPool,
  type GeminiCatalogModel,
  type GeminiCatalogSnapshot,
  type PoolState,
  type ProviderModel,
  type ProviderModelList,
} from "./geminiCatalogTypes";

const EMERGENCY_MODELS = ["gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];

export async function discoverGeminiModelsForKey(
  fetchImpl: typeof fetch,
  apiKey: string,
  signal?: AbortSignal,
): Promise<ProviderModel[]> {
  const models: ProviderModel[] = [];
  let pageToken: string | undefined;
  do {
    signal?.throwIfAborted();
    const url = new URL("https://generativelanguage.googleapis.com/v1beta/models");
    url.searchParams.set("pageSize", "1000");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    let response: Response;
    try {
      response = await fetchImpl(url.toString(), {
        method: "GET",
        headers: { "x-goog-api-key": apiKey },
        cache: "no-store",
        signal: signal ?? AbortSignal.timeout(10000),
      });
    } catch {
      signal?.throwIfAborted();
      throw new GeminiDiscoveryError("Gemini model discovery failed", "NETWORK");
    }
    signal?.throwIfAborted();
    if (!response.ok) {
      const code =
        response.status === 401 || response.status === 403
          ? "UNAUTHORIZED"
          : `HTTP_${response.status}`;
      throw new GeminiDiscoveryError(`Gemini model discovery failed (${response.status})`, code);
    }
    let body: ProviderModelList;
    try {
      body = (await response.json()) as ProviderModelList;
    } catch {
      signal?.throwIfAborted();
      throw new GeminiDiscoveryError("Gemini model discovery returned invalid JSON", "INVALID_JSON");
    }
    signal?.throwIfAborted();
    models.push(...(body.models ?? []));
    pageToken = body.nextPageToken;
  } while (pageToken);
  return models;
}

export async function discoverGeminiCatalogPool(input: {
  fetchImpl: typeof fetch;
  pool: ActiveGeminiKeyPool;
  state: PoolState;
  now: number;
  cacheTtlMs: number;
  signal?: AbortSignal;
}): Promise<GeminiCatalogSnapshot> {
  const { fetchImpl, pool, state, now, cacheTtlMs, signal } = input;
  const perKey = await Promise.all(
    pool.keys.map(async (credential) => {
      try {
        const models = await discoverGeminiModelsForKey(fetchImpl, credential.apiKey, signal);
        return { credential, models, valid: true as const };
      } catch (error) {
        signal?.throwIfAborted();
        const code = error instanceof GeminiDiscoveryError ? error.code : "DISCOVERY_FAILED";
        return { credential, models: [] as ProviderModel[], valid: false as const, code };
      }
    }),
  );
  signal?.throwIfAborted();

  if (!perKey.some((entry) => entry.valid)) {
    throw new GeminiDiscoveryError("No Gemini key could be discovered", "DISCOVERY_FAILED");
  }

  const union = new Map<string, GeminiCatalogModel>();
  for (const entry of perKey) {
    for (const providerModel of entry.models) {
      const id = providerModel.name?.replace(/^models\//, "");
      if (!id || !isTranslationGeminiModel(providerModel, id)) continue;
      const existing = union.get(id);
      if (existing) {
        if (!existing.keyIds.includes(entry.credential.id)) existing.keyIds.push(entry.credential.id);
        for (const method of providerModel.supportedGenerationMethods ?? []) {
          if (!existing.supportedGenerationMethods.includes(method)) {
            existing.supportedGenerationMethods.push(method);
          }
        }
        continue;
      }
      union.set(id, {
        id,
        displayName: providerModel.displayName || id,
        description: providerModel.description,
        releaseChannel: releaseChannelFor(providerModel, id),
        supportedGenerationMethods: [...(providerModel.supportedGenerationMethods ?? [])],
        keyIds: [entry.credential.id],
        availabilityCount: 1,
        totalKeys: pool.keys.length,
        compatibility: { ...(state.compatibility[id] ?? emptyCompatibility()) },
      });
    }
  }

  const models = [...union.values()].map((entry) => ({
    ...entry,
    keyIds: pool.keys.filter((key) => entry.keyIds.includes(key.id)).map((key) => key.id),
    availabilityCount: entry.keyIds.length,
    totalKeys: pool.keys.length,
  }));

  return applyStateToSnapshot(
    {
      poolId: pool.id,
      owner: pool.owner,
      models,
      keys: perKey.map((entry) => ({
        id: entry.credential.id,
        slot: entry.credential.slot,
        owner: entry.credential.owner,
        valid: entry.valid,
        modelCount: entry.models.filter((candidate) => {
          const id = candidate.name?.replace(/^models\//, "");
          return Boolean(id && isTranslationGeminiModel(candidate, id));
        }).length,
        ...(!entry.valid ? { errorCode: entry.code } : {}),
      })),
      source: "live",
      stale: false,
      discoveredAt: now,
      expiresAt: now + cacheTtlMs,
    },
    state,
  );
}

export function buildBootstrapGeminiCatalog(
  pool: ActiveGeminiKeyPool,
  state: PoolState,
  now: number,
): GeminiCatalogSnapshot {
  return applyStateToSnapshot(
    {
      poolId: pool.id,
      owner: pool.owner,
      models: EMERGENCY_MODELS.map((id) => ({
        id,
        displayName: id,
        releaseChannel: "stable" as const,
        supportedGenerationMethods: ["generateContent"],
        keyIds: pool.keys.map((key) => key.id),
        availabilityCount: pool.keys.length,
        totalKeys: pool.keys.length,
        compatibility: { ...(state.compatibility[id] ?? emptyCompatibility()) },
      })),
      keys: pool.keys.map((key) => ({
        id: key.id,
        slot: key.slot,
        owner: key.owner,
        valid: false,
        modelCount: 0,
        errorCode: "DISCOVERY_FAILED",
      })),
      source: "bootstrap",
      stale: true,
      discoveredAt: now,
      expiresAt: now,
    },
    state,
  );
}
