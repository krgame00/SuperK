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

export interface ApplyCandidateComponentsParams {
  rw: number;
  rh: number;
  currentMaskCount: number;
  candidateAdd: Uint8Array;
  nearMask: Uint8Array;
  luma: Float32Array;
  cleanLuma: Float32Array | null;
  localBgAt: (cx: number, cy: number) => number;
  nextGrid: Uint8Array;
}

/**
 * Connected Component Extraction & Filtering on `candidateAdd`.
 * Rejects components that are too large (character line-art/shading), too elongated (borders/hair),
 * touch outer region borders, or are isolated drawing strokes (wrinkles/sweat drops on clothing/skin),
 * while approving text glyphs in both existing and unmasked speech balloons.
 */
export function applyCandidateComponentsToMask(params: ApplyCandidateComponentsParams): void {
  const {
    rw,
    rh,
    currentMaskCount,
    candidateAdd,
    nearMask,
    luma,
    cleanLuma,
    localBgAt,
    nextGrid,
  } = params;

  const visited = new Uint8Array(rw * rh);
  const maxTotalAdded = Math.max(
    1600,
    Math.min(15000, Math.round(Math.max(currentMaskCount * 0.8, rw * rh * 0.35))),
  );
  let totalAddedSoFar = 0;
  const queue = new Int32Array(rw * rh);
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
      const surroundBg =
        surroundCount > 0
          ? surroundSum / surroundCount
          : localBgAt(Math.round(centerX), Math.round(centerY));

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
}
