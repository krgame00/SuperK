import { hasBrokenThaiLineBreak } from "../textBoxWidthLayout";
import type { TranslatedBubble, OverlayAdjustment } from "../overlay/overlayTypes";

export interface BubbleContour {
  scanlineRatios: Array<{ y: number; minXRatio: number; maxXRatio: number }>;
  isDoubleBubble: boolean;
  centers?: Array<{ x: number; y: number }>;
}

export interface BubbleRect {
  id: string | number;
  x: number;
  y: number;
  width: number;
  height: number;
  bubble: TranslatedBubble;
}

export interface BubbleCollision {
  bubbleA: TranslatedBubble;
  bubbleB: TranslatedBubble;
  overlapArea: number;
  overlapX: number;
  overlapY: number;
}

export interface AutoOrganizeOptions {
  fontFamily?: string;
  fontSizeMultiplier?: number;
  locale?: string;
  forceRealign?: boolean;
  minFontSize?: number;
  maxEnlargeRatio?: number;
  maxAllowedWidth?: number;
  maxAllowedHeight?: number;
  constrainToOriginalBox?: boolean;
  preserveOriginalPosition?: boolean;
  overrideUserModified?: boolean;
}

export interface AutoOrganizeResult {
  optimizedBubbles: TranslatedBubble[];
  adjustedCount: number;
  resolvedCollisionCount: number;
  unresolvedCollisionCount: number;
}

export interface PageToOrganize {
  pageUrl: string;
  bubbles: TranslatedBubble[];
  width?: number;
  height?: number;
}

export interface AutoOrganizeAllPagesResult {
  pageResults: Map<string, TranslatedBubble[]>;
  totalAdjustedCount: number;
  totalResolvedCollisions: number;
}

export const AUTO_OPTIMIZE_VERSION = 4;

/**
 * Detects whether a non-user-modified layoutAdjustment was corrupted (e.g. crushed into a narrow
 * strip < 52px, teleported far from its canonical box center by the prior id-less collision bug,
 * or produced by a pre-v4 auto-organizer build).
 */
