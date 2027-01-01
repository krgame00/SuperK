import { NextResponse } from "next/server";
import { getServerEphemeralStore } from "@/lib/server/ephemeralStore";
import { extractRateLimitClientKey } from "@/lib/server/authRateLimit";

const AI_RATE_LIMIT_PREFIX = "ai:rl:";
const MAX_TRACKED_BUCKETS = 2048;
const DEFAULT_WINDOW_MS = 60_000;

const ROUTE_DEFAULT_LIMITS: Record<string, number> = {
  translate: 60,
  "translation-review": 60,
  "story-summary": 20,
  "mask-review": 30,
  "translate-models": 30,
  "local-models": 30,
  "validate-key": 30,
};

interface RateLimitBucket {
  timestamps: number[];
}

export interface AiRateLimitOptions {
  maxRequests?: number;
  windowMs?: number;
  now?: number;
  /** Enforce even when NODE_ENV === "test" (used by dedicated rate-limit tests). */
  forceInTest?: boolean;
}

function resolveEnvPositiveInt(name: string): number | undefined {
  const raw = typeof process !== "undefined" ? process.env[name]?.trim() : undefined;
  if (!raw) return undefined;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function pruneOldTimestamps(timestamps: number[], cutoff: number): number[] {
  let start = 0;
  while (start < timestamps.length && timestamps[start] <= cutoff) {
    start += 1;
  }
  return start > 0 ? timestamps.slice(start) : timestamps;
}

/**
 * Per-route application-level sliding-window rate limiter backed by the
 * pluggable ServerEphemeralStore (ML-F01).
 * Returns a 429 NextResponse when exceeded, or null when permitted.
 */
export function checkAiRouteRateLimit(
  request: Request,
  routeKey: string,
  options: AiRateLimitOptions = {},
): Response | null {
  if (
    typeof process !== "undefined" &&
    process.env.NODE_ENV === "test" &&
    !options.forceInTest
  ) {
    return null;
  }

  const now = options.now ?? Date.now();
  const windowMs =
    options.windowMs ??
    resolveEnvPositiveInt("SUPERK_AI_RATE_LIMIT_WINDOW_MS") ??
    DEFAULT_WINDOW_MS;
  const maxRequests =
    options.maxRequests ??
    resolveEnvPositiveInt("SUPERK_AI_RATE_LIMIT_MAX") ??
    ROUTE_DEFAULT_LIMITS[routeKey] ??
    60;

  const clientKey = extractRateLimitClientKey(request);
  const store = getServerEphemeralStore();
  const storeKey = `${AI_RATE_LIMIT_PREFIX}${routeKey}:${clientKey}`;
  const existing = store.get<RateLimitBucket>(storeKey, now);
  const recent = existing ? pruneOldTimestamps(existing.timestamps, now - windowMs) : [];

  if (recent.length >= maxRequests) {
    const retryAfterMs = Math.max(1_000, recent[0] + windowMs - now);
    const retryAfterSec = Math.ceil(retryAfterMs / 1_000);
    return NextResponse.json(
      {
        error: "Too many AI requests. Please retry shortly.",
        code: "RATE_LIMITED",
        retryable: true,
        retryAfterMs,
      },
      {
        status: 429,
        headers: {
          "retry-after": String(retryAfterSec),
          "cache-control": "no-store",
        },
      },
    );
  }

  recent.push(now);
  store.set(storeKey, { timestamps: recent }, windowMs, now);

  const entries = store.entries<RateLimitBucket>(AI_RATE_LIMIT_PREFIX, now);
  let overflow = entries.length - MAX_TRACKED_BUCKETS;
  for (let i = 0; i < entries.length && overflow > 0; i += 1) {
    if (entries[i][0] === storeKey) continue;
    store.delete(entries[i][0]);
    overflow -= 1;
  }

  return null;
}

export function _resetAiRateLimiterForTest(): void {
  getServerEphemeralStore().clear(AI_RATE_LIMIT_PREFIX);
}
