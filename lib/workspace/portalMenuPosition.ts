export interface PortalAnchorRect {
  bottom: number;
  right: number;
  width: number;
  height: number;
}

export function computeAnchoredPortalPosition(
  triggerRect: PortalAnchorRect,
  viewportWidth: number,
  viewportHeight: number,
  panelWidth: number,
  margin = 8,
): { top: number; right: number } {
  if (triggerRect.width === 0 && triggerRect.height === 0) {
    return { top: 54, right: 16 };
  }
  const effectiveWidth = Math.min(panelWidth, Math.max(0, viewportWidth - margin * 2));
  const maxRight = Math.max(margin, Math.round(viewportWidth - effectiveWidth - margin));
  const desiredRight = Math.round(viewportWidth - triggerRect.right);
  const maxTop = Math.max(margin, viewportHeight - 80);
  return {
    top: Math.max(margin, Math.min(maxTop, Math.round(triggerRect.bottom + 6))),
    right: Math.max(margin, Math.min(maxRight, desiredRight)),
  };
}
