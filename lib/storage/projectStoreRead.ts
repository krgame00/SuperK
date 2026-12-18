import { normalizePageExportSource, type PageExportSource } from "../export/pageSource";
import type { TranslatedBubble } from "../translationOverlay";
import type { PageTargetIdentity } from "../translation/pageEligibility";
import { pageBlobStore } from "../lifecycle/pageBlobStore";
import { TEXT_RENDER_POLICY_VERSION, usesAutoSourceFill, needsWhiteArtworkPolicyRefresh } from "../colorMatching/resolveTextStyle";
import { needsSourceOutlineRefresh } from "../colorMatching/outlineMigration";
import { blobToDataUrl } from "../imageDataUrl";
import {
  ASSET_STORE_NAME,
  STORE_NAME,
  legacyPageId,
  openDB,
  requestResult,
  type SessionData,
  type StoredAsset,
  type StoredSourceAsset,
} from "./projectStoreDb";
import { migrateSessionData } from "./projectStoreMigrations";

export interface ProjectSessionPage {
  id?: string;
  url: string;
  name: string;
  originUrl?: string;
  readerImageUrl?: string;
  exportSource?: PageExportSource;
  unrecoverableSource?: boolean;
  sourceFingerprint?: string;
  imageHash?: string;
  duplicatePolicy?: "shared" | "independent";
  duplicateOfPageId?: string;
}

export interface LoadedProjectSession {
  pages: ProjectSessionPage[];
  currentPage: number;
  bubbleCache: Map<string, TranslatedBubble[]>;
  pageTargetCache: Map<string, PageTargetIdentity>;
  translatedImageCache: Map<string, string>;
  updatedAt: number;
  hasUnrecoverableSources: boolean;
}

export const loadProjectSession = async (): Promise<LoadedProjectSession | null> => {
  let db: IDBDatabase | undefined;
  try {
    db = await openDB();
    const tx = db.transaction([STORE_NAME, ASSET_STORE_NAME], "readonly");
    const sessionStore = tx.objectStore(STORE_NAME);
    const assetStore = tx.objectStore(ASSET_STORE_NAME);

    const rawData = await requestResult<SessionData | undefined>(
      sessionStore.get("latest_session"),
    );

    if (!rawData || !rawData.pages || rawData.pages.length === 0) return null;
    const data = migrateSessionData(rawData);

    const translatedImageCache = new Map<string, string>();
    const sourceAssets: Array<{
      page: SessionData["pages"][number];
      asset?: StoredSourceAsset | StoredAsset;
    }> = [];

    for (const page of data.pages) {
      if (!page.sourceAssetId) continue;
      const asset = await requestResult<StoredSourceAsset | StoredAsset | undefined>(
        assetStore.get(page.sourceAssetId),
      );
      sourceAssets.push({ page, asset });
    }

    const rawAssets: Array<{
      pageUrl: string;
      asset?: StoredAsset | StoredSourceAsset;
    }> = [];

    // Finish all IndexedDB reads before converting a Blob. FileReader yields
    // to the event loop, which can close an otherwise idle transaction.
    if (data.translatedAssetIds && data.translatedAssetIds.length > 0) {
      for (const [pageUrl, assetId] of data.translatedAssetIds) {
        const asset = await requestResult<StoredAsset | StoredSourceAsset | undefined>(
          assetStore.get(assetId),
        );
        rawAssets.push({ pageUrl, asset });
      }
    }

    const sourceById = new Map<string, Blob>();
    for (const { page, asset } of sourceAssets) {
      if (page.id && asset) {
        const blob = "bytes" in asset && asset.bytes
          ? new Blob([Uint8Array.from(asset.bytes)], { type: asset.mimeType })
          : "blob" in asset ? asset.blob : undefined;
        if (blob) sourceById.set(page.id, blob);
      }
    }

    const processedPages: ProjectSessionPage[] = [];
    const pageUrlById = new Map<string, string>();
    for (const [index, page] of data.pages.entries()) {
      const id = page.id ?? legacyPageId(page.url, index);
      const sourceBlob = sourceById.get(id);
      const url = sourceBlob ? await blobToDataUrl(sourceBlob, sourceBlob.type) : page.url;
      if (sourceBlob) pageBlobStore.set(id, sourceBlob, sourceBlob.type);
      const unrecoverableSource = page.sourceAssetId
        ? !sourceBlob
        : typeof url === "string" && url.startsWith("blob:");
      processedPages.push({
        id,
        url,
        name: page.name,
        originUrl: page.originUrl,
        readerImageUrl: page.readerImageUrl,
        exportSource: normalizePageExportSource(page.exportSource),
        unrecoverableSource,
        sourceFingerprint: page.sourceFingerprint,
        imageHash: page.imageHash,
        duplicatePolicy: page.duplicatePolicy,
        duplicateOfPageId: page.duplicateOfPageId,
      });
      pageUrlById.set(id, url);
    }

    // Convert blobs to Data URLs after all IndexedDB requests have completed.
    for (const { pageUrl, asset } of rawAssets) {
      if (asset && ("bytes" in asset || "blob" in asset)) {
        const blobObj =
          "bytes" in asset && asset.bytes
            ? new Blob([Uint8Array.from(asset.bytes)], { type: asset.mimeType })
            : "blob" in asset && asset.blob instanceof Blob
              ? asset.blob
              : new Blob([("blob" in asset ? asset.blob : undefined) as BlobPart], {
                  type: asset.mimeType || "image/png",
                });
        const dataUrl = await blobToDataUrl(blobObj, asset.mimeType);
        translatedImageCache.set(pageUrlById.get(pageUrl) ?? pageUrl, dataUrl);
      }
    }

    // 3. Fallback to legacy Data URLs (V2 schema backwards compatibility)
    if (data.translatedImageCache && data.translatedImageCache.length > 0) {
      for (const [pageUrl, dataUrl] of data.translatedImageCache) {
        if (!translatedImageCache.has(pageUrl)) {
          translatedImageCache.set(pageUrlById.get(pageUrl) ?? pageUrl, dataUrl);
        }
      }
    }

    const hasUnrecoverableSources = processedPages.some((p) => p.unrecoverableSource);
    const bubbleCache = new Map(
      (data.bubbleCache || []).map(([pageKey, bubbles]) => [
        pageUrlById.get(pageKey) ?? pageKey,
        bubbles,
      ]),
    );
    if (data.renderPolicyVersion !== TEXT_RENDER_POLICY_VERSION) {
      for (const page of processedPages) {
        // Keep the only available image when its original cannot be recovered.
        if (!page.unrecoverableSource &&
            (!(bubbleCache.get(page.url) ?? []).some(needsSourceOutlineRefresh) ||
              (bubbleCache.get(page.url) ?? []).some(needsWhiteArtworkPolicyRefresh)) &&
            (bubbleCache.get(page.url) ?? []).some((bubble) => usesAutoSourceFill(bubble) || needsWhiteArtworkPolicyRefresh(bubble))) {
          translatedImageCache.delete(page.url);
        }
      }
    }

    return {
      pages: processedPages,
      currentPage: data.currentPage || 0,
      bubbleCache,
      pageTargetCache: new Map((data.pageTargetCache ?? []).map(([pageKey, identity]) => [
        pageUrlById.get(pageKey) ?? pageKey, identity,
      ])),
      translatedImageCache,
      updatedAt: data.updatedAt,
      hasUnrecoverableSources,
    };
  } catch (err) {
    console.warn("Failed to load project session from IndexedDB", err);
    return null;
  } finally {
    db?.close?.();
  }
};
