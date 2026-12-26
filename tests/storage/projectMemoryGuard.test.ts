import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearProjectSession,
  exportPortableProjectBundle,
  loadProjectSession,
  saveProjectSession,
} from "@/lib/projectStore";
import {
  LARGE_SESSION_SOURCE_BYTES_THRESHOLD,
  MAX_EAGER_TRANSLATED_PAGES,
} from "@/lib/storage/projectStoreRead";
import {
  MAX_AUTO_BACKUP_RAW_BYTES,
  pushRollingProjectBackup,
  resetRollingProjectBackupState,
} from "@/lib/storage/projectBackupClient";
import { pageBlobStore } from "@/lib/lifecycle/pageBlobStore";

describe("Project session & rolling backup OOM guards", () => {
  beforeEach(async () => {
    await clearProjectSession();
    pageBlobStore.clear();
    resetRollingProjectBackupState();
    vi.restoreAllMocks();
  });

  afterEach(async () => {
    await clearProjectSession();
    pageBlobStore.clear();
    resetRollingProjectBackupState();
    vi.restoreAllMocks();
  });

  it("caps eagerly hydrated translatedImageCache around currentPage while preserving all bubbles", async () => {
    const totalPages = MAX_EAGER_TRANSLATED_PAGES + 6;
    const pages = Array.from({ length: totalPages }, (_, i) => ({
      id: `p-${i}`,
      name: `page-${i + 1}.png`,
      url: `data:image/png;base64,${btoa(`src-${i}`)}`,
    }));
    const rendered = `data:image/png;base64,${btoa("rendered-png")}`;
    const bubbleCache = new Map(
      pages.map((p, i) => [p.url, [{ box: [0, 0, 100, 100] as [number, number, number, number], t: `แปล ${i}` }]]),
    );
    const translatedImageCache = new Map(pages.map((p) => [p.url, rendered]));

    const activeIndex = 10;
    await saveProjectSession({
      pages,
      currentPage: activeIndex,
      bubbleCache,
      translatedImageCache,
    });

    const restored = (await loadProjectSession())!;
    expect(restored.pages).toHaveLength(totalPages);
    expect(restored.bubbleCache.size).toBe(totalPages);
    expect(restored.translatedImageCache.size).toBe(MAX_EAGER_TRANSLATED_PAGES);
    // Active page and its immediate neighbors must be prioritized first
    expect(restored.translatedImageCache.has(pages[activeIndex].url)).toBe(true);
    expect(restored.translatedImageCache.has(pages[activeIndex - 1].url)).toBe(true);
    expect(restored.translatedImageCache.has(pages[activeIndex + 1].url)).toBe(true);
  });

  it("uses blob: Object URLs instead of V8 base64 strings when restored source blobs exceed 8 MB", async () => {
    const fakeCreateObjectURL = vi.fn(() => "blob:http://127.0.0.1:3000/large-source");
    const fakeRevokeObjectURL = vi.fn();
    vi.stubGlobal("URL", Object.assign(URL, {
      createObjectURL: fakeCreateObjectURL,
      revokeObjectURL: fakeRevokeObjectURL,
    }));

    // Persist two 4.5 MB source assets (> 8 MB total) in IndexedDB using StoredSourceAsset bytes
    await saveProjectSession({
      pages: [
        { id: "big-a", name: "a.png", url: `data:image/png;base64,${btoa("a")}` },
        { id: "big-b", name: "b.png", url: `data:image/png;base64,${btoa("b")}` },
      ],
      currentPage: 0,
      bubbleCache: new Map([[`data:image/png;base64,${btoa("a")}`, [{ box: [0, 0, 10, 10], t: "สวัสดี" }]]]),
      translatedImageCache: new Map(),
    });
    const halfPlusBytes = new Uint8Array(Math.floor(LARGE_SESSION_SOURCE_BYTES_THRESHOLD / 2) + 512 * 1024);
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("SuperKMangaTranslatorDB", 3);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction("assets", "readwrite");
    tx.objectStore("assets").put({ id: "source_big-a", mimeType: "image/png", bytes: halfPlusBytes, createdAt: Date.now() });
    tx.objectStore("assets").put({ id: "source_big-b", mimeType: "image/png", bytes: halfPlusBytes, createdAt: Date.now() });
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();

    pageBlobStore.clear();
    fakeCreateObjectURL.mockClear();

    const restored = (await loadProjectSession())!;
    expect(restored.pages).toHaveLength(2);
    expect(restored.pages[0].url).toMatch(/^blob:/);
    expect(restored.pages[1].url).toMatch(/^blob:/);
    expect(restored.hasUnrecoverableSources).toBe(false);
    expect(restored.bubbleCache.get(restored.pages[0].url)?.[0]?.t).toBe("สวัสดี");
    expect(fakeCreateObjectURL).toHaveBeenCalledTimes(2);
  });

  it("aborts exportPortableProjectBundle early when raw bytes exceed maxRawBytes and backs off rolling backups", async () => {
    const oversizedBlob = new Blob([new Uint8Array(MAX_AUTO_BACKUP_RAW_BYTES + 1024)], {
      type: "image/png",
    });
    pageBlobStore.set("huge-1", oversizedBlob, "image/png");

    const fetchMock = vi.spyOn(globalThis, "fetch");

    expect(await exportPortableProjectBundle({ maxRawBytes: MAX_AUTO_BACKUP_RAW_BYTES })).toBeNull();

    // Force first rolling backup -> skips oversized bundle without calling fetch
    const first = await pushRollingProjectBackup(true);
    expect(first).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();

    // Non-forced subsequent calls during backoff window return false immediately
    const second = await pushRollingProjectBackup(false);
    expect(second).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("applies backoff after an HTTP 413 / failed rolling backup instead of retrying every autosave", async () => {
    await saveProjectSession({
      pages: [{ id: "small-1", name: "s.png", url: `data:image/png;base64,${btoa("tiny")}` }],
      currentPage: 0,
      bubbleCache: new Map(),
      translatedImageCache: new Map(),
    });

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("Payload Too Large", { status: 413 }));

    // Simulate non-test environment check by calling with force=true first, then verify backoff
    const prevEnv = process.env.NODE_ENV;
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    try {
      expect(await pushRollingProjectBackup(false)).toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Immediate retry must be suppressed by failure backoff
      expect(await pushRollingProjectBackup(false)).toBe(false);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
    }
  });
});