export function isCorruptedAutoAdjustment(
  b: TranslatedBubble,
  iw: number,
  ih: number,
  adjOverride?: OverlayAdjustment,
): boolean {
  const adj = adjOverride ?? b.layoutAdjustment;
  if (!adj || adj.userModified || !adj.isAutoOptimized) return false;
  if ((adj.autoOptimizeVersion ?? 0) < AUTO_OPTIMIZE_VERSION) return true;
  if (hasBrokenThaiLineBreak(adj.layoutSnapshot?.lines) || hasBrokenThaiLineBreak(b.layoutSnapshot?.lines)) return true;

  const sx = adj.iw > 0 ? iw / adj.iw : 1;
  const sy = adj.ih > 0 ? ih / adj.ih : 1;
  const adjW = adj.bw * sx;
  const adjH = adj.bh * sy;
  const adjCx = (adj.bx + adj.bw / 2) * sx;
  const adjCy = (adj.by + adj.bh / 2) * sy;

  if (adjW < 52 || adjH < 28) return true;

  // Self-heal pre-fix tall OCR boxes where a short/medium sentence was given a bloated >280px vertical frame
  const textLen = (b.t || b.translated || "").replace(/\s+/g, "").length;
  if (adjH > 280 && adjH > adjW * 2.25 && textLen > 0 && textLen <= 50) {
    return true;
  }

  if (b.box && Array.isArray(b.box) && b.box.length === 4) {
    const [ymin, xmin, ymax, xmax] = b.box;
    if (
      typeof ymin === "number" &&
      typeof xmin === "number" &&
      typeof ymax === "number" &&
      typeof xmax === "number" &&
      !(xmin === 0 && ymin === 0 && xmax === 1000 && ymax === 1000)
    ) {
      const rawW = Math.max(8, ((xmax - xmin) / 1000) * iw);
      const rawCx = ((xmin + xmax) / 2000) * iw;
      const rawCy = ((ymin + ymax) / 2000) * ih;
      if (adjW < Math.min(64, rawW * 0.65)) return true;
      if (Math.abs(adjCx - rawCx) > iw * 0.22 || Math.abs(adjCy - rawCy) > ih * 0.25) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Extracts the pixel bounding rectangle of a bubble for a given page dimension (iw x ih).
 */
export function getBubbleGeometry(
  b: TranslatedBubble,
  iw: number,
  ih: number,
  ignoreAdjustment = false,
): BubbleRect {
  const id: string | number =
    typeof b.id === "string" || typeof b.id === "number"
      ? b.id
      : (b.t || b.translated || "").slice(0, 15) || "bubble";

  if (
    (!ignoreAdjustment || b.layoutAdjustment?.userModified) &&
    b.layoutAdjustment &&
    b.layoutAdjustment.iw > 0 &&
    b.layoutAdjustment.ih > 0 &&
    !isCorruptedAutoAdjustment(b, iw, ih)
  ) {
    const adj = b.layoutAdjustment;
    const sx = iw / adj.iw;
    const sy = ih / adj.ih;
    return {
      id,
      x: adj.bx * sx,
      y: adj.by * sy,
      width: Math.max(8, adj.bw * sx),
      height: Math.max(8, adj.bh * sy),
      bubble: b,
    };
  }

  let x = (iw * 0.5) - (iw * 0.1);
  let y = (ih * 0.5) - (ih * 0.05);
  let width = iw * 0.2;
  let height = ih * 0.1;

  if (b.box && Array.isArray(b.box) && b.box.length === 4) {
    const [ymin, xmin, ymax, xmax] = b.box;
    if (
      typeof ymin === "number" &&
      typeof xmin === "number" &&
      typeof ymax === "number" &&
      typeof xmax === "number"
    ) {
      if (!(xmin === 0 && ymin === 0 && xmax === 1000 && ymax === 1000)) {
        x = (xmin / 1000) * iw;
        y = (ymin / 1000) * ih;
        width = Math.max(8, ((xmax - xmin) / 1000) * iw);
        height = Math.max(8, ((ymax - ymin) / 1000) * ih);
      }
    }
  }

  return { id, x, y, width, height, bubble: b };
}

/**
 * Detects overlapping / colliding bubble bounding boxes.
 */
export function detectBubbleCollisions(
  bubbles: TranslatedBubble[],
  iw: number,
  ih: number,
  padding = 0,
): BubbleCollision[] {
  const active = bubbles.filter((b) => b && !b.deleted && (b.t || b.translated || "").trim());
  const rects = active.map((b) => getBubbleGeometry(b, iw, ih));
  const collisions: BubbleCollision[] = [];

  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const rA = rects[i];
      const rB = rects[j];

      const xOverlap = Math.min(rA.x + rA.width, rB.x + rB.width) - Math.max(rA.x, rB.x) + padding;
      const yOverlap = Math.min(rA.y + rA.height, rB.y + rB.height) - Math.max(rA.y, rB.y) + padding;

      if (xOverlap > 0 && yOverlap > 0) {
        collisions.push({
          bubbleA: rA.bubble,
          bubbleB: rB.bubble,
          overlapArea: xOverlap * yOverlap,
          overlapX: xOverlap,
          overlapY: yOverlap,
        });
      }
    }
  }

  return collisions;
}

/**
 * Computes a neighbor-aware horizontal width cap so adjacent vertical lobes in a
 * double/triple speech balloon can expand comfortably while preserving cluster order
 * and preventing corner neighbors from growing under/over each other.
 */
export function computeNeighborMaxWidth(
  targetIdx: number,
  rawRects: BubbleRect[],
  iw: number,
): number | undefined {
  const rA = rawRects[targetIdx];
  if (!rA) return undefined;
  const cxA = rA.x + rA.width / 2;
  let minLeftDx: number | undefined;
  let minRightDx: number | undefined;
  let minCornerCap: number | undefined;

  for (let j = 0; j < rawRects.length; j++) {
    if (j === targetIdx) continue;
    const rB = rawRects[j];
    const vOverlap = Math.min(rA.y + rA.height, rB.y + rB.height) - Math.max(rA.y, rB.y);
    const minH = Math.min(rA.height, rB.height);
    if (vOverlap <= minH * 0.14) continue;

    const cxB = rB.x + rB.width / 2;
    const dx = Math.abs(cxB - cxA);
    if (dx <= 8 || dx >= iw * 0.25) continue;

    // Diagonal / corner neighbor (e.g. Page 4 top-left camera box above-right of upper-left oval):
    // Prevent horizontal expansion from growing underneath/above the neighbor and forcing vertical push.
    const overlapRatio = vOverlap / Math.max(1, minH);
    if (overlapRatio < 0.45) {
      const safeHalfW = Math.max(rA.width / 2, dx - rB.width * 0.48 - 2);
      const cornerCap = Math.max(rA.width, Math.round(safeHalfW * 2));
      minCornerCap = minCornerCap === undefined ? cornerCap : Math.min(minCornerCap, cornerCap);
      continue;
    }

    if (cxB < cxA) {
      minLeftDx = minLeftDx === undefined ? dx : Math.min(minLeftDx, dx);
    } else {
      minRightDx = minRightDx === undefined ? dx : Math.min(minRightDx, dx);
    }
  }

  let sideCap: number | undefined;
  if (minLeftDx !== undefined && minRightDx !== undefined && minLeftDx < iw * 0.16 && minRightDx < iw * 0.16) {
    // Sandwiched middle lobe in a 3-lobe cluster (e.g. Page 4 top-right "ด-เดี๋ยว ก่อนสิ!"):
    // Ensure enough width (~102-108px on 1280px) so compound Thai words render at >= 16-18px without crushing.
    sideCap = Math.max(
      Math.round(rA.width * 1.65),
      Math.round(Math.min(minLeftDx, minRightDx) * 1.25),
      Math.round(iw * 0.082),
    );
  } else {
    const closestDx = Math.min(minLeftDx ?? Infinity, minRightDx ?? Infinity);
    if (Number.isFinite(closestDx)) {
      if (closestDx < iw * 0.12) {
        // Tight double-balloon or outer lobe of a 3-lobe cluster:
        sideCap = Math.max(Math.round(rA.width * 1.38), Math.round(closestDx * 1.42));
      } else {
        sideCap = Math.max(Math.round(rA.width * 1.55), Math.round(closestDx * 1.55));
      }
    }
  }

  if (minCornerCap !== undefined && sideCap !== undefined) {
    return Math.min(minCornerCap, sideCap);
  }
  return minCornerCap ?? sideCap;
}

/**
 * Computes a neighbor-aware vertical height cap when two bubbles are stacked in the
 * same vertical column (e.g. Page 3 "SHHH!" / "EVERYONE'S GONNA HEAR YOU!", Page 4 top/bottom).
 */
export function computeNeighborMaxHeight(
  targetIdx: number,
  rawRects: BubbleRect[],
  ih: number,
): number | undefined {
  const rA = rawRects[targetIdx];
  if (!rA) return undefined;
  const cyA = rA.y + rA.height / 2;
  let minCap: number | undefined;

  for (let j = 0; j < rawRects.length; j++) {
    if (j === targetIdx) continue;
    const rB = rawRects[j];
    const hOverlap = Math.min(rA.x + rA.width, rB.x + rB.width) - Math.max(rA.x, rB.x);
    const minW = Math.min(rA.width, rB.width);
    if (hOverlap <= minW * 0.18) continue;

    const cyB = rB.y + rB.height / 2;
    const dy = Math.abs(cyB - cyA);
    if (dy > 8 && dy < ih * 0.25) {
      const shareA = dy * (rA.height / Math.max(1, rA.height + rB.height));
      const nonInvadingCap = Math.round(shareA * 2 * 1.06);
      const cap = Math.max(rA.height, nonInvadingCap);
      minCap = minCap === undefined ? cap : Math.min(minCap, cap);
    }
  }

  return minCap;
}
