// IndexedDB persistence for cleaning metadata and cleaning mask/clean blob assets

import {
  ASSET_STORE_NAME,
  CLEANING_STORE_NAME,
  loadAsset,
  openDB,
  requestResult,
  transactionDone,
  type StoredAsset,
  type StoredCleaningResult,
} from "./projectStoreDb";

export const saveCleaningResultMetadata = async (
  result: StoredCleaningResult,
): Promise<void> => {
  let db: IDBDatabase | undefined;
  try {
    db = await openDB();
    let shouldWrite = true;
    try {
      const readTx = db.transaction(CLEANING_STORE_NAME, "readonly");
      const readDone = transactionDone(readTx);
      const existing = await requestResult<StoredCleaningResult | undefined>(
        readTx.objectStore(CLEANING_STORE_NAME).get(result.pageUrl),
      );
      await readDone;

      const existingRevision = existing?.revision ?? 0;
      const incomingRevision = result.revision ?? 0;
      if (
        existing &&
        (existingRevision > incomingRevision ||
          (existingRevision === incomingRevision && existing.updatedAt > result.updatedAt))
      ) {
        shouldWrite = false;
      }
    } catch {
      // If reading fails, proceed to write
    }

    if (!shouldWrite) return;

    const writeTx = db.transaction(CLEANING_STORE_NAME, "readwrite");
    const writeDone = transactionDone(writeTx);
    writeTx.objectStore(CLEANING_STORE_NAME).put(result);
    await writeDone;
  } catch (err) {
    console.warn("Failed to save cleaning result metadata", err);
  } finally {
    db?.close?.();
  }
};

export const loadCleaningResultsMetadata = async (): Promise<
  Map<string, StoredCleaningResult>
> => {
  let db: IDBDatabase | undefined;
  try {
    db = await openDB();
    const tx = db.transaction(CLEANING_STORE_NAME, "readonly");
    const request = tx
      .objectStore(CLEANING_STORE_NAME)
      .getAll() as IDBRequest<StoredCleaningResult[]>;
    const results = await requestResult(request);
    return new Map(results.map((result) => [result.pageUrl, result]));
  } catch (err) {
    console.warn("Failed to load cleaning result metadata", err);
    return new Map();
  } finally {
    db?.close?.();
  }
};

export const saveCleaningAssets = async (
  pageUrl: string,
  assets: {
    cleanBlob?: Blob;
    maskBlob?: Blob;
    reviewMaskBlob?: Blob;
    protectedMaskBlob?: Blob;
  },
  pageId?: string,
): Promise<{
  cleanAssetId?: string;
  maskAssetId?: string;
  reviewMaskAssetId?: string;
  protectedMaskAssetId?: string;
}> => {
  const result: {
    cleanAssetId?: string;
    maskAssetId?: string;
    reviewMaskAssetId?: string;
    protectedMaskAssetId?: string;
  } = {};

  let db: IDBDatabase | undefined;
  try {
    const assetKey = pageId || encodeURIComponent(pageUrl);
    const entriesToWrite: StoredAsset[] = [];
    const now = Date.now();
    const pendingResult: {
      cleanAssetId?: string;
      maskAssetId?: string;
      reviewMaskAssetId?: string;
      protectedMaskAssetId?: string;
    } = {};
    if (assets.cleanBlob && assets.cleanBlob.size > 0) {
      pendingResult.cleanAssetId = `clean_${assetKey}`;
      entriesToWrite.push({
        id: pendingResult.cleanAssetId,
        mimeType: assets.cleanBlob.type || "image/png",
        blob: assets.cleanBlob,
        createdAt: now,
      });
    }
    if (assets.maskBlob && assets.maskBlob.size > 0) {
      pendingResult.maskAssetId = `mask_${assetKey}`;
      entriesToWrite.push({
        id: pendingResult.maskAssetId,
        mimeType: assets.maskBlob.type || "image/png",
        blob: assets.maskBlob,
        createdAt: now,
      });
    }
    if (assets.reviewMaskBlob && assets.reviewMaskBlob.size > 0) {
      pendingResult.reviewMaskAssetId = `review_mask_${assetKey}`;
      entriesToWrite.push({
        id: pendingResult.reviewMaskAssetId,
        mimeType: assets.reviewMaskBlob.type || "image/png",
        blob: assets.reviewMaskBlob,
        createdAt: now,
      });
    }
    if (assets.protectedMaskBlob && assets.protectedMaskBlob.size > 0) {
      pendingResult.protectedMaskAssetId = `protected_mask_${assetKey}`;
      entriesToWrite.push({
        id: pendingResult.protectedMaskAssetId,
        mimeType: assets.protectedMaskBlob.type || "image/png",
        blob: assets.protectedMaskBlob,
        createdAt: now,
      });
    }
    if (entriesToWrite.length > 0) {
      db = await openDB();
      const tx = db.transaction(ASSET_STORE_NAME, "readwrite");
      const done = transactionDone(tx);
      const store = tx.objectStore(ASSET_STORE_NAME);
      for (const item of entriesToWrite) {
        store.put(item);
      }
      await done;
    }
    Object.assign(result, pendingResult);
  } catch (err) {
    console.warn("Failed to save cleaning assets to IndexedDB", err);
  } finally {
    db?.close?.();
  }

  return result;
};

