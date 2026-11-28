import { beforeEach, describe, expect, it } from "vitest";
import { emitWorkspaceEvent, onWorkspaceEvent } from "@/lib/state/workspaceEventBus";
import {
  getWorkspaceSetting,
  resetWorkspaceSettingsCache,
  setWorkspaceSetting,
} from "@/lib/state/workspaceSettingsStore";
import { formatElapsedClock, deduplicateBubbleSFX } from "@/lib/translation/runtimeHelpers";

// The jsdom environment in this repo ships without localStorage (probed:
// window.localStorage is undefined), so tests polyfill it explicitly —
// same idiom as tests/cleaning/useCleaning.test.tsx.
const mockLocalStorage = (() => {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => [...values.keys()][index] ?? null,
    removeItem: (key: string) => { values.delete(key); },
    setItem: (key: string, value: string) => { values.set(key, String(value)); },
  } satisfies Storage;
})();

describe("Wave 1 Store Migration & useTranslation Slicing", () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: mockLocalStorage,
    });
    if (typeof window !== "undefined") {
      Object.defineProperty(window, "localStorage", {
        configurable: true,
        value: mockLocalStorage,
      });
    }
    mockLocalStorage.clear();
    resetWorkspaceSettingsCache();
  });

  it("reads and writes autoFitContour in backwards-compatible 1/0 format", () => {
    window.localStorage.setItem("superk:auto-fit-contour", "0");
    resetWorkspaceSettingsCache();
    expect(getWorkspaceSetting("autoFitContour")).toBe(false);

    setWorkspaceSetting("autoFitContour", true);
    expect(window.localStorage.getItem("superk:auto-fit-contour")).toBe("1");
    expect(getWorkspaceSetting("autoFitContour")).toBe(true);
  });

  it("syncs allowPreviewModels with legacy gemini_allow_preview_models key", () => {
    window.localStorage.setItem("gemini_allow_preview_models", "true");
    resetWorkspaceSettingsCache();
    expect(getWorkspaceSetting("allowPreviewModels")).toBe(true);

    setWorkspaceSetting("allowPreviewModels", false);
    expect(window.localStorage.getItem("superk:allow-preview-models")).toBe("false");
    expect(window.localStorage.getItem("gemini_allow_preview_models")).toBe("false");
  });

  it("delivers superk:request-overlay-refresh via typed event bus (with or without payload)", () => {
    let called = 0;
    const unsub = onWorkspaceEvent("superk:request-overlay-refresh", () => {
      called += 1;
    });
    emitWorkspaceEvent("superk:request-overlay-refresh");
    emitWorkspaceEvent("superk:request-overlay-refresh", { pageUrl: "blob:p1" });
    expect(called).toBe(2);
    unsub();
  });

  it("exports pure runtime helpers cleanly from lib/translation/runtimeHelpers", () => {
    expect(formatElapsedClock(125_000)).toBe("2:05");
    expect(Array.isArray(deduplicateBubbleSFX([]))).toBe(true);
  });
});