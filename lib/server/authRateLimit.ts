import { getServerEphemeralStore } from "@/lib/server/ephemeralStore";

const MAX_TRACKED_CLIENTS = 1024;
const DEFAULT_WINDOW_MS = 5 * 60 * 1000;
const DEFAULT_MAX_FAILURES = 20;
const RATE_LIMIT_KEY_PREFIX = "auth:rl:";

interface FailureWindow {
  timestamps: number[];
}

export function extractRateLimitClientKey(request: Request): string {
  // Prefer edge-injected headers that clients cannot freely spoof when behind Vercel/Cloudflare.
  const vercelIp = request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  if (vercelIp) return vercelIp.slice(0, 128);
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp.slice(0, 128);
  // Trust x-real-ip only when explicitly deployed behind a reverse proxy that strips client-sent values (BL-F05).
  if (typeof process !== "undefined" && process.env.SUPERK_TRUST_PROXY_HEADERS === "1") {
    const realIp = request.headers.get("x-real-ip")?.trim();
    if (realIp) return realIp.slice(0, 128);
  }
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    // Use rightmost hop appended by the trusted reverse proxy rather than leftmost client-spoofed entry.
    const parts = forwarded.split(",").map((p) => p.trim()).filter(Boolean);
    const rightmost = parts[parts.length - 1];
    if (rightmost) return rightmost.slice(0, 128);
  }
  return "unknown";
}

function pruneWindow(timestamps: number[], cutoff: number): number[] {
  let start = 0;
  while (start < timestamps.length && timestamps[start] <= cutoff) {
    start += 1;
  }
  return start > 0 ? timestamps.slice(start) : timestamps;
}

export function isCloudAuthRateLimited(
  request: Request,
  options: { now?: number; windowMs?: number; maxFailures?: number } = {},
): { limited: boolean; retryAfterSec: number } {
  const now = options.now ?? Date.now();
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  const maxFailures = options.maxFailures ?? DEFAULT_MAX_FAILURES;
  const store = getServerEphemeralStore();
  const storeKey = `${RATE_LIMIT_KEY_PREFIX}${extractRateLimitClientKey(request)}`;
  const entry = store.get<FailureWindow>(storeKey, now);
  if (!entry) return { limited: false, retryAfterSec: 0 };

  const recent = pruneWindow(entry.timestamps, now - windowMs);
  if (recent.length === 0) {
    store.delete(storeKey);
    return { limited: false, retryAfterSec: 0 };
  }
  if (recent.length !== entry.timestamps.length) {
    store.set(storeKey, { timestamps: recent }, windowMs, now);
  }
  if (recent.length >= maxFailures) {
    const retryAfterMs = Math.max(1000, recent[0] + windowMs - now);
    return { limited: true, retryAfterSec: Math.ceil(retryAfterMs / 1000) };
  }
  return { limited: false, retryAfterSec: 0 };
}

export function recordCloudAuthFailure(
  request: Request,
  options: { now?: number; windowMs?: number } = {},
): void {
  const now = options.now ?? Date.now();
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  const store = getServerEphemeralStore();
  const storeKey = `${RATE_LIMIT_KEY_PREFIX}${extractRateLimitClientKey(request)}`;
  const existing = store.get<FailureWindow>(storeKey, now);
  const recent = existing ? pruneWindow(existing.timestamps, now - windowMs) : [];
  recent.push(now);
  store.set(storeKey, { timestamps: recent }, windowMs, now);

  const entries = store.entries<FailureWindow>(RATE_LIMIT_KEY_PREFIX, now);
  let overflow = entries.length - MAX_TRACKED_CLIENTS;
  for (let i = 0; i < entries.length && overflow > 0; i += 1) {
    if (entries[i][0] === storeKey) continue;
    store.delete(entries[i][0]);
    overflow -= 1;
  }
}

export function clearCloudAuthFailures(request: Request): void {
  getServerEphemeralStore().delete(`${RATE_LIMIT_KEY_PREFIX}${extractRateLimitClientKey(request)}`);
}

export function _resetCloudAuthRateLimiterForTest(): void {
  getServerEphemeralStore().clear(RATE_LIMIT_KEY_PREFIX);
}
