import type { TranslatedBubble } from "./overlay/overlayTypes";
import {
  computeNeighborMaxHeight,
  computeNeighborMaxWidth,
  detectBubbleCollisions,
  getBubbleGeometry,
  isCorruptedAutoAdjustment,
  type AutoOrganizeAllPagesResult,
  type AutoOrganizeOptions,
  type AutoOrganizeResult,
  type PageToOrganize,
} from "./layout/bubbleGeometry";
import {
  fitBubbleTextWithinBounds,
  harmonizeClusterFontSizes,
  refitFontInResolvedBox,
} from "./layout/bubbleBoundsFit";
import { resolveBubbleCollisions } from "./layout/bubbleCollisionResolver";

export {
  computeVoronoiBisector,
  clipRectByVoronoiPlane,
  isDoubleBubblePair,
  splitConjoinedPairVoronoi,
  splitDoubleBubble,
  splitSingleDoubleBubble,
  generateVoronoiScanlineRatios,
  type BoundingBoxRect,
  type Point2D,
  type VoronoiBisector,
  type VoronoiSplitOptions,
  type VoronoiSplitResult,
} from "./typeset/voronoiBubbleSplit";

export {
  AUTO_OPTIMIZE_VERSION,
  isCorruptedAutoAdjustment,
  getBubbleGeometry,
  detectBubbleCollisions,
  type BubbleContour,
  type BubbleRect,
  type BubbleCollision,
  type AutoOrganizeOptions,
  type AutoOrganizeResult,
  type PageToOrganize,
  type AutoOrganizeAllPagesResult,
} from "./layout/bubbleGeometry";

export { fitBubbleTextWithinBounds } from "./layout/bubbleBoundsFit";
export {
  resolveBubbleCollisions,
  resolveConjoinedDoubleBubbles,
} from "./layout/bubbleCollisionResolver";

/**
 * Master automated organizer:
 * 1. Fits each bubble strictly to its bounds with neighbor-aware width/height capping and font scaling.
 * 2. Resolves collisions between overlapping bubbles (trimming excess enlargement first).
 * 3. Re-fits font size inside any frames that were shifted or shrunk during collision resolution.
 * 4. Harmonizes font sizes across adjacent cluster bubbles so neighboring lobes look balanced.
 */
export function autoOrganizePageBubbles(
  bubbles: TranslatedBubble[],
  iw: number,
  ih: number,
  options?: AutoOrganizeOptions,
): AutoOrganizeResult {
  if (!bubbles || bubbles.length === 0 || !iw || !ih) {
    return {
      optimizedBubbles: bubbles,
      adjustedCount: 0,
      resolvedCollisionCount: 0,
      unresolvedCollisionCount: 0,
    };
  }

  const hasCorrupted = bubbles.some(
    (b) => b && !b.deleted && isCorruptedAutoAdjustment(b, iw, ih),
  );
  const initialCollisions = detectBubbleCollisions(bubbles, iw, ih);
  const rawRects = bubbles.map((b) => getBubbleGeometry(b, iw, ih, true));
  let anyRealigned = false;

  // Step 1: Fit each bubble within its detected bounds (respecting neighbor width/height limits)
  let working = bubbles.map((b, idx) => {
    if (b.deleted || !(b.t || b.translated || "").trim()) return b;
    // If user explicitly modified this bubble manually, strictly preserve it unless overrideUserModified is set!
    if (b.layoutAdjustment?.userModified && !options?.overrideUserModified) {
      return b;
    }
    const corrupted = isCorruptedAutoAdjustment(b, iw, ih);
    // If already adjusted and forceRealign is false and no collisions/corruption exist, preserve
    if (b.layoutAdjustment && !corrupted && !options?.forceRealign && !options?.overrideUserModified && initialCollisions.length === 0 && !hasCorrupted) {
      return b;
    }
    anyRealigned = true;
    const maxAllowedWidth = computeNeighborMaxWidth(idx, rawRects, iw);
    const maxAllowedHeight = computeNeighborMaxHeight(idx, rawRects, ih);
    return fitBubbleTextWithinBounds(b, iw, ih, {
      ...options,
      maxAllowedWidth,
      maxAllowedHeight,
      forceRealign: Boolean(options?.forceRealign || options?.overrideUserModified || initialCollisions.length > 0 || corrupted || hasCorrupted),
    });
  });

  // Step 2: Resolve collisions if any exist
  const postFitCollisions = detectBubbleCollisions(working, iw, ih);
  let resolvedCollisionCount = 0;

  if (postFitCollisions.length > 0) {
    working = resolveBubbleCollisions(working, iw, ih);
    const remaining = detectBubbleCollisions(working, iw, ih);
    resolvedCollisionCount = postFitCollisions.length - remaining.length;

    // Step 3: Re-verify font fit strictly within collision-resolved boxes (never re-expand bw/bh)
    working = working.map((b) => {
      if (b.deleted || !(b.t || b.translated || "").trim()) return b;
      if (b.layoutAdjustment?.userModified) return b;
      return refitFontInResolvedBox(b, iw, ih, options);
    });
  }

  // Step 4: Harmonize font sizes across adjacent cluster bubbles for visual consistency
  // (Only when bubbles were actually organized/realigned in this pass, so already-organized XL bubbles aren't downgraded)
  if (anyRealigned || postFitCollisions.length > 0 || options?.forceRealign || options?.overrideUserModified || hasCorrupted) {
    working = harmonizeClusterFontSizes(working, iw, ih, options);
  }

  const finalCollisions = detectBubbleCollisions(working, iw, ih);

  // Count how many bubbles received new/modified adjustments
  let adjustedCount = 0;
  for (let i = 0; i < working.length; i++) {
    const original = bubbles[i];
    const current = working[i];
    if (
      current.targetFontSize !== original.targetFontSize ||
      current.layoutAdjustment?.bx !== original.layoutAdjustment?.bx ||
      current.layoutAdjustment?.by !== original.layoutAdjustment?.by ||
      current.layoutAdjustment?.bw !== original.layoutAdjustment?.bw ||
      current.layoutAdjustment?.bh !== original.layoutAdjustment?.bh
    ) {
      adjustedCount++;
    }
  }

  return {
    optimizedBubbles: working,
    adjustedCount,
    resolvedCollisionCount: Math.max(0, resolvedCollisionCount),
    unresolvedCollisionCount: finalCollisions.length,
  };
}

/**
 * Iterates across multiple pages in a book, organizing bubbles on each page
 * while strictly preserving manual user edits.
 */
export function autoOrganizeAllPagesBubbles(
  pages: PageToOrganize[],
  options?: AutoOrganizeOptions,
): AutoOrganizeAllPagesResult {
  const pageResults = new Map<string, TranslatedBubble[]>();
  let totalAdjustedCount = 0;
  let totalResolvedCollisions = 0;

  for (const p of pages) {
    const iw = p.width || 1200;
    const ih = p.height || 1800;
    const res = autoOrganizePageBubbles(p.bubbles, iw, ih, options);
    pageResults.set(p.pageUrl, res.optimizedBubbles);
    totalAdjustedCount += res.adjustedCount;
    totalResolvedCollisions += res.resolvedCollisionCount;
  }

  return {
    pageResults,
    totalAdjustedCount,
    totalResolvedCollisions,
  };
}
