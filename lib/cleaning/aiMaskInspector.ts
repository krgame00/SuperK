import type { PixelRect } from "./types";
import {
  clampRect,
  cloneImageData,
  computeMedian,
  isMaskPixelActive,
  type AiMaskAuditResult,
  type GeminiMaskReviewPayload,
} from "./aiMaskTypes";
import {
  buildMaskDiffOverlay,
  summarizeMaskStats,
} from "./aiMaskOverlayAndCrop";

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

    // Connected Component Extraction & Filtering on candidateAdd:
    // Rejects components that are too large (character line-art/shading), too elongated (borders/hair),
    // touch outer region borders, or are isolated drawing strokes (wrinkles/sweat drops on clothing/skin),
    // while approving text glyphs in both existing and unmasked speech balloons.
    const visited = new Uint8Array(rw * rh);
    const maxTotalAdded = Math.max(
      1600,
      Math.min(15000, Math.round(Math.max(currentMaskCount * 0.8, rw * rh * 0.35))),
    );
    let totalAddedSoFar = 0;
    const queue = new Int32Array(rw * rh);

    interface CompInfo {
      pixels: number[];
      minX: number;
      maxX: number;
      minY: number;
      maxY: number;
      compArea: number;
      compW: number;
      compH: number;
      aspect: number;
      fillRatio: number;
      touchesExistingMask: boolean;
      touchesBorder: boolean;
      hasCleanModified: boolean;
      centerX: number;
      centerY: number;
      surroundBg: number;
    }

    const comps: CompInfo[] = [];

    for (let ly = 2; ly < rh - 2; ly++) {
      for (let lx = 2; lx < rw - 2; lx++) {
        const startIdx = ly * rw + lx;
        if (candidateAdd[startIdx] === 0 || visited[startIdx] === 1) continue;

        let head = 0;
        let tail = 0;
        queue[tail++] = startIdx;
        visited[startIdx] = 1;

        let minX = lx;
        let maxX = lx;
        let minY = ly;
        let maxY = ly;
        let touchesExistingMask = false;
        let touchesBorder = false;
        let hasCleanModified = false;

        while (head < tail) {
          const curr = queue[head++];
          const cy = Math.floor(curr / rw);
          const cx = curr - cy * rw;
          if (cx < minX) minX = cx;
          if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy;
          if (cy > maxY) maxY = cy;
          if (nearMask[curr] >= 2) touchesExistingMask = true;
          if (cx <= 2 || cx >= rw - 3 || cy <= 2 || cy >= rh - 3) touchesBorder = true;
          if (cleanLuma && Math.abs(cleanLuma[curr] - luma[curr]) >= 18) hasCleanModified = true;

          for (let dy = -1; dy <= 1; dy++) {
            const ny = cy + dy;
            if (ny < 1 || ny >= rh - 1) continue;
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const nx = cx + dx;
              if (nx < 1 || nx >= rw - 1) continue;
              const nIdx = ny * rw + nx;
              if (candidateAdd[nIdx] === 1 && visited[nIdx] === 0) {
                visited[nIdx] = 1;
                queue[tail++] = nIdx;
              }
            }
          }
        }

        const compArea = tail;
        const compW = maxX - minX + 1;
        const compH = maxY - minY + 1;
        const aspect = compW / Math.max(1, compH);
        const fillRatio = compArea / Math.max(1, compW * compH);
        const centerX = (minX + maxX) / 2;
        const centerY = (minY + maxY) / 2;

        let surroundSum = 0;
        let surroundCount = 0;
        const sY0 = Math.max(0, minY - 4);
        const sY1 = Math.min(rh - 1, maxY + 4);
        const sX0 = Math.max(0, minX - 4);
        const sX1 = Math.min(rw - 1, maxX + 4);
        for (let sy = sY0; sy <= sY1; sy += 2) {
          const rOff = sy * rw;
          for (let sx = sX0; sx <= sX1; sx += 2) {
            if (sx >= minX && sx <= maxX && sy >= minY && sy <= maxY) continue;
            surroundSum += luma[rOff + sx];
            surroundCount += 1;
          }
        }
        const surroundBg = surroundCount > 0 ? surroundSum / surroundCount : localBgAt(Math.round(centerX), Math.round(centerY));

        const pixelList: number[] = new Array(tail);
        for (let k = 0; k < tail; k++) {
          pixelList[k] = queue[k];
        }

        comps.push({
          pixels: pixelList,
          minX,
          maxX,
          minY,
          maxY,
          compArea,
          compW,
          compH,
          aspect,
          fillRatio,
          touchesExistingMask,
          touchesBorder,
          hasCleanModified,
          centerX,
          centerY,
          surroundBg,
        });
      }
    }

    for (const c of comps) {
      if (c.touchesBorder) continue;

      // 1. Existing mask text halo extension (sub-pixel anti-aliasing edge):
      const isGlyphHalo =
        c.touchesExistingMask &&
        c.compArea >= 2 &&
        c.compArea <= 280 &&
        c.compW <= 38 &&
        c.compH <= 38;

      // 2. Inpainting remnant speck in previously cleaned balloon area:
      const isRemnantSpeck =
        cleanLuma !== null &&
        (c.touchesExistingMask || c.hasCleanModified) &&
        c.compArea >= 2 &&
        c.compArea <= 280 &&
        c.compW <= 38 &&
        c.compH <= 38 &&
        c.surroundBg >= 180;

      // 3. Speech balloon / dialogue box text glyph verification:
      // Ensures candidate is an actual text character enclosed within a bright balloon interior,
      // and not an isolated drawing stroke (sweat drop, shirt fold, face hatching).
      let isSpeechBalloonTextGlyph = false;
      if (
        c.compArea >= 4 &&
        c.compArea <= 700 &&
        c.compW >= 2 &&
        c.compW <= 42 &&
        c.compH >= 3 &&
        c.compH <= 45 &&
        c.aspect >= 0.18 &&
        c.aspect <= 5.5
      ) {
        // Reject 1px-thin needle strokes (sweat drops, shading lines, hair strands):
        const isNeedleStroke = (c.compW <= 1 && c.compH >= 6) || (c.compH <= 1 && c.compW >= 6);
        const isStrokeOrGlyphFill = c.compW <= 24 || c.compH <= 24 || c.fillRatio <= 0.88;

        if (!isNeedleStroke && isStrokeOrGlyphFill && c.fillRatio >= 0.08 && c.surroundBg >= 210) {
          // Clustering Check: dialogue text characters exist in words or lines with neighboring glyphs.
          // Require at least one sibling candidate within dialogue pitch (<= 42px),
          // OR an established standalone text character block (compArea >= 45, surroundBg >= 225).
          const hasSibling = comps.some(
            (other) =>
              other !== c &&
              !other.touchesBorder &&
              other.surroundBg >= 200 &&
              Math.hypot(c.centerX - other.centerX, c.centerY - other.centerY) <= 42,
          );
          if (hasSibling || (c.compArea >= 45 && c.surroundBg >= 225 && c.aspect >= 0.22 && c.aspect <= 4.0)) {
            isSpeechBalloonTextGlyph = true;
          }
        }
      }

      if (
        (isGlyphHalo || isRemnantSpeck || isSpeechBalloonTextGlyph) &&
        totalAddedSoFar + c.compArea <= maxTotalAdded
      ) {
        for (let k = 0; k < c.pixels.length; k++) {
          const pIdx = c.pixels[k];
          nextGrid[pIdx] = 1;
          if (isSpeechBalloonTextGlyph) {
            const py = Math.floor(pIdx / rw);
            const px = pIdx - py * rw;
            for (let dy = -1; dy <= 1; dy++) {
              const ny = py + dy;
              if (ny < 1 || ny >= rh - 1) continue;
              for (let dx = -1; dx <= 1; dx++) {
                const nx = px + dx;
                if (nx < 1 || nx >= rw - 1) continue;
                const ni = ny * rw + nx;
                if (nextGrid[ni] === 0 && luma[ni] >= 140) {
                  nextGrid[ni] = 1;
                }
              }
            }
          }
        }
        totalAddedSoFar += c.compArea;
      }
    }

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

