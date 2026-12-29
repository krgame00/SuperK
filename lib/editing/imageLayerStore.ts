"use client";

import type { ImageLayer } from "./commands";
import {
  getActiveProjectId,
  scopedIndexedDbRecordId,
  scopedStorageKey,
} from "../storage/activeProjectScope";

const IMAGE_LAYERS_KEY = "superk:image-layers";
const DB_NAME = "SuperKImageLayersDB";
const DB_VERSION = 1;
const STORE_NAME = "image_layers";

export function getImageLayersStorageKey(projectId?: string): string {
  return scopedStorageKey(IMAGE_LAYERS_KEY, projectId);
}

let memoryCache: Record<string, ImageLayer[]> | null = null;
let memoryCacheKey: string | null = null;
let debounceTimeout: ReturnType<typeof setTimeout> | null = null;
let cachedDb: IDBDatabase | null = null;
let cachedIndexedDbFactory: IDBFactory | null = null;
let storageListenerAttached = false;

function ensureCrossTabStorageListener(): void {
  if (storageListenerAttached || typeof window === "undefined") return;
  storageListenerAttached = true;
  window.addEventListener("storage", (event) => {
    if (!event.key || event.key === IMAGE_LAYERS_KEY || event.key.startsWith(`${IMAGE_LAYERS_KEY}:`)) {
      memoryCache = null;
    }
  });
}

function revokeBlobUrl(url?: string): void {
  if (url && url.startsWith("blob:") && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignore revoke failure
    }
  }
}

export function normalizePageKey(key: string): string {
  if (!key) return "page_0";
  if (key.startsWith("data:")) return key;
  try {
    const url = new URL(key);
    return url.pathname.split("/").pop() || key;
  } catch {
    return key;
  }
}

function openDB(): Promise<IDBDatabase> {
  const currentFactory = typeof window !== "undefined" ? window.indexedDB : null;
  if (cachedDb && currentFactory && cachedIndexedDbFactory === currentFactory) {
    return Promise.resolve(cachedDb);
  }
  if (cachedDb && cachedIndexedDbFactory !== currentFactory) {
    cachedDb = null;
    cachedIndexedDbFactory = null;
  }
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !window.indexedDB) {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => {
      cachedDb = req.result;
      cachedIndexedDbFactory = currentFactory;
      cachedDb.onclose = () => {
        cachedDb = null;
        cachedIndexedDbFactory = null;
      };
      cachedDb.onversionchange = () => {
        cachedDb?.close();
        cachedDb = null;
        cachedIndexedDbFactory = null;
      };
      resolve(cachedDb);
    };
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
  });
}

export async function flushImageLayersToIndexedDB(projectId?: string): Promise<void> {
  if (typeof window === "undefined" || !window.indexedDB) return;
  const resolvedProjectId = projectId ?? getActiveProjectId();
  try {
    const db = await openDB();
    const data = readAllImageLayers(resolvedProjectId);
    const recordId = scopedIndexedDbRecordId("all", resolvedProjectId);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const req = store.put({ id: recordId, layers: data });
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Graceful fallback if IndexedDB is blocked or quota exceeded
  }
}

export async function loadImageLayersFromIndexedDB(
  projectId?: string,
): Promise<Record<string, ImageLayer[]>> {
  const resolvedProjectId = projectId ?? getActiveProjectId();
  const storageKey = getImageLayersStorageKey(resolvedProjectId);
  if (typeof window === "undefined" || !window.indexedDB) {
    return readAllImageLayers(resolvedProjectId);
  }
  try {
    const db = await openDB();
    const recordId = scopedIndexedDbRecordId("all", resolvedProjectId);
    const result = await new Promise<{ id: string; layers: Record<string, ImageLayer[]> } | null>(
      (resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(recordId);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => reject(req.error);
      },
    );
    if (result?.layers) {
      const restored = { ...readAllImageLayers(resolvedProjectId), ...result.layers };
      for (const pageKey of Object.keys(restored)) {
        const layers = restored[pageKey];
        if (Array.isArray(layers)) {
          for (const layer of layers) {
            if (layer.blob && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
              try {
                revokeBlobUrl(layer.src);
                layer.src = URL.createObjectURL(layer.blob);
              } catch {
                // Keep existing layer.src if recreation fails
              }
            }
          }
        }
      }
      memoryCache = restored;
      memoryCacheKey = storageKey;
      return memoryCache;
    }
  } catch {
    // Fall back to memoryCache or localStorage
  }
  return readAllImageLayers(resolvedProjectId);
}

