import { beforeEach, describe, expect, it, vi } from "vitest";
import { emitWorkspaceEvent, onWorkspaceEvent } from "@/lib/state/workspaceEventBus";
import {
  getWorkspaceSetting,
  getWorkspaceSettingsSnapshot,
  resetWorkspaceSettingsCache,
  setWorkspaceSetting,
  subscribeWorkspaceSettings,
} from "@/lib/state/workspaceSettingsStore";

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

describe("workspaceEventBus", () => {
  it("dispatches typed payloads and unsubscribes cleanly", () => {
    const received: Array<{ open: boolean }> = [];
    const unsub = onWorkspaceEvent("superk:remnant-toggle", (detail) => {
      received.push(detail);
    });

    emitWorkspaceEvent("superk:remnant-toggle", { open: true });
    expect(received).toEqual([{ open: true }]);

    unsub();
    emitWorkspaceEvent("superk:remnant-toggle", { open: false });
    expect(received).toEqual([{ open: true }]);
  });
});

describe("workspaceSettingsStore", () => {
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

  it("returns stable snapshot references until a setting actually changes", () => {
    const s1 = getWorkspaceSettingsSnapshot();
    const s2 = getWorkspaceSettingsSnapshot();
    expect(s1).toBe(s2);

    const onChange = vi.fn();
    const unsub = subscribeWorkspaceSettings(onChange);
    setWorkspaceSetting("sfxPolicy", "ignore"); // same as default -> idempotent no-op
    expect(onChange).not.toHaveBeenCalled();

    setWorkspaceSetting("sfxPolicy", "translate");
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(getWorkspaceSetting("sfxPolicy")).toBe("translate");
    expect(window.localStorage.getItem("superk:sfx-policy")).toBe("translate");
    unsub();
  });

  it("reads legacy localStorage keys transparently and mirrors writes to canonical + legacy keys", () => {
    window.localStorage.setItem("manga_clean_toolbar_position", "bottom");
    window.localStorage.setItem("gemini_allow_preview_models", "true");
    resetWorkspaceSettingsCache();

    expect(getWorkspaceSetting("cleanToolbarPosition")).toBe("bottom");
    expect(getWorkspaceSetting("allowPreviewModels")).toBe(true);

    setWorkspaceSetting("cleanToolbarPosition", "top");
    expect(window.localStorage.getItem("superk:clean-toolbar-position")).toBe("top");
    expect(window.localStorage.getItem("manga_clean_toolbar_position")).toBe("top");
  });

  it("clamps invalid parallelPages values back to default", () => {
    window.localStorage.setItem("superk:parallel-pages", "999");
    resetWorkspaceSettingsCache();
    expect(getWorkspaceSetting("parallelPages")).toBe(2);
  });
});
