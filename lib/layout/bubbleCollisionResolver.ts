import type { TranslatedBubble } from "../overlay/overlayTypes";
import {
  isDoubleBubblePair,
  splitConjoinedPairVoronoi,
  type VoronoiSplitOptions,
} from "../typeset/voronoiBubbleSplit";
import {
  AUTO_OPTIMIZE_VERSION,
  detectBubbleCollisions,
  getBubbleGeometry,
} from "./bubbleGeometry";

/**
 * Resolves overlapping bubbles by:
 * 1. Trimming back excess enlargement (`bw > trimFloorW` or `bh > rawH`) around the bubble's
 *    original balloon center FIRST, so enlarged bubbles don't shove neighbors off their balloons.
 * 2. Applying gentle repulsion separation along the shortest penetration axis.
 */
export function resolveBubbleCollisions(
  bubbles: TranslatedBubble[],
  iw: number,
  ih: number,
): TranslatedBubble[] {
  const active = bubbles.map((b) => {
    const clone = { ...b };
    if (!clone.layoutAdjustment?.userModified) {
      delete clone.layoutSnapshot;
    }
    return clone;
  });
  const rawRects = active.map((b) => getBubbleGeometry(b, iw, ih, true));
  const maxIterations = 60;
  const readableFloorW = Math.min(Math.round(iw * 0.12), Math.max(96, Math.round(iw * 0.082)));

  for (let iter = 0; iter < maxIterations; iter++) {
    const collisions = detectBubbleCollisions(active, iw, ih, 2);
    if (collisions.length === 0) break;

    for (const col of collisions) {
      const idxA = active.findIndex(
        (b) =>
          b === col.bubbleA ||
          (b.id !== undefined && col.bubbleA.id !== undefined && b.id === col.bubbleA.id),
      );
      const idxB = active.findIndex(
        (b) =>
          b === col.bubbleB ||
          (b.id !== undefined && col.bubbleB.id !== undefined && b.id === col.bubbleB.id),
      );
      if (idxA === -1 || idxB === -1 || idxA === idxB) continue;

      const rA = getBubbleGeometry(active[idxA], iw, ih);
      const rB = getBubbleGeometry(active[idxB], iw, ih);
      const rawA = rawRects[idxA] ?? rA;
      const rawB = rawRects[idxB] ?? rB;

      const cAx = rA.x + rA.width / 2;
      const cAy = rA.y + rA.height / 2;
      const cBx = rB.x + rB.width / 2;
      const cBy = rB.y + rB.height / 2;

      const dx = cBx - cAx;
      const dy = cBy - cAy;

      let xOverlap = Math.min(rA.x + rA.width, rB.x + rB.width) - Math.max(rA.x, rB.x) + 2;
      let yOverlap = Math.min(rA.y + rA.height, rB.y + rB.height) - Math.max(rA.y, rB.y) + 2;

      if (xOverlap <= 0 || yOverlap <= 0) continue;

      const aFixed = Boolean(active[idxA].layoutAdjustment?.userModified);
      const bFixed = Boolean(active[idxB].layoutAdjustment?.userModified);
      if (aFixed && bFixed) continue;

      const multA = aFixed ? 0 : (bFixed ? 2 : 1);
      const multB = bFixed ? 0 : (aFixed ? 2 : 1);

      // Check whether raw OCR boxes had a smaller horizontal or vertical overlap
      const rawXOverlap = Math.min(rawA.x + rawA.width, rawB.x + rawB.width) - Math.max(rawA.x, rawB.x);
      const rawYOverlap = Math.min(rawA.y + rawA.height, rawB.y + rawB.height) - Math.max(rawA.y, rawB.y);
      const preferHorizontal =
        xOverlap < yOverlap ||
        Math.abs(dx) > Math.abs(dy) ||
        (rawXOverlap < rawYOverlap && Math.abs(dx) >= Math.abs(dy) * 0.45);

      // Step A: Trim back excess enlargement when vertical collision threatens balloon centering
      // or after initial gentle horizontal nudges (iter >= 6)
      const rawCxA = rawA.x + rawA.width / 2;
      const rawCyA = rawA.y + rawA.height / 2;
      const rawCxB = rawB.x + rawB.width / 2;
      const rawCyB = rawB.y + rawB.height / 2;
      const driftXExceeded =
        Math.abs(cAx - rawCxA) > Math.max(18, rawA.width * 0.18) ||
        Math.abs(cBx - rawCxB) > Math.max(18, rawB.width * 0.18);
      const driftYExceeded =
        Math.abs(cAy - rawCyA) > Math.max(14, rawA.height * 0.12) ||
        Math.abs(cBy - rawCyB) > Math.max(14, rawB.height * 0.12);

      if (preferHorizontal && (iter >= 6 || driftXExceeded)) {
        const trimFloorWA = Math.max(rawA.width, readableFloorW);
        const trimFloorWB = Math.max(rawB.width, readableFloorW);
        const excessWA = !aFixed ? Math.max(0, rA.width - trimFloorWA) : 0;
        const excessWB = !bFixed ? Math.max(0, rB.width - trimFloorWB) : 0;
        if (excessWA + excessWB > 2) {
          const trimTotal = Math.min(xOverlap + 2, excessWA + excessWB);
          const trimA = excessWA > 0 ? Math.min(excessWA, Math.ceil(trimTotal * (excessWA / (excessWA + excessWB)))) : 0;
          const trimB = excessWB > 0 ? Math.min(excessWB, Math.ceil(trimTotal - trimA)) : 0;
          rA.width -= trimA;
          rA.x = cAx - rA.width / 2;
          rB.width -= trimB;
          rB.x = cBx - rB.width / 2;
        }
      } else if (!preferHorizontal && (iter >= 2 || driftYExceeded)) {
        const excessHA = !aFixed ? Math.max(0, rA.height - rawA.height) : 0;
        const excessHB = !bFixed ? Math.max(0, rB.height - rawB.height) : 0;
        if (excessHA + excessHB > 2) {
          const trimTotal = Math.min(yOverlap + 2, excessHA + excessHB);
          const trimA = excessHA > 0 ? Math.min(excessHA, Math.ceil(trimTotal * (excessHA / (excessHA + excessHB)))) : 0;
          const trimB = excessHB > 0 ? Math.min(excessHB, Math.ceil(trimTotal - trimA)) : 0;
          rA.height -= trimA;
          rA.y = cAy - rA.height / 2;
          rB.height -= trimB;
          rB.y = cBy - rB.height / 2;
        }
      }

      // Recompute overlaps after trimming excess enlargement
      xOverlap = Math.min(rA.x + rA.width, rB.x + rB.width) - Math.max(rA.x, rB.x) + 2;
      yOverlap = Math.min(rA.y + rA.height, rB.y + rB.height) - Math.max(rA.y, rB.y) + 2;

      if (xOverlap > 0 && yOverlap > 0) {
        if (preferHorizontal) {
          const shift = Math.ceil(xOverlap / 2) + 1;
          if (dx >= 0) {
            if (!aFixed) rA.x = Math.max(0, rA.x - shift * multA);
            if (!bFixed) rB.x = Math.min(iw - rB.width, rB.x + shift * multB);
          } else {
            if (!aFixed) rA.x = Math.min(iw - rA.width, rA.x + shift * multA);
            if (!bFixed) rB.x = Math.max(0, rB.x - shift * multB);
          }
        } else {
          const shift = Math.ceil(yOverlap / 2) + 1;
          if (dy >= 0) {
            if (!aFixed) rA.y = Math.max(0, rA.y - shift * multA);
            if (!bFixed) rB.y = Math.min(ih - rB.height, rB.y + shift * multB);
          } else {
            if (!aFixed) rA.y = Math.min(ih - rA.height, rA.y + shift * multA);
            if (!bFixed) rB.y = Math.max(0, rB.y - shift * multB);
          }
        }
      }

      // If at borders and still overlapping, scale non-fixed boxes down slightly,
      // but NEVER below the readable floor width.
      if (iter > 22) {
        const shrinkFactor = 0.96;
        const minWA = Math.max(readableFloorW, Math.round(rawA.width * 0.92));
        const minHA = Math.max(50, Math.round(rawA.height * 0.82));
        const minWB = Math.max(readableFloorW, Math.round(rawB.width * 0.92));
        const minHB = Math.max(50, Math.round(rawB.height * 0.82));
        if (!aFixed) {
          rA.width = Math.max(minWA, Math.round(rA.width * shrinkFactor));
          rA.height = Math.max(minHA, Math.round(rA.height * shrinkFactor));
        }
        if (!bFixed) {
          rB.width = Math.max(minWB, Math.round(rB.width * shrinkFactor));
          rB.height = Math.max(minHB, Math.round(rB.height * shrinkFactor));
        }
      }

      // Clamp within image bounds and apply adjustments
      if (!aFixed) {
        rA.x = Math.max(0, Math.min(iw - rA.width, Math.round(rA.x)));
        rA.y = Math.max(0, Math.min(ih - rA.height, Math.round(rA.y)));
        const prevAdjA = active[idxA].layoutAdjustment;
        const styleA = prevAdjA?.styleProfile ?? (active[idxA].styleProfile ? { ...active[idxA].styleProfile } : undefined);
        active[idxA].layoutAdjustment = {
          ...prevAdjA,
          bx: rA.x,
          by: rA.y,
          bw: rA.width,
          bh: rA.height,
          iw,
          ih,
          rotation: prevAdjA?.rotation ?? (active[idxA].rotation as number) ?? 0,
          targetFontSize: active[idxA].targetFontSize,
          fontSizeMultiplier: active[idxA].fontSizeMultiplier,
          ...(styleA ? { styleProfile: styleA } : {}),
          isAutoOptimized: true,
          autoOptimizeVersion: AUTO_OPTIMIZE_VERSION,
        };
      }

      if (!bFixed) {
        rB.x = Math.max(0, Math.min(iw - rB.width, Math.round(rB.x)));
        rB.y = Math.max(0, Math.min(ih - rB.height, Math.round(rB.y)));
        const prevAdjB = active[idxB].layoutAdjustment;
        const styleB = prevAdjB?.styleProfile ?? (active[idxB].styleProfile ? { ...active[idxB].styleProfile } : undefined);
        active[idxB].layoutAdjustment = {
          ...prevAdjB,
          bx: rB.x,
          by: rB.y,
          bw: rB.width,
          bh: rB.height,
          iw,
          ih,
          rotation: prevAdjB?.rotation ?? (active[idxB].rotation as number) ?? 0,
          targetFontSize: active[idxB].targetFontSize,
          fontSizeMultiplier: active[idxB].fontSizeMultiplier,
          ...(styleB ? { styleProfile: styleB } : {}),
          isAutoOptimized: true,
          autoOptimizeVersion: AUTO_OPTIMIZE_VERSION,
        };
      }
    }
  }

  return active;
}

