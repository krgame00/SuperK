// IndexedDB schema, transaction helpers, and blob asset CRUD for projectStore

import type { PageExportSource } from "../export/pageSource";
import type { BackgroundArtworkConfirmation } from "../cleaning/backgroundRemnantInspection";
import type { CleaningMode, CleaningRegion } from "../cleaning/types";
import type { TranslatedBubble } from "../translationOverlay";
import type { PageTargetIdentity } from "../translation/pageEligibility";

export const DB_NAME = "SuperKMangaTranslatorDB";
export const DB_VERSION = 3;
export const STORE_NAME = "project_session";
export const CLEANING_STORE_NAME = "cleaning_results";
export const ASSET_STORE_NAME = "assets";

export interface StoredCleaningResult {
  pageUrl: string;
  pageId?: string;
  sourceHash: string;
  sourceFingerprint?: string;
  maskFingerprint?: string;
  pipelineVersion?: string;
  revision?: number;
  jobId: string;
  regions: CleaningRegion[];
  updatedAt: number;
  cleanAssetId?: string;
  maskAssetId?: string;
  reviewMaskAssetId?: string;
  protectedMaskAssetId?: string;
  width?: number;
  height?: number;
  timingsMs?: Record<string, number | string>;
  awaitingReview?: boolean;
  cleaningMode?: CleaningMode;
  /** Artwork confirmations bound to exact candidate ids and inspection revision keys. */
  artworkConfirmations?: BackgroundArtworkConfirmation[];
  /** Whole-image inspection acknowledgements bound to the exact source, mask and evidence revision. */
  humanImageConfirmations?: { revisionKey: string; sourceFingerprint: string; maskFingerprint: string }[];
}

export interface StoredAsset {
  id: string;
  mimeType: string;
  blob: Blob;
  createdAt: number;
}

export interface StoredSourceAsset {
  id: string;
  mimeType: string;
  bytes: Uint8Array;
  createdAt: number;
}

export interface SessionData {
  id: string;
  projectId?: string;
  schemaVersion?: number;
  pages: {
    id?: string;
    url: string;
    name: string;
    originUrl?: string;
    readerImageUrl?: string;
    exportSource?: PageExportSource;
    sourceAssetId?: string;
    sourceFingerprint?: string;
    imageHash?: string;
    duplicatePolicy?: "shared" | "independent";
    duplicateOfPageId?: string;
  }[];
  currentPage: number;
  bubbleCache: [string, TranslatedBubble[]][];
  /** Keys are stable page IDs, restored to current source URLs on load. */
  pageTargetCache?: [string, PageTargetIdentity][];
  translatedAssetIds?: [string, string][];
  translatedImageCache?: [string, string][];
  renderPolicyVersion?: string;
  updatedAt: number;
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [header, payload] = dataUrl.split(",");
  const mime = header?.match(/data:([^;]+)/)?.[1] || "image/png";
  // atob first — it exists in every browser and jsdom, and jsdom's Blob
  // implementation stringifies Buffer parts into "[object Object]".
  if (typeof atob === "function") {
    try {
      const binary = atob(payload || "");
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      return new Blob([bytes], { type: mime });
    } catch {
      // payload wasn't valid base64 or had padding issues
    }
  }
  if (typeof Buffer !== "undefined" && typeof Buffer.from === "function") {
    const buffer = Buffer.from(payload || "", "base64");
    return new Blob([buffer], { type: mime });
  }
  return new Blob([payload || ""], { type: mime });
}

export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const payload = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const binary = atob(payload);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function legacyPageId(url: string, index: number): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < url.length; i++) {
    hash ^= url.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `legacy-${index}-${(hash >>> 0).toString(36)}`;
}

let cachedDbPromise: Promise<IDBDatabase> | null = null;
let cachedIndexedDbFactory: IDBFactory | null = null;
let cachedIndexedDbOpenFn: IDBFactory["open"] | null = null;

export const closeDB = (): void => {
  const pending = cachedDbPromise;
  cachedDbPromise = null;
  cachedIndexedDbFactory = null;
  cachedIndexedDbOpenFn = null;
  if (!pending) return;
  void pending
    .then((db) => {
      db.close();
    })
    .catch(() => {
      // Ignore failures when closing an already-errored open request
    });
};

