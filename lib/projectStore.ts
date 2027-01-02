// IndexedDB helper for Manga Translator project state and blob asset persistence

import type { TranslatedBubble } from "./translationOverlay";
import type { PageTargetIdentity } from "./translation/pageEligibility";
import { pageBlobStore } from "./lifecycle/pageBlobStore";
import { blobToDataUrl } from "./imageDataUrl";
import {
  dataUrlToBlob,
  deleteAsset,
  loadAsset,
  saveAsset,
  transactionDone,
  type StoredAsset,
  type StoredCleaningResult,
} from "./storage/projectStoreDb";
import {
  deleteCleaningResultForPage,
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
  migratePortableBundle,
  type PortableCleaningResultEntry,
  type PortableProjectBundle,
} from "./storage/projectStoreMigrations";
import {
  clearProjectSession,
  purgeOrphanAssets,
  saveProjectSession,
} from "./storage/projectStoreWrite";
import {
  loadProjectSession,
  type LoadedProjectSession,
  type ProjectSessionPage,
} from "./storage/projectStoreRead";
import {
  createNewProjectId,
  getActiveProjectId,
  setActiveProjectId,
} from "./storage/activeProjectScope";
import {
  PRONOUN_MATRIX_STORAGE_KEY,
  getPronounMatrixStorageKey,
} from "./translation/pronounMatrix";
import {
  GLOSSARY_STORAGE_KEY,
  getGlossaryStorageKey,
} from "./translation/glossary";
import {
  loadStoryContextState,
  saveStoryContextState,
  type StoryContextState,
} from "./storyContextStore";

export {
  appendPageToProjectSession,
  blobToDataUrl,
  clearProjectSession,
  dataUrlToBlob,
  deleteAsset,
  deleteCleaningResultForPage,
  loadAsset,
  loadCleaningResultAssets,
  loadCleaningResultsMetadata,
  loadProjectSession,
  purgeOrphanAssets,
  saveAsset,
  saveCleaningAssets,
  saveCleaningResultMetadata,
  saveProjectSession,
  transactionDone,
  type AppendPagePayload,
  type LoadedProjectSession,
  type PortableProjectBundle,
  type ProjectSessionPage,
  type StoredAsset,
  type StoredCleaningResult,
};

export interface ExportPortableBundleOptions {
  /** Abort before encoding base64 strings if estimated raw payload exceeds this byte cap. */
  maxRawBytes?: number;
  /**
   * When true, omits raw source/translated/cleaning binary image payloads so large
   * multi-hundred-MB chapters still produce a compact `.superk` backup of pages,
   * translated bubbles, target identities, pronoun matrix, and cleaning metadata.
   */
  metadataOnly?: boolean;
}

