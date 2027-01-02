import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearProjectSession,
  exportPortableProjectBundle,
  saveProjectSession,
} from "@/lib/projectStore";
import { pageBlobStore } from "@/lib/lifecycle/pageBlobStore";

describe("Background backup / export preserves live pageBlobStore ObjectURLs", () => {
  let nextId = 1;
  const revokedUrls: string[] = [];

  beforeEach(async () => {
    nextId = 1;
    revokedUrls.length = 0;
    pageBlobStore.clear();
    await clearProjectSession();
    vi.spyOn(URL, "createObjectURL").mockImplementation(() => `blob:live-test/${nextId++}`);
    vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => {
      revokedUrls.push(url);
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    pageBlobStore.clear();
    await clearProjectSession();
  });

  it("does not revoke active workspace blob: URLs when exportPortableProjectBundle runs after autosave", async () => {
    const pageId = "page_zip_live_0";
    const blob = new Blob([new Uint8Array(1024)], { type: "image/jpeg" });
    pageBlobStore.set(pageId, blob, "image/jpeg");
    const liveUrl = pageBlobStore.getOrCreateObjectUrl(pageId);
    expect(liveUrl).toBe("blob:live-test/1");

    await saveProjectSession({
      pages: [{ id: pageId, url: liveUrl!, name: "001.jpg" }],
      currentPage: 0,
      bubbleCache: new Map(),
      translatedImageCache: new Map(),
    });

    const bundle = await exportPortableProjectBundle({ metadataOnly: true });
    expect(bundle).not.toBeNull();
    expect(bundle?.pages).toHaveLength(1);
    expect(revokedUrls).toEqual([]);
    expect(pageBlobStore.getOrCreateObjectUrl(pageId)).toBe(liveUrl);

    const fullBundle = await exportPortableProjectBundle();
    expect(fullBundle).not.toBeNull();
    expect(revokedUrls).toEqual([]);
    expect(pageBlobStore.getOrCreateObjectUrl(pageId)).toBe(liveUrl);
  });
});
