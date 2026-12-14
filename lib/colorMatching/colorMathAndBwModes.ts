import type { TranslatedBubble } from "@/lib/overlay/overlayTypes";
import { rgbToHex } from "./colorClustering";
import type {
  ColorSampleRegion,
  TextStyleProfile,
} from "./types";

export type AccentLuminanceClass = "bright" | "dark" | "ambiguous";

export function parseHexColor(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.replace(/^#/, "");
  if (clean.length === 3) {
    return {
      r: parseInt(clean[0] + clean[0], 16),
      g: parseInt(clean[1] + clean[1], 16),
      b: parseInt(clean[2] + clean[2], 16),
    };
  }
  if (clean.length === 6) {
    return {
      r: parseInt(clean.substring(0, 2), 16),
      g: parseInt(clean.substring(2, 4), 16),
      b: parseInt(clean.substring(4, 6), 16),
    };
  }
  return null;
}

export function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      case bn:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }
  return { h: h * 360, s, l };
}

export function hslToRgb(h: number, s: number, l: number): { r: number; g: number; b: number } {
  let r: number, g: number, b: number;
  const hNorm = (((h % 360) + 360) % 360) / 360;

  if (s === 0) {
    r = g = b = l;
  } else {
    const hue2rgb = (p: number, q: number, t: number) => {
      let tAdj = t;
      if (tAdj < 0) tAdj += 1;
      if (tAdj > 1) tAdj -= 1;
      if (tAdj < 1 / 6) return p + (q - p) * 6 * tAdj;
      if (tAdj < 1 / 2) return q;
      if (tAdj < 2 / 3) return p + (q - p) * (2 / 3 - tAdj) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, hNorm + 1 / 3);
    g = hue2rgb(p, q, hNorm);
    b = hue2rgb(p, q, hNorm - 1 / 3);
  }
  return {
    r: Math.round(r * 255),
    g: Math.round(g * 255),
    b: Math.round(b * 255),
  };
}

export function calculateColorLuminance(hex: string): number {
  const rgb = parseHexColor(hex);
  if (!rgb) return 0;
  return 0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b;
}

export function classifyAccentLuminance(accentHex: string): AccentLuminanceClass {
  const lum = calculateColorLuminance(accentHex);
  if (lum >= 160) return "bright";
  if (lum <= 90) return "dark";
  return "ambiguous";
}

export function isChromatic(hex?: string, bgHex?: string): boolean {
  if (!hex) return false;
  const clean = hex.toLowerCase();
  if (bgHex && clean === bgHex.toLowerCase()) return false;
  const rgb = parseHexColor(clean);
  if (!rgb) return false;
  const max = Math.max(rgb.r, rgb.g, rgb.b);
  const min = Math.min(rgb.r, rgb.g, rgb.b);
  return max - min >= 20;
}

export function deriveSourceAccentColor(
  profile?: TextStyleProfile,
): string | undefined {
  if (!profile) return undefined;
  if (profile.sourceAccentColor) {
    return profile.sourceAccentColor;
  }
  // If the profile was rejected due to background contamination or insufficient evidence,
  // or is already a generic fallback/global/readable profile, its fill/outline colors are not trustworthy source accents.
  if (
    profile.evidenceState === "rejected" ||
    profile.fallbackReason === "background-contamination" ||
    profile.fallbackReason === "insufficient-evidence" ||
    profile.source === "fallback" ||
    profile.source === "global" ||
    profile.ownershipMode === "readable"
  ) {
    return undefined;
  }

  const bgHex = profile.backgroundColor?.toLowerCase();
  const outlineHex = profile.outline;
  const fillHex = profile.fill;

  if (isChromatic(outlineHex, bgHex)) return outlineHex;
  if (isChromatic(fillHex, bgHex)) return fillHex;

  return undefined;
}

export function strengthenSourceAccentOutline(
  accentHex: string,
  targetFill: string,
): string {
  const rgb = parseHexColor(accentHex);
  if (!rgb) return targetFill.toLowerCase() === "#ffffff" ? "#000000" : "#ffffff";

  const isWhiteFill = targetFill.toLowerCase() === "#ffffff";
  const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);

  if (hsl.s < 0.12) {
    if (isWhiteFill) {
      return hsl.l > 0.4 ? "#000000" : rgbToHex(rgb.r, rgb.g, rgb.b);
    } else {
      return hsl.l < 0.6 ? "#ffffff" : rgbToHex(rgb.r, rgb.g, rgb.b);
    }
  }

  if (isWhiteFill) {
    let targetL = hsl.l;
    let targetS = hsl.s;

    if (targetL > 0.40) {
      targetL = 0.35;
    }
    if (targetS < 0.60) {
      targetS = Math.min(1.0, targetS + 0.35);
    }

    const newRgb = hslToRgb(hsl.h, targetS, targetL);
    return rgbToHex(newRgb.r, newRgb.g, newRgb.b);
  } else {
    let targetL = hsl.l;
    const targetS = hsl.s;

    if (targetL < 0.60) {
      targetL = 0.70;
    }
    const newRgb = hslToRgb(hsl.h, targetS, targetL);
    return rgbToHex(newRgb.r, newRgb.g, newRgb.b);
  }
}

export function cloneTextStyleProfile(
  profile?: TextStyleProfile,
): TextStyleProfile | undefined {
  if (!profile) return undefined;
  return {
    ...profile,
    fillGradient: profile.fillGradient
      ? {
          ...profile.fillGradient,
          stops: profile.fillGradient.stops.map((stop) => ({ ...stop })),
        }
      : undefined,
    shadow: profile.shadow ? { ...profile.shadow } : undefined,
    glow: profile.glow ? { ...profile.glow } : undefined,
  };
}

