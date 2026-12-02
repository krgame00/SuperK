// IndexedDB helper for Manga Translator project state and blob asset persistence

import { normalizePageExportSource, type PageExportSource } from "./export/pageSource";
import type { TranslatedBubble } from "./translationOverlay";
import type { PageTargetIdentity } from "./translation/pageEligibility";
import { pageBlobStore } from "./lifecycle/pageBlobStore";
import { TEXT_RENDER_POLICY_VERSION, usesAutoSourceFill, needsWhiteArtworkPolicyRefresh } from "./colorMatching/resolveTextStyle";
import { needsSourceOutlineRefresh } from "./colorMatching/outlineMigration";
import { SOURCE_OUTLINE_VERSION } from "./colorMatching/sourceOutlineEvidence";
import { blobToDataUrl } from "./imageDataUrl";
import {
  ASSET_STORE_NAME,
  CLEANING_STORE_NAME,
  STORE_NAME,
  dataUrlToBlob,
  dataUrlToBytes,
  deleteAsset,
  legacyPageId,
  loadAsset,
  openDB,
  requestResult,
  saveAsset,
  transactionDone,
  type SessionData,
  type StoredAsset,
  type StoredCleaningResult,
  type StoredSourceAsset,
} from "./storage/projectStoreDb";
import {
  loadCleaningResultAssets,
  loadCleaningResultsMetadata,
  saveCleaningAssets,
  saveCleaningResultMetadata,
} from "./storage/projectStoreCleaning";
import {
  appendPageToProjectSession,
  type AppendPagePayload,
} from "./storage/projectStoreAppend";
import {
  CURRENT_BUNDLE_SCHEMA_VERSION,
  CURRENT_SESSION_SCHEMA_VERSION,
  migratePortableBundle,
  migrateSessionData,
  type PortableCleaningResultEntry,
  type PortableProjectBundle,
} from "./storage/projectStoreMigrations";

export {
  appendPageToProjectSession,
  blobToDataUrl,
  dataUrlToBlob,
  deleteAsset,
  loadAsset,
  loadCleaningResultAssets,
  loadCleaningResultsMetadata,
  saveAsset,
  saveCleaningAssets,
  saveCleaningResultMetadata,
  transactionDone,
  type AppendPagePayload,
  type PortableProjectBundle,
  type StoredAsset,
  type StoredCleaningResult,
};

