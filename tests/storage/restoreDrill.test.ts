import "fake-indexeddb/auto";
import os from "node:os";
import path from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearProjectSession,
  exportPortableProjectBundle,
  importPortableProjectBundle,
  loadCleaningResultsMetadata,
  loadProjectSession,
  saveCleaningResultMetadata,
  saveProjectSession,
} from "@/lib/projectStore";
import {
  MAX_AUTO_BACKUP_RAW_BYTES,
  getLastAutoBackupKind,
  getLastAutoBackupSkipReason,
  pushRollingProjectBackup,
  resetRollingProjectBackupState,
} from "@/lib/storage/projectBackupClient";
import { pageBlobStore } from "@/lib/lifecycle/pageBlobStore";
import {
  readAutoBackup,
  writeAtomicRollingBackup,
} from "@/lib/server/projectBackupStore";

describe("Restore Drill & Large-Chapter Backup Continuity (PR-F02 / PR-C19)", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "superk-restore-drill-"));
    pageBlobStore.clear();
    resetRollingProjectBackupState();
    await clearProjectSession();
    localStorage.clear();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    pageBlobStore.clear();
    resetRollingProjectBackupState();
    await clearProjectSession();
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("completes a full backup -> disk snapshot -> IndexedDB wipe -> restore drill", async () => {
    const pageUrl = `data:image/png;base64,${btoa("drill-page-1")}`;
    localStorage.setItem(
      "superk:pronoun-matrix",
      JSON.stringify([{ speaker: "A", listener: "B", pronoun: "ฉัน/นาย" }]),
    );
    await saveProjectSession({
      pages: [{ id: "drill-1", name: "ch01_p01.png", url: pageUrl, imageHash: "abc123" }],
      currentPage: 0,
      bubbleCache: new Map([
        [pageUrl, [{ box: [10, 20, 100, 80], t: "สวัสดีครับ" }]],
      ]),
      translatedImageCache: new Map(),
    });

    const bundle = await exportPortableProjectBundle();
    expect(bundle).not.toBeNull();
    const saved = await writeAtomicRollingBackup(tmpDir, JSON.stringify(bundle), 3);
    expect(saved.count).toBe(1);

    // Simulate total browser storage wipe
    await clearProjectSession();
    localStorage.clear();
    expect(await loadProjectSession()).toBeNull();

    // Restore from latest atomic rolling snapshot
    const snapshot = await readAutoBackup(tmpDir);
    expect(snapshot).not.toBeNull();
    const restored = await importPortableProjectBundle(snapshot!.rawJson);
    expect(restored).not.toBeNull();
    expect(restored!.pages).toHaveLength(1);
    expect(restored!.pages[0].name).toBe("ch01_p01.png");
    expect(restored!.pages[0].imageHash).toBe("abc123");
    const restoredUrl = restored!.pages[0].url;
    expect(restored!.bubbleCache.get(restoredUrl)?.[0]?.t).toBe("สวัสดีครับ");
    expect(localStorage.getItem("superk:pronoun-matrix")).toContain("ฉัน/นาย");
  });

  it("falls back to metadata-only rolling backup when a persisted chapter exceeds 6 MB and restores all bubbles/metadata", async () => {
    const tinyUrl = `data:image/png;base64,${btoa("persisted-page")}`;
    await saveProjectSession({
      pages: [
        {
          id: "big-pg-1",
          name: "vol01_p01.png",
          url: tinyUrl,
          imageHash: "hash-vol-1",
          duplicatePolicy: "independent",
        },
      ],
      currentPage: 0,
      bubbleCache: new Map([
        [tinyUrl, [{ box: [5, 5, 90, 40], t: "คำแปลเล่มใหญ่" }]],
      ]),
      translatedImageCache: new Map(),
    });
    await saveCleaningResultMetadata({
      pageUrl: tinyUrl,
      pageId: "big-pg-1",
      jobId: "0123456789abcdef0123456789abcdef",
      sourceHash: "src-hash",
      width: 1200,
      height: 1800,
      regions: [],
      pipelineVersion: "2.3.1",
      updatedAt: 1798761599000,
    });

    // Simulate > 6 MB total raw image blobs in memory
    const oversizedBlob = new Blob([new Uint8Array(MAX_AUTO_BACKUP_RAW_BYTES + 4096)], {
      type: "image/png",
    });
    pageBlobStore.set("big-pg-1", oversizedBlob, "image/png");

    let postedBody = "";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      postedBody = String(init?.body ?? "");
      const saved = await writeAtomicRollingBackup(tmpDir, postedBody, 3);
      return new Response(JSON.stringify({ ok: true, ...saved }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    const ok = await pushRollingProjectBackup(true);
    expect(ok).toBe(true);
    expect(getLastAutoBackupKind()).toBe("metadata-only");
    expect(getLastAutoBackupSkipReason()).toBeNull();
    expect(postedBody.length).toBeLessThan(MAX_AUTO_BACKUP_RAW_BYTES);

    // Wipe IDB and restore from the metadata-only snapshot
    await clearProjectSession();
    const snapshot = await readAutoBackup(tmpDir);
    expect(snapshot).not.toBeNull();
    const restored = await importPortableProjectBundle(snapshot!.rawJson);
    expect(restored).not.toBeNull();
    expect(restored!.hasUnrecoverableSources).toBe(true);
    expect(restored!.pages[0].unrecoverableSource).toBe(true);
    expect(restored!.pages[0].name).toBe("vol01_p01.png");
    expect(restored!.pages[0].duplicatePolicy).toBe("independent");
    const restoredUrl = restored!.pages[0].url;
    expect(restored!.bubbleCache.get(restoredUrl)?.[0]?.t).toBe("คำแปลเล่มใหญ่");
    const cleaningMeta = await loadCleaningResultsMetadata();
    expect(cleaningMeta.size).toBe(1);
  });

  it("records cloud-disabled skip reason when /api/system/project-backup returns 403", async () => {
    await saveProjectSession({
      pages: [{ id: "cloud-1", name: "p1.png", url: `data:image/png;base64,${btoa("c")}` }],
      currentPage: 0,
      bubbleCache: new Map(),
      translatedImageCache: new Map(),
    });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ detail: "Disk project backup is disabled in cloud deploy mode." }), {
        status: 403,
        headers: { "content-type": "application/json" },
      }),
    );

    const ok = await pushRollingProjectBackup(true);
    expect(ok).toBe(false);
    expect(getLastAutoBackupSkipReason()).toBe("cloud-disabled");
    expect(getLastAutoBackupKind()).toBeNull();
  });
});
