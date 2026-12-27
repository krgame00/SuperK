import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import * as projectStore from "@/lib/projectStore";
import {
  appendPageToProjectSession,
  clearProjectSession,
  dataUrlToBlob,
  deleteAsset,
  exportPortableProjectBundle,
  importPortableProjectBundle,
  loadAsset,
  loadCleaningResultAssets,
  loadCleaningResultsMetadata,
  loadProjectSession,
  purgeOrphanAssets,
  saveAsset,
  saveCleaningAssets,
  saveCleaningResultMetadata,
  saveProjectSession,
  transactionDone,
  type AppendPagePayload,
  type LoadedProjectSession,
  type PortableProjectBundle,
  type ProjectSessionPage,
  type StoredAsset,
  type StoredCleaningResult,
} from "@/lib/projectStore";
import { createPageTargetIdentity } from "@/lib/translation/pageEligibility";
import type { TranslatedBubble } from "@/lib/translationOverlay";

const SAMPLE_PNG_DATA_URL = "data:image/png;base64,iVBORw0KGgo=";
const SAMPLE_JPG_DATA_URL = "data:image/jpeg;base64,/9j/4AAQ";

// Node exposes `globalThis.localStorage` as a getter that yields undefined unless
// `--localstorage-file` is passed, so the jsdom Storage is not reachable here.
// Install an explicit in-memory Storage, the same way the other suite tests do,
// or the pronoun-matrix export path silently skips its branch.
const memoryStorage: Storage = (() => {
  const entries = new Map<string, string>();
  return {
    get length() {
      return entries.size;
    },
    clear: () => entries.clear(),
    getItem: (key: string) => entries.get(key) ?? null,
    key: (index: number) => Array.from(entries.keys())[index] ?? null,
    removeItem: (key: string) => {
      entries.delete(key);
    },
    setItem: (key: string, value: string) => {
      entries.set(key, String(value));
    },
  };
})();

function installLocalStorage(): void {
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: memoryStorage,
  });
  if (typeof window !== "undefined") {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: memoryStorage,
    });
  }
}

beforeEach(async () => {
  installLocalStorage();
  memoryStorage.clear();
  await clearProjectSession();
});

