// Save-location helpers: optionally let the user pick a destination folder
// for exports via the File System Access API (Chromium desktop browsers).
// Everywhere else (Firefox, Safari, mobile) exports fall back to the normal
// browser download flow.

import {
  isTauriDesktop,
  openDesktopFolderInExplorerDetailed,
  pickDesktopExportDirectoryDetailed,
  saveDesktopExportFile,
} from "@/lib/desktop/tauriBridge";

export const EXPORT_ASK_DIRECTORY_KEY = "superk_export_ask_directory";
export const EXPORT_DIRECTORY_NAME_KEY = "superk_export_directory_name";
export const EXPORT_DESKTOP_PATH_KEY = "superk_export_desktop_path";

export const isDesktopMode = (): boolean =>
  typeof window !== "undefined" && (Boolean(window.superkDesktop?.isDesktop) || isTauriDesktop());

export const getRememberedDesktopPath = (): string => {
  try {
    if (typeof window === "undefined" || !window.localStorage) return "";
    return window.localStorage.getItem(EXPORT_DESKTOP_PATH_KEY) || "";
  } catch {
    return "";
  }
};

export const setRememberedDesktopPath = (pathStr: string): void => {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    if (pathStr) window.localStorage.setItem(EXPORT_DESKTOP_PATH_KEY, pathStr);
    else window.localStorage.removeItem(EXPORT_DESKTOP_PATH_KEY);
  } catch {
    // Storage blocked.
  }
};

export const openRememberedDesktopDirectory = async (): Promise<string> => {
  if (!isDesktopMode()) return "";
  const p = getRememberedDesktopPath();
  if (!p) return "";
  if (window.superkDesktop?.openExportDirectory) {
    return await window.superkDesktop.openExportDirectory(p);
  }
  if (isTauriDesktop()) {
    const res = await openDesktopFolderInExplorerDetailed(p);
    if (!res.ok) {
      throw new Error(res.error);
    }
    return res.value;
  }
  return "";
};

let inMemoryDirectoryHandle: DirectoryHandleLike | null = null;

const IDB_NAME = "SuperKExportDB";
const IDB_STORE = "directory_handles";
const IDB_KEY = "export_directory";

async function getStoredDirectoryHandle(): Promise<DirectoryHandleLike | null> {
  if (typeof window === "undefined" || !window.indexedDB) return null;
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(IDB_NAME, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(IDB_STORE);
      };
      request.onsuccess = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.close();
          resolve(null);
          return;
        }
        const tx = db.transaction(IDB_STORE, "readonly");
        const store = tx.objectStore(IDB_STORE);
        const getReq = store.get(IDB_KEY);
        getReq.onsuccess = () => {
          db.close();
          resolve(getReq.result || null);
        };
        getReq.onerror = () => {
          db.close();
          resolve(null);
        };
      };
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function storeDirectoryHandle(handle: DirectoryHandleLike | null): Promise<void> {
  if (typeof window === "undefined" || !window.indexedDB) return;
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(IDB_NAME, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(IDB_STORE);
      };
      request.onsuccess = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.close();
          resolve();
          return;
        }
        const tx = db.transaction(IDB_STORE, "readwrite");
        const store = tx.objectStore(IDB_STORE);
        try {
          if (handle) {
            store.put(handle, IDB_KEY);
          } else {
            store.delete(IDB_KEY);
          }
        } catch {
          // If handle cannot be cloned into IndexedDB (e.g. some mocks), ignore gracefully.
        }
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          resolve();
        };
        tx.onabort = () => {
          db.close();
          resolve();
        };
      };
      request.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export const getRememberedDirectoryName = (): string => {
  if (isDesktopMode()) {
    const deskPath = getRememberedDesktopPath();
    if (deskPath) return deskPath;
  }
  try {
    if (typeof window === "undefined" || !window.localStorage) return "";
    return window.localStorage.getItem(EXPORT_DIRECTORY_NAME_KEY) || "";
  } catch {
    return "";
  }
};

export const createDesktopDirectoryHandle = (pathStr: string): DirectoryHandleLike => {
  return {
    name: pathStr,
    path: pathStr,
    isDesktop: true,
    async getFileHandle() {
      throw new Error("Desktop directory handle uses direct IPC export");
    },
  };
};

export const setRememberedDirectoryName = (name: string): void => {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    if (name) window.localStorage.setItem(EXPORT_DIRECTORY_NAME_KEY, name);
    else window.localStorage.removeItem(EXPORT_DIRECTORY_NAME_KEY);
  } catch {
    // Storage blocked.
  }
};

/**
 * Returns the currently remembered directory handle (from memory or persisted IndexedDB).
 * If permission needs to be checked/requested, it queries it.
 */
