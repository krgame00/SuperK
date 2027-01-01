import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import {
  useTranslation,
  sendDesktopNotification,
  type PreparedTranslationPage,
} from "@/hooks/useTranslation";
import { sampleBubbleRegion } from "@/lib/colorMatching/canvasSampler";
import { saveProjectSession } from "@/lib/projectStore";
import { applyTranslationOverlay } from "@/lib/translationOverlay";

vi.mock("@/lib/colorMatching/canvasSampler", async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/colorMatching/canvasSampler')>(),
  sampleBubbleRegion: vi.fn(() => null),
}));

vi.mock("@/lib/translationOverlay", () => ({
  applyTranslationOverlay: vi.fn(
    async (firstArg: unknown, ...restArgs: unknown[]) => {
      const normalizedCall = Array.isArray(firstArg)
        ? {
            _bubbles: firstArg,
            viewMode: restArgs[0],
            _pageIndex: restArgs[2],
            _setTranslationResult: restArgs[3],
            onComplete: restArgs[4],
            containerOverride: restArgs[6],
          }
        : (firstArg as Record<string, unknown>);
      const { onComplete, containerOverride } = normalizedCall as {
        _bubbles?: unknown;
        viewMode?: "single" | "scroll" | "offscreen";
        _pageIndex?: number;
        _setTranslationResult?: (message: string | null) => void;
        onComplete?: (dataUrl: string) => void;
        containerOverride?: HTMLElement;
      };

      const preparedSrc = containerOverride
        ?.querySelector("img")
        ?.getAttribute("src");
      onComplete?.(
        containerOverride
          ? `data:offscreen,${preparedSrc}`
          : "data:interactive",
      );
    },
  ),
}));

vi.mock("@/lib/projectStore", () => ({
  saveProjectSession: vi.fn().mockResolvedValue(undefined),
  loadProjectSession: vi.fn().mockResolvedValue(null),
  clearProjectSession: vi.fn().mockResolvedValue(undefined),
  deleteAsset: vi.fn().mockResolvedValue(undefined),
}));

const translatedBubble = {
  box: [10, 20, 40, 80],
  t: "สวัสดี",
};

const imageResponse = () =>
  new Response(new Blob(["clean"], { type: "image/png" }), { status: 200 });

const successResponse = () =>
  Response.json({
    text: JSON.stringify({
      bubbles: [translatedBubble],
    }),
  });

const storage = (() => {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => [...values.keys()][index] ?? null,
    removeItem: (key: string) => {
      values.delete(key);
    },
    setItem: (key: string, value: string) => {
      values.set(key, String(value));
    },
  } satisfies Storage;
})();

test("checks source-backed translation quality before drawing a page", async () => {
  const order: string[] = [];
  vi.spyOn(globalThis,"fetch").mockImplementation(async input => {
    const url=String(input);
    if(url === "blob:original") return imageResponse();
    if(url === "/api/translate") return Response.json({text:JSON.stringify({bubbles:[{...translatedBubble,original_text:"Hello."}]})});
    if(url === "/api/translation-review") {
      order.push("review");
      return Response.json({reviews:[{id:"0",status:"suggested",suggestion:"สวัสดีครับ",reason:"ตรวจสำนวน"}]});
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
  const {result}=renderHook(()=>useTranslation({currentPage:0,pages:["blob:original"],viewMode:"single",
    preparePageForTranslation:async()=>({recognitionUrl:"blob:original",backgroundUrl:"blob:clean"})}));
  await act(async()=>{expect(await result.current.handleTranslate()).toBe(true);});
  expect(order).toEqual(["review"]);
  const rendered=((vi.mocked(applyTranslationOverlay).mock.calls.filter(call=>(call[0] as { viewMode?: string }).viewMode==="offscreen").at(-1)?.[0] as { bubbles?: Array<{t:string;translationReview?:{status:string}}> } | undefined)?.bubbles) ?? []; // final render (optimistic preview draws first)
  expect(rendered[0]).toMatchObject({t:"สวัสดี",translationReview:{status:"suggested"}});
  expect(result.current.translationResult).toContain("คำแปล");
});

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: storage,
  });
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: storage,
  });
  storage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("reads Original pixels and renders translated bubbles onto Clean", async () => {
  const pages = ["blob:original"];
  const order: string[] = [];
  const preparePageForTranslation = vi.fn(async () => {
    order.push("clean");
    return {
      recognitionUrl: "blob:original",
      backgroundUrl: "blob:clean",
    };
  });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url === "blob:original") {
      order.push("load-original");
      return imageResponse();
    }
    if (url === "/api/translate") {
      order.push("translate");
      return successResponse();
    }
    throw new Error(`unexpected fetch: ${url}`);
  });

  const { result } = renderHook(() =>
    useTranslation({
      currentPage: 0,
      pages,
      viewMode: "single",
      preparePageForTranslation,
    }),
  );

  await act(async () => {
    expect(await result.current.handleTranslate()).toBe(true);
  });

  expect(order).toEqual(["clean", "load-original", "translate"]);
  const offscreenCall = vi
    .mocked(applyTranslationOverlay)
    .mock.calls.find((call) => (call[0] as { viewMode?: string }).viewMode === "offscreen");
  expect(
    (offscreenCall?.[0] as { containerOverride?: HTMLElement } | undefined)?.containerOverride?.querySelector("img")?.getAttribute("src"),
  ).toBe("blob:clean");
});

test("does not treat the cleaning mask as glyph evidence for automatic text color sampling", async () => {
  const pages = ["blob:original"];
  const preparePageForTranslation = vi.fn().mockResolvedValue({
    recognitionUrl: "blob:original",
    backgroundUrl: "blob:clean",
    maskUrl: "blob:glyph-mask",
  });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url === "blob:original") return imageResponse();
    if (url === "/api/translate") return successResponse();
    throw new Error(`unexpected fetch: ${url}`);
  });

  const { result } = renderHook(() =>
    useTranslation({
      currentPage: 0,
      pages,
      viewMode: "single",
      preparePageForTranslation,
    }),
  );

  await act(async () => {
    expect(await result.current.handleTranslate()).toBe(true);
  });

  expect(vi.mocked(sampleBubbleRegion)).toHaveBeenCalledWith(
    expect.any(HTMLImageElement),
    translatedBubble.box,
  );
});
test("keeps translation successful when source-style sampling fails", async () => {
  const pages = ["blob:original"];
  const preparePageForTranslation = vi.fn().mockResolvedValue({
    recognitionUrl: "blob:original",
    backgroundUrl: "blob:clean",
  });
  vi.mocked(sampleBubbleRegion).mockImplementationOnce(() => {
    throw new Error("style sampler failed");
  });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url === "blob:original") return imageResponse();
    if (url === "/api/translate") return successResponse();
    throw new Error(`unexpected fetch: ${url}`);
  });

  const { result } = renderHook(() =>
    useTranslation({
      currentPage: 0,
      pages,
      viewMode: "single",
      preparePageForTranslation,
    }),
  );

  await act(async () => {
    expect(await result.current.handleTranslate()).toBe(true);
  });

  expect(applyTranslationOverlay).toHaveBeenCalled();
  expect(result.current.bubbleCacheRef.current.get("blob:original")?.length).toBe(1);
});

