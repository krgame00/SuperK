// Leaf geometry type and box extractor shared by bubbleReadingOrder and panelReadingFlowDAG

export interface NormalizedBox {
  top: number;
  left: number;
  bottom: number;
  right: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
}

/**
 * Safely extracts normalized bounding coordinates from a [ymin, xmin, ymax, xmax] array.
 * Tolerates inverted coordinates, floats, and pixel scales.
 */
export function extractNormalizedBox(box: unknown): NormalizedBox | null {
  if (!Array.isArray(box) || box.length < 4) return null;
  const [ymin, xmin, ymax, xmax] = box;
  if (
    typeof ymin !== "number" ||
    typeof xmin !== "number" ||
    typeof ymax !== "number" ||
    typeof xmax !== "number" ||
    !Number.isFinite(ymin) ||
    !Number.isFinite(xmin) ||
    !Number.isFinite(ymax) ||
    !Number.isFinite(xmax)
  ) {
    return null;
  }
  const top = Math.min(ymin, ymax);
  const bottom = Math.max(ymin, ymax);
  const left = Math.min(xmin, xmax);
  const right = Math.max(xmin, xmax);
  const width = Math.max(1, right - left);
  const height = Math.max(1, bottom - top);
  const centerX = left + width / 2;
  const centerY = top + height / 2;

  return { top, left, bottom, right, width, height, centerX, centerY };
}
