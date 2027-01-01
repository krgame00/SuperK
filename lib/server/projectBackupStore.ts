import { mkdir, readdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

export const MAX_AUTO_BACKUP_SNAPSHOTS = 3;
const AUTO_BACKUP_PREFIX = "auto-backup-";
const AUTO_BACKUP_SUFFIX = ".superk";
const SAFE_BACKUP_FILENAME_RE = /^auto-backup-[0-9]+-[a-f0-9]{6,12}\.superk$/;

export interface ProjectBackupMeta {
  filename: string;
  bytes: number;
  updatedAt: number;
}

export function isValidAutoBackupFilename(name: string): boolean {
  return SAFE_BACKUP_FILENAME_RE.test(name);
}

/**
 * Lists auto-backup snapshots in `backupDir`, newest first.
 * Ignores temporary files and manual user `.superk` files.
 */
export async function listAutoBackups(backupDir: string): Promise<ProjectBackupMeta[]> {
  let entries: string[];
  try {
    entries = await readdir(backupDir);
  } catch {
    return [];
  }

  const results: ProjectBackupMeta[] = [];
  for (const name of entries) {
    if (!name.startsWith(AUTO_BACKUP_PREFIX) || !name.endsWith(AUTO_BACKUP_SUFFIX)) continue;
    if (!isValidAutoBackupFilename(name)) continue;
    try {
      const info = await stat(path.join(backupDir, name));
      if (!info.isFile()) continue;
      results.push({
        filename: name,
        bytes: info.size,
        updatedAt: info.mtimeMs,
      });
    } catch {
      // File may have been pruned concurrently.
    }
  }

  results.sort((a, b) => b.updatedAt - a.updatedAt || b.filename.localeCompare(a.filename));
  return results;
}

/**
 * Atomically writes a `.superk` JSON payload via temp file + rename, then prunes
 * older auto-backup snapshots beyond `maxSnapshots` (default 3).
 * Never touches manual `.superk` files saved by the user.
 */
export async function writeAtomicRollingBackup(
  backupDir: string,
  rawJson: string,
  maxSnapshots: number = MAX_AUTO_BACKUP_SNAPSHOTS,
): Promise<{ filename: string; bytes: number; count: number; maxSnapshots: number }> {
  await mkdir(backupDir, { recursive: true });

  const id = crypto.randomBytes(4).toString("hex");
  const stamp = Date.now();
  const filename = `${AUTO_BACKUP_PREFIX}${stamp}-${id}${AUTO_BACKUP_SUFFIX}`;
  const tmpPath = path.join(backupDir, `.${filename}.tmp`);
  const finalPath = path.join(backupDir, filename);

  const payloadBuffer = Buffer.from(rawJson, "utf-8");
  try {
    await writeFile(tmpPath, payloadBuffer);
    await rename(tmpPath, finalPath);
  } catch (err) {
    await unlink(tmpPath).catch(() => {});
    throw err;
  }

  const keep = Math.max(1, Math.trunc(maxSnapshots));
  const snapshots = await listAutoBackups(backupDir);
  const toPrune = snapshots.slice(keep);
  for (const old of toPrune) {
    await unlink(path.join(backupDir, old.filename)).catch(() => {});
  }

  return {
    filename,
    bytes: payloadBuffer.byteLength,
    count: Math.min(snapshots.length, keep),
    maxSnapshots: keep,
  };
}

export async function readAutoBackup(
  backupDir: string,
  filename?: string | null,
): Promise<{ filename: string; rawJson: string } | null> {
  if (filename) {
    if (!isValidAutoBackupFilename(filename)) {
      throw new Error("Invalid backup filename");
    }
    try {
      const rawJson = await readFile(path.join(backupDir, filename), "utf-8");
      return { filename, rawJson };
    } catch {
      return null;
    }
  }

  const snapshots = await listAutoBackups(backupDir);
  if (snapshots.length === 0) return null;
  const latest = snapshots[0];
  try {
    const rawJson = await readFile(path.join(backupDir, latest.filename), "utf-8");
    return { filename: latest.filename, rawJson };
  } catch {
    return null;
  }
}

/**
 * Deletes only managed rolling `auto-backup-*.superk` snapshots inside `backupDir`
 * so user erasure requests remove secondary disk copies without touching manual `.superk` files (PRIV-F02).
 */
export async function deleteAutoBackups(
  backupDir: string,
): Promise<{ deleted: number }> {
  const snapshots = await listAutoBackups(backupDir);
  let deleted = 0;
  for (const snap of snapshots) {
    if (!isValidAutoBackupFilename(snap.filename)) continue;
    try {
      await unlink(path.join(backupDir, snap.filename));
      deleted += 1;
    } catch {
      // Snapshot may have been removed concurrently.
    }
  }
  return { deleted };
}
