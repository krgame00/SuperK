import { beforeEach, describe, expect, test, vi } from "vitest";
import type { PageCleaningResult } from "@/hooks/useCleaning";
import { renderExportPageImage, type RenderExportPageImageParams } from "@/lib/export/pageRenderer";
import type { TranslatedBubble } from "@/lib/translationOverlay";

const OVERLAY_THROWN_TEXT = vi.hoisted(() => "overlay exploded");
const OVERLAY_REJECTED_TEXT = vi.hoisted(() => "overlay rejected");

// The real overlay finishes asynchronously, after its promise has resolved, so a
// test needs a handle on the completion callback to fire it late.
const overlayControl = vi.hoisted(() => ({
  defer: false,
  captured: null as ((dataUrl: string) => void) | null,
  calls: 0,
}));

vi.mock("@/lib/translationOverlay", () => ({
  // Shaped like the real function: async, so it reports failure by rejecting.
  applyTranslationOverlay: (
    bubbles: TranslatedBubble[],
    _viewMode: "single" | "scroll" | "offscreen",
    _currentPage: number,
    _setTranslationResult: (msg: string | null) => void,
    onComplete?: (dataUrl: string) => void,
  ): Promise<void> => {
    overlayControl.calls += 1;
    const text = bubbles.map((bubble) => bubble.t ?? "").join("");
    if (text === OVERLAY_THROWN_TEXT) throw new Error(text);
    if (text === OVERLAY_REJECTED_TEXT) return Promise.reject(new Error(text));
    if (overlayControl.defer) {
      overlayControl.captured = onComplete ?? null;
      return Promise.resolve();
    }
    onComplete?.(`data:image/jpeg;base64,${btoa(text)}`);
    return Promise.resolve();
  },
}));

vi.mock("@/lib/lifecycle/workspaceResourceManager", () => ({
  workspaceResourceManager: { registerRenderedImage: () => {} },
}));

const PAGES = ["blob:page-a", "blob:page-b", "blob:page-c"];
const LOAD_DELAY_MS = 5;
const SETTLE_WINDOW_MS = 1_000;

function installOffscreenPair(loadDelayMs: number, options: { skipLoads?: number } = {}) {
  document.body.innerHTML = '<div id="offscreen-container"><img id="offscreen-image" /></div>';
  const img = document.getElementById("offscreen-image") as HTMLImageElement;
  Object.defineProperty(img, "naturalWidth", { get: () => 1000, configurable: true });
  Object.defineProperty(img, "naturalHeight", { get: () => 1400, configurable: true });
  Object.defineProperty(img, "complete", { get: () => false, configurable: true });
  let src = "";
  let latestRequest = 0;
  let loadsToSkip = options.skipLoads ?? 0;
  Object.defineProperty(img, "src", {
    configurable: true,
    get: () => src,
    set(value: string) {
      src = value;
      const request = ++latestRequest;
      if (loadsToSkip > 0) {
        loadsToSkip -= 1;
        return;
      }
      setTimeout(() => {
        if (request === latestRequest) img.dispatchEvent(new Event("load"));
      }, loadDelayMs);
    },
  });
}

function renderArgs(
  pageUrl: string,
  index: number,
  bubbleText = pageUrl,
): RenderExportPageImageParams {
  const bubbleCache = new Map<string, TranslatedBubble[]>();
  bubbleCache.set(pageUrl, [{ t: bubbleText }]);
  return {
    pageUrl,
    index,
    pagesToRender: PAGES.map((url, i) => ({ id: `p${i}`, url, name: `page_${i}.jpg` })),
    hasUnconfirmedReviewPage: () => false,
    exportInputSignature: () => "sig",
    translatedImageCache: new Map<string, string>(),
    dirtyExportPages: new Set<string>(),
    bubbleCache,
    cleaningResultsByPage: new Map<string, PageCleaningResult>(),
    textStyleRef: { current: {} },
    getPageSignature: () => "rev-0",
    getPageTargetLanguage: () => "th",
    setTranslationResult: () => {},
  };
}

function renderedUrlOf(text: string) {
  return `data:image/jpeg;base64,${btoa(text)}`;
}

function settleState(render: Promise<unknown>): Promise<string> {
  const pending = new Promise<string>((resolve) => {
    setTimeout(() => resolve("pending"), SETTLE_WINDOW_MS);
  });
  return Promise.race([render.then(() => "resolved", () => "rejected"), pending]);
}

