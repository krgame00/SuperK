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
import { setActiveProjectId } from "./activeProjectScope";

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
  projectId?: string;
  pages: ProjectSessionPage[];
  currentPage: number;
  bubbleCache: Map<string, TranslatedBubble[]>;
  pageTargetCache: Map<string, PageTargetIdentity>;
  translatedImageCache: Map<string, string>;
  updatedAt: number;
  hasUnrecoverableSources: boolean;
}

// Keep multi-page manga restores out of V8's string heap (ADR 0013).
// Below 8 MB (tiny sessions & unit tests), data: URLs preserve exact URL identity.
export const LARGE_SESSION_SOURCE_BYTES_THRESHOLD = 8 * 1024 * 1024;
export const MAX_EAGER_TRANSLATED_PAGES = 12;
export const MAX_EAGER_TRANSLATED_BYTES = 32 * 1024 * 1024;

export interface LoadProjectSessionOptions {
  maxEagerTranslatedPages?: number;
  maxEagerTranslatedBytes?: number;
  /**
   * When true (used by background disk backups / `.superk` exports), avoid
   * overwriting live `pageBlobStore` entries whose `blob:` URLs are currently
   * referenced by the active workspace UI.
   */
  preserveLiveBlobs?: boolean;
}

function assetToBlob(asset: StoredAsset | StoredSourceAsset): Blob | undefined {
  if ("bytes" in asset && asset.bytes) {
    const view = asset.bytes;
    const part: BlobPart =
      view.buffer instanceof ArrayBuffer
        ? view.byteOffset === 0 && view.byteLength === view.buffer.byteLength
          ? view.buffer
          : view.slice()
        : Uint8Array.from(view);
    return new Blob([part], { type: asset.mimeType || "image/png" });
  }
  if ("blob" in asset && asset.blob) {
    return asset.blob instanceof Blob
      ? asset.blob
      : new Blob([asset.blob as BlobPart], { type: asset.mimeType || "image/png" });
  }
  return undefined;
}

export const loadProjectSession = async (
  options: LoadProjectSessionOptions = {},
): Promise<LoadedProjectSession | null> => {
  const maxTranslatedPages = options.maxEagerTranslatedPages ?? MAX_EAGER_TRANSLATED_PAGES;
  const maxTranslatedBytes = options.maxEagerTranslatedBytes ?? MAX_EAGER_TRANSLATED_BYTES;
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
    const sourceById = new Map<string, Blob>();
    let totalSourceBytes = 0;

    for (const page of data.pages) {
      if (!page.sourceAssetId || !page.id) continue;
      const asset = await requestResult<StoredSourceAsset | StoredAsset | undefined>(
        assetStore.get(page.sourceAssetId),
      );
      const blob = asset ? assetToBlob(asset) : undefined;
      if (blob) {
        sourceById.set(page.id, blob);
        totalSourceBytes += blob.size;
      }
    }

    // Prioritize translated renders around currentPage within strict page/byte caps
    // so opening a 40+ page (1 GB+) book never explodes WebView2's V8 string heap.
    const pageIndexByKey = new Map<string, number>();
    data.pages.forEach((page, index) => {
      const id = page.id ?? legacyPageId(page.url, index);
      pageIndexByKey.set(id, index);
      pageIndexByKey.set(page.url, index);
    });
    const activeIndex = Math.max(0, Math.min(data.currentPage || 0, data.pages.length - 1));
    const orderedTranslatedIds = [...(data.translatedAssetIds ?? [])].sort(([keyA], [keyB]) => {
      const idxA = pageIndexByKey.get(keyA) ?? Number.MAX_SAFE_INTEGER;
      const idxB = pageIndexByKey.get(keyB) ?? Number.MAX_SAFE_INTEGER;
      return Math.abs(idxA - activeIndex) - Math.abs(idxB - activeIndex);
    });

    const rawAssets: Array<
      | {
          pageUrl: string;
          blob: Blob;
          mimeType: string;
        }
      | undefined
    > = [];

    // Finish all IndexedDB reads before converting a Blob. FileReader yields
    // to the event loop, which can close an otherwise idle transaction.
    let eagerTranslatedBytes = 0;
    for (const [pageUrl, assetId] of orderedTranslatedIds) {
      if (rawAssets.length >= maxTranslatedPages) break;
      const asset = await requestResult<StoredAsset | StoredSourceAsset | undefined>(
        assetStore.get(assetId),
      );
      const blob = asset ? assetToBlob(asset) : undefined;
      if (!blob) continue;
      if (
        rawAssets.length > 0 &&
        eagerTranslatedBytes + blob.size > maxTranslatedBytes
      ) {
        continue;
      }
      eagerTranslatedBytes += blob.size;
      rawAssets.push({ pageUrl, blob, mimeType: asset?.mimeType || blob.type || "image/png" });
    }

    const useObjectUrlsForSources =
      totalSourceBytes > LARGE_SESSION_SOURCE_BYTES_THRESHOLD &&
      typeof URL !== "undefined" &&
      typeof URL.createObjectURL === "function";

    const processedPages: ProjectSessionPage[] = [];
    const pageUrlById = new Map<string, string>();
    for (const [index, page] of data.pages.entries()) {
      const id = page.id ?? legacyPageId(page.url, index);
      const sourceBlob = sourceById.get(id);
      if (sourceBlob && !(options.preserveLiveBlobs && pageBlobStore.has(id))) {
        pageBlobStore.set(id, sourceBlob, sourceBlob.type);
      }
      const url = sourceBlob
        ? (useObjectUrlsForSources
            ? pageBlobStore.getOrCreateObjectUrl(id)
            : null) ?? (await blobToDataUrl(sourceBlob, sourceBlob.type))
        : page.url;
      sourceById.delete(id);
      const unrecoverableSource = page.sourceAssetId
        ? !sourceBlob
        : typeof url === "string" && (url.startsWith("blob:") || url.startsWith("asset:"));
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

    // Convert bounded warm translated blobs to Data URLs after IDB reads finish.
    for (let i = 0; i < rawAssets.length; i += 1) {
      const item = rawAssets[i];
      if (!item) continue;
      const dataUrl = await blobToDataUrl(item.blob, item.mimeType);
      translatedImageCache.set(pageUrlById.get(item.pageUrl) ?? item.pageUrl, dataUrl);
      rawAssets[i] = undefined;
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

    if (data.projectId) {
      setActiveProjectId(data.projectId);
    }

    return {
      ...(data.projectId ? { projectId: data.projectId } : {}),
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
  }
};
