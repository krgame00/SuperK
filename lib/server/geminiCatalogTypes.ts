import { createHash } from "node:crypto";

export type GeminiWorkflow = "text" | "image";
export type GeminiCompatibility = "unverified" | "compatible" | "incompatible";
export type GeminiReleaseChannel = "stable" | "preview" | "experimental";
export type GeminiCatalogSource = "live" | "cache" | "bootstrap";
export type GeminiKeyPoolOwner = "user" | "server";
export type GeminiEffectivePoolOwner = GeminiKeyPoolOwner | "mixed";

export interface GeminiKeyCredential {
  id: string;
  slot: number;
  apiKey: string;
  owner: GeminiKeyPoolOwner;
}

export interface ActiveGeminiKeyPool {
  id: string;
  owner: GeminiEffectivePoolOwner;
  keys: GeminiKeyCredential[];
}

export interface GeminiCatalogKeyStatus {
  id: string;
  slot: number;
  owner: GeminiKeyPoolOwner;
  valid: boolean;
  modelCount: number;
  errorCode?: string;
}

export interface GeminiCatalogModel {
  id: string;
  displayName: string;
  description?: string;
  releaseChannel: GeminiReleaseChannel;
  supportedGenerationMethods: string[];
  keyIds: string[];
  availabilityCount: number;
  totalKeys: number;
  compatibility: Record<GeminiWorkflow, GeminiCompatibility>;
}

export interface GeminiCatalogSnapshot {
  poolId: string;
  owner: GeminiEffectivePoolOwner;
  models: GeminiCatalogModel[];
  keys: GeminiCatalogKeyStatus[];
  source: GeminiCatalogSource;
  stale: boolean;
  discoveredAt: number;
  expiresAt: number;
}

export interface GeminiCatalogResult {
  pool: ActiveGeminiKeyPool;
  snapshot: GeminiCatalogSnapshot;
}

export interface GeminiRoute {
  model: string;
  apiKey: string;
  keyId: string;
  keyIndex: number;
  keySlot: number;
  keyOwner?: GeminiKeyPoolOwner;
  recoveryTrial?: boolean;
}

export interface PlanGeminiRoutesOptions {
  workflow: GeminiWorkflow;
  modelPreference?: string;
  allowPreview?: boolean;
}

export type GeminiModelHealthStatus =
  | "ready"
  | "partial_quota"
  | "quota_cooldown"
  | "high_demand"
  | "recovery";

export interface GeminiModelHealth {
  status: GeminiModelHealthStatus;
  cooldownKeys: number;
  overloadUntil?: number;
  nextRetryAt?: number;
  recoveryInFlight: boolean;
}

export type GeminiRouteFailureKind =
  | "quota"
  | "overload"
  | "capability"
  | "transient";

export interface GeminiRouteOutcome {
  workflow: GeminiWorkflow;
  model: string;
  keyId: string;
  elapsedMs?: number;
}

export interface GeminiRouteFailure extends GeminiRouteOutcome {
  kind: GeminiRouteFailureKind;
  retryAfterMs?: number;
}

export type GeminiRoutingErrorCode =
  | "GEMINI_API_KEY_MISSING"
  | "GEMINI_MODEL_UNAVAILABLE"
  | "GEMINI_MODEL_INCOMPATIBLE"
  | "GEMINI_ROUTE_UNAVAILABLE"
  | "GEMINI_ROUTE_COOLDOWN"
  | "GEMINI_MODEL_OVERLOADED";

export class GeminiRoutingError extends Error {
  readonly code: GeminiRoutingErrorCode;
  readonly model?: string;
  readonly retryAfterMs?: number;
  readonly nextRetryAt?: number;

  constructor(
    message: string,
    code: GeminiRoutingErrorCode,
    model?: string,
    retryAfterMs?: number,
    nextRetryAt?: number,
  ) {
    super(message);
    this.name = "GeminiRoutingError";
    this.code = code;
    this.model = model;
    this.retryAfterMs = retryAfterMs;
    this.nextRetryAt = nextRetryAt;
  }
}

export class GeminiDiscoveryError extends Error {
  readonly code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = "GeminiDiscoveryError";
    this.code = code;
  }
}

export interface ProviderModel {
  name?: string;
  displayName?: string;
  description?: string;
  supportedGenerationMethods?: string[];
}

export interface ProviderModelList {
  models?: ProviderModel[];
  nextPageToken?: string;
}

export interface ModelState {
  text: GeminiCompatibility;
  image: GeminiCompatibility;
}

export interface LastKnownGoodState {
  model: string;
  succeededAt: number;
}

export interface ModelLatencyState {
  ewmaMs: number;
  samples: number;
  updatedAt: number;
}

export interface PoolState {
  catalog?: GeminiCatalogSnapshot;
  compatibility: Record<string, ModelState>;
  lastKnownGood: Partial<Record<GeminiWorkflow, LastKnownGoodState>>;
  latency: Partial<Record<GeminiWorkflow, Record<string, ModelLatencyState>>>;
  cooldowns: Record<string, number>;
}

