const API_KEY_STORAGE_KEY = "gemini_api_key";
const LEGACY_API_KEY_STORAGE_KEY = "manga_gemini_api_key";

type TauriInvokeArgs = Record<string, unknown> | Uint8Array | ArrayBuffer;

interface TauriInvokeOptions {
  headers?: Record<string, string>;
}

type TauriInvokeFn = <T = unknown>(
  cmd: string,
  args?: TauriInvokeArgs,
  options?: TauriInvokeOptions,
) => Promise<T>;

interface TauriGlobal {
  core?: {
    invoke?: TauriInvokeFn;
  };
}

declare global {
  interface Window {
    __TAURI__?: TauriGlobal;
  }
}

let cachedDesktopApiKey: string | null = null;

function getTauriInvoke(): TauriInvokeFn | null {
  if (typeof window === "undefined") return null;
  const tauri = window.__TAURI__;
  return typeof tauri?.core?.invoke === "function" ? tauri.core.invoke : null;
}

function readLocalStorageKey(key: string): string {
  if (typeof localStorage === "undefined") return "";
  try {
    return localStorage.getItem(key) || "";
  } catch {
    return "";
  }
}

function writeLocalStorageKey(key: string, value: string): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
}

function removeLocalStorageApiKeys(): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.removeItem(API_KEY_STORAGE_KEY);
    localStorage.removeItem(LEGACY_API_KEY_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors.
  }
}

export function isTauriDesktop(): boolean {
  return getTauriInvoke() !== null;
}

/**
 * Synchronous read used by legacy sync providers (e.g. overlay AI review button)
 * and initial React state. On Desktop, `cachedDesktopApiKey` is hydrated on mount
 * via `getStoredGeminiApiKey()`.
 */
export function getCachedGeminiApiKeySync(): string {
  if (isTauriDesktop() && cachedDesktopApiKey !== null) {
    return cachedDesktopApiKey;
  }
  return readLocalStorageKey(API_KEY_STORAGE_KEY);
}

/**
 * Reads the Gemini API key from OS Credential Store on Tauri Desktop (with one-time
 * auto-migration from `localStorage`), or directly from `localStorage` on Web.
 */
export async function getStoredGeminiApiKey(): Promise<string> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return readLocalStorageKey(API_KEY_STORAGE_KEY);
  }

  try {
    const secret = await invoke<string>("secret_get_api_key");
    const trimmed = typeof secret === "string" ? secret.trim() : "";
    if (trimmed) {
      cachedDesktopApiKey = trimmed;
      removeLocalStorageApiKeys();
      return trimmed;
    }

    const legacyOrLocal =
      readLocalStorageKey(API_KEY_STORAGE_KEY).trim() ||
      readLocalStorageKey(LEGACY_API_KEY_STORAGE_KEY).trim();
    if (legacyOrLocal) {
      await invoke("secret_set_api_key", { value: legacyOrLocal });
      cachedDesktopApiKey = legacyOrLocal;
      removeLocalStorageApiKeys();
      return legacyOrLocal;
    }

    cachedDesktopApiKey = "";
    return "";
  } catch {
    return readLocalStorageKey(API_KEY_STORAGE_KEY);
  }
}

/**
 * Persists the Gemini API key to OS Credential Store on Tauri Desktop (and clears any
 * plaintext copy from `localStorage`), or to `localStorage` on Web.
 */
export async function setStoredGeminiApiKey(key: string): Promise<void> {
  const trimmed = key.trim();
  if (!trimmed) {
    await clearStoredGeminiApiKey();
    return;
  }

  const invoke = getTauriInvoke();
  if (!invoke) {
    writeLocalStorageKey(API_KEY_STORAGE_KEY, trimmed);
    return;
  }

  try {
    await invoke("secret_set_api_key", { value: trimmed });
    cachedDesktopApiKey = trimmed;
    removeLocalStorageApiKeys();
  } catch {
    writeLocalStorageKey(API_KEY_STORAGE_KEY, trimmed);
  }
}

