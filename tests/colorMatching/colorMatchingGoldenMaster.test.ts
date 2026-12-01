/**
 * Golden-master characterization tests for the hand-tuned color matching engine:
 *   - `lib/colorMatching/sampleTextColors.ts` (1,188 lines)
 *   - `lib/colorMatching/resolveTextStyle.ts` (1,329 lines)
 *
 * WHY THIS FILE EXISTS
 * Both modules contain hand-tuned heuristics calibrated against real manga and
 * webtoon pages. Property-based tests in `tests/colorMatching/` verify broad
 * invariants, while this golden-master suite pins the EXACT current output
 * objects across a representative 26-case matrix so any accidental drift during
 * future edits or extraction fails loudly with a readable diff.
 *
 * RECORDING / REGENERATING (only with a reviewed diff, never to "make it pass"):
 *   GENERATE_COLOR_MATCHING_FIXTURES=1 npx vitest run tests/colorMatching/colorMatchingGoldenMaster.test.ts
 * Then inspect `git diff tests/fixtures/colorMatching.expected.json` before committing.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  TEXT_RENDER_POLICY_VERSION,
  applyBwContrastModeToBubble,
  calculateColorLuminance,
  classifyAccentLuminance,
  isChromatic,
  resolveBubbleTextStyle,
  selectAdaptiveReadableStyle,
  type AdaptiveReadableOptions,
  type ResolveStyleOptions,
} from "@/lib/colorMatching/resolveTextStyle";
import {
  colorDistance,
  extractTextColors,
  rgbToHex,
  type ExtractColorOptions,
} from "@/lib/colorMatching/sampleTextColors";
import type { ColorSampleRegion } from "@/lib/colorMatching/types";
import type { OverlayTextStyle, TranslatedBubble } from "@/lib/translationOverlay";

const FIXTURE_PATH = join(
  process.cwd(),
  "tests/fixtures/colorMatching.expected.json",
);

function createSyntheticRegion(
  width: number,
  height: number,
  generator: (x: number, y: number) => [number, number, number, number],
): ColorSampleRegion {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const [r, g, b, a] = generator(x, y);
      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = a;
    }
  }
  return { width, height, rgba };
}

interface SampleCase {
  name: string;
  buildRegion: () => ColorSampleRegion;
  options?: ExtractColorOptions;
}

const SAMPLE_CASES: SampleCase[] = [
  {
    name: "sample-white-fill-pink-outline-dark-bg",
    buildRegion: () =>
      createSyntheticRegion(30, 30, (x, y) => {
        if (x < 4 || x > 26 || y < 4 || y > 26) return [40, 40, 40, 255];
        if (x < 8 || x > 22 || y < 8 || y > 22) return [255, 30, 130, 255];
        return [255, 255, 255, 255];
      }),
  },
  {
    name: "sample-white-fill-cyan-glow-dark-bg",
    buildRegion: () =>
      createSyntheticRegion(30, 30, (x, y) => {
        if (x < 4 || x > 26 || y < 4 || y > 26) return [30, 30, 30, 255];
        if (x < 8 || x > 22 || y < 8 || y > 22) return [0, 220, 255, 255];
        return [255, 255, 255, 255];
      }),
  },
  {
    name: "sample-black-text-white-speech-balloon",
    buildRegion: () =>
      createSyntheticRegion(40, 40, (x, y) => {
        const inStroke =
          (x >= 12 && x <= 16 && y >= 10 && y <= 30) ||
          (x >= 24 && x <= 28 && y >= 10 && y <= 30) ||
          (y >= 18 && y <= 22 && x >= 12 && x <= 28);
        return inStroke ? [15, 15, 15, 255] : [255, 255, 255, 255];
      }),
  },
  {
    name: "sample-red-sfx-white-outline-dark-bg",
    buildRegion: () =>
      createSyntheticRegion(36, 36, (x, y) => {
        if (x < 5 || x > 30 || y < 5 || y > 30) return [25, 25, 35, 255];
        if (x < 9 || x > 26 || y < 9 || y > 26) return [250, 250, 250, 255];
        return [225, 25, 35, 255];
      }),
  },
  {
    name: "sample-yellow-sfx-black-outline-mid-bg",
    buildRegion: () =>
      createSyntheticRegion(36, 36, (x, y) => {
        if (x < 5 || x > 30 || y < 5 || y > 30) return [120, 115, 110, 255];
        if (x < 9 || x > 26 || y < 9 || y > 26) return [10, 10, 10, 255];
        return [255, 220, 30, 255];
      }),
  },
  {
    name: "sample-dark-blue-text-cream-paper",
    buildRegion: () =>
      createSyntheticRegion(40, 40, (x, y) => {
        const inStroke =
          (x >= 11 && x <= 15 && y >= 9 && y <= 31) ||
          (x >= 23 && x <= 27 && y >= 9 && y <= 31);
        return inStroke ? [20, 35, 85, 255] : [245, 240, 225, 255];
      }),
  },
  {
    name: "sample-solid-white-empty-balloon",
    buildRegion: () => createSyntheticRegion(60, 60, () => [255, 255, 255, 255]),
  },
  {
    name: "sample-solid-brown-artwork-contamination",
    buildRegion: () => createSyntheticRegion(80, 40, () => [135, 75, 35, 255]),
  },
  {
    name: "sample-vertical-gradient-sfx",
    buildRegion: () =>
      createSyntheticRegion(32, 48, (x, y) => {
        if (x < 5 || x > 26 || y < 6 || y > 41) return [20, 20, 20, 255];
        const t = (y - 6) / 35;
        const g = Math.round(40 + t * 180);
        return [255, g, 40, 255];
      }),
  },
  {
    name: "sample-monochrome-screentone-black-text",
    buildRegion: () =>
      createSyntheticRegion(40, 40, (x, y) => {
        const inStroke = x >= 14 && x <= 26 && y >= 14 && y <= 26;
        if (inStroke) return [12, 12, 12, 255];
        return (x + y) % 2 === 0 ? [180, 180, 180, 255] : [230, 230, 230, 255];
      }),
  },
  {
    name: "sample-white-text-dark-maroon-balloon",
    buildRegion: () =>
      createSyntheticRegion(40, 40, (x, y) => {
        const inStroke =
          (x >= 13 && x <= 17 && y >= 10 && y <= 30) ||
          (x >= 23 && x <= 27 && y >= 10 && y <= 30);
        return inStroke ? [250, 250, 250, 255] : [75, 18, 28, 255];
      }),
  },
  {
    name: "sample-low-contrast-gray-on-gray",
    buildRegion: () =>
      createSyntheticRegion(40, 40, (x, y) => {
        const inStroke = x >= 14 && x <= 26 && y >= 14 && y <= 26;
        return inStroke ? [118, 118, 118, 255] : [140, 140, 140, 255];
      }),
  },
];

interface ResolveCase {
  name: string;
  bubble: TranslatedBubble;
  globalStyle?: OverlayTextStyle;
  options?: ResolveStyleOptions;
}

const RESOLVE_CASES: ResolveCase[] = [
  {
    name: "resolve-auto-white-balloon-black-text",
    bubble: {
      id: "gm_white_balloon",
      box: [100, 200, 260, 420],
      category: "dialogue",
      t: "สวัสดีครับ",
      styleProfile: {
        ownershipMode: "auto",
        source: "auto",
        fill: "#111111",
        outline: "#ffffff",
        hasOutline: false,
        fillConfidence: 0.94,
        outlineConfidence: 0.4,
        evidenceState: "admitted",
        backgroundLuminance: 250,
        backgroundColor: "#ffffff",
      },
    },
  },
  {
    name: "resolve-auto-dark-bg-white-fill-pink-outline",
    bubble: {
      id: "gm_dark_pink",
      box: [300, 100, 450, 500],
      category: "sfx",
      t: "ปัง!",
      styleProfile: {
        ownershipMode: "auto",
        source: "auto",
        fill: "#ffffff",
        outline: "#ff1e82",
        hasOutline: true,
        fillConfidence: 0.92,
        outlineConfidence: 0.88,
        evidenceState: "admitted",
        backgroundLuminance: 35,
        backgroundColor: "#242424",
      },
    },
  },
  {
    name: "resolve-auto-rejected-bright-bg-fallback",
    bubble: {
      id: "gm_rejected_bright",
      box: [100, 300, 250, 500],
      category: "dialogue",
      t: "บทพูดในบอลลูนขาว",
      styleProfile: {
        ownershipMode: "auto",
        source: "auto",
        fill: "#ffffff",
        outline: "#ffffff",
        hasOutline: false,
        evidenceState: "rejected",
        fallbackReason: "background-contamination",
        backgroundLuminance: 250,
        backgroundColor: "#ffffff",
      },
    },
  },
  {
    name: "resolve-auto-rejected-dark-bg-fallback",
    bubble: {
      id: "gm_rejected_dark",
      box: [600, 100, 750, 400],
      category: "narration",
      t: "คำบรรยายบนฉากมืด",
      styleProfile: {
        ownershipMode: "auto",
        source: "auto",
        fill: "#101010",
        outline: "#101010",
        hasOutline: false,
        evidenceState: "rejected",
        fallbackReason: "background-contamination",
        backgroundLuminance: 28,
        backgroundColor: "#1c1c1c",
      },
    },
  },
  {
    name: "resolve-auto-rejected-mid-bg-chromatic-accent",
    bubble: {
      id: "gm_rejected_mid_accent",
      box: [400, 200, 520, 600],
      category: "overlay_subtitle",
      t: "ซับบนภาพสีกลาง",
      styleProfile: {
        ownershipMode: "auto",
        source: "auto",
        fill: "#888888",
        outline: "#888888",
        hasOutline: false,
        evidenceState: "rejected",
        sourceAccentColor: "#e63946",
        backgroundLuminance: 132,
        backgroundColor: "#848484",
      },
    },
  },
  {
    name: "resolve-manual-override-preserved",
    bubble: {
      id: "gm_manual",
      box: [120, 120, 240, 360],
      category: "dialogue",
      t: "กำหนดสีเอง",
      styleProfile: {
        ownershipMode: "manual",
        source: "manual",
        fill: "#ffaa00",
        outline: "#220044",
        hasOutline: true,
        outlineWidthRatio: 0.18,
      },
    },
  },
  {
    name: "resolve-monochrome-manga-page-dialogue",
    bubble: {
      id: "gm_mono_dialogue",
      box: [150, 150, 300, 350],
      category: "dialogue",
      t: "มังงะขาวดำ",
      styleProfile: {
        ownershipMode: "auto",
        source: "auto",
        fill: "#181818",
        outline: "#ffffff",
        hasOutline: false,
        fillConfidence: 0.9,
        evidenceState: "admitted",
        isMonochromePage: true,
        backgroundLuminance: 246,
        backgroundColor: "#f6f6f6",
      },
    },
  },
  {
    name: "resolve-monochrome-manga-page-dark-panel",
    bubble: {
      id: "gm_mono_dark",
      box: [500, 150, 650, 420],
      category: "dialogue",
      t: "มังงะขาวดำฉากมืด",
      styleProfile: {
        ownershipMode: "auto",
        source: "auto",
        fill: "#f5f5f5",
        outline: "#000000",
        hasOutline: true,
        fillConfidence: 0.9,
        evidenceState: "admitted",
        isMonochromePage: true,
        backgroundLuminance: 20,
        backgroundColor: "#141414",
      },
    },
  },
  {
    name: "resolve-sfx-vivid-orange-black-outline",
    bubble: {
      id: "gm_sfx_orange",
      box: [200, 500, 380, 760],
      category: "sfx",
      t: "โครม!",
      styleProfile: {
        ownershipMode: "auto",
        source: "auto",
        fill: "#ff6b00",
        outline: "#000000",
        hasOutline: true,
        fillConfidence: 0.91,
        outlineConfidence: 0.87,
        evidenceState: "admitted",
        backgroundLuminance: 180,
        backgroundColor: "#b4b4b4",
      },
    },
  },
  {
    name: "resolve-narration-box-dark-bg",
    bubble: {
      id: "gm_narration_dark",
      box: [50, 50, 180, 450],
      category: "narration",
      t: "ในคืนนั้นเอง...",
      styleProfile: {
        ownershipMode: "auto",
        source: "auto",
        fill: "#f0f0f0",
        outline: "#111111",
        hasOutline: false,
        fillConfidence: 0.88,
        evidenceState: "admitted",
        backgroundLuminance: 24,
        backgroundColor: "#181818",
      },
    },
  },
  {
    name: "resolve-no-profile-global-fallback",
    bubble: {
      id: "gm_no_profile",
      box: [100, 100, 220, 300],
      t: "ไม่มีโปรไฟล์สี",
    },
    globalStyle: {
      textColor: "#222222",
      textOutline: "#fefefe",
    },
  },
];

const ADAPTIVE_CASES: Array<{ name: string; options: AdaptiveReadableOptions }> = [
  {
    name: "adaptive-bright-white-bg",
    options: { backgroundLuminance: 245, backgroundColor: "#ffffff" },
  },
  {
    name: "adaptive-mid-gray-bg",
    options: { backgroundLuminance: 128, backgroundColor: "#808080" },
  },
  {
    name: "adaptive-dark-artwork-with-bright-accent",
    options: {
      backgroundLuminance: 25,
      backgroundColor: "#191919",
      sourceAccentColor: "#00e5ff",
    },
  },
];

function computeAllGoldenOutputs(): Record<string, unknown> {
  const out: Record<string, unknown> = {};

  for (const c of SAMPLE_CASES) {
    out[c.name] = extractTextColors(c.buildRegion(), c.options);
  }
  for (const c of RESOLVE_CASES) {
    out[c.name] = resolveBubbleTextStyle(
      structuredClone(c.bubble),
      c.globalStyle,
      c.options,
    );
  }
  for (const c of ADAPTIVE_CASES) {
    out[c.name] = selectAdaptiveReadableStyle(c.options);
  }

  const baseBubble: TranslatedBubble = {
    id: "gm_bw_contrast",
    box: [100, 100, 250, 350],
    category: "dialogue",
    t: "ทดสอบขาวดำ",
  };
  out["bw-contrast-black-on-white"] = resolveBubbleTextStyle(
    applyBwContrastModeToBubble(structuredClone(baseBubble), "black_on_white"),
  );
  out["bw-contrast-white-on-black"] = resolveBubbleTextStyle(
    applyBwContrastModeToBubble(structuredClone(baseBubble), "white_on_black"),
  );

  return out;
}

function loadExpected(): Record<string, unknown> {
  if (!existsSync(FIXTURE_PATH)) return {};
  return JSON.parse(readFileSync(FIXTURE_PATH, "utf8")) as Record<string, unknown>;
}

const GENERATE = process.env.GENERATE_COLOR_MATCHING_FIXTURES === "1";

describe("colorMatching golden-master characterization", () => {
  it("pins deterministic color-math primitives and render policy version", () => {
    expect(TEXT_RENDER_POLICY_VERSION).toBe("subtle-artwork-shadow-v1");
    expect(colorDistance(255, 255, 255, 255, 255, 255)).toBe(0);
    expect(colorDistance(0, 0, 0, 255, 255, 255)).toBeCloseTo(441.67, 1);
    expect(rgbToHex(255, 51, 102)).toBe("#ff3366");
    expect(calculateColorLuminance("#000000")).toBe(0);
    expect(calculateColorLuminance("#ffffff")).toBeCloseTo(255, 1);
    expect(classifyAccentLuminance("#ffffff")).toBe("bright");
    expect(classifyAccentLuminance("#111111")).toBe("dark");
    expect(isChromatic("#ff1e82")).toBe(true);
    expect(isChromatic("#808080")).toBe(false);
  });

  it.runIf(!GENERATE)(
    "fixture covers every golden-master case (run with GENERATE_COLOR_MATCHING_FIXTURES=1 to record)",
    () => {
      const expected = loadExpected();
      const allKeys = Object.keys(computeAllGoldenOutputs());
      for (const key of allKeys) {
        expect(expected, `missing fixture for case "${key}"`).toHaveProperty(key);
      }
      expect(Object.keys(expected).length).toBe(allKeys.length);
    },
  );

  describe.runIf(!GENERATE)("recorded golden outputs", () => {
    const expected = loadExpected();
    const actualAll = computeAllGoldenOutputs();
    const names = Object.keys(actualAll);
    it.each(names)("%s", (name) => {
      expect(actualAll[name]).toEqual(expected[name]);
    });
  });

  it.runIf(GENERATE)(
    "GENERATE: record expected outputs from current implementation",
    () => {
      const out = computeAllGoldenOutputs();
      mkdirSync(dirname(FIXTURE_PATH), { recursive: true });
      writeFileSync(FIXTURE_PATH, `${JSON.stringify(out, null, 2)}
`, "utf8");
      expect(Object.keys(out).length).toBe(28);
    },
  );
});