describe("renderExportPageImage", () => {
  beforeEach(() => {
    overlayControl.defer = false;
    overlayControl.captured = null;
    overlayControl.calls = 0;
    installOffscreenPair(LOAD_DELAY_MS);
  });

  test("pages requested at the same time each settle with the render of their own bubbles", async () => {
    const renders = PAGES.map((pageUrl, index) => renderExportPageImage(renderArgs(pageUrl, index)));

    expect(await Promise.all(renders.map((render) => settleState(render)))).toEqual([
      "resolved",
      "resolved",
      "resolved",
    ]);
    expect(await Promise.all(renders)).toEqual(PAGES.map(renderedUrlOf));
  });

  test("a page whose overlay throws rejects without blocking the page queued behind it", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const throwing = renderExportPageImage(renderArgs(PAGES[0], 0, OVERLAY_THROWN_TEXT));
      const behind = renderExportPageImage(renderArgs(PAGES[1], 1));

      expect(await Promise.all([settleState(throwing), settleState(behind)])).toEqual([
        "rejected",
        "resolved",
      ]);
      await expect(throwing).rejects.toThrow(OVERLAY_THROWN_TEXT);
      expect(await behind).toBe(renderedUrlOf(PAGES[1]));
    } finally {
      warnSpy.mockRestore();
    }
  });

  test("a page whose overlay rejects fails at once with its cause, not after the watchdog", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const rejecting = renderExportPageImage(renderArgs(PAGES[0], 0, OVERLAY_REJECTED_TEXT));
      const behind = renderExportPageImage(renderArgs(PAGES[1], 1));

      expect(await Promise.all([settleState(rejecting), settleState(behind)])).toEqual([
        "rejected",
        "resolved",
      ]);
      await expect(rejecting).rejects.toThrow(`เรนเดอร์คำแปลไม่สำเร็จ (${OVERLAY_REJECTED_TEXT})`);
      expect(await behind).toBe(renderedUrlOf(PAGES[1]));
    } finally {
      warnSpy.mockRestore();
    }
  });

  test("a completion that lands after the watchdog cannot cache or register a stale render", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.useFakeTimers();
    try {
      overlayControl.defer = true;
      const args = renderArgs(PAGES[0], 0);
      args.dirtyExportPages.add(PAGES[0]);
      const render = renderExportPageImage(args);
      const outcome = render.then(
        () => "resolved",
        (err: Error) => `rejected:${err.message}`,
      );

      // The image loads, the render watchdog arms, then it expires with the overlay still running.
      await vi.advanceTimersByTimeAsync(LOAD_DELAY_MS + 1);
      await vi.advanceTimersByTimeAsync(10_100);

      expect(await outcome).toContain("หมดเวลา");

      // The overlay finishes late. It must not touch the cache, the dirty flag, or the resource registry.
      const staleUrl = "data:image/jpeg;base64,c3RhbGU=";
      overlayControl.captured?.(staleUrl);
      await vi.advanceTimersByTimeAsync(0);

      expect(args.translatedImageCache.has(PAGES[0])).toBe(false);
      expect([...args.translatedImageCache.values()]).not.toContain(staleUrl);
      expect(args.dirtyExportPages.has(PAGES[0])).toBe(true);
    } finally {
      overlayControl.defer = false;
      overlayControl.captured = null;
      vi.useRealTimers();
      warnSpy.mockRestore();
    }
  });

  test("an image that never fires load fails its page and unblocks the queue", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.useFakeTimers();
    try {
      installOffscreenPair(LOAD_DELAY_MS, { skipLoads: 1 });
      const stuck = renderExportPageImage(renderArgs(PAGES[0], 0));
      const behind = renderExportPageImage(renderArgs(PAGES[1], 1));
      const stuckOutcome = stuck.then(
        () => "resolved",
        (err: Error) => `rejected:${err.message}`,
      );
      const behindOutcome = behind.then(
        () => "resolved",
        (err: Error) => `rejected:${err.message}`,
      );

      // Without a load watchdog the queue would wait here forever.
      await vi.advanceTimersByTimeAsync(20_000);
      expect(await stuckOutcome).toContain("หมดเวลา");

      await vi.advanceTimersByTimeAsync(LOAD_DELAY_MS + 10);
      expect(await behindOutcome).toBe("resolved");
      expect(await behind).toBe(renderedUrlOf(PAGES[1]));
    } finally {
      vi.useRealTimers();
      warnSpy.mockRestore();
    }
  });

  test("a duplicated load event does not start a second overlay", async () => {
    vi.useFakeTimers();
    try {
      const args = renderArgs(PAGES[0], 0);
      const render = renderExportPageImage(args);
      const img = document.getElementById("offscreen-image") as HTMLImageElement;

      await vi.advanceTimersByTimeAsync(LOAD_DELAY_MS + 1);
      img.dispatchEvent(new Event("load"));
      await vi.advanceTimersByTimeAsync(10);

      expect(await render).toBe(renderedUrlOf(PAGES[0]));
      expect(overlayControl.calls).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
