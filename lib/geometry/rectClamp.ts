export interface RectBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Rounds coordinates and clamps width/height strictly within [0, bounds].
 * May return zero width or height when the rectangle lies outside the bounds.
 */
export function clampRectToBounds<T extends RectBounds>(
  rect: T,
  boundsWidth: number,
  boundsHeight: number,
): RectBounds {
  const x = Math.max(0, Math.min(boundsWidth, Math.round(rect.x)));
  const y = Math.max(0, Math.min(boundsHeight, Math.round(rect.y)));
  const width = Math.max(0, Math.min(boundsWidth - x, Math.round(rect.width)));
  const height = Math.max(0, Math.min(boundsHeight - y, Math.round(rect.height)));
  return { x, y, width, height };
}

/**
 * Clamps rectangle corners [x0, y0, x1, y1] within [0, bounds] and returns
 * `undefined` if the resulting intersection has zero width or height.
 */
export function clampNonEmptyRect<T extends RectBounds>(
  rect: T,
  boundsWidth: number,
  boundsHeight: number,
): RectBounds | undefined {
  const x0 = Math.max(0, Math.min(boundsWidth, Math.round(rect.x)));
  const y0 = Math.max(0, Math.min(boundsHeight, Math.round(rect.y)));
  const x1 = Math.max(x0, Math.min(boundsWidth, Math.round(rect.x + rect.width)));
  const y1 = Math.max(y0, Math.min(boundsHeight, Math.round(rect.y + rect.height)));
  if (x1 - x0 <= 0 || y1 - y0 <= 0) return undefined;
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/**
 * Clamps rectangle origin and size within bounds while keeping at least 1x1 size.
 */
export function clampMinOneRect<T extends RectBounds>(
  rect: T,
  boundsWidth: number,
  boundsHeight: number,
): RectBounds {
  const x = Math.max(0, Math.min(rect.x, boundsWidth - 1));
  const y = Math.max(0, Math.min(rect.y, boundsHeight - 1));
  const width = Math.max(1, Math.min(rect.width, boundsWidth - x));
  const height = Math.max(1, Math.min(rect.height, boundsHeight - y));
  return { x, y, width, height };
}