function normalizedSourceText(bubble: TranslatedBubble): string {
  return String(bubble.original_text ?? "").trim().replace(/\s+/g, " ");
}

function boxIoU(a?: number[], b?: number[]): number {
  if (!a || !b || a.length < 4 || b.length < 4) return 0;
  const [ay1, ax1, ay2, ax2] = a;
  const [by1, bx1, by2, bx2] = b;
  const intersectionW = Math.max(0, Math.min(ax2, bx2) - Math.max(ax1, bx1));
  const intersectionH = Math.max(0, Math.min(ay2, by2) - Math.max(ay1, by1));
  const intersection = intersectionW * intersectionH;
  if (intersection <= 0) return 0;
  const areaA = Math.max(0, ax2 - ax1) * Math.max(0, ay2 - ay1);
  const areaB = Math.max(0, bx2 - bx1) * Math.max(0, by2 - by1);
  const union = areaA + areaB - intersection;
  return union > 0 ? intersection / union : 0;
}

/**
 * Re-translation is allowed to replace wording and boxes, but never silently
 * takes ownership of a user-authored style. Match the previous manual bubble by
 * stable id first, then by source text + geometry, then by strong geometric overlap.
 */
export function preserveManualStyleProfiles(
  nextBubbles: TranslatedBubble[],
  previousBubbles: TranslatedBubble[],
): TranslatedBubble[] {
  const manual = previousBubbles.filter(
    (bubble) =>
      !bubble.deleted &&
      (bubble.styleProfile?.source === "manual" ||
        bubble.styleProfile?.ownershipMode === "manual" ||
        bubble.styleProfile?.ownershipMode === "readable" ||
        Boolean(bubble.styleProfile?.bwContrastMode)),
  );
  if (manual.length === 0) return nextBubbles;

  const used = new Set<TranslatedBubble>();
  for (const next of nextBubbles) {
    if (
      next.styleProfile?.source === "manual" ||
      next.styleProfile?.ownershipMode === "manual" ||
      next.styleProfile?.ownershipMode === "readable" ||
      Boolean(next.styleProfile?.bwContrastMode)
    ) {
      continue;
    }
    const nextId = next.id == null ? "" : String(next.id);
    const nextSource = normalizedSourceText(next);

    let best: TranslatedBubble | undefined;
    let bestScore = -1;
    for (const previous of manual) {
      if (used.has(previous)) continue;
      const previousId = previous.id == null ? "" : String(previous.id);
      const overlap = boxIoU(next.box, previous.box);
      const sameId = Boolean(nextId && previousId && nextId === previousId);
      const previousSource = normalizedSourceText(previous);
      const sameSource = Boolean(
        nextSource && previousSource && nextSource === previousSource,
      );

      if (!sameId && !(sameSource && overlap >= 0.25) && overlap < 0.55) continue;
      const score = (sameId ? 3 : 0) + (sameSource ? 1 : 0) + overlap;
      if (score > bestScore) {
        bestScore = score;
        best = previous;
      }
    }

    if (best?.styleProfile) {
      next.styleProfile = cloneTextStyleProfile(best.styleProfile);
      used.add(best);
    }
  }
  return nextBubbles;
}

export interface FootprintLuminanceMeasurement {
  backgroundLuminance: number;
  backgroundLuminanceSamples: number[];
  isNonWhiteFootprint: boolean;
}

/**
 * Measures the background luminance distribution inside the rendered text footprint.
 * - Uses percentiles (p10, p25, p50, p75, p90) of the inner core (15%..85% width/height)
 *   so that a clean white speech balloon with < 20% thin dark ink strokes stays recognized
 *   as a clean white balloon (`isNonWhiteFootprint === false`), whereas gray screentones,
 *   dark hair, or mixed panels (`p25 < 170` or `p50 < 190` or `midGrayRatio >= 0.20`)
 *   are detected (`isNonWhiteFootprint === true`) so high-contrast B&W outlines kick in.
 */
export function measureFootprintBackgroundLuminance(
  sample?: ColorSampleRegion | null,
): FootprintLuminanceMeasurement | null {
  if (!sample || !sample.rgba || sample.width <= 0 || sample.height <= 0) {
    return null;
  }

  const { width, height, rgba } = sample;
  const x0 = Math.max(0, Math.floor(width * 0.12));
  const x1 = Math.max(x0 + 1, Math.ceil(width * 0.88));
  const y0 = Math.max(0, Math.floor(height * 0.12));
  const y1 = Math.max(y0 + 1, Math.ceil(height * 0.88));

  const lums: number[] = [];
  let midGrayCount = 0;

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const idx = (y * width + x) * 4;
      const a = rgba[idx + 3] ?? 255;
      if (a < 32) continue;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      lums.push(lum);
      if (lum >= 50 && lum <= 178) {
        midGrayCount++;
      }
    }
  }

  if (lums.length === 0) return null;

  lums.sort((a, b) => a - b);
  const pick = (q: number) =>
    lums[Math.min(lums.length - 1, Math.max(0, Math.floor(lums.length * q)))];

  const p10 = pick(0.10);
  const p25 = pick(0.25);
  const p50 = pick(0.50);
  const p75 = pick(0.75);
  const p90 = pick(0.90);
  const midGrayRatio = midGrayCount / lums.length;

  const isNonWhiteFootprint =
    p25 < 170 || p50 < 195 || midGrayRatio >= 0.20;

  // When non-white footprint is detected (e.g. dark hair or gray screentone after inpainting),
  // use p35 so partial white patches don't hide the dark/gray region.
  const effectiveLum = isNonWhiteFootprint ? pick(0.35) : p50;

  return {
    backgroundLuminance: effectiveLum,
    backgroundLuminanceSamples: [p10, p25, p50, p75, p90],
    isNonWhiteFootprint,
  };
}
