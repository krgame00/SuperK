// Handle drag geometry for the overlay chrome: rotate / scale / width /
// move handles, their rAF width previews and the undo/redo records they
// push. Positioning of the chrome itself lives in the toolbar unit.

import { manualSourceSizing, type SourceSizing } from "../sourceTextSize";
import { resolveCanvasFontFamily } from "./canvasFont";
import { layoutBubbleAtFixedFont, measureBubbleRenderFit, minimumBubbleWidthAtFixedFont } from "./bubbleTextFit";
import { snapRotationToRightAngle } from "./sourceGeometry";
import { rotateLocalPoint, type SelectionRect } from "../textSelectionBounds";
import type { BubbleProportionalLayout, OverlayTextStyle, TranslatedBubble } from "./overlayTypes";
import type { BubbleRenderSharedState, WidthLayoutPreview } from "./bubbleRenderer";
import {
  RESIZE_HANDLE_CONFIGS,
  computeWidthGeometryForDrag,
  createResizeHandleElement,
  pushBubbleResizeUndoEntry,
} from "./bubbleResizeHandleHelpers";

export interface BubbleResizeHandlesDeps {
  bubble: TranslatedBubble;
  wrapper: HTMLElement;
  tlContainer: HTMLElement;
  chromeRoot: HTMLElement | null | undefined;
  pageWidth: number;
  pageHeight: number;
  targetLocale: string;
  textStyle: OverlayTextStyle;
  textStyleRef?: { current?: OverlayTextStyle };
  isStaleOverlay: () => boolean;
  adjustmentScaleX: number;
  renderBubble: (availableHeight?: number, snapshotScale?: number, widthLayoutPreview?: WidthLayoutPreview) => void;
  saveAdjustment: () => void;
  updateBubbleFrame: () => void;
  cancelDragPreviews: Array<() => void>;
  state: BubbleRenderSharedState;
}

