import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  useTranslationSessionPersistence,
  type UseTranslationSessionPersistenceOptions,
} from "@/hooks/useTranslationSessionPersistence";
import { LRUMap } from "@/lib/lruMap";
import { saveProjectSession } from "@/lib/projectStore";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import type { PageTargetIdentity } from "@/lib/translation/pageEligibility";

vi.mock("@/lib/projectStore", () => ({
  saveProjectSession: vi.fn().mockResolvedValue(undefined),
  loadProjectSession: vi.fn().mockResolvedValue(null),
  clearProjectSession: vi.fn().mockResolvedValue(undefined),
}));

function makeOptions(pages: string[]): UseTranslationSessionPersistenceOptions {
  return {
    pages,
    pagesRef: { current: pages },
    currentPage: 0,
    currentPageRef: { current: 0 },
    activeBubbles: [] as TranslatedBubble[],
    setActiveBubbles: vi.fn(),
    cacheRevision: 0,
    setCacheRevision: vi.fn(),
    activePageRef: { current: pages[0] ?? "" },
    bubbleCacheRef: { current: new Map<string, TranslatedBubble[]>() },
    pageTargetCacheRef: { current: new Map<string, PageTargetIdentity>() },
    translatedImageCacheRef: { current: new LRUMap<string, string>(8) },
    setTranslatedImages: vi.fn(),
    pageRevisionsRef: { current: new Map<string, number>() },
    completedPagesRef: { current: new Set<string>() },
    getPageSourceRevision: () => undefined,
    getPageTargetLanguage: () => "th",
    markPageDirty: vi.fn(),
  };
}

function dispatchBeforeUnload(): BeforeUnloadEvent {
  const event = new Event("beforeunload", { cancelable: true }) as BeforeUnloadEvent;
  Object.defineProperty(event, "returnValue", {
    configurable: true,
    writable: true,
    value: undefined,
  });
  window.dispatchEvent(event);
  return event;
}

describe("useTranslationSessionPersistence unload & flush guard", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    vi.mocked(saveProjectSession).mockResolvedValue(undefined);
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "visible",
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "visible",
    });
  });

  it("does not warn on beforeunload when idle or after save completes", async () => {
    const idleHook = renderHook(() => useTranslationSessionPersistence(makeOptions([])));
    const idleEvent = dispatchBeforeUnload();
    expect(idleEvent.defaultPrevented).toBe(false);
    idleHook.unmount();

    const opts = makeOptions(["data:image/png;base64,AAAA"]);
    const hook = renderHook(() => useTranslationSessionPersistence(opts));

    // Pending debounce -> must warn
    const pendingEvent = dispatchBeforeUnload();
    expect(pendingEvent.defaultPrevented).toBe(true);

    // Let debounce fire and save finish
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });
    expect(hook.result.current.saveStatus).toBe("saved");

    // Once saved -> must NOT warn
    const savedEvent = dispatchBeforeUnload();
    expect(savedEvent.defaultPrevented).toBe(false);
    hook.unmount();
  });

  it("warns on beforeunload when saveStatus is error", async () => {
    vi.mocked(saveProjectSession).mockRejectedValueOnce(new Error("QuotaExceededError"));
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const opts = makeOptions(["data:image/png;base64,AAAA"]);
      const hook = renderHook(() => useTranslationSessionPersistence(opts));

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1100);
      });
      expect(hook.result.current.saveStatus).toBe("error");

      const errorEvent = dispatchBeforeUnload();
      expect(errorEvent.defaultPrevented).toBe(true);
      hook.unmount();
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

  it("flushes pending debounced save on visibilitychange hidden without duplicate timer write", async () => {
    const opts = makeOptions(["data:image/png;base64,AAAA"]);
    const hook = renderHook(() => useTranslationSessionPersistence(opts));
    expect(saveProjectSession).not.toHaveBeenCalled();

    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await Promise.resolve();
    });

    expect(saveProjectSession).toHaveBeenCalledTimes(1);

    // Advancing past the original 1000ms debounce must NOT trigger a second write
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(saveProjectSession).toHaveBeenCalledTimes(1);
    hook.unmount();
  });

  it("flushes pending debounced save on pagehide fallback", async () => {
    const opts = makeOptions(["data:image/png;base64,AAAA"]);
    const hook = renderHook(() => useTranslationSessionPersistence(opts));
    expect(saveProjectSession).not.toHaveBeenCalled();

    await act(async () => {
      window.dispatchEvent(new Event("pagehide"));
      await Promise.resolve();
    });

    expect(saveProjectSession).toHaveBeenCalledTimes(1);
    hook.unmount();
  });

  it("never spawns a parallel IndexedDB writer when visibilitychange/pagehide fires mid-save", async () => {
    let resolveSave!: () => void;
    vi.mocked(saveProjectSession).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveSave = resolve;
        }),
    );

    const opts = makeOptions(["data:image/png;base64,AAAA"]);
    const hook = renderHook(() => useTranslationSessionPersistence(opts));

    // Trigger first save via debounce
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1050);
    });
    expect(saveProjectSession).toHaveBeenCalledTimes(1);

    // While first save is still in-flight, fire both visibilitychange(hidden) and pagehide
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("pagehide"));
      await Promise.resolve();
    });

    // Still strictly 1 active writer — no parallel saveProjectSession call
    expect(saveProjectSession).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveSave();
      await Promise.resolve();
    });
    expect(hook.result.current.saveStatus).toBe("saved");
    hook.unmount();
  });
});
