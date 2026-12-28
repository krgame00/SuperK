// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  clearStoredGeminiApiKey,
  getCachedGeminiApiKeySync,
  getStoredGeminiApiKey,
  isTauriDesktop,
  openDesktopFolderInExplorer,
  openDesktopFolderInExplorerDetailed,
  pickDesktopExportDirectory,
  pickDesktopExportDirectoryDetailed,
  resetTauriBridgeCacheForTests,
  saveDesktopExportFile,
  setStoredGeminiApiKey,
} from "@/lib/desktop/tauriBridge";
import { recoverDesktopCleaner, type CleanerRecoveryPhase } from "@/lib/desktopBridge";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe("tauriBridge", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createMemoryStorage());
    resetTauriBridgeCacheForTests();
    delete (window as unknown as { __TAURI__?: unknown }).__TAURI__;
  });

  afterEach(() => {
    delete (window as unknown as { __TAURI__?: unknown }).__TAURI__;
    vi.unstubAllGlobals();
    resetTauriBridgeCacheForTests();
  });

  test("falls back to localStorage in Web mode (non-Tauri)", async () => {
    expect(isTauriDesktop()).toBe(false);
    expect(await getStoredGeminiApiKey()).toBe("");
    expect(getCachedGeminiApiKeySync()).toBe("");

    await setStoredGeminiApiKey("  web-key-123  ");
    expect(localStorage.getItem("gemini_api_key")).toBe("web-key-123");
    expect(await getStoredGeminiApiKey()).toBe("web-key-123");
    expect(getCachedGeminiApiKeySync()).toBe("web-key-123");

    await clearStoredGeminiApiKey();
    expect(localStorage.getItem("gemini_api_key")).toBeNull();
    expect(await getStoredGeminiApiKey()).toBe("");
  });

  test("stores, reads, and deletes API key via Tauri keyring commands", async () => {
    let secretStore = "";
    const invoke = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === "secret_get_api_key") return secretStore;
      if (cmd === "secret_set_api_key") {
        secretStore = String(args?.value ?? "");
        return undefined;
      }
      if (cmd === "secret_delete_api_key") {
        secretStore = "";
        return undefined;
      }
      throw new Error(`Unexpected command: ${cmd}`);
    });
    (window as unknown as { __TAURI__: unknown }).__TAURI__ = { core: { invoke } };

    expect(isTauriDesktop()).toBe(true);
    localStorage.setItem("gemini_api_key", "stale-local");

    await setStoredGeminiApiKey("  desktop-secret-xyz  ");
    expect(invoke).toHaveBeenCalledWith("secret_set_api_key", {
      value: "desktop-secret-xyz",
    });
    expect(secretStore).toBe("desktop-secret-xyz");
    expect(localStorage.getItem("gemini_api_key")).toBeNull();
    expect(getCachedGeminiApiKeySync()).toBe("desktop-secret-xyz");

    expect(await getStoredGeminiApiKey()).toBe("desktop-secret-xyz");

    await setStoredGeminiApiKey("   ");
    expect(invoke).toHaveBeenCalledWith("secret_delete_api_key");
    expect(secretStore).toBe("");
    expect(getCachedGeminiApiKeySync()).toBe("");
  });

  test("auto-migrates localStorage gemini_api_key into OS keyring on first Desktop read", async () => {
    let secretStore = "";
    const invoke = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === "secret_get_api_key") return secretStore;
      if (cmd === "secret_set_api_key") {
        secretStore = String(args?.value ?? "");
        return undefined;
      }
      if (cmd === "secret_delete_api_key") {
        secretStore = "";
        return undefined;
      }
      throw new Error(`Unexpected command: ${cmd}`);
    });
    (window as unknown as { __TAURI__: unknown }).__TAURI__ = { core: { invoke } };

    localStorage.setItem("gemini_api_key", "migrated-key-999");
    localStorage.setItem("manga_gemini_api_key", "legacy-key-111");

    const resolved = await getStoredGeminiApiKey();
    expect(resolved).toBe("migrated-key-999");
    expect(secretStore).toBe("migrated-key-999");
    expect(invoke).toHaveBeenCalledWith("secret_set_api_key", {
      value: "migrated-key-999",
    });
    expect(localStorage.getItem("gemini_api_key")).toBeNull();
    expect(localStorage.getItem("manga_gemini_api_key")).toBeNull();
    expect(getCachedGeminiApiKeySync()).toBe("migrated-key-999");
  });

  test("picks folder, opens Explorer, and saves export files via raw Tauri IPC", async () => {
    const invoke = vi.fn(
      async (
        cmd: string,
        args?: Record<string, unknown> | Uint8Array | ArrayBuffer,
        options?: { headers?: Record<string, string> },
      ) => {
        if (cmd === "pick_export_directory") return "D:\\MangaExports";
        if (cmd === "open_folder_in_explorer") {
          return String((args as Record<string, unknown>)?.path ?? "");
        }
        if (cmd === "save_export_file") {
          const dirPath = decodeURIComponent(options?.headers?.["x-superk-dir-path"] ?? "");
          return {
            success: true,
            savedName: "ch01 (1).zip",
            fullPath: `${dirPath}\\ch01 (1).zip`,
          };
        }
        throw new Error(`Unexpected command: ${cmd}`);
      },
    );
    (window as unknown as { __TAURI__: unknown }).__TAURI__ = { core: { invoke } };

    expect(await pickDesktopExportDirectory()).toBe("D:\\MangaExports");
    expect(await openDesktopFolderInExplorer("D:\\MangaExports")).toBe("D:\\MangaExports");

    const payload = new Uint8Array([1, 2, 3, 4]).buffer;
    const saved = await saveDesktopExportFile({
      dirPath: "D:\\MangaExports",
      filename: "ch01.zip",
      buffer: payload,
    });
    expect(saved.savedName).toBe("ch01 (1).zip");
    expect(invoke).toHaveBeenCalledWith(
      "save_export_file",
      new Uint8Array([1, 2, 3, 4]),
      {
        headers: {
          "x-superk-dir-path": encodeURIComponent("D:\\MangaExports"),
          "x-superk-filename": encodeURIComponent("ch01.zip"),
        },
      },
    );
  });

  test("surfaces Rust allowlist and picker errors via detailed helpers", async () => {
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === "open_folder_in_explorer") {
        throw new Error("Export directory is not approved");
      }
      if (cmd === "pick_export_directory") {
        return null;
      }
      throw new Error(`Unexpected command: ${cmd}`);
    });
    (window as unknown as { __TAURI__: unknown }).__TAURI__ = { core: { invoke } };

    const openRes = await openDesktopFolderInExplorerDetailed("C:\\Unapproved");
    expect(openRes).toEqual({
      ok: false,
      error: "Export directory is not approved",
    });
    const pickRes = await pickDesktopExportDirectoryDetailed();
    expect(pickRes).toEqual({ ok: true, value: null });
  });

  test("returns safe fallbacks for desktop filesystem helpers in Web mode", async () => {
    expect(await pickDesktopExportDirectory()).toBeNull();
    expect(await openDesktopFolderInExplorer("D:\\MangaExports")).toBe("");
    await expect(
      saveDesktopExportFile({
        dirPath: "D:\\MangaExports",
        filename: "ch01.zip",
        buffer: new Uint8Array([1]).buffer,
      }),
    ).rejects.toThrow(/not available/i);
  });

  test("recoverDesktopCleaner invokes desktop_restart_ocr in Tauri runtime and reports success or error", async () => {
    const phases: CleanerRecoveryPhase[] = [];
    const invokeOk = vi.fn(async (cmd: string) => {
      if (cmd === "desktop_restart_ocr") return undefined;
      throw new Error(`Unexpected command: ${cmd}`);
    });
    (window as unknown as { __TAURI__: unknown }).__TAURI__ = { core: { invoke: invokeOk } };

    const okResult = await recoverDesktopCleaner((phase) => phases.push(phase));
    expect(invokeOk).toHaveBeenCalledWith("desktop_restart_ocr");
    expect(okResult).toEqual({ status: "recovered", restarted: true, message: undefined });
    expect(phases).toEqual(["restarting", "recovered"]);

    const errPhases: CleanerRecoveryPhase[] = [];
    const invokeFail = vi.fn(async () => {
      throw new Error("OCR port busy");
    });
    (window as unknown as { __TAURI__: unknown }).__TAURI__ = { core: { invoke: invokeFail } };

    const failResult = await recoverDesktopCleaner((phase) => errPhases.push(phase));
    expect(failResult).toEqual({
      status: "failed",
      restarted: false,
      message: "OCR port busy",
    });
    expect(errPhases).toEqual(["restarting", "failed"]);
  });
});
