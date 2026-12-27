export const ACTIVE_PROJECT_ID_STORAGE_KEY = "superk:active-project-id";
export const DEFAULT_PROJECT_SCOPE_ID = "default";

function getSafeStorage(): Storage | null {
  try {
    if (typeof globalThis !== "undefined" && globalThis.localStorage) {
      return globalThis.localStorage;
    }
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function sanitizeProjectId(raw: unknown): string {
  if (typeof raw !== "string") return DEFAULT_PROJECT_SCOPE_ID;
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .slice(0, 64);
  return cleaned || DEFAULT_PROJECT_SCOPE_ID;
}

export function getActiveProjectId(): string {
  const storage = getSafeStorage();
  if (!storage) return DEFAULT_PROJECT_SCOPE_ID;
  try {
    return sanitizeProjectId(storage.getItem(ACTIVE_PROJECT_ID_STORAGE_KEY));
  } catch {
    return DEFAULT_PROJECT_SCOPE_ID;
  }
}

export function setActiveProjectId(projectId: string): string {
  const normalized = sanitizeProjectId(projectId);
  const storage = getSafeStorage();
  if (storage) {
    try {
      if (normalized === DEFAULT_PROJECT_SCOPE_ID) {
        storage.removeItem(ACTIVE_PROJECT_ID_STORAGE_KEY);
      } else {
        storage.setItem(ACTIVE_PROJECT_ID_STORAGE_KEY, normalized);
      }
    } catch {
      // Ignore storage quota or private-mode errors gracefully.
    }
  }
  return normalized;
}

export function createNewProjectId(): string {
  return `proj_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function scopedStorageKey(
  baseKey: string,
  projectId: string = getActiveProjectId(),
): string {
  const normalized = sanitizeProjectId(projectId);
  return normalized === DEFAULT_PROJECT_SCOPE_ID
    ? baseKey
    : `${baseKey}:${normalized}`;
}

export function scopedIndexedDbRecordId(
  baseId: string,
  projectId: string = getActiveProjectId(),
): string {
  const normalized = sanitizeProjectId(projectId);
  return normalized === DEFAULT_PROJECT_SCOPE_ID
    ? baseId
    : `${baseId}:${normalized}`;
}
