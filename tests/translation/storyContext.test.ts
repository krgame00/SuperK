// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  buildStoryContextPrompt,
  clampStorySummary,
  clearStoryContextPages,
  clearStoryContextStorage,
  composeTranslationContext,
  createDefaultStoryContextState,
  loadStoryContextState,
  removePageMemory,
  saveStoryContextState,
  selectPreviousPageMemories,
  shouldUseSequentialBatch,
  STORY_CONTEXT_STORAGE_KEY,
  STORY_SUMMARY_MAX_CHARS,
  type StoryContextState,
  syncPageMemoryFromBubbles,
  updateStoryContextSettings,
  upsertPageMemory,
  upsertStoredPageMemory,
} from "@/lib/storyContextStore";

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

describe("storyContextStore (Track 2 — Phase 1)", () => {
  beforeEach(() => {
    const storage = createMemoryStorage();
    vi.stubGlobal("localStorage", storage);
    Object.defineProperty(window, "localStorage", {
      value: storage,
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test("returns empty prompt when disabled or when windowSize is 0 without storySummary", () => {
    const disabledState: StoryContextState = {
      enabled: false,
      storySummary: "พระเอกกำลังหนีออกจากเมืองหลวง",
      windowSize: 2,
      pages: {
        "p0": {
          pageIndex: 0,
          pageKey: "p0",
          lines: [{ text: "รีบไปกันเถอะ!" }],
          updatedAt: 1000,
        },
      },
    };
    expect(buildStoryContextPrompt(disabledState, 1)).toBe("");

    const zeroWindowNoSummary: StoryContextState = {
      enabled: true,
      storySummary: "   ",
      windowSize: 0,
      pages: disabledState.pages,
    };
    expect(buildStoryContextPrompt(zeroWindowNoSummary, 1)).toBe("");

    const zeroWindowWithSummary: StoryContextState = {
      enabled: true,
      storySummary: "เนื้อเรื่องย่อสั้นๆ",
      windowSize: 0,
      pages: disabledState.pages,
    };
    const summaryOnly = buildStoryContextPrompt(zeroWindowWithSummary, 1);
    expect(summaryOnly).toContain("Story Summary:");
    expect(summaryOnly).toContain("เนื้อเรื่องย่อสั้นๆ");
    expect(summaryOnly).not.toContain("Previous Pages Dialogue:");
  });

  test("selects only pages with pageIndex < currentPageIndex inside windowSize sorted oldest to newest", () => {
    let state: StoryContextState = {
      ...createDefaultStoryContextState(),
      enabled: true,
      windowSize: 2,
    };
    // Insert out of order + include current and future pages
    state = upsertPageMemory(state, {
      pageIndex: 4,
      pageKey: "page-5",
      lines: [{ text: "หน้าอนาคต" }],
      updatedAt: 500,
    });
    state = upsertPageMemory(state, {
      pageIndex: 3,
      pageKey: "page-4",
      lines: [{ text: "หน้าปัจจุบัน" }],
      updatedAt: 400,
    });
    state = upsertPageMemory(state, {
      pageIndex: 2,
      pageKey: "page-3",
      lines: [{ speaker: "อาริ", text: "ตามมาเร็ว!" }],
      updatedAt: 300,
    });
    state = upsertPageMemory(state, {
      pageIndex: 0,
      pageKey: "page-1",
      lines: [{ text: "เก่าเกินหน้าต่าง" }],
      updatedAt: 100,
    });
    state = upsertPageMemory(state, {
      pageIndex: 1,
      pageKey: "page-2",
      lines: [{ speaker: "เร็น", text: "ทางนี้ปลอดภัย" }],
      updatedAt: 200,
    });

    const selected = selectPreviousPageMemories(state, 3);
    expect(selected.map((p) => p.pageIndex)).toEqual([1, 2]);

    const prompt = buildStoryContextPrompt(state, 3);
    const p2Pos = prompt.indexOf("[Page 2]");
    const p3Pos = prompt.indexOf("[Page 3]");
    expect(p2Pos).toBeGreaterThan(-1);
    expect(p3Pos).toBeGreaterThan(p2Pos);
    expect(prompt).toContain("- เร็น: ทางนี้ปลอดภัย");
    expect(prompt).toContain("- อาริ: ตามมาเร็ว!");
    expect(prompt).not.toContain("เก่าเกินหน้าต่าง");
    expect(prompt).not.toContain("หน้าปัจจุบัน");
    expect(prompt).not.toContain("หน้าอนาคต");
  });

  test("drops oldest lines first when exceeding maxLines or maxChars, preserving trailing lines of page N-1", () => {
    let state: StoryContextState = {
      ...createDefaultStoryContextState(),
      enabled: true,
      windowSize: 2,
    };
    state = upsertPageMemory(state, {
      pageIndex: 0,
      pageKey: "p1",
      lines: Array.from({ length: 15 }, (_, idx) => ({
        text: `หน้าหนึ่งบรรทัดที่ ${idx + 1}`,
      })),
      updatedAt: 100,
    });
    state = upsertPageMemory(state, {
      pageIndex: 1,
      pageKey: "p2",
      lines: Array.from({ length: 15 }, (_, idx) => ({
        text: `หน้าสองบรรทัดที่ ${idx + 1}`,
      })),
      updatedAt: 200,
    });

    // Total 30 lines, cap to 24 -> oldest 6 lines of page 1 dropped, all 15 lines of page 2 kept.
    const lineCappedPrompt = buildStoryContextPrompt(state, 2, {
      maxLines: 24,
      maxChars: 5000,
    });
    expect(lineCappedPrompt).not.toContain("หน้าหนึ่งบรรทัดที่ 1\n");
    expect(lineCappedPrompt).not.toContain("หน้าหนึ่งบรรทัดที่ 6\n");
    expect(lineCappedPrompt).toContain("หน้าหนึ่งบรรทัดที่ 7");
    expect(lineCappedPrompt).toContain("หน้าสองบรรทัดที่ 15");

    // Tight char budget -> drops oldest lines first, preserves final lines of page N-1.
    const charCappedPrompt = buildStoryContextPrompt(state, 2, {
      maxLines: 24,
      maxChars: 120,
    });
    expect(charCappedPrompt).toContain("หน้าสองบรรทัดที่ 15");
    expect(charCappedPrompt).toContain("หน้าสองบรรทัดที่ 14");
    expect(charCappedPrompt).not.toContain("หน้าหนึ่งบรรทัดที่ 1");
  });

  test("upsertPageMemory overwrites existing page data when user edits dialogue", () => {
    let state = createDefaultStoryContextState();
    state = upsertPageMemory(state, {
      pageIndex: 1,
      pageKey: "ch1-p2",
      lines: [{ speaker: "A", text: "คำแปลเดิม" }],
      updatedAt: 1000,
    });
    state = upsertPageMemory(state, {
      pageIndex: 1,
      pageKey: "ch1-p2",
      lines: [
        { speaker: "A", text: "คำแปลที่แก้แล้ว" },
        { text: "   " },
        { text: "บรรทัดที่สอง" },
      ],
      updatedAt: 2000,
    });

    expect(state.pages["ch1-p2"].lines).toEqual([
      { speaker: "A", text: "คำแปลที่แก้แล้ว" },
      { text: "บรรทัดที่สอง" },
    ]);
    expect(state.pages["ch1-p2"].updatedAt).toBe(2000);

    const removed = removePageMemory(state, "ch1-p2");
    expect(removed.pages["ch1-p2"]).toBeUndefined();

    const cleared = clearStoryContextPages(state);
    expect(Object.keys(cleared.pages)).toHaveLength(0);
  });

  test("clamps storySummary to 600 chars and persists across localStorage reloads", () => {
    const oversized = "ก".repeat(STORY_SUMMARY_MAX_CHARS + 125);
    expect(clampStorySummary(oversized)).toHaveLength(STORY_SUMMARY_MAX_CHARS);

    const updated = updateStoryContextSettings({
      enabled: true,
      windowSize: 3,
      storySummary: oversized,
    });
    expect(updated.storySummary).toHaveLength(STORY_SUMMARY_MAX_CHARS);

    upsertStoredPageMemory({
      pageIndex: 0,
      pageKey: "p0",
      lines: [{ text: "เริ่มตอนที่หนึ่ง" }],
      updatedAt: 1234,
    });

    // Reload directly from localStorage under superk:story-context
    expect(localStorage.getItem(STORY_CONTEXT_STORAGE_KEY)).not.toBeNull();
    const reloaded = loadStoryContextState();
    expect(reloaded.enabled).toBe(true);
    expect(reloaded.windowSize).toBe(3);
    expect(reloaded.storySummary).toHaveLength(STORY_SUMMARY_MAX_CHARS);
    expect(reloaded.pages["p0"]?.lines).toEqual([{ text: "เริ่มตอนที่หนึ่ง" }]);

    // Corrupt JSON fallback safety
    localStorage.setItem(STORY_CONTEXT_STORAGE_KEY, "{not-valid-json");
    expect(loadStoryContextState()).toEqual(createDefaultStoryContextState());

    saveStoryContextState(reloaded);
    clearStoryContextStorage();
    expect(localStorage.getItem(STORY_CONTEXT_STORAGE_KEY)).toBeNull();
  });

  test("shouldUseSequentialBatch switches to sequential only when enabled and windowSize > 0", () => {
    expect(shouldUseSequentialBatch({ enabled: false, windowSize: 2 })).toBe(false);
    expect(shouldUseSequentialBatch({ enabled: true, windowSize: 0 })).toBe(false);
    expect(shouldUseSequentialBatch({ enabled: true, windowSize: 1 })).toBe(true);
    expect(shouldUseSequentialBatch({ enabled: true, windowSize: 2 })).toBe(true);
    expect(shouldUseSequentialBatch({ enabled: true, windowSize: 3 })).toBe(true);
  });

  test("syncPageMemoryFromBubbles filters deleted/hidden bubbles and composeTranslationContext injects story prompt", () => {
    expect(composeTranslationContext("base-context", 1)).toBe("base-context");

    updateStoryContextSettings({
      enabled: true,
      windowSize: 2,
      storySummary: "คู่หูบุกหอคอยกลางคืน",
    });
    syncPageMemoryFromBubbles(0, "blob:page-0", [
      { t: "ระวังข้างบน!", speaker: "ไค" },
      { t: "ถูกลบ", deleted: true },
      { t: "ซ่อนไว้", hidden: true },
      { translated: "เข้าใจแล้ว" },
    ]);

    const composed = composeTranslationContext("base-context", 1);
    expect(composed).toContain("Story Summary:");
    expect(composed).toContain("คู่หูบุกหอคอยกลางคืน");
    expect(composed).toContain("[Page 1]");
    expect(composed).toContain("- ไค: ระวังข้างบน!");
    expect(composed).toContain("- เข้าใจแล้ว");
    expect(composed).not.toContain("ถูกลบ");
    expect(composed).not.toContain("ซ่อนไว้");
  });

  test("compacts >256-char data: URL page keys into deterministic data-page hashes", () => {
    const longDataUrl = `data:image/png;base64,${"A".repeat(320)}`;
    const next = upsertPageMemory(createDefaultStoryContextState(), {
      pageIndex: 2,
      pageKey: longDataUrl,
      lines: [{ text: "สวัสดี" }],
      updatedAt: 1234,
    });
    const keys = Object.keys(next.pages);
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/^data-page:2:[0-9a-f]+$/);
    expect(next.pages[keys[0]].pageKey).toBe(keys[0]);

    const saved = saveStoryContextState(next);
    expect(Object.keys(saved.pages)).toEqual(keys);
    expect(Object.keys(loadStoryContextState().pages)).toEqual(keys);
  });
});