/**
 * Apply Gemini Vision's normalized [ymin, xmin, ymax, xmax] (0..1000) addBoxes and protectBoxes
 * onto an existing AiMaskAuditResult and recompute the diff overlay and stats.
 */
export function applyGeminiMaskReviewToSuggestion(
  audit: AiMaskAuditResult,
  review: GeminiMaskReviewPayload,
  originalCrop?: ImageData | null,
): AiMaskAuditResult {
  const suggestedMask = cloneImageData(audit.suggestedMask);
  const sData = suggestedMask.data;
  const width = suggestedMask.width;
  const height = suggestedMask.height;
  const rect = clampRect(audit.rect, width, height);
  const rw = rect.width;
  const rh = rect.height;

  // Estimate background luma if originalCrop is available so addBoxes snap to strokes when possible
  let luma: Float32Array | null = null;
  if (originalCrop && originalCrop.width === rw && originalCrop.height === rh) {
    luma = new Float32Array(rw * rh);
    for (let i = 0; i < rw * rh; i++) {
      const p = i * 4;
      const yVal =
        0.299 * originalCrop.data[p] +
        0.587 * originalCrop.data[p + 1] +
        0.114 * originalCrop.data[p + 2];
      luma[i] = yVal;
    }
  }

  for (const box of review.addBoxes) {
    const [ymin, xmin, ymax, xmax] = box;
    const boxAreaRatio = ((ymax - ymin) * (xmax - xmin)) / 1_000_000;
    // If originalCrop is present and the region is large, ignore overly broad boxes (> 85% of region)
    // that accidentally enclose the entire panel frame instead of specific missed text glyphs.
    if (luma && rw * rh > 20_000 && boxAreaRatio > 0.85) {
      continue;
    }
    const lx0 = Math.max(1, Math.floor((xmin / 1000) * rw));
    const ly0 = Math.max(1, Math.floor((ymin / 1000) * rh));
    const lx1 = Math.min(rw - 1, Math.ceil((xmax / 1000) * rw));
    const ly1 = Math.min(rh - 1, Math.ceil((ymax / 1000) * rh));
    if (!luma) {
      for (let ly = ly0; ly < ly1; ly++) {
        const rowOff = (rect.y + ly) * width;
        for (let lx = lx0; lx < lx1; lx++) {
          const idx = (rowOff + rect.x + lx) * 4;
          sData[idx] = 255;
          sData[idx + 1] = 55;
          sData[idx + 2] = 80;
          sData[idx + 3] = 150;
        }
      }
      continue;
    }
    // Compute local background median inside this specific addBox so only high-contrast text strokes are masked
    const boxSamples: number[] = [];
    for (let ly = ly0; ly < ly1; ly++) {
      for (let lx = lx0; lx < lx1; lx++) {
        boxSamples.push(luma[ly * rw + lx]);
      }
    }
    const localBoxBg = computeMedian(boxSamples);
    for (let ly = ly0; ly < ly1; ly++) {
      const rowOff = (rect.y + ly) * width;
      for (let lx = lx0; lx < lx1; lx++) {
        const shouldAdd = Math.abs(luma[ly * rw + lx] - localBoxBg) >= 28;
        if (shouldAdd) {
          const idx = (rowOff + rect.x + lx) * 4;
          sData[idx] = 255;
          sData[idx + 1] = 55;
          sData[idx + 2] = 80;
          sData[idx + 3] = 150;
        }
      }
    }
  }

  for (const box of review.protectBoxes) {
    const [ymin, xmin, ymax, xmax] = box;
    const lx0 = Math.max(0, Math.floor((xmin / 1000) * rw));
    const ly0 = Math.max(0, Math.floor((ymin / 1000) * rh));
    const lx1 = Math.min(rw, Math.ceil((xmax / 1000) * rw));
    const ly1 = Math.min(rh, Math.ceil((ymax / 1000) * rh));
    for (let ly = ly0; ly < ly1; ly++) {
      const rowOff = (rect.y + ly) * width;
      for (let lx = lx0; lx < lx1; lx++) {
        const idx = (rowOff + rect.x + lx) * 4;
        sData[idx] = 255;
        sData[idx + 1] = 55;
        sData[idx + 2] = 80;
        sData[idx + 3] = 0;
      }
    }
  }

  const { diffMask, stats } = buildMaskDiffOverlay(
    audit.baseMask,
    suggestedMask,
    rect,
  );

  return {
    ...audit,
    suggestedMask,
    diffMask,
    stats,
    verdict: review.verdict,
    summary: review.summary || audit.summary,
    source: "hybrid-gemini",
    geminiSummary: review.summary,
  };
}

/**
 * Extract an ImageData crop for `rect` from a loaded HTMLImageElement or URL.
 * Zeroes the temporary canvas before returning to prevent memory leaks.
 */
