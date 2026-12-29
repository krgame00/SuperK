import { normalizePageExportSource, type PageExportSource } from "../export/pageSource";
import type { TranslatedBubble } from "../translationOverlay";
import type { PageTargetIdentity } from "../translation/pageEligibility";
import { pageBlobStore } from "../lifecycle/pageBlobStore";
import { TEXT_RENDER_POLICY_VERSION, usesAutoSourceFill, needsWhiteArtworkPolicyRefresh } from "../colorMatching/resolveTextStyle";
import { needsSourceOutlineRefresh } from "../colorMatching/outlineMigration";
import { SOURCE_OUTLINE_VERSION } from "../colorMatching/sourceOutlineEvidence";
import {
  ASSET_STORE_NAME,
  CLEANING_STORE_NAME,
  STORE_NAME,
  dataUrlToBytes,
  legacyPageId,
  openDB,
  requestResult,
  transactionDone,
  type SessionData,
  type StoredAsset,
  type StoredCleaningResult,
  type StoredSourceAsset,
} from "./projectStoreDb";
import { CURRENT_SESSION_SCHEMA_VERSION } from "./projectStoreMigrations";
import { getActiveProjectId } from "./activeProjectScope";

export const saveProjectSession = async (
  data: {
    pages: { id?: string; url: string; name: string; originUrl?: string; readerImageUrl?: string; exportSource?: PageExportSource; sourceFingerprint?: string; imageHash?: string; duplicatePolicy?: "shared" | "independent"; duplicateOfPageId?: string }[];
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
          imageHash: page.imageHash,
          duplicatePolicy: page.duplicatePolicy,
          duplicateOfPageId: page.duplicateOfPageId,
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
      const currentBubbles = data.bubbleCache.get(pageUrl) ?? [];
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
          hasValidImage = false;
        }
      }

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
        const previousAssetId = previousAssetIds.get(pageId ?? "")
          ?? previousAssetIds.get(pageUrl);
        if (!previousAssetId) continue;
        translatedAssetIds.push([pageId ?? pageUrl, previousAssetId]);
        referencedAssetIds.add(previousAssetId);
      }
    }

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
      const identity = data.pageTargetCache
        ? data.pageTargetCache.get(page.url)
        : previousTargets.get(pageId) ?? previousTargets.get(page.url);
      if (identity) pageTargetCache.push([pageId, identity]);
    }
    const sessionData: SessionData = {
      id: "latest_session",
      projectId: getActiveProjectId(),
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

    for (const assetId of existingAssetKeys) {
      if (!assetId.startsWith("translated_") && !assetId.startsWith("source_")) continue;
      if (referencedAssetIds.has(assetId)) continue;
      assetStore.delete(assetId);
    }

    await txDone;
  } catch (err) {
    console.warn("Failed to save project session to IndexedDB", err);
    throw err;
  }
};

const MANAGED_ASSET_PREFIXES = [
  "translated_",
  "source_",
  "clean_",
  "mask_",
  "review_mask_",
  "protected_mask_",
] as const;

function isManagedAssetId(id: string): boolean {
  return MANAGED_ASSET_PREFIXES.some((prefix) => id.startsWith(prefix));
}

export const purgeOrphanAssets = async (): Promise<number> => {
  let db: IDBDatabase | undefined;
  try {
    db = await openDB();
    const readTx = db.transaction([STORE_NAME, CLEANING_STORE_NAME, ASSET_STORE_NAME], "readonly");
    const readDone = transactionDone(readTx);
    const [data, cleaningRows, keys] = await Promise.all([
      requestResult<SessionData | undefined>(readTx.objectStore(STORE_NAME).get("latest_session")),
      requestResult<StoredCleaningResult[]>(
        readTx.objectStore(CLEANING_STORE_NAME).getAll() as IDBRequest<StoredCleaningResult[]>,
      ),
      requestResult<IDBValidKey[]>(readTx.objectStore(ASSET_STORE_NAME).getAllKeys()),
    ]);
    await readDone;

    const referenced = new Set<string>();
    for (const [, assetId] of data?.translatedAssetIds ?? []) {
      if (assetId) referenced.add(assetId);
    }
    for (const page of data?.pages ?? []) {
      if (page.sourceAssetId) referenced.add(page.sourceAssetId);
      if (page.id) referenced.add(`source_${page.id}`);
      if (typeof page.url === "string" && page.url.startsWith("asset:")) {
        referenced.add(page.url.slice("asset:".length));
      }
    }
    for (const row of cleaningRows ?? []) {
      if (row.cleanAssetId) referenced.add(row.cleanAssetId);
      if (row.maskAssetId) referenced.add(row.maskAssetId);
      if (row.reviewMaskAssetId) referenced.add(row.reviewMaskAssetId);
      if (row.protectedMaskAssetId) referenced.add(row.protectedMaskAssetId);
      const keysForRow = [row.pageId, encodeURIComponent(row.pageUrl)].filter(Boolean) as string[];
      for (const k of keysForRow) {
        referenced.add(`clean_${k}`);
        referenced.add(`mask_${k}`);
        referenced.add(`review_mask_${k}`);
        referenced.add(`protected_mask_${k}`);
      }
    }

    const orphans = keys
      .map(String)
      .filter((id) => isManagedAssetId(id) && !referenced.has(id));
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
  }
};