test("re-translation preserves a manual source-style override", async () => {
  const pages = ["blob:original"];
  const preparePageForTranslation = vi.fn().mockResolvedValue({
    recognitionUrl: "blob:original",
    backgroundUrl: "blob:clean",
  });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url === "blob:original") return imageResponse();
    if (url === "/api/translate") return successResponse();
    throw new Error(`unexpected fetch: ${url}`);
  });

  const { result } = renderHook(() =>
    useTranslation({
      currentPage: 0,
      pages,
      viewMode: "single",
      preparePageForTranslation,
    }),
  );

  await act(async () => {
    expect(await result.current.handleTranslate()).toBe(true);
  });
  const cached = result.current.bubbleCacheRef.current.get("blob:original")!;
  cached[0].styleProfile = {
    fill: "#123456",
    outline: "#654321",
    hasOutline: true,
    outlineWidthRatio: 0.11,
    opacity: 0.8,
    fillGradient: {
      angleDeg: 90,
      stops: [
        { offset: 0, color: "#123456" },
        { offset: 1, color: "#abcdef" },
      ],
    },
    fillConfidence: 1,
    outlineConfidence: 1,
    confidenceBand: "high",
    source: "manual",
    category: "dialogue",
  };

  await act(async () => {
    expect(await result.current.handleTranslate()).toBe(true);
  });

  expect(result.current.bubbleCacheRef.current.get("blob:original")?.[0].styleProfile)
    .toMatchObject({
      fill: "#123456",
      outline: "#654321",
      hasOutline: true,
      outlineWidthRatio: 0.11,
      opacity: 0.8,
      source: "manual",
      category: "dialogue",
      fillGradient: {
        angleDeg: 90,
      },
    });
});

test("keeps translation caches keyed by the original URL", async () => {
  const pages = ["blob:original"];
  const preparePageForTranslation = vi.fn().mockResolvedValue({
    recognitionUrl: "blob:original",
    backgroundUrl: "blob:clean",
  });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url === "blob:original") return imageResponse();
    if (url === "/api/translate") return successResponse();
    throw new Error(`unexpected fetch: ${url}`);
  });

  const { result } = renderHook(() =>
    useTranslation({
      currentPage: 0,
      pages,
      viewMode: "single",
      preparePageForTranslation,
    }),
  );

  await act(async () => {
    await result.current.handleTranslate();
  });

  expect(result.current.bubbleCacheRef.current.has("blob:original")).toBe(true);
  expect(result.current.bubbleCacheRef.current.has("blob:clean")).toBe(false);
  expect(
    result.current.translatedImageCacheRef.current.has("blob:original"),
  ).toBe(true);
  expect(
    result.current.translatedImageCacheRef.current.has("blob:clean"),
  ).toBe(false);
});

test("cleaning failure prevents every translation fetch", async () => {
  const pages = ["blob:original"];
  const preparePageForTranslation = vi
    .fn()
    .mockRejectedValue(new Error("clean failed"));
  const fetchSpy = vi.spyOn(globalThis, "fetch");

  const { result } = renderHook(() =>
    useTranslation({
      currentPage: 0,
      pages,
      viewMode: "single",
      preparePageForTranslation,
    }),
  );

  await act(async () => {
    expect(await result.current.handleTranslate()).toBe(false);
  });

  expect(fetchSpy).not.toHaveBeenCalled();
  expect(result.current.translationResult).toContain("clean failed");
});

test("batch skips a cleaning failure and continues", async () => {
  vi.useFakeTimers();
  const pages = ["blob:one", "blob:two", "blob:three"];
  const preparePageForTranslation = vi.fn(async (url: string) => {
    if (url === "blob:two") throw new Error("clean failed");
    return {
      recognitionUrl: url,
      backgroundUrl: `blob:clean-${url.split(":")[1]}`,
    };
  });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (pages.includes(url)) return imageResponse();
    if (url === "/api/translate") return successResponse();
    throw new Error(`unexpected fetch: ${url}`);
  });

  const { result } = renderHook(() =>
    useTranslation({
      currentPage: 0,
      pages,
      viewMode: "single",
      preparePageForTranslation,
    }),
  );

  let batch!: Promise<unknown>;
  act(() => {
    batch = result.current.handleTranslateAll();
  });
  await act(async () => {
    await vi.runAllTimersAsync();
    await batch;
  });

  expect(preparePageForTranslation).toHaveBeenCalledTimes(3);
  expect(result.current.batchFailures).toEqual([
    expect.objectContaining({ pageIndex: 1, stage: "cleaning" }),
  ]);
  expect(result.current.bubbleCacheRef.current.has("blob:three")).toBe(true);
});

test("batch translation continues when source-style sampling fails", async () => {
  vi.useFakeTimers();
  const pages = ["blob:one", "blob:two"];
  const preparePageForTranslation = vi.fn(async (url: string) => ({
    recognitionUrl: url,
    backgroundUrl: `blob:clean-${url.split(":")[1]}`,
  }));
  vi.mocked(sampleBubbleRegion)
    .mockImplementationOnce(() => { throw new Error("style sampler failed"); })
    .mockImplementationOnce(() => { throw new Error("style sampler failed"); });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (pages.includes(url)) return imageResponse();
    if (url === "/api/translate") return successResponse();
    throw new Error(`unexpected fetch: ${url}`);
  });

  const { result } = renderHook(() =>
    useTranslation({
      currentPage: 0,
      pages,
      viewMode: "single",
      preparePageForTranslation,
    }),
  );

  let batch!: Promise<unknown>;
  act(() => {
    batch = result.current.handleTranslateAll();
  });
  await act(async () => {
    await vi.runAllTimersAsync();
    await batch;
  });

  expect(result.current.batchFailures).toEqual([]);
  expect(result.current.bubbleCacheRef.current.has("blob:one")).toBe(true);
  expect(result.current.bubbleCacheRef.current.has("blob:two")).toBe(true);
});

test("one automatic network retry reuses one prepared URL", async () => {
  vi.useFakeTimers();
  const pages = ["blob:one"];
  const preparePageForTranslation = vi.fn().mockResolvedValue({
    recognitionUrl: "blob:one",
    backgroundUrl: "blob:clean",
  });
  let apiCalls = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url === "blob:one") return imageResponse();
    if (url === "/api/translate") {
      apiCalls += 1;
      if (apiCalls === 1) {
        return Response.json(
          {
            error: "Network transport failed",
            code: "NETWORK_ERROR",
            retryable: true,
          },
          { status: 502 },
        );
      }
      return successResponse();
    }
    throw new Error(`unexpected fetch: ${url}`);
  });

  const { result } = renderHook(() =>
    useTranslation({
      currentPage: 0,
      pages,
      viewMode: "single",
      preparePageForTranslation,
    }),
  );

  let batch!: Promise<unknown>;
  act(() => {
    batch = result.current.handleTranslateAll();
  });
  await act(async () => {
    await vi.runAllTimersAsync();
    await batch;
  });

  expect(preparePageForTranslation).toHaveBeenCalledOnce();
  expect(apiCalls).toBe(2);
});

