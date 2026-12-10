import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  applyTranslationOverlay,
  readPageOverlayAdjustments,
  type TranslatedBubble,
} from "@/lib/translationOverlay";
import { undoManager } from "@/lib/undoManager";
import type { SelectedBubbleBridge } from "@/lib/overlay/interactionTypes";
import { openBubbleLiveEditor } from "@/lib/overlay/bubbleEditor";

describe("Overlay UX & Root-Cause Bug Fixes", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    undoManager.clear();
    const storageValues = new Map<string, string>();
    const storage: Storage = {
      get length() {
        return storageValues.size;
      },
      clear: () => storageValues.clear(),
      getItem: (key: string) => storageValues.get(key) ?? null,
      key: (index: number) => Array.from(storageValues.keys())[index] ?? null,
      removeItem: (key: string) => {
        storageValues.delete(key);
      },
      setItem: (key: string, value: string) => {
        storageValues.set(key, value);
      },
    };
    Object.defineProperty(window, "localStorage", {
      value: storage,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "localStorage", {
      value: storage,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { load: vi.fn().mockResolvedValue([]) },
    });
    localStorage.clear();
  });

  const setupOverlay = async (bubbleOverrides: Partial<TranslatedBubble> = {}) => {
    const viewport = document.createElement("div");
    const container = document.createElement("div");
    const chromeRoot = document.createElement("div");
    chromeRoot.setAttribute("data-overlay-chrome-layer", "true");
    const image = document.createElement("img");
    Object.defineProperties(image, {
      complete: { configurable: true, value: true },
      naturalWidth: { configurable: true, value: 1000 },
      naturalHeight: { configurable: true, value: 1200 },
    });
    container.appendChild(image);
    viewport.appendChild(container);
    viewport.appendChild(chromeRoot);
    document.body.appendChild(viewport);

    const bubble: TranslatedBubble = {
      box: [100, 100, 300, 400],
      t: "บรรทัดหนึ่ง\nบรรทัดสอง",
      ...bubbleOverrides,
    };

    const onBubblesMutated = vi.fn();
    let selectedBridge: SelectedBubbleBridge | null = null;
    const bridgeListener = (e: Event) => {
      selectedBridge = (e as CustomEvent<SelectedBubbleBridge | null>).detail;
    };
    window.addEventListener("superk:bubble-selected", bridgeListener);

    await applyTranslationOverlay(
      [bubble],
      "single",
      0,
      vi.fn(),
      undefined,
      {
        current: {
          fontFamily: "Itim, sans-serif",
          textColor: "#000000",
          textOutline: "#ffffff",
          fontSizeMultiplier: 1,
        },
      },
      container,
      undefined,
      onBubblesMutated,
      "th",
    );
    await vi.runAllTimersAsync();

    const wrapper = container.querySelector<HTMLElement>(".translation-bubble-wrapper")!;
    wrapper.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));

    return {
      viewport,
      container,
      chromeRoot,
      wrapper,
      bubble,
      onBubblesMutated,
      getSelectedBridge: () => selectedBridge,
      cleanup: () => {
        window.removeEventListener("superk:bubble-selected", bridgeListener);
        viewport.remove();
      },
    };
  };

  test("Inspector bridge exposes real geometry and applies width/x/text updates with undo/redo", async () => {
    const ctx = await setupOverlay();
    const bridge = ctx.getSelectedBridge();
    expect(bridge).toBeTruthy();

    const geomBefore = bridge!.getGeometry?.();
    expect(geomBefore).toBeTruthy();
    expect(geomBefore!.width).toBeGreaterThan(0);

    ctx.onBubblesMutated.mockClear();
    const nextWidth = Math.max(60, Math.round(geomBefore!.width * 0.88));
    bridge!.applyUpdates({ width: nextWidth, x: geomBefore!.x + 12 });

    // Only a single mutation notification per update (no duplicate call)
    expect(ctx.onBubblesMutated).toHaveBeenCalledTimes(1);
    expect(bridge!.getGeometry?.()?.width).toBe(nextWidth);
    const adjAfterWidth = Object.values(readPageOverlayAdjustments("page-0"))[0];
    expect(Math.round(adjAfterWidth.bw)).toBe(nextWidth);

    // Text update (e.g. stripManualLineBreaks button) works end-to-end
    bridge!.applyUpdates({ text: "บรรทัดหนึ่ง บรรทัดสอง" });
    expect(ctx.bubble.t).toBe("บรรทัดหนึ่ง บรรทัดสอง");
    expect(ctx.bubble.translated).toBe("บรรทัดหนึ่ง บรรทัดสอง");

    // Undo restores text, second undo restores width
    expect(undoManager.canUndo()).toBe(true);
    undoManager.undo();
    expect(ctx.bubble.t).toBe("บรรทัดหนึ่ง\nบรรทัดสอง");

    undoManager.undo();
    expect(bridge!.getGeometry?.()?.width).toBe(geomBefore!.width);

    // Redo re-applies width and text
    undoManager.redo();
    expect(bridge!.getGeometry?.()?.width).toBe(nextWidth);
    undoManager.redo();
    expect(ctx.bubble.t).toBe("บรรทัดหนึ่ง บรรทัดสอง");

    ctx.cleanup();
  });

  test("askAiReview ignores late AI response after live editor is cancelled", async () => {
    let resolveFetch!: (value: Response) => void;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const tlContainer = document.createElement("div");
    const chromeRoot = document.createElement("div");
    const wrapper = document.createElement("div");
    tlContainer.appendChild(wrapper);
    document.body.append(tlContainer, chromeRoot);

    const bubble: TranslatedBubble = {
      box: [100, 100, 300, 400],
      original_text: "こんにちは",
      t: "สวัสดีเดิม",
      translated: "สวัสดีเดิม",
    };
    const renderBubble = vi.fn();
    const saveAdjustment = vi.fn();

    openBubbleLiveEditor({
      bubble,
      wrapper,
      tlContainer,
      chromeRoot,
      pageWidth: 1000,
      pageHeight: 1200,
      getCurrentRect: () => ({ x: 100, y: 100, w: 300, h: 200 }),
      effectiveTarget: "th",
      reviewApiKeyProvider: () => "test-key",
      renderBubble,
      saveAdjustment,
      setActiveEditorPosition: vi.fn(),
    });

    const askAiBtn = chromeRoot.querySelector<HTMLButtonElement>('[data-review-action="ask-ai"]')!;
    const cancelBtn = chromeRoot.querySelector<HTMLButtonElement>('button[aria-label="ยกเลิกการแก้ไข"]')!;
    expect(askAiBtn).toBeTruthy();

    askAiBtn.click();
    cancelBtn.click();

    // Resolve AI request AFTER editor has been cancelled and removed
    resolveFetch(
      new Response(
        JSON.stringify({
          reviews: [{ index: 0, status: "suggested", suggestion: "สวัสดีจาก AI", reason: "better" }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    await Promise.resolve();
    await Promise.resolve();

    expect(bubble.t).toBe("สวัสดีเดิม");
    expect(bubble.translated).toBe("สวัสดีเดิม");

    fetchSpy.mockRestore();
    tlContainer.remove();
    chromeRoot.remove();
  });
});
