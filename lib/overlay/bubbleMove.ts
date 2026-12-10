// Selection, keyboard shortcuts and pointer-drag movement for a bubble
// wrapper. This unit owns the wrapper's hover/selection styling, the drag
// preview loop and the live editor / delete / font-size actions that the
// resize chrome toolbar reuses.

import type { TranslatedBubble, OverlayTextStyle } from "./overlayTypes";
import { undoManager } from "../undoManager";
import { manualSourceSizing } from "../sourceTextSize";
import { sampleBubbleRegion } from "../colorMatching/canvasSampler";
import { extractTextColors } from "../colorMatching/sampleTextColors";
import { inferTextStyleCategory } from "../colorMatching/nearbyStyleFallback";
import type { WarpConfig } from "../tools/TextWarpRenderer";
import { openBubbleLiveEditor } from "./bubbleEditor";
import type { BubbleStyleActions } from "./bubbleStyleActions";
import { resolveCanvasFontFamily } from "./canvasFont";
import { minimumBubbleWidthAtFixedFont } from "./bubbleTextFit";
import type { BubbleRenderSharedState, WidthLayoutPreview } from "./bubbleRenderer";
import type { ReviewApiKeyProvider } from "./qualityReviewActions";
import type { SelectionChromeHandle } from "./interactionTypes";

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
    selectedBubbleBridgeByWrapper,
    setSelectedBubble,
    getSelectedBubble,
    cancelDragPreviews,
  } = chrome;

  wrapper.addEventListener('mouseenter', () => { if (getSelectedBubble() !== wrapper) selectionFrame.style.outline = "1.5px dashed rgba(249,115,22,0.65)"; });
  wrapper.addEventListener('mouseleave', () => { if (getSelectedBubble() !== wrapper) selectionFrame.style.outline = "none"; });

  let isDragging = false;
  let hasDragged = false;
  let dragStartX = 0, dragStartY = 0;
  let initialBx = 0, initialBy = 0;
  let initialBw = 0, initialBh = 0;
  let pendingMoveFrame: number | null = null;
  let pendingMovePointer: {clientX:number;clientY:number} | null = null;
  const cancelMovePreview = () => {
    if (pendingMoveFrame !== null) window.cancelAnimationFrame(pendingMoveFrame);
    pendingMoveFrame = null;
    pendingMovePointer = null;
  };
  cancelDragPreviews.push(cancelMovePreview);
  const applyMovePosition = (clientX:number,clientY:number) => {
    const rect = tlContainer.getBoundingClientRect();
    if (!(rect.width > 0 && rect.height > 0)) return;
    state.currentBx = initialBx + (clientX - dragStartX) * (iw / rect.width);
    state.currentBy = initialBy + (clientY - dragStartY) * (ih / rect.height);
    updateBubbleFrame();
  };

  wrapper.addEventListener('pointerdown', (e) => {
    const target = e.target as HTMLElement;
    if (target.closest('.action-handle') || target.closest('.delete-btn') || target.closest('.edit-btn')) return;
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

  wrapper.addEventListener('pointermove', (e) => {
    if (!isDragging) return;
    e.stopPropagation();
    if (!hasDragged) {
      if (Math.hypot(e.clientX - dragStartX, e.clientY - dragStartY) < 3) return;
      hasDragged = true;
    }
    pendingMovePointer = {clientX:e.clientX,clientY:e.clientY};
    if (pendingMoveFrame === null) pendingMoveFrame = window.requestAnimationFrame(() => {
      pendingMoveFrame = null;
      const latest = pendingMovePointer;
      pendingMovePointer = null;
      if (latest && isDragging && !isStaleOverlay()) applyMovePosition(latest.clientX,latest.clientY);
    });
  });

  wrapper.addEventListener('pointerup', (e) => {
    if (isDragging) {
      e.stopPropagation();
      cancelMovePreview();
      if (hasDragged) {
        applyMovePosition(e.clientX,e.clientY);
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

  wrapper.addEventListener('pointercancel', (e) => {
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

  wrapper.addEventListener('lostpointercapture', () => {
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

  const captureInspectorSnapshot = () => {
    const ext = b as {
      fontFamily?: string;
      isBold?: boolean;
      align?: string;
      boxFill?: string;
      opacity?: number;
      strokeWidth?: number;
    };
    return {
      t: b.t,
      translated: b.translated,
      bx: state.currentBx,
      by: state.currentBy,
      bw: state.currentBw,
      bh: state.currentBh,
      fontFamily: ext.fontFamily,
      fontSizeMultiplier: b.fontSizeMultiplier,
      targetFontSize: b.targetFontSize,
      sourceSizing: b.sourceSizing ? { ...b.sourceSizing } : undefined,
      userTextSpace: b.userTextSpace
        ? { ...b.userTextSpace, rect: { ...b.userTextSpace.rect } }
        : undefined,
      isBold: ext.isBold,
      isItalic: state.currentIsItalic,
      bIsItalic: b.isItalic,
      bItalic: b.italic,
      align: ext.align,
      boxFill: ext.boxFill,
      opacity: ext.opacity,
      speaker: b.speaker,
      speakerConfirmed: b.speakerConfirmed,
      strokeWidth: ext.strokeWidth,
      styleProfile: b.styleProfile ? { ...b.styleProfile } : undefined,
      warp: b.warp ? { ...b.warp } : undefined,
      layoutSnapshot: b.layoutSnapshot,
    };
  };

  const restoreInspectorSnapshot = (snap: ReturnType<typeof captureInspectorSnapshot>) => {
    const ext = b as {
      fontFamily?: string;
      isBold?: boolean;
      align?: string;
      boxFill?: string;
      opacity?: number;
      strokeWidth?: number;
    };
    b.t = snap.t;
    b.translated = snap.translated;
    state.currentBx = snap.bx;
    state.currentBy = snap.by;
    state.currentBw = snap.bw;
    state.currentBh = snap.bh;
    ext.fontFamily = snap.fontFamily;
    b.fontSizeMultiplier = snap.fontSizeMultiplier;
    b.targetFontSize = snap.targetFontSize;
    b.sourceSizing = snap.sourceSizing ? { ...snap.sourceSizing } : undefined;
    b.userTextSpace = snap.userTextSpace
      ? { ...snap.userTextSpace, rect: { ...snap.userTextSpace.rect } }
      : undefined;
    ext.isBold = snap.isBold;
    state.currentIsItalic = snap.isItalic;
    b.isItalic = snap.bIsItalic;
    b.italic = snap.bItalic;
    ext.align = snap.align;
    ext.boxFill = snap.boxFill;
    ext.opacity = snap.opacity;
    b.speaker = snap.speaker;
    b.speakerConfirmed = snap.speakerConfirmed;
    ext.strokeWidth = snap.strokeWidth;
    b.styleProfile = snap.styleProfile ? { ...snap.styleProfile } : undefined;
    b.warp = snap.warp ? { ...snap.warp } : undefined;
    b.layoutSnapshot = snap.layoutSnapshot;
    renderBubble();
    saveAdjustment();
  };

  selectedBubbleBridgeByWrapper.set(wrapper, {
    bubble: b,
    bubbleId,
    getFontSize: () => Math.round(state.renderedFontSize || b.targetFontSize || 20),
    getGeometry: () => ({
      x: Math.round(state.currentBx),
      y: Math.round(state.currentBy),
      width: Math.round(state.currentBw),
      height: Math.round(state.currentBh),
    }),
    applyUpdates: (updates: Record<string, unknown>) => {
      const before = captureInspectorSnapshot();
      if (typeof updates.text === "string") {
        b.t = updates.text;
        b.translated = updates.text;
      }
      if (typeof updates.width === "number" && Number.isFinite(updates.width) && updates.width > 0) {
        if (typeof b.targetFontSize !== "number" && state.renderedFontSize > 0) {
          const currentStyle = textStyleRef?.current || ts;
          const globalMult = currentStyle.fontSizeMultiplier || 1.0;
          const bubbleMult = typeof b.fontSizeMultiplier === "number" ? b.fontSizeMultiplier : 1.0;
          const divisor = globalMult * bubbleMult;
          if (divisor > 0) {
            b.targetFontSize = state.renderedFontSize / divisor;
          }
        }
        state.currentBw = Math.max(30, Math.min(iw, updates.width));
        if (typeof updates.x === "number" && Number.isFinite(updates.x)) {
          state.currentBx = Math.max(0, Math.min(Math.max(0, iw - state.currentBw), updates.x));
        }
        b.userTextSpace = {
          owner: "manual",
          rect: { x: state.currentBx, y: state.currentBy, width: state.currentBw, height: state.currentBh },
          imageWidth: iw,
          imageHeight: ih,
        };
      } else if (typeof updates.x === "number" && Number.isFinite(updates.x)) {
        state.currentBx = Math.max(0, Math.min(Math.max(0, iw - state.currentBw), updates.x));
      }
      if (typeof updates.fontFamily === "string") {
        (b as { fontFamily?: string }).fontFamily = updates.fontFamily;
      }
      if (typeof updates.fontSize === "number" && updates.fontSize > 0) {
        const currentStyle = textStyleRef?.current || ts;
        const globalMult = currentStyle.fontSizeMultiplier || 1.0;
        b.fontSizeMultiplier = 1.0;
        b.targetFontSize = globalMult > 0 ? updates.fontSize / globalMult : updates.fontSize;
        b.sourceSizing = manualSourceSizing(b.sourceSizing, b.box);
      }
      if (typeof updates.isBold === "boolean") {
        (b as { isBold?: boolean }).isBold = updates.isBold;
      }
      if (typeof updates.isItalic === "boolean") {
        state.currentIsItalic = updates.isItalic;
        b.isItalic = updates.isItalic;
        b.italic = updates.isItalic;
      }
      if (typeof updates.align === "string") {
        (b as { align?: string }).align = updates.align;
      }
      if ("boxFill" in updates) {
        (b as { boxFill?: string }).boxFill = updates.boxFill as string | undefined;
      }
      if (typeof updates.opacity === "number") {
        (b as { opacity?: number }).opacity = updates.opacity;
      }
      if (typeof updates.speaker === "string") {
        b.speaker = updates.speaker.trim();
      }
      if (typeof updates.speakerConfirmed === "boolean") {
        b.speakerConfirmed = updates.speakerConfirmed;
      }
      if (typeof updates.strokeWidth === "number") {
        (b as { strokeWidth?: number }).strokeWidth = updates.strokeWidth;
      }
      if (typeof updates.color === "string") {
        b.styleProfile = {
          ...(b.styleProfile ?? {
            fill: updates.color,
            outline: "#ffffff",
            hasOutline: true,
            outlineWidthRatio: 0.16,
            source: "manual",
          }),
          fill: updates.color,
          source: "manual",
          ownershipMode: "manual",
        };
      }
      if (typeof updates.strokeColor === "string") {
        b.styleProfile = {
          ...(b.styleProfile ?? {
            fill: "#000000",
            outline: updates.strokeColor,
            hasOutline: true,
            outlineWidthRatio: 0.16,
            source: "manual",
          }),
          outline: updates.strokeColor,
          hasOutline: true,
          source: "manual",
          ownershipMode: "manual",
        };
      }
      if (typeof updates.ownershipMode === "string") {
        if (b.styleProfile) {
          b.styleProfile = {
            ...b.styleProfile,
            ownershipMode: updates.ownershipMode as "auto" | "readable" | "manual",
            source: updates.ownershipMode === "manual" ? "manual" : "auto",
          };
        }
      }
      if ("warp" in updates) {
        b.warp = updates.warp as WarpConfig | undefined;
      }
      delete b.layoutSnapshot;
      renderBubble();
      saveAdjustment();
      const after = captureInspectorSnapshot();
      undoManager.push({
        label: "แก้ไขรูปแบบข้อความ",
        undo: () => restoreInspectorSnapshot(before),
        redo: () => restoreInspectorSnapshot(after),
      });
    },
    deleteBubble: () => deleteBubbleWithUndo(),
    reanalyzeColor: () => {
      if (img && (img.naturalWidth > 0 || img.width > 0) && b.box && b.box.length === 4) {
        const sample = sampleBubbleRegion(img, b.box);
        if (sample) {
          const before = captureInspectorSnapshot();
          const profile = extractTextColors(sample);
          profile.category = inferTextStyleCategory(b);
          b.styleProfile = profile;
          delete b.layoutSnapshot;
          renderBubble();
          saveAdjustment();
          const after = captureInspectorSnapshot();
          undoManager.push({
            label: "วิเคราะห์สีข้อความใหม่",
            undo: () => restoreInspectorSnapshot(before),
            redo: () => restoreInspectorSnapshot(after),
          });
        }
      }
    },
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

    b.sourceSizing = manualSourceSizing(b.sourceSizing,b.box);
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

  wrapper.addEventListener("keydown", (e) => {
    if (e.target !== wrapper) return;

    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      openLiveEditor();
      return;
    }

    if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      e.stopPropagation();
      adjustBubbleFontSize(0.12);
      return;
    }

    if (e.key === "-" || e.key === "_") {
      e.preventDefault();
      e.stopPropagation();
      adjustBubbleFontSize(-0.12);
      return;
    }

    if ((e.key === "i" || e.key === "I") && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      e.stopPropagation();
      styleActions.toggleBubbleItalic();
      return;
    }

    if ((e.key === "q" || e.key === "Q") && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      e.stopPropagation();
      const normRot = ((state.currentRotation + 540) % 360) - 180;
      styleActions.applyBubbleRotationAndSlant(Math.round((normRot - 4) * 10) / 10, Boolean(b.isItalic ?? b.italic ?? true), "หมุนข้อความเอียงขึ้น (-4°)");
      return;
    }

    if ((e.key === "e" || e.key === "E") && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      e.stopPropagation();
      const normRot = ((state.currentRotation + 540) % 360) - 180;
      styleActions.applyBubbleRotationAndSlant(Math.round((normRot + 4) * 10) / 10, Boolean(b.isItalic ?? b.italic ?? true), "หมุนข้อความเอียงลง (+4°)");
      return;
    }

    if (e.key === "0" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      e.stopPropagation();
      styleActions.applyBubbleRotationAndSlant(0, false, "รีเซ็ตมุมเอียงข้อความ");
      return;
    }

    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      e.stopPropagation();
      deleteBubbleWithUndo();
      return;
    }

    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setSelectedBubble(null);
      tlContainer.focus();
      return;
    }

    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) {
      e.preventDefault();
      e.stopPropagation();

      const delta = e.shiftKey ? 10 : 1;
      const initBx = state.currentBx;
      const initBy = state.currentBy;
      const initBw = state.currentBw;
      const initBh = state.currentBh;
      const initSnapshot = b.layoutSnapshot;

      if (e.altKey) {
        if (e.key === "ArrowRight") {
          state.currentBw = Math.max(20, Math.min(iw - state.currentBx, state.currentBw + delta));
        } else if (e.key === "ArrowLeft") {
          state.currentBw = Math.max(20, state.currentBw - delta);
        } else if (e.key === "ArrowDown") {
          state.currentBh = Math.max(20, Math.min(ih - state.currentBy, state.currentBh + delta));
        } else if (e.key === "ArrowUp") {
          state.currentBh = Math.max(20, state.currentBh - delta);
        }
      } else {
        if (e.key === "ArrowRight") {
          state.currentBx = Math.max(0, Math.min(iw - state.currentBw, state.currentBx + delta));
        } else if (e.key === "ArrowLeft") {
          state.currentBx = Math.max(0, Math.min(iw - state.currentBw, state.currentBx - delta));
        } else if (e.key === "ArrowDown") {
          state.currentBy = Math.max(0, Math.min(ih - state.currentBh, state.currentBy + delta));
        } else if (e.key === "ArrowUp") {
          state.currentBy = Math.max(0, Math.min(ih - state.currentBh, state.currentBy - delta));
        }
      }

      if (state.currentBx !== initBx || state.currentBy !== initBy || state.currentBw !== initBw || state.currentBh !== initBh) {
        renderBubble();
        const committedSnapshot = b.layoutSnapshot;
        saveAdjustment();
        const newBx = state.currentBx, newBy = state.currentBy, newBw = state.currentBw, newBh = state.currentBh;
        undoManager.push({
          label: e.altKey ? "ปรับขนาดกล่องข้อความ" : "ย้ายตำแหน่งกล่องข้อความ",
          undo: () => {
            state.currentBx = initBx; state.currentBy = initBy; state.currentBw = initBw; state.currentBh = initBh;
            b.layoutSnapshot = initSnapshot;
            renderBubble();
            saveAdjustment();
          },
          redo: () => {
            state.currentBx = newBx; state.currentBy = newBy; state.currentBw = newBw; state.currentBh = newBh;
            b.layoutSnapshot = committedSnapshot;
            renderBubble();
            saveAdjustment();
          },
        });
      }
    }
  });

  return { openLiveEditor, deleteBubbleWithUndo, adjustBubbleFontSize };
};
