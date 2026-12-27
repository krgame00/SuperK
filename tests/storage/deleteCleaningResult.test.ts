import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearProjectSession,
  deleteCleaningResultForPage,
  loadAsset,
  loadCleaningResultsMetadata,
  saveCleaningAssets,
  saveCleaningResultMetadata,
} from "@/lib/projectStore";

describe("deleteCleaningResultForPage", () => {
  beforeEach(async () => {
    await clearProjectSession();
  });

  afterEach(async () => {
    await clearProjectSession();
  });

  it("removes metadata and all cleaning blobs for the deleted page while preserving other pages", async () => {
    const page1Url = "blob:http://localhost/page-1";
    const page2Url = "blob:http://localhost/page-2";

    const assets1 = await saveCleaningAssets(
      page1Url,
      {
        cleanBlob: new Blob(["clean-1"], { type: "image/png" }),
        maskBlob: new Blob(["mask-1"], { type: "image/png" }),
        reviewMaskBlob: new Blob(["review-1"], { type: "image/png" }),
        protectedMaskBlob: new Blob(["protect-1"], { type: "image/png" }),
      },
      "pg-1",
    );
    const assets2 = await saveCleaningAssets(
      page2Url,
      {
        cleanBlob: new Blob(["clean-2"], { type: "image/png" }),
        maskBlob: new Blob(["mask-2"], { type: "image/png" }),
      },
      "pg-2",
    );

    await saveCleaningResultMetadata({
      pageUrl: page1Url,
      pageId: "pg-1",
      sourceHash: "h1",
      jobId: "j1",
      regions: [],
      updatedAt: 100,
      ...assets1,
    });
    await saveCleaningResultMetadata({
      pageUrl: page2Url,
      pageId: "pg-2",
      sourceHash: "h2",
      jobId: "j2",
      regions: [],
      updatedAt: 200,
      ...assets2,
    });

    await deleteCleaningResultForPage(page1Url, "pg-1");

    const metadata = await loadCleaningResultsMetadata();
    expect(metadata.has(page1Url)).toBe(false);
    expect(metadata.has(page2Url)).toBe(true);

    expect(await loadAsset(assets1.cleanAssetId!)).toBeNull();
    expect(await loadAsset(assets1.maskAssetId!)).toBeNull();
    expect(await loadAsset(assets1.reviewMaskAssetId!)).toBeNull();
    expect(await loadAsset(assets1.protectedMaskAssetId!)).toBeNull();

    expect(await loadAsset(assets2.cleanAssetId!)).not.toBeNull();
    expect(await loadAsset(assets2.maskAssetId!)).not.toBeNull();
  });

  it("preserves asset blobs still referenced by another remaining cleaning row", async () => {
    const page1Url = "blob:http://localhost/dup-1";
    const page2Url = "blob:http://localhost/dup-2";
    const sharedAssets = await saveCleaningAssets(
      page1Url,
      { cleanBlob: new Blob(["shared-clean"], { type: "image/png" }) },
      "shared-pg",
    );

    await saveCleaningResultMetadata({
      pageUrl: page1Url,
      pageId: "pg-dup-1",
      sourceHash: "h-shared",
      jobId: "j-dup-1",
      regions: [],
      updatedAt: 100,
      cleanAssetId: sharedAssets.cleanAssetId,
    });
    await saveCleaningResultMetadata({
      pageUrl: page2Url,
      pageId: "pg-dup-2",
      sourceHash: "h-shared",
      jobId: "j-dup-2",
      regions: [],
      updatedAt: 200,
      cleanAssetId: sharedAssets.cleanAssetId,
    });

    await deleteCleaningResultForPage(page1Url, "pg-dup-1");

    const metadata = await loadCleaningResultsMetadata();
    expect(metadata.has(page1Url)).toBe(false);
    expect(metadata.has(page2Url)).toBe(true);
    expect(await loadAsset(sharedAssets.cleanAssetId!)).not.toBeNull();
  });
});
