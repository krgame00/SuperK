import type { PixelRect } from "./types";
import {
  clampRect,
  cloneImageData,
  isMaskPixelActive,
  type AiMaskDiffStats,
  type AiMaskVerdict,
} from "./aiMaskTypes";

export function buildMaskDiffOverlay(
  baseMask: ImageData,
  suggestedMask: ImageData,
  rect: PixelRect,
): { diffMask: ImageData; stats: AiMaskDiffStats } {
  const diffMask = cloneImageData(baseMask);
  const bData = baseMask.data;
  const sData = suggestedMask.data;
  const dData = diffMask.data;
  const width = baseMask.width;
  const height = baseMask.height;
  const clamped = clampRect(rect, width, height);

  let currentPixels = 0;
  let suggestedPixels = 0;
  let addedCount = 0;
  let removedCount = 0;
  let keptCount = 0;

  for (let y = clamped.y; y < clamped.y + clamped.height; y++) {
    const rowOffset = y * width;
    for (let x = clamped.x; x < clamped.x + clamped.width; x++) {
      const idx = (rowOffset + x) * 4;
      const wasActive = isMaskPixelActive(bData, idx);
      const nowActive = isMaskPixelActive(sData, idx);
      if (wasActive) currentPixels += 1;
      if (nowActive) suggestedPixels += 1;

      if (wasActive && nowActive) {
        keptCount += 1;
        dData[idx] = 255;
        dData[idx + 1] = 55;
        dData[idx + 2] = 80;
        dData[idx + 3] = 145;
      } else if (!wasActive && nowActive) {
        addedCount += 1;
        dData[idx] = 16;
        dData[idx + 1] = 235;
        dData[idx + 2] = 130;
        dData[idx + 3] = 215;
      } else if (wasActive && !nowActive) {
        removedCount += 1;
        dData[idx] = 45;
        dData[idx + 1] = 185;
        dData[idx + 2] = 255;
        dData[idx + 3] = 205;
      } else {
        dData[idx] = 255;
        dData[idx + 1] = 55;
        dData[idx + 2] = 80;
        dData[idx + 3] = 0;
      }
    }
  }

  const union = keptCount + addedCount + removedCount;
  const matchPercent = union > 0 ? Math.round((keptCount / union) * 100) : 100;

  return {
    diffMask,
    stats: {
      currentPixels,
      suggestedPixels,
      addedCount,
      removedCount,
      keptCount,
      matchPercent,
    },
  };
}

export function summarizeMaskStats(stats: AiMaskDiffStats): {
  verdict: AiMaskVerdict;
  summary: string;
} {
  const { addedCount, removedCount } = stats;
  if (addedCount < 8 && removedCount < 8) {
    return {
      verdict: "good",
      summary: "Mask เดิมคลุมพื้นที่ตัวอักษรได้พอดีแล้ว ไม่พบจุดตกหล่นหรือล้ำขอบที่มีนัยสำคัญ",
    };
  }
  if (addedCount >= 8 && removedCount >= 8) {
    return {
      verdict: "adjusted",
      summary: `AI แนะนำเก็บขอบตัวอักษรเพิ่ม +${addedCount.toLocaleString()} px (สีเขียว) และเว้นขอบที่กินเกิน -${removedCount.toLocaleString()} px (สีฟ้า)`,
    };
  }
  if (addedCount >= 8) {
    return {
      verdict: "under_masked",
      summary: `AI พบขอบตัวอักษรหรือเศษหมึกที่ Mask เดิมยังคลุมไม่หมด +${addedCount.toLocaleString()} px (สีเขียว)`,
    };
  }
  return {
    verdict: "over_masked",
    summary: `AI พบจุดที่ Mask เดิมล้ำเส้นกรอบหรือพื้นหลังเกินจำเป็น -${removedCount.toLocaleString()} px (สีฟ้า)`,
  };
}

/**
 * Local Smart Mask Auditor:
 * Inspects the original image crop, optional cleaned image crop, and current mask
 * within `rect` to propose pixel-accurate additions (under-masked glyph strokes/halos)
 * and removals (over-masked perimeter/border bleed).
 */

