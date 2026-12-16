// Selection, keyboard shortcuts and pointer-drag movement for a bubble
// wrapper. This unit owns the wrapper's hover/selection styling, the drag
// preview loop and the live editor / delete / font-size actions that the
// resize chrome toolbar reuses.

import type { TranslatedBubble, OverlayTextStyle } from "./overlayTypes";
import { undoManager } from "../undoManager";
import { manualSourceSizing } from "../sourceTextSize";
import { openBubbleLiveEditor } from "./bubbleEditor";
import type { BubbleStyleActions } from "./bubbleStyleActions";
import { resolveCanvasFontFamily } from "./canvasFont";
import { minimumBubbleWidthAtFixedFont } from "./bubbleTextFit";
import type { BubbleRenderSharedState, WidthLayoutPreview } from "./bubbleRendererTypes";
import type { ReviewApiKeyProvider } from "./qualityReviewActions";
import type { SelectionChromeHandle } from "./interactionTypes";
import { registerBubbleInspectorBridge } from "./bubbleInspectorBridge";
import { wireBubbleKeyboardShortcuts } from "./bubbleKeyboardShortcuts";

export interface BubbleSelectionMoveDeps {
  bubble: TranslatedBubble;
  wrapper: HTMLElement;
  tlContainer: HTMLElement;
  chromeRoot: HTMLElement | null | undefined;
  selectionFrame: HTMLElement;
  image: HTMLImageElement | null;
  bubbleId: string;
  pageWidth: number;
  pageHeight: number;
  targetLocale: string;
  effectiveTarget: string;
  textStyle: OverlayTextStyle;
  textStyleRef?: { current?: OverlayTextStyle };
  reviewApiKeyProvider: ReviewApiKeyProvider;
  onBubblesMutated?: () => void;
  isStaleOverlay: () => boolean;
  styleActions: BubbleStyleActions;
  renderBubble: (availableHeight?: number, snapshotScale?: number, widthLayoutPreview?: WidthLayoutPreview) => void;
  saveAdjustment: () => void;
  updateBubbleFrame: () => void;
  setActiveEditorPosition: (position: (() => void) | null) => void;
  chrome: SelectionChromeHandle;
  state: BubbleRenderSharedState;
}

