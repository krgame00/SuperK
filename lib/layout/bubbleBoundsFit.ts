import {
  formatStructuredMangaText,
  isStructuredMangaList,
} from "../textBoxWidthLayout";
import type { TranslatedBubble, OverlayAdjustment } from "../overlay/overlayTypes";
import { fitTextForBubble, layoutBubbleAtFixedFont } from "../overlay/bubbleTextFit";
import {
  AUTO_OPTIMIZE_VERSION,
  getBubbleGeometry,
  isCorruptedAutoAdjustment,
  type AutoOrganizeOptions,
} from "./bubbleGeometry";

/**
 * Fits translated text with a Readability-First + Proportional-Shape policy:
 * - Preserves vertical balloon silhouettes (`bh > bw`) on tall vertical speech balloons
 *   instead of turning them into wide horizontal boxes across character artwork.
 * - Expands tight OCR boxes into the balloon margin (or beyond when standalone) so
 *   fonts stay readable and consistent across the page.
 */
export function fitBubbleTextWithinBounds(
  bubble: TranslatedBubble,
  iw: number,
  ih: number,
  options?: AutoOrganizeOptions,
): TranslatedBubble {
  const text = (bubble.t || bubble.translated || "").trim();
  if (!text) return bubble;
  if (bubble.layoutAdjustment?.userModified && !options?.overrideUserModified) return bubble;

  // Always derive from canonical raw box when forceRealign is requested, when
  // previous adjustment was auto-generated, or when previous adjustment was corrupted.
  const ignorePrevAdjustment = Boolean(
    options?.forceRealign ||
    options?.overrideUserModified ||
    bubble.layoutAdjustment?.isAutoOptimized ||
    isCorruptedAutoAdjustment(bubble, iw, ih),
  );
  const geom = getBubbleGeometry(
    options?.overrideUserModified && bubble.layoutAdjustment?.userModified
      ? { ...bubble, layoutAdjustment: { ...bubble.layoutAdjustment, userModified: false } }
      : bubble,
    iw,
    ih,
    ignorePrevAdjustment,
  );
  const fontFamily = options?.fontFamily || "Itim, sans-serif";
  const locale = options?.locale || "th";
  const globalMult = options?.fontSizeMultiplier || 1.0;
  const bubbleMult = typeof bubble.fontSizeMultiplier === "number" ? bubble.fontSizeMultiplier : 1.0;
  const multiplier = globalMult * bubbleMult;
  const isStructured = isStructuredMangaList(text);
  const effectiveText = isStructured ? formatStructuredMangaText(text) : text;
  const preserveOrigPos = options?.preserveOriginalPosition === true;
  const constrainToOriginal = options?.constrainToOriginalBox === true || preserveOrigPos;
  const hasCloseNeighbors =
    options?.maxAllowedWidth !== undefined || options?.maxAllowedHeight !== undefined;

  const minFs = options?.minFontSize ?? (
    constrainToOriginal || isStructured
      ? Math.max(13, Math.round(iw * 0.0115))
      : hasCloseNeighbors
        ? Math.max(16, Math.round(iw * 0.014))
        : Math.max(18, Math.round(iw * 0.016))
  );
  const preferredReadableFs = options?.minFontSize ?? (
    constrainToOriginal
      ? Math.max(16, Math.round(iw * 0.0145))
      : isStructured
        ? Math.max(17, Math.round(iw * 0.015))
        : hasCloseNeighbors
          ? Math.max(19, Math.round(iw * 0.0165))
          : Math.max(23, Math.round(iw * 0.0195))
  );
  const isOval = !bubble.isInvalidBox && !isStructured && bubble.styleCategory !== "narration";

  const origAspectRatio = geom.width / Math.max(1, geom.height);
  const isTallVerticalBalloon =
    !bubble.isInvalidBox &&
    !isStructured &&
    origAspectRatio < 0.72 &&
    geom.width >= iw * 0.095 &&
    geom.height >= ih * 0.12;

  const defaultMaxW = Math.max(
    geom.width,
    isTallVerticalBalloon
      ? Math.round(geom.width * (options?.maxEnlargeRatio ? Math.min(1.65, options.maxEnlargeRatio) : 1.42))
      : Math.round(iw * (constrainToOriginal ? 0.42 : 0.48)),
  );
  const maxAllowedW = Math.max(
    geom.width,
    options?.maxAllowedWidth !== undefined
      ? Math.min(options.maxAllowedWidth, defaultMaxW)
      : defaultMaxW,
  );
  const maxAllowedH = Math.max(
    geom.height,
    options?.maxAllowedHeight ?? Math.round(ih * (isStructured ? 0.92 : constrainToOriginal ? 0.85 : 0.48)),
  );

  // 1. Aspect ratio adaptation ONLY for genuinely narrow Japanese 1-column strips
  // (`geom.width < iw * 0.095` or `origAspectRatio < 0.42`), NOT wide enough vertical ovals!
  let curW = geom.width;
  let curH = geom.height;

  const isSkinnyStrip =
    !bubble.isInvalidBox &&
    !isTallVerticalBalloon &&
    (origAspectRatio < 0.45 || (origAspectRatio < 0.72 && geom.width < iw * 0.095));

  if (isSkinnyStrip) {
    const area = geom.width * geom.height;
    const desiredW = Math.max(
      geom.width,
      Math.min(
        iw * (constrainToOriginal ? 0.30 : 0.36),
        Math.round(geom.width * (constrainToOriginal ? 2.0 : 2.25)),
        Math.max(
          Math.round(geom.height * (constrainToOriginal ? 0.65 : 0.75)),
          Math.round(Math.sqrt(area * (constrainToOriginal ? 0.92 : 1.12))),
        ),
      ),
    );
    curW = Math.max(geom.width, Math.min(maxAllowedW, desiredW));
    curH = constrainToOriginal
      ? Math.max(Math.round(geom.height * 0.85), Math.min(geom.height, Math.round(area / Math.max(1, curW))))
      : Math.max(geom.height, Math.round(area / Math.max(1, curW)));
  }

  // 2. Initial fit attempt at preferredReadableFs
  let fit = fitTextForBubble(
    text,
    curW,
    curH,
    fontFamily,
    isOval,
    multiplier,
    preferredReadableFs,
    locale,
    false,
    bubble.scanlineRatios,
  );

  let finalWidth = curW;
  let finalHeight = curH;
  let targetFontSize = fit.fontSize;

  const nonSpaceChars = text.replace(/\s+/g, "").length;
  const isCrampedVerticalStack = (lines: string[], widthPx: number) =>
    !constrainToOriginal &&
    lines.length >= 5 &&
    widthPx < iw * 0.135 &&
    nonSpaceChars / Math.max(1, lines.length) < 6.2;

  // 3. Controlled expansion when text doesn't fit at preferredReadableFs or wraps into a cramped 1-word-per-line stack
  if (!fit.fits || (isCrampedVerticalStack(fit.lines, finalWidth) && finalWidth < maxAllowedW)) {
    if (constrainToOriginal) {
      const fallbackFit = fitTextForBubble(
        text,
        curW,
        curH,
        fontFamily,
        isOval,
        multiplier,
        minFs,
        locale,
        false,
        bubble.scanlineRatios,
      );
      if (fallbackFit.fits) {
        fit = fallbackFit;
        targetFontSize = fallbackFit.fontSize;
      } else {
        const maxEnlarge = options?.maxEnlargeRatio ?? 1.15;
        const enlargedW = Math.max(curW, Math.min(maxAllowedW, Math.round(curW * maxEnlarge)));
        const enlargedH = Math.max(curH, Math.min(maxAllowedH, Math.round(curH * maxEnlarge)));
        const enlargedFit = fitTextForBubble(
          text,
          enlargedW,
          enlargedH,
          fontFamily,
          isOval,
          multiplier,
          minFs,
          locale,
          false,
          bubble.scanlineRatios,
        );
        finalWidth = enlargedW;
        finalHeight = enlargedH;
        targetFontSize = enlargedFit.fontSize;
        fit = enlargedFit;
      }
    } else {
      const maxEnlarge = options?.maxEnlargeRatio ?? (hasCloseNeighbors ? 1.48 : 2.15);
      const steps = [1.18, 1.35, 1.55, 1.8, maxEnlarge].filter((s) => s <= maxEnlarge + 0.01);
      let foundReadableFit = false;

      for (const scale of steps) {
        const candW = Math.max(
          curW,
          Math.min(maxAllowedW, Math.round(iw * 0.45), Math.round(curW * scale)),
        );
        const candH = Math.max(
          curH,
          Math.min(maxAllowedH, Math.round(ih * 0.45), Math.round(curH * Math.min(1.85, scale))),
        );
        const candFit = fitTextForBubble(
          text,
          candW,
          candH,
          fontFamily,
          isOval,
          multiplier,
          preferredReadableFs,
          locale,
          false,
          bubble.scanlineRatios,
        );
        finalWidth = candW;
        finalHeight = candH;
        targetFontSize = candFit.fontSize;
        fit = candFit;
        if (candFit.fits && (!isCrampedVerticalStack(candFit.lines, candW) || candW >= maxAllowedW)) {
          foundReadableFit = true;
          break;
        }
      }

      if (!foundReadableFit) {
        const fallbackFit = fitTextForBubble(
          text,
          finalWidth,
          finalHeight,
          fontFamily,
          isOval,
          multiplier,
          minFs,
          locale,
          false,
          bubble.scanlineRatios,
        );
        targetFontSize = fallbackFit.fontSize;
        fit = fallbackFit;
      }
    }
  }

  // Cap overly huge fonts on normal sentences so oversized OCR boxes don't balloon to 40px+ billboard text
  if (!options?.minFontSize && text.length >= 6) {
    const maxDialogueFs = hasCloseNeighbors
      ? Math.max(20, Math.round(iw * 0.0172))
      : Math.max(24, Math.round(iw * 0.0195));
    if (targetFontSize > maxDialogueFs) {
      targetFontSize = maxDialogueFs;
    }
  }

  // 4. Synchronize height & font size with layoutBubbleAtFixedFont
  let fixedRenderLayout = layoutBubbleAtFixedFont(
    text,
    finalWidth,
    Math.max(8, Math.round(targetFontSize * multiplier)),
    fontFamily,
    isOval,
    25,
    ih,
    locale,
  );

  // When allowed to exceed original box, expand finalWidth / finalHeight within maxAllowedW/H before stepping down font
  if (!constrainToOriginal) {
    let expandGuard = 0;
    while (
      expandGuard < 6 &&
      (fixedRenderLayout.overflow ||
        fixedRenderLayout.requiredHeightPx > finalHeight ||
        isCrampedVerticalStack(fixedRenderLayout.lines, finalWidth)) &&
      (finalWidth < maxAllowedW || finalHeight < maxAllowedH)
    ) {
      expandGuard++;
      const prevW = finalWidth;
      const prevH = finalHeight;
      if (
        (fixedRenderLayout.overflow || isCrampedVerticalStack(fixedRenderLayout.lines, finalWidth)) &&
        finalWidth < maxAllowedW
      ) {
        finalWidth = Math.min(maxAllowedW, Math.max(finalWidth + 14, Math.round(finalWidth * 1.14)));
      }
      if (fixedRenderLayout.requiredHeightPx > finalHeight && finalHeight < maxAllowedH) {
        finalHeight = Math.min(maxAllowedH, Math.max(finalHeight + 14, fixedRenderLayout.requiredHeightPx));
      }
      if (finalWidth === prevW && finalHeight === prevH) break;
      fixedRenderLayout = layoutBubbleAtFixedFont(
        text,
        finalWidth,
        Math.max(8, Math.round(targetFontSize * multiplier)),
        fontFamily,
        isOval,
        25,
        ih,
        locale,
      );
    }
  }

  // Step down to minFs if still overflowing
  while (
    targetFontSize > minFs &&
    (fixedRenderLayout.overflow || fixedRenderLayout.requiredHeightPx > finalHeight)
  ) {
    targetFontSize -= 1;
    fixedRenderLayout = layoutBubbleAtFixedFont(
      text,
      finalWidth,
      Math.max(8, Math.round(targetFontSize * multiplier)),
      fontFamily,
      isOval,
      25,
      ih,
      locale,
    );
  }

  // If oval word-chord or vertical constraint still overflows at minFs, allow a slight width bump
  // up to the readable word floor (~8.2% page width) before stepping down below minFs
  if (!constrainToOriginal && (fixedRenderLayout.overflow || fixedRenderLayout.requiredHeightPx > finalHeight)) {
    const minWordW = Math.max(finalWidth, Math.round(iw * 0.082));
    if (minWordW > finalWidth) {
      finalWidth = minWordW;
      fixedRenderLayout = layoutBubbleAtFixedFont(
        text,
        finalWidth,
        Math.max(8, Math.round(targetFontSize * multiplier)),
        fontFamily,
        isOval,
        25,
        ih,
        locale,
      );
    }
  }

  while (
    targetFontSize > 8 &&
    (fixedRenderLayout.overflow || fixedRenderLayout.requiredHeightPx > finalHeight)
  ) {
    targetFontSize -= 1;
    fixedRenderLayout = layoutBubbleAtFixedFont(
      text,
      finalWidth,
      Math.max(8, Math.round(targetFontSize * multiplier)),
      fontFamily,
      isOval,
      25,
      ih,
      locale,
    );
  }

  if (preserveOrigPos || isStructured) {
    finalHeight = Math.min(
      ih,
      Math.max(geom.height, fixedRenderLayout.requiredHeightPx),
    );
  } else if (!fixedRenderLayout.overflow) {
    // Cap preserved height relative to requiredHeightPx so tall OCR boxes (e.g. 639px box for a 4-line bubble)
    // do not produce 450-710px empty frames.
    const maxComfortH = Math.max(
      fixedRenderLayout.requiredHeightPx,
      Math.round(fixedRenderLayout.requiredHeightPx * 1.25) + 12,
    );
    const minPreserveRatio = isTallVerticalBalloon ? 0.78 : 0.55;
    const preservedH = Math.min(
      maxComfortH,
      Math.round(geom.height * minPreserveRatio),
    );
    finalHeight = Math.max(
      fixedRenderLayout.requiredHeightPx,
      Math.min(finalHeight, preservedH),
    );
  } else if (fixedRenderLayout.requiredHeightPx > finalHeight) {
    finalHeight = Math.min(ih, fixedRenderLayout.requiredHeightPx);
  }

  // Ensure tall vertical balloons with multi-line dialogue (5+ lines) keep bh > bw
  // without inflating short 3-4 line bubbles into 450-639px empty frames.
  if (
    isTallVerticalBalloon &&
    finalHeight <= finalWidth &&
    fixedRenderLayout.lines.length >= 5
  ) {
    finalHeight = Math.min(
      maxAllowedH,
      Math.max(fixedRenderLayout.requiredHeightPx, finalWidth + 12),
    );
  }

  const cx = geom.x + geom.width / 2;
  const cy = geom.y + geom.height / 2;
  const bx = Math.max(
    0,
    Math.min(
      iw - finalWidth,
      preserveOrigPos || isStructured ? Math.round(geom.x) : Math.round(cx - finalWidth / 2),
    ),
  );
  const by = Math.max(
    0,
    Math.min(
      ih - finalHeight,
      preserveOrigPos || isStructured ? Math.round(geom.y) : Math.round(cy - finalHeight / 2),
    ),
  );

  const preservedStyle =
    bubble.layoutAdjustment?.styleProfile ??
    (bubble.styleProfile ? { ...bubble.styleProfile } : undefined);

  const updatedAdj: OverlayAdjustment = {
    bx,
    by,
    bw: finalWidth,
    bh: finalHeight,
    iw,
    ih,
    rotation: (() => {
      const rot = bubble.layoutAdjustment?.rotation ?? (bubble.rotation as number) ?? 0;
      if (!bubble.layoutAdjustment?.userModified && (Math.abs(Math.abs(rot) - 90) <= 20 || Math.abs(Math.abs(rot) - 270) <= 20)) {
        return 0;
      }
      return rot;
    })(),
    targetFontSize,
    fontSizeMultiplier: bubble.fontSizeMultiplier,
    ...(preservedStyle ? { styleProfile: preservedStyle } : {}),
    ...(!options?.overrideUserModified && bubble.layoutAdjustment?.manualMinHeightPx !== undefined
      ? { manualMinHeightPx: bubble.layoutAdjustment.manualMinHeightPx }
      : {}),
    isAutoOptimized: true,
    autoOptimizeVersion: AUTO_OPTIMIZE_VERSION,
  };

  const nextBubble: TranslatedBubble = {
    ...bubble,
    ...(isStructured && bubble.t ? { t: effectiveText } : {}),
    ...(isStructured && bubble.translated ? { translated: effectiveText } : {}),
    targetFontSize,
    layoutAdjustment: updatedAdj,
  };
  delete nextBubble.layoutSnapshot;
  return nextBubble;
}

