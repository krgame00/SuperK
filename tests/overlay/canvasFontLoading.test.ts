import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  CANVAS_FONT_SAMPLE_TEXT,
  ensureBubblesFontsLoaded,
  ensureCanvasFontLoaded,
  resolveCanvasFontFamily,
} from "@/lib/overlay/canvasFont";
import {
  applyTranslationOverlay,
  type TranslatedBubble,
} from "@/lib/translationOverlay";
import { undoManager } from "@/lib/undoManager";

function installMemoryStorage(): void {
  const store = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
  Object.defineProperty(window, "localStorage", { value: storage, configurable: true, writable: true });
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true, writable: true });
}

function createCanvasMock(drawnFonts: string[]) {
  let currentFont = "16px sans-serif";
  const ctx = {
    get font() {
      return currentFont;
    },
    set font(val: string) {
      currentFont = val;
    },
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 0,
    lineJoin: "round",
    lineCap: "round",
    miterLimit: 2,
    globalAlpha: 1,
    textAlign: "center",
    textBaseline: "middle",
    shadowColor: "",
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    transform: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    strokeText: vi.fn(),
    fillText: vi.fn(() => {
      drawnFonts.push(currentFont);
    }),
    measureText: vi.fn((text: string) => ({
      width: text.length * 10,
      actualBoundingBoxAscent: 10,
      actualBoundingBoxDescent: 4,
    })),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(16) })),
    drawImage: vi.fn(),
  };
  return vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
}

