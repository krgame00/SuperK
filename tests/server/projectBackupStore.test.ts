// @vitest-environment node
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  MAX_AUTO_BACKUP_SNAPSHOTS,
  listAutoBackups,
  readAutoBackup,
  writeAtomicRollingBackup,
} from "@/lib/server/projectBackupStore";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "superk-backup-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

describe("projectBackupStore atomic rolling backups", () => {
  it("writes atomically without leftover .tmp files and caps rolling snapshots at 3", async () => {
    const dir = await makeTempDir();
    // Plant a manual user .superk file that must never be pruned
    await writeFile(path.join(dir, "my-manual-export.superk"), '{"manual":true}', "utf-8");

    expect(MAX_AUTO_BACKUP_SNAPSHOTS).toBe(3);

    for (let i = 1; i <= 5; i += 1) {
      await writeAtomicRollingBackup(
        dir,
        JSON.stringify({ format: "superk-project-v1", schemaVersion: 1, seq: i, pages: [{ url: "u", name: "p" }] }),
      );
      await new Promise((r) => setTimeout(r, 15));
    }

    const snapshots = await listAutoBackups(dir);
    expect(snapshots).toHaveLength(3);

    const allFiles = await readdir(dir);
    expect(allFiles).toContain("my-manual-export.superk");
    expect(allFiles.filter((f) => f.endsWith(".tmp"))).toHaveLength(0);

    const latest = await readAutoBackup(dir);
    expect(latest).not.toBeNull();
    expect(JSON.parse(latest!.rawJson).seq).toBe(5);
  });

  it("rejects path traversal filenames on readAutoBackup", async () => {
    const dir = await makeTempDir();
    await expect(readAutoBackup(dir, "../secret.json")).rejects.toThrow("Invalid backup filename");
    await expect(readAutoBackup(dir, "manual.superk")).rejects.toThrow("Invalid backup filename");
  });
});
