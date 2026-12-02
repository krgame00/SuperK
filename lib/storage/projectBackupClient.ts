import { exportPortableProjectBundle, importPortableProjectBundle, type LoadedProjectSession } from "../projectStore";

const AUTO_BACKUP_MIN_INTERVAL_MS = 30_000;

let backupInFlight = false;
let lastBackupAt = 0;

/**
 * Triggers a best-effort, non-blocking rolling backup to `/api/system/project-backup`.
 * Serialized and throttled (30s) so frequent autosaves never overlap multi-MB uploads.
 */
export async function pushRollingProjectBackup(force = false): Promise<boolean> {
  if (typeof window === "undefined" || typeof fetch !== "function") return false;
  if (!force && typeof process !== "undefined" && process.env?.NODE_ENV === "test") return false;
  if (backupInFlight) return false;
  const now = Date.now();
  if (!force && now - lastBackupAt < AUTO_BACKUP_MIN_INTERVAL_MS) return false;

  backupInFlight = true;
  try {
    const bundle = await exportPortableProjectBundle();
    if (!bundle) return false;
    const response = await fetch("/api/system/project-backup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(bundle),
    });
    if (!response.ok) return false;
    lastBackupAt = Date.now();
    return true;
  } catch {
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
