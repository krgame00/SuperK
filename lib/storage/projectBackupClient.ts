import { exportPortableProjectBundle, importPortableProjectBundle, type LoadedProjectSession } from "../projectStore";

const AUTO_BACKUP_MIN_INTERVAL_MS = 30_000;
const AUTO_BACKUP_FAILURE_BACKOFF_MS = 5 * 60_000;
// Base64 expands raw bytes by ~1.33x; 6 MB raw stays under Next.js's 10 MB body cap
// and prevents WebView2 V8 heap OOM on multi-hundred-MB / 1 GB+ manga volumes.
export const MAX_AUTO_BACKUP_RAW_BYTES = 6 * 1024 * 1024;

export type AutoBackupSkipReason = "too-large" | "http-error" | "network-error" | null;

let backupInFlight = false;
let nextAllowedBackupAt = 0;
let lastAutoBackupSkipReason: AutoBackupSkipReason = null;

/** Test helper to reset module-level throttle/backoff state. */
export function resetRollingProjectBackupState(): void {
  backupInFlight = false;
  nextAllowedBackupAt = 0;
  lastAutoBackupSkipReason = null;
}

/** Returns the reason the most recent rolling auto-backup was skipped or failed. */
export function getLastAutoBackupSkipReason(): AutoBackupSkipReason {
  return lastAutoBackupSkipReason;
}

/**
 * Triggers a best-effort, non-blocking rolling backup to `/api/system/project-backup`.
 * Bounded by `MAX_AUTO_BACKUP_RAW_BYTES` and backed off on failure so large books
 * never loop base64 JSON serialization and OOM-crash the browser tab.
 */
export async function pushRollingProjectBackup(force = false): Promise<boolean> {
  if (typeof window === "undefined" || typeof fetch !== "function") return false;
  if (!force && typeof process !== "undefined" && process.env?.NODE_ENV === "test") return false;
  if (backupInFlight) return false;
  const now = Date.now();
  if (!force && now < nextAllowedBackupAt) return false;

  backupInFlight = true;
  try {
    const bundle = await exportPortableProjectBundle({
      maxRawBytes: MAX_AUTO_BACKUP_RAW_BYTES,
    });
    if (!bundle) {
      lastAutoBackupSkipReason = "too-large";
      nextAllowedBackupAt = Date.now() + AUTO_BACKUP_FAILURE_BACKOFF_MS;
      return false;
    }
    const response = await fetch("/api/system/project-backup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(bundle),
    });
    if (!response.ok) {
      lastAutoBackupSkipReason = "http-error";
      nextAllowedBackupAt = Date.now() + AUTO_BACKUP_FAILURE_BACKOFF_MS;
      return false;
    }
    lastAutoBackupSkipReason = null;
    nextAllowedBackupAt = Date.now() + AUTO_BACKUP_MIN_INTERVAL_MS;
    return true;
  } catch {
    lastAutoBackupSkipReason = "network-error";
    nextAllowedBackupAt = Date.now() + AUTO_BACKUP_FAILURE_BACKOFF_MS;
    return false;
  } finally {
    backupInFlight = false;
  }
}

/**
 * Restores the newest rolling `.superk` snapshot from local disk (`saved_projects/`)
 * into IndexedDB — useful when browser site data / IndexedDB was wiped.
 */
export async function restoreLatestDiskProjectBackup(): Promise<LoadedProjectSession | null> {
  if (typeof fetch !== "function") return null;
  try {
    const response = await fetch("/api/system/project-backup?latest=1", {
      cache: "no-store",
    });
    if (!response.ok) return null;
    const rawJson = await response.text();
    if (!rawJson) return null;
    return await importPortableProjectBundle(rawJson);
  } catch {
    return null;
  }
}

export interface DiskBackupSummary {
  filename: string;
  bytes: number;
  updatedAt: number;
}

/**
 * Checks `/api/system/project-backup` for the newest rolling snapshot metadata
 * without downloading the full `.superk` payload.
 */
export async function fetchLatestDiskBackupSummary(): Promise<DiskBackupSummary | null> {
  if (typeof fetch !== "function") return null;
  try {
    const response = await fetch("/api/system/project-backup", {
      cache: "no-store",
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { snapshots?: unknown };
    if (!Array.isArray(data?.snapshots) || data.snapshots.length === 0) return null;
    const latest = data.snapshots[0] as Partial<DiskBackupSummary> | undefined;
    if (
      !latest ||
      typeof latest.filename !== "string" ||
      typeof latest.bytes !== "number" ||
      typeof latest.updatedAt !== "number"
    ) {
      return null;
    }
    return {
      filename: latest.filename,
      bytes: latest.bytes,
      updatedAt: latest.updatedAt,
    };
  } catch {
    return null;
  }
}
