// Overlay listener lifecycle registry. Document-level listeners register
// their detach function here per container; stale entries (containers
// removed by page switches) are pruned and cleaned up on the next apply.

const overlayCleanups = new Map<Element, () => void>();
const elementOverlayCleanups = new WeakMap<Element, () => void>();

export { overlayCleanups };

export const setElementOverlayCleanup = (element: Element, cleanup: () => void): void => {
  elementOverlayCleanups.set(element, cleanup);
};

export const runElementOverlayCleanup = (element: Element): void => {
  const cleanup = elementOverlayCleanups.get(element);
  if (cleanup) {
    elementOverlayCleanups.delete(element);
    cleanup();
  }
};

export const pruneOverlayCleanups = (): void => {
  for (const [element, cleanup] of overlayCleanups) {
    if (!element.isConnected) {
      cleanup();
      overlayCleanups.delete(element);
    }
  }
};