test("router timeout does not rerun the full translation request", async () => {
  vi.useFakeTimers();
  const pages = ["blob:one"];
  const preparePageForTranslation = vi.fn().mockResolvedValue({
    recognitionUrl: "blob:one",
    backgroundUrl: "blob:clean",
  });
  let apiCalls = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url === "blob:one") return imageResponse();
    if (url === "/api/translate") {
      apiCalls += 1;
      return Response.json(
        {
          error: "Gemini timeout",
          code: "GEMINI_TIMEOUT",
          retryable: true,
        },
        { status: 504 },
      );
    }
    throw new Error(`unexpected fetch: ${url}`);
  });

  const { result } = renderHook(() =>
    useTranslation({
      currentPage: 0,
      pages,
      viewMode: "single",
      preparePageForTranslation,
    }),
  );

  let batch!: Promise<unknown>;
  act(() => {
    batch = result.current.handleTranslateAll();
  });
  await act(async () => {
    await vi.runAllTimersAsync();
    await batch;
  });

  expect(apiCalls).toBe(1);
  expect(result.current.batchFailures).toEqual([
    expect.objectContaining({ pageIndex: 0, stage: "translation" }),
  ]);
});

test.each(['recovered', 'missing', 'blocked'] as const)("recovers only an uncovered detected region and retains partial translations: %s", async outcome => {
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(1000);
  vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(1000);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({drawImage:vi.fn(),fillRect:vi.fn()} as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,Y3JvcA==');
  let requests=0;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    if (String(input)==='blob:original') return imageResponse();
    if (String(input)==='/api/translate') {
      requests++;
      if(requests===1) return successResponse();
      expect(JSON.parse(String(init?.body)).imageBase64).toBe('Y3JvcA==');
      if(outcome==='blocked') return Response.json({error:'blocked',code:'SAFETY_BLOCKED'},{status:400});
      return Response.json({text:JSON.stringify({bubbles:outcome==='recovered'?[{box:[100,100,900,900],t:'ลาก่อน'}]:[]})});
    }
    throw new Error('unexpected fetch');
  });
  const {result}=renderHook(()=>useTranslation({currentPage:0,pages:['blob:original'],viewMode:'single',
    preparePageForTranslation:async()=>({recognitionUrl:'blob:original',backgroundUrl:'blob:clean',
      textScope:{allowed:[translatedBubble.box,[500,500,600,600]],excluded:[]}}),
  }));
  await act(async()=>{expect(await result.current.handleTranslate()).toBe(true);});
  expect(requests).toBe(2);
  const cached=result.current.bubbleCacheRef.current.get('blob:original')!;
  expect(cached[0].t).toBe('สวัสดี');
  expect(cached).toHaveLength(outcome==='recovered'?2:1);
  if(outcome==='recovered') expect(cached[1].box).toEqual([500,500,601,601]);
  else expect(result.current.translationResult).toContain('ยังขาดคำแปล 1 จุด');
});

test('does not recreate a deliberately deleted Auto bubble when the provider returns it again', async () => {
  vi.spyOn(globalThis,'fetch').mockImplementation(async input => String(input)==='blob:original'?imageResponse():successResponse());
  const {result}=renderHook(()=>useTranslation({currentPage:0,pages:['blob:original'],viewMode:'single',
    preparePageForTranslation:async()=>({recognitionUrl:'blob:original',backgroundUrl:'blob:clean',
      textScope:{allowed:[translatedBubble.box],excluded:[]}}),
  }));
  result.current.bubbleCacheRef.current.set('blob:original',[{...translatedBubble,deleted:true}]);
  await act(async()=>{expect(await result.current.handleTranslate()).toBe(true);});
  const cached=result.current.bubbleCacheRef.current.get('blob:original')!;
  expect(cached).toHaveLength(1);
  expect(cached[0].deleted).toBe(true);
});

test("cancellation during preparation prevents the next page", async () => {
  vi.useFakeTimers();
  const pages = ["blob:one", "blob:two"];
  let cancelTranslateAll = () => {};
  const preparePageForTranslation = vi.fn(
    async (_url: string, pageIndex: number) => {
      if (pageIndex === 0) cancelTranslateAll();
      return {
        recognitionUrl: pages[pageIndex],
        backgroundUrl: `blob:clean-${pageIndex + 1}`,
      };
    },
  );
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (pages.includes(url)) return imageResponse();
    if (url === "/api/translate") return successResponse();
    throw new Error(`unexpected fetch: ${url}`);
  });

  const { result } = renderHook(() =>
    useTranslation({
      currentPage: 0,
      pages,
      viewMode: "single",
      preparePageForTranslation,
    }),
  );
  cancelTranslateAll = result.current.cancelTranslateAll;

  let batch!: Promise<unknown>;
  act(() => {
    batch = result.current.handleTranslateAll();
  });
  await act(async () => {
    await vi.runAllTimersAsync();
    await batch;
  });

  expect(preparePageForTranslation).toHaveBeenCalledTimes(1);
  expect(preparePageForTranslation).toHaveBeenCalledWith("blob:one", 0, expect.any(AbortSignal));
  expect(result.current.bubbleCacheRef.current.has("blob:two")).toBe(false);
});

