export const AUTO_FIT_CONTOUR_STORAGE_KEY = "superk:auto-fit-contour";

function readContourFitRaw(): string | null {
  try {
    if (typeof globalThis !== "undefined" && globalThis.localStorage) {
      return globalThis.localStorage.getItem(AUTO_FIT_CONTOUR_STORAGE_KEY);
    }
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage.getItem(AUTO_FIT_CONTOUR_STORAGE_KEY);
    }
  } catch {
    return null;
  }
  return null;
}

export function isAutoFitBubbleContourEnabled(): boolean {
  const raw = readContourFitRaw();
  if (raw === "0" || raw === "false") return false;
  return true;
}

export function resolveEffectiveScanlineRatios(
  scanlineRatios?: number[],
): number[] | undefined {
  return isAutoFitBubbleContourEnabled() ? scanlineRatios : undefined;
}