export const wireBubbleSelectionAndMove = (deps: BubbleSelectionMoveDeps): {
  openLiveEditor: () => void;
  deleteBubbleWithUndo: () => void;
  adjustBubbleFontSize: (delta: number) => void;
} => {
  const {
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
    setActiveEditorPosition,
    chrome,
    state,
  } = deps;
  const {
    chromeControlsByWrapper,
    setSelectedBubble,
    getSelectedBubble,
    cancelDragPreviews,
  } = chrome;

  wrapper.addEventListener("mouseenter", () => { if (getSelectedBubble() !== wrapper) selectionFrame.style.outline = "1.5px dashed rgba(249,115,22,0.65)"; });
  wrapper.addEventListener("mouseleave", () => { if (getSelectedBubble() !== wrapper) selectionFrame.style.outline = "none"; });

  let isDragging = false;
  let hasDragged = false;
  let dragStartX = 0, dragStartY = 0;
  let initialBx = 0, initialBy = 0;
  let initialBw = 0, initialBh = 0;
  let pendingMoveFrame: number | null = null;
  let pendingMovePointer: { clientX: number; clientY: number } | null = null;
  const cancelMovePreview = () => {
    if (pendingMoveFrame !== null) window.cancelAnimationFrame(pendingMoveFrame);
    pendingMoveFrame = null;
    pendingMovePointer = null;
  };
  cancelDragPreviews.push(cancelMovePreview);
  const applyMovePosition = (clientX: number, clientY: number) => {
    const rect = tlContainer.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) return;
    state.currentBx = initialBx + (clientX - dragStartX) * (iw / rect.width);
    state.currentBy = initialBy + (clientY - dragStartY) * (ih / rect.height);
    updateBubbleFrame();
  };

  wrapper.addEventListener("pointerdown", (e) => {
    const target = e.target as HTMLElement;
    if (target.closest(".action-handle") || target.closest(".delete-btn") || target.closest(".edit-btn")) return;
    e.stopPropagation();
    setSelectedBubble(wrapper);
    isDragging = true;
    hasDragged = false;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    initialBx = state.currentBx;
    initialBy = state.currentBy;
    initialBw = state.currentBw;
    initialBh = state.currentBh;
    try {
      wrapper.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  });

  wrapper.addEventListener("pointermove", (e) => {
    if (!isDragging) return;
    e.stopPropagation();
    if (!hasDragged) {
      if (Math.hypot(e.clientX - dragStartX, e.clientY - dragStartY) < 3) return;
      hasDragged = true;
    }
    pendingMovePointer = { clientX: e.clientX, clientY: e.clientY };
    if (pendingMoveFrame === null) pendingMoveFrame = window.requestAnimationFrame(() => {
      pendingMoveFrame = null;
      const latest = pendingMovePointer;
      pendingMovePointer = null;
      if (latest && isDragging && !isStaleOverlay()) applyMovePosition(latest.clientX, latest.clientY);
    });
  });

  wrapper.addEventListener("pointerup", (e) => {
    if (isDragging) {
      e.stopPropagation();
      cancelMovePreview();
      if (hasDragged) {
        applyMovePosition(e.clientX, e.clientY);
      }
      isDragging = false;
      const moved = hasDragged;
      hasDragged = false;
      try {
        wrapper.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      // A selection click must leave legacy layout and adaptive styles untouched.
      if (!moved || (state.currentBx === initialBx && state.currentBy === initialBy)) return;
      // One final layout settles page-edge constraints for preview/export parity.
      renderBubble();
      saveAdjustment();
      if (state.currentBx !== initialBx || state.currentBy !== initialBy) {
        const finalBx = state.currentBx, finalBy = state.currentBy, finalBw = state.currentBw, finalBh = state.currentBh;
        const startBx = initialBx, startBy = initialBy, startBw = initialBw, startBh = initialBh;
        undoManager.push({
          label: "ย้ายตำแหน่งกล่องข้อความ",
          undo: () => {
            state.currentBx = startBx;
            state.currentBy = startBy;
            state.currentBw = startBw;
            state.currentBh = startBh;
            renderBubble();
            saveAdjustment();
          },
          redo: () => {
            state.currentBx = finalBx;
            state.currentBy = finalBy;
            state.currentBw = finalBw;
            state.currentBh = finalBh;
            renderBubble();
            saveAdjustment();
          },
        });
      }
    }
  });

  wrapper.addEventListener("pointercancel", (e) => {
    if (isDragging) {
      isDragging = false;
      cancelMovePreview();
      try {
        wrapper.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      state.currentBx = initialBx;
      state.currentBy = initialBy;
      state.currentBw = initialBw;
      state.currentBh = initialBh;
      renderBubble();
      saveAdjustment();
    }
  });

  wrapper.addEventListener("lostpointercapture", () => {
    if (isDragging) {
      isDragging = false;
      const wasMoved = hasDragged;
      hasDragged = false;
      cancelMovePreview();
      if (wasMoved) {
        state.currentBx = initialBx;
        state.currentBy = initialBy;
        state.currentBw = initialBw;
        state.currentBh = initialBh;
        updateBubbleFrame();
      }
    }
  });

  const openLiveEditor = () => {
    openBubbleLiveEditor({
      bubble: b,
      wrapper,
      tlContainer,
      chromeRoot,
      chromeControls: chromeControlsByWrapper.get(wrapper),
      pageWidth: iw,
      pageHeight: ih,
      getCurrentRect: () => ({ x: state.currentBx, y: state.currentBy, w: state.currentBw, h: state.currentBh }),
      effectiveTarget,
      reviewApiKeyProvider,
      onBubblesMutated,
      renderBubble,
      saveAdjustment,
      setActiveEditorPosition,
    });
  };

  const deleteBubbleWithUndo = () => {
    b.deleted = true;
    onBubblesMutated?.();
    wrapper.style.display = "none";
    wrapper.dataset.deleted = "true";
    setSelectedBubble(null);
    const controls = chrome.chromeControlsByWrapper.get(wrapper);
    if (controls) {
      controls.setVisible(false);
      controls.toolbar.style.display = "none";
      controls.handles.forEach((h) => {
        h.style.display = "none";
      });
    }
    undoManager.push({
      label: "ลบกล่องข้อความ",
      undo: () => {
        b.deleted = false;
        wrapper.style.display = "block";
        delete wrapper.dataset.deleted;
        const currentControls = chrome.chromeControlsByWrapper.get(wrapper);
        if (currentControls) {
          currentControls.toolbar.style.display = "";
          currentControls.handles.forEach((h) => {
            h.style.display = "";
          });
        }
        renderBubble();
        onBubblesMutated?.();
      },
      redo: () => {
        b.deleted = true;
        wrapper.style.display = "none";
        wrapper.dataset.deleted = "true";
        setSelectedBubble(null);
        const currentControls = chrome.chromeControlsByWrapper.get(wrapper);
        if (currentControls) {
          currentControls.setVisible(false);
          currentControls.toolbar.style.display = "none";
          currentControls.handles.forEach((h) => {
            h.style.display = "none";
          });
        }
        onBubblesMutated?.();
      },
    });
  };

  registerBubbleInspectorBridge({
    bubble: b,
    wrapper,
    image: img,
    bubbleId,
    pageWidth: iw,
    pageHeight: ih,
    textStyle: ts,
    textStyleRef,
    renderBubble,
    saveAdjustment,
    deleteBubbleWithUndo,
    chrome,
    state,
  });

  wrapper.addEventListener("focus", () => {
    setSelectedBubble(wrapper);
  });

  const adjustBubbleFontSize = (delta: number) => {
    const oldMult = typeof b.fontSizeMultiplier === "number" ? b.fontSizeMultiplier : 1.0;
    const newMult = Math.max(0.4, Math.min(5.0, Number((oldMult + delta).toFixed(2))));
    if (newMult === oldMult) return;
    const snapshotBefore = b.layoutSnapshot;
    const sizingBefore = b.sourceSizing;
    const targetFsBefore = b.targetFontSize;
    const bxBefore = state.currentBx;
    const byBefore = state.currentBy;
    const bwBefore = state.currentBw;
    const bhBefore = state.currentBh;
    const minHeightBefore = state.manualMinHeightPx;

    b.sourceSizing = manualSourceSizing(b.sourceSizing, b.box);
    const sizingAfter = b.sourceSizing;

    const text = (b.t || b.translated || "").trim();
    if (text && typeof b.targetFontSize !== "number" && state.renderedFontSize > 0) {
      const currentStyle = textStyleRef?.current || ts;
      const globalMult = currentStyle.fontSizeMultiplier || 1.0;
      const divisor = globalMult * oldMult;
      if (divisor > 0) {
        b.targetFontSize = state.renderedFontSize / divisor;
      }
    }
    const scaleRatio = oldMult > 0 ? newMult / oldMult : 1;
    if (delta > 0 && text) {
      const currentStyle = textStyleRef?.current || ts;
      const currentFontFam = resolveCanvasFontFamily(currentStyle.fontFamily);
      const globalMult = currentStyle.fontSizeMultiplier || 1.0;
      const baseFs = typeof b.targetFontSize === "number" ? b.targetFontSize : 16;
      const nextEffectiveFs = Math.max(8, Math.round(baseFs * globalMult * newMult));
      const minWordW = Math.min(
        iw,
        Math.max(
          30,
          minimumBubbleWidthAtFixedFont(
            text,
            nextEffectiveFs,
            currentFontFam,
            !b.isInvalidBox,
            wordWrapLocale,
          ),
        ),
      );
      if (state.currentBw < 160 || state.currentBw < minWordW) {
        const grownW = Math.min(
          iw,
          Math.max(28, minWordW, Math.round(state.currentBw * scaleRatio)),
        );
        const grownH = Math.min(ih, Math.max(20, Math.round(state.currentBh * scaleRatio)));
        state.currentBx = Math.max(0, Math.min(iw - grownW, state.currentBx));
        state.currentBy = Math.max(0, Math.min(ih - grownH, state.currentBy));
        state.currentBw = grownW;
        state.currentBh = grownH;
        if (typeof state.manualMinHeightPx === "number") {
          state.manualMinHeightPx = Math.min(ih, Math.round(state.manualMinHeightPx * scaleRatio));
        }
      }
    }

    b.fontSizeMultiplier = newMult;
    onBubblesMutated?.();
    renderBubble();
    const snapshotAfter = b.layoutSnapshot;
    const targetFsAfter = b.targetFontSize;
    const bxAfter = state.currentBx;
    const byAfter = state.currentBy;
    const bwAfter = state.currentBw;
    const bhAfter = state.currentBh;
    const minHeightAfter = state.manualMinHeightPx;
    saveAdjustment();
    undoManager.push({
      label: delta > 0 ? "เพิ่มขนาดข้อความ" : "ลดขนาดข้อความ",
      undo: () => {
        state.currentBx = bxBefore;
        state.currentBy = byBefore;
        state.currentBw = bwBefore;
        state.currentBh = bhBefore;
        b.fontSizeMultiplier = oldMult;
        b.targetFontSize = targetFsBefore;
        state.manualMinHeightPx = minHeightBefore;
        b.sourceSizing = sizingBefore;
        b.layoutSnapshot = snapshotBefore;
        renderBubble();
        saveAdjustment();
      },
      redo: () => {
        state.currentBx = bxAfter;
        state.currentBy = byAfter;
        state.currentBw = bwAfter;
        state.currentBh = bhAfter;
        b.fontSizeMultiplier = newMult;
        b.targetFontSize = targetFsAfter;
        state.manualMinHeightPx = minHeightAfter;
        b.sourceSizing = sizingAfter;
        b.layoutSnapshot = snapshotAfter;
        renderBubble();
        saveAdjustment();
      },
    });
  };

  wireBubbleKeyboardShortcuts({
    bubble: b,
    wrapper,
    tlContainer,
    pageWidth: iw,
    pageHeight: ih,
    styleActions,
    renderBubble,
    saveAdjustment,
    openLiveEditor,
    deleteBubbleWithUndo,
    adjustBubbleFontSize,
    chrome,
    state,
  });

  return { openLiveEditor, deleteBubbleWithUndo, adjustBubbleFontSize };
};
