import type { MutableRefObject } from "react";
import type { SelectionRect } from "../textSelectionBounds";
import {
  cloneTextStyleProfile,
  recomputeAdaptiveReadableOnLayoutCommit,
} from "../colorMatching/resolveTextStyle";
import { sampleRectRegion } from "../colorMatching/canvasSampler";
import type { OverlayAdjustment, OverlayTextStyle, TranslatedBubble } from "./overlayTypes";
import type { ReviewApiKeyProvider } from "./qualityReviewActions";
import {
  renderBubbleContent,
  type BubbleRenderSharedState,
  type WidthLayoutPreview,
} from "./bubbleRenderer";
import { wireBubbleSelectionAndMove } from "./bubbleMove";
import { wireBubbleResizeHandles } from "./bubbleResizeHandles";
import { wireBubbleToolbar } from "./bubbleToolbar";
import type { createSelectionChrome } from "./selectionChrome";
import { createBubbleStyleActions } from "./bubbleStyleActions";
import {
  readOverlayAdjustments,
  saveOverlayAdjustments,
} from "./overlayAdjustmentStore";
import {
  fitTextInAdaptiveBubble,
  getReadableMinimumFontSize,
} from "./bubbleTextFit";
import {
  ensureCanvasFontLoaded,
  isCanvasFontLoaded,
  resolveBubbleFontFamily,
} from "./canvasFont";
import { ADAPTIVE_BUBBLE_MAX_SCALE } from "../typeset/textLayoutCore";
import {
  resolveInitialBubbleLayout,
  sampleBubbleFootprintLuminance,
} from "./preparePageBubbles";

export interface MountOverlayBubbleOptions {
  bubble: TranslatedBubble;
  realBubbles: TranslatedBubble[];
  img: HTMLImageElement;
  iw: number;
  ih: number;
  savedAdj: Record<string, OverlayAdjustment>;
  storagePageKey: string;
  viewMode: "single" | "scroll" | "offscreen";
  tlContainer: HTMLDivElement;
  chromeRoot: HTMLElement | null;
  selection: ReturnType<typeof createSelectionChrome>;
  getScheduleChromeSync: () => ((frames?: number) => void) | null;
  textStyleRef?: MutableRefObject<OverlayTextStyle | undefined>;
  wordWrapLocale: string;
  effectiveTarget: string;
  reviewApiKeyProvider: ReviewApiKeyProvider;
  onBubblesMutated?: () => void;
  isStaleOverlay: () => boolean;
  sourceFontLoaded: boolean;
  fallbackY2: number;
}