export const getRememberedDirectory = async (): Promise<DirectoryHandleLike | null> => {
  if (isDesktopMode()) {
    const deskPath = getRememberedDesktopPath();
    if (deskPath) {
      return createDesktopDirectoryHandle(deskPath);
    }
    return null;
  }
  if (inMemoryDirectoryHandle) return inMemoryDirectoryHandle;
  const stored = await getStoredDirectoryHandle();
  if (stored) {
    try {
      if (typeof stored.queryPermission === "function") {
        const perm = await stored.queryPermission({ mode: "readwrite" });
        if (perm === "granted") {
          inMemoryDirectoryHandle = stored;
          return stored;
        }
        if (perm === "prompt" && typeof stored.requestPermission === "function") {
          const req = await stored.requestPermission({ mode: "readwrite" });
          if (req === "granted") {
            inMemoryDirectoryHandle = stored;
            return stored;
          }
        }
      } else {
        inMemoryDirectoryHandle = stored;
        return stored;
      }
    } catch {
      // Permission query error -> fall through to null
    }
  }
  return null;
};

/**
 * Saves a directory handle to memory, updates the folder name in localStorage,
 * and persists the handle to IndexedDB.
 */
export const setRememberedDirectory = async (
  handle: DirectoryHandleLike | null,
): Promise<void> => {
  inMemoryDirectoryHandle = handle;
  if (handle) {
    setRememberedDirectoryName(handle.name || "โฟลเดอร์ที่เลือก");
    await storeDirectoryHandle(handle);
  } else {
    setRememberedDirectoryName("");
    await storeDirectoryHandle(null);
  }
};

/**
 * Clears the remembered directory from memory, localStorage, and IndexedDB.
 */
export const clearRememberedDirectory = async (): Promise<void> => {
  setRememberedDesktopPath("");
  await setRememberedDirectory(null);
};

/**
 * Always opens the directory picker and saves the chosen directory if selected.
 */
export const pickAndRememberExportDirectory = async (): Promise<DirectoryHandleLike | null> => {
  if (isDesktopMode()) {
    let picked: string | null = null;
    if (window.superkDesktop?.pickExportDirectory) {
      picked = await window.superkDesktop.pickExportDirectory();
    } else if (isTauriDesktop()) {
      const res = await pickDesktopExportDirectoryDetailed();
      if (!res.ok) {
        throw new Error(res.error);
      }
      picked = res.value;
    }
    if (picked) {
      setRememberedDesktopPath(picked);
      return createDesktopDirectoryHandle(picked);
    }
    return null;
  }
  const handle = await pickExportDirectory();
  if (handle) {
    await setRememberedDirectory(handle);
  }
  return handle;
};

/**
 * Primary helper for exports: returns the already-remembered directory handle if available,
 * otherwise prompts the user to pick once, remembers it, and returns it.
 */
export const getOrPickExportDirectory = async (): Promise<DirectoryHandleLike | null> => {
  if (isDesktopMode()) {
    const existing = getRememberedDesktopPath();
    if (existing) {
      return createDesktopDirectoryHandle(existing);
    }
    return await pickAndRememberExportDirectory();
  }
  const existing = await getRememberedDirectory();
  if (existing) return existing;
  return await pickAndRememberExportDirectory();
};

export const _resetMemoryDirectoryForTesting = (): void => {
  inMemoryDirectoryHandle = null;
};

export interface WritableLike {
  write(data: Blob): Promise<void>;
  close(): Promise<void>;
}

export interface FileHandleLike {
  createWritable(): Promise<WritableLike>;
}

export interface DirectoryHandleLike {
  name?: string;
  path?: string;
  isDesktop?: boolean;
  queryPermission?: (options?: { mode?: "read" | "readwrite" }) => Promise<PermissionState>;
  requestPermission?: (options?: { mode?: "read" | "readwrite" }) => Promise<PermissionState>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandleLike>;
}

declare global {
  interface Window {
    showDirectoryPicker?: (options?: {
      id?: string;
      mode?: "read" | "readwrite";
      startIn?: string;
    }) => Promise<DirectoryHandleLike>;
  }
}

export const isBraveBrowser = async (): Promise<boolean> => {
  try {
    if (typeof window === "undefined") return false;
    const nav = window.navigator as Navigator & {
      brave?: { isBrave?: () => Promise<boolean> };
    };
    if (nav?.brave && typeof nav.brave.isBrave === "function") {
      return Boolean(await nav.brave.isBrave());
    }
  } catch {
    // Ignore error
  }
  return false;
};

export const isDirectoryPickerSupported = (): boolean =>
  isDesktopMode() || (typeof window !== "undefined" && typeof window.showDirectoryPicker === "function");

