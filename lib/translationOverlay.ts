import { repairExcludedScriptText } from "./languagePolicy";

export { repairExcludedScriptText };
import { readPageImageLayers } from "./editing/imageLayerStore";
import type {
  TranslatedBubble,
  OverlayTextStyle,
  OverlayAdjustment,
  BubbleProportionalLayout,
} from "./overlay/overlayTypes";

export type { TranslatedBubble, OverlayTextStyle, OverlayAdjustment, BubbleProportionalLayout };
import { downloadTranslatedImage, type ExportCanvasMimeType } from "./overlay/exportTranslatedImage";

export { downloadTranslatedImage, type ExportCanvasMimeType } from "./overlay/exportTranslatedImage";
import {
  defaultReviewApiKeyProvider,
  type ReviewApiKeyProvider,
} from "./overlay/qualityReviewActions";
import { createSelectionChrome } from "./overlay/selectionChrome";
import { pruneOverlayCleanups } from "./overlay/overlayLifecycle";
import {
  compactOverlayPageKey,
  readPageOverlayAdjustments,
} from "./overlay/overlayAdjustmentStore";
import { resolveCanvasFontFamily } from "./overlay/canvasFont";
import { enrichAndOrganizePageBubbles } from "./overlay/preparePageBubbles";
import { mountOverlayBubble } from "./overlay/mountOverlayBubble";

export { fitTextForBubble, layoutBubbleAtFixedFont, wrapTextForBubble } from "./overlay/bubbleTextFit";
export type { BubbleTextFit } from "./overlay/bubbleTextFit";
export {
  bubbleKeyOf,
  clearAllAdjustments,
  clearPageAdjustments,
  compactOverlayPageKey,
  readOverlayAdjustments,
  readPageOverlayAdjustments,
  saveOverlayAdjustments,
  syncPageOverlayAdjustments,
} from "./overlay/overlayAdjustmentStore";
export {
  fitTextInAdaptiveBubble,
  getReadableMinimumFontSize,
  growBubbleFrameToFit,
  measureBubbleRenderFit,
  measureTextLinesWidth,
  minimumBubbleWidthAtFixedFont,
} from "./overlay/bubbleTextFit";
export type { AdaptiveBubbleLayout } from "./overlay/bubbleTextFit";
export { estimateSourceTextTiltAngle, snapRotationToRightAngle } from "./overlay/sourceGeometry";
export { resolveBubbleFontFamily, resolveCanvasFontFamily } from "./overlay/canvasFont";

const WORD_WRAP_LOCALES: Record<string, string> = {
  thai: "th",
  ไทย: "th",
  english: "en",
  japanese: "ja",
  korean: "ko",
  chinese: "zh",
};

const wordWrapLocaleOf = (language?: string): string => {
  const normalized = language?.trim().toLowerCase();
  if (!normalized) return "th";
  return WORD_WRAP_LOCALES[normalized] ?? normalized;
};

// Each applyTranslationOverlay bumps its container's generation; a paint
// whose generation is no longer current (page switched underneath it) must
// bail instead of repainting the previous page over the current one.
const overlayGenerations = new WeakMap<Element, number>();

export interface ApplyTranslationOverlayOptions {
  bubbles: TranslatedBubble[];
  viewMode: "single" | "scroll" | "offscreen";
  currentPage: number;
  setTranslationResult: (msg: string | null) => void;
  onComplete?: (dataUrl: string) => void;
  textStyleRef?: React.MutableRefObject<OverlayTextStyle>;
  containerOverride?: Element;
  pageKeyOverride?: string;
  onBubblesMutated?: () => void;
  targetLanguage?: string;
  reviewApiKeyProvider?: ReviewApiKeyProvider;
  exportMimeType?: ExportCanvasMimeType;
}

