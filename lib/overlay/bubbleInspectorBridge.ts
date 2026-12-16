import type { TranslatedBubble, OverlayTextStyle } from "./overlayTypes";
import { undoManager } from "../undoManager";
import { manualSourceSizing } from "../sourceTextSize";
import { sampleBubbleRegion } from "../colorMatching/canvasSampler";
import { extractTextColors } from "../colorMatching/sampleTextColors";
import { inferTextStyleCategory } from "../colorMatching/nearbyStyleFallback";
import type { WarpConfig } from "../tools/TextWarpRenderer";
import type { BubbleRenderSharedState, WidthLayoutPreview } from "./bubbleRendererTypes";
import type { SelectionChromeHandle } from "./interactionTypes";

export interface BubbleInspectorBridgeDeps {
  bubble: TranslatedBubble;
  wrapper: HTMLElement;
  image: HTMLImageElement | null;
  bubbleId: string;
  pageWidth: number;
  pageHeight: number;
  textStyle: OverlayTextStyle;
  textStyleRef?: { current?: OverlayTextStyle };
  renderBubble: (availableHeight?: number, snapshotScale?: number, widthLayoutPreview?: WidthLayoutPreview) => void;
  saveAdjustment: () => void;
  deleteBubbleWithUndo: () => void;
  chrome: SelectionChromeHandle;
  state: BubbleRenderSharedState;
}

export function registerBubbleInspectorBridge(deps: BubbleInspectorBridgeDeps): void {
  const {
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
  } = deps;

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

  chrome.selectedBubbleBridgeByWrapper.set(wrapper, {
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
}
