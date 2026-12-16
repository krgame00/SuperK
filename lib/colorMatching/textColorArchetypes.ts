import {
  clampConfidence,
  type TextShadowStyle,
  type TextStyleProfile,
} from "./types";
import {
  colorDistance,
  detectDirectionalGradient,
  estimateOutlineWidthRatio,
  finalizeColorProfile,
  rgbToHex,
  type ColorCluster,
} from "./colorClustering";

export type FinalizeRecoveredProfile = (
  ...args: Parameters<typeof finalizeColorProfile>
) => TextStyleProfile;

export interface ForegroundColorStats {
  width: number;
  height: number;
  totalPixels: number;
  hasGlyphMask: boolean;
  bgR: number;
  bgG: number;
  bgB: number;
  bgLum: number;
  bgLuminanceSamples: number[];
  totalFgCount: number;
  chromaticCount: number;
  whiteCount: number;
  darkInkCount: number;
  whiteInnerCoreCount: number;
  darkInkInnerCoreCount: number;
  chromaticDistSum: number;
  whiteDistSum: number;
  chromaticSumX: number;
  chromaticSumY: number;
  chromaticMinX: number;
  chromaticMaxX: number;
  chromaticMinY: number;
  chromaticMaxY: number;
  darkInkSumX: number;
  darkInkSumY: number;
  darkInkMinX: number;
  darkInkMaxX: number;
  whiteMinX: number;
  whiteMaxX: number;
  autoConfidence: number;
  sourceOpacity: number;
  chromaticClusters: ColorCluster[];
}