test("cleans future pages serially up to the prefetch cap while the first translation is blocked", async () => {
  const pages = Array.from({ length: 6 }, (_, index) => `blob:page-${index}`);
  let releaseTranslation!: (response: Response) => void;
  const blockedTranslation = new Promise<Response>((resolve) => { releaseTranslation = resolve; });
  let activeCleaners = 0;
  let peakCleaners = 0;
  const cleaned: number[] = [];
  const preparePageForTranslation = vi.fn(async (url: string, index: number) => {
    activeCleaners++;
    peakCleaners = Math.max(peakCleaners, activeCleaners);
    await Promise.resolve();
    cleaned.push(index);
    activeCleaners--;
    return { recognitionUrl: url, backgroundUrl: `${url}-clean` };
  });
  const translated: string[] = [];
  let recognitionPage = "";
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (pages.includes(url)) {
      recognitionPage = url;
      return imageResponse();
    }
    if (url === "/api/translate") {
      translated.push(recognitionPage);
      return translated.length === 1 ? blockedTranslation : successResponse();
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
  const { result } = renderHook(() => useTranslation({ currentPage: 0, pages, viewMode: "single", preparePageForTranslation, prefetchCap: 8 }));
  let batch!: Promise<unknown>;
  act(() => { batch = result.current.handleTranslateAll(); });
  await act(async () => { for (let tick = 0; tick < 50; tick++) await Promise.resolve(); });
  expect(translated).toEqual([pages[0]]);
  expect(cleaned).toEqual([0, 1, 2, 3, 4, 5]); // prefetch cap 8 covers the whole book
  expect(peakCleaners).toBe(1);
  expect(result.current.translateAllProgress?.secondaryMessage).toContain("5");
  releaseTranslation(successResponse());
  await act(async () => { await batch; });
  expect(cleaned).toEqual([0, 1, 2, 3, 4, 5]);
  expect(translated).toEqual(pages);
  expect(result.current.batchFailures).toEqual([]);
});

test("single translation clears stale visible bubbles while preserving their cached edits", async () => {
  let releasePreparation!: (value: PreparedTranslationPage) => void;
  const pending = new Promise<PreparedTranslationPage>((resolve) => { releasePreparation = resolve; });
  const { result } = renderHook(() => useTranslation({ currentPage: 0, pages: ["blob:one"], viewMode: "single", preparePageForTranslation: () => pending }));
  const cached = [{ ...translatedBubble, isManual: true }];
  act(() => {
    result.current.bubbleCacheRef.current.set("blob:one", cached);
    result.current.setActiveBubbles(cached);
  });
  let translation!: Promise<boolean>;
  act(() => { translation = result.current.handleTranslate(); });
  expect(result.current.activeBubbles).toEqual([]);
  expect(result.current.bubbleCacheRef.current.get("blob:one")).toBe(cached);
  expect(vi.mocked(applyTranslationOverlay)).toHaveBeenCalledWith({
    bubbles: [],
    viewMode: "single",
    currentPage: 0,
    setTranslationResult: expect.any(Function),
    textStyleRef: expect.any(Object),
    pageKeyOverride: "blob:one",
    reviewApiKeyProvider: expect.any(Function),
  });
  act(() => result.current.cancelTranslateAll());
  releasePreparation({ recognitionUrl: "blob:one", backgroundUrl: "blob:clean" });
  await act(async () => { await translation; });
});

test("restores cached edits after cancellation and allows viewing another cached page during a batch", async () => {
  const pages = ["blob:one", "blob:two"];
  const cached = [{ ...translatedBubble, isManual: true }];
  const preparePageForTranslation = vi.fn(() => new Promise<PreparedTranslationPage>(() => {}));
  const { result, rerender } = renderHook(({ currentPage }) => useTranslation({ currentPage, pages, viewMode: "single", preparePageForTranslation }), { initialProps: { currentPage: 1 } });
  act(() => {
    result.current.bubbleCacheRef.current.set(pages[0], cached);
    result.current.bubbleCacheRef.current.set(pages[1], cached);
    result.current.setActiveBubbles(cached);
  });
  let batch!: Promise<unknown>;
  act(() => { batch = result.current.handleTranslateAll([1]); });
  expect(result.current.activeBubbles).toEqual([]);
  rerender({ currentPage: 0 });
  expect(result.current.activeBubbles).toBe(cached);
  rerender({ currentPage: 1 });
  act(() => result.current.cancelTranslateAll());
  await act(async () => { await batch; });
  expect(result.current.activeBubbles).toBe(cached);
});

test("shows a completed background page while a later translation is blocked", async () => {
  const pages = ["blob:one", "blob:two", "blob:three"];
  let releaseTranslation!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => { releaseTranslation = resolve; });
  let cloudCalls = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    if (pages.includes(String(input))) return imageResponse();
    if (String(input) === "/api/translate") {
      cloudCalls++;
      return cloudCalls === 3 ? pending : successResponse();
    }
    throw new Error(`unexpected fetch: ${input}`);
  });
  const { result, rerender } = renderHook(({ currentPage }) => useTranslation({ currentPage, pages, viewMode: "single",
    preparePageForTranslation: async (url) => ({ recognitionUrl: url, backgroundUrl: `${url}-clean` }),
  }), { initialProps: { currentPage: 0 } });
  let batch!: Promise<unknown>;
  act(() => { batch = result.current.handleTranslateAll(); });
  await act(async () => { for (let tick = 0; tick < 150; tick++) await Promise.resolve(); });
  expect(cloudCalls).toBe(3);
  expect(result.current.translatedImageCacheRef.current.has(pages[1])).toBe(true);
  const cached = result.current.bubbleCacheRef.current.get(pages[1]);
  expect(cached).toHaveLength(1);
  rerender({ currentPage: 1 });
  expect(result.current.activeBubbles).toBe(cached);
  releaseTranslation(successResponse());
  await act(async () => { await batch; });
});

test("quota aborts the in-flight future cleaner and prevents further scheduling", async () => {
  const pages = ["blob:one", "blob:two", "blob:three", "blob:four", "blob:five"];
  let releaseCleaning!: (value: PreparedTranslationPage) => void;
  const pending = new Promise<PreparedTranslationPage>((resolve) => { releaseCleaning = resolve; });
  const signals: AbortSignal[] = [];
  const preparePageForTranslation = vi.fn((url: string, index: number, signal?: AbortSignal) => {
    signals.push(signal!);
    return index === 1 ? pending : Promise.resolve({ recognitionUrl: url, backgroundUrl: `${url}-clean` });
  });
  let cloudCalls = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    if (pages.includes(String(input))) return imageResponse();
    if (String(input) === "/api/translate") {
      cloudCalls++;
      return Response.json({ error: "quota exhausted", code: "GEMINI_QUOTA", retryable: false }, { status: 429 });
    }
    throw new Error(`unexpected fetch: ${input}`);
  });
  const { result } = renderHook(() => useTranslation({ currentPage: 0, pages, viewMode: "single", preparePageForTranslation, prefetchCap: 8 }));
  await act(async () => { await result.current.handleTranslateAll(); });
  expect(cloudCalls).toBe(1);
  expect(preparePageForTranslation).toHaveBeenCalledTimes(2);
  expect(signals[1].aborted).toBe(true);
  releaseCleaning({ recognitionUrl: pages[1], backgroundUrl: "blob:clean-two" });
  await act(async () => { for (let tick = 0; tick < 10; tick++) await Promise.resolve(); });
  expect(preparePageForTranslation).toHaveBeenCalledTimes(2);
  expect(result.current.batchPerformanceMetrics?.cancelled).toBe(false);
  expect(result.current.batchFailures).toEqual([expect.objectContaining({ pageIndex: 0, stage: "translation" })]);
});

test("cancels promptly while preparation ignores its abort signal", async () => {
  let releasePreparation!: (value: PreparedTranslationPage) => void;
  const pending = new Promise<PreparedTranslationPage>((resolve) => { releasePreparation = resolve; });
  const preparePageForTranslation = vi.fn(() => pending);
  const fetchSpy = vi.spyOn(globalThis, "fetch");
  const { result } = renderHook(() => useTranslation({ currentPage: 0, pages: ["blob:one", "blob:two"], viewMode: "single", preparePageForTranslation }));
  let finished = false;
  let batch!: Promise<unknown>;
  act(() => { batch = result.current.handleTranslateAll().then(() => { finished = true; }); });
  act(() => result.current.cancelTranslateAll());
  await act(async () => { for (let tick = 0; tick < 10; tick++) await Promise.resolve(); });
  expect(finished).toBe(true);
  expect(result.current.isTranslatingAll).toBe(false);
  expect(result.current.batchFailures).toEqual([]);
  releasePreparation({ recognitionUrl: "blob:one", backgroundUrl: "blob:one-clean" });
  await act(async () => { await batch; });
  expect(preparePageForTranslation).toHaveBeenCalledTimes(1);
  expect(fetchSpy).not.toHaveBeenCalled();
});

