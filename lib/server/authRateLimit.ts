const MAX_TRACKED_CLIENTS = 1024;
const DEFAULT_WINDOW_MS = 5 * 60 * 1000;
const DEFAULT_MAX_FAILURES = 20;

interface FailureWindow {
  timestamps: number[];
}

const failureWindows = new Map<string, FailureWindow>();

export function extractRateLimitClientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 128);
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 128);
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
  const key = extractRateLimitClientKey(request);
  const entry = failureWindows.get(key);
  if (!entry) return { limited: false, retryAfterSec: 0 };

  const recent = pruneWindow(entry.timestamps, now - windowMs);
  if (recent.length === 0) {
    failureWindows.delete(key);
    return { limited: false, retryAfterSec: 0 };
  }
  entry.timestamps = recent;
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
  const key = extractRateLimitClientKey(request);
  const existing = failureWindows.get(key);
  const recent = existing ? pruneWindow(existing.timestamps, now - windowMs) : [];
  recent.push(now);
  failureWindows.delete(key);
  failureWindows.set(key, { timestamps: recent });

  while (failureWindows.size > MAX_TRACKED_CLIENTS) {
    const oldestKey = failureWindows.keys().next().value;
    if (oldestKey === undefined) break;
    failureWindows.delete(oldestKey);
  }
}

export function clearCloudAuthFailures(request: Request): void {
  failureWindows.delete(extractRateLimitClientKey(request));
}

export function _resetCloudAuthRateLimiterForTest(): void {
  failureWindows.clear();
}
