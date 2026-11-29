import { act, renderHook } from "@testing-library/react";
import JSZip from "jszip";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PageCleaningResult } from "@/hooks/useCleaning";
import {
  useExportOrchestrator,
  type WorkspaceExportPage,
} from "@/hooks/useExportOrchestrator";
import {
  generateArchiveFilename,
  generateStripFilename,
} from "@/lib/export/exportManager";
import { exportImageFilename } from "@/lib/export/pageSource";
import { resetWorkspaceSettingsCache } from "@/lib/state/workspaceSettingsStore";
import {
  createPageTargetIdentity,
  type PageTargetIdentity,
} from "@/lib/translation/pageEligibility";
import type { TranslatedBubble } from "@/lib/translationOverlay";

const saveBlobMock = vi.fn<
  (blob: Blob, filename: string, dir?: unknown) => Promise<string>
>();
const exportImageBlobMock = vi.fn<(url: string) => Promise<Blob>>();
const convertExportBlobToFormatMock = vi.fn<
  (blob: Blob, format: string, explicit: boolean) => Promise<Blob>
>();

const pdfAddPageMock = vi.fn();
const pdfDeletePageMock = vi.fn();
const pdfSetPageMock = vi.fn();
const pdfAddImageMock = vi.fn();
const pdfOutputMock = vi.fn(
  () => new Blob(["fake-pdf"], { type: "application/pdf" }),
);

vi.mock("jspdf", () => ({
  jsPDF: vi.fn().mockImplementation(function MockJsPdf() {
    return {
      addPage: pdfAddPageMock,
      deletePage: pdfDeletePageMock,
      setPage: pdfSetPageMock,
      addImage: pdfAddImageMock,
      output: pdfOutputMock,
    };
  }),
}));

vi.mock("@/lib/export/saveLocation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/export/saveLocation")>();
  return {
    ...actual,
    getAskExportDirectory: vi.fn(() => false),
    getOrPickExportDirectory: vi.fn(async () => null),
    isDirectoryPickerSupported: vi.fn(() => false),
    saveBlob: (...args: [Blob, string, unknown?]) => saveBlobMock(...args),
  };
});

vi.mock("@/lib/export/pageSource", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/export/pageSource")>();
  return {
    ...actual,
    exportImageBlob: (url: string) => exportImageBlobMock(url),
    convertExportBlobToFormat: (blob: Blob, format: string, explicit: boolean) =>
      convertExportBlobToFormatMock(blob, format, explicit),
  };
});