export const saveProjectSession = async (
  data: {
    pages: { id?: string; url: string; name: string; originUrl?: string; readerImageUrl?: string; exportSource?: PageExportSource; sourceFingerprint?: string }[];
    currentPage: number;
    bubbleCache: Map<string, TranslatedBubble[]>;
    pageTargetCache?: Map<string, PageTargetIdentity>;
    translatedImageCache: Map<string, string>;
  },
  options?: { dirtyPageUrls?: Set<string> },
): Promise<void> => {
  let db: IDBDatabase | undefined;
  try {
    db = await openDB();
    const tx = db.transaction([STORE_NAME, ASSET_STORE_NAME], "readwrite");
    const txDone = transactionDone(tx);
    const sessionStore = tx.objectStore(STORE_NAME);
    const assetStore = tx.objectStore(ASSET_STORE_NAME);
    const [previousSession, allExistingKeys] = await Promise.all([
      requestResult<SessionData | undefined>(sessionStore.get("latest_session")),
      requestResult<IDBValidKey[]>(assetStore.getAllKeys()),
    ]);
    const existingAssetKeys = new Set(allExistingKeys.map(String));

    const dirty = options?.dirtyPageUrls;
    const translatedAssetIds: [string, string][] = [];
    const referencedAssetIds = new Set<string>();
    const pageIdsByUrl = new Map<string, string>();
    const storedPages: SessionData["pages"] = [];

    for (const [index, page] of data.pages.entries()) {
      const id = page.id || legacyPageId(page.url, index);
      if (page.id || page.url.startsWith("data:")) {
        pageIdsByUrl.set(page.url, id);
      }
      if (page.url.startsWith("data:") ||
          (page.url.startsWith("blob:") && pageBlobStore.has(id))) {
        const sourceAssetId = `source_${id}`;
        if (!existingAssetKeys.has(sourceAssetId)) {
          if (page.url.startsWith("data:")) {
            let sourceBytes: Uint8Array;
            try {
              sourceBytes = dataUrlToBytes(page.url);
            } catch {
              // Keep malformed legacy URLs readable instead of replacing them
              // with a source-asset reference that cannot be restored.
              storedPages.push({ ...page, id });
              continue;
            }
            const mimeType = page.url.match(/^data:([^;]+)/)?.[1] || "image/png";
            assetStore.put({
              id: sourceAssetId,
              mimeType,
              bytes: sourceBytes,
              createdAt: Date.now(),
            } satisfies StoredSourceAsset);
          } else {
            const blob = pageBlobStore.get(id);
            if (!blob) throw new Error(`Source image for page ${index + 1} is unavailable.`);
            assetStore.put({
              id: sourceAssetId,
              mimeType: blob.type || "image/png",
              blob,
              createdAt: Date.now(),
            } satisfies StoredAsset);
          }
        }
        referencedAssetIds.add(sourceAssetId);
        storedPages.push({
          id,
          url: `asset:${sourceAssetId}`,
          name: page.name,
          originUrl: page.originUrl,
          readerImageUrl: page.readerImageUrl,
          exportSource: normalizePageExportSource(page.exportSource),
          sourceFingerprint: page.sourceFingerprint,
          sourceAssetId,
        });
      } else {
        storedPages.push({ ...page, id });
      }
    }

    const previousAssetIds = new Map(previousSession?.translatedAssetIds ?? []);
    const previousBubbles = new Map(previousSession?.bubbleCache ?? []);

    // Every page that still has bubbles is live even when its rendered image
    // was evicted from the in-memory LRU — its persisted asset must survive
    // and stay linked so a reload restores the whole book.
    const referencedPageUrls = new Set<string>([
      ...data.translatedImageCache.keys(),
      ...data.bubbleCache.keys(),
    ]);

    // Only re-encode and rewrite the (multi-MB) blobs of pages that actually
    // changed since the previous save. Omitting `dirtyPageUrls` performs a
    // full save.
    for (const pageUrl of referencedPageUrls) {
      const pageId = pageIdsByUrl.get(pageUrl);
      const assetId = pageId
        ? `translated_${pageId}`
        : `translated_${encodeURIComponent(pageUrl)}`;
      // Old-policy renders dropped during restore must not come back through
      // the LRU preservation path on the next incremental autosave.
      const currentBubbles = data.bubbleCache.get(pageUrl) ?? [];
      // Legacy outline caches remain useful until original-source sampling succeeds.
      const needsOutlineAnalysis = currentBubbles.some(needsSourceOutlineRefresh);
      const oldBubbles = previousBubbles.get(pageId ?? pageUrl) ?? previousBubbles.get(pageUrl) ?? [];
      const outlineRefreshed = currentBubbles.some((bubble, index) =>
        oldBubbles[index] && needsSourceOutlineRefresh(oldBubbles[index]) &&
        bubble.styleProfile?.sourceOutlineVersion === SOURCE_OUTLINE_VERSION);
      const needsPolicyRefresh = (!needsOutlineAnalysis || currentBubbles.some(needsWhiteArtworkPolicyRefresh)) &&
        previousSession?.renderPolicyVersion !== TEXT_RENDER_POLICY_VERSION &&
        currentBubbles.some((bubble) => usesAutoSourceFill(bubble) || needsWhiteArtworkPolicyRefresh(bubble)) &&
        ((!pageUrl.startsWith("blob:") && !pageUrl.startsWith("asset:")) ||
          (!!pageId && pageBlobStore.has(pageId)));
      const isDirty = outlineRefreshed || needsPolicyRefresh || (dirty ? dirty.has(pageUrl) : true);
      const imageValue = data.translatedImageCache.get(pageUrl);
      let hasValidImage = typeof imageValue === "string" && imageValue.startsWith("data:");
      let imageBytes: Uint8Array | undefined;
      if (hasValidImage && isDirty) {
        try {
          imageBytes = dataUrlToBytes(imageValue as string);
        } catch {
          // One corrupted cache entry must not kill the whole autosave —
          // keep the previous persisted render linked (same as an evicted
          // page) and let the rest of the book save.
          hasValidImage = false;
        }
      }

      // If the page was explicitly dirtied (e.g. text changed) and has no rendered image in memory,
      // its previous persisted render is obsolete and must not be linked or preserved.
      if ((outlineRefreshed || needsPolicyRefresh || (dirty && isDirty)) && !hasValidImage) {
        continue;
      }

      if (hasValidImage && isDirty && imageBytes) {
        translatedAssetIds.push([pageId ?? pageUrl, assetId]);
        referencedAssetIds.add(assetId);
        const mimeType = (imageValue as string).match(/^data:([^;]+)/)?.[1] || "image/png";
        assetStore.put({
          id: assetId,
          mimeType,
          bytes: imageBytes,
          createdAt: Date.now(),
        } satisfies StoredSourceAsset);
      } else if (!dirty || !isDirty) {
        // Page was not dirtied, but image was evicted from in-memory cache (LRU eviction).
        // Keep the existing link to the valid persisted asset.
        const previousAssetId = previousAssetIds.get(pageId ?? "")
          ?? previousAssetIds.get(pageUrl);
        if (!previousAssetId) continue;
        translatedAssetIds.push([pageId ?? pageUrl, previousAssetId]);
        referencedAssetIds.add(previousAssetId);
      }
    }

    // Strip runtime-only fields (functions cannot be structured-cloned)
    // per bubble instead of JSON-roundtripping the whole record — the old
    // JSON.parse(JSON.stringify(...)) cloned every original page data URL
    // on every autosave.
    const bubbleCache: [string, TranslatedBubble[]][] = Array.from(
      data.bubbleCache.entries(),
      ([pageUrl, bubbles]) => [
        pageIdsByUrl.get(pageUrl) ?? pageUrl,
        bubbles.map((bubble) => {
          const rest = { ...bubble };
          delete rest.render; // runtime-only function; not structured-cloneable
          return rest as TranslatedBubble;
        }),
      ],
    );

    const previousTargets = new Map(previousSession?.pageTargetCache ?? []);
    const pageTargetCache: [string, PageTargetIdentity][] = [];
    for (const [index, page] of data.pages.entries()) {
      const pageId = page.id || legacyPageId(page.url, index);
      // Omission means an unrelated caller did not supply target metadata.
      // A supplied empty map intentionally clears legacy/removed identities.
      const identity = data.pageTargetCache
        ? data.pageTargetCache.get(page.url)
        : previousTargets.get(pageId) ?? previousTargets.get(page.url);
      if (identity) pageTargetCache.push([pageId, identity]);
    }
    const sessionData: SessionData = {
      id: "latest_session",
      schemaVersion: CURRENT_SESSION_SCHEMA_VERSION,
      pages: storedPages,
      currentPage: data.currentPage,
      bubbleCache,
      pageTargetCache,
      translatedAssetIds,
      renderPolicyVersion: TEXT_RENDER_POLICY_VERSION,
      updatedAt: Date.now(),
    };

    sessionStore.put(sessionData);

    // Garbage-collect translated assets that no longer belong to any page
    // (invalidated, replaced or removed pages).
    for (const assetId of existingAssetKeys) {
      if (!assetId.startsWith("translated_") && !assetId.startsWith("source_")) continue;
      if (referencedAssetIds.has(assetId)) continue;
      assetStore.delete(assetId);
    }

    await txDone;
  } catch (err) {
    console.warn("Failed to save project session to IndexedDB", err);
    throw err;
  } finally {
    db?.close?.();
  }
};