export function mountOverlayBubble({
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
  sourceFontLoaded: initialSourceFontLoaded,
  fallbackY2,
}: MountOverlayBubbleOptions): number {
  const initialLayout = resolveInitialBubbleLayout(b, iw, ih, savedAdj, fallbackY2);
  const { bubbleId, legacyAdj, adjSx, nextFallbackY2 } = initialLayout;
  let {
    adj,
    currentBx,
    currentBy,
    currentBw,
    currentBh,
    currentRotation,
    currentIsItalic,
    manualMinHeightPx,
  } = initialLayout;

  let sourceFontLoaded = initialSourceFontLoaded;
  let layoutOverflow = false;
  // Frame-floor bookkeeping: the size the floor grows from (so repeated
  // re-renders cannot compound it) and whether a resize drag is live.
  let resizeDragActive = false;
  let floorBase: { w: number; h: number } | null = null;
  let lastSampledRectKey = "";

  const saveAdjustment = () => {
    floorBase = { w: currentBw, h: currentBh };
    const persistedLayout: OverlayAdjustment = {
      bx: currentBx,
      by: currentBy,
      bw: currentBw,
      bh: currentBh,
      iw,
      ih,
      rotation: currentRotation,
      isItalic: currentIsItalic,
      userModified: true,
      ...(typeof (b as { fontFamily?: string }).fontFamily === "string"
        ? { fontFamily: (b as { fontFamily?: string }).fontFamily }
        : {}),
      ...(typeof (b as { align?: "left" | "center" | "right" }).align === "string"
        ? { align: (b as { align?: "left" | "center" | "right" }).align }
        : {}),
      ...(typeof (b as { isBold?: boolean }).isBold === "boolean"
        ? { isBold: (b as { isBold?: boolean }).isBold }
        : {}),
      ...(typeof (b as { strokeWidth?: number }).strokeWidth === "number"
        ? { strokeWidth: (b as { strokeWidth?: number }).strokeWidth }
        : {}),
      ...(typeof (b as { boxFill?: string }).boxFill === "string"
        ? { boxFill: (b as { boxFill?: string }).boxFill }
        : {}),
      ...(typeof (b as { opacity?: number }).opacity === "number"
        ? { opacity: (b as { opacity?: number }).opacity }
        : {}),
      ...(typeof b.fontSizeMultiplier === "number"
        ? { fontSizeMultiplier: b.fontSizeMultiplier }
        : {}),
      ...(typeof b.targetFontSize === "number" ? { targetFontSize: b.targetFontSize } : {}),
      ...(typeof manualMinHeightPx === "number" ? { manualMinHeightPx } : {}),
      ...(b.layoutSnapshot ? { layoutSnapshot: b.layoutSnapshot } : {}),
      ...(b.styleProfile ? { styleProfile: cloneTextStyleProfile(b.styleProfile) } : {}),
      ...(b.warp ? { warp: { ...b.warp } } : {}),
      ...(b.bubbleCategory ? { bubbleCategory: b.bubbleCategory } : {}),
    };
    b.layoutAdjustment = persistedLayout;

    const all = readOverlayAdjustments();
    if (!all[storagePageKey]) all[storagePageKey] = {};
    all[storagePageKey][bubbleId] = {
      ...persistedLayout,
    };
    saveOverlayAdjustments(all);

    const rectKey = `${Math.round(currentBx)},${Math.round(currentBy)},${Math.round(currentBw)},${Math.round(currentBh)}`;
    if (rectKey !== lastSampledRectKey && img && (img.naturalWidth > 0 || img.width > 0)) {
      lastSampledRectKey = rectKey;
      const sample = sampleRectRegion(img, {
        x: currentBx,
        y: currentBy,
        width: currentBw,
        height: currentBh,
      });
      if (sample) {
        recomputeAdaptiveReadableOnLayoutCommit(b, sample);
      }
    }

    onBubblesMutated?.();
  };

  const wrapper = document.createElement("div");
  wrapper.className = "translation-bubble translation-bubble-wrapper";
  wrapper.tabIndex = 0;
  const shortText = (b.t || b.translated || "").replace(/\s+/g, " ").trim().slice(0, 60);
  const baseAriaLabel = `กล่องข้อความ: ${shortText}`;
  wrapper.setAttribute("aria-label", baseAriaLabel);
  wrapper.setAttribute("data-bubble-id", bubbleId);
  wrapper.style.cssText =
    "position:absolute; box-sizing:border-box; cursor:grab; pointer-events:none; touch-action:none; border-radius:4px; z-index:10; transform-origin:center center;";

  const bCanvas = document.createElement("canvas");
  bCanvas.style.cssText = "display:block; width:100%; height:100%; pointer-events:none;";
  wrapper.appendChild(bCanvas);
  const selectionFrame = document.createElement("div");
  selectionFrame.className = "bubble-text-selection";
  selectionFrame.style.cssText = `position:absolute; pointer-events:${viewMode === "offscreen" ? "none" : "auto"}; cursor:grab; touch-action:none; border-radius:4px;`;
  wrapper.appendChild(selectionFrame);
  let textSelection: SelectionRect = { x: 0, y: 0, width: currentBw, height: currentBh };
  let widthSelectionPreview = false;
  const visibleSelection = (): SelectionRect =>
    widthSelectionPreview
      ? {
          x: 0,
          y: textSelection.height > 0 ? textSelection.y : 0,
          width: currentBw,
          height: textSelection.height > 0 ? textSelection.height : currentBh,
        }
      : textSelection;
  const updateSelectionFrame = () => {
    const bounds = visibleSelection();
    selectionFrame.style.left = `${(bounds.x / currentBw) * 100}%`;
    selectionFrame.style.top = `${(bounds.y / currentBh) * 100}%`;
    selectionFrame.style.width = `${(bounds.width / currentBw) * 100}%`;
    selectionFrame.style.height = `${(bounds.height / currentBh) * 100}%`;
    // The handles/toolbar hang on the selection corners in the unscaled
    // chrome layer; a re-render that moves the selection (auto-fit after
    // translation, font swap, box resize) must re-anchor them or they stay
    // pinned to the pre-resize geometry.
    getScheduleChromeSync()?.(4);
  };
  const overflowNotice = document.createElement("span");
  overflowNotice.className = "bubble-layout-overflow";
  overflowNotice.setAttribute("role", "status");
  overflowNotice.style.cssText =
    "position:absolute; right:2px; bottom:2px; z-index:20; max-width:calc(100% - 4px); padding:2px 5px; border-radius:4px; background:rgba(180,83,9,0.96); color:#fff; font:600 11px/1.3 sans-serif; pointer-events:none;";
  overflowNotice.textContent = "ข้อความล้นพื้นที่หน้า";
  overflowNotice.hidden = true;
  wrapper.appendChild(overflowNotice);
  const scriptWarningBadge = document.createElement("span");
  scriptWarningBadge.className = "bubble-script-warning";
  scriptWarningBadge.setAttribute("data-script-warning", "true");
  scriptWarningBadge.setAttribute("role", "status");
  scriptWarningBadge.style.cssText =
    "position:absolute; left:4px; top:4px; z-index:21; max-width:calc(100% - 8px); padding:3px 7px; border-radius:6px; background:rgba(217,119,6,0.95); color:#fff; font:600 11px/1.35 sans-serif; pointer-events:none; box-shadow:0 2px 8px rgba(0,0,0,0.35);";
  scriptWarningBadge.hidden = true;
  wrapper.appendChild(scriptWarningBadge);
  let activeEditorPosition: (() => void) | null = null;
  const ts = textStyleRef?.current || {
    fontFamily: "Itim, sans-serif",
    textColor: "#000000",
    textOutline: "#FFFFFF",
    fontSizeMultiplier: 1.0,
  };
  const fontFam = resolveBubbleFontFamily(b, ts);
  const fontMult = ts.fontSizeMultiplier || 1.0;
  const minReadableFs = Math.max(14, getReadableMinimumFontSize(iw));

  if (!adj && !(b.sourceSizing?.mode === "auto" && b.sourceSizing.status === "matched")) {
    const text = (b.t || b.translated || "").trim();
    if (text) {
      const adaptiveMinFs = Math.max(10, Math.round(minReadableFs * 0.75));
      const maxAdaptiveScale = ADAPTIVE_BUBBLE_MAX_SCALE;
      const layout = fitTextInAdaptiveBubble(
        text,
        currentBw,
        currentBh,
        fontFam,
        !b.isInvalidBox,
        fontMult,
        adaptiveMinFs,
        maxAdaptiveScale,
        wordWrapLocale,
      );
      const origCx = currentBx + currentBw / 2;
      const origCy = currentBy + currentBh / 2;
      currentBw = layout.width;
      currentBh = layout.height;
      currentBx = Math.max(0, Math.min(iw - currentBw, origCx - currentBw / 2));
      currentBy = Math.max(0, Math.min(ih - currentBh, origCy - currentBh / 2));
    }
  }

  sampleBubbleFootprintLuminance(b, img, {
    x: currentBx,
    y: currentBy,
    width: currentBw,
    height: currentBh,
  });

  let renderedFontSize = 0;
  let textLayoutOverflow = false;
  let scriptNotice = "";
  const chromeControlsByWrapper = selection.chromeControlsByWrapper;
  // Moving/rotating changes placement only. Reuse the existing glyph bitmap.
  const updateBubbleFrame = () => {
    layoutOverflow =
      textLayoutOverflow ||
      currentBx < 0 ||
      currentBx + currentBw > iw ||
      currentBy < 0 ||
      currentBy + currentBh > ih;
    wrapper.dataset.layoutOverflow = layoutOverflow ? "true" : "false";
    overflowNotice.hidden = true;
    wrapper.title = [
      scriptNotice,
      layoutOverflow ? "ข้อความล้นพื้นที่หน้า กรุณาขยายพื้นที่หรือแก้ข้อความ" : "",
    ]
      .filter(Boolean)
      .join("; ");
    wrapper.setAttribute(
      "aria-label",
      [baseAriaLabel, scriptNotice, layoutOverflow ? "ข้อความล้นพื้นที่หน้า" : ""]
        .filter(Boolean)
        .join("; "),
    );
    const sizingNotice =
      b.sourceSizing?.status === "fallback"
        ? b.sourceSizing.fallbackLabel
        : b.sourceSizing?.readabilityWarning;
    if (b.sourceSizing) {
      wrapper.dataset.sourceSizingStatus = b.sourceSizing.status;
      wrapper.dataset.sourceSizingMode = b.sourceSizing.mode;
    }
    if (sizingNotice) {
      wrapper.title = [wrapper.title, sizingNotice].filter(Boolean).join("; ");
      wrapper.setAttribute("aria-label", `${wrapper.getAttribute("aria-label")}; ${sizingNotice}`);
    }
    wrapper.style.left = `${(currentBx / iw) * 100}%`;
    wrapper.style.top = `${(currentBy / ih) * 100}%`;
    wrapper.style.width = `${(currentBw / iw) * 100}%`;
    wrapper.style.height = `${(currentBh / ih) * 100}%`;
    wrapper.style.transform = currentRotation ? `rotate(${currentRotation.toFixed(1)}deg)` : "";
    updateSelectionFrame();
    chromeControlsByWrapper.get(wrapper)?.position();
  };

  const sharedState: BubbleRenderSharedState = {
    get currentBx() { return currentBx; },
    set currentBx(value: number) { currentBx = value; },
    get currentBy() { return currentBy; },
    set currentBy(value: number) { currentBy = value; },
    get currentBw() { return currentBw; },
    set currentBw(value: number) { currentBw = value; },
    get currentBh() { return currentBh; },
    set currentBh(value: number) { currentBh = value; },
    get currentRotation() { return currentRotation; },
    set currentRotation(value: number) { currentRotation = value; },
    get currentIsItalic() { return currentIsItalic; },
    set currentIsItalic(value: boolean) { currentIsItalic = value; },
    get widthSelectionPreview() { return widthSelectionPreview; },
    set widthSelectionPreview(value: boolean) { widthSelectionPreview = value; },
    get manualMinHeightPx() { return manualMinHeightPx; },
    set manualMinHeightPx(value: number | undefined) { manualMinHeightPx = value; },
    get adj() { return adj; },
    set adj(value: OverlayAdjustment | undefined) { adj = value; },
    get layoutOverflow() { return layoutOverflow; },
    set layoutOverflow(value: boolean) { layoutOverflow = value; },
    get resizeDragActive() { return resizeDragActive; },
    set resizeDragActive(value: boolean) { resizeDragActive = value; },
    get floorBase() { return floorBase; },
    set floorBase(value: { w: number; h: number } | null) { floorBase = value; },
    get textSelection() { return textSelection; },
    set textSelection(value: SelectionRect) { textSelection = value; },
    get textLayoutOverflow() { return textLayoutOverflow; },
    set textLayoutOverflow(value: boolean) { textLayoutOverflow = value; },
    get renderedFontSize() { return renderedFontSize; },
    set renderedFontSize(value: number) { renderedFontSize = value; },
    get scriptNotice() { return scriptNotice; },
    set scriptNotice(value: string) { scriptNotice = value; },
    get sourceFontLoaded() { return sourceFontLoaded; },
    set sourceFontLoaded(value: boolean) { sourceFontLoaded = value; },
  };

  let pendingFontLoadToken = 0;
  const attemptedFontLoads = new Set<string>();

  const renderBubble = (
    availableHeight?: number,
    snapshotScale = 1,
    widthLayoutPreview?: WidthLayoutPreview,
  ) => {
    renderBubbleContent(
      {
        bubble: b,
        wrapper,
        canvas: bCanvas,
        scriptWarningBadge,
        textStyle: ts,
        textStyleRef,
        viewMode,
        pageWidth: iw,
        pageHeight: ih,
        targetLocale: wordWrapLocale,
        effectiveTarget,
        baseAriaLabel,
        realBubbles: real,
        legacyAdjustment: legacyAdj,
        adjustmentScaleX: adjSx,
        updateBubbleFrame,
        state: sharedState,
      },
      availableHeight,
      snapshotScale,
      widthLayoutPreview,
    );

    if (
      viewMode !== "offscreen" &&
      typeof document !== "undefined" &&
      typeof document.fonts?.load === "function" &&
      typeof document.fonts?.check === "function"
    ) {
      const activeStyle = textStyleRef?.current || ts;
      const activeFontFam = resolveBubbleFontFamily(b, activeStyle);
      const bubbleText = b.t || b.translated || "";
      if (
        !isCanvasFontLoaded(activeFontFam, bubbleText) &&
        !attemptedFontLoads.has(activeFontFam)
      ) {
        attemptedFontLoads.add(activeFontFam);
        const token = ++pendingFontLoadToken;
        void ensureCanvasFontLoaded(activeFontFam, bubbleText).then((loaded) => {
          if (
            !loaded ||
            token !== pendingFontLoadToken ||
            isStaleOverlay() ||
            !bCanvas.isConnected
          ) {
            return;
          }
          const latestFontFam = resolveBubbleFontFamily(b, textStyleRef?.current || ts);
          if (latestFontFam !== activeFontFam) return;
          delete b.layoutSnapshot;
          renderBubble();
        });
      }
    }
  };

  b.render = renderBubble;

  if (viewMode !== "offscreen") {
    const styleActions = createBubbleStyleActions({
      bubble: b,
      state: sharedState,
      onBubblesMutated,
      renderBubble,
      saveAdjustment,
    });
    const { openLiveEditor, deleteBubbleWithUndo, adjustBubbleFontSize } =
      wireBubbleSelectionAndMove({
        bubble: b,
        wrapper,
        tlContainer,
        chromeRoot,
        selectionFrame,
        image: img,
        bubbleId,
        pageWidth: iw,
        pageHeight: ih,
        targetLocale: wordWrapLocale,
        effectiveTarget,
        textStyle: ts,
        textStyleRef,
        reviewApiKeyProvider,
        onBubblesMutated,
        isStaleOverlay,
        styleActions,
        renderBubble,
        saveAdjustment,
        updateBubbleFrame,
        setActiveEditorPosition: (position) => {
          activeEditorPosition = position;
        },
        chrome: selection,
        state: sharedState,
      });

    wrapper.addEventListener("dblclick", (e) => {
      e.stopPropagation();
      openLiveEditor();
    });

    const resizeChromeDeps = {
      bubble: b,
      wrapper,
      tlContainer,
      chromeRoot,
      image: img,
      pageWidth: iw,
      pageHeight: ih,
      targetLocale: wordWrapLocale,
      effectiveTarget,
      textStyle: ts,
      textStyleRef,
      onBubblesMutated,
      isStaleOverlay,
      adjustmentScaleX: adjSx,
      renderBubble,
      saveAdjustment,
      updateBubbleFrame,
      openLiveEditor,
      deleteBubbleWithUndo,
      adjustBubbleFontSize,
      styleActions,
      getActiveEditorPosition: () => activeEditorPosition,
      visibleSelection,
      chrome: selection,
      state: sharedState,
    };
    const { chromeHandles } = wireBubbleResizeHandles({
      ...resizeChromeDeps,
      cancelDragPreviews: selection.cancelDragPreviews,
    });
    wireBubbleToolbar({
      ...resizeChromeDeps,
      chromeHandles,
      chromeControlsByWrapper: selection.chromeControlsByWrapper,
    });
  }

  tlContainer.appendChild(wrapper);
  renderBubble();
  return nextFallbackY2;
}
