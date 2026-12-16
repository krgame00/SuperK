import {
  clampConfidence,
  type EvidenceAdmissionState,
  type StyleFallbackReason,
  type TextStyleProfile,
} from "./types";
import {
  clusterBuckets,
  colorDistance,
  estimateOutlineWidthRatio,
  rgbToHex,
  type ColorBucket,
  type ColorCluster,
} from "./colorClustering";
import type { FinalizeRecoveredProfile } from "./textColorArchetypes";

export interface DistanceTransformColorInput {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  isFg: Uint8Array;
  totalPixels: number;
  totalFgCount: number;
  marginX: number;
  marginY: number;
  hasGlyphMask: boolean;
  bgR: number;
  bgG: number;
  bgB: number;
  bgLum: number;
  bgLuminanceSamples: number[];
  autoConfidence: number;
  sourceOpacity: number;
  chromaticClusters: ColorCluster[];
}

export function extractDistanceTransformTextColors(
  input: DistanceTransformColorInput,
  finalizeRecoveredProfile: FinalizeRecoveredProfile,
): TextStyleProfile {
  const {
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
  } = input;

  // 5. Multi-pass Distance Transform Core / Contour Extraction
  const dist = new Int32Array(totalPixels);
  const queue: number[] = [];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (!isFg[p] || x === 0 || x === width - 1 || y === 0 || y === height - 1) {
        dist[p] = 0;
      } else {
        dist[p] = -1; // Unvisited foreground
      }
    }
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (dist[p] === 0) {
        if (x > 0 && dist[p - 1] === -1) { dist[p - 1] = 1; queue.push(p - 1); }
        if (x < width - 1 && dist[p + 1] === -1) { dist[p + 1] = 1; queue.push(p + 1); }
        if (y > 0 && dist[p - width] === -1) { dist[p - width] = 1; queue.push(p - width); }
        if (y < height - 1 && dist[p + width] === -1) { dist[p + width] = 1; queue.push(p + width); }
      }
    }
  }

  let head = 0;
  let maxDist = 1;

  while (head < queue.length) {
    const p = queue[head++];
    const d = dist[p];
    if (d > maxDist) maxDist = d;

    const x = p % width;
    const y = Math.floor(p / width);

    if (x > 0 && dist[p - 1] === -1) { dist[p - 1] = d + 1; queue.push(p - 1); }
    if (x < width - 1 && dist[p + 1] === -1) { dist[p + 1] = d + 1; queue.push(p + 1); }
    if (y > 0 && dist[p - width] === -1) { dist[p - width] = d + 1; queue.push(p - width); }
    if (y < height - 1 && dist[p + width] === -1) { dist[p + width] = d + 1; queue.push(p + width); }
  }

  const coreThreshold = maxDist <= 2 ? 1 : Math.max(2, Math.floor(maxDist * 0.45));
  const coreBuckets = new Map<string, ColorBucket>();
  const outlineBuckets = new Map<string, ColorBucket>();

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (!isFg[p]) continue;

      const idx = p * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);

      const qr = Math.floor(r / 16) * 16 + 8;
      const qg = Math.floor(g / 16) * 16 + 8;
      const qb = Math.floor(b / 16) * 16 + 8;
      const key = `${qr},${qg},${qb}`;

      const nx = (x - width / 2) / Math.max(1, width / 2);
      const ny = (y - height / 2) / Math.max(1, height / 2);
      const distFromCenter = Math.sqrt(nx * nx + ny * ny);
      const centerWeight = distFromCenter <= 0.65 ? 2.5 : 1.0;

      if (dist[p] >= coreThreshold) {
        const existing = coreBuckets.get(key);
        if (existing) {
          existing.r = (existing.r * existing.count + r) / (existing.count + 1);
          existing.g = (existing.g * existing.count + g) / (existing.count + 1);
          existing.b = (existing.b * existing.count + b) / (existing.count + 1);
          existing.chroma = Math.max(existing.chroma, chroma);
          existing.count++;
          existing.centerScore += centerWeight * (1 + dist[p] * 0.5);
          existing.minX = Math.min(existing.minX ?? x, x);
          existing.maxX = Math.max(existing.maxX ?? x, x);
          existing.minY = Math.min(existing.minY ?? y, y);
          existing.maxY = Math.max(existing.maxY ?? y, y);
        } else {
          coreBuckets.set(key, {
            r,
            g,
            b,
            chroma,
            count: 1,
            centerScore: centerWeight * (1 + dist[p] * 0.5),
            minX: x,
            maxX: x,
            minY: y,
            maxY: y,
          });
        }
      } else {
        const isBorderTouch = x === 0 || x === width - 1 || y === 0 || y === height - 1;
        const isOuterMargin = x < marginX || x >= width - marginX || y < marginY || y >= height - marginY;
        const isInnerCore = !isOuterMargin;

        const existing = outlineBuckets.get(key);
        if (existing) {
          existing.r = (existing.r * existing.count + r) / (existing.count + 1);
          existing.g = (existing.g * existing.count + g) / (existing.count + 1);
          existing.b = (existing.b * existing.count + b) / (existing.count + 1);
          existing.chroma = Math.max(existing.chroma, chroma);
          existing.count++;
          existing.centerScore += centerWeight;
          if (isBorderTouch) existing.borderTouchCount = (existing.borderTouchCount ?? 0) + 1;
          if (isOuterMargin) existing.outerMarginCount = (existing.outerMarginCount ?? 0) + 1;
          if (isInnerCore) existing.innerCoreCount = (existing.innerCoreCount ?? 0) + 1;
          existing.minX = Math.min(existing.minX ?? x, x);
          existing.maxX = Math.max(existing.maxX ?? x, x);
          existing.minY = Math.min(existing.minY ?? y, y);
          existing.maxY = Math.max(existing.maxY ?? y, y);
        } else {
          outlineBuckets.set(key, {
            r,
            g,
            b,
            chroma,
            count: 1,
            centerScore: centerWeight,
            borderTouchCount: isBorderTouch ? 1 : 0,
            outerMarginCount: isOuterMargin ? 1 : 0,
            innerCoreCount: isInnerCore ? 1 : 0,
            minX: x,
            maxX: x,
            minY: y,
            maxY: y,
          });
        }
      }
    }
  }

  const coreClusters = clusterBuckets(Array.from(coreBuckets.values()), 36);
  const outlineClusters = clusterBuckets(Array.from(outlineBuckets.values()), 36);

  // Collect rejected background artwork colors identified in earlier stages
  const rejectedBgColors: Array<{ r: number; g: number; b: number }> = [];
  for (const c of chromaticClusters) {
    const cropRatio = c.count / totalPixels;
    const outerRatio = (c.outerMarginCount ?? 0) / Math.max(1, c.count);
    const spanX = (c.maxX ?? width) - (c.minX ?? 0);
    if (
      cropRatio > 0.35 ||
      ((c.borderTouchCount ?? 0) >= 2 && outerRatio > 0.15) ||
      (spanX > width * 0.70 && outerRatio > 0.10)
    ) {
      rejectedBgColors.push({ r: c.r, g: c.g, b: c.b });
    }
  }

  // If no glyph mask, reject background planes from being selected as the text core
  const validCoreClusters = coreClusters.filter((c) => {
    if (hasGlyphMask) return true;
    const outerRatio = (c.outerMarginCount ?? 0) / Math.max(1, c.count);
    const cropRatio = c.count / totalPixels;
    const spanX = (c.maxX ?? width) - (c.minX ?? 0);

    const isBackgroundPlane =
      cropRatio > 0.30 ||
      spanX > width * 0.65 ||
      ((c.borderTouchCount ?? 0) >= 2 && outerRatio > 0.15) ||
      rejectedBgColors.some((bg) => colorDistance(c.r, c.g, c.b, bg.r, bg.g, bg.b) < 35);

    return !isBackgroundPlane;
  });

  const candidateCoreClusters = validCoreClusters.length > 0 ? validCoreClusters : coreClusters;
  const sortedCore = candidateCoreClusters.sort((a, b) => b.centerScore - a.centerScore);
  const topCore = sortedCore[0] ?? { r: 0, g: 0, b: 0, chroma: 0, count: 0, centerScore: 0 };

  const fillR = topCore.r;
  const fillG = topCore.g;
  const fillB = topCore.b;
  const fillHex = rgbToHex(fillR, fillG, fillB);

  // Reject muddy skin tone outlines and artwork/floor outer contamination
  const candidateOutlines = outlineClusters
    .filter((c) => {
      const distToFill = colorDistance(c.r, c.g, c.b, fillR, fillG, fillB);
      const distToBg = colorDistance(c.r, c.g, c.b, bgR, bgG, bgB);
      const isMuddySkin = c.chroma < 26 && c.r > 120 && c.g > 80 && c.b > 70;

      // If no glyph mask, reject artwork outlines that touch borders, are outer-margin dominated,
      // or span far beyond the text core into the surrounding background
      if (!hasGlyphMask) {
        const touchCount = c.borderTouchCount ?? 0;
        const outerCount = c.outerMarginCount ?? 0;
        const outerRatio = outerCount / Math.max(1, c.count);
        const coreSpanX = (topCore.maxX ?? width) - (topCore.minX ?? 0);
        const outlineSpanX = (c.maxX ?? width) - (c.minX ?? 0);
        const isSpanningArtwork = outlineSpanX > coreSpanX + Math.max(10, width * 0.20);

        const isArtworkContamination =
          touchCount >= 2 ||
          outerRatio > 0.35 ||
          isSpanningArtwork ||
          (c.count > topCore.count * 1.5 && outerCount > 0);
        if (isArtworkContamination) return false;
      }

      return distToFill >= 40 && distToBg >= 25 && !isMuddySkin && c.count >= Math.max(2, totalFgCount * 0.03);
    })
    .sort((a, b) => {
      if (b.chroma >= 25 && a.chroma < 25) return 1;
      if (a.chroma >= 25 && b.chroma < 25) return -1;
      return b.centerScore - a.centerScore;
    });

  const hasDetectedOutline = candidateOutlines.length > 0;
  let outlineHex = fillHex;
  let outlineConfidence = 0.85;
  let outlineWidth = 1.0;
  let outlineWidthRatio = 0.13;

  if (hasDetectedOutline) {
    const topOutline = candidateOutlines[0];
    outlineHex = rgbToHex(topOutline.r, topOutline.g, topOutline.b);
    outlineConfidence = 0.92;
    outlineWidth = 1.0;
    outlineWidthRatio = Math.max(0.12, estimateOutlineWidthRatio(topCore.count, topOutline.count));
  } else {
    // Propose a contrast color; finalization can report zero source stroke.
    const fillLum = 0.299 * fillR + 0.587 * fillG + 0.114 * fillB;
    if (bgLum < 140) {
      outlineHex = "#ffffff";
    } else {
      outlineHex = fillLum > 140 ? "#000000" : "#ffffff";
    }
  }
  const hasOutline = true;

  const contrastFromBg = colorDistance(fillR, fillG, fillB, bgR, bgG, bgB);
  let fillConfidence = 0.70 + Math.min(0.25, (contrastFromBg / 441.67) * 0.35);
  if (topCore.count < 5 || maxDist < 2) {
    fillConfidence = Math.min(fillConfidence, 0.55);
  }

  const totalCoreCount = Math.max(1, sortedCore.reduce((sum, c) => sum + c.count, 0));
  const corePurity = topCore.count / totalCoreCount;
  fillConfidence = Math.min(fillConfidence, autoConfidence);
  outlineConfidence = Math.min(outlineConfidence, autoConfidence);

  // Evidence Gate evaluation
  let evidenceState: EvidenceAdmissionState = "unverified";
  let fallbackReason: StyleFallbackReason | undefined = undefined;

  if (hasGlyphMask) {
    // Precise glyph mask provides authoritative ground truth
    evidenceState = "admitted";
  } else {
    // Without glyph mask, require trustworthy local text evidence:
    // 1. Extreme background chaos / high fragmentation / low core purity -> reject
    const isChaotic =
      corePurity < 0.25 ||
      (sortedCore.length > 8 && corePurity < 0.35) ||
      topCore.count < 4 ||
      maxDist < 2;
    // 2. Candidate resembles background without strong contrasting outline -> reject
    const isBgResemblance = contrastFromBg < 35 && (!hasDetectedOutline || outlineConfidence < 0.80);

    if (isChaotic) {
      evidenceState = "rejected";
      fallbackReason = "insufficient-evidence";
      fillConfidence = Math.min(fillConfidence, 0.45);
    } else if (isBgResemblance) {
      evidenceState = "rejected";
      fallbackReason = "background-contamination";
      fillConfidence = Math.min(fillConfidence, 0.45);
    } else if (fillConfidence >= 0.80 && contrastFromBg >= 35) {
      evidenceState = "admitted";
    }
  }

  return finalizeRecoveredProfile(
    {
      fill: fillHex,
      outline: outlineHex,
      hasOutline,
      outlineWidthRatio,
      outlineWidth,
      opacity: sourceOpacity,
      outlineConfidence: clampConfidence(outlineConfidence),
      evidenceState,
      fallbackReason,
      backgroundLuminance: Math.round(bgLum),
      backgroundLuminanceSamples: bgLuminanceSamples.length > 0 ? bgLuminanceSamples : undefined,
      backgroundColor: rgbToHex(bgR, bgG, bgB),
    },
    fillConfidence,
    Math.min(corePurity, contrastFromBg / 120),
  );
}
