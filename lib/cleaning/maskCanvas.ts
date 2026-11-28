// Pure canvas/brush helpers for the mask editor, extracted from
// components/cleaning/MaskEditor.tsx (God-file split Wave 1). These operate
// on ImageData/canvas primitives only and hold no React or service state.

import { applyBrush, type BrushMode, type MaskPoint } from "@/lib/cleaning/maskEdits";
import type { CleaningRegion } from "@/lib/cleaning/types";
import type { PixelRect } from "@/lib/cleaning/types";

export function maskHasPixels(mask: ImageData, rect: PixelRect): boolean {
  for (let y = Math.max(0, rect.y); y < Math.min(mask.height, rect.y + rect.height); y++) {
    for (let x = Math.max(0, rect.x); x < Math.min(mask.width, rect.x + rect.width); x++) {
      const offset = (y * mask.width + x) * 4;
      if (mask.data[offset + 3] > 0 && mask.data[offset + 2] !== 255) return true;
    }
  }
  return false;
}

export function maskOverflow(mask: ImageData, rect: PixelRect): number {
  let overflow = 0;
  const data = mask.data;
  const width = mask.width;
  const height = mask.height;
  const rx = rect.x;
  const ry = rect.y;
  const rxEnd = rx + rect.width - 1;
  const ryEnd = ry + rect.height - 1;
  for (let y = 0; y < height; y++) {
    const rowOffset = y * width;
    const yOver = Math.max(ry - y, y - ryEnd);
    for (let x = 0; x < width; x++) {
      if (data[(rowOffset + x) * 4 + 3] === 0) continue;
      const xOver = Math.max(rx - x, x - rxEnd);
      const maxOver = xOver > yOver ? xOver : yOver;
      if (maxOver > overflow) overflow = maxOver;
    }
  }
  return overflow;
}

export function normalizeDisplayMask(mask: ImageData, rect: PixelRect): ImageData {
  const normalized = cloneImageData(mask);
  const data = normalized.data;
  const width = mask.width;
  const height = mask.height;
  const rx = rect.x;
  const ry = rect.y;
  const rxEnd = rx + rect.width;
  const ryEnd = ry + rect.height;
  for (let y = 0; y < height; y++) {
    const rowOffset = y * width;
    const outY = y < ry || y >= ryEnd;
    for (let x = 0; x < width; x++) {
      if (outY || x < rx || x >= rxEnd) {
        data[(rowOffset + x) * 4 + 3] = 0;
      }
    }
  }
  return normalized;
}

export async function encodeAuthorizedMask(mask: ImageData, rect: PixelRect, restoreOnly = false, excludedOnly = false): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = mask.width;
  canvas.height = mask.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("สร้าง Mask ไม่สำเร็จ");
  const grayscale = context.createImageData(mask.width, mask.height);
  const gData = grayscale.data;
  const mData = mask.data;
  const width = mask.width;
  const height = mask.height;
  for (let i = 3, len = gData.length; i < len; i += 4) {
    gData[i] = 255;
  }
  const minY = Math.max(0, rect.y);
  const maxY = Math.min(height, rect.y + rect.height);
  const minX = Math.max(0, rect.x);
  const maxX = Math.min(width, rect.x + rect.width);
  for (let y = minY; y < maxY; y++) {
    const rowOffset = y * width;
    for (let x = minX; x < maxX; x++) {
      const index = (rowOffset + x) * 4;
      const selected = excludedOnly
        ? isExcludedPixel(mask, index)
        : restoreOnly
          ? mData[index + 2] === 255
          : mData[index + 2] !== 255;
      if (selected && (excludedOnly || mData[index + 3] > 0)) {
        gData[index] = 255;
        gData[index + 1] = 255;
        gData[index + 2] = 255;
      }
    }
  }
  context.putImageData(grayscale, 0, 0);
  try {
    return await canvasToBlob(canvas);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export function isRecoveredResult(value: unknown): value is { recoveredRegionId: string; regions: CleaningRegion[] } {
  return typeof value === "object" && value !== null &&
    "recoveredRegionId" in value && typeof value.recoveredRegionId === "string" &&
    "regions" in value && Array.isArray(value.regions);
}

export function loadMaskImage(url: string): Promise<ImageData> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onerror = () => reject(new Error("โหลด Mask ที่เสนอใหม่ไม่สำเร็จ"));
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d");
      if (!context) return reject(new Error("อ่าน Mask ที่เสนอใหม่ไม่สำเร็จ"));
      context.drawImage(image, 0, 0);
      const data = context.getImageData(0, 0, canvas.width, canvas.height);
      canvas.width = 0;
      canvas.height = 0;
      for (let i = 0; i < data.data.length; i += 4) {
        const alpha = data.data[i] > 16 ? 150 : 0;
        data.data[i] = 255;
        data.data[i + 1] = 55;
        data.data[i + 2] = 80;
        data.data[i + 3] = alpha;
      }
      resolve(data);
    };
    image.src = url;
  });
}