export const loadCleaningResultAssets = async (
  metadata: StoredCleaningResult,
): Promise<{
  cleanBlob: Blob | null;
  maskBlob: Blob | null;
  reviewMaskBlob: Blob | null;
  protectedMaskBlob: Blob | null;
}> => {
  const assetKey = metadata.pageId || encodeURIComponent(metadata.pageUrl);
  const cleanAssetId = metadata.cleanAssetId || `clean_${assetKey}`;
  const maskAssetId = metadata.maskAssetId || `mask_${assetKey}`;
  const reviewMaskAssetId = metadata.reviewMaskAssetId || `review_mask_${assetKey}`;
  const protectedMaskAssetId = metadata.protectedMaskAssetId || `protected_mask_${assetKey}`;

  let [cleanBlob, maskBlob, reviewMaskBlob, protectedMaskBlob] = await Promise.all([
    loadAsset(cleanAssetId),
    loadAsset(maskAssetId),
    loadAsset(reviewMaskAssetId),
    loadAsset(protectedMaskAssetId),
  ]);

  if (!cleanBlob && metadata.pageId) {
    const fallbackUrlKey = `clean_${encodeURIComponent(metadata.pageUrl)}`;
    cleanBlob = await loadAsset(fallbackUrlKey);
    if (cleanBlob) {
      maskBlob = await loadAsset(`mask_${encodeURIComponent(metadata.pageUrl)}`);
      reviewMaskBlob = await loadAsset(`review_mask_${encodeURIComponent(metadata.pageUrl)}`);
      protectedMaskBlob = await loadAsset(`protected_mask_${encodeURIComponent(metadata.pageUrl)}`);
    }
  }

  return { cleanBlob, maskBlob, reviewMaskBlob, protectedMaskBlob };
};

function collectCleaningAssetIdsForKey(key: string): string[] {
  return [
    `clean_${key}`,
    `mask_${key}`,
    `review_mask_${key}`,
    `protected_mask_${key}`,
  ];
}

function collectCleaningAssetIds(row: StoredCleaningResult): string[] {
  const ids = new Set<string>();
  if (row.cleanAssetId) ids.add(row.cleanAssetId);
  if (row.maskAssetId) ids.add(row.maskAssetId);
  if (row.reviewMaskAssetId) ids.add(row.reviewMaskAssetId);
  if (row.protectedMaskAssetId) ids.add(row.protectedMaskAssetId);
  if (row.pageId) {
    for (const id of collectCleaningAssetIdsForKey(row.pageId)) ids.add(id);
  }
  for (const id of collectCleaningAssetIdsForKey(encodeURIComponent(row.pageUrl))) {
    ids.add(id);
  }
  return [...ids];
}

export const deleteCleaningResultForPage = async (
  pageUrl: string,
  pageId?: string,
): Promise<void> => {
  let db: IDBDatabase | undefined;
  try {
    db = await openDB();
    const tx = db.transaction([CLEANING_STORE_NAME, ASSET_STORE_NAME], "readwrite");
    const done = transactionDone(tx);
    const cleaningStore = tx.objectStore(CLEANING_STORE_NAME);
    const assetStore = tx.objectStore(ASSET_STORE_NAME);
    const allRows = await requestResult<StoredCleaningResult[]>(
      cleaningStore.getAll() as IDBRequest<StoredCleaningResult[]>,
    );

    const matching: StoredCleaningResult[] = [];
    const remaining: StoredCleaningResult[] = [];
    for (const row of allRows) {
      if (row.pageUrl === pageUrl || (Boolean(pageId) && row.pageId === pageId)) {
        matching.push(row);
      } else {
        remaining.push(row);
      }
    }

    for (const row of matching) {
      cleaningStore.delete(row.pageUrl);
    }

    const retainedAssetIds = new Set<string>();
    for (const row of remaining) {
      for (const id of collectCleaningAssetIds(row)) retainedAssetIds.add(id);
    }

    const candidateDeleteIds = new Set<string>();
    for (const row of matching) {
      for (const id of collectCleaningAssetIds(row)) candidateDeleteIds.add(id);
    }
    if (pageId) {
      for (const id of collectCleaningAssetIdsForKey(pageId)) candidateDeleteIds.add(id);
    }
    for (const id of collectCleaningAssetIdsForKey(encodeURIComponent(pageUrl))) {
      candidateDeleteIds.add(id);
    }

    for (const id of candidateDeleteIds) {
      if (!retainedAssetIds.has(id)) {
        assetStore.delete(id);
      }
    }

    await done;
  } catch (err) {
    console.warn("Failed to delete cleaning result for page", err);
  } finally {
    db?.close?.();
  }
};