test("late in-flight prefetch completion cannot resume a cancelled batch", async () => {
  const pages = ["blob:one", "blob:two", "blob:three"];
  let releaseTranslation!: (response: Response) => void;
  const translationPending = new Promise<Response>((resolve) => {
    releaseTranslation = resolve;
  });
  let releasePrefetch!: (value: PreparedTranslationPage) => void;
  const prefetchPending = new Promise<PreparedTranslationPage>((resolve) => {
    releasePrefetch = resolve;
  });
  const preparePageForTranslation = vi.fn((url: string, pageIndex: number) => {
    if (pageIndex === 1) return prefetchPending;
    return Promise.resolve({
      recognitionUrl: url,
      backgroundUrl: `blob:clean-${pageIndex + 1}`,
    });
  });
  const translateCalls: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (pages.includes(url)) return imageResponse();
    if (url === "/api/translate") {
      translateCalls.push(url);
      return translateCalls.length === 1 ? translationPending : successResponse();
    }
    throw new Error(`unexpected fetch: ${url}`);
  });

  const { result } = renderHook(() =>
    useTranslation({
      currentPage: 0,
      pages,
      viewMode: "single",
      preparePageForTranslation,
    }),
  );

  let batch!: Promise<unknown>;
  act(() => {
    batch = result.current.handleTranslateAll();
  });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(preparePageForTranslation).toHaveBeenCalledTimes(2);

  act(() => result.current.cancelTranslateAll());
  releaseTranslation(successResponse());
  await act(async () => {
    await batch;
  });

  // A new batch resets the shared cancel ref while the old cleaner is pending.
  await act(async () => { await result.current.handleTranslateAll([0]); });

  releasePrefetch({
    recognitionUrl: pages[1],
    backgroundUrl: "blob:clean-2",
  });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

  expect(translateCalls).toHaveLength(2);
  expect(preparePageForTranslation).toHaveBeenCalledTimes(3);
  expect(result.current.bubbleCacheRef.current.has(pages[2])).toBe(false);
});

test("background batch renders final images by original URL and skips them later", async () => {
  vi.useFakeTimers();
  const pages = ["blob:one", "blob:two"];
  const preparePageForTranslation = vi.fn(
    async (url: string, pageIndex: number) => ({
      recognitionUrl: url,
      backgroundUrl: `blob:clean-${pageIndex + 1}`,
    }),
  );
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (pages.includes(url)) return imageResponse();
    if (url === "/api/translate") return successResponse();
    throw new Error(`unexpected fetch: ${url}`);
  });
  const { result } = renderHook(() =>
    useTranslation({
      currentPage: 0,
      pages,
      viewMode: "single",
      preparePageForTranslation,
    }),
  );

  let firstBatch!: Promise<unknown>;
  act(() => {
    firstBatch = result.current.handleTranslateAll();
  });
  await act(async () => {
    await vi.runAllTimersAsync();
    await firstBatch;
  });

  expect(result.current.translatedImageCacheRef.current.has("blob:one")).toBe(
    true,
  );
  expect(result.current.translatedImageCacheRef.current.has("blob:two")).toBe(
    true,
  );
  expect(
    result.current.translatedImageCacheRef.current.has("blob:clean-2"),
  ).toBe(false);
  expect(vi.mocked(applyTranslationOverlay)).toHaveBeenCalledWith({
    bubbles: expect.any(Array),
    viewMode: "offscreen",
    autoOrganizeUnorganized: true,
    currentPage: 1,
    setTranslationResult: expect.any(Function),
    onComplete: expect.any(Function),
    textStyleRef: expect.any(Object),
    containerOverride: expect.any(HTMLElement),
    pageKeyOverride: expect.any(String),
    targetLanguage: "th",
    reviewApiKeyProvider: expect.any(Function),
  });

  let secondBatch!: Promise<unknown>;
  act(() => {
    secondBatch = result.current.handleTranslateAll();
  });
  await act(async () => {
    await vi.runAllTimersAsync();
    await secondBatch;
  });
  expect(preparePageForTranslation).toHaveBeenCalledTimes(2);
});

test("quota exhaustion leaves the bounded next-page prefetch unused", async () => {
  const pages = ["blob:one", "blob:two"];
  const preparePageForTranslation = vi.fn(
    async (_url: string, pageIndex: number) => {
      if (pageIndex === 1) throw new Error("page two must not prepare");
      return {
        recognitionUrl: "blob:one",
        backgroundUrl: "blob:clean-one",
      };
    },
  );
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url === "blob:one") return imageResponse();
    if (url === "/api/translate") {
      return Response.json(
        {
          error: "Gemini quota exhausted",
          code: "GEMINI_QUOTA",
          retryable: false,
        },
        { status: 429 },
      );
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
  const { result } = renderHook(() =>
    useTranslation({
      currentPage: 0,
      pages,
      viewMode: "single",
      preparePageForTranslation,
    }),
  );

  let batch!: Promise<unknown>;
  act(() => {
    batch = result.current.handleTranslateAll();
  });
  await act(async () => {
    await batch;
  });

  // Preparation of N+1 may already be in flight when Gemini reports quota;
  // it is local work and must not start another cloud request.
  expect(preparePageForTranslation).toHaveBeenCalledTimes(2);
  expect(result.current.translationResult).toContain("โควต้า");
  expect(result.current.batchFailures).toEqual([
    expect.objectContaining({ pageIndex: 0, stage: "translation" }),
  ]);
});

test("quota cooldown is group-scoped, expires without auto retry, then manually retries only that group", async () => {
  vi.useFakeTimers();
  const pages = ["blob:one", "blob:two"];
  const preparePageForTranslation = vi.fn(async (url: string) => ({
    recognitionUrl: url,
    backgroundUrl: `${url}:clean`,
  }));
  let apiCalls = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (pages.includes(url)) return imageResponse();
    if (url === "/api/translate") {
      apiCalls += 1;
      if (apiCalls === 1) {
        return Response.json(
          {
            error: "Gemini quota exhausted",
            code: "GEMINI_QUOTA",
            retryable: false,
            retryAfterMs: 2_000,
          },
          { status: 429 },
        );
      }
      return successResponse();
    }
    throw new Error(`unexpected fetch: ${url}`);
  });

  const { result } = renderHook(() =>
    useTranslation({
      currentPage: 0,
      pages,
      viewMode: "single",
      preparePageForTranslation,
    }),
  );

  let firstBatch!: Promise<unknown>;
  act(() => {
    firstBatch = result.current.handleTranslateAll();
  });
  await act(async () => {
    await firstBatch;
  });

  expect(apiCalls).toBe(1);
  expect(preparePageForTranslation).toHaveBeenCalledTimes(2);
  expect(result.current.failureGroups).toHaveLength(1);
  const failureGroupId = result.current.failureGroups[0].id;
  expect(result.current.failureGroups[0]).toMatchObject({
    diagnostic: expect.objectContaining({ code: "QUOTA_EXHAUSTED" }),
    pageIndices: [0],
  });
  expect(result.current.failureGroups[0].cooldownRemainingSeconds).toBeGreaterThan(0);

  await act(async () => {
    await result.current.retryFailureGroup(failureGroupId);
  });
  expect(apiCalls).toBe(1);

  await act(async () => {
    await vi.advanceTimersByTimeAsync(2_100);
  });
  expect(apiCalls).toBe(1); // expiry alone never sends a request
  expect(result.current.failureGroups[0].cooldownRemainingSeconds).toBe(0);

  await act(async () => {
    await result.current.retryFailureGroup(failureGroupId);
  });

  expect(apiCalls).toBe(2);
  expect(preparePageForTranslation).toHaveBeenCalledTimes(3);
  expect(result.current.batchFailures).toHaveLength(0);
});