/**
 * Re-verifies font size inside a collision-resolved bounding box WITHOUT expanding
 * bw/bh or moving bx/by, preserving zero-collision guarantees from Step 2.
 */
export function refitFontInResolvedBox(
  bubble: TranslatedBubble,
  iw: number,
  ih: number,
  options?: AutoOrganizeOptions,
): TranslatedBubble {
  const text = (bubble.t || bubble.translated || "").trim();
  if (!text || bubble.layoutAdjustment?.userModified || !bubble.layoutAdjustment) {
    return bubble;
  }

  const adj = bubble.layoutAdjustment;
  const fontFamily = options?.fontFamily || "Itim, sans-serif";
  const locale = options?.locale || "th";
  const globalMult = options?.fontSizeMultiplier || 1.0;
  const bubbleMult = typeof bubble.fontSizeMultiplier === "number" ? bubble.fontSizeMultiplier : 1.0;
  const multiplier = globalMult * bubbleMult;
  const minFs = options?.minFontSize ?? Math.max(15, Math.round(iw * 0.0135));
  const isStructured = isStructuredMangaList(text);
  const isOval = !bubble.isInvalidBox && !isStructured && bubble.styleCategory !== "narration";

  let targetFontSize = bubble.targetFontSize;
  if (typeof targetFontSize !== "number" || targetFontSize <= 0) {
    const fit = fitTextForBubble(
      text,
      adj.bw,
      adj.bh,
      fontFamily,
      isOval,
      multiplier,
      minFs,
      locale,
      false,
      bubble.scanlineRatios,
    );
    targetFontSize = fit.fontSize;
  }

  let fixedRenderLayout = layoutBubbleAtFixedFont(
    text,
    adj.bw,
    Math.max(8, Math.round(targetFontSize * multiplier)),
    fontFamily,
    isOval,
    25,
    ih,
    locale,
    false,
    bubble.scanlineRatios,
  );
  while (
    targetFontSize > 8 &&
    (fixedRenderLayout.overflow || fixedRenderLayout.requiredHeightPx > adj.bh)
  ) {
    targetFontSize -= 1;
    fixedRenderLayout = layoutBubbleAtFixedFont(
      text,
      adj.bw,
      Math.max(8, Math.round(targetFontSize * multiplier)),
      fontFamily,
      isOval,
      25,
      ih,
      locale,
      false,
      bubble.scanlineRatios,
    );
  }

  let resolvedBh = adj.bh;
  let resolvedBy = adj.by;
  if (!isStructured && !options?.preserveOriginalPosition && !fixedRenderLayout.overflow && typeof adj.manualMinHeightPx !== "number") {
    const maxComfortH = Math.max(
      fixedRenderLayout.requiredHeightPx,
      Math.round(fixedRenderLayout.requiredHeightPx * 1.35) + 16,
      resolvedBh <= adj.bw + 16 ? resolvedBh : 0,
    );
    if (resolvedBh > maxComfortH) {
      const cy = resolvedBy + resolvedBh / 2;
      resolvedBh = maxComfortH;
      resolvedBy = Math.max(0, Math.min(ih - resolvedBh, Math.round(cy - resolvedBh / 2)));
    }
  }

  const preservedStyle =
    adj.styleProfile ?? (bubble.styleProfile ? { ...bubble.styleProfile } : undefined);

  const nextBubble: TranslatedBubble = {
    ...bubble,
    targetFontSize,
    layoutAdjustment: {
      ...adj,
      by: resolvedBy,
      bh: resolvedBh,
      ...(preservedStyle ? { styleProfile: preservedStyle } : {}),
      targetFontSize,
      isAutoOptimized: true,
      autoOptimizeVersion: AUTO_OPTIMIZE_VERSION,
    },
  };
  delete nextBubble.layoutSnapshot;
  return nextBubble;
}

