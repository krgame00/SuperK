import "fake-indexeddb/auto";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearProjectSession,
  exportPortableProjectBundle,
  loadProjectSession,
  saveCleaningResultMetadata,
  saveProjectSession,
} from "@/lib/projectStore";
import { saveCleaningAssets } from "@/lib/storage/projectStoreCleaning";
import { createPageTargetIdentity } from "@/lib/extension/strictParity";
import { LRUMap } from "@/lib/lruMap";
import {
  TRANSLATED_IMAGE_CACHE_LIMIT,
  useTranslationSessionPersistence,
} from "@/hooks/useTranslationSessionPersistence";
import {
  LARGE_SESSION_SOURCE_BYTES_THRESHOLD,
  MAX_EAGER_TRANSLATED_PAGES,
} from "@/lib/storage/projectStoreRead";
import {
  getLastAutoBackupSkipReason,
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

  it("persists imageHash, duplicatePolicy, and duplicateOfPageId through useTranslationSessionPersistence", async () => {
    const p1 = { id: "pg-1", url: `data:image/png;base64,${btoa("dup-a")}`, name: "p1.png" };
    const p2 = { id: "pg-2", url: `data:image/png;base64,${btoa("dup-b")}`, name: "p2.png" };
    const pagesRef = { current: [p1.url, p2.url] };
    const currentPageRef = { current: 0 };
    const activePageRef = { current: p1.url };
    const bubbleCacheRef = { current: new Map() };
    const pageTargetCacheRef = { current: new Map() };
    const translatedImageCacheRef = { current: new LRUMap<string, string>(TRANSLATED_IMAGE_CACHE_LIMIT) };
    const pageRevisionsRef = { current: new Map<string, number>() };
    const completedPagesRef = { current: new Set<string>() };

    const { result } = renderHook(() =>
      useTranslationSessionPersistence({
        pages: [p1.url, p2.url],
        pagesRef,
        currentPage: 0,
        currentPageRef,
        pageIds: [p1.id, p2.id],
        pageNames: [p1.name, p2.name],
        pageDuplicateMeta: [
          { imageHash: "same-hash" },
          { imageHash: "same-hash", duplicatePolicy: "shared", duplicateOfPageId: "pg-1" },
        ],
        activeBubbles: [],
        setActiveBubbles: vi.fn(),
        cacheRevision: 1,
        setCacheRevision: vi.fn(),
        activePageRef,
        bubbleCacheRef,
        pageTargetCacheRef,
        translatedImageCacheRef,
        setTranslatedImages: vi.fn(),
        pageRevisionsRef,
        completedPagesRef,
        getPageSourceRevision: () => undefined,
        getPageTargetLanguage: () => "th",
        markPageDirty: vi.fn(),
      }),
    );

    await act(async () => {
      expect(await result.current.retrySaveSession()).toBe(true);
    });

    const restored = (await loadProjectSession())!;
    expect(restored.pages[0].imageHash).toBe("same-hash");
    expect(restored.pages[1].imageHash).toBe("same-hash");
    expect(restored.pages[1].duplicatePolicy).toBe("shared");
    expect(restored.pages[1].duplicateOfPageId).toBe("pg-1");
  });

  it("keeps currentPage and immediate neighbors resident in LRUMap(8) after restoring 12 translated pages", async () => {
    const pages = Array.from({ length: 12 }, (_, i) => ({
      id: `p-${i}`,
      name: `page-${i + 1}.png`,
      url: `data:image/png;base64,${btoa(`src-${i}`)}`,
    }));
    const rendered = `data:image/png;base64,${btoa("ren")}`;
    const thIdentity = createPageTargetIdentity("th");
    expect(thIdentity).toBeDefined();

    await saveProjectSession({
      pages,
      currentPage: 5,
      bubbleCache: new Map(
        pages.map((p) => [p.url, [{ box: [0, 0, 50, 50] as [number, number, number, number], t: "สวัสดี" }]]),
      ),
      pageTargetCache: new Map(pages.map((p) => [p.url, thIdentity!])),
      translatedImageCache: new Map(pages.map((p) => [p.url, rendered])),
    });

    const translatedImageCacheRef = { current: new LRUMap<string, string>(TRANSLATED_IMAGE_CACHE_LIMIT) };
    const { result } = renderHook(() =>
      useTranslationSessionPersistence({
        pages: [],
        pagesRef: { current: [] },
        currentPage: 0,
        currentPageRef: { current: 0 },
        activeBubbles: [],
        setActiveBubbles: vi.fn(),
        cacheRevision: 0,
        setCacheRevision: vi.fn(),
        activePageRef: { current: "" },
        bubbleCacheRef: { current: new Map() },
        pageTargetCacheRef: { current: new Map() },
        translatedImageCacheRef,
        setTranslatedImages: vi.fn(),
        pageRevisionsRef: { current: new Map() },
        completedPagesRef: { current: new Set() },
        getPageSourceRevision: () => undefined,
        getPageTargetLanguage: () => "th",
        markPageDirty: vi.fn(),
      }),
    );

    await act(async () => {
      await result.current.restoreSavedSession();
    });

    expect(translatedImageCacheRef.current.size).toBe(TRANSLATED_IMAGE_CACHE_LIMIT);
    expect(translatedImageCacheRef.current.has(pages[5].url)).toBe(true);
    expect(translatedImageCacheRef.current.has(pages[4].url)).toBe(true);
    expect(translatedImageCacheRef.current.has(pages[6].url)).toBe(true);
  });

  it("returns empty asset IDs instead of dangling references when saveCleaningAssets fails", async () => {
    const spy = vi.spyOn(indexedDB, "open").mockImplementation(() => {
      throw new Error("Simulated QuotaExceededError");
    });
    try {
      const ids = await saveCleaningAssets(
        "blob:http://127.0.0.1:3000/page-1",
        {
          cleanBlob: new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }),
          maskBlob: new Blob([new Uint8Array([4, 5, 6])], { type: "image/png" }),
        },
        "pg-1",
      );
      expect(ids).toEqual({});
    } finally {
      spy.mockRestore();
    }
  });

  it("exports all translated images beyond 12 pages and remaps cleaning metadata by pageId", async () => {
    const pages = Array.from({ length: 15 }, (_, i) => ({
      id: `pg-export-${i}`,
      name: `page-${i + 1}.png`,
      url: `data:image/png;base64,${btoa(`src-export-${i}`)}`,
    }));
    const rendered = `data:image/png;base64,${btoa("rendered-page")}`;
    await saveProjectSession({
      pages,
      currentPage: 0,
      bubbleCache: new Map(),
      pageTargetCache: new Map(),
      translatedImageCache: new Map(pages.map((p) => [p.url, rendered])),
    });
    await saveCleaningResultMetadata({
      pageUrl: "blob:http://127.0.0.1:3000/stale-session-url",
      pageId: "pg-export-14",
      jobId: "job-14",
      sourceHash: "hash-14",
      width: 100,
      height: 100,
      regions: [],
      pipelineVersion: "2.3.1-enclosed-backing",
      updatedAt: Date.now(),
    });

    const bundle = await exportPortableProjectBundle();
    expect(bundle).not.toBeNull();
    expect(bundle!.translatedImageCache).toHaveLength(15);
    expect(bundle!.cleaningResults).toHaveLength(1);
    expect(bundle!.cleaningResults![0][0]).toBe(pages[14].url);
    expect(bundle!.cleaningResults![0][1].metadata.pageUrl).toBe(pages[14].url);
  });

  it("records too-large skip reason on oversized rolling auto-backup and clears it on reset", async () => {
    const bigBytes = new Uint8Array(MAX_AUTO_BACKUP_RAW_BYTES + 1024);
    const bigBlob = new Blob([bigBytes], { type: "image/png" });
    pageBlobStore.set("pg-big", bigBlob, "image/png");

    const ok = await pushRollingProjectBackup(true);
    expect(ok).toBe(false);
    expect(getLastAutoBackupSkipReason()).toBe("too-large");

    resetRollingProjectBackupState();
    expect(getLastAutoBackupSkipReason()).toBeNull();
  });
});