export function extractImageRegionCrop(
  image: HTMLImageElement | null,
  rect: PixelRect,
): ImageData | null {
  if (!image || !image.naturalWidth || !image.naturalHeight) return null;
  const clamped = clampRect(rect, image.naturalWidth, image.naturalHeight);
  if (clamped.width <= 0 || clamped.height <= 0) return null;
  const canvas = document.createElement("canvas");
  canvas.width = clamped.width;
  canvas.height = clamped.height;
  try {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(
      image,
      clamped.x,
      clamped.y,
      clamped.width,
      clamped.height,
      0,
      0,
      clamped.width,
      clamped.height,
    );
    return ctx.getImageData(0, 0, clamped.width, clamped.height);
  } catch {
    return null;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Extract a cropped region from a full-canvas mask ImageData.
 */
export function extractMaskRegionCrop(
  mask: ImageData | null | undefined,
  rect: PixelRect,
): ImageData | null {
  if (!mask || mask.width <= 0 || mask.height <= 0) return null;
  const clamped = clampRect(rect, mask.width, mask.height);
  if (clamped.width <= 0 || clamped.height <= 0) return null;
  const cw = clamped.width;
  const ch = clamped.height;
  const mw = mask.width;
  const mData = mask.data;
  const cropData = new Uint8ClampedArray(cw * ch * 4);
  for (let cy = 0; cy < ch; cy++) {
    const gy = clamped.y + cy;
    const srcRow = gy * mw;
    const dstRow = cy * cw;
    for (let cx = 0; cx < cw; cx++) {
      const gx = clamped.x + cx;
      const srcIdx = (srcRow + gx) * 4;
      const dstIdx = (dstRow + cx) * 4;
      cropData[dstIdx] = mData[srcIdx];
      cropData[dstIdx + 1] = mData[srcIdx + 1];
      cropData[dstIdx + 2] = mData[srcIdx + 2];
      cropData[dstIdx + 3] = mData[srcIdx + 3];
    }
  }
  return new ImageData(cropData, cw, ch);
}

/**
 * Splice a cropped mask ImageData back into a full-canvas mask ImageData within `rect`.
 */
export function spliceMaskRegionCrop(
  fullMask: ImageData,
  cropMask: ImageData,
  rect: PixelRect,
): ImageData {
  const result = cloneImageData(fullMask);
  const clamped = clampRect(rect, fullMask.width, fullMask.height);
  const cw = Math.min(clamped.width, cropMask.width);
  const ch = Math.min(clamped.height, cropMask.height);
  const mw = fullMask.width;
  const cropW = cropMask.width;
  const fData = result.data;
  const cData = cropMask.data;
  for (let cy = 0; cy < ch; cy++) {
    const gy = clamped.y + cy;
    const srcRow = cy * cropW;
    const dstRow = gy * mw;
    for (let cx = 0; cx < cw; cx++) {
      const gx = clamped.x + cx;
      const srcIdx = (srcRow + cx) * 4;
      const dstIdx = (dstRow + gx) * 4;
      fData[dstIdx] = cData[srcIdx];
      fData[dstIdx + 1] = cData[srcIdx + 1];
      fData[dstIdx + 2] = cData[srcIdx + 2];
      fData[dstIdx + 3] = cData[srcIdx + 3];
    }
  }
  return result;
}

/**
 * Create a compact 3-panel comparison strip (Original | Current Red Mask | Cleaned)
 * encoded as a base64 PNG string for Gemini Vision inspection.
 */
export function buildRegionComparisonStripBase64(params: {
  rect: PixelRect;
  originalCrop: ImageData | null;
  cleanedCrop: ImageData | null;
  maskData: ImageData;
}): { base64: string; mimeType: string } | null {
  const { rect, originalCrop, cleanedCrop, maskData } = params;
  if (!originalCrop || originalCrop.width <= 0 || originalCrop.height <= 0) {
    return null;
  }
  const rw = originalCrop.width;
  const rh = originalCrop.height;
  const gap = 8;
  const headerH = 22;
  const totalW = rw * 3 + gap * 2;
  const totalH = rh + headerH;

  const canvas = document.createElement("canvas");
  canvas.width = totalW;
  canvas.height = totalH;
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#111827";
    ctx.fillRect(0, 0, totalW, totalH);

    // Put Panel 1: Original
    ctx.putImageData(originalCrop, 0, headerH);

    // Put Panel 2: Original + Red Mask Overlay
    const overlayCrop = new ImageData(
      new Uint8ClampedArray(originalCrop.data),
      rw,
      rh,
    );
    const oData = overlayCrop.data;
    const mData = maskData.data;
    const fullW = maskData.width;
    for (let ly = 0; ly < rh; ly++) {
      const gy = rect.y + ly;
      if (gy < 0 || gy >= maskData.height) continue;
      for (let lx = 0; lx < rw; lx++) {
        const gx = rect.x + lx;
        if (gx < 0 || gx >= fullW) continue;
        const mIdx = (gy * fullW + gx) * 4;
        if (isMaskPixelActive(mData, mIdx)) {
          const cIdx = (ly * rw + lx) * 4;
          oData[cIdx] = Math.round(oData[cIdx] * 0.35 + 255 * 0.65);
          oData[cIdx + 1] = Math.round(oData[cIdx + 1] * 0.35 + 40 * 0.65);
          oData[cIdx + 2] = Math.round(oData[cIdx + 2] * 0.35 + 70 * 0.65);
        }
      }
    }
    ctx.putImageData(overlayCrop, rw + gap, headerH);

    // Put Panel 3: Cleaned (or Original if cleanedCrop not loaded)
    ctx.putImageData(cleanedCrop ?? originalCrop, (rw + gap) * 2, headerH);

    const dataUrl = canvas.toDataURL("image/png");
    const commaIdx = dataUrl.indexOf(",");
    if (commaIdx < 0) return null;
    return {
      base64: dataUrl.slice(commaIdx + 1),
      mimeType: "image/png",
    };
  } catch {
    return null;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}
