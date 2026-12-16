import type { PixelRect } from "./types";
import {
  clampRect,
  cloneImageData,
  computeMedian,
  isMaskPixelActive,
  type AiMaskAuditResult,
} from "./aiMaskTypes";
import {
  buildMaskDiffOverlay,
  summarizeMaskStats,
} from "./aiMaskOverlayAndCrop";
import { applyCandidateComponentsToMask } from "./aiMaskComponentFilter";

export type {
  AiMaskAuditResult,
  AiMaskDiffStats,
  AiMaskVerdict,
  AiMaskViewMode,
  GeminiMaskReviewPayload,
  NormalizedRegionBox,
} from "./aiMaskTypes";
export {
  buildMaskDiffOverlay,
  buildRegionComparisonStripBase64,
  extractImageRegionCrop,
  extractMaskRegionCrop,
  spliceMaskRegionCrop,
} from "./aiMaskOverlayAndCrop";
export { applyGeminiMaskReviewToSuggestion } from "./aiMaskGeminiApply";

export function analyzeRegionMaskLocally(params: {
  regionId: string;
  rect: PixelRect;
  baseMask: ImageData;
  originalCrop?: ImageData | null;
  cleanedCrop?: ImageData | null;
}): AiMaskAuditResult {
  const { regionId, rect, baseMask, originalCrop, cleanedCrop } = params;
  const width = baseMask.width;
  const height = baseMask.height;
  const clamped = clampRect(rect, width, height);
  const rw = clamped.width;
  const rh = clamped.height;

  const suggestedMask = cloneImageData(baseMask);
  if (rw <= 4 || rh <= 4) {
    const { diffMask, stats } = buildMaskDiffOverlay(baseMask, suggestedMask, clamped);
    const { verdict, summary } = summarizeMaskStats(stats);
    return {
      regionId,
      rect: clamped,
      baseMask: cloneImageData(baseMask),
      suggestedMask,
      diffMask,
      stats,
      verdict,
      summary,
      source: "local",
    };
  }

  const bData = baseMask.data;
  const sData = suggestedMask.data;
  const curGrid = new Uint8Array(rw * rh);
  for (let ly = 0; ly < rh; ly++) {
    const gy = clamped.y + ly;
    const rowOff = gy * width;
    for (let lx = 0; lx < rw; lx++) {
      const gx = clamped.x + lx;
      const idx = (rowOff + gx) * 4;
      curGrid[ly * rw + lx] = isMaskPixelActive(bData, idx) ? 1 : 0;
    }
  }

  const nextGrid = new Uint8Array(curGrid);

  if (originalCrop && originalCrop.width === rw && originalCrop.height === rh) {
    const oData = originalCrop.data;
    const cData =
      cleanedCrop && cleanedCrop.width === rw && cleanedCrop.height === rh
        ? cleanedCrop.data
        : null;

    const luma = new Float32Array(rw * rh);
    const cleanLuma = cData ? new Float32Array(rw * rh) : null;
    for (let i = 0; i < rw * rh; i++) {
      const p = i * 4;
      luma[i] = 0.299 * oData[p] + 0.587 * oData[p + 1] + 0.114 * oData[p + 2];
      if (cleanLuma && cData) {
        cleanLuma[i] =
          0.299 * cData[p] + 0.587 * cData[p + 1] + 0.114 * cData[p + 2];
      }
    }

    // Compute distance band around existing text mask:
    // nearMask[i] = 3 (inside curGrid), 2 (dist 1), 1 (dist 2)
    // textBand[i] = 1 if within 8px of existing text mask (never scan character art far from text!)
    const nearMask = new Uint8Array(rw * rh);
    const textBand = new Uint8Array(rw * rh);
    let currentMaskCount = 0;

    for (let ly = 0; ly < rh; ly++) {
      for (let lx = 0; lx < rw; lx++) {
        const i = ly * rw + lx;
        if (curGrid[i] === 1) {
          nearMask[i] = 3;
          textBand[i] = 1;
          currentMaskCount += 1;
        }
      }
    }

    // Populate nearMask (dist 1..2) and textBand (dist 1..6) around masked text pixels only
    for (let ly = 1; ly < rh - 1; ly++) {
      for (let lx = 1; lx < rw - 1; lx++) {
        const i = ly * rw + lx;
        if (curGrid[i] !== 1) continue;
        // Only propagate from boundary pixels of curGrid for speed
        if (
          curGrid[i - 1] === 1 &&
          curGrid[i + 1] === 1 &&
          curGrid[i - rw] === 1 &&
          curGrid[i + rw] === 1
        ) {
          continue;
        }
        const y0 = Math.max(1, ly - 6);
        const y1 = Math.min(rh - 2, ly + 6);
        const x0 = Math.max(1, lx - 6);
        const x1 = Math.min(rw - 2, lx + 6);
        for (let ny = y0; ny <= y1; ny++) {
          const dy = Math.abs(ny - ly);
          const rowOff = ny * rw;
          for (let nx = x0; nx <= x1; nx++) {
            const ni = rowOff + nx;
            if (curGrid[ni] === 1) continue;
            const dx = Math.abs(nx - lx);
            const cheb = Math.max(dx, dy);
            if (cheb <= 1) {
              if (nearMask[ni] < 2) nearMask[ni] = 2;
              textBand[ni] = 1;
            } else if (cheb === 2) {
              if (nearMask[ni] < 1) nearMask[ni] = 1;
              textBand[ni] = 1;
            } else if (dx * dx + dy * dy <= 36) {
              textBand[ni] = 1;
            }
          }
        }
      }
    }

    // Sample ink luma ONLY from existing text mask and background luma ONLY from the 2..6px ring
    // immediately surrounding the text mask (so character bodies/clothes never skew bgMedian!).
    const bgSamples: number[] = [];
    const inkSamples: number[] = [];
    const step = Math.max(1, Math.floor((rw * rh) / 16000));
    for (let i = 0; i < rw * rh; i += step) {
      if (curGrid[i] === 1) {
        if (inkSamples.length < 1500) inkSamples.push(luma[i]);
      } else if (textBand[i] === 1 && nearMask[i] === 0) {
        if (bgSamples.length < 1500) bgSamples.push(luma[i]);
      }
    }
    if (bgSamples.length === 0) {
      for (let i = 0; i < rw * rh; i += Math.max(1, step * 2)) {
        if (curGrid[i] === 0 && bgSamples.length < 800) bgSamples.push(luma[i]);
      }
    }

    const bgMedian = computeMedian(bgSamples);
    const inkMedian =
      inkSamples.length > 0 ? computeMedian(inkSamples) : bgMedian > 128 ? 35 : 220;
    const contrastSpan = Math.max(28, Math.abs(bgMedian - inkMedian));
    const strokeThreshold = Math.max(26, contrastSpan * 0.48);
    const haloThreshold = Math.max(20, contrastSpan * 0.34);

    // Helper: estimate local background paper luma in a local window (80th percentile of unmasked pixels)
    const localBgAt = (cx: number, cy: number): number => {
      const vals: number[] = [];
      const y0 = Math.max(0, cy - 5);
      const y1 = Math.min(rh - 1, cy + 5);
      const x0 = Math.max(0, cx - 5);
      const x1 = Math.min(rw - 1, cx + 5);
      for (let ny = y0; ny <= y1; ny += 2) {
        const rOff = ny * rw;
        for (let nx = x0; nx <= x1; nx += 2) {
          const ni = rOff + nx;
          if (curGrid[ni] === 0 && nearMask[ni] === 0) {
            vals.push(luma[ni]);
          }
        }
      }
      if (vals.length < 2) return bgMedian;
      vals.sort((a, b) => a - b);
      const highIdx = Math.floor(vals.length * 0.8);
      return vals[highIdx];
    };

    // 1. Detect Under-Masked text stroke / glyph pixels:
    // A) Pixels within textBand of existing masks (halo / stroke extension)
    // B) Inpainting remnant specks on bright paper (only where inpainting occurred / modified pixels!)
    // C) Unmasked speech balloon text glyphs on bright white paper
    const candidateAdd = new Uint8Array(rw * rh);
    for (let ly = 2; ly < rh - 2; ly++) {
      const rOff = ly * rw;
      for (let lx = 2; lx < rw - 2; lx++) {
        const i = rOff + lx;
        if (curGrid[i] === 1) continue;
        const locBg = localBgAt(lx, ly);
        const origDiff = Math.abs(luma[i] - locBg);
        const cleanDiff = cleanLuma ? Math.abs(cleanLuma[i] - locBg) : origDiff;
        const isCleanModified = cleanLuma ? Math.abs(cleanLuma[i] - luma[i]) >= 18 : false;
        const isNearMaskOrBand = nearMask[i] > 0 || textBand[i] === 1;

        if (textBand[i] === 1) {
          if (nearMask[i] === 2 && origDiff >= haloThreshold && cleanDiff >= 12) {
            candidateAdd[i] = 1;
          } else if (nearMask[i] === 1 && origDiff >= strokeThreshold && cleanDiff >= 12) {
            candidateAdd[i] = 1;
          } else if (origDiff >= strokeThreshold * 1.25 && cleanDiff >= 12) {
            // Detached glyph stroke candidate inside textBand (within 6px of text mask)
            candidateAdd[i] = 1;
          }
        } else if (locBg >= 200) {
          if (cleanLuma && (isCleanModified || isNearMaskOrBand)) {
            // A) Leftover inpainting residue specks: must be modified by inpainting or near mask
            if (cleanDiff >= 12 && cleanDiff <= 140 && cleanLuma[i] < locBg - 8) {
              candidateAdd[i] = 1;
            }
          } else if (luma[i] <= 145 && origDiff >= 28) {
            // B) Unmasked speech balloon text glyphs on bright white paper (locBg >= 210)
            if (locBg >= 210 && (!cleanLuma || cleanDiff >= 24)) {
              candidateAdd[i] = 1;
            }
          }
        }
      }
    }

    applyCandidateComponentsToMask({
      rw,
      rh,
      currentMaskCount,
      candidateAdd,
      nearMask,
      luma,
      cleanLuma,
      localBgAt,
      nextGrid,
    });

    // 2. Detect Over-Masked pixels (protect character art & background where mask bled out):
    const borderMargin = 2;
    for (let ly = 0; ly < rh; ly++) {
      for (let lx = 0; lx < rw; lx++) {
        const i = ly * rw + lx;
        if (curGrid[i] === 0) continue;
        const onPerimeter =
          lx < borderMargin ||
          lx >= rw - borderMargin ||
          ly < borderMargin ||
          ly >= rh - borderMargin;
        if (onPerimeter) {
          nextGrid[i] = 0;
          continue;
        }
        const locBg = localBgAt(lx, ly);
        const origDiff = Math.abs(luma[i] - locBg);
        if (origDiff < haloThreshold * 0.45) {
          let unmaskedNeighbors = 0;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (curGrid[(ly + dy) * rw + (lx + dx)] === 0) {
                unmaskedNeighbors += 1;
              }
            }
          }
          if (unmaskedNeighbors >= 4) {
            nextGrid[i] = 0;
          }
        }
      }
    }
  } else {
    // Fallback when image pixel readback isn't available (e.g. unit test mock):
    // dilate existing interior mask by 1px while trimming 1px perimeter bleed.
    for (let ly = 0; ly < rh; ly++) {
      for (let lx = 0; lx < rw; lx++) {
        const i = ly * rw + lx;
        const onEdge = lx === 0 || lx === rw - 1 || ly === 0 || ly === rh - 1;
        if (onEdge) {
          nextGrid[i] = 0;
          continue;
        }
        if (curGrid[i] === 1) continue;
        if (
          curGrid[ly * rw + (lx - 1)] === 1 ||
          curGrid[ly * rw + (lx + 1)] === 1 ||
          curGrid[(ly - 1) * rw + lx] === 1 ||
          curGrid[(ly + 1) * rw + lx] === 1
        ) {
          nextGrid[i] = 1;
        }
      }
    }
  }

  // Write nextGrid back into suggestedMask inside clamped rect
  for (let ly = 0; ly < rh; ly++) {
    const gy = clamped.y + ly;
    const rowOff = gy * width;
    for (let lx = 0; lx < rw; lx++) {
      const gx = clamped.x + lx;
      const idx = (rowOff + gx) * 4;
      const active = nextGrid[ly * rw + lx] === 1;
      sData[idx] = 255;
      sData[idx + 1] = 55;
      sData[idx + 2] = 80;
      sData[idx + 3] = active ? 150 : 0;
    }
  }

  const { diffMask, stats } = buildMaskDiffOverlay(baseMask, suggestedMask, clamped);
  const { verdict, summary } = summarizeMaskStats(stats);

  return {
    regionId,
    rect: clamped,
    baseMask: cloneImageData(baseMask),
    suggestedMask,
    diffMask,
    stats,
    verdict,
    summary,
    source: "local",
  };
}