/**
 * Resolves conjoined twin bubbles in a page by partitioning their shared overlap
 * along the Voronoi perpendicular bisector plane.
 */
export function resolveConjoinedDoubleBubbles(
  bubbles: TranslatedBubble[],
  iw: number,
  ih: number,
  options?: VoronoiSplitOptions,
): TranslatedBubble[] {
  if (!bubbles || bubbles.length < 2) return bubbles;
  const result = bubbles.map((b) => ({ ...b }));

  for (let i = 0; i < result.length; i++) {
    for (let j = i + 1; j < result.length; j++) {
      const bA = result[i];
      const bB = result[j];
      if (bA.deleted || bB.deleted) continue;

      const rA = getBubbleGeometry(bA, iw, ih);
      const rB = getBubbleGeometry(bB, iw, ih);

      if (isDoubleBubblePair(rA, rB, options)) {
        const split = splitConjoinedPairVoronoi(rA, rB, options);
        const prevAdjA = bA.layoutAdjustment;
        const prevAdjB = bB.layoutAdjustment;

        result[i] = {
          ...bA,
          box: [
            Math.round((split.boxA.y / ih) * 1000),
            Math.round((split.boxA.x / iw) * 1000),
            Math.round(((split.boxA.y + split.boxA.height) / ih) * 1000),
            Math.round(((split.boxA.x + split.boxA.width) / iw) * 1000),
          ],
          layoutAdjustment: {
            ...prevAdjA,
            bx: split.boxA.x,
            by: split.boxA.y,
            bw: split.boxA.width,
            bh: split.boxA.height,
            iw,
            ih,
            userModified: false,
            isAutoOptimized: true,
            autoOptimizeVersion: AUTO_OPTIMIZE_VERSION,
          },
        };

        result[j] = {
          ...bB,
          box: [
            Math.round((split.boxB.y / ih) * 1000),
            Math.round((split.boxB.x / iw) * 1000),
            Math.round(((split.boxB.y + split.boxB.height) / ih) * 1000),
            Math.round(((split.boxB.x + split.boxB.width) / iw) * 1000),
          ],
          layoutAdjustment: {
            ...prevAdjB,
            bx: split.boxB.x,
            by: split.boxB.y,
            bw: split.boxB.width,
            bh: split.boxB.height,
            iw,
            ih,
            userModified: false,
            isAutoOptimized: true,
            autoOptimizeVersion: AUTO_OPTIMIZE_VERSION,
          },
        };
      }
    }
  }

  return result;
}