export interface ModelOverloadState {
  cooldownUntil: number;
  halfOpenInFlight: boolean;
}

export interface PersistedPoolState extends Omit<PoolState, "lastKnownGood"> {
  lastKnownGood?: Partial<Record<GeminiWorkflow, string | LastKnownGoodState>>;
}

export interface PersistedState {
  version: 1 | 2;
  pools: Record<string, PersistedPoolState>;
}

function fingerprint(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 12);
}

export function getGeminiKeyLimit(): number {
  const parsed = Number(process.env.SUPERK_GEMINI_MAX_KEYS ?? "10");
  if (!Number.isFinite(parsed)) return 10;
  return Math.min(50, Math.max(1, Math.floor(parsed)));
}

export function splitGeminiApiKeys(
  raw?: string | null,
  limit = getGeminiKeyLimit(),
): string[] {
  if (!raw) return [];
  return [...new Set(raw.split(/[\s,;]+/).map((value) => value.trim()).filter(Boolean))]
    .slice(0, limit);
}

export interface OrderedGeminiKeyPool {
  userKeys: string[];
  serverKeys: string[];
  apiKeys: string[];
  rotationLength: number;
}

export function buildOrderedGeminiKeyPool(
  userApiKeyRaw?: string | null,
  serverApiKeyRaw?: string | null,
  limit = getGeminiKeyLimit(),
): OrderedGeminiKeyPool {
  const userKeys = splitGeminiApiKeys(userApiKeyRaw, limit);
  const serverKeys = splitGeminiApiKeys(serverApiKeyRaw, limit);
  const apiKeys = [...new Set([...userKeys, ...serverKeys])].slice(0, limit);
  const rotationLength = userKeys.length > 0 ? userKeys.length : apiKeys.length;
  return { userKeys, serverKeys, apiKeys, rotationLength };
}

export function resolveActiveGeminiKeyPool(
  userApiKeyRaw?: string | null,
  serverApiKeyRaw?: string | null,
): ActiveGeminiKeyPool {
  const limit = getGeminiKeyLimit();
  const userKeys = splitGeminiApiKeys(userApiKeyRaw, limit);
  const serverKeys = splitGeminiApiKeys(serverApiKeyRaw, limit);

  const seen = new Set<string>();
  const ownedKeys: Array<{ apiKey: string; owner: GeminiKeyPoolOwner }> = [];
  for (const [owner, values] of [
    ["user", userKeys] as const,
    ["server", serverKeys] as const,
  ]) {
    for (const apiKey of values) {
      if (seen.has(apiKey) || ownedKeys.length >= limit) continue;
      seen.add(apiKey);
      ownedKeys.push({ apiKey, owner });
    }
  }

  const keys = ownedKeys.map(({ apiKey, owner }, index) => ({
    apiKey,
    owner,
    slot: index + 1,
    id: `key-${fingerprint(apiKey)}`,
  }));
  const owner: GeminiEffectivePoolOwner =
    keys.some((key) => key.owner === "user") && keys.some((key) => key.owner === "server")
      ? "mixed"
      : keys[0]?.owner ?? "server";
  const poolHash = fingerprint(
    keys.map((key) => `${key.owner}:${key.id}`).join("|"),
  );
  return { id: `${owner}-${poolHash}`, owner, keys };
}

export function isTranslationGeminiModel(model: ProviderModel, id: string): boolean {
  return id.startsWith("gemini-") && model.supportedGenerationMethods?.includes("generateContent") === true;
}

export function releaseChannelFor(model: ProviderModel, id: string): GeminiReleaseChannel {
  const text = `${id} ${model.displayName ?? ""} ${model.description ?? ""}`.toLowerCase();
  if (text.includes("experimental") || /(^|[-_\s])exp(?:erimental)?([-_\s]|$)/.test(text)) {
    return "experimental";
  }
  if (text.includes("preview") || text.includes("latest")) return "preview";
  return "stable";
}

export function emptyCompatibility(): ModelState {
  return { text: "unverified", image: "unverified" };
}

export function routeKey(model: string, keyId: string): string {
  return `${model}::${keyId}`;
}

export function applyStateToSnapshot(
  snapshot: GeminiCatalogSnapshot,
  state: PoolState,
): GeminiCatalogSnapshot {
  snapshot.models = snapshot.models.filter(
    (entry) =>
      entry.id.startsWith("gemini-") &&
      entry.supportedGenerationMethods.includes("generateContent"),
  );
  for (const entry of snapshot.models) {
    entry.compatibility = {
      ...(state.compatibility[entry.id] ?? entry.compatibility ?? emptyCompatibility()),
    };
    entry.availabilityCount = entry.keyIds.length;
    entry.totalKeys = snapshot.keys.length || entry.totalKeys;
  }
  return snapshot;
}