export const exportPortableProjectBundle = async (
  options: ExportPortableBundleOptions = {},
): Promise<PortableProjectBundle | null> => {
  const maxRawBytes = options.maxRawBytes;
  const metadataOnly = options.metadataOnly === true;
  if (
    !metadataOnly &&
    typeof maxRawBytes === "number" &&
    pageBlobStore.getTotalSizeBytes() > maxRawBytes
  ) {
    return null;
  }

  const session = await loadProjectSession(
    metadataOnly
      ? { maxEagerTranslatedPages: 0, maxEagerTranslatedBytes: 0, preserveLiveBlobs: true }
      : typeof maxRawBytes === "number"
        ? { preserveLiveBlobs: true }
        : {
            maxEagerTranslatedPages: Number.POSITIVE_INFINITY,
            maxEagerTranslatedBytes: Number.POSITIVE_INFINITY,
            preserveLiveBlobs: true,
          },
  );
  if (!session || session.pages.length === 0) return null;

  let accumulatedRawBytes = 0;
  const exceedsBudget = (addedBytes: number): boolean => {
    accumulatedRawBytes += addedBytes;
    return typeof maxRawBytes === "number" && accumulatedRawBytes > maxRawBytes;
  };

  const portablePages: PortableProjectBundle["pages"] = [];
  const urlRemap = new Map<string, string>();
  const durableUrlByPageId = new Map<string, string>();

  for (const page of session.pages) {
    let durableUrl = page.url;
    if (metadataOnly) {
      if (durableUrl.startsWith("blob:") || durableUrl.startsWith("data:")) {
        durableUrl = page.id ? `asset:source_${page.id}` : page.name;
      }
    } else if (durableUrl.startsWith("blob:") && page.id && pageBlobStore.has(page.id)) {
      const blob = pageBlobStore.get(page.id);
      if (blob) {
        if (exceedsBudget(blob.size)) return null;
        durableUrl = await blobToDataUrl(blob, blob.type);
      }
    } else if (durableUrl.startsWith("data:")) {
      if (exceedsBudget(Math.round(durableUrl.length * 0.75))) return null;
    }
    urlRemap.set(page.url, durableUrl);
    if (page.id) durableUrlByPageId.set(page.id, durableUrl);
    portablePages.push({
      id: page.id,
      url: durableUrl,
      name: page.name,
      originUrl: page.originUrl,
      readerImageUrl: page.readerImageUrl,
      exportSource: page.exportSource,
      sourceFingerprint: page.sourceFingerprint,
      imageHash: page.imageHash,
      duplicatePolicy: page.duplicatePolicy,
      duplicateOfPageId: page.duplicateOfPageId,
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
  if (!metadataOnly) {
    for (const [pageUrl, dataUrl] of session.translatedImageCache.entries()) {
      if (typeof dataUrl === "string" && dataUrl.startsWith("data:")) {
        if (exceedsBudget(Math.round(dataUrl.length * 0.75))) return null;
        translatedImageCache.push([urlRemap.get(pageUrl) ?? pageUrl, dataUrl]);
      }
    }
  }

  const effectiveProjectId = session.projectId ?? getActiveProjectId();
  let pronounMatrix: unknown[] | undefined = undefined;
  let glossary: unknown[] | undefined = undefined;
  let storyContext: StoryContextState | undefined = undefined;
  if (typeof window !== "undefined") {
    try {
      const savedPronouns =
        localStorage.getItem(getPronounMatrixStorageKey(effectiveProjectId)) ??
        localStorage.getItem(PRONOUN_MATRIX_STORAGE_KEY);
      if (savedPronouns) pronounMatrix = JSON.parse(savedPronouns);
    } catch {}
    try {
      const savedGlossary =
        localStorage.getItem(getGlossaryStorageKey(effectiveProjectId)) ??
        localStorage.getItem(GLOSSARY_STORAGE_KEY);
      if (savedGlossary) glossary = JSON.parse(savedGlossary);
    } catch {}
    try {
      const loadedStory = loadStoryContextState(effectiveProjectId);
      if (
        loadedStory.enabled ||
        loadedStory.storySummary.length > 0 ||
        Object.keys(loadedStory.pages).length > 0
      ) {
        storyContext = loadedStory;
      }
    } catch {}
  }

  const cleaningResults: [string, PortableCleaningResultEntry][] = [];
  try {
    const cleaningMetaMap = await loadCleaningResultsMetadata();
    for (const [pageUrl, metadata] of cleaningMetaMap.entries()) {
      const mappedUrl =
        urlRemap.get(pageUrl) ??
        (metadata.pageId ? durableUrlByPageId.get(metadata.pageId) : undefined) ??
        pageUrl;
      const entry: PortableCleaningResultEntry = {
        metadata: { ...metadata, pageUrl: mappedUrl },
      };
      if (!metadataOnly) {
        const assets = await loadCleaningResultAssets(metadata);
        if (assets.cleanBlob && assets.cleanBlob.size > 0) {
          if (exceedsBudget(assets.cleanBlob.size)) return null;
          entry.cleanDataUrl = await blobToDataUrl(assets.cleanBlob, assets.cleanBlob.type || "image/png");
        }
        if (assets.maskBlob && assets.maskBlob.size > 0) {
          if (exceedsBudget(assets.maskBlob.size)) return null;
          entry.maskDataUrl = await blobToDataUrl(assets.maskBlob, assets.maskBlob.type || "image/png");
        }
        if (assets.reviewMaskBlob && assets.reviewMaskBlob.size > 0) {
          if (exceedsBudget(assets.reviewMaskBlob.size)) return null;
          entry.reviewMaskDataUrl = await blobToDataUrl(
            assets.reviewMaskBlob,
            assets.reviewMaskBlob.type || "image/png",
          );
        }
        if (assets.protectedMaskBlob && assets.protectedMaskBlob.size > 0) {
          if (exceedsBudget(assets.protectedMaskBlob.size)) return null;
          entry.protectedMaskDataUrl = await blobToDataUrl(
            assets.protectedMaskBlob,
            assets.protectedMaskBlob.type || "image/png",
          );
        }
      }
      cleaningResults.push([mappedUrl, entry]);
    }
  } catch (err) {
    console.warn("Failed to export cleaning results into portable bundle", err);
  }

  const bundle: PortableProjectBundle = {
    format: "superk-project-v1",
    projectId: effectiveProjectId,
    schemaVersion: CURRENT_BUNDLE_SCHEMA_VERSION,
    ...(metadataOnly ? { backupKind: "metadata-only" as const } : {}),
    exportedAt: Date.now(),
    currentPage: session.currentPage,
    pages: portablePages,
    bubbleCache,
    pageTargetCache,
    translatedImageCache,
    pronounMatrix,
    ...(Array.isArray(glossary) && glossary.length > 0 ? { glossary } : {}),
    ...(storyContext ? { storyContext } : {}),
    ...(cleaningResults.length > 0 ? { cleaningResults } : {}),
  };

  if (metadataOnly && typeof maxRawBytes === "number") {
    if (JSON.stringify(bundle).length > maxRawBytes) return null;
  }

  return bundle;
};

export const importPortableProjectBundle = async (
  rawJson: string,
): Promise<LoadedProjectSession | null> => {
  const bundle = migratePortableBundle(JSON.parse(rawJson));
  const resolvedProjectId = setActiveProjectId(bundle.projectId || createNewProjectId());

  if (typeof window !== "undefined") {
    if (Array.isArray(bundle.pronounMatrix)) {
      try {
        const serialized = JSON.stringify(bundle.pronounMatrix);
        localStorage.setItem(getPronounMatrixStorageKey(resolvedProjectId), serialized);
        localStorage.setItem(PRONOUN_MATRIX_STORAGE_KEY, serialized);
      } catch {}
    }
    if (Array.isArray(bundle.glossary)) {
      try {
        localStorage.setItem(
          getGlossaryStorageKey(resolvedProjectId),
          JSON.stringify(bundle.glossary),
        );
      } catch {}
    }
    if (bundle.storyContext && typeof bundle.storyContext === "object") {
      try {
        saveStoryContextState(bundle.storyContext as StoryContextState, resolvedProjectId);
      } catch {}
    }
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