describe("canvasFont Thai subset loading & auto-repaint", () => {
  beforeEach(() => {
    installMemoryStorage();
    undoManager.clear();
    document.documentElement.style.setProperty("--font-itim", '"Itim", "Itim Fallback"');
    document.documentElement.style.setProperty("--font-mali", '"Mali", "Mali Fallback"');
    document.documentElement.style.setProperty("--font-sriracha", '"Sriracha", "Sriracha Fallback"');
    document.documentElement.style.setProperty("--font-kanit", '"Kanit", "Kanit Fallback"');
    document.documentElement.style.setProperty("--font-prompt", '"Prompt", "Prompt Fallback"');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    document.documentElement.style.removeProperty("--font-itim");
    document.documentElement.style.removeProperty("--font-mali");
    document.documentElement.style.removeProperty("--font-sriracha");
    document.documentElement.style.removeProperty("--font-kanit");
    document.documentElement.style.removeProperty("--font-prompt");
    document.body.innerHTML = "";
  });

  test("ensureCanvasFontLoaded passes Thai sample text for both 400 and 700 weights and resolves --font-manga via --font-itim", async () => {
    expect(resolveCanvasFontFamily("var(--font-manga)")).toBe('"Itim", "Itim Fallback"');
    expect(resolveCanvasFontFamily("manga")).toBe('"Itim", "Itim Fallback"');

    const loadedFamilies = new Set<string>();
    const loadMock = vi.fn(async (fontDesc: string, text?: string) => {
      if (text && /[ก-ฮ]/.test(text)) {
        loadedFamilies.add(fontDesc);
      }
      return [{}];
    });
    const checkMock = vi.fn((fontDesc: string, text?: string) => {
      if (!text || !/[ก-ฮ]/.test(text)) return false;
      return loadedFamilies.has(fontDesc);
    });
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { load: loadMock, check: checkMock },
    });

    const ok = await ensureCanvasFontLoaded("var(--font-manga)", "สวัสดี");
    expect(ok).toBe(true);
    expect(loadMock).toHaveBeenCalledTimes(2);
    expect(loadMock).toHaveBeenCalledWith(
      '400 16px "Itim", "Itim Fallback"',
      expect.stringContaining(CANVAS_FONT_SAMPLE_TEXT),
    );
    expect(loadMock).toHaveBeenCalledWith(
      '700 16px "Itim", "Itim Fallback"',
      expect.stringContaining("สวัสดี"),
    );
  });

  test("ensureBubblesFontsLoaded loads global, per-bubble, and categoryFonts overrides", async () => {
    const loadMock = vi.fn<(font: string, text?: string) => Promise<unknown[]>>(async () => [{}]);
    const checkMock = vi.fn(() => true);
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { load: loadMock, check: checkMock },
    });

    const bubbles: TranslatedBubble[] = [
      { box: [10, 10, 100, 100], t: "ข้อความปกติ" },
      { box: [10, 120, 100, 220], t: "เสียงตะโกน!", bubbleCategory: "shouting" },
      {
        box: [10, 240, 100, 340],
        t: "ฟอนต์เฉพาะกล่อง",
        ...({ fontFamily: "Mali, sans-serif" } as object),
      },
      {
        box: [10, 360, 100, 460],
        t: "ลบแล้ว",
        deleted: true,
        ...({ fontFamily: "Prompt, sans-serif" } as object),
      },
    ];

    const ok = await ensureBubblesFontsLoaded(bubbles, {
      fontFamily: "Itim, sans-serif",
      textColor: "#000000",
      textOutline: "#ffffff",
      fontSizeMultiplier: 1,
      categoryFonts: { shouting: "Sriracha, sans-serif" },
    });

    expect(ok).toBe(true);
    const descriptors = loadMock.mock.calls.map((c) => String(c[0]));
    expect(descriptors.some((d) => d.includes('"Itim"'))).toBe(true);
    expect(descriptors.some((d) => d.includes('"Sriracha"'))).toBe(true);
    expect(descriptors.some((d) => d.includes('"Mali"'))).toBe(true);
    expect(descriptors.some((d) => d.includes('"Prompt"'))).toBe(false);
    for (const call of loadMock.mock.calls) {
      expect(String(call[1])).toMatch(/[ก-ฮ]/);
    }
  });

  test("single applyUpdates font switch loads Thai subset, clears snapshot, and auto-repaints once loaded", async () => {
    vi.useFakeTimers();
    const drawnFonts: string[] = [];
    createCanvasMock(drawnFonts);

    const loadedThaiFamilies = new Set<string>(['"Itim", "Itim Fallback"']);
    let resolveMali!: () => void;
    const maliGate = new Promise<void>((resolve) => {
      resolveMali = resolve;
    });

    const loadMock = vi.fn(async (fontDesc: string, text?: string) => {
      if (fontDesc.includes('"Mali"') && text && /[ก-ฮ]/.test(text)) {
        await maliGate;
        loadedThaiFamilies.add('"Mali", "Mali Fallback"');
      }
      return [{}];
    });
    const checkMock = vi.fn((fontDesc: string, text?: string) => {
      if (!text || !/[ก-ฮ]/.test(text)) return false;
      for (const fam of loadedThaiFamilies) {
        if (fontDesc.includes(fam)) return true;
      }
      return false;
    });
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { load: loadMock, check: checkMock },
    });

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

    const bubble: TranslatedBubble = { box: [100, 100, 300, 400], t: "คำแปลภาษาไทย" };
    let selectedBridge: { applyUpdates: (u: Record<string, unknown>) => void } | null = null;
    const listener = (e: Event) => {
      selectedBridge = (e as CustomEvent).detail;
    };
    window.addEventListener("superk:bubble-selected", listener);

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
      undefined,
      "th",
    );
    await vi.runAllTimersAsync();

    const wrapper = container.querySelector<HTMLElement>(".translation-bubble-wrapper")!;
    wrapper.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(selectedBridge).not.toBeNull();

    loadMock.mockClear();
    drawnFonts.length = 0;

    // Single selection of Mali (no second click!)
    selectedBridge!.applyUpdates({ fontFamily: "Mali, sans-serif" });
    expect(loadMock).toHaveBeenCalledWith(
      '400 16px "Mali", "Mali Fallback"',
      expect.stringMatching(/[ก-ฮ]/),
    );
    expect(loadMock).toHaveBeenCalledWith(
      '700 16px "Mali", "Mali Fallback"',
      expect.stringMatching(/[ก-ฮ]/),
    );

    const countBeforeResolve = drawnFonts.length;
    resolveMali();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await vi.runAllTimersAsync();

    expect(drawnFonts.length).toBeGreaterThan(countBeforeResolve);
    expect(drawnFonts[drawnFonts.length - 1]).toContain('"Mali", "Mali Fallback"');
    expect(bubble.layoutSnapshot?.fontFamily).toBe('"Mali", "Mali Fallback"');

    window.removeEventListener("superk:bubble-selected", listener);
    viewport.remove();
  });

  test("rapid font switch ignores stale Mali load after switching to Sriracha", async () => {
    vi.useFakeTimers();
    const drawnFonts: string[] = [];
    createCanvasMock(drawnFonts);

    const loadedThaiFamilies = new Set<string>(['"Itim", "Itim Fallback"']);
    let resolveMali!: () => void;
    let resolveSriracha!: () => void;
    const maliGate = new Promise<void>((resolve) => {
      resolveMali = resolve;
    });
    const srirachaGate = new Promise<void>((resolve) => {
      resolveSriracha = resolve;
    });

    const loadMock = vi.fn(async (fontDesc: string) => {
      if (fontDesc.includes('"Mali"')) {
        await maliGate;
        loadedThaiFamilies.add('"Mali", "Mali Fallback"');
      } else if (fontDesc.includes('"Sriracha"')) {
        await srirachaGate;
        loadedThaiFamilies.add('"Sriracha", "Sriracha Fallback"');
      }
      return [{}];
    });
    const checkMock = vi.fn((fontDesc: string, text?: string) => {
      if (!text || !/[ก-ฮ]/.test(text)) return false;
      for (const fam of loadedThaiFamilies) {
        if (fontDesc.includes(fam)) return true;
      }
      return false;
    });
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { load: loadMock, check: checkMock },
    });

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

    const bubble: TranslatedBubble = { box: [100, 100, 300, 400], t: "สลับฟอนต์เร็ว" };
    let selectedBridge: { applyUpdates: (u: Record<string, unknown>) => void } | null = null;
    const listener = (e: Event) => {
      selectedBridge = (e as CustomEvent).detail;
    };
    window.addEventListener("superk:bubble-selected", listener);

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
      undefined,
      "th",
    );
    await vi.runAllTimersAsync();

    const wrapper = container.querySelector<HTMLElement>(".translation-bubble-wrapper")!;
    wrapper.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));

    selectedBridge!.applyUpdates({ fontFamily: "Mali, sans-serif" });
    selectedBridge!.applyUpdates({ fontFamily: "Sriracha, sans-serif" });

    drawnFonts.length = 0;
    resolveMali();
    await Promise.resolve();
    await Promise.resolve();
    await vi.runAllTimersAsync();
    // Stale Mali must NOT repaint over Sriracha
    expect(drawnFonts.some((f) => f.includes('"Mali"'))).toBe(false);

    resolveSriracha();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await vi.runAllTimersAsync();
    expect(drawnFonts[drawnFonts.length - 1]).toContain('"Sriracha", "Sriracha Fallback"');
    expect(bubble.layoutSnapshot?.fontFamily).toBe('"Sriracha", "Sriracha Fallback"');

    window.removeEventListener("superk:bubble-selected", listener);
    viewport.remove();
  });
});