export const wireBubbleResizeHandles = (deps: BubbleResizeHandlesDeps): {
  chromeHandles: HTMLElement[];
} => {
  const {
    bubble: b,
    wrapper,
    tlContainer,
    chromeRoot,
    pageWidth: iw,
    pageHeight: ih,
    targetLocale: wordWrapLocale,
    textStyle: ts,
    textStyleRef,
    isStaleOverlay,
    adjustmentScaleX: adjSx,
    renderBubble,
    saveAdjustment,
    updateBubbleFrame,
    cancelDragPreviews,
    state,
  } = deps;

  const chromeHandles: HTMLElement[] = [];

  RESIZE_HANDLE_CONFIGS.forEach((config) => {
    const { id } = config;
    const { handle, restoreHandleTransition } = createResizeHandleElement(config);

    let rStartX = 0, rStartY = 0;
    let rInitBx = 0, rInitBy = 0, rInitBw = 0, rInitBh = 0;
    let rDragInitBx = 0, rDragInitBy = 0, rDragInitBw = 0;
    let rCenterX = 0, rCenterY = 0;
    let rStartAngle = 0;
    let rInitRot = 0;
    let rInitFontMult = 1;
    let rInitRenderedFontSize = 0;
    let rInitTargetFs: number | undefined = undefined;
    let rDragTargetFs: number | undefined = undefined;
    let rInitManualMinHeightPx: number | undefined = undefined;
    let rMinimumWordWidth = 30;
    let widthDragDidMove = false;
    let handleDidMove = false;
    let lastAppliedPreviewPointer: { clientX: number; clientY: number } | null = null;
    let rContainerRect: { width: number; height: number } | null = null;
    const getContainerDimensions = (): { width: number; height: number } => {
      if (rContainerRect && rContainerRect.width > 0 && rContainerRect.height > 0) {
        return rContainerRect;
      }
      const rect = tlContainer.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    };
    let scaleAnchor = { x: 0, y: 0 };
    // Proportional layout captured once at corner pointerdown: the drawn
    // bitmap, wrapped lines, font and selection stay frozen for the whole
    // drag and are rescaled through CSS; only this snapshot is reused.
    let scaleDragSnapshot: { layout: BubbleProportionalLayout; selection: SelectionRect } | null = null;
    let rInitSnapshot: BubbleProportionalLayout | undefined = undefined;
    let rInitSizing: SourceSizing | undefined;
    let rInitUserSpace: TranslatedBubble["userTextSpace"];
    const pinScaleAnchor = () => {
      const point = rotateLocalPoint(
        state.textSelection.x,
        state.textSelection.y + state.textSelection.height,
        state.currentBw,
        state.currentBh,
        state.currentRotation,
      );
      state.currentBx = scaleAnchor.x - point.x;
      state.currentBy = scaleAnchor.y - point.y;
      if (state.currentRotation === 0 && state.currentBw <= iw && state.currentBh <= ih) {
        if (state.currentBx < 0) state.currentBx = 0;
        if (state.currentBy < 0) state.currentBy = 0;
        if (state.currentBx + state.currentBw > iw) state.currentBx = Math.max(0, iw - state.currentBw);
        if (state.currentBy + state.currentBh > ih) state.currentBy = Math.max(0, ih - state.currentBh);
      }
    };

    const widthGeometryForDrag = (dx: number) =>
      computeWidthGeometryForDrag(dx, rDragInitBw, rDragInitBx, rMinimumWordWidth, iw);

    handle.addEventListener("pointerdown", (e) => {
      handle.style.transition = "none";
      widthDragDidMove = false;
      handleDidMove = false;
      lastAppliedPreviewPointer = null;
      rStartX = e.clientX;
      rStartY = e.clientY;
      rInitBx = state.currentBx;
      rInitBy = state.currentBy;
      rDragInitBx = state.currentBx;
      rDragInitBy = state.currentBy;
      rInitBw = state.currentBw;
      rInitBh = state.currentBh;
      rDragInitBw = state.currentBw;
      rInitRot = state.currentRotation;
      rInitSnapshot = b.layoutSnapshot;
      rInitSizing = b.sourceSizing;
      rInitUserSpace = b.userTextSpace;
      // Corner drags freeze the rendered layout once, here: the drawn
      // canvas, lines, font and selection are reused for every preview
      // frame and rescaled proportionally on release.
      scaleDragSnapshot =
        id === "scale" && b.layoutSnapshot
          ? { layout: b.layoutSnapshot, selection: { ...state.textSelection } }
          : null;
      const anchor = rotateLocalPoint(
        state.textSelection.x,
        state.textSelection.y + state.textSelection.height,
        state.currentBw,
        state.currentBh,
        state.currentRotation,
      );
      scaleAnchor = { x: state.currentBx + anchor.x, y: state.currentBy + anchor.y };
      rInitFontMult = typeof b.fontSizeMultiplier === "number" ? b.fontSizeMultiplier : 1;
      rInitRenderedFontSize = (b.t || b.translated || "").trim() ? state.renderedFontSize : 0;
      rInitTargetFs =
        typeof b.targetFontSize === "number" && Number.isFinite(b.targetFontSize) && b.targetFontSize > 0
          ? b.targetFontSize
          : typeof state.adj?.targetFontSize === "number" &&
              Number.isFinite(state.adj.targetFontSize) &&
              state.adj.targetFontSize > 0
            ? adjSx !== 1
              ? Math.max(8, Math.round(state.adj.targetFontSize * adjSx))
              : state.adj.targetFontSize
            : undefined;
      rDragTargetFs = rInitTargetFs;
      rInitManualMinHeightPx = state.manualMinHeightPx;
      state.resizeDragActive = id === "width" || id === "scale";
      state.widthSelectionPreview = id === "width";

      if (id === "scale" && rInitRenderedFontSize > 0) {
        const currentStyle = textStyleRef?.current || ts;
        rDragTargetFs = rInitRenderedFontSize / ((currentStyle.fontSizeMultiplier || 1) * rInitFontMult);
      }

      if (id === "width") {
        const isAutoFrame = Boolean(
          (state.adj?.isAutoOptimized || b.layoutAdjustment?.isAutoOptimized) &&
            !b.userTextSpace &&
            typeof state.manualMinHeightPx !== "number",
        );
        if (isAutoFrame && state.textSelection.width > 0 && state.textSelection.width < state.currentBw * 0.85) {
          const snugW = Math.max(30, Math.min(state.currentBw, Math.ceil(state.textSelection.width / 0.88)));
          const snugX = Math.max(
            0,
            Math.min(
              iw - snugW,
              Math.round(state.currentBx + state.textSelection.x - (snugW - state.textSelection.width) / 2),
            ),
          );
          rDragInitBx = snugX;
          rDragInitBw = snugW;
        }
        if (state.currentBy < 0 || state.currentBy + state.currentBh > ih) {
          rDragInitBy = Math.max(0, Math.min(Math.max(0, ih - Math.min(state.currentBh, ih)), state.currentBy));
        }
        if (state.manualMinHeightPx === undefined) {
          state.manualMinHeightPx = state.adj
            ? typeof state.adj.manualMinHeightPx === "number" && Number.isFinite(state.adj.manualMinHeightPx)
              ? Math.max(0, state.adj.manualMinHeightPx)
              : state.adj.isAutoOptimized
                ? 25
                : state.adj.bh
            : 25;
        }
        const text = (b.t || b.translated || "").trim();
        if (text) {
          const currentStyle = textStyleRef?.current || ts;
          const currentFontFam = resolveCanvasFontFamily(currentStyle.fontFamily);
          const bubbleMult = typeof b.fontSizeMultiplier === "number" ? b.fontSizeMultiplier : 1.0;
          const globalMult = currentStyle.fontSizeMultiplier || 1.0;
          if (typeof rInitTargetFs !== "number") {
            const prevFit = measureBubbleRenderFit(
              text,
              state.currentBw,
              state.currentBh,
              iw,
              currentFontFam,
              globalMult,
              bubbleMult,
              !b.isInvalidBox,
              undefined,
              wordWrapLocale,
            );
            const multiplier = bubbleMult * globalMult;
            rDragTargetFs = multiplier > 0 ? prevFit.fontSize / multiplier : prevFit.fontSize;
            b.targetFontSize = rDragTargetFs;
          }
          const targetFs = typeof b.targetFontSize === "number" ? b.targetFontSize : rDragTargetFs || 16;
          const effectiveFs = Math.max(8, Math.round(targetFs * globalMult * bubbleMult));
          rMinimumWordWidth = Math.max(
            30,
            minimumBubbleWidthAtFixedFont(text, effectiveFs, currentFontFam, !b.isInvalidBox, wordWrapLocale),
          );
        }
      }

      updateBubbleFrame();

      const containerRect = tlContainer.getBoundingClientRect();
      rContainerRect =
        containerRect.width > 0 && containerRect.height > 0
          ? { width: containerRect.width, height: containerRect.height }
          : null;
      const bRect = wrapper.getBoundingClientRect();
      rCenterX = bRect.left + bRect.width / 2;
      rCenterY = bRect.top + bRect.height / 2;
      rStartAngle = Math.atan2(e.clientY - rCenterY, e.clientX - rCenterX) * (180 / Math.PI);

      try {
        handle.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      e.stopPropagation();
    });

    let pendingWidthPreviewFrame: number | null = null;
    let pendingWidthPointer: { pointerId: number; clientX: number; clientY: number } | null = null;

    const applyPointerMove = (clientX: number, clientY: number): void => {
      lastAppliedPreviewPointer = { clientX, clientY };
      const previousScale = {
        bx: state.currentBx,
        by: state.currentBy,
        bw: state.currentBw,
        bh: state.currentBh,
        font: b.fontSizeMultiplier,
        target: b.targetFontSize,
        minimum: state.manualMinHeightPx,
      };
      let widthLayoutPreview: WidthLayoutPreview | undefined;
      const rect = getContainerDimensions();
      const dx = (clientX - rStartX) * (iw / rect.width);
      const dy = (clientY - rStartY) * (ih / rect.height);

      if (id === "rotate") {
        const curAngle = Math.atan2(clientY - rCenterY, clientX - rCenterX) * (180 / Math.PI);
        const angleDiff = curAngle - rStartAngle;
        const rawRotation = (rInitRot + angleDiff + 360) % 360;
        state.currentRotation = snapRotationToRightAngle(rawRotation);
      } else if (id === "width") {
        // Drag right (dx > 0) widens, drag left (dx < 0) narrows
        const widthGeometry = widthGeometryForDrag(dx);
        state.currentBw = widthGeometry.width;
        state.currentBx = widthGeometry.left;
        // Ticket 02: Keep b.fontSizeMultiplier locked.
        // Ticket 03: Top-anchored dynamic auto-height:
        const text = (b.t || b.translated || "").trim();
        if (text) {
          const currentStyle = textStyleRef?.current || ts;
          const currentFontFam = resolveCanvasFontFamily(currentStyle.fontFamily);
          const bubbleMult = typeof b.fontSizeMultiplier === "number" ? b.fontSizeMultiplier : 1.0;
          const globalMult = currentStyle.fontSizeMultiplier || 1.0;
          const targetFs =
            typeof b.targetFontSize === "number" && Number.isFinite(b.targetFontSize) && b.targetFontSize > 0
              ? b.targetFontSize
              : rDragTargetFs || 16;
          const effectiveFs = Math.max(8, Math.round(targetFs * globalMult * bubbleMult));
          const isOvalBox = !b.isInvalidBox;
          const layout = layoutBubbleAtFixedFont(
            text,
            state.currentBw,
            effectiveFs,
            currentFontFam,
            isOvalBox,
            state.manualMinHeightPx ?? 25,
            Math.max(0, ih - rDragInitBy),
            wordWrapLocale,
          );
          widthLayoutPreview = {
            layout,
            text,
            widthPx: state.currentBw,
            fontSizePx: effectiveFs,
            fontFamily: currentFontFam,
            isOval: isOvalBox,
            manualMinHeightPx: state.manualMinHeightPx ?? 25,
            availableHeightPx: Math.max(0, ih - rDragInitBy),
            locale: wordWrapLocale,
          };
          state.currentBh = layout.heightPx;
          state.currentBy = rDragInitBy;
        }
      } else if (id === "scale") {
        // Project onto the corner diagonal: one scale controls both axes
        // and the font, including horizontal-only or vertical-only drags.
        const angle = (rInitRot * Math.PI) / 180;
        const localDx = dx * Math.cos(angle) + dy * Math.sin(angle);
        const localDy = -dx * Math.sin(angle) + dy * Math.cos(angle);
        const requestedScale = 1 + (localDx * rInitBw - localDy * rInitBh) / (rInitBw * rInitBw + rInitBh * rInitBh);
        const minScale = Math.max(
          20 / rInitBw,
          25 / rInitBh,
          0.4 / rInitFontMult,
          rInitRenderedFontSize > 0 ? 8 / rInitRenderedFontSize : 0,
        );
        const maxScale = Math.max(
          3 / rInitFontMult,
          rInitRenderedFontSize > 0 ? 72 / rInitRenderedFontSize : 3,
        );
        const scale = Math.max(minScale, Math.min(maxScale, requestedScale));
        state.currentBw = rInitBw * scale;
        const newBh = rInitBh * scale;
        state.currentBy = rInitBy + (rInitBh - newBh);
        state.currentBh = newBh;
        b.fontSizeMultiplier = rInitFontMult * scale;
        if (Math.abs(scale - 1) > 0.000001 && typeof rDragTargetFs === "number") {
          b.targetFontSize = rDragTargetFs;
        }
        state.manualMinHeightPx = state.currentBh;
      } else if (id === "move") {
        state.currentBx = rInitBx + dx;
        state.currentBy = rInitBy + dy;
      }
      if (id === "move" || id === "rotate") {
        updateBubbleFrame();
      } else if (id === "scale" && scaleDragSnapshot) {
        // Bitmap corner preview: scale the captured selection and rescale
        // the same canvas bitmap via proportional CSS sizing — zero
        // retypesetting, canvas resets or re-measuring during the drag.
        const previewScale = rInitBw > 0 ? state.currentBw / rInitBw : 1;
        const scaleSelection = (k: number): SelectionRect => {
          const captured = scaleDragSnapshot!.selection;
          return {
            x: captured.x * k,
            y: captured.y * k,
            width: captured.width * k,
            height: captured.height * k,
          };
        };
        state.textSelection = scaleSelection(previewScale);
        pinScaleAnchor();
        if (
          state.currentBx < 0 ||
          state.currentBy < 0 ||
          state.currentBx + state.currentBw > iw ||
          state.currentBy + state.currentBh > ih
        ) {
          state.currentBx = previousScale.bx;
          state.currentBy = previousScale.by;
          state.currentBw = previousScale.bw;
          state.currentBh = previousScale.bh;
          b.fontSizeMultiplier = previousScale.font;
          b.targetFontSize = previousScale.target;
          state.manualMinHeightPx = previousScale.minimum;
          state.textSelection = scaleSelection(rInitBw > 0 ? state.currentBw / rInitBw : 1);
        }
        updateBubbleFrame();
      } else {
        renderBubble(id === "scale" ? ih : undefined, 1, id === "width" ? widthLayoutPreview : undefined);
        if (id === "scale") {
          pinScaleAnchor();
          if (
            state.currentBx < 0 ||
            state.currentBy < 0 ||
            state.currentBx + state.currentBw > iw ||
            state.currentBy + state.currentBh > ih
          ) {
            state.currentBx = previousScale.bx;
            state.currentBy = previousScale.by;
            state.currentBw = previousScale.bw;
            state.currentBh = previousScale.bh;
            b.fontSizeMultiplier = previousScale.font;
            b.targetFontSize = previousScale.target;
            state.manualMinHeightPx = previousScale.minimum;
            renderBubble();
          } else {
            updateBubbleFrame();
          }
        }
      }
    };

    const cancelPendingWidthPreview = (): void => {
      if (pendingWidthPreviewFrame !== null) {
        window.cancelAnimationFrame(pendingWidthPreviewFrame);
        pendingWidthPreviewFrame = null;
      }
      pendingWidthPointer = null;
    };
    cancelDragPreviews.push(cancelPendingWidthPreview);

    const flushPendingWidthPreview = (pointer?: { pointerId: number; clientX: number; clientY: number }): void => {
      if (pendingWidthPreviewFrame !== null) {
        window.cancelAnimationFrame(pendingWidthPreviewFrame);
        pendingWidthPreviewFrame = null;
      }
      const latest = pointer ?? pendingWidthPointer;
      pendingWidthPointer = null;
      if (
        latest &&
        handle.hasPointerCapture(latest.pointerId) &&
        (latest.clientX !== lastAppliedPreviewPointer?.clientX ||
          latest.clientY !== lastAppliedPreviewPointer?.clientY)
      ) {
        applyPointerMove(latest.clientX, latest.clientY);
      }
    };

    handle.addEventListener("pointermove", (e) => {
      if (!handle.hasPointerCapture(e.pointerId)) return;
      if (e.clientX === rStartX && e.clientY === rStartY && !handleDidMove) return;
      handleDidMove = true;
      if (id === "width") {
        const rect = getContainerDimensions();
        const dx = (e.clientX - rStartX) * (iw / rect.width);
        const widthGeometry = widthGeometryForDrag(dx);
        if (Math.abs(widthGeometry.width - rDragInitBw) < 0.001 && Math.abs(widthGeometry.left - rDragInitBx) < 0.001) {
          return;
        }
        widthDragDidMove = true;
      }
      pendingWidthPointer = { pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY };
      if (pendingWidthPreviewFrame === null) {
        pendingWidthPreviewFrame = window.requestAnimationFrame(() => {
          pendingWidthPreviewFrame = null;
          const latest = pendingWidthPointer;
          pendingWidthPointer = null;
          if (latest && !isStaleOverlay() && handle.hasPointerCapture(latest.pointerId)) {
            applyPointerMove(latest.clientX, latest.clientY);
          }
        });
      }
    });

    handle.addEventListener("pointerup", (e) => {
      e.stopPropagation();
      if (id === "width" ? widthDragDidMove : handleDidMove || e.clientX !== rStartX || e.clientY !== rStartY) {
        flushPendingWidthPreview({ pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY });
      }
      try {
        handle.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      const unchangedScale =
        id === "scale" &&
        Math.abs(state.currentBx - rInitBx) < 0.001 &&
        Math.abs(state.currentBy - rInitBy) < 0.001 &&
        Math.abs(state.currentBw - rInitBw) < 0.001 &&
        Math.abs(state.currentBh - rInitBh) < 0.001 &&
        (b.fontSizeMultiplier ?? 1) === rInitFontMult &&
        b.targetFontSize === rInitTargetFs;
      if ((id === "width" && !widthDragDidMove) || unchangedScale) {
        restoreHandleTransition();
        state.resizeDragActive = false;
        state.widthSelectionPreview = false;
        state.currentBx = rInitBx;
        state.currentBy = rInitBy;
        state.currentBw = rInitBw;
        state.currentBh = rInitBh;
        state.currentRotation = rInitRot;
        b.targetFontSize = rInitTargetFs;
        state.manualMinHeightPx = rInitManualMinHeightPx;
        if (scaleDragSnapshot) state.textSelection = { ...scaleDragSnapshot.selection };
        scaleDragSnapshot = null;
        state.floorBase = { w: rInitBw, h: rInitBh };
        updateBubbleFrame();
        return;
      }
      restoreHandleTransition();
      const wasResizing = state.resizeDragActive;
      state.resizeDragActive = false;
      state.widthSelectionPreview = false;
      if (id === "scale") state.manualMinHeightPx = state.currentBh;
      if (id === "scale" && Math.abs((b.fontSizeMultiplier ?? 1) - rInitFontMult) > 0.000001) {
        b.sourceSizing = manualSourceSizing(b.sourceSizing, b.box);
      }
      if (id === "scale" || id === "width") {
        b.userTextSpace = {
          owner: "manual",
          rect: { x: state.currentBx, y: state.currentBy, width: state.currentBw, height: state.currentBh },
          imageWidth: iw,
          imageHeight: ih,
        };
      }
      if (wasResizing || id === "move") {
        if (id === "scale" && scaleDragSnapshot && rInitBw > 0) {
          renderBubble(undefined, state.currentBw / rInitBw);
        } else if (id === "width") {
          updateBubbleFrame();
        } else {
          renderBubble();
        }
      }
      if (id === "scale") {
        pinScaleAnchor();
        if (b.userTextSpace) {
          b.userTextSpace = {
            ...b.userTextSpace,
            rect: { x: state.currentBx, y: state.currentBy, width: state.currentBw, height: state.currentBh },
          };
        }
        updateBubbleFrame();
      }
      if (id === "width" && typeof b.targetFontSize !== "number" && typeof rDragTargetFs === "number") {
        b.targetFontSize = rDragTargetFs;
      }
      scaleDragSnapshot = null;
      saveAdjustment();

      pushBubbleResizeUndoEntry({
        id,
        bubble: b,
        state,
        initial: {
          bx: rInitBx,
          by: rInitBy,
          bw: rInitBw,
          bh: rInitBh,
          rot: rInitRot,
          fontMult: rInitFontMult,
          sizing: rInitSizing,
          userSpace: rInitUserSpace,
          targetFs: rInitTargetFs,
          manualMinHeight: rInitManualMinHeightPx,
          snapshot: rInitSnapshot,
        },
        final: {
          bx: state.currentBx,
          by: state.currentBy,
          bw: state.currentBw,
          bh: state.currentBh,
          rot: state.currentRotation,
          fontMult: typeof b.fontSizeMultiplier === "number" ? b.fontSizeMultiplier : 1.0,
          sizing: b.sourceSizing,
          userSpace: b.userTextSpace,
          targetFs: b.targetFontSize,
          manualMinHeight: state.manualMinHeightPx,
          snapshot: b.layoutSnapshot,
        },
        renderBubble: () => renderBubble(),
        saveAdjustment,
      });
    });

    handle.addEventListener("pointercancel", (e) => {
      e.stopPropagation();
      restoreHandleTransition();
      cancelPendingWidthPreview();
      try {
        handle.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      state.resizeDragActive = false;
      state.widthSelectionPreview = false;
      state.currentBx = rInitBx;
      state.currentBy = rInitBy;
      state.currentBw = rInitBw;
      state.currentBh = rInitBh;
      state.currentRotation = rInitRot;
      b.fontSizeMultiplier = rInitFontMult;
      b.targetFontSize = rInitTargetFs;
      state.manualMinHeightPx = rInitManualMinHeightPx;
      b.layoutSnapshot = rInitSnapshot;
      if (scaleDragSnapshot) state.textSelection = { ...scaleDragSnapshot.selection };
      scaleDragSnapshot = null;
      state.floorBase = { w: rInitBw, h: rInitBh };
      renderBubble();
    });

    chromeHandles.push(handle);
    (chromeRoot ?? wrapper).appendChild(handle);
  });

  return { chromeHandles };
};