test("flags awaitingReview pages for review, but explicit retry proceeds with translation", async () => {
  vi.useFakeTimers();
  const pages = ["blob:one"];
  const preparePageForTranslation = vi.fn(async (url: string) => ({
    recognitionUrl: url,
    backgroundUrl: `${url}-clean`,
    awaitingReview: true,
  }));

  let apiCalls = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (pages.includes(url)) return imageResponse();
    if (url === "/api/translate") {
      apiCalls += 1;
      return successResponse();
    }
    throw new Error(`unexpected fetch: ${url}`);
  });

  const { result } = renderHook(() =>
    useTranslation({
      currentPage: 0,
      pages,
      viewMode: "single",
      preparePageForTranslation,
    }),
  );

  let batch!: Promise<unknown>;
  act(() => {
    batch = result.current.handleTranslateAll();
  });
  await act(async () => {
    await vi.runAllTimersAsync();
    await batch;
  });

  // Awaiting review halted the initial batch without spending Gemini API quota
  expect(apiCalls).toBe(0);
  expect(result.current.failureGroups).toHaveLength(1);
  expect(result.current.failureGroups[0]).toMatchObject({
    diagnostic: expect.objectContaining({ code: "CLEANING_REVIEW_REQUIRED" }),
    pageIndices: [0],
  });

  // Explicit retry (user confirmed) proceeds with translation using the cleaned image
  const failureGroupId = result.current.failureGroups[0].id;
  await act(async () => {
    const retryPromise = result.current.retryFailureGroup(failureGroupId);
    await vi.runAllTimersAsync();
    await retryPromise;
  });

  expect(apiCalls).toBe(1);
  expect(result.current.batchFailures).toHaveLength(0);
});

test("persists translated caches after an inactive batch page completes", async () => {
  vi.useFakeTimers();
  const pages = ["blob:one", "blob:two"];
  const preparePageForTranslation = vi.fn(
    async (url: string, pageIndex: number) => ({
      recognitionUrl: url,
      backgroundUrl: `blob:clean-${pageIndex + 1}`,
    }),
  );
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (pages.includes(url)) return imageResponse();
    if (url === "/api/translate") return successResponse();
    throw new Error(`unexpected fetch: ${url}`);
  });
  const { result } = renderHook(() =>
    useTranslation({
      currentPage: 0,
      pages,
      viewMode: "single",
      preparePageForTranslation,
    }),
  );

  let batch!: Promise<unknown>;
  act(() => {
    batch = result.current.handleTranslateAll();
  });
  await act(async () => {
    await vi.runAllTimersAsync();
    await batch;
  });

  expect(vi.mocked(saveProjectSession).mock.calls).toEqual(
    expect.arrayContaining([
      [
        expect.objectContaining({
          bubbleCache: expect.objectContaining({
            has: expect.any(Function),
          }),
          translatedImageCache: expect.objectContaining({
            has: expect.any(Function),
          }),
        }),
        expect.anything(),
      ],
    ]),
  );
  const persisted = vi
    .mocked(saveProjectSession)
    .mock.calls.map(([session]) => session)
    .find(
      (session) =>
        session.bubbleCache.has("blob:two") &&
        session.translatedImageCache.has("blob:two"),
    );
  expect(persisted).toBeDefined();

  vi.mocked(saveProjectSession).mockClear();
  act(() => {
    result.current.invalidatePageTranslation("blob:two");
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1_000);
  });
  const invalidated = vi
    .mocked(saveProjectSession)
    .mock.calls.map(([session]) => session)
    .find(
      (session) =>
        !session.bubbleCache.has("blob:two") &&
        !session.translatedImageCache.has("blob:two"),
    );
  expect(invalidated).toBeDefined();
});

test("reports cleaning then translating phases for one page", async () => {
  const pages = ["blob:one"];
  let resolvePreparation!: (prepared: {
    recognitionUrl: string;
    backgroundUrl: string;
  }) => void;
  let resolveImage!: (response: Response) => void;
  let resolveTranslation!: (response: Response) => void;
  const preparePageForTranslation = vi.fn(
    () =>
      new Promise<{ recognitionUrl: string; backgroundUrl: string }>((resolve) => {
        resolvePreparation = resolve;
      }),
  );
  vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
    const url = String(input);
    if (url === "blob:one") {
      return new Promise<Response>((resolve) => {
        resolveImage = resolve;
      });
    }
    if (url === "/api/translate") {
      return new Promise<Response>((resolve) => { resolveTranslation = resolve; });
    }
    throw new Error(`unexpected fetch: ${url}`);
  });
  const { result } = renderHook(() =>
    useTranslation({
      currentPage: 0,
      pages,
      viewMode: "single",
      preparePageForTranslation,
    }),
  );

  let translation!: Promise<boolean>;
  act(() => {
    translation = result.current.handleTranslate();
  });
  expect(result.current.workflowPhase).toBe("cleaning");
  expect(result.current.translationResult).toContain("กำลังคลีนหน้า 1/1");

  await act(async () => {
    resolvePreparation({
      recognitionUrl: "blob:one",
      backgroundUrl: "blob:clean",
    });
    await Promise.resolve();
  });
  expect(result.current.workflowPhase).toBe("translating");
  expect(result.current.translationResult).toContain("กำลังแปลหน้า 1/1");

  await act(async () => { resolveImage(imageResponse()); await Promise.resolve(); });
  expect(result.current.translationResult).toContain("สลับโมเดลที่พร้อมใช้เมื่อจำเป็น");
  await act(async () => { resolveTranslation(successResponse()); await translation; });
  expect(result.current.workflowPhase).toBeNull();
});