export const getAskExportDirectory = (): boolean => {
  try {
    if (typeof window === "undefined" || !window.localStorage) return false;
    const stored = window.localStorage.getItem(EXPORT_ASK_DIRECTORY_KEY);
    if (isDesktopMode()) {
      return stored !== "0";
    }
    return stored === "1";
  } catch {
    // localStorage throws when storage access is blocked entirely.
    return false;
  }
};

export const setAskExportDirectory = (enabled: boolean): void => {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    if (isDesktopMode()) {
      window.localStorage.setItem(EXPORT_ASK_DIRECTORY_KEY, enabled ? "1" : "0");
    } else {
      if (enabled) window.localStorage.setItem(EXPORT_ASK_DIRECTORY_KEY, "1");
      else window.localStorage.removeItem(EXPORT_ASK_DIRECTORY_KEY);
    }
  } catch {
    // Storage blocked — the toggle just won't persist.
  }
};

/** Opens the folder picker. Returns null when unavailable or the user
 *  dismissed the dialog — callers should fall back to normal downloads. */
export const pickExportDirectory = async (): Promise<DirectoryHandleLike | null> => {
  if (!isDirectoryPickerSupported()) return null;
  try {
    const handle = await window.showDirectoryPicker?.({
      id: "superk-export",
      mode: "readwrite",
    });
    return handle ?? null;
  } catch {
    // AbortError = user dismissed the picker; anything else falls back too.
    return null;
  }
};

/**
 * Checks if a file exists in the directory. If it does, generates a non-colliding
 * unique filename with " (1)", " (2)", etc. (e.g. "SuperK_Translations (1).zip").
 */
export const resolveUniqueFilename = async (
  directory: DirectoryHandleLike,
  desiredFilename: string,
): Promise<string> => {
  const dotIndex = desiredFilename.lastIndexOf(".");
  const rawBase = dotIndex > 0 ? desiredFilename.substring(0, dotIndex) : desiredFilename;
  const ext = dotIndex > 0 ? desiredFilename.substring(dotIndex) : "";

  // Check if desiredFilename already ends with " (N)"
  const match = rawBase.match(/^(.*?)\s*\((\d+)\)$/);
  const base = match ? match[1] : rawBase;
  let counter = match ? parseInt(match[2], 10) + 1 : 1;

  let candidate = desiredFilename;

  while (true) {
    try {
      await directory.getFileHandle(candidate, { create: false });
      // If getFileHandle succeeds with create: false, the file already exists in this folder.
      candidate = `${base} (${counter})${ext}`;
      counter++;
    } catch {
      // File does not exist (NotFoundError) or cannot be retrieved -> candidate is available!
      return candidate;
    }
  }
};

export const writeBlobToDirectory = async (
  directory: DirectoryHandleLike,
  filename: string,
  blob: Blob,
): Promise<string> => {
  if (directory.isDesktop && directory.path) {
    if (window.superkDesktop?.saveExportFile) {
      const arrayBuffer = await blob.arrayBuffer();
      const res = await window.superkDesktop.saveExportFile({
        dirPath: directory.path,
        filename,
        buffer: arrayBuffer,
      });
      return res.savedName || filename;
    }
    if (isTauriDesktop()) {
      const arrayBuffer = await blob.arrayBuffer();
      const res = await saveDesktopExportFile({
        dirPath: directory.path,
        filename,
        buffer: arrayBuffer,
      });
      return res.savedName || filename;
    }
  }
  const uniqueName = await resolveUniqueFilename(directory, filename);
  const fileHandle = await directory.getFileHandle(uniqueName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(blob);
  await writable.close();
  return uniqueName;
};

/** Writes the blob into the picked directory (with automatic duplicate renaming),
 *  or falls back to a standard browser download. Returns the saved filename. */
export const saveBlob = async (
  blob: Blob,
  filename: string,
  directory?: DirectoryHandleLike | null,
): Promise<string> => {
  if (directory) {
    return await writeBlobToDirectory(directory, filename, blob);
  }
  if (isDesktopMode()) {
    const deskPath = getRememberedDesktopPath();
    if (deskPath) {
      if (window.superkDesktop?.saveExportFile) {
        const arrayBuffer = await blob.arrayBuffer();
        const res = await window.superkDesktop.saveExportFile({
          dirPath: deskPath,
          filename,
          buffer: arrayBuffer,
        });
        return res.savedName || filename;
      }
      if (isTauriDesktop()) {
        const arrayBuffer = await blob.arrayBuffer();
        const res = await saveDesktopExportFile({
          dirPath: deskPath,
          filename,
          buffer: arrayBuffer,
        });
        return res.savedName || filename;
      }
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  // Delay revocation by 15s to ensure large CBZ/PDF streams complete before URL invalidation
  setTimeout(() => {
    try {
      URL.revokeObjectURL(url);
    } catch {}
  }, 15_000);
  return filename;
};
