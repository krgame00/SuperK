import type { MutableRefObject, RefObject } from "react";
import type { BrushMode, MaskPoint } from "@/lib/cleaning/maskEdits";
import {
  applyEditorBrush,
  cloneImageData,
  isExcludedPixel,
} from "@/lib/cleaning/maskCanvas";
import type { PixelRect } from "@/lib/cleaning/types";

export interface MaskStrokeOp {
  points: MaskPoint[];
  radius: number;
  mode: BrushMode;
}

export function setBoundedRegionSnapshotMap(
  map: Map<string, ImageData>,
  key: string,
  data: ImageData,
  maxEntries = 6,
): void {
  if (map.has(key)) map.delete(key);
  map.set(key, data);
  while (map.size > maxEntries) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
    else break;
  }
}

export function applyRegionDisplayMaskInPlace(
  source: ImageData,
  rect: PixelRect | undefined,
): void {
  const sData = source.data;
  const cWidth = source.width;
  const cHeight = source.height;
  const rx0 = rect ? rect.x : 0;
  const ry0 = rect ? rect.y : 0;
  const rx1 = rect ? rect.x + rect.width : 0;
  const ry1 = rect ? rect.y + rect.height : 0;
  for (let y = 0; y < cHeight; y++) {
    const inY = rect !== undefined && y >= ry0 && y < ry1;
    const rowOffset = y * cWidth;
    for (let x = 0; x < cWidth; x++) {
      const index = (rowOffset + x) * 4;
      const activePixel = inY && x >= rx0 && x < rx1 && sData[index] > 16;
      sData[index] = 255;
      sData[index + 1] = 55;
      sData[index + 2] = 80;
      sData[index + 3] = activePixel ? 150 : 0;
    }
  }
}

export function replayMaskStrokeOps(
  base: ImageData,
  ops: MaskStrokeOp[],
  count: number,
): ImageData {
  let current = cloneImageData(base);
  for (let index = 0; index < count && index < ops.length; index++) {
    current = applyEditorBrush(current, ops[index].points, ops[index].radius, ops[index].mode);
  }
  return current;
}

export function fillMaskRegionImageData(current: ImageData, rect: PixelRect): ImageData {
  const updated = cloneImageData(current);
  for (let y = rect.y; y < rect.y + rect.height; y++) {
    for (let x = rect.x; x < rect.x + rect.width; x++) {
      if (x >= 0 && x < updated.width && y >= 0 && y < updated.height) {
        const offset = (y * updated.width + x) * 4;
        updated.data[offset] = 255;
        updated.data[offset + 1] = 55;
        updated.data[offset + 2] = 80;
        updated.data[offset + 3] = 150;
      }
    }
  }
  return updated;
}

export function clearMaskRegionImageData(current: ImageData, rect: PixelRect): ImageData {
  const updated = cloneImageData(current);
  for (let y = rect.y; y < rect.y + rect.height; y++) {
    for (let x = rect.x; x < rect.x + rect.width; x++) {
      if (x >= 0 && x < updated.width && y >= 0 && y < updated.height) {
        const offset = (y * updated.width + x) * 4;
        if (
          (current.data[offset + 3] > 0 && current.data[offset + 2] !== 255) ||
          isExcludedPixel(current, offset)
        ) {
          updated.data[offset] = 255;
          updated.data[offset + 1] = 0;
          updated.data[offset + 2] = 1;
        }
        updated.data[offset + 3] = 0;
      }
    }
  }
  return updated;
}

export function putCanvasImageData(
  canvas: HTMLCanvasElement | null,
  imageData: ImageData,
  dirtyRect?: { x: number; y: number; width: number; height: number } | null,
): void {
  const ctx = canvas?.getContext("2d");
  if (!ctx) return;
  if (dirtyRect && dirtyRect.width > 0 && dirtyRect.height > 0) {
    try {
      ctx.putImageData(
        imageData,
        0,
        0,
        dirtyRect.x,
        dirtyRect.y,
        dirtyRect.width,
        dirtyRect.height,
      );
      return;
    } catch {
      // Fallback to full putImageData if test mock only accepts 3 args
    }
  }
  ctx.putImageData(imageData, 0, 0);
}

export async function loadCachedHtmlImage(
  url: string | undefined,
  cacheRef: MutableRefObject<HTMLImageElement | null>,
  sourceImageRef: RefObject<HTMLImageElement | null>,
  isCurrentDisplay: boolean,
): Promise<HTMLImageElement | null> {
  if (!url) return null;
  if (cacheRef.current && cacheRef.current.naturalWidth > 0) {
    return cacheRef.current;
  }
  if (
    isCurrentDisplay &&
    sourceImageRef.current &&
    sourceImageRef.current.naturalWidth > 0
  ) {
    cacheRef.current = sourceImageRef.current;
    return sourceImageRef.current;
  }
  if (typeof Image === "undefined") return sourceImageRef.current;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      cacheRef.current = img;
      resolve(img);
    };
    img.onerror = () => resolve(isCurrentDisplay ? sourceImageRef.current : null);
    img.src = url;
  });
}