test("shows the model actually selected during an Auto fallback before translation finishes", async () => {
  const encoder = new TextEncoder();
  let streamController!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) { streamController = controller; },
  });
  const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    if (String(input) === "blob:original") return imageResponse();
    if (String(input) === "/api/translate") {
      return new Response(stream, {
        headers: { "content-type": "application/x-ndjson" },
      });
    }
    throw new Error(`unexpected fetch: ${String(input)}`);
  });
  const { result } = renderHook(() =>
    useTranslation({
      currentPage: 0,
      pages: ["blob:original"],
      viewMode: "single",
      preparePageForTranslation: async () => ({
        recognitionUrl: "blob:original",
        backgroundUrl: "blob:clean",
      }),
    }),
  );

  let translation!: Promise<boolean>;
  act(() => { translation = result.current.handleTranslate(); });
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  streamController.enqueue(encoder.encode('{"type":"model-switch","model":"gemini-next","fallbackCount":1}\n'));
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  expect(result.current.translationResult).toContain("สลับไป gemini-next");
  expect(fetchSpy.mock.calls.find(([input]) => String(input) === "/api/translate")?.[1]?.headers)
    .toMatchObject({ Accept: "application/x-ndjson" });
  streamController.enqueue(encoder.encode('{"type":"result","status":200,"data":{"text":"{\\"bubbles\\":[{\\"box\\":[10,20,40,80],\\"t\\":\\"สวัสดี\\"}]}"}}\n'));
  streamController.close();
  await act(async () => { await translation; });
  expect(result.current.translationResult).toContain("แปลสำเร็จ");
});

test("active and background pages cache from unique clean offscreen containers", async () => {
  vi.useFakeTimers();
  const pages = ["blob:one", "blob:two"];
  const preparePageForTranslation = vi.fn(
    async (url: string, pageIndex: number) => ({
      recognitionUrl: url,
      backgroundUrl: `blob:clean-${pageIndex + 1}`,
    }),
  );
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (pages.includes(url)) return imageResponse();
    if (url === "/api/translate") return successResponse();
    throw new Error(`unexpected fetch: ${url}`);
  });
  const { result } = renderHook(() =>
    useTranslation({
      currentPage: 0,
      pages,
      viewMode: "single",
      preparePageForTranslation,
    }),
  );

  let batch!: Promise<unknown>;
  act(() => {
    batch = result.current.handleTranslateAll();
  });
  await act(async () => {
    await vi.runAllTimersAsync();
    await batch;
  });

  const overlayCalls = vi.mocked(applyTranslationOverlay).mock.calls;
  const offscreenCalls = overlayCalls.filter((call) => (call[0] as { viewMode?: string }).viewMode === "offscreen");
  expect(offscreenCalls.length).toBeGreaterThanOrEqual(2);
  const offscreenContainers = offscreenCalls.map((call) => (call[0] as { containerOverride?: HTMLElement }).containerOverride);
  expect(offscreenContainers[0]).not.toBe(offscreenContainers[1]);
  expect(
    offscreenContainers.map((container) =>
      container?.querySelector("img")?.getAttribute("src"),
    ),
  ).toEqual(["blob:clean-1", "blob:clean-1", "blob:clean-2", "blob:clean-2"]);
  expect(
    offscreenContainers.every(
      (container) => container?.id !== "offscreen-container",
    ),
  ).toBe(true);
  expect(document.querySelectorAll("#offscreen-container")).toHaveLength(0);

  const activeInteractive = overlayCalls.find(
    (call) => (call[0] as { viewMode?: string }).viewMode === "single" && (call[0] as { currentPage?: number }).currentPage === 0,
  );
  expect((activeInteractive?.[0] as { onComplete?: unknown } | undefined)?.onComplete).toBeUndefined();
  expect(result.current.translatedImageCacheRef.current.get("blob:one")).toBe(
    "data:offscreen,blob:clean-1",
  );
  expect(result.current.translatedImageCacheRef.current.get("blob:two")).toBe(
    "data:offscreen,blob:clean-2",
  );
});

test("transitions saveStatus to saving then saved on mount with pages", async () => {
  vi.useFakeTimers();
  const { result } = renderHook(() =>
    useTranslation({
      currentPage: 0,
      pages: ["blob:page1"],
      viewMode: "single",
      preparePageForTranslation: vi.fn(),
    }),
  );

  expect(result.current.saveStatus).toBe("saving");
  expect(result.current.saveError).toBeNull();

  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });

  expect(saveProjectSession).toHaveBeenCalled();
  expect(result.current.saveStatus).toBe("saved");
  expect(result.current.saveError).toBeNull();
});

test("sets saveStatus to error when saveProjectSession fails and recovers via retrySaveSession", async () => {
  vi.useFakeTimers();
  vi.mocked(saveProjectSession).mockRejectedValueOnce(
    new Error("QuotaExceededError: storage full"),
  );

  const { result } = renderHook(() =>
    useTranslation({
      currentPage: 0,
      pages: ["blob:page1"],
      viewMode: "single",
      preparePageForTranslation: vi.fn(),
    }),
  );

  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });

  expect(result.current.saveStatus).toBe("error");
  expect(result.current.saveError).toContain("QuotaExceededError");

  // Retry succeeds
  vi.mocked(saveProjectSession).mockResolvedValueOnce(undefined);

  await act(async () => {
    const ok = await result.current.retrySaveSession();
    expect(ok).toBe(true);
  });

  expect(result.current.saveStatus).toBe("saved");
  expect(result.current.saveError).toBeNull();
});

test("does not mark as saved when a new revision arrives while saving", async () => {
  vi.useFakeTimers();
  let resolveFirstSave: () => void = () => {};
  vi.mocked(saveProjectSession).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveFirstSave = resolve;
      }),
  );

  const { result } = renderHook(() =>
    useTranslation({
      currentPage: 0,
      pages: ["blob:page1"],
      viewMode: "single",
      preparePageForTranslation: vi.fn(),
    }),
  );

  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });

  expect(result.current.saveStatus).toBe("saving");

  // Invalidate page while save is in flight to trigger a newer revision
  act(() => {
    result.current.invalidatePageTranslation("blob:page1");
  });

  expect(result.current.saveStatus).toBe("saving");

  // First save resolves
  await act(async () => {
    resolveFirstSave();
  });

  // Since new revision was queued, saveStatus must NOT be marked saved prematurely
  expect(result.current.saveStatus).toBe("saving");

  // Catchup save fires
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });

  expect(result.current.saveStatus).toBe("saved");
});

test("sendDesktopNotification forwards to superkDesktop.notify when running in Electron desktop app", () => {
  const notifyMock = vi.fn();
  (window as any).superkDesktop = { notify: notifyMock };
  window.localStorage.setItem("superk:desktop-notifications", "1");

  sendDesktopNotification("SuperK — Manga Translator", "✅ แปลเสร็จเรียบร้อยแล้ว");

  expect(notifyMock).toHaveBeenCalledWith({
    title: "SuperK — Manga Translator",
    body: "✅ แปลเสร็จเรียบร้อยแล้ว",
  });

  window.localStorage.removeItem("superk:desktop-notifications");
  delete (window as any).superkDesktop;
});

