export const MIN_ZOOM_SCALE = 0.25;
export const MAX_ZOOM_SCALE = 4.0;
export const ZOOM_PRESETS = [0.25, 0.5, 0.75, 1.0, 1.5, 2.0, 3.0, 4.0] as const;

export interface ZoomState {
  scale: number;
  pan: { x: number; y: number };
}

export function computePaneDimensions(
  rawW: number,
  rawH: number,
  isSplitView: boolean,
): { width: number; height: number } {
  if (!isSplitView) {
    return { width: rawW, height: rawH };
  }
  // 2 equal columns with p-2 (16px total) and gap-3 (12px) => reserved ~28px horizontal, 16px vertical
  return {
    width: Math.max(200, Math.floor((rawW - 28) / 2)),
    height: Math.max(200, rawH - 16),
  };
}

export function clampZoomScale(val: number, fitScale: number): number {
  const minScale = Math.min(MIN_ZOOM_SCALE, fitScale);
  return Math.max(minScale, Math.min(MAX_ZOOM_SCALE, val));
}

export function clampZoomPan(
  nextPan: { x: number; y: number },
  targetScale: number,
  container: Pick<HTMLElement, "clientWidth" | "clientHeight"> | null,
  imageNaturalWidth: number | undefined,
  imageNaturalHeight: number | undefined,
  isSplitView: boolean,
): { x: number; y: number } {
  if (!container || !imageNaturalWidth || !imageNaturalHeight) return nextPan;

  const { width: cWidth, height: cHeight } = computePaneDimensions(
    container.clientWidth || 800,
    container.clientHeight || 1000,
    isSplitView,
  );
  const scaledW = imageNaturalWidth * targetScale;
  const scaledH = imageNaturalHeight * targetScale;

  const margin = 40;
  let { x, y } = nextPan;

  if (scaledW <= cWidth) {
    x = (cWidth - scaledW) / 2;
  } else {
    const minX = cWidth - scaledW - margin;
    const maxX = margin;
    x = Math.max(minX, Math.min(maxX, x));
  }

  if (scaledH <= cHeight) {
    y = (cHeight - scaledH) / 2;
  } else {
    const minY = cHeight - scaledH - margin;
    const maxY = margin;
    y = Math.max(minY, Math.min(maxY, y));
  }

  return { x, y };
}

export function computeFocalZoomState(
  prev: ZoomState,
  clampedTarget: number,
  container: HTMLElement | null,
  imageNaturalWidth: number | undefined,
  imageNaturalHeight: number | undefined,
  isSplitView: boolean,
  focalPoint?: { x: number; y: number },
): ZoomState {
  const { width: paneW, height: paneH } = computePaneDimensions(
    container ? (container.clientWidth || 800) : 800,
    container ? (container.clientHeight || 1000) : 1000,
    isSplitView,
  );
  const cx = focalPoint?.x ?? paneW / 2;
  const cy = focalPoint?.y ?? paneH / 2;

  const pixelX = (cx - prev.pan.x) / prev.scale;
  const pixelY = (cy - prev.pan.y) / prev.scale;

  const nextX = cx - pixelX * clampedTarget;
  const nextY = cy - pixelY * clampedTarget;

  return {
    scale: clampedTarget,
    pan: clampZoomPan(
      { x: nextX, y: nextY },
      clampedTarget,
      container,
      imageNaturalWidth,
      imageNaturalHeight,
      isSplitView,
    ),
  };
}

export function resolveEventFocalPoint(
  e: { target: EventTarget | null; clientX: number; clientY: number },
  container: HTMLElement | null,
  isSplitView: boolean,
): { x: number; y: number } {
  if (isSplitView) {
    const target = e.target as HTMLElement | null;
    const paneEl = target?.closest?.(
      '[data-testid="split-view-translated-pane"], [data-testid="split-view-original-pane"]',
    ) as HTMLElement | null;
    if (paneEl) {
      const pRect = paneEl.getBoundingClientRect();
      return {
        x: e.clientX - pRect.left,
        y: e.clientY - pRect.top,
      };
    }
    const { width, height } = computePaneDimensions(
      container?.clientWidth || 800,
      container?.clientHeight || 1000,
      true,
    );
    return { x: width / 2, y: height / 2 };
  }

  const rect = container?.getBoundingClientRect();
  return {
    x: rect ? e.clientX - rect.left : e.clientX,
    y: rect ? e.clientY - rect.top : e.clientY,
  };
}