describe("useExportOrchestrator characterization (Wave 2.2 Phase 2 baseline)", () => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, val: string) => {
      store.set(key, val);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
    length: 0,
    key: () => null,
  };

  let imageDimensionsByUrl: Map<string, { width: number; height: number }>;
  let drawImageCalls: Array<{ src: string; dx: number; dy: number; dw?: number; dh?: number }>;
  let createdCanvases: Array<{ width: number; height: number }>;

  const createOptions = (
    overrides?: Partial<Parameters<typeof useExportOrchestrator>[0]>,
  ) => {
    const pages: WorkspaceExportPage[] = overrides?.pages ?? [
      { url: "blob:p0", name: "ch01_001.jpg", exportSource: "original" },
      { url: "blob:p1", name: "ch01_002.jpg", exportSource: "original" },
    ];
    const cleaningResultsByPage =
      overrides?.cleaningResultsByPage ?? new Map<string, PageCleaningResult>();
    const bubbleCacheRef =
      overrides?.bubbleCacheRef ??
      ({
        current: new Map<string, TranslatedBubble[]>([
          [
            "blob:p0",
            [{ id: "b1", box: [10, 10, 100, 100], translated: "สวัสดี" } as TranslatedBubble],
          ],
        ]),
      });
    const textStyleRef =
      overrides?.textStyleRef ??
      ({
        current: {
          fontFamily: "Itim",
          textColor: "#000000",
          textOutline: "#ffffff",
          fontSizeMultiplier: 1.0,
        },
      });
    const confirmedPagesRef = { current: new Set<string>() };
    const confirmedMissingTranslationsRef = { current: new Map<string, string>() };
    const targetIdentity = createPageTargetIdentity("th");
    const pageTargetCacheRef = {
      current: new Map<string, PageTargetIdentity>(
        targetIdentity ? [["blob:p0", targetIdentity]] : [],
      ),
    };
    const translatedImageCacheRef = { current: new Map<string, string>() };
    const dirtyExportPagesRef = { current: new Set<string>() };

    return {
      pages,
      currentPage: 0,
      setCurrentPage: vi.fn(),
      workspaceLayer: "translated" as const,
      setWorkspaceLayer: vi.fn(),
      setViewLayout: vi.fn(),
      cleaningResultsByPage,
      bubbleCacheRef,
      textStyleRef,
      confirmedPages: new Set<string>(),
      setConfirmedPages: vi.fn(),
      confirmedPagesRef,
      confirmedMissingTranslationsRef,
      pageTargetCacheRef,
      getPageTargetLanguage: () => "th",
      getPageSourceRevision: (url: string) => `rev-${url}`,
      getPageSignature: (url: string) => `sig-${url}`,
      getCurrentRemnantReview: () => undefined,
      getExpectedRemnantEvidence: () => ({ sourceContext: "src", textEvidence: [] }),
      confirmAllPageReviews: vi.fn(),
      confirmAllPageRemnants: vi.fn(),
      inspectTranslatedPages: () => [
        { pageIndex: 0, total: 1, contaminated: 0, invalidBoxes: 0 },
      ],
      setTranslationResult: vi.fn(),
      translationCacheRevision: 0,
      cleaningCacheRevision: 0,
      translatedImageCacheRef,
      dirtyExportPagesRef,
      ...overrides,
    };
  };

  beforeEach(() => {
    vi.clearAllMocks();
    store.clear();
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: mockStorage,
    });
    if (typeof window !== "undefined") {
      Object.defineProperty(window, "localStorage", {
        configurable: true,
        value: mockStorage,
      });
    }
    resetWorkspaceSettingsCache();

    imageDimensionsByUrl = new Map();
    drawImageCalls = [];
    createdCanvases = [];

    saveBlobMock.mockImplementation(async (_blob, filename) => filename);
    exportImageBlobMock.mockImplementation(
      async (url) => new Blob([`img:${url}`], { type: "image/jpeg" }),
    );
    convertExportBlobToFormatMock.mockImplementation(async (blob) => blob);

    class MockImage {
      naturalWidth = 1200;
      naturalHeight = 1600;
      width = 1200;
      height = 1600;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      private _src = "";
      set src(value: string) {
        this._src = value;
        const dims = imageDimensionsByUrl.get(value);
        if (dims) {
          this.naturalWidth = dims.width;
          this.naturalHeight = dims.height;
          this.width = dims.width;
          this.height = dims.height;
        }
        setTimeout(() => {
          this.onload?.();
        }, 0);
      }
      get src() {
        return this._src;
      }
    }
    vi.stubGlobal("Image", MockImage);

    HTMLCanvasElement.prototype.getContext = vi.fn(function (
      this: HTMLCanvasElement,
    ) {
      createdCanvases.push({ width: this.width, height: this.height });
      return {
        fillStyle: "#ffffff",
        fillRect: vi.fn(),
        drawImage: vi.fn(
          (img: HTMLImageElement, dx: number, dy: number, dw?: number, dh?: number) => {
            drawImageCalls.push({ src: img.src, dx, dy, dw, dh });
          },
        ),
      } as unknown as CanvasRenderingContext2D;
    }) as unknown as typeof HTMLCanvasElement.prototype.getContext;

    HTMLCanvasElement.prototype.toBlob = vi.fn((callback: BlobCallback, type?: string) => {
      callback(new Blob(["canvas-jpg"], { type: type || "image/jpeg" }));
    });
    HTMLCanvasElement.prototype.toDataURL = vi.fn(
      () => "data:image/jpeg;base64,ZmFrZQ==",
    );
  });

  // ── 1. exportInputSignature determinism & cache invalidation ──
  it("produces deterministic exportInputSignature and invalidates when bubble or style changes", () => {
    const options = createOptions();
    const { result } = renderHook(() => useExportOrchestrator(options));

    const sig1 = result.current.exportInputSignature("blob:p0");
    const sig2 = result.current.exportInputSignature("blob:p0");
    expect(sig1).toBe(sig2);

    // Mutate bubble text -> signature must change
    options.bubbleCacheRef.current.set("blob:p0", [
      { id: "b1", box: [10, 10, 100, 100], translated: "แก้ไขแล้ว" } as TranslatedBubble,
    ]);
    const sigAfterBubbleEdit = result.current.exportInputSignature("blob:p0");
    expect(sigAfterBubbleEdit).not.toBe(sig1);

    // Mutate textStyle -> signature must change again
    options.textStyleRef.current = {
      ...options.textStyleRef.current,
      fontSizeMultiplier: 1.25,
    };
    const sigAfterStyleEdit = result.current.exportInputSignature("blob:p0");
    expect(sigAfterStyleEdit).not.toBe(sigAfterBubbleEdit);
  });

  // ── 2. Webtoon Strip: single chunk (<= 14000px) with targetWidth=1200 & excluded page ──
  it("exports single-chunk webtoon strip scaled to 1200px width, skipping excluded pages", async () => {
    const pages: WorkspaceExportPage[] = [
      { url: "data:image/jpeg;base64,s0", name: "ep1_01.jpg", exportSource: "original" },
      { url: "data:image/jpeg;base64,s1", name: "ep1_02.jpg", exportSource: "original", exportExcluded: true },
      { url: "data:image/jpeg;base64,s2", name: "ep1_03.jpg", exportSource: "original" },
    ];
    imageDimensionsByUrl.set("data:image/jpeg;base64,s0", { width: 600, height: 900 }); // scales to 1200x1800
    imageDimensionsByUrl.set("data:image/jpeg;base64,s2", { width: 600, height: 1000 }); // scales to 1200x2000

    const options = createOptions({ pages });
    const { result } = renderHook(() => useExportOrchestrator(options));

    act(() => {
      result.current.exportSnapshotRef.current = { pages, currentPage: 0 };
    });

    await act(async () => {
      await result.current.executeDownloadAll("strip");
    });

    // Only 2 non-excluded pages stitched into 1 canvas (1200 x 3800)
    expect(createdCanvases).toEqual([{ width: 1200, height: 3800 }]);
    expect(drawImageCalls).toEqual([
      { src: "data:image/jpeg;base64,s0", dx: 0, dy: 0, dw: 1200, dh: 1800 },
      { src: "data:image/jpeg;base64,s2", dx: 0, dy: 1800, dw: 1200, dh: 2000 },
    ]);

    const expectedFilename = generateStripFilename(1, 1, pages);
    expect(saveBlobMock).toHaveBeenCalledTimes(1);
    expect(saveBlobMock.mock.calls[0][1]).toBe(expectedFilename);
  });

  // ── 3. Webtoon Strip: multi-chunk splitting at MAX_STRIP_HEIGHT = 14000 -> ZIP ──
  it("splits webtoon strip into multiple chunks when height exceeds 14000px and packages as ZIP", async () => {
    const zipFileSpy = vi.spyOn(JSZip.prototype, "file");
    const pages: WorkspaceExportPage[] = [
      { url: "data:image/jpeg;base64,m0", name: "webtoon_01.jpg", exportSource: "original" },
      { url: "data:image/jpeg;base64,m1", name: "webtoon_02.jpg", exportSource: "original" },
      { url: "data:image/jpeg;base64,m2", name: "webtoon_03.jpg", exportSource: "original" },
    ];
    // Chunk 1: m0 (8000px); m0+m1 = 16000 > 14000 -> splits!
    // Chunk 2: m1 (8000px) + m2 (4000px) = 12000px <= 14000px
    imageDimensionsByUrl.set("data:image/jpeg;base64,m0", { width: 1200, height: 8000 });
    imageDimensionsByUrl.set("data:image/jpeg;base64,m1", { width: 1200, height: 8000 });
    imageDimensionsByUrl.set("data:image/jpeg;base64,m2", { width: 1200, height: 4000 });

    const options = createOptions({ pages });
    const { result } = renderHook(() => useExportOrchestrator(options));

    act(() => {
      result.current.exportSnapshotRef.current = { pages, currentPage: 0 };
    });

    await act(async () => {
      await result.current.executeDownloadAll("strip");
    });

    expect(createdCanvases).toEqual([
      { width: 1200, height: 8000 },
      { width: 1200, height: 12000 },
    ]);

    const zipEntryNames = zipFileSpy.mock.calls.map((call) => call[0]);
    expect(zipEntryNames).toEqual([
      generateStripFilename(1, 2, pages),
      generateStripFilename(2, 2, pages),
    ]);

    const expectedZipName = generateStripFilename(1, 1, pages).replace(/\.jpg$/, ".zip");
    expect(saveBlobMock).toHaveBeenCalledTimes(1);
    expect(saveBlobMock.mock.calls[0][1]).toBe(expectedZipName);

    zipFileSpy.mockRestore();
  });

  // ── 4. PDF Book: per-page dimensions, orientation, excluded-page skipping, filename ──
  it("exports PDF with exact per-page dimensions, orientation, page order, and filename", async () => {
    const pages: WorkspaceExportPage[] = [
      { url: "data:image/jpeg;base64,pdf0", name: "book_01.jpg", exportSource: "original" },
      { url: "data:image/jpeg;base64,pdf1", name: "book_02.jpg", exportSource: "original", exportExcluded: true },
      { url: "data:image/jpeg;base64,pdf2", name: "book_03.jpg", exportSource: "original" },
    ];
    imageDimensionsByUrl.set("data:image/jpeg;base64,pdf0", { width: 1600, height: 900 }); // landscape ("l")
    imageDimensionsByUrl.set("data:image/jpeg;base64,pdf2", { width: 800, height: 1200 }); // portrait ("p")

    const options = createOptions({ pages });
    const { result } = renderHook(() => useExportOrchestrator(options));

    act(() => {
      result.current.exportSnapshotRef.current = { pages, currentPage: 0 };
    });

    await act(async () => {
      await result.current.executeDownloadAll("pdf");
    });

    expect(pdfDeletePageMock).toHaveBeenCalledTimes(1);
    expect(pdfDeletePageMock).toHaveBeenCalledWith(1);
    expect(pdfAddPageMock.mock.calls).toEqual([
      [[1600, 900], "l"],
      [[800, 1200], "p"],
    ]);
    expect(pdfAddImageMock.mock.calls).toEqual([
      ["data:image/jpeg;base64,ZmFrZQ==", "JPEG", 0, 0, 1600, 900],
      ["data:image/jpeg;base64,ZmFrZQ==", "JPEG", 0, 0, 800, 1200],
    ]);

    expect(saveBlobMock).toHaveBeenCalledTimes(1);
    expect(saveBlobMock.mock.calls[0][1]).toBe(generateArchiveFilename("pdf", pages));
  });

  // ── 5. ZIP Archive: CONCURRENCY=3 preserves strict page order & skips excluded pages ──
  it("exports ZIP archive in strict page order despite out-of-order async completion", async () => {
    const zipFileSpy = vi.spyOn(JSZip.prototype, "file");
    const pages: WorkspaceExportPage[] = [
      { url: "blob:z0", name: "ch1_01.jpg", exportSource: "original" },
      { url: "blob:z1", name: "ch1_02.jpg", exportSource: "original" },
      { url: "blob:z2", name: "ch1_03.jpg", exportSource: "original", exportExcluded: true },
      { url: "blob:z3", name: "ch1_04.jpg", exportSource: "original" },
      { url: "blob:z4", name: "ch1_05.jpg", exportSource: "original" },
    ];

    // Stagger resolution so later pages finish before earlier pages
    const delays: Record<string, number> = {
      "blob:z0": 35,
      "blob:z1": 25,
      "blob:z3": 10,
      "blob:z4": 0,
    };
    exportImageBlobMock.mockImplementation(
      (url) =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolve(new Blob([`bytes:${url}`], { type: "image/jpeg" }));
          }, delays[url] ?? 0);
        }),
    );

    const options = createOptions({ pages });
    const { result } = renderHook(() => useExportOrchestrator(options));

    act(() => {
      result.current.exportSnapshotRef.current = { pages, currentPage: 0 };
    });

    await act(async () => {
      await result.current.executeDownloadAll("zip");
    });

    const entryNames = zipFileSpy.mock.calls.map((call) => call[0]);
    expect(entryNames).toEqual([
      exportImageFilename("ch1_01.jpg", 0, "image/jpeg"),
      exportImageFilename("ch1_02.jpg", 1, "image/jpeg"),
      exportImageFilename("ch1_04.jpg", 3, "image/jpeg"),
      exportImageFilename("ch1_05.jpg", 4, "image/jpeg"),
    ]);
    expect(entryNames).not.toContain("ComicInfo.xml");
    expect(saveBlobMock).toHaveBeenCalledTimes(1);
    expect(saveBlobMock.mock.calls[0][1]).toBe(generateArchiveFilename("zip", pages));

    zipFileSpy.mockRestore();
  });

  // ── 6. CBZ Archive: includes ComicInfo.xml with exact PageCount & LanguageISO ──
  it("exports CBZ archive with ordered page entries and ComicInfo.xml metadata", async () => {
    const zipFileSpy = vi.spyOn(JSZip.prototype, "file");
    const pages: WorkspaceExportPage[] = [
      { url: "blob:c0", name: "vol1_01.jpg", exportSource: "original" },
      { url: "blob:c1", name: "vol1_02.jpg", exportSource: "original", exportExcluded: true },
      { url: "blob:c2", name: "vol1_03.jpg", exportSource: "original" },
    ];

    const options = createOptions({
      pages,
      getPageTargetLanguage: (url: string) => (url === "blob:c2" ? "en" : "th"),
    });
    const { result } = renderHook(() => useExportOrchestrator(options));

    act(() => {
      result.current.exportSnapshotRef.current = { pages, currentPage: 0 };
    });

    await act(async () => {
      await result.current.executeDownloadAll("cbz");
    });

    const entryNames = zipFileSpy.mock.calls.map((call) => call[0]);
    expect(entryNames).toEqual([
      exportImageFilename("vol1_01.jpg", 0, "image/jpeg"),
      exportImageFilename("vol1_03.jpg", 2, "image/jpeg"),
      "ComicInfo.xml",
    ]);

    const comicInfoCall = zipFileSpy.mock.calls.find((call) => call[0] === "ComicInfo.xml");
    expect(comicInfoCall).toBeDefined();
    const xml = String(comicInfoCall?.[1] ?? "");
    expect(xml).toContain("<PageCount>2</PageCount>");
    expect(xml).toContain("<LanguageISO>mul</LanguageISO>");
    expect(xml).toContain("<Title>vol1_01</Title>");

    expect(saveBlobMock).toHaveBeenCalledTimes(1);
    expect(saveBlobMock.mock.calls[0][1]).toBe(generateArchiveFilename("cbz", pages));

    zipFileSpy.mockRestore();
  });
});
