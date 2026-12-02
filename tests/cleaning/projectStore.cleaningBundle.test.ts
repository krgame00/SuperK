import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import {
  clearProjectSession,
  exportPortableProjectBundle,
  importPortableProjectBundle,
  loadCleaningResultAssets,
  loadCleaningResultsMetadata,
  saveCleaningAssets,
  saveCleaningResultMetadata,
  saveProjectSession,
  type ProjectSessionPage,
  type StoredCleaningResult,
} from "@/lib/projectStore";

const SAMPLE_PNG_DATA_URL = "data:image/png;base64,iVBORw0KGgo=";

const mockStorage = (() => {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => [...values.keys()][index] ?? null,
    removeItem: (key: string) => {
      values.delete(key);
    },
    setItem: (key: string, value: string) => {
      values.set(key, String(value));
    },
  } satisfies Storage;
})();

beforeEach(async () => {
  mockStorage.clear();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: mockStorage,
  });
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: mockStorage,
  });
  await clearProjectSession();
});

describe("portable .superk bundle cleaning_results persistence", () => {
  it("exports and re-imports cleaning metadata and clean/mask blobs alongside session data", async () => {
    const page: ProjectSessionPage = {
      id: "clean-bundle-p1",
      name: "001.png",
      url: SAMPLE_PNG_DATA_URL,
    };

    await saveProjectSession({
      pages: [page],
      currentPage: 0,
      bubbleCache: new Map([[page.url, [{ id: "b1", box: [10, 10, 80, 80], t: "แปล" }]]]),
      translatedImageCache: new Map(),
    });

    const assetIds = await saveCleaningAssets(
      page.url,
      {
        cleanBlob: new Blob(["clean-img"], { type: "image/png" }),
        maskBlob: new Blob(["mask-img"], { type: "image/png" }),
      },
      page.id,
    );
    const meta: StoredCleaningResult = {
      pageId: page.id,
      pageUrl: page.url,
      sourceHash: "b".repeat(64),
      jobId: "job-backup-1",
      regions: [],
      updatedAt: 1700000000000,
      width: 600,
      height: 900,
      ...assetIds,
    };
    await saveCleaningResultMetadata(meta);

    const bundle = await exportPortableProjectBundle();
    expect(bundle).not.toBeNull();
    expect(bundle?.cleaningResults).toHaveLength(1);
    expect(bundle?.cleaningResults?.[0][1].metadata.jobId).toBe("job-backup-1");
    expect(bundle?.cleaningResults?.[0][1].cleanDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(bundle?.cleaningResults?.[0][1].maskDataUrl).toMatch(/^data:image\/png;base64,/);

    // Wipe IndexedDB completely, then restore from bundle
    await clearProjectSession();
    expect((await loadCleaningResultsMetadata()).size).toBe(0);

    const imported = await importPortableProjectBundle(JSON.stringify(bundle));
    expect(imported?.pages).toHaveLength(1);

    const restoredMetaMap = await loadCleaningResultsMetadata();
    expect(restoredMetaMap.size).toBe(1);
    const restoredMeta = Array.from(restoredMetaMap.values())[0];
    expect(restoredMeta.jobId).toBe("job-backup-1");
    expect(restoredMeta.width).toBe(600);

    const restoredAssets = await loadCleaningResultAssets(restoredMeta);
    expect(restoredAssets.cleanBlob).not.toBeNull();
    expect(restoredAssets.cleanBlob).toBeInstanceOf(Blob);
    expect(restoredAssets.maskBlob).not.toBeNull();
    expect(restoredAssets.maskBlob).toBeInstanceOf(Blob);
  });
});