export function applyTranslationOverlay(options: ApplyTranslationOverlayOptions): Promise<void>;
export async function applyTranslationOverlay(
  bubbles: TranslatedBubble[],
  viewMode: "single" | "scroll" | "offscreen",
  currentPage: number,
  setTranslationResult: (msg: string | null) => void,
  onComplete?: (dataUrl: string) => void,
  textStyleRef?: React.MutableRefObject<OverlayTextStyle>,
  containerOverride?: Element,
  pageKeyOverride?: string,
  onBubblesMutated?: () => void,
  targetLanguage?: string,
): Promise<void>;
/** @deprecated positional signature kept for legacy callers; prefer the options object. */
export async function applyTranslationOverlay(
  argsOrBubbles: ApplyTranslationOverlayOptions | TranslatedBubble[],
  ...rest: unknown[]
): Promise<void> {
  const options = Array.isArray(argsOrBubbles)
    ? {
        bubbles: argsOrBubbles,
        viewMode: rest[0] as "single" | "scroll" | "offscreen",
        currentPage: rest[1] as number,
        setTranslationResult: rest[2] as (msg: string | null) => void,
        onComplete: rest[3] as ((dataUrl: string) => void) | undefined,
        textStyleRef: rest[4] as React.MutableRefObject<OverlayTextStyle> | undefined,
        containerOverride: rest[5] as Element | undefined,
        pageKeyOverride: rest[6] as string | undefined,
        onBubblesMutated: rest[7] as (() => void) | undefined,
        targetLanguage: (rest[8] as string | undefined) ?? "th",
      }
    : argsOrBubbles;
  const {
    bubbles,
    viewMode,
    currentPage,
    onComplete,
    textStyleRef,
    containerOverride,
    pageKeyOverride,
    onBubblesMutated,
    targetLanguage = "th",
    reviewApiKeyProvider = defaultReviewApiKeyProvider,
    exportMimeType = "image/jpeg",
  } = options;
  const effectiveTarget = (targetLanguage && targetLanguage.trim()) || "th";
  const wordWrapLocale = wordWrapLocaleOf(effectiveTarget);
  let container: Element | null | undefined = containerOverride;
  if (!container && viewMode === "offscreen") {
    container = document.getElementById("offscreen-container");
  } else if (!container && viewMode === "scroll") {
    container = document.querySelector(`#spage-${currentPage}`);
  } else if (!container) {
    container = document.getElementById("pageContainer");
  }

  if (!container) return;

  const generation = (overlayGenerations.get(container) ?? 0) + 1;
  overlayGenerations.set(container, generation);
  const isStaleOverlay = () => overlayGenerations.get(container) !== generation;

  // Detach document listeners left behind by overlays whose containers were
  // removed (page switches remount #pageContainer).
  pruneOverlayCleanups();

  container.querySelectorAll(".tl-overlay,.tl-canvas").forEach((el) => {
    if (typeof (el as unknown as { _cleanupListeners?: () => void })._cleanupListeners === "function") {
      (el as unknown as { _cleanupListeners: () => void })._cleanupListeners();
    }
    el.remove();
  });
  const img = container.querySelector("img");
  if (!img) return;
  img.ondragstart = (e) => e.preventDefault();

  // Saved empty edits retain their geometry so users can select and refill them.
  const pageKey = pageKeyOverride ?? `page-${currentPage}`;
  const pageImageLayers = readPageImageLayers(pageKey);
  const real = bubbles.filter(
    (b) => b && !b.deleted && !b.hidden && ((b.t ?? b.translated ?? "").trim() || b.layoutAdjustment),
  );
  if (real.length === 0 && pageImageLayers.length === 0) {
    if (onComplete) {
      setTimeout(() => {
        const url = downloadTranslatedImage(viewMode, currentPage, "", true, container, exportMimeType);
        if (url) onComplete(url);
      }, 0);
    }
    return;
  }

  const paint = async (attempt = 0) => {
    // A newer apply on this container must win — bail without touching the DOM.
    if (isStaleOverlay()) return;
    // Repaints (duplicate bubble, style change) must replace the previous
    // layer — otherwise every duplicate click stacks another full overlay
    // and leaks its document-level listeners.
    container.querySelectorAll(".tl-overlay,.tl-canvas").forEach((el) => {
      const cleanup = (el as unknown as { _cleanupListeners?: () => void })._cleanupListeners;
      if (typeof cleanup === "function") cleanup();
      el.remove();
    });

    const currentTextStyle = textStyleRef?.current || {
      fontFamily: "Itim, sans-serif",
      textColor: "#000000",
      textOutline: "#FFFFFF",
      fontSizeMultiplier: 1.0,
    };
    const resolvedFontFam = resolveCanvasFontFamily(currentTextStyle.fontFamily);
    let sourceFontLoaded = false;
    try {
      await document.fonts.load(`bold 16px ${resolvedFontFam}`);
      sourceFontLoaded =
        typeof document.fonts.check === "function" &&
        document.fonts.check(`bold 100px ${resolvedFontFam}`);
    } catch {
      // Font loading is best-effort; measurement falls back below.
    }
    if (isStaleOverlay()) return;
    if (!img.naturalWidth && !img.complete && attempt < 25) {
      const onLoad = () => {
        clearTimeout(timer);
        void paint(attempt + 1);
      };
      const timer = setTimeout(() => {
        img.removeEventListener("load", onLoad);
        void paint(attempt + 1);
      }, 50);
      img.addEventListener("load", onLoad, { once: true });
      return;
    }
    const iw = img.naturalWidth || img.offsetWidth;
    const ih = img.naturalHeight || img.offsetHeight;
    if (!iw || !ih) {
      // Undecodable images never gain dimensions — retry briefly, then give
      // up instead of looping forever (callers re-render on the next change).
      if (attempt < 50) setTimeout(() => paint(attempt + 1), 100);
      return;
    }

    // Adjustments are keyed by page URL — keying by array index re-mapped
    // every saved position whenever pages were reordered or deleted.
    const storagePageKey = compactOverlayPageKey(pageKey);
    const savedAdj = readPageOverlayAdjustments(pageKey);

    const tlContainer = document.createElement("div");
    tlContainer.className = "tl-canvas";
    tlContainer.style.cssText =
      "position:absolute; top:0; left:0; width:100%; height:100%; pointer-events:none; z-index:10;";
    container.appendChild(tlContainer);

    if (viewMode === "offscreen") {
      const offscreenImageLayers = readPageImageLayers(pageKey);
      for (const layer of offscreenImageLayers) {
        const layerEl = document.createElement("div");
        layerEl.dataset.imageLayer = "true";
        if (layer.flipX) layerEl.dataset.flipx = "true";
        if (layer.flipY) layerEl.dataset.flipy = "true";
        layerEl.style.cssText = `position:absolute; left:${layer.x}px; top:${layer.y}px; width:${layer.width}px; height:${layer.height}px; opacity:${layer.opacity ?? 1}; pointer-events:none;`;
        const layerImg = document.createElement("img");
        layerImg.src = layer.src;
        layerImg.style.cssText = "width:100%; height:100%; object-fit:contain;";
        layerEl.appendChild(layerImg);
        tlContainer.appendChild(layerEl);
      }
    }

    const chromeRoot =
      viewMode === "single"
        ? (container.parentElement?.querySelector<HTMLElement>("[data-overlay-chrome-layer]") ??
          document.getElementById("overlayChromeLayer"))
        : null;
    chromeRoot?.querySelectorAll("[data-translation-chrome]").forEach((el) => el.remove());

    const selection = createSelectionChrome({
      container,
      tlContainer,
      chromeRoot,
      viewMode,
    });
    // Set once scheduleChromeSync exists (it is declared after the bubble
    // builders); selection updates that happen before it are harmless no-ops.
    let scheduleChromeSyncRef: ((frames?: number) => void) | null = null;
    const getScheduleChromeSync = () => scheduleChromeSyncRef;

    enrichAndOrganizePageBubbles({
      real,
      img,
      iw,
      ih,
      savedAdj,
      pageKey,
      viewMode,
      resolvedFontFam,
      fontSizeMultiplier: currentTextStyle.fontSizeMultiplier || 1.0,
      wordWrapLocale,
    });

    let fallbackY2 = 10;
    real.forEach((b) => {
      fallbackY2 = mountOverlayBubble({
        bubble: b,
        realBubbles: real,
        img,
        iw,
        ih,
        savedAdj,
        storagePageKey,
        viewMode,
        tlContainer,
        chromeRoot,
        selection,
        getScheduleChromeSync,
        textStyleRef,
        wordWrapLocale,
        effectiveTarget,
        reviewApiKeyProvider,
        onBubblesMutated,
        isStaleOverlay,
        sourceFontLoaded,
        fallbackY2,
      });
    });

    scheduleChromeSyncRef = selection.scheduleChromeSync;

    container.appendChild(tlContainer);

    if (onComplete) {
      setTimeout(() => {
        const url = downloadTranslatedImage(viewMode, currentPage, "", true, container, exportMimeType);
        if (viewMode === "offscreen") {
          tlContainer.querySelectorAll("canvas").forEach((cvs) => {
            cvs.width = 0;
            cvs.height = 0;
          });
        }
        if (url) onComplete(url);
      }, 100);
    }
  };

  const paintWhenReady = () => {
    if (img.complete && img.naturalWidth) paint();
    else img.onload = () => paint();
  };
  if (typeof document !== "undefined" && document.fonts?.load) {
    document.fonts
      .load(`1em ${resolveCanvasFontFamily(textStyleRef?.current?.fontFamily)}`)
      .then(paintWhenReady)
      .catch(paintWhenReady);
  } else {
    paintWhenReady();
  }
}

export {
  detectBubbleCollisions,
  autoOrganizePageBubbles,
  autoOrganizeAllPagesBubbles,
  fitBubbleTextWithinBounds,
  resolveBubbleCollisions,
} from "./bubbleLayoutOptimizer";

export {
  fitTextVertically,
  isCJKLanguage,
  shouldPreferVerticalTypesetting,
} from "./typeset/verticalTypography";