describe("lib/projectStore characterization (Wave 4.1 prerequisite)", () => {
  it("pins the full runtime export surface of lib/projectStore", () => {
    expect(Object.keys(projectStore).sort()).toEqual([
      "appendPageToProjectSession",
      "blobToDataUrl",
      "clearProjectSession",
      "dataUrlToBlob",
      "deleteAsset",
      "deleteCleaningResultForPage",
      "exportPortableProjectBundle",
      "importPortableProjectBundle",
      "loadAsset",
      "loadCleaningResultAssets",
      "loadCleaningResultsMetadata",
      "loadProjectSession",
      "purgeOrphanAssets",
      "saveAsset",
      "saveCleaningAssets",
      "saveCleaningResultMetadata",
      "saveProjectSession",
      "transactionDone",
    ]);

    // Compile-time surface check for the 6 exported interfaces
    const _typeCheck: {
      storedCleaning?: StoredCleaningResult;
      storedAsset?: StoredAsset;
      sessionPage?: ProjectSessionPage;
      loadedSession?: LoadedProjectSession;
      appendPayload?: AppendPagePayload;
      portableBundle?: PortableProjectBundle;
    } = {};
    expect(_typeCheck).toEqual({});
  });

  it("decodes valid data URLs with exact MIME and falls back safely on malformed input", () => {
    const pngBlob = dataUrlToBlob(SAMPLE_PNG_DATA_URL);
    expect(pngBlob.type).toBe("image/png");
    expect(pngBlob.size).toBeGreaterThan(0);

    const jpgBlob = dataUrlToBlob(SAMPLE_JPG_DATA_URL);
    expect(jpgBlob.type).toBe("image/jpeg");
    expect(jpgBlob.size).toBeGreaterThan(0);

    const malformed = dataUrlToBlob("not-a-valid-data-url");
    expect(malformed).toBeInstanceOf(Blob);
    expect(malformed.type).toBe("image/png");
  });

  it("roundtrips saveAsset, loadAsset, and idempotent deleteAsset", async () => {
    const payload = new Blob(["hello-asset"], { type: "image/png" });
    await saveAsset("char-asset-1", payload);

    const loaded = await loadAsset("char-asset-1");
    expect(loaded).not.toBeNull();
    expect(loaded).toBeInstanceOf(Blob);
    expect(loaded?.type).toBe("image/png");

    expect(await loadAsset("does-not-exist")).toBeNull();

    await deleteAsset("char-asset-1");
    expect(await loadAsset("char-asset-1")).toBeNull();
    await expect(deleteAsset("does-not-exist")).resolves.toBeUndefined();
  });

  it("saves, restores, and clears a full project session including bubbles, targets, and rendered cache", async () => {
    const page1: ProjectSessionPage = {
      id: "page-1",
      name: "001.png",
      url: SAMPLE_PNG_DATA_URL,
      originUrl: "https://example.test/ch1/001.png",
    };
    const bubble: TranslatedBubble = {
      id: "b-1",
      box: [100, 100, 300, 400],
      t: "สวัสดี",
      translated: "สวัสดี",
      original_text: "Hello",
      render: () => {},
    };
    const targetIdentity = createPageTargetIdentity("th")!;

    await saveProjectSession({
      pages: [page1],
      currentPage: 0,
      bubbleCache: new Map([[page1.url, [bubble]]]),
      pageTargetCache: new Map([[page1.url, targetIdentity]]),
      translatedImageCache: new Map([[page1.url, SAMPLE_JPG_DATA_URL]]),
    });

    const restored = await loadProjectSession();
    expect(restored).not.toBeNull();
    expect(restored?.currentPage).toBe(0);
    expect(restored?.pages).toHaveLength(1);
    expect(restored?.pages[0].name).toBe("001.png");
    expect(restored?.pages[0].originUrl).toBe("https://example.test/ch1/001.png");

    const restoredUrl = restored!.pages[0].url;
    const restoredBubbles = restored?.bubbleCache.get(restoredUrl);
    expect(restoredBubbles).toHaveLength(1);
    expect(restoredBubbles?.[0].t).toBe("สวัสดี");
    expect(restoredBubbles?.[0].render).toBeUndefined();
    expect(restored?.pageTargetCache.get(restoredUrl)).toEqual(targetIdentity);
    expect(restored?.translatedImageCache.get(restoredUrl)).toBe(SAMPLE_JPG_DATA_URL);

    await clearProjectSession();
    expect(await loadProjectSession()).toBeNull();
  });

  it("recovers gracefully when a persisted page asset is missing from IndexedDB", async () => {
    const page: ProjectSessionPage = {
      id: "missing-asset-page",
      name: "002.png",
      url: SAMPLE_PNG_DATA_URL,
    };
    await saveProjectSession({
      pages: [page],
      currentPage: 0,
      bubbleCache: new Map([[page.url, [{ id: "b1", box: [0, 0, 100, 100], t: "test" }]]]),
      translatedImageCache: new Map(),
    });

    // Delete underlying stored page source asset to simulate corruption/eviction
    await deleteAsset("source_missing-asset-page");

    const restored = await loadProjectSession();
    expect(restored).not.toBeNull();
    expect(restored?.pages).toHaveLength(1);
    expect(restored?.pages[0].name).toBe("002.png");
    expect(restored?.pages[0].unrecoverableSource).toBe(true);
  });

  it("roundtrips cleaning metadata and blobs and returns null blobs for missing assets", async () => {
    const pageUrl = SAMPLE_PNG_DATA_URL;
    const cleanBlob = new Blob(["clean-bytes"], { type: "image/png" });
    const maskBlob = new Blob(["mask-bytes"], { type: "image/png" });

    const assetIds = await saveCleaningAssets(pageUrl, { cleanBlob, maskBlob }, "p-clean-1");
    expect(assetIds.cleanAssetId).toBeDefined();
    expect(assetIds.maskAssetId).toBeDefined();

    const meta: StoredCleaningResult = {
      pageId: "p-clean-1",
      pageUrl,
      sourceHash: "a".repeat(64),
      sourceFingerprint: "fp-src",
      maskFingerprint: "fp-mask",
      pipelineVersion: "2.3.1-enclosed-backing",
      jobId: "job-char-1",
      regions: [],
      updatedAt: 1234567890,
      width: 800,
      height: 1200,
      ...assetIds,
    };
    await saveCleaningResultMetadata(meta);

    const loadedMetaMap = await loadCleaningResultsMetadata();
    const stored = loadedMetaMap.get(pageUrl);
    expect(stored?.jobId).toBe("job-char-1");
    expect(stored?.width).toBe(800);
    expect(stored?.height).toBe(1200);

    const loadedAssets = await loadCleaningResultAssets(stored!);
    expect(loadedAssets.cleanBlob).not.toBeNull();
    expect(loadedAssets.cleanBlob).toBeInstanceOf(Blob);
    expect(loadedAssets.cleanBlob?.type).toBe("image/png");
    expect(loadedAssets.maskBlob).not.toBeNull();
    expect(loadedAssets.maskBlob).toBeInstanceOf(Blob);
    expect(loadedAssets.maskBlob?.type).toBe("image/png");
    expect(loadedAssets.reviewMaskBlob).toBeNull();
    expect(loadedAssets.protectedMaskBlob).toBeNull();

    const missingAssets = await loadCleaningResultAssets({
      ...meta,
      cleanAssetId: "non-existent-clean-id",
      maskAssetId: "non-existent-mask-id",
    });
    expect(missingAssets.cleanBlob).toBeNull();
    expect(missingAssets.maskBlob).toBeNull();
  });

  it("purges unreferenced translated_ orphan assets while preserving active and foreign-prefix assets", async () => {
    const page: ProjectSessionPage = {
      id: "active-p1",
      name: "active.png",
      url: SAMPLE_PNG_DATA_URL,
    };
    await saveProjectSession({
      pages: [page],
      currentPage: 0,
      bubbleCache: new Map(),
      translatedImageCache: new Map([[page.url, SAMPLE_JPG_DATA_URL]]),
    });
    await saveAsset("translated_orphan-junk", new Blob(["orphan"], { type: "image/png" }));
    await saveAsset("foreign-keep-asset", new Blob(["foreign"], { type: "image/png" }));
    expect(await loadAsset("translated_orphan-junk")).not.toBeNull();
    expect(await loadAsset("foreign-keep-asset")).not.toBeNull();

    const purgedCount = await purgeOrphanAssets();
    expect(purgedCount).toBeGreaterThanOrEqual(1);
    expect(await loadAsset("translated_orphan-junk")).toBeNull();
    expect(await loadAsset("foreign-keep-asset")).not.toBeNull();
    expect(await loadAsset("translated_active-p1")).not.toBeNull();

    const stillThere = await loadProjectSession();
    expect(stillThere?.pages).toHaveLength(1);
  });

  it("appends pages onto an existing session via appendPageToProjectSession", async () => {
    const first = await appendPageToProjectSession({
      pageUrl: SAMPLE_PNG_DATA_URL,
      name: "p1.png",
      bubbles: [{ id: "1", box: [0, 0, 50, 50], t: "หนึ่ง" }],
    });
    expect(first).toEqual({ pageIndex: 0, totalPages: 1 });

    const second = await appendPageToProjectSession({
      pageUrl: SAMPLE_JPG_DATA_URL,
      name: "p2.png",
      bubbles: [{ id: "2", box: [10, 10, 80, 80], t: "สอง" }],
    });
    expect(second).toEqual({ pageIndex: 1, totalPages: 2 });

    const session = await loadProjectSession();
    expect(session?.pages).toHaveLength(2);
    expect(session?.pages.map((p) => p.name)).toEqual(["p1.png", "p2.png"]);
  });

  it("exports and re-imports a portable .superk bundle and rejects invalid bundles", async () => {
    expect(await exportPortableProjectBundle()).toBeNull();

    const page: ProjectSessionPage = {
      id: "bundle-p1",
      name: "ch01_001.png",
      url: SAMPLE_PNG_DATA_URL,
    };
    const targetIdentity = createPageTargetIdentity("th")!;
    localStorage.setItem(
      "superk:pronoun-matrix",
      JSON.stringify([{ speaker: "A", target: "B", firstPerson: "ฉัน", secondPerson: "นาย" }]),
    );

    await saveProjectSession({
      pages: [page],
      currentPage: 0,
      bubbleCache: new Map([[page.url, [{ id: "b1", box: [0, 0, 200, 200], t: "แปลแล้ว", render: () => {} }]]]),
      pageTargetCache: new Map([[page.url, targetIdentity]]),
      translatedImageCache: new Map([[page.url, SAMPLE_JPG_DATA_URL]]),
    });

    const bundle = await exportPortableProjectBundle();
    expect(bundle).not.toBeNull();
    expect(bundle?.format).toBe("superk-project-v1");
    expect(bundle?.pages).toHaveLength(1);
    expect(bundle?.bubbleCache[0][1][0].render).toBeUndefined();
    expect(bundle?.pronounMatrix).toHaveLength(1);

    await clearProjectSession();
    localStorage.clear();
    expect(await loadProjectSession()).toBeNull();

    const imported = await importPortableProjectBundle(JSON.stringify(bundle));
    expect(imported).not.toBeNull();
    expect(imported?.pages).toHaveLength(1);
    expect(imported?.pages[0].name).toBe("ch01_001.png");
    expect(JSON.parse(localStorage.getItem("superk:pronoun-matrix") || "[]")).toHaveLength(1);

    await expect(
      importPortableProjectBundle(JSON.stringify({ format: "wrong-v0", pages: [page] })),
    ).rejects.toThrow("รูปแบบไฟล์โปรเจกต์ (.superk) ไม่ถูกต้อง");

    await expect(
      importPortableProjectBundle(JSON.stringify({ format: "superk-project-v1", pages: [] })),
    ).rejects.toThrow("รูปแบบไฟล์โปรเจกต์ (.superk) ไม่ถูกต้อง");

    await expect(importPortableProjectBundle("{invalid-json")).rejects.toThrow();
  });

  it("resolves transactionDone when an IndexedDB transaction completes", async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("SuperKMangaTranslatorDB", 3);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction("project_session", "readonly");
    await expect(transactionDone(tx)).resolves.toBeUndefined();
    db.close();
  });
});