test("sendDesktopNotification uses Web Notification when permission is granted", () => {
  const originalNotification = globalThis.Notification;
  const mockNotification = vi.fn();
  (mockNotification as any).permission = "granted";
  globalThis.Notification = mockNotification as any;
  window.localStorage.setItem("superk:desktop-notifications", "1");

  sendDesktopNotification("SuperK — Manga Translator", "✅ แปลเสร็จเรียบร้อยแล้ว");

  expect(mockNotification).toHaveBeenCalledWith("SuperK — Manga Translator", {
    body: "✅ แปลเสร็จเรียบร้อยแล้ว",
  });

  window.localStorage.removeItem("superk:desktop-notifications");
  globalThis.Notification = originalNotification;
});

test.each(["auto-proceed", "all-text"] as const)("%s translates awaitingReview pages while retaining their review flags", async (workflow) => {
  vi.useFakeTimers();
  const pages = ["blob:one"];
  const preparePageForTranslation = vi.fn(async (url: string) => ({
    recognitionUrl: url,
    backgroundUrl: `${url}-clean`,
    awaitingReview: true,
    cleaningMode: workflow === "all-text" ? "all-text" as const : undefined,
  }));

  let apiCalls = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (pages.includes(url)) return imageResponse();
    if (url === "/api/translate") {
      apiCalls += 1;
      return successResponse();
    }
    throw new Error(`unexpected fetch: ${url}`);
  });

  const { result } = renderHook(() =>
    useTranslation({
      currentPage: 0,
      pages,
      viewMode: "single",
      preparePageForTranslation,
    }),
  );

  if (workflow === "auto-proceed") {
    act(() => { result.current.setAutoProceedOnReview(true); });
  }

  let batch!: Promise<unknown>;
  act(() => {
    batch = result.current.handleTranslateAll();
  });
  await act(async () => {
    await vi.runAllTimersAsync();
    await batch;
  });

  expect(apiCalls).toBe(1);
  expect(result.current.batchFailures).toHaveLength(0);
  expect(result.current.reviewFlaggedPages.has("blob:one")).toBe(true);
});

test("allows retrying a review failure group concurrently while batch translation is running", async () => {
  vi.useFakeTimers();
  const pages = ["blob:first-needs-review", "blob:second-long-running"];
  const preparePageForTranslation = vi.fn(async (url: string) => ({
    recognitionUrl: url,
    backgroundUrl: `${url}-clean`,
    awaitingReview: url === "blob:first-needs-review",
  }));

  let resolveSecondPageTranslate: (() => void) | null = null;
  let apiCalls = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (pages.includes(url)) return imageResponse();
    if (url === "/api/translate") {
      apiCalls += 1;
      if (apiCalls === 1) {
        // First api call is for blob:second-long-running
        return new Promise((resolve) => {
          resolveSecondPageTranslate = () => resolve(successResponse());
        });
      }
      return successResponse();
    }
    throw new Error(`unexpected fetch: ${url}`);
  });

  const { result } = renderHook(() =>
    useTranslation({
      currentPage: 0,
      pages,
      viewMode: "single",
      preparePageForTranslation,
    }),
  );

  act(() => {
    result.current.setAutoProceedOnReview(false);
  });

  // Start batch
  let batchPromise!: Promise<unknown>;
  act(() => {
    batchPromise = result.current.handleTranslateAll();
  });

  // Advance timer so page 0 fails with awaitingReview and page 1 begins translating
  await act(async () => {
    await vi.advanceTimersByTimeAsync(50);
  });

  expect(result.current.isTranslatingAll).toBe(true);
  expect(result.current.failureGroups).toHaveLength(1);
  const failureGroupId = result.current.failureGroups[0].id;

  // Retry the review failure group while isTranslatingAll is STILL true
  let retryPromise!: Promise<void>;
  await act(async () => {
    retryPromise = result.current.retryFailureGroup(failureGroupId);
  });

  // Failure group should immediately be cleared from batchFailures
  expect(result.current.batchFailures).toHaveLength(0);

  // Complete the retry and second page
  await act(async () => {
    if (resolveSecondPageTranslate) resolveSecondPageTranslate();
    await vi.runAllTimersAsync();
    await retryPromise;
    await batchPromise;
  });

  expect(apiCalls).toBe(2);
  expect(result.current.batchFailures).toHaveLength(0);
});

test("parallelPages 2 translates two blocked pages concurrently", async () => {
  vi.useFakeTimers();
  const pages = ["blob:one", "blob:two"];
  const preparePageForTranslation = vi.fn(async (url: string) => ({
    recognitionUrl: url,
    backgroundUrl: `blob:clean-${url.split(":")[1]}`,
  }));
  let inFlight = 0;
  let maxInFlight = 0;
  const release: Array<() => void> = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (pages.includes(url)) return imageResponse();
    if (url === "/api/translate") {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise<void>((resolve) => release.push(resolve));
      inFlight -= 1;
      return successResponse();
    }
    throw new Error(`unexpected fetch: ${url}`);
  });

  const { result } = renderHook(() =>
    useTranslation({
      currentPage: 0,
      pages,
      viewMode: "single",
      preparePageForTranslation,
      parallelPages: 2,
    }),
  );

  let batch!: Promise<unknown>;
  act(() => {
    batch = result.current.handleTranslateAll();
  });
  await act(async () => {
    await vi.runAllTimersAsync();
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(maxInFlight).toBe(2); // both pages were in flight simultaneously

  await act(async () => {
    release.forEach((releaseOne) => releaseOne());
    await vi.runAllTimersAsync();
    await batch;
  });
  expect(result.current.batchFailures).toEqual([]);
  expect(result.current.bubbleCacheRef.current.has("blob:one")).toBe(true);
  expect(result.current.bubbleCacheRef.current.has("blob:two")).toBe(true);
});

test("re-applies translation overlay when superk:request-overlay-refresh is dispatched", async () => {
  vi.useFakeTimers();
  try {
    const pages = ["blob:one"];
    vi.mocked(applyTranslationOverlay).mockClear();

    const { result } = renderHook(() =>
      useTranslation({
        currentPage: 0,
        pages,
        viewMode: "single",
        preparePageForTranslation: vi.fn(),
      }),
    );

    act(() => {
      result.current.bubbleCacheRef.current.set("blob:one", [translatedBubble]);
      result.current.setActiveBubbles([translatedBubble]);
    });

    vi.mocked(applyTranslationOverlay).mockClear();

    // Dispatch external refresh request (e.g. from PageViewer split view toggle)
    act(() => {
      window.dispatchEvent(new CustomEvent("superk:request-overlay-refresh"));
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    expect(applyTranslationOverlay).toHaveBeenCalledWith({
      bubbles: [translatedBubble],
      viewMode: "single",
      currentPage: 0,
      setTranslationResult: expect.any(Function),
      textStyleRef: expect.any(Object),
      pageKeyOverride: "blob:one",
      onBubblesMutated: expect.any(Function),
      targetLanguage: expect.any(String),
      reviewApiKeyProvider: expect.any(Function),
    });
  } finally {
    vi.useRealTimers();
  }
});
