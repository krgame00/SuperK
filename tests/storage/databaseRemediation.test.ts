import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  appendPageToProjectSession,
  clearProjectSession,
  loadAsset,
  loadCleaningResultsMetadata,
  loadProjectSession,
  purgeOrphanAssets,
  saveAsset,
  saveCleaningAssets,
  saveCleaningResultMetadata,
  saveProjectSession,
} from "@/lib/projectStore";
import { closeDB, openDB } from "@/lib/storage/projectStoreDb";
import { getActiveProjectId, setActiveProjectId } from "@/lib/storage/activeProjectScope";
import { createCleaningJob } from "@/lib/cleaning/client";
import {
  clearAllImageLayers,
  getImageLayersStorageKey,
  readAllImageLayers,
  savePageImageLayers,
} from "@/lib/editing/imageLayerStore";

const TINY_PNG = `data:image/png;base64,${btoa("tiny")}`;

describe("Database Audit Remediation (DB-F04, DB-F05, DB-F08, DB-F09)", () => {
  beforeEach(async () => {
    localStorage.clear();
    await clearProjectSession();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await clearProjectSession();
    clearAllImageLayers();
    closeDB();
  });

  it("DB-F04: saveCleaningResultMetadata keeps higher revision under concurrent overlapping writes", async () => {
    const pageUrl = "blob:http://127.0.0.1:3000/page-race";
    await Promise.all([
      saveCleaningResultMetadata({
        pageUrl,
        pageId: "pg-race",
        jobId: "job-rev-2",
        sourceHash: "h".repeat(64),
        regions: [],
        revision: 2,
        updatedAt: 2000,
      }),
      saveCleaningResultMetadata({
        pageUrl,
        pageId: "pg-race",
        jobId: "job-rev-1-stale",
        sourceHash: "h".repeat(64),
        regions: [],
        revision: 1,
        updatedAt: 1000,
      }),
    ]);

    const loaded = await loadCleaningResultsMetadata();
    expect(loaded.get(pageUrl)?.jobId).toBe("job-rev-2");
    expect(loaded.get(pageUrl)?.revision).toBe(2);
  });

  it("DB-F04: purgeOrphanAssets purges orphan clean/mask/source/translated blobs while preserving active & foreign keys", async () => {
    await saveProjectSession({
      pages: [{ id: "keep-p1", name: "p1.png", url: TINY_PNG }],
      currentPage: 0,
      bubbleCache: new Map(),
      translatedImageCache: new Map([[TINY_PNG, TINY_PNG]]),
    });
    const activeClean = await saveCleaningAssets(
      TINY_PNG,
      {
        cleanBlob: new Blob(["active-clean"], { type: "image/png" }),
        maskBlob: new Blob(["active-mask"], { type: "image/png" }),
      },
      "keep-p1",
    );
    await saveCleaningResultMetadata({
      pageUrl: TINY_PNG,
      pageId: "keep-p1",
      jobId: "job-keep",
      sourceHash: "a".repeat(64),
      regions: [],
      updatedAt: Date.now(),
      ...activeClean,
    });

    // Plant orphan blobs across all managed prefixes + 1 foreign prefix
    await saveAsset("translated_orphan-1", new Blob(["x"], { type: "image/png" }));
    await saveAsset("source_orphan-2", new Blob(["x"], { type: "image/png" }));
    await saveAsset("clean_orphan-3", new Blob(["x"], { type: "image/png" }));
    await saveAsset("mask_orphan-4", new Blob(["x"], { type: "image/png" }));
    await saveAsset("review_mask_orphan-5", new Blob(["x"], { type: "image/png" }));
    await saveAsset("protected_mask_orphan-6", new Blob(["x"], { type: "image/png" }));
    await saveAsset("custom_foreign_keep", new Blob(["keep"], { type: "image/png" }));

    const purged = await purgeOrphanAssets();
    expect(purged).toBe(6);

    expect(await loadAsset("translated_orphan-1")).toBeNull();
    expect(await loadAsset("source_orphan-2")).toBeNull();
    expect(await loadAsset("clean_orphan-3")).toBeNull();
    expect(await loadAsset("mask_orphan-4")).toBeNull();
    expect(await loadAsset("review_mask_orphan-5")).toBeNull();
    expect(await loadAsset("protected_mask_orphan-6")).toBeNull();

    expect(await loadAsset("custom_foreign_keep")).not.toBeNull();
    expect(await loadAsset("source_keep-p1")).not.toBeNull();
    expect(await loadAsset("translated_keep-p1")).not.toBeNull();
    expect(await loadAsset("clean_keep-p1")).not.toBeNull();
    expect(await loadAsset("mask_keep-p1")).not.toBeNull();
  });

  it("DB-F05: appendPageToProjectSession preserves projectId and keeps shared openDB singleton open", async () => {
    setActiveProjectId("proj-db-f05");
    await saveProjectSession({
      pages: [{ id: "p1", name: "p1.png", url: TINY_PNG }],
      currentPage: 0,
      bubbleCache: new Map(),
      translatedImageCache: new Map(),
    });

    const dbBefore = await openDB();
    await appendPageToProjectSession({
      pageUrl: "https://example.com/page-2.png",
      name: "p2.png",
    });
    const dbAfter = await openDB();
    expect(dbAfter).toBe(dbBefore);

    const restored = await loadProjectSession();
    expect(restored?.projectId).toBe("proj-db-f05");
    expect(restored?.pages).toHaveLength(2);
  });

  it("DB-F09: createCleaningJob attaches active project_id to FormData per ADR-0002", async () => {
    setActiveProjectId("proj-adr0002");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({ job_id: "job-1", status: "queued", stage: "queued" }, { status: 202 }),
    );
    await createCleaningJob(new Blob(["png"], { type: "image/png" }));
    const body = fetchSpy.mock.calls[0]?.[1]?.body as FormData;
    expect(body.get("project_id")).toBe(getActiveProjectId());
    expect(body.get("project_id")).toBe("proj-adr0002");
  });

  it("DB-F08: imageLayerStore invalidates memoryCache on cross-tab storage event", () => {
    setActiveProjectId("proj-tab-sync");
    savePageImageLayers("page-1", [
      { id: "layer-1", pageId: "page-1", src: "data:image/png;base64,AA==", x: 10, y: 10, width: 50, height: 50, opacity: 1 },
    ]);
    expect(readAllImageLayers()["page-1"]).toHaveLength(1);

    // Simulate another tab clearing layers in localStorage
    const key = getImageLayersStorageKey("proj-tab-sync");
    localStorage.setItem(key, JSON.stringify({}));
    window.dispatchEvent(new StorageEvent("storage", { key }));
    expect(readAllImageLayers()["page-1"]).toBeUndefined();
  });
});