export const openDB = (): Promise<IDBDatabase> => {
  const currentFactory = typeof window !== "undefined" ? window.indexedDB : null;
  const currentOpenFn = currentFactory ? currentFactory.open : null;
  if (
    cachedDbPromise &&
    currentFactory &&
    cachedIndexedDbFactory === currentFactory &&
    cachedIndexedDbOpenFn === currentOpenFn
  ) {
    return cachedDbPromise;
  }
  if (
    cachedDbPromise &&
    (cachedIndexedDbFactory !== currentFactory || cachedIndexedDbOpenFn !== currentOpenFn)
  ) {
    cachedDbPromise = null;
    cachedIndexedDbFactory = null;
    cachedIndexedDbOpenFn = null;
  }

  const promise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof window === "undefined" || !window.indexedDB) {
      reject(new Error("IndexedDB is not supported in this environment"));
      return;
    }
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => {
      if (cachedDbPromise === promise) {
        cachedDbPromise = null;
        cachedIndexedDbFactory = null;
        cachedIndexedDbOpenFn = null;
      }
      reject(request.error);
    };
    request.onsuccess = () => {
      const db = request.result;
      const invalidate = () => {
        if (cachedDbPromise === promise) {
          cachedDbPromise = null;
          cachedIndexedDbFactory = null;
          cachedIndexedDbOpenFn = null;
        }
      };
      db.onversionchange = () => {
        invalidate();
        db.close();
      };
      db.onclose = invalidate;
      const originalClose = db.close.bind(db);
      db.close = () => {
        invalidate();
        originalClose();
      };
      resolve(db);
    };

    request.onupgradeneeded = (event: IDBVersionChangeEvent) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(CLEANING_STORE_NAME)) {
        db.createObjectStore(CLEANING_STORE_NAME, { keyPath: "pageUrl" });
      }
      if (!db.objectStoreNames.contains(ASSET_STORE_NAME)) {
        db.createObjectStore(ASSET_STORE_NAME, { keyPath: "id" });
      }
    };
  });

  if (currentFactory) {
    cachedDbPromise = promise;
    cachedIndexedDbFactory = currentFactory;
    cachedIndexedDbOpenFn = currentOpenFn;
  }
  return promise;
};

export const saveAsset = async (
  id: string,
  blob: Blob,
  mimeType = "image/png",
): Promise<void> => {
  try {
    const db = await openDB();
    const tx = db.transaction(ASSET_STORE_NAME, "readwrite");
    const done = transactionDone(tx);
    const store = tx.objectStore(ASSET_STORE_NAME);
    const asset: StoredAsset = {
      id,
      mimeType: blob.type || mimeType,
      blob,
      createdAt: Date.now(),
    };
    store.put(asset);
    await done;
  } catch (err) {
    console.warn("Failed to save asset to IndexedDB", err);
  }
};

export const loadAsset = async (id: string): Promise<Blob | null> => {
  try {
    const db = await openDB();
    const tx = db.transaction(ASSET_STORE_NAME, "readonly");
    const store = tx.objectStore(ASSET_STORE_NAME);
    const asset = await requestResult<StoredAsset | StoredSourceAsset | undefined>(store.get(id));
    if (asset && "bytes" in asset && asset.bytes) {
      return new Blob([Uint8Array.from(asset.bytes)], { type: asset.mimeType });
    }
    if (!asset || !("blob" in asset) || !asset.blob) return null;
    if (
      asset.blob instanceof Blob ||
      (typeof asset.blob === "object" &&
        typeof (asset.blob as Blob).arrayBuffer === "function")
    ) {
      return asset.blob as Blob;
    }
    const blobType =
      (asset.blob as { type?: string })?.type || asset.mimeType || "image/png";
    return new Blob([asset.blob as BlobPart], { type: blobType });
  } catch (err) {
    console.warn("Failed to load asset from IndexedDB", err);
    return null;
  }
};

export const deleteAsset = async (id: string): Promise<void> => {
  try {
    const db = await openDB();
    const tx = db.transaction(ASSET_STORE_NAME, "readwrite");
    const done = transactionDone(tx);
    tx.objectStore(ASSET_STORE_NAME).delete(id);
    await done;
  } catch (err) {
    console.warn("Failed to delete asset from IndexedDB", err);
  }
};

export const transactionDone = (
  tx: IDBTransaction,
  timeoutMs: number = 4000,
): Promise<void> =>
  new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        // A transaction still running past the budget is reported as a
        // failure: silently resolving here hid later aborts (e.g.
        // QuotaExceeded on multi-MB manga blobs) behind a fake success.
        reject(new Error(`IDBTransaction timed out after ${timeoutMs}ms`));
      }
    }, timeoutMs);

    const onDone = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve();
    };

    const onFail = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(tx.error || new Error("IDBTransaction failed"));
    };

    if (typeof tx.addEventListener === "function") {
      tx.addEventListener("complete", onDone, { once: true });
      tx.addEventListener("error", onFail, { once: true });
      tx.addEventListener("abort", onFail, { once: true });
    } else {
      tx.oncomplete = onDone;
      tx.onerror = onFail;
      tx.onabort = onFail;
    }
  });

export const requestResult = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