export const purgeOrphanAssets = async (): Promise<number> => {
  let db: IDBDatabase | undefined;
  try {
    db = await openDB();
    const readTx = db.transaction([STORE_NAME, ASSET_STORE_NAME], "readonly");
    const readDone = transactionDone(readTx);
    const data = await requestResult<SessionData | undefined>(
      readTx.objectStore(STORE_NAME).get("latest_session"),
    );
    const keys = await requestResult<IDBValidKey[]>(
      readTx.objectStore(ASSET_STORE_NAME).getAllKeys(),
    );
    await readDone;

    const referenced = new Set(
      (data?.translatedAssetIds ?? []).map(([, assetId]) => assetId),
    );
    const orphans = keys
      .map(String)
      .filter((id) => id.startsWith("translated_") && !referenced.has(id));
    if (orphans.length === 0) return 0;

    const writeTx = db.transaction(ASSET_STORE_NAME, "readwrite");
    const writeDone = transactionDone(writeTx);
    const store = writeTx.objectStore(ASSET_STORE_NAME);
    for (const assetId of orphans) {
      store.delete(assetId);
    }
    await writeDone;
    return orphans.length;
  } catch (err) {
    console.warn("Failed to purge orphan assets from IndexedDB", err);
    return 0;
  } finally {
    db?.close?.();
  }
};

