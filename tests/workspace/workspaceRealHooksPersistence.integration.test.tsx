import "fake-indexeddb/auto";

import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useRef, useState } from "react";
import { LRUMap } from "@/lib/lruMap";
import {
  clearProjectSession,
  importPortableProjectBundle,
  loadProjectSession,
} from "@/lib/projectStore";
import {
  getActiveProjectId,
  setActiveProjectId,
} from "@/lib/storage/activeProjectScope";
import {
  STORY_CONTEXT_STORAGE_KEY,
  clearStoryContextStorage,
  getStoryContextStorageKey,
  loadStoryContextState,
  updateStoryContextSettings,
} from "@/lib/storyContextStore";
import {
  clearAllAdjustments,
  getOverlayAdjustmentsStorageKey,
  readPageOverlayAdjustments,
  syncPageOverlayAdjustments,
} from "@/lib/overlay/overlayAdjustmentStore";
import {
  clearAllImageLayers,
  flushImageLayersToIndexedDB,
  getImageLayersStorageKey,
  loadImageLayersFromIndexedDB,
  readPageImageLayers,
  savePageImageLayers,
} from "@/lib/editing/imageLayerStore";
import {
  resetWorkspaceSettingsCache,
  setWorkspaceSetting,
} from "@/lib/state/workspaceSettingsStore";
import { useTranslationSessionPersistence } from "@/hooks/useTranslationSessionPersistence";
import { useTranslationOverlaySync } from "@/hooks/useTranslationOverlaySync";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import type { PageTargetIdentity } from "@/lib/translation/pageEligibility";

const memoryStorage = (() => {
  const entries = new Map<string, string>();
  return {
    get length() {
      return entries.size;
    },
    clear: () => entries.clear(),
    getItem: (key: string) => entries.get(key) ?? null,
    key: (index: number) => Array.from(entries.keys())[index] ?? null,
    removeItem: (key: string) => {
      entries.delete(key);
    },
    setItem: (key: string, value: string) => {
      entries.set(key, String(value));
    },
  } satisfies Storage;
})();

function installLocalStorage(): void {
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: memoryStorage,
  });
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: memoryStorage,
  });
}

