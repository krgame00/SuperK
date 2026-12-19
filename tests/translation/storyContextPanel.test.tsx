// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { SettingsStoryContextSection } from "@/components/workspace/settings/SettingsStoryContextSection";
import {
  loadStoryContextState,
  STORY_SUMMARY_MAX_CHARS,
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

describe("SettingsStoryContextSection (Track 2 — Phase 3)", () => {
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
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  test("toggles enabled state, updates window size, and persists clamped story summary", () => {
    upsertStoredPageMemory({
      pageIndex: 0,
      pageKey: "p0",
      lines: [{ speaker: "ไค", text: "รีบไปกันเถอะ" }, { text: "ประตูจะปิดแล้ว" }],
      updatedAt: 1000,
    });

    render(<SettingsStoryContextSection isOpen userApiKey="key-123" targetLang="Thai" />);

    expect(screen.getByText("1 หน้า · 2 บรรทัด")).toBeTruthy();

    // Toggle enabled switch
    const toggle = screen.getByRole("switch", { name: "เปิดใช้งานความจำข้ามหน้าและเรื่องย่อ" });
    fireEvent.click(toggle);
    expect(loadStoryContextState().enabled).toBe(true);

    // Expand panel
    fireEvent.click(screen.getByRole("button", { name: /ความจำข้ามหน้า/i }));
    expect(screen.getByText(/โหมดแปลทั้งตอนจะสลับเป็นทีละหน้า/i)).toBeTruthy();

    // Switch windowSize to 3
    fireEvent.click(screen.getByRole("button", { name: "3 หน้า" }));
    expect(loadStoryContextState().windowSize).toBe(3);

    // Edit story summary beyond 600 chars -> clamped
    const textarea = screen.getByLabelText("เรื่องย่อ (Story Summary)");
    fireEvent.change(textarea, { target: { value: "ข".repeat(STORY_SUMMARY_MAX_CHARS + 50) } });
    expect(loadStoryContextState().storySummary).toHaveLength(STORY_SUMMARY_MAX_CHARS);

    // Clear page memory
    fireEvent.click(screen.getByRole("button", { name: /ล้างความจำรายหน้า/i }));
    expect(Object.keys(loadStoryContextState().pages)).toHaveLength(0);
    expect(screen.getByText("0 หน้า · 0 บรรทัด")).toBeTruthy();
  });

  test("auto-summarize fetches draft summary for user review before saving", async () => {
    upsertStoredPageMemory({
      pageIndex: 0,
      pageKey: "p0",
      lines: [{ speaker: "เร็น", text: "เราต้องหาคัมภีร์ให้เจอ" }],
      updatedAt: 1000,
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({ summary: "เร็นกำลังตามหาคัมภีร์ลับในหอคอย" }),
    );

    render(<SettingsStoryContextSection isOpen userApiKey="key-123" targetLang="Thai" />);

    fireEvent.click(screen.getByRole("button", { name: /ความจำข้ามหน้า/i }));

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /สรุปเรื่องย่ออัตโนมัติ/i }));
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/story-summary",
      expect.objectContaining({ method: "POST" }),
    );

    // Draft is shown for review, not saved yet
    const draftBox = screen.getByLabelText("ร่างเรื่องย่อจาก AI") as HTMLTextAreaElement;
    expect(draftBox.value).toBe("เร็นกำลังตามหาคัมภีร์ลับในหอคอย");
    expect(loadStoryContextState().storySummary).toBe("");

    // User edits draft and confirms save
    fireEvent.change(draftBox, {
      target: { value: "เร็นและเพื่อนตามหาคัมภีร์ลับในหอคอย" },
    });
    fireEvent.click(screen.getByRole("button", { name: /บันทึกเรื่องย่อนี้/i }));

    const saved = loadStoryContextState();
    expect(saved.enabled).toBe(true);
    expect(saved.storySummary).toBe("เร็นและเพื่อนตามหาคัมภีร์ลับในหอคอย");
  });

  test("shows glossary and pronoun suggestions for explicit user approval without auto-mutating", async () => {
    upsertStoredPageMemory({
      pageIndex: 0,
      pageKey: "p0",
      lines: [{ speaker: "ไค", text: "นายรีบตามฉันมาสิ เร็น" }],
      updatedAt: 1000,
    });

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({
        summary: "ไคชวนเร็นรีบตามไป",
        suggestedGlossary: [
          { source: "Kai", target: "ไค" },
          { source: "Ren", target: "เร็น", note: "เพื่อนสนิท" },
        ],
        suggestedPronouns: [
          { speaker: "ไค", listener: "เร็น", firstPerson: "ฉัน", secondPerson: "นาย" },
        ],
      }),
    );

    const onGlossaryChange = vi.fn();
    const onPronounMatrixChange = vi.fn();
    render(
      <SettingsStoryContextSection
        isOpen
        userApiKey="key-123"
        targetLang="Thai"
        glossary={[{ source: "Kai", target: "ไค" }]}
        onGlossaryChange={onGlossaryChange}
        pronounMatrix={[]}
        onPronounMatrixChange={onPronounMatrixChange}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /ความจำข้ามหน้า/i }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /สรุปเรื่องย่ออัตโนมัติ/i }));
    });

    // Existing glossary entry "Kai" is filtered out; nothing mutated automatically.
    expect(onGlossaryChange).not.toHaveBeenCalled();
    expect(onPronounMatrixChange).not.toHaveBeenCalled();
    expect(screen.queryByText("Kai")).toBeNull();
    expect(screen.getByText("Ren")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /เพิ่มคำศัพท์/i }));
    expect(onGlossaryChange).toHaveBeenCalledWith([
      { source: "Kai", target: "ไค" },
      { source: "Ren", target: "เร็น", note: "เพื่อนสนิท" },
    ]);

    fireEvent.click(screen.getByRole("button", { name: /เพิ่มสรรพนาม/i }));
    expect(onPronounMatrixChange).toHaveBeenCalledWith([
      expect.objectContaining({
        speaker: "ไค",
        listener: "เร็น",
        firstPerson: "ฉัน",
        secondPerson: "นาย",
      }),
    ]);
  });
});