/**
 * Clears the Gemini API key from OS Credential Store on Tauri Desktop (and `localStorage`),
 * or from `localStorage` on Web.
 */
export async function clearStoredGeminiApiKey(): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    removeLocalStorageApiKeys();
    return;
  }

  try {
    await invoke("secret_delete_api_key");
    cachedDesktopApiKey = "";
    removeLocalStorageApiKeys();
  } catch {
    removeLocalStorageApiKeys();
  }
}

export interface DesktopSaveExportFileResult {
  success?: boolean;
  savedName: string;
  fullPath?: string;
}

export type DesktopIpcResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

/**
 * Opens the native OS folder picker on Tauri Desktop and distinguishes user
 * cancellation (`{ ok: true, value: null }`) from Rust/OS errors (`{ ok: false, error }`).
 */
export async function pickDesktopExportDirectoryDetailed(): Promise<
  DesktopIpcResult<string | null>
> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return { ok: false, error: "Tauri desktop runtime is not available" };
  }
  try {
    const picked = await invoke<string | null>("pick_export_directory");
    return {
      ok: true,
      value: typeof picked === "string" && picked.trim() ? picked.trim() : null,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Opens the native OS folder picker on Tauri Desktop and returns the chosen path,
 * or `null` when canceled or unavailable.
 */
export async function pickDesktopExportDirectory(): Promise<string | null> {
  const result = await pickDesktopExportDirectoryDetailed();
  if (!result.ok) {
    if (isTauriDesktop()) {
      console.warn("[SuperK Desktop] pick_export_directory failed:", result.error);
    }
    return null;
  }
  return result.value;
}

/**
 * Opens the specified folder in Windows File Explorer (or OS file manager) on Tauri Desktop,
 * returning structured error details if the path is not allowlisted or fails to launch.
 */
export async function openDesktopFolderInExplorerDetailed(
  dirPath: string,
): Promise<DesktopIpcResult<string>> {
  const trimmed = dirPath.trim();
  const invoke = getTauriInvoke();
  if (!invoke) {
    return { ok: false, error: "Tauri desktop runtime is not available" };
  }
  if (!trimmed) {
    return { ok: false, error: "Directory path is empty" };
  }
  try {
    const opened = await invoke<string>("open_folder_in_explorer", { path: trimmed });
    return { ok: true, value: typeof opened === "string" ? opened : "" };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Opens the specified folder in Windows File Explorer (or OS file manager) on Tauri Desktop.
 */
export async function openDesktopFolderInExplorer(dirPath: string): Promise<string> {
  const result = await openDesktopFolderInExplorerDetailed(dirPath);
  if (!result.ok) {
    if (isTauriDesktop()) {
      console.warn("[SuperK Desktop] open_folder_in_explorer failed:", result.error);
    }
    return "";
  }
  return result.value;
}

/**
 * Writes an exported file directly to the chosen folder on Tauri Desktop using a raw
 * binary IPC payload (avoiding JSON number-array serialization overhead for large exports).
 */
export async function saveDesktopExportFile(params: {
  dirPath: string;
  filename: string;
  buffer: ArrayBuffer;
}): Promise<DesktopSaveExportFileResult> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    throw new Error("Tauri desktop runtime is not available");
  }
  return await invoke<DesktopSaveExportFileResult>(
    "save_export_file",
    new Uint8Array(params.buffer),
    {
      headers: {
        "x-superk-dir-path": encodeURIComponent(params.dirPath),
        "x-superk-filename": encodeURIComponent(params.filename),
      },
    },
  );
}

export async function restartDesktopOcrService(): Promise<{
  ok: boolean;
  message?: string;
}> {
  const invoke = getTauriInvoke();
  if (!invoke) {
    return { ok: false, message: "Tauri desktop runtime is not available" };
  }
  try {
    await invoke("desktop_restart_ocr");
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

export function resetTauriBridgeCacheForTests(): void {
  cachedDesktopApiKey = null;
}
