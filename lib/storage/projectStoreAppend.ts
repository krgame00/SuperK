// IndexedDB incremental page-append helper for projectStore

import type { TranslatedBubble } from "../translationOverlay";
import { createPageTargetIdentity, type PageTargetIdentity } from "../translation/pageEligibility";
import { TEXT_RENDER_POLICY_VERSION } from "../colorMatching/resolveTextStyle";
import {
  ASSET_STORE_NAME,
  STORE_NAME,
  dataUrlToBlob,
  openDB,
  requestResult,
  transactionDone,
  type SessionData,
} from "./projectStoreDb";
import { CURRENT_SESSION_SCHEMA_VERSION } from "./projectStoreMigrations";
import { getActiveProjectId } from "./activeProjectScope";

export interface AppendPagePayload {
  targetIdentity?: PageTargetIdentity;
  sourceFingerprint?: string;
  pageUrl: string;
  name?: string;
  cleanUrl?: string;
  bubbles?: TranslatedBubble[];
  originUrl?: string;
  readerImageUrl?: string;
}

export const appendPageToProjectSession = async (
  payload: AppendPagePayload,
): Promise<{ pageIndex: number; totalPages: number }> => {
  const db = await openDB();
  const tx = db.transaction([STORE_NAME, ASSET_STORE_NAME], "readwrite");
  const done = transactionDone(tx);
  const sessionStore = tx.objectStore(STORE_NAME);
  const assetStore = tx.objectStore(ASSET_STORE_NAME);

  const rawSession = await requestResult<SessionData | undefined>(
    sessionStore.get("latest_session"),
  );

  let pages: { url: string; name: string; originUrl?: string; readerImageUrl?: string; sourceFingerprint?: string }[] = [];
  let bubbleCacheMap = new Map<string, TranslatedBubble[]>();
  let translatedAssetIds: [string, string][] = [];

  if (rawSession && Array.isArray(rawSession.pages)) {
    pages = [...rawSession.pages];
    if (Array.isArray(rawSession.bubbleCache)) {
      bubbleCacheMap = new Map(rawSession.bubbleCache);
    }
    if (Array.isArray(rawSession.translatedAssetIds)) {
      translatedAssetIds = [...rawSession.translatedAssetIds];
    }
  }

  let pageIndex = pages.findIndex((p) => p.url === payload.pageUrl);
  if (pageIndex === -1) {
    pageIndex = pages.length;
    pages.push({
      url: payload.pageUrl,
      name: payload.name || `Page ${pages.length + 1}`,
      originUrl: payload.originUrl,
      readerImageUrl: payload.readerImageUrl,
      sourceFingerprint: payload.sourceFingerprint,
    });
  } else if (payload.originUrl) {
    pages[pageIndex].originUrl = payload.originUrl;
  }
  if (payload.readerImageUrl) pages[pageIndex].readerImageUrl = payload.readerImageUrl;
  if (payload.sourceFingerprint && /^[a-f0-9]{64}$/.test(payload.sourceFingerprint)) pages[pageIndex].sourceFingerprint = payload.sourceFingerprint;

  if (Array.isArray(payload.bubbles)) {
    const cleanBubbles = payload.bubbles.map((b) => {
      const copy = { ...b };
      delete copy.render;
      return copy as TranslatedBubble;
    });
    bubbleCacheMap.set(payload.pageUrl, cleanBubbles);
  }

  let cleanDataUrl = payload.cleanUrl;
  if (
    cleanDataUrl &&
    !cleanDataUrl.startsWith("data:") &&
    !cleanDataUrl.startsWith("blob:") &&
    !cleanDataUrl.startsWith("http")
  ) {
    cleanDataUrl = `data:image/png;base64,${cleanDataUrl}`;
  }

  if (cleanDataUrl && cleanDataUrl.startsWith("data:")) {
    const assetId = `translated_${encodeURIComponent(payload.pageUrl)}`;
    const blob = dataUrlToBlob(cleanDataUrl);
    assetStore.put({
      id: assetId,
      mimeType: blob.type || "image/png",
      blob,
      createdAt: Date.now(),
    });
    const existingAssetIdx = translatedAssetIds.findIndex(
      ([url]) => url === payload.pageUrl,
    );
    if (existingAssetIdx >= 0) {
      translatedAssetIds[existingAssetIdx] = [payload.pageUrl, assetId];
    } else {
      translatedAssetIds.push([payload.pageUrl, assetId]);
    }
  }

  const targetCache = new Map(rawSession?.pageTargetCache ?? []);
  const validatedTarget = payload.targetIdentity && createPageTargetIdentity(payload.targetIdentity.targetId);
  if (validatedTarget && validatedTarget.policyVersion === payload.targetIdentity?.policyVersion) {
    const pageKey = (pages[pageIndex] as {id?:string}).id ?? payload.pageUrl;
    targetCache.set(pageKey,payload.targetIdentity!);
  }
  const updatedSession: SessionData = {
    id: "latest_session",
    projectId: rawSession?.projectId ?? getActiveProjectId(),
    schemaVersion: CURRENT_SESSION_SCHEMA_VERSION,
    pages,
    currentPage: pageIndex,
    bubbleCache: Array.from(bubbleCacheMap.entries()),
    pageTargetCache: Array.from(targetCache.entries()),
    translatedAssetIds,
    // Keep the previous record's claim so the next load does not discard renders
    // made under the current policy. Only this path writes a record without it.
    renderPolicyVersion: rawSession?.renderPolicyVersion ?? TEXT_RENDER_POLICY_VERSION,
    updatedAt: Date.now(),
  };

  sessionStore.put(updatedSession);
  await done;

  return {
    pageIndex,
    totalPages: pages.length,
  };
};