export function tryDetectMangaTextArchetype(
  stats: ForegroundColorStats,
  finalizeRecoveredProfile: FinalizeRecoveredProfile,
): TextStyleProfile | null {
  const {
    width,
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
  } = stats;

  // 3. Manga archetype detection, preserving source outline presence instead of
  // inventing a readability stroke.
  const sortedChromatic = [...chromaticClusters].sort(
    (a, b) => b.count * (1 + b.chroma / 80) - a.count * (1 + a.chroma / 80),
  );
  let topChromatic: ColorCluster | undefined = sortedChromatic[0];

  // Evidence Gate on Chromatic Candidate:
  // Reject candidate if it is contaminated by surrounding artwork / floor / trim
  if (topChromatic && !hasGlyphMask) {
    const touchCount = topChromatic.borderTouchCount ?? 0;
    const outerCount = topChromatic.outerMarginCount ?? 0;
    const innerCount = topChromatic.innerCoreCount ?? 0;
    const borderRatio = touchCount / Math.max(1, topChromatic.count);
    const outerRatio = outerCount / Math.max(1, topChromatic.count);
    const cropAreaRatio = topChromatic.count / totalPixels;

    const hasCentralTextAlternative = whiteInnerCoreCount >= 4 || darkInkInnerCoreCount >= 4;
    const chromSpanX = (topChromatic.maxX ?? width) - (topChromatic.minX ?? 0);
    const textSpanX = Math.max(whiteMaxX - whiteMinX, darkInkMaxX - darkInkMinX);
    const isSpanningArtwork =
      hasCentralTextAlternative && chromSpanX > textSpanX + Math.max(10, width * 0.20);

    const isBorderContaminated =
      (touchCount >= 2 || borderRatio > 0.08 || outerRatio > 0.35) &&
      (hasCentralTextAlternative || innerCount < 4);

    const isCropDominancePlane =
      cropAreaRatio > 0.50 ||
      (cropAreaRatio > 0.30 &&
        (touchCount > 0 || outerRatio > 0.20 || isSpanningArtwork));

    const distToBg = colorDistance(topChromatic.r, topChromatic.g, topChromatic.b, bgR, bgG, bgB);
    const resemblesBackground = distToBg < 32;

    if (isBorderContaminated || isCropDominancePlane || resemblesBackground || isSpanningArtwork) {
      topChromatic = undefined;
    }
  }

  const chromaticPurity = topChromatic ? topChromatic.count / Math.max(1, chromaticCount) : 0;
  const isChaoticChromatic =
    !hasGlyphMask &&
    ((chromaticClusters.length > 8 && chromaticPurity < 0.25) ||
      (topChromatic ? topChromatic.count < 6 : true));

  const hasStrongChromatic = Boolean(
    topChromatic &&
      !isChaoticChromatic &&
      topChromatic.count >= Math.max(6, totalFgCount * 0.025) &&
      (hasGlyphMask || chromaticPurity >= 0.20),
  );

  if (hasStrongChromatic && topChromatic) {
    const chromHex = rgbToHex(topChromatic.r, topChromatic.g, topChromatic.b);
    const fillGradient = detectDirectionalGradient(chromaticClusters, chromaticCount);

    const meanChromaticDist = chromaticDistSum / Math.max(1, chromaticCount);
    const meanWhiteDist = whiteDistSum / Math.max(1, whiteCount);

    // White core + vivid chromatic contour is strong evidence of a real outline/glow.
    // Distinguish white fill + colored glow/stroke vs colored fill + white outline:
    // White is the core only if white is physically closer to the center than chromatic:
    const isChromaticContour =
      whiteCount >= Math.max(8, totalFgCount * 0.08) &&
      meanWhiteDist < meanChromaticDist * 0.90 &&
      (hasGlyphMask || chromaticCount <= whiteCount * 2.2);

    if (isChromaticContour) {
      const outlineRatio = estimateOutlineWidthRatio(whiteCount, chromaticCount);
      const isDiffuseGlow = outlineRatio >= 0.08 && chromaticCount >= 8;
      const glowEffect: TextShadowStyle | undefined = isDiffuseGlow
        ? {
            color: chromHex,
            opacity: 0.85,
            blurRatio: Math.max(0.15, Math.min(0.35, outlineRatio * 1.5)),
            offsetXRatio: 0,
            offsetYRatio: 0,
          }
        : undefined;

      return finalizeRecoveredProfile(
        {
          fill: "#ffffff",
          outline: chromHex,
          hasOutline: true,
          outlineWidthRatio: outlineRatio,
          outlineWidth: 1.0,
          opacity: sourceOpacity,
          outlineConfidence: autoConfidence,
          glow: glowEffect,
          fillGradient,
          evidenceState: "admitted",
          backgroundLuminance: Math.round(bgLum),
          backgroundLuminanceSamples: bgLuminanceSamples.length > 0 ? bgLuminanceSamples : undefined,
          backgroundColor: rgbToHex(bgR, bgG, bgB),
        },
        autoConfidence,
        (whiteCount + chromaticCount) / Math.max(1, totalFgCount),
      );
    }

    // Bidirectional candidate colors; finalization verifies local contour support.
    const hasDarkOutline = darkInkCount >= Math.max(4, totalFgCount * 0.03);
    const hasLightOutline =
      whiteCount >= Math.max(4, totalFgCount * 0.03) &&
      (chromaticCount === 0 || meanChromaticDist <= meanWhiteDist * 1.15);
    let shadowEffect: TextShadowStyle | undefined;
    let isDropShadow = false;

    if (hasDarkOutline && chromaticCount > 0 && darkInkCount > 0) {
      const chromMeanX = chromaticSumX / chromaticCount;
      const chromMeanY = chromaticSumY / chromaticCount;
      const darkMeanX = darkInkSumX / darkInkCount;
      const darkMeanY = darkInkSumY / darkInkCount;

      const spanW = Math.max(1, chromaticMaxX - chromaticMinX);
      const spanH = Math.max(1, chromaticMaxY - chromaticMinY);

      const offsetX = (darkMeanX - chromMeanX) / spanW;
      const offsetY = (darkMeanY - chromMeanY) / spanH;
      const offsetDist = Math.hypot(offsetX, offsetY);

      if (offsetDist >= 0.10) {
        isDropShadow = true;
        shadowEffect = {
          color: "#1e1e1e",
          opacity: 0.85,
          blurRatio: 0.15,
          offsetXRatio: Math.max(0.04, Math.min(0.40, Math.round(offsetX * 100) / 100)),
          offsetYRatio: Math.max(0.04, Math.min(0.40, Math.round(offsetY * 100) / 100)),
        };
      }
    }

    let outlineColor = "#ffffff";
    let outlineRatio = 0.13;
    let outlineCount = 0;

    const chromLum = 0.299 * topChromatic.r + 0.587 * topChromatic.g + 0.114 * topChromatic.b;

    if (hasLightOutline && (!hasDarkOutline || whiteCount >= darkInkCount)) {
      outlineColor = "#ffffff";
      outlineCount = whiteCount;
      outlineRatio = Math.max(0.12, estimateOutlineWidthRatio(chromaticCount, whiteCount));
    } else if (hasDarkOutline && !isDropShadow && (!hasLightOutline || darkInkCount > whiteCount)) {
      outlineColor = "#0a0a0a";
      outlineCount = darkInkCount;
      outlineRatio = Math.max(0.12, estimateOutlineWidthRatio(chromaticCount, darkInkCount));
    } else {
      // A contrast color is only a candidate, not proof of a source stroke.
      if (bgLum < 140) {
        outlineColor = "#ffffff";
      } else {
        outlineColor = chromLum > 140 ? "#000000" : "#ffffff";
      }
      outlineRatio = 0.13;
    }

    return finalizeRecoveredProfile(
      {
        fill: chromHex,
        outline: outlineColor,
        sourceAccentColor: chromHex,
        hasOutline: true,
        outlineWidthRatio: outlineRatio,
        outlineWidth: 1.0,
        opacity: sourceOpacity,
        outlineConfidence: clampConfidence(autoConfidence - 0.05),
        fillGradient,
        shadow: shadowEffect,
        evidenceState: "admitted",
        backgroundLuminance: Math.round(bgLum),
        backgroundLuminanceSamples: bgLuminanceSamples.length > 0 ? bgLuminanceSamples : undefined,
        backgroundColor: rgbToHex(bgR, bgG, bgB),
      },
      autoConfidence,
      (chromaticCount + outlineCount) / Math.max(1, totalFgCount),
    );
  }

  // 4. Speech Bubble Container vs. Text Ink Discrimination & High-contrast Dialogue
  // Text glyphs consist of thin strokes that occupy a fraction of the crop (usually < 20%).
  // A large uniform mass (e.g. whiteCount / totalPixels >= 0.20 or darkInkCount / totalPixels >= 0.20)
  // represents a speech bubble container, NOT text glyph ink.
  const whiteCropRatio = whiteCount / totalPixels;
  const darkCropRatio = darkInkCount / totalPixels;

  // Case A: White speech bubble on dark/colored panel artwork.
  // The perimeter may be dark artwork (bgLum <= 110), but the large white area is a speech bubble container.
  // The text inside a white speech bubble must be dark (#000000) to remain readable.
  if (whiteCropRatio >= 0.20) {
    const hasDarkText = darkInkCount >= 4 || darkInkInnerCoreCount >= 2;
    const isGenuineWhiteBalloon = whiteCropRatio >= 0.38 || bgLum >= 165;
    return finalizeRecoveredProfile(
      {
        fill: "#000000",
        outline: "#ffffff",
        hasOutline: true,
        outlineWidthRatio: isGenuineWhiteBalloon ? 0.13 : 0.22,
        outlineWidth: 1.0,
        opacity: sourceOpacity,
        outlineConfidence: autoConfidence,
        evidenceState: hasDarkText ? "admitted" : "rejected",
        fallbackReason: hasDarkText ? undefined : "insufficient-evidence",
        backgroundLuminance: isGenuineWhiteBalloon ? 255 : Math.round(bgLum),
        backgroundLuminanceSamples: isGenuineWhiteBalloon
          ? undefined
          : bgLuminanceSamples.length > 0
            ? bgLuminanceSamples
            : undefined,
        backgroundColor: isGenuineWhiteBalloon ? "#ffffff" : rgbToHex(bgR, bgG, bgB),
      },
      hasDarkText ? autoConfidence : 0.45,
      hasDarkText ? Math.max(0.7, darkInkCount / Math.max(1, totalFgCount)) : 0.40,
    );
  }

  // Case B: Inverted Black speech bubble containing white dialogue text.
  if (darkCropRatio >= 0.20 && (whiteCount >= 4 || whiteInnerCoreCount >= 2)) {
    return finalizeRecoveredProfile(
      {
        fill: "#ffffff",
        outline: "#000000",
        hasOutline: true,
        outlineWidthRatio: 0.13,
        outlineWidth: 1.0,
        opacity: sourceOpacity,
        outlineConfidence: autoConfidence,
        evidenceState: "admitted",
        backgroundLuminance: 0,
        backgroundColor: "#000000",
      },
      autoConfidence,
      Math.max(0.7, whiteCount / Math.max(1, totalFgCount)),
    );
  }

  // Case C: Standard black dialogue text on light/white background.
  const isDominantDarkInk =
    darkInkCount >= Math.max(6, totalFgCount * 0.15) && darkInkCount >= chromaticCount;

  if (
    bgLum >= 130 &&
    (isDominantDarkInk ||
      (darkInkInnerCoreCount >= 6 && darkInkCount > whiteCount && darkInkCount >= chromaticCount))
  ) {
    const contrast = colorDistance(0, 0, 0, bgR, bgG, bgB);
    if (contrast >= 40) {
      return finalizeRecoveredProfile(
        {
          fill: "#000000",
          outline: "#ffffff",
          hasOutline: true,
          outlineWidthRatio: 0.13,
          outlineWidth: 1.0,
          opacity: sourceOpacity,
          outlineConfidence: autoConfidence,
          evidenceState: "admitted",
          backgroundLuminance: Math.round(bgLum),
          backgroundLuminanceSamples: bgLuminanceSamples.length > 0 ? bgLuminanceSamples : undefined,
          backgroundColor: rgbToHex(bgR, bgG, bgB),
        },
        autoConfidence,
        darkInkCount / Math.max(1, totalFgCount),
      );
    }
  }

  // Case D: White text floating on dark artwork without outline.
  // Must NOT be a speech bubble container (whiteCropRatio < 0.25).
  const isDominantWhiteInk =
    whiteCropRatio < 0.25 &&
    whiteCount >= Math.max(6, totalFgCount * 0.15) &&
    whiteCount >= chromaticCount;

  if (
    bgLum <= 110 &&
    whiteCropRatio < 0.25 &&
    (isDominantWhiteInk ||
      (whiteInnerCoreCount >= 6 && whiteCount >= darkInkCount && whiteCount >= chromaticCount))
  ) {
    const contrast = colorDistance(255, 255, 255, bgR, bgG, bgB);
    if (contrast >= 40) {
      return finalizeRecoveredProfile(
        {
          fill: "#ffffff",
          outline: "#000000",
          hasOutline: true,
          outlineWidthRatio: 0.13,
          outlineWidth: 1.0,
          opacity: sourceOpacity,
          outlineConfidence: autoConfidence,
          evidenceState: "admitted",
          backgroundLuminance: Math.round(bgLum),
          backgroundLuminanceSamples: bgLuminanceSamples.length > 0 ? bgLuminanceSamples : undefined,
          backgroundColor: rgbToHex(bgR, bgG, bgB),
        },
        autoConfidence,
        whiteCount / Math.max(1, totalFgCount),
      );
    }
  }

  return null;
}