/**
 * Harmonizes font sizes across adjacent/clustered dialogue bubbles so neighboring
 * lobes in the same panel don't have jarring font jumps (e.g. 24px next to 14px).
 */
export function harmonizeClusterFontSizes(
  bubbles: TranslatedBubble[],
  iw: number,
  ih: number,
  options?: AutoOrganizeOptions,
): TranslatedBubble[] {
  if (options?.minFontSize || bubbles.length < 2) return bubbles;

  const readableClusterFloor = Math.max(18, Math.round(iw * 0.014));
  const rects = bubbles.map((b) => getBubbleGeometry(b, iw, ih));
  return bubbles.map((b, i) => {
    if (!b || b.deleted || b.layoutAdjustment?.userModified || !b.layoutAdjustment || !b.targetFontSize) {
      return b;
    }
    const rA = rects[i];
    const areaA = Math.max(1, rA.width * rA.height);
    const cxA = rA.x + rA.width / 2;
    const cyA = rA.y + rA.height / 2;

    let minNeighborFs = b.targetFontSize;
    for (let j = 0; j < bubbles.length; j++) {
      if (i === j) continue;
      const nb = bubbles[j];
      if (!nb || nb.deleted || !nb.targetFontSize) continue;
      const rB = rects[j];
      const areaB = Math.max(1, rB.width * rB.height);
      // Ignore tiny aside/SFX boxes (< 40% area of rA) so they don't drag down main dialogue balloons
      if (areaB < areaA * 0.40) continue;
      const cxB = rB.x + rB.width / 2;
      const cyB = rB.y + rB.height / 2;
      if (Math.abs(cxA - cxB) < iw * 0.22 && Math.abs(cyA - cyB) < ih * 0.20) {
        minNeighborFs = Math.min(minNeighborFs, nb.targetFontSize);
      }
    }

    const maxAllowedClusterFs = Math.max(readableClusterFloor, minNeighborFs + 5);
    if (b.targetFontSize > maxAllowedClusterFs) {
      return refitFontInResolvedBox(
        {
          ...b,
          targetFontSize: maxAllowedClusterFs,
          layoutAdjustment: {
            ...b.layoutAdjustment,
            targetFontSize: maxAllowedClusterFs,
          },
        },
        iw,
        ih,
        options,
      );
    }
    return b;
  });
}