export function cloneImageData(imageData: ImageData): ImageData {
  return new ImageData(
    new Uint8ClampedArray(imageData.data),
    imageData.width,
    imageData.height,
  );
}

export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Unable to encode mask."));
    }, "image/png");
  });
}

export function interpolateBrushPoints(from: MaskPoint, to: MaskPoint, radius: number): MaskPoint[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  const step = Math.max(1, radius * 0.35);
  if (distance <= step) return [to];
  const steps = Math.ceil(distance / step);
  const points: MaskPoint[] = [];
  for (let i = 1; i <= steps; i++) {
    points.push({
      x: from.x + (dx * i) / steps,
      y: from.y + (dy * i) / steps,
    });
  }
  return points;
}

export function applyEditorBrushInPlace(
  mask: ImageData,
  points: MaskPoint[],
  radius: number,
  mode: BrushMode,
): { x: number; y: number; width: number; height: number } | null {
  const activeRadius = Math.max(1, Math.round(radius));
  const rSq = activeRadius * activeRadius;
  const width = mask.width;
  const height = mask.height;
  const data = mask.data;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (const point of points) {
    const centerX = Math.round(point.x);
    const centerY = Math.round(point.y);
    const startX = Math.max(0, centerX - activeRadius);
    const endX = Math.min(width - 1, centerX + activeRadius);
    const startY = Math.max(0, centerY - activeRadius);
    const endY = Math.min(height - 1, centerY + activeRadius);

    if (startX <= endX && startY <= endY) {
      if (startX < minX) minX = startX;
      if (endX > maxX) maxX = endX;
      if (startY < minY) minY = startY;
      if (endY > maxY) maxY = endY;
    }

    for (let y = startY; y <= endY; y += 1) {
      const dy = y - centerY;
      const dySq = dy * dy;
      const rowOffset = y * width;
      for (let x = startX; x <= endX; x += 1) {
        const dx = x - centerX;
        if (dx * dx + dySq > rSq) continue;
        const offset = (rowOffset + x) * 4;
        if (mode === "paint") {
          data[offset] = 255;
          data[offset + 1] = 70;
          data[offset + 2] = 90;
          data[offset + 3] = 255;
        } else if (mode === "restore") {
          data[offset] = 45;
          data[offset + 1] = 145;
          data[offset + 2] = 255;
          data[offset + 3] = 150;
        } else {
          const wasActiveOrExcluded =
            (data[offset + 3] > 0 && data[offset + 2] !== 255) || isExcludedPixel(mask, offset);
          if (wasActiveOrExcluded) {
            data[offset] = 255;
            data[offset + 1] = 0;
            data[offset + 2] = 1;
            data[offset + 3] = 0;
          } else {
            data[offset] = 255;
            data[offset + 1] = 70;
            data[offset + 2] = 90;
            data[offset + 3] = 0;
          }
        }
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

export function applyEditorBrush(mask: ImageData, points: MaskPoint[], radius: number, mode: BrushMode): ImageData {
  if (mode === "paint") return applyBrush(mask, points, radius, mode);
  const updated = cloneImageData(mask);
  applyEditorBrushInPlace(updated, points, radius, mode);
  return updated;
}
export function hasRestorePixels(mask: ImageData, rect: PixelRect): boolean {
  for (let y = Math.max(0, rect.y); y < Math.min(mask.height, rect.y + rect.height); y++) {
    for (let x = Math.max(0, rect.x); x < Math.min(mask.width, rect.x + rect.width); x++) {
      const offset = (y * mask.width + x) * 4;
      if (mask.data[offset + 2] === 255 && mask.data[offset + 3] > 0) return true;
    }
  }
  return false;
}

export function isExcludedPixel(mask: ImageData, offset: number): boolean {
  return mask.data[offset] === 255 && mask.data[offset + 1] === 0 && mask.data[offset + 2] === 1 && mask.data[offset + 3] === 0;
}

export function hasExcludedPixels(mask: ImageData, rect: PixelRect): boolean {
  for (let y = Math.max(0, rect.y); y < Math.min(mask.height, rect.y + rect.height); y++) {
    for (let x = Math.max(0, rect.x); x < Math.min(mask.width, rect.x + rect.width); x++) {
      if (isExcludedPixel(mask, (y * mask.width + x) * 4)) return true;
    }
  }
  return false;
}
