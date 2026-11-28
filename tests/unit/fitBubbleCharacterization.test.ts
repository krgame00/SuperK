/**
 * Golden-master characterization tests for `fitBubbleTextWithinBounds`
 * (lib/bubbleLayoutOptimizer.ts, the 439-line tuned typesetting pipeline).
 *
 * WHY THIS FILE EXISTS
 * The pipeline's heuristics are hand-tuned against real manga pages. The
 * scenario tests in bubbleLayoutOptimizer.test.ts assert *properties*
 * (font-size floors, zero collisions), so a refactor could shift the exact
 * geometry of hundreds of bubbles while those tests stay green. These tests
 * instead pin the EXACT current output object for a representative input
 * matrix, so any behavioral drift fails loudly with a readable diff.
 *
 * The expected outputs live in
 * tests/fixtures/fitBubbleTextWithinBounds.expected.json and were recorded
 * from the implementation at eaca1f3 (2026-11-28). They describe what the
 * code DOES today — including any quirks — not what it ideally should do.
 *
 * REGENERATING (only with a reviewed diff, never to "make it pass"):
 *   GENERATE_FIT_FIXTURES=1 npx vitest run tests/unit/fitBubbleCharacterization.test.ts
 * Then inspect `git diff tests/fixtures/` line by line before committing.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fitBubbleTextWithinBounds } from "../../lib/bubbleLayoutOptimizer";
import type { TranslatedBubble } from "../../lib/translationOverlay";
import type { AutoOrganizeOptions } from "../../lib/bubbleLayoutOptimizer";

// Resolved from the repo root (vitest's cwd). import.meta.url cannot be used
// here: under this project's jsdom environment it is an http:// URL, not a
// file:// URL, so fileURLToPath would throw.
const FIXTURE_PATH = join(
  process.cwd(),
  "tests/fixtures/fitBubbleTextWithinBounds.expected.json",
);

interface FitCase {
  name: string;
  iw: number;
  ih: number;
  options?: AutoOrganizeOptions;
  bubble: TranslatedBubble;
}

const LONG_TEXT =
  "มะ... ไม่นะ! ฉันไม่เห็นตกลงด้วยเลย! กล้าดียังไงมาแตะต้องคู่หมั้นฉันยะ!";
const VERTICAL_TEXT =
  "ม่ายๆๆๆ! ฉันไม่ได้ตกลงสักหน่อย! กล้าดียังไงมาแย่งท่อนดุ้นนั้นมันเนี่ย!";
const STOP_TEXT = "หยุดเดี๋ยวนี้นะ! หยุดเดี๋ยวนี้นะ!";

const CASES: FitCase[] = [
  {
    name: "short-dialogue-standard-box",
    iw: 1200, ih: 1800,
    bubble: { id: 1, box: [200, 200, 320, 350], t: "หยุดเดี๋ยวนี้นะ!" },
  },
  {
    name: "medium-dialogue",
    iw: 1200, ih: 1800,
    bubble: { id: 2, box: [100, 100, 200, 250], t: "ข้อความที่สองซ้อนทับกันอยู่ตรงนี้พอดีเลย" },
  },
  {
    name: "long-dialogue-expands-frame",
    iw: 1200, ih: 1800,
    bubble: { id: 3, box: [200, 200, 320, 350], t: LONG_TEXT },
  },
  {
    name: "very-long-dialogue",
    iw: 1200, ih: 1800,
    bubble: { id: 4, box: [300, 300, 420, 500], t: `${LONG_TEXT} ${LONG_TEXT} ${LONG_TEXT}` },
  },
  {
    name: "long-dialogue-constrained-to-original-box",
    iw: 1200, ih: 1800,
    options: { constrainToOriginalBox: true },
    bubble: { id: 5, box: [200, 200, 320, 350], t: LONG_TEXT },
  },
  {
    name: "narrow-vertical-japanese-box",
    iw: 1280, ih: 1793,
    bubble: { id: "p5-top-right-2", box: [50, 780, 160, 840], t: VERTICAL_TEXT },
  },
  {
    name: "tiny-box-short-exclamation",
    iw: 1200, ih: 1800,
    bubble: { id: 7, box: [500, 500, 540, 545], t: "อ๊ะ!" },
  },
  {
    name: "wide-flat-box",
    iw: 1200, ih: 1800,
    bubble: { id: 8, box: [400, 100, 460, 600], t: "เสียงฝีเท้าดังมาจากทางเดินด้านนอกช้า ๆ" },
  },
  {
    name: "corner-box-clamps-expansion",
    iw: 1200, ih: 1800,
    bubble: { id: 9, box: [0, 0, 90, 140], t: "ใครน่ะ! ออกมาเดี๋ยวนี้นะ!" },
  },
  {
    name: "bottom-edge-box",
    iw: 1200, ih: 1800,
    bubble: { id: 10, box: [920, 700, 990, 900], t: "ฉันจะไม่ยอมแพ้แค่นี้หรอก รอดูเถอะ" },
  },
  {
    name: "huge-box-long-text",
    iw: 1200, ih: 1800,
    bubble: { id: 11, box: [100, 100, 600, 700], t: LONG_TEXT },
  },
  {
    name: "empty-text-early-return",
    iw: 1200, ih: 1800,
    bubble: { id: 12, box: [200, 200, 320, 350], t: "" },
  },
  {
    name: "whitespace-text-early-return",
    iw: 1200, ih: 1800,
    bubble: { id: 13, box: [200, 200, 320, 350], t: "   " },
  },
  {
    name: "translated-field-fallback",
    iw: 1200, ih: 1800,
    bubble: { id: 14, box: [200, 200, 320, 350], translated: "ใช้ฟิลด์ translated แทนเมื่อไม่มี t" },
  },
  {
    name: "user-modified-adjustment-preserved",
    iw: 1200, ih: 1800,
    bubble: {
      id: 15, box: [200, 200, 320, 350], t: LONG_TEXT,
      layoutAdjustment: {
        bx: 260, by: 380, bw: 200, bh: 190, iw: 1200, ih: 1800,
        targetFontSize: 21, userModified: true,
      },
    },
  },
  {
    name: "user-modified-override-rederives",
    iw: 1200, ih: 1800,
    options: { overrideUserModified: true },
    bubble: {
      id: 16, box: [200, 200, 320, 350], t: LONG_TEXT,
      layoutAdjustment: {
        bx: 260, by: 380, bw: 200, bh: 190, iw: 1200, ih: 1800,
        targetFontSize: 21, userModified: true,
      },
    },
  },
  {
    name: "auto-optimized-tiny-adjustment-rederives",
    iw: 1280, ih: 1793,
    bubble: {
      id: "p5-top-right-1", box: [50, 710, 160, 760], t: STOP_TEXT,
      targetFontSize: 9,
      layoutAdjustment: {
        bx: 900, by: 100, bw: 64, bh: 197, iw: 1280, ih: 1793,
        targetFontSize: 9, isAutoOptimized: true,
      },
    },
  },
  {
    name: "force-realign-tiny-adjustment",
    iw: 1280, ih: 1793,
    options: { forceRealign: true },
    bubble: {
      id: "p5-top-right-1b", box: [50, 710, 160, 760], t: STOP_TEXT,
      targetFontSize: 9,
      layoutAdjustment: {
        bx: 900, by: 100, bw: 64, bh: 197, iw: 1280, ih: 1793,
        targetFontSize: 9,
      },
    },
  },
  {
    name: "corrupted-adjustment",
    iw: 1200, ih: 1800,
    bubble: {
      id: 19, box: [200, 200, 320, 350], t: LONG_TEXT,
      layoutAdjustment: {
        bx: -200, by: -200, bw: 5, bh: 5, iw: 1200, ih: 1800,
        targetFontSize: 3, isAutoOptimized: true,
      },
    },
  },
  {
    name: "min-font-size-floor-option",
    iw: 1200, ih: 1800,
    options: { minFontSize: 24 },
    bubble: { id: 20, box: [500, 500, 540, 545], t: "อ๊ะ!" },
  },
  {
    name: "font-size-multiplier-option",
    iw: 1200, ih: 1800,
    options: { fontSizeMultiplier: 1.25 },
    bubble: { id: 21, box: [200, 200, 320, 350], t: "หยุดเดี๋ยวนี้นะ!" },
  },
  {
    name: "max-enlarge-ratio-cap",
    iw: 1200, ih: 1800,
    options: { maxEnlargeRatio: 1.1 },
    bubble: { id: 22, box: [200, 200, 320, 350], t: LONG_TEXT },
  },
  {
    name: "preserve-original-position",
    iw: 1200, ih: 1800,
    options: { preserveOriginalPosition: true },
    bubble: { id: 23, box: [200, 200, 320, 350], t: LONG_TEXT },
  },
  {
    name: "max-allowed-width-cap",
    iw: 1200, ih: 1800,
    options: { maxAllowedWidth: 300 },
    bubble: { id: 24, box: [200, 200, 320, 350], t: LONG_TEXT },
  },
  {
    name: "webtoon-tall-page",
    iw: 800, ih: 3200,
    bubble: { id: 25, box: [100, 300, 180, 600], t: "ข้อความบนหน้าเว็บตูนยาว ๆ อ่านต่อลงไปเรื่อย ๆ" },
  },
  {
    name: "small-page",
    iw: 800, ih: 1200,
    bubble: { id: 26, box: [200, 200, 320, 350], t: "หยุดเดี๋ยวนี้นะ!" },
  },
  {
    name: "sfx-latin-mix",
    iw: 1200, ih: 1800,
    bubble: { id: 27, box: [300, 300, 400, 480], t: "BOOM! เปรี้ยง!" },
  },
  {
    name: "heart-symbol-dialogue",
    iw: 1280, ih: 1793,
    bubble: { id: 28, box: [460, 770, 560, 840], t: "มาร่วมแจมด้วยกันสิ! ไอ้คู่นั่นก็ต้องการความรักเหมือนกันนะ♥" },
  },
];

type ExpectedMap = Record<string, TranslatedBubble>;

function loadExpected(): ExpectedMap {
  if (!existsSync(FIXTURE_PATH)) return {};
  return JSON.parse(readFileSync(FIXTURE_PATH, "utf8")) as ExpectedMap;
}

const GENERATE = process.env.GENERATE_FIT_FIXTURES === "1";

describe("fitBubbleTextWithinBounds characterization (golden master)", () => {
  it.runIf(!GENERATE)("fixture covers every case (regenerate after adding a case)", () => {
    const expected = loadExpected();
    for (const c of CASES) {
      expect(expected, `missing fixture for case "${c.name}"`).toHaveProperty(c.name);
    }
    expect(Object.keys(expected).length).toBe(CASES.length);
  });

  describe.runIf(!GENERATE)("recorded outputs", () => {
    const expected = loadExpected();
    it.each(CASES)("$name", (c) => {
      const actual = fitBubbleTextWithinBounds(
        structuredClone(c.bubble),
        c.iw,
        c.ih,
        c.options ? { ...c.options } : undefined,
      );
      expect(actual).toEqual(expected[c.name]);
    });
  });

  it.runIf(GENERATE)("GENERATE: record expected outputs from current implementation", () => {
    const out: ExpectedMap = {};
    for (const c of CASES) {
      out[c.name] = fitBubbleTextWithinBounds(
        structuredClone(c.bubble),
        c.iw,
        c.ih,
        c.options ? { ...c.options } : undefined,
      );
    }
    writeFileSync(FIXTURE_PATH, `${JSON.stringify(out, null, 2)}\n`, "utf8");
    expect(Object.keys(out).length).toBe(CASES.length);
  });
});
