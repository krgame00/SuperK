import { isStructuredMangaList } from "../textBoxWidthLayout";
import type { TranslatedBubble } from "../overlay/overlayTypes";
import { fitTextForBubble, layoutBubbleAtFixedFont } from "../overlay/bubbleTextFit";
import {
  AUTO_OPTIMIZE_VERSION,
  getBubbleGeometry,
  type AutoOrganizeOptions,
} from "./bubbleGeometry";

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
  if (
    !isStructured &&
    !options?.preserveOriginalPosition &&
    !fixedRenderLayout.overflow &&
    typeof adj.manualMinHeightPx !== "number"
  ) {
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
