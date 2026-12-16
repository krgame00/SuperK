import {
  clampConfidence,
  createDefaultStyleProfile,
  type ColorSampleRegion,
  type TextStyleProfile,
} from "./types";
import { recoverSourceOutline } from "./sourceOutlineEvidence";
import {
  clusterBuckets,
  colorDistance,
  discardBorderConnectedComponents,
  finalizeColorProfile,
  rgbToHex,
  type ColorBucket,
} from "./colorClustering";
import { tryDetectMangaTextArchetype } from "./textColorArchetypes";
import { extractDistanceTransformTextColors } from "./distanceTransformColors";

export type { ColorSampleRegion };
export {
  colorDistance,
  rgbToHex,
  clusterBuckets,
  detectDirectionalGradient,
  type ColorBucket,
  type ColorCluster,
} from "./colorClustering";

export interface ExtractColorOptions {
  backgroundTolerance?: number;
  minContrast?: number;
}

/**
 * Topologically Accurate Text Style & Color Extraction
 * Uses multi-pass Distance Transform to separate the innermost core (FILL)
 * from the surrounding stroke/contour (OUTLINE), preventing color inversion.
 */
export function extractTextColors(
  sample: ColorSampleRegion,
  options: ExtractColorOptions = {},
): TextStyleProfile {
  const { width, height, rgba, glyphMask } = sample;
  const totalPixels = width * height;
  const finalizeRecoveredProfile = (
    ...args: Parameters<typeof finalizeColorProfile>
  ): TextStyleProfile => {
    const profile = finalizeColorProfile(...args);
    const outline = recoverSourceOutline(sample, profile.fill, profile.outline);
    return {
      ...profile,
      ...outline,
      outlineConfidence: Math.min(outline.outlineConfidence ?? 0, profile.fillConfidence ?? 0),
    };
  };

  if (!rgba || totalPixels === 0 || width === 0 || height === 0) {
    return createDefaultStyleProfile("global");
  }

  const bgTolerance = options.backgroundTolerance ?? 26;
  const hasGlyphMask = glyphMask?.length === totalPixels;
  const minContrast = options.minContrast ?? (hasGlyphMask ? 10 : bgTolerance);

  // 1. Modal Background Estimation from Perimeter Border & Margins
  // Sample adequate margin so thin border lines, accent trims, or frame lines do not hijack background
  const borderWidth = Math.max(2, Math.floor(Math.min(width, height) * 0.18));
  const perimBuckets = new Map<string, { r: number; g: number; b: number; count: number }>();

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const isBorder =
        x < borderWidth ||
        x >= width - borderWidth ||
        y < borderWidth ||
        y >= height - borderWidth;
      const pixel = y * width + x;
      if (isBorder && (!hasGlyphMask || glyphMask[pixel] < 32)) {
        const idx = (y * width + x) * 4;
        const a = rgba[idx + 3];
        if (a >= 64) {
          const r = rgba[idx];
          const g = rgba[idx + 1];
          const b = rgba[idx + 2];
          const qr = Math.floor(r / 16) * 16 + 8;
          const qg = Math.floor(g / 16) * 16 + 8;
          const qb = Math.floor(b / 16) * 16 + 8;
          const key = `${qr},${qg},${qb}`;
          const existing = perimBuckets.get(key);
          if (existing) {
            existing.r = (existing.r * existing.count + r) / (existing.count + 1);
            existing.g = (existing.g * existing.count + g) / (existing.count + 1);
            existing.b = (existing.b * existing.count + b) / (existing.count + 1);
            existing.count++;
          } else {
            perimBuckets.set(key, { r, g, b, count: 1 });
          }
        }
      }
    }
  }

  const sortedPerim = Array.from(perimBuckets.values()).sort((a, b) => b.count - a.count);
  const dominantPerim = sortedPerim[0] ?? { r: 255, g: 255, b: 255, count: 1 };
  const bgR = dominantPerim.r;
  const bgG = dominantPerim.g;
  const bgB = dominantPerim.b;
  const bgLum = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;
  const bgLuminanceSamples: number[] = [];
  for (const bucket of sortedPerim) {
    const lum = Math.round(0.299 * bucket.r + 0.587 * bucket.g + 0.114 * bucket.b);
    // Pixel-weighted: each bucket contributes one sample per pixel it
    // covers, so percentiles (p15/p85) reflect real area instead of
    // letting a tiny wrong-color bucket count as much as the dominant
    // background.
    for (let i = 0; i < bucket.count; i++) bgLuminanceSamples.push(lum);
  }

  // 2. Identify Non-Background (Foreground Candidate) pixels & Color Distributions
  const isFg = new Uint8Array(totalPixels);
  let totalFgCount = 0;
  let chromaticCount = 0;
  let whiteCount = 0;
  let darkInkCount = 0;
  let maskedPixelCount = 0;
  let foregroundAlphaSum = 0;

  let chromaticSumX = 0;
  let chromaticSumY = 0;
  let chromaticMinX = Infinity;
  let chromaticMaxX = -Infinity;
  let chromaticMinY = Infinity;
  let chromaticMaxY = -Infinity;

  let darkInkSumX = 0;
  let darkInkSumY = 0;
  let darkInkMinX = Infinity;
  let darkInkMaxX = -Infinity;

  let whiteMinX = Infinity;
  let whiteMaxX = -Infinity;

  const chromaticBuckets = new Map<string, ColorBucket>();

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const pixel = y * width + x;
      const a = rgba[idx + 3];
      if (a < 64) continue;

      if (hasGlyphMask) {
        if (glyphMask[pixel] < 32) continue;
        maskedPixelCount++;
      }

      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const distFromBg = colorDistance(r, g, b, bgR, bgG, bgB);
      if (distFromBg >= (hasGlyphMask ? minContrast : bgTolerance)) {
        isFg[pixel] = 1;
      }
    }
  }

  if (!hasGlyphMask) {
    discardBorderConnectedComponents(isFg, rgba, width, height);
  }

  const marginX = Math.max(1, Math.floor(width * 0.12));
  const marginY = Math.max(1, Math.floor(height * 0.12));
  let whiteInnerCoreCount = 0;
  let darkInkInnerCoreCount = 0;
  let chromaticDistSum = 0;
  let whiteDistSum = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const pixel = y * width + x;
      if (!isFg[pixel]) continue;
      const idx = pixel * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const maxVal = Math.max(r, g, b);
      const minVal = Math.min(r, g, b);
      const chroma = maxVal - minVal;
      const saturation = maxVal > 0 ? chroma / maxVal : 0;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      totalFgCount++;
      foregroundAlphaSum += rgba[idx + 3];

      const isBorderTouch = x === 0 || x === width - 1 || y === 0 || y === height - 1;
      const isOuterMargin = x < marginX || x >= width - marginX || y < marginY || y >= height - marginY;
      const isInnerCore = !isOuterMargin;
      const bTouch = isBorderTouch ? 1 : 0;
      const oMargin = isOuterMargin ? 1 : 0;
      const iCore = isInnerCore ? 1 : 0;

      const nx = (x - width / 2) / Math.max(1, width / 2);
      const ny = (y - height / 2) / Math.max(1, height / 2);
      const distFromCenter = Math.sqrt(nx * nx + ny * ny);

      // Real manga colored text has high saturation (>= 40%) or high chroma (>= 70)
      // This strictly rejects pale skin tones, paper texture, and neutral shadows
      const isMangaColoredText = (saturation >= 0.38 && chroma >= 35) || chroma >= 70;

      if (isMangaColoredText) {
        chromaticCount++;
        chromaticDistSum += distFromCenter;
        chromaticSumX += x;
        chromaticSumY += y;
        chromaticMinX = Math.min(chromaticMinX, x);
        chromaticMaxX = Math.max(chromaticMaxX, x);
        chromaticMinY = Math.min(chromaticMinY, y);
        chromaticMaxY = Math.max(chromaticMaxY, y);

        const qr = Math.floor(r / 16) * 16 + 8;
        const qg = Math.floor(g / 16) * 16 + 8;
        const qb = Math.floor(b / 16) * 16 + 8;
        const key = `${qr},${qg},${qb}`;

        const centerWeight = distFromCenter <= 0.65 ? 2.5 : 1.0;

        const existing = chromaticBuckets.get(key);
        if (existing) {
          existing.r = (existing.r * existing.count + r) / (existing.count + 1);
          existing.g = (existing.g * existing.count + g) / (existing.count + 1);
          existing.b = (existing.b * existing.count + b) / (existing.count + 1);
          existing.chroma = Math.max(existing.chroma, chroma);
          existing.count++;
          existing.centerScore += centerWeight;
          existing.borderTouchCount = (existing.borderTouchCount ?? 0) + bTouch;
          existing.outerMarginCount = (existing.outerMarginCount ?? 0) + oMargin;
          existing.innerCoreCount = (existing.innerCoreCount ?? 0) + iCore;
          existing.sumX = (existing.sumX ?? 0) + x;
          existing.sumY = (existing.sumY ?? 0) + y;
          existing.minX = Math.min(existing.minX ?? x, x);
          existing.maxX = Math.max(existing.maxX ?? x, x);
          existing.minY = Math.min(existing.minY ?? y, y);
          existing.maxY = Math.max(existing.maxY ?? y, y);
        } else {
          chromaticBuckets.set(key, {
            r,
            g,
            b,
            chroma,
            count: 1,
            centerScore: centerWeight,
            borderTouchCount: bTouch,
            outerMarginCount: oMargin,
            innerCoreCount: iCore,
            sumX: x,
            sumY: y,
            minX: x,
            maxX: x,
            minY: y,
            maxY: y,
          });
        }
      } else if (lum >= 210) {
        whiteCount++;
        whiteDistSum += distFromCenter;
        if (isInnerCore) whiteInnerCoreCount++;
        whiteMinX = Math.min(whiteMinX, x);
        whiteMaxX = Math.max(whiteMaxX, x);
      } else if (lum <= 65) {
        darkInkCount++;
        if (isInnerCore) darkInkInnerCoreCount++;
        darkInkSumX += x;
        darkInkSumY += y;
        darkInkMinX = Math.min(darkInkMinX, x);
        darkInkMaxX = Math.max(darkInkMaxX, x);
      }
    }
  }

  const fgRatio = totalFgCount / totalPixels;
  const candidateRatio = hasGlyphMask
    ? totalFgCount / Math.max(1, maskedPixelCount)
    : fgRatio;
  if (totalFgCount < 4 || candidateRatio < 0.005) {
    return {
      fill: bgLum > 128 ? "#000000" : "#ffffff",
      outline: bgLum > 128 ? "#ffffff" : "#000000",
      outlineWidth: 1.0,
      opacity: 1.0,
      fillConfidence: 0.35,
      outlineConfidence: 0.35,
      confidenceBand: "low",
      source: "global",
      fallbackReason: "low-confidence",
      backgroundLuminance: Math.round(bgLum),
      backgroundColor: rgbToHex(bgR, bgG, bgB),
    };
  }

  const maskPurity = hasGlyphMask
    ? totalFgCount / Math.max(1, maskedPixelCount)
    : 1;
  const autoConfidence = hasGlyphMask
    ? clampConfidence(0.55 + Math.min(0.45, maskPurity))
    : 0.95;

  const sourceOpacity = clampConfidence(
    foregroundAlphaSum / Math.max(1, totalFgCount * 255),
  );

  const chromaticClusters = clusterBuckets(Array.from(chromaticBuckets.values()), 36);

  const archetypeProfile = tryDetectMangaTextArchetype(
    {
      width,
      height,
      totalPixels,
      hasGlyphMask,
      bgR,
      bgG,
      bgB,
      bgLum,
      bgLuminanceSamples,
      totalFgCount,
      chromaticCount,
      whiteCount,
      darkInkCount,
      whiteInnerCoreCount,
      darkInkInnerCoreCount,
      chromaticDistSum,
      whiteDistSum,
      chromaticSumX,
      chromaticSumY,
      chromaticMinX,
      chromaticMaxX,
      chromaticMinY,
      chromaticMaxY,
      darkInkSumX,
      darkInkSumY,
      darkInkMinX,
      darkInkMaxX,
      whiteMinX,
      whiteMaxX,
      autoConfidence,
      sourceOpacity,
      chromaticClusters,
    },
    finalizeRecoveredProfile,
  );
  if (archetypeProfile) {
    return archetypeProfile;
  }

  return extractDistanceTransformTextColors(
    {
      width,
      height,
      rgba,
      isFg,
      totalPixels,
      totalFgCount,
      marginX,
      marginY,
      hasGlyphMask,
      bgR,
      bgG,
      bgB,
      bgLum,
      bgLuminanceSamples,
      autoConfidence,
      sourceOpacity,
      chromaticClusters,
    },
    finalizeRecoveredProfile,
  );
}