describe("Real hooks & project-scoped persistence integration", () => {
  beforeEach(async () => {
    installLocalStorage();
    memoryStorage.clear();
    setActiveProjectId("default");
    resetWorkspaceSettingsCache();
    clearStoryContextStorage("default");
    clearAllAdjustments("default");
    clearAllImageLayers("default");
    await clearProjectSession();
  });

  afterEach(async () => {
    setActiveProjectId("default");
    resetWorkspaceSettingsCache();
    clearAllImageLayers("proj_a");
    clearAllImageLayers("proj_b");
    clearAllAdjustments("proj_a");
    clearAllAdjustments("proj_b");
    clearStoryContextStorage("proj_a");
    clearStoryContextStorage("proj_b");
    await clearProjectSession();
    memoryStorage.clear();
  });

  it("persists duplicate metadata, bubbles, and projectId through real useTranslationSessionPersistence", async () => {
    const pageUrl = "data:image/png;base64,iVBORw0KGgo=";
    setActiveProjectId("proj_a");

    const { result } = renderHook(() => {
      const [activeBubbles, setActiveBubbles] = useState<TranslatedBubble[]>([
        { id: "b1", box: [100, 100, 200, 300], t: "สวัสดี" },
      ]);
      const [cacheRevision, setCacheRevision] = useState(1);
      const [, setTranslatedImages] = useState<Map<string, string>>(new Map());
      const pagesRef = useRef([pageUrl]);
      const currentPageRef = useRef(0);
      const activePageRef = useRef(pageUrl);
      const bubbleCacheRef = useRef<Map<string, TranslatedBubble[]>>(
        new Map([[pageUrl, activeBubbles]]),
      );
      const pageTargetCacheRef = useRef<Map<string, PageTargetIdentity>>(new Map());
      const translatedImageCacheRef = useRef(new LRUMap<string, string>(8));
      const pageRevisionsRef = useRef<Map<string, number>>(new Map([[pageUrl, 1]]));
      const completedPagesRef = useRef<Set<string>>(new Set([pageUrl]));

      return useTranslationSessionPersistence({
        pages: [pageUrl],
        pagesRef,
        currentPage: 0,
        currentPageRef,
        pageIds: ["pg-1"],
        pageNames: ["01.png"],
        pageDuplicateMeta: [
          {
            imageHash: "hash-abc",
            duplicatePolicy: "shared",
            duplicateOfPageId: "pg-0",
          },
        ],
        activeBubbles,
        setActiveBubbles,
        cacheRevision,
        setCacheRevision,
        activePageRef,
        bubbleCacheRef,
        pageTargetCacheRef,
        translatedImageCacheRef,
        setTranslatedImages,
        pageRevisionsRef,
        completedPagesRef,
        getPageSourceRevision: () => "src-rev-1",
        getPageTargetLanguage: () => "th",
        markPageDirty: vi.fn(),
      });
    });

    await act(async () => {
      const ok = await result.current.retrySaveSession();
      expect(ok).toBe(true);
    });

    // Clear active scope and reload from IndexedDB to prove projectId restores
    setActiveProjectId("default");
    const loaded = await loadProjectSession();
    expect(loaded).not.toBeNull();
    expect(loaded?.projectId).toBe("proj_a");
    expect(getActiveProjectId()).toBe("proj_a");
    expect(loaded?.pages[0]).toMatchObject({
      id: "pg-1",
      imageHash: "hash-abc",
      duplicatePolicy: "shared",
      duplicateOfPageId: "pg-0",
    });
    expect(loaded?.bubbleCache.get(loaded.pages[0].url)?.[0]?.t).toBe("สวัสดี");
  });

  it("isolates story-context, overlay-adjustments, and image-layers across projects while keeping default keys legacy-compatible", async () => {
    // Default scope stays backwards-compatible with legacy keys
    expect(getStoryContextStorageKey("default")).toBe(STORY_CONTEXT_STORAGE_KEY);
    expect(getOverlayAdjustmentsStorageKey("default")).toBe("superk:overlay-adjustments");
    expect(getImageLayersStorageKey("default")).toBe("superk:image-layers");

    // Seed Project A
    setActiveProjectId("proj_a");
    updateStoryContextSettings({ enabled: true, storySummary: "Book A Hero" });
    syncPageOverlayAdjustments("page-1", [
      {
        id: "b1",
        box: [10, 10, 100, 100],
        layoutAdjustment: { bx: 11, by: 22, bw: 120, bh: 60, iw: 1000, ih: 1400 },
      },
    ]);
    savePageImageLayers("page-1", [
      { id: "img-a", pageId: "page-1", src: "data:image/png;base64,AAAA", x: 1, y: 2, width: 50, height: 50 },
    ]);
    await flushImageLayersToIndexedDB("proj_a");

    // Seed Project B
    setActiveProjectId("proj_b");
    updateStoryContextSettings({ enabled: true, storySummary: "Book B Detective" });
    syncPageOverlayAdjustments("page-1", [
      {
        id: "b1",
        box: [10, 10, 100, 100],
        layoutAdjustment: { bx: 77, by: 88, bw: 240, bh: 90, iw: 1000, ih: 1400 },
      },
    ]);
    savePageImageLayers("page-1", [
      { id: "img-b", pageId: "page-1", src: "data:image/png;base64,BBBB", x: 9, y: 8, width: 80, height: 80 },
    ]);
    await flushImageLayersToIndexedDB("proj_b");

    // Switch back to Project A and verify strict isolation across localStorage & IndexedDB
    setActiveProjectId("proj_a");
    expect(loadStoryContextState().storySummary).toBe("Book A Hero");
    expect(readPageOverlayAdjustments("page-1")["id-b1"]?.bx).toBe(11);
    expect(readPageImageLayers("page-1").map((l) => l.id)).toEqual(["img-a"]);
    const restoredA = await loadImageLayersFromIndexedDB("proj_a");
    expect(restoredA["page-1"]?.map((l) => l.id)).toEqual(["img-a"]);

    // Verify Project B remained untouched
    setActiveProjectId("proj_b");
    expect(loadStoryContextState().storySummary).toBe("Book B Detective");
    expect(readPageOverlayAdjustments("page-1")["id-b1"]?.bx).toBe(77);
    const restoredB = await loadImageLayersFromIndexedDB("proj_b");
    expect(restoredB["page-1"]?.map((l) => l.id)).toEqual(["img-b"]);

    // Importing a legacy .superk bundle without projectId gets a fresh isolated projectId
    const importedBundle = JSON.stringify({
      format: "superk-project-v1",
      exportedAt: Date.now(),
      currentPage: 0,
      pages: [{ id: "p1", url: "data:image/png;base64,iVBORw0KGgo=", name: "imp.png" }],
      bubbleCache: [],
      pageTargetCache: [],
      translatedImageCache: [],
    });
    const importedSession = await importPortableProjectBundle(importedBundle);
    expect(importedSession?.projectId).toMatch(/^proj_/);
    expect(importedSession?.projectId).not.toBe("proj_a");
    expect(importedSession?.projectId).not.toBe("proj_b");
    expect(loadStoryContextState().storySummary).toBe("");
    expect(readPageImageLayers("page-1")).toEqual([]);
  });

  it("invalidates bubble layoutSnapshot and marks pages dirty when autoFitContour toggles", () => {
    const pageUrl = "page-contour";
    const bubble: TranslatedBubble = {
      id: "c1",
      box: [100, 100, 250, 300],
      t: "ทดสอบ",
      layoutSnapshot: {
        text: "ทดสอบ",
        fontFamily: "Itim, sans-serif",
        fontSizePx: 20,
        lineHeightPx: 26,
        lines: ["ทดสอบ"],
        frameWidthPx: 200,
        frameHeightPx: 150,
        selectionX: 10,
        selectionY: 10,
        selectionWidth: 180,
        selectionHeight: 40,
        bubbleMult: 1,
        globalMult: 1,
        overflow: false,
      },
    };
    const markPageDirty = vi.fn();

    renderHook(() => {
      const [activeBubbles, setActiveBubbles] = useState<TranslatedBubble[]>([bubble]);
      const [textStyle, setTextStyleState] = useState({
        fontFamily: "Itim, sans-serif",
        textColor: "#000000",
        textOutline: "#ffffff",
        fontSizeMultiplier: 1,
      });
      const pagesRef = useRef([pageUrl]);
      const activePageRef = useRef(pageUrl);
      const textStyleRef = useRef(textStyle);
      const sfxModeRef = useRef<"ignore" | "preserve" | "translate">("ignore");
      const bubbleCacheRef = useRef<Map<string, TranslatedBubble[]>>(
        new Map([[pageUrl, [bubble]]]),
      );
      const translatedImageCacheRef = useRef(new LRUMap<string, string>(8));
      const suppressedOverlayPagesRef = useRef<Set<string>>(new Set());
      const targetLangRef = useRef("th");

      return useTranslationOverlaySync({
        pages: [pageUrl],
        pagesRef,
        currentPage: 0,
        viewMode: "single",
        isTranslating: false,
        isTranslatingAll: false,
        textStyle,
        setTextStyleState,
        textStyleRef,
        sfxModeRef,
        setSfxModeState: vi.fn(),
        activeBubbles,
        setActiveBubbles,
        activePageRef,
        bubbleCacheRef,
        translatedImageCacheRef,
        suppressedOverlayPagesRef,
        targetLangRef,
        setTranslationResult: vi.fn(),
        setCacheRevision: vi.fn(),
        markPageDirty,
        getPageTargetLanguage: () => "th",
      });
    });

    markPageDirty.mockClear();
    expect(bubble.layoutSnapshot).toBeDefined();

    act(() => {
      setWorkspaceSetting("autoFitContour", false);
    });

    expect(bubble.layoutSnapshot).toBeUndefined();
    expect(markPageDirty).toHaveBeenCalledWith(pageUrl);
  });
});