export function readAllImageLayers(projectId?: string): Record<string, ImageLayer[]> {
  ensureCrossTabStorageListener();
  const storageKey = getImageLayersStorageKey(projectId);
  if (memoryCache && memoryCacheKey === storageKey) return memoryCache;
  if (memoryCacheKey !== storageKey) {
    memoryCache = null;
    memoryCacheKey = storageKey;
  }
  if (typeof window === "undefined" || !window.localStorage) return {};
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    memoryCache = parsed;
    memoryCacheKey = storageKey;
    return parsed;
  } catch {
    return {};
  }
}

export function readPageImageLayers(pageKey: string, projectId?: string): ImageLayer[] {
  const all = readAllImageLayers(projectId);
  const normalized = normalizePageKey(pageKey);
  return all[normalized] ?? all[pageKey] ?? [];
}

export function savePageImageLayers(
  pageKey: string,
  layers: ImageLayer[],
  projectId?: string,
): void {
  const resolvedProjectId = projectId ?? getActiveProjectId();
  const storageKey = getImageLayersStorageKey(resolvedProjectId);
  const normalized = normalizePageKey(pageKey);
  const all = { ...readAllImageLayers(resolvedProjectId) };
  const previousLayers =
    memoryCacheKey === storageKey
      ? memoryCache?.[normalized] ?? memoryCache?.[pageKey] ?? []
      : [];
  const remainingSrcs = new Set(layers.map((l) => l.src));
  for (const prev of previousLayers) {
    if (prev.src && !remainingSrcs.has(prev.src)) {
      revokeBlobUrl(prev.src);
    }
  }

  if (layers.length > 0) {
    all[normalized] = layers;
    if (normalized !== pageKey) delete all[pageKey];
  } else {
    delete all[normalized];
    delete all[pageKey];
  }
  memoryCache = all;
  memoryCacheKey = storageKey;

  if (typeof window !== "undefined" && window.localStorage) {
    try {
      // Save metadata to localStorage without attempting to serialize native Blob handles
      const metadataOnly: Record<string, Array<Omit<ImageLayer, "blob">>> = {};
      for (const [pk, list] of Object.entries(all)) {
        if (pk.startsWith("data:") && pk.length > 256) continue;
        metadataOnly[pk] = list.map(({ blob, ...rest }) => {
          void blob;
          return rest;
        });
      }
      localStorage.setItem(storageKey, JSON.stringify(metadataOnly));
    } catch {
      // Quota exceeded: data remains safe in memoryCache and will flush to IndexedDB below
    }
  }

  if (debounceTimeout) clearTimeout(debounceTimeout);
  debounceTimeout = setTimeout(() => {
    flushImageLayersToIndexedDB(resolvedProjectId).catch(() => {});
  }, 150);
}

export function clearAllImageLayers(projectId?: string): void {
  const resolvedProjectId = projectId ?? getActiveProjectId();
  const storageKey = getImageLayersStorageKey(resolvedProjectId);
  if (memoryCache && memoryCacheKey === storageKey) {
    for (const list of Object.values(memoryCache)) {
      if (Array.isArray(list)) {
        for (const layer of list) {
          revokeBlobUrl(layer.src);
        }
      }
    }
    memoryCache = null;
    memoryCacheKey = null;
  }
  if (debounceTimeout) {
    clearTimeout(debounceTimeout);
    debounceTimeout = null;
  }
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      localStorage.removeItem(storageKey);
    } catch {}
  }
  if (typeof window !== "undefined" && window.indexedDB) {
    const recordId = scopedIndexedDbRecordId("all", resolvedProjectId);
    openDB()
      .then((db) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(recordId);
      })
      .catch(() => {});
  }
}
