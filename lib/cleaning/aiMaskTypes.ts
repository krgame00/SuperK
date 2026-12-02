import type { PixelRect } from "./types";

export type AiMaskVerdict = "good" | "under_masked" | "over_masked" | "adjusted";
export type AiMaskViewMode = "diff" | "current" | "ai";

/** Normalized [ymin, xmin, ymax, xmax] in 0..1000 within the selected region rect. */
export type NormalizedRegionBox = [number, number, number, number];

export interface AiMaskDiffStats {
  currentPixels: number;
  suggestedPixels: number;
  addedCount: number;
  removedCount: number;
  keptCount: number;
  matchPercent: number;
}

export interface AiMaskAuditResult {
  regionId: string;
  rect: PixelRect;
  baseMask: ImageData;
  suggestedMask: ImageData;
  diffMask: ImageData;
  stats: AiMaskDiffStats;
  verdict: AiMaskVerdict;
  summary: string;
  source: "local" | "hybrid-gemini";
  geminiSummary?: string;
}

export interface GeminiMaskReviewPayload {
  verdict: AiMaskVerdict;
  summary: string;
  addBoxes: NormalizedRegionBox[];
  protectBoxes: NormalizedRegionBox[];
}

export function cloneImageData(source: ImageData): ImageData {
  return new ImageData(
    new Uint8ClampedArray(source.data),
    source.width,
    source.height,
  );
}

export function clampRect(rect: PixelRect, width: number, height: number): PixelRect {
  const x = Math.max(0, Math.min(width, Math.round(rect.x)));
  const y = Math.max(0, Math.min(height, Math.round(rect.y)));
  const w = Math.max(0, Math.min(width - x, Math.round(rect.width)));
  const h = Math.max(0, Math.min(height - y, Math.round(rect.height)));
  return { x, y, width: w, height: h };
}

export function isMaskPixelActive(data: Uint8ClampedArray, index: number): boolean {
  return data[index + 3] > 0 && data[index + 2] !== 255;
}

export function computeMedian(values: number[]): number {
  if (values.length === 0) return 240;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) * 0.5
    : sorted[mid];
}

/**
 * Build the visual diff ImageData and pixel counts between baseMask and suggestedMask
 * inside the given region rect.
 * - Red (255, 55, 80, 150) = Kept mask pixel (both base and AI agree)
 * - Green (16, 235, 130, 215) = AI Added pixel (under-masked text/remnant)
 * - Sky Blue (45, 185, 255, 205) = AI Removed/Protected pixel (over-masked border/art)
 */
