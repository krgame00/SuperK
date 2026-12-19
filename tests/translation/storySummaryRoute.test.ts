import { describe, expect, test } from "vitest";
import { parseStorySummaryResponse } from "@/src/app/api/story-summary/route";

describe("parseStorySummaryResponse", () => {
  test("parses fenced JSON, deduplicates suggestions, and enforces caps", () => {
    const raw = [
      "```json",
      JSON.stringify({
        summary: "ไคและเร็นกำลังออกตามหาคัมภีร์ลับในหอคอย",
        suggestedGlossary: [
          { source: "Kai", target: "ไค", note: "ตัวเอก" },
          { source: "kai", target: "ไค (ซ้ำ)" },
          { source: "", target: "ว่าง" },
          { source: "Ren", target: "เร็น" },
          { source: "T1", target: "ต1" },
          { source: "T2", target: "ต2" },
          { source: "T3", target: "ต3" },
          { source: "T4", target: "ต4" },
          { source: "T5", target: "ต5" },
          { source: "T6", target: "ต6" },
          { source: "T7", target: "ต7" },
        ],
        suggestedPronouns: [
          { speaker: "ไค", listener: "เร็น", firstPerson: "ฉัน", secondPerson: "นาย" },
          { speaker: "ไค", listener: "เร็น", firstPerson: "ผม", secondPerson: "คุณ" },
          { speaker: "เร็น", listener: "ไค", firstPerson: "ฉัน", secondPerson: "เธอ" },
          { speaker: "A", listener: "B", firstPerson: "", secondPerson: "" },
        ],
      }),
      "```",
    ].join("\n");

    const parsed = parseStorySummaryResponse(raw);
    expect(parsed.summary).toBe("ไคและเร็นกำลังออกตามหาคัมภีร์ลับในหอคอย");
    expect(parsed.suggestedGlossary).toHaveLength(8);
    expect(parsed.suggestedGlossary[0]).toEqual({ source: "Kai", target: "ไค", note: "ตัวเอก" });
    expect(parsed.suggestedPronouns).toHaveLength(2);
    expect(parsed.suggestedPronouns[0]).toEqual({
      speaker: "ไค",
      listener: "เร็น",
      firstPerson: "ฉัน",
      secondPerson: "นาย",
    });
  });

  test("falls back cleanly to plain text when model does not emit JSON", () => {
    const parsed = parseStorySummaryResponse("เร็นกำลังเดินทางไปทางเหนือเพื่อตามหาดาบ");
    expect(parsed.summary).toBe("เร็นกำลังเดินทางไปทางเหนือเพื่อตามหาดาบ");
    expect(parsed.suggestedGlossary).toEqual([]);
    expect(parsed.suggestedPronouns).toEqual([]);
  });
});