export interface ProjectSessionPage {
  id?: string;
  url: string;
  name: string;
  originUrl?: string;
  readerImageUrl?: string;
  exportSource?: PageExportSource;
  unrecoverableSource?: boolean;
  sourceFingerprint?: string;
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

export const clearProjectSession = async (): Promise<void> => {
  let db: IDBDatabase | undefined;
  try {
    db = await openDB();
    const tx = db.transaction(
      [STORE_NAME, CLEANING_STORE_NAME, ASSET_STORE_NAME],
      "readwrite",
    );
    const done = transactionDone(tx);

    tx.objectStore(STORE_NAME).delete("latest_session");
    tx.objectStore(CLEANING_STORE_NAME).clear();
    tx.objectStore(ASSET_STORE_NAME).clear();
    await done;
  } catch (err) {
    console.warn("Failed to clear project session from IndexedDB", err);
  } finally {
    db?.close?.();
  }
};

export const exportPortableProjectBundle = async (): Promise<PortableProjectBundle | null> => {
  const session = await loadProjectSession();
  if (!session || session.pages.length === 0) return null;

  const portablePages: PortableProjectBundle["pages"] = [];
  const urlRemap = new Map<string, string>();

  for (const page of session.pages) {
    let durableUrl = page.url;
    if (durableUrl.startsWith("blob:") && page.id && pageBlobStore.has(page.id)) {
      const blob = pageBlobStore.get(page.id);
      if (blob) {
        durableUrl = await blobToDataUrl(blob, blob.type);
      }
    }
    urlRemap.set(page.url, durableUrl);
    portablePages.push({
      id: page.id,
      url: durableUrl,
      name: page.name,
      originUrl: page.originUrl,
      readerImageUrl: page.readerImageUrl,
      exportSource: page.exportSource,
      sourceFingerprint: page.sourceFingerprint,
    });
  }

  const bubbleCache: [string, TranslatedBubble[]][] = [];
  for (const [pageUrl, bubbles] of session.bubbleCache.entries()) {
    const mappedUrl = urlRemap.get(pageUrl) ?? pageUrl;
    const cleanBubbles = bubbles.map((b) => {
      const copy = { ...b };
      delete copy.render;
      return copy;
    });
    bubbleCache.push([mappedUrl, cleanBubbles]);
  }

  const pageTargetCache: [string, PageTargetIdentity][] = [];
  for (const [pageUrl, identity] of session.pageTargetCache.entries()) {
    pageTargetCache.push([urlRemap.get(pageUrl) ?? pageUrl, identity]);
  }

  const translatedImageCache: [string, string][] = [];
  for (const [pageUrl, dataUrl] of session.translatedImageCache.entries()) {
    if (typeof dataUrl === "string" && dataUrl.startsWith("data:")) {
      translatedImageCache.push([urlRemap.get(pageUrl) ?? pageUrl, dataUrl]);
    }
  }

  let pronounMatrix: unknown[] | undefined = undefined;
  if (typeof window !== "undefined") {
    try {
      const saved = localStorage.getItem("superk:pronoun-matrix");
      if (saved) pronounMatrix = JSON.parse(saved);
    } catch {}
  }

  const cleaningResults: [string, PortableCleaningResultEntry][] = [];
  try {
    const cleaningMetaMap = await loadCleaningResultsMetadata();
    for (const [pageUrl, metadata] of cleaningMetaMap.entries()) {
      const mappedUrl = urlRemap.get(pageUrl) ?? pageUrl;
      const assets = await loadCleaningResultAssets(metadata);
      const entry: PortableCleaningResultEntry = {
        metadata: { ...metadata, pageUrl: mappedUrl },
      };
      if (assets.cleanBlob && assets.cleanBlob.size > 0) {
        entry.cleanDataUrl = await blobToDataUrl(assets.cleanBlob, assets.cleanBlob.type || "image/png");
      }
      if (assets.maskBlob && assets.maskBlob.size > 0) {
        entry.maskDataUrl = await blobToDataUrl(assets.maskBlob, assets.maskBlob.type || "image/png");
      }
      if (assets.reviewMaskBlob && assets.reviewMaskBlob.size > 0) {
        entry.reviewMaskDataUrl = await blobToDataUrl(
          assets.reviewMaskBlob,
          assets.reviewMaskBlob.type || "image/png",
        );
      }
      if (assets.protectedMaskBlob && assets.protectedMaskBlob.size > 0) {
        entry.protectedMaskDataUrl = await blobToDataUrl(
          assets.protectedMaskBlob,
          assets.protectedMaskBlob.type || "image/png",
        );
      }
      cleaningResults.push([mappedUrl, entry]);
    }
  } catch (err) {
    console.warn("Failed to export cleaning results into portable bundle", err);
  }

  return {
    format: "superk-project-v1",
    schemaVersion: CURRENT_BUNDLE_SCHEMA_VERSION,
    exportedAt: Date.now(),
    currentPage: session.currentPage,
    pages: portablePages,
    bubbleCache,
    pageTargetCache,
    translatedImageCache,
    pronounMatrix,
    ...(cleaningResults.length > 0 ? { cleaningResults } : {}),
  };
};

export const importPortableProjectBundle = async (
  rawJson: string,
): Promise<LoadedProjectSession | null> => {
  const bundle = migratePortableBundle(JSON.parse(rawJson));

  if (Array.isArray(bundle.pronounMatrix) && typeof window !== "undefined") {
    try {
      localStorage.setItem("superk:pronoun-matrix", JSON.stringify(bundle.pronounMatrix));
    } catch {}
  }

  await saveProjectSession({
    pages: bundle.pages,
    currentPage: bundle.currentPage,
    bubbleCache: new Map(bundle.bubbleCache),
    pageTargetCache: new Map(bundle.pageTargetCache),
    translatedImageCache: new Map(bundle.translatedImageCache),
  });

  if (Array.isArray(bundle.cleaningResults) && bundle.cleaningResults.length > 0) {
    for (const [pageUrl, entry] of bundle.cleaningResults) {
      if (!entry || !entry.metadata) continue;
      const assetIds = await saveCleaningAssets(
        pageUrl,
        {
          cleanBlob: entry.cleanDataUrl ? dataUrlToBlob(entry.cleanDataUrl) : undefined,
          maskBlob: entry.maskDataUrl ? dataUrlToBlob(entry.maskDataUrl) : undefined,
          reviewMaskBlob: entry.reviewMaskDataUrl ? dataUrlToBlob(entry.reviewMaskDataUrl) : undefined,
          protectedMaskBlob: entry.protectedMaskDataUrl
            ? dataUrlToBlob(entry.protectedMaskDataUrl)
            : undefined,
        },
        entry.metadata.pageId,
      );
      await saveCleaningResultMetadata({
        ...entry.metadata,
        pageUrl,
        ...assetIds,
      });
    }
  }

  return loadProjectSession();
};
