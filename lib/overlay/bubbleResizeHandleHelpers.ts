import { undoManager } from "../undoManager";
import type { SourceSizing } from "../sourceTextSize";
import { rotateLocalPoint, type SelectionRect } from "../textSelectionBounds";
import { resolveCanvasFontFamily } from "./canvasFont";
import { measureBubbleRenderFit, minimumBubbleWidthAtFixedFont } from "./bubbleTextFit";
import type { BubbleProportionalLayout, OverlayTextStyle, TranslatedBubble } from "./overlayTypes";

export type ResizeHandleId = "rotate" | "scale" | "width" | "move";

export interface ResizeHandleConfig {
  id: ResizeHandleId;
  pos: string;
  cursor: string;
  title: string;
  size: number;
  icon: string;
}

export const RESIZE_HANDLE_CONFIGS: readonly ResizeHandleConfig[] = [
  {
    id: "rotate",
    pos: "nw",
    cursor: "grab",
    title: "หมุนข้อความ (ดูดมุมฉาก 90° อัตโนมัติ)",
    size: 30,
    icon: `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg>`,
  },
  {
    id: "scale",
    pos: "ne",
    cursor: "nesw-resize",
    title: "ปรับขนาดเฉียง (ย่อ-ขยายทั้งกล่องและตัวหนังสือ)",
    size: 30,
    icon: `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/></svg>`,
  },
  {
    id: "width",
    pos: "e",
    cursor: "ew-resize",
    title: "ปรับความกว้าง (ลากซ้าย-ขวา เพื่อตัดบรรทัดใหม่ ขนาดตัวหนังสือเท่าเดิม)",
    size: 30,
    icon: `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polygon points="6,8 2,12 6,16" fill="currentColor"/><polygon points="18,8 22,12 18,16" fill="currentColor"/><line x1="4" y1="12" x2="20" y2="12"/></svg>`,
  },
  {
    id: "move",
    pos: "sw",
    cursor: "move",
    title: "ย้ายตำแหน่ง (ลากเพื่อย้ายกล่อง)",
    size: 30,
    icon: `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="5 9 2 12 5 15"/><polyline points="9 5 12 2 15 5"/><polyline points="15 19 12 22 9 19"/><polyline points="19 9 22 12 19 15"/><line x1="2" x2="22" y1="12" y2="12"/><line x1="12" x2="12" y1="2" y2="22"/></svg>`,
  },
];

export function createResizeHandleElement(config: ResizeHandleConfig): {
  handle: HTMLDivElement;
  restoreHandleTransition: () => void;
} {
  const { id, pos, cursor, title, icon, size } = config;
  const handle = document.createElement("div");
  handle.className = `action-handle action-handle--${id}`;
  handle.setAttribute("data-translation-chrome", "true");
  handle.setAttribute("data-handle-position", pos);
  handle.title = title;
  const handleSize = size || 36;
  const handleZIndex = id === "scale" ? 54 : id === "rotate" ? 53 : id === "move" ? 52 : 51;
  const defaultHandleTransition =
    "opacity 120ms ease, box-shadow 120ms ease, filter 120ms ease, transform 120ms ease";
  const restoreHandleTransition = () => {
    handle.style.transition = defaultHandleTransition;
  };
  handle.dataset.baseTranslate = "translate(-50%, -50%)";
  handle.style.cssText = `position:absolute; box-sizing:border-box; width:${handleSize}px; height:${handleSize}px; background:#ffffff; border:2.5px solid var(--primary, #f43f5e); border-radius:50%; z-index:${handleZIndex}; opacity:0; pointer-events:none; display:flex; align-items:center; justify-content:center; color:var(--primary, #f43f5e); cursor:${cursor}; box-shadow:0 3px 10px rgba(0,0,0,0.35); transition:${defaultHandleTransition}; touch-action:none; user-select:none; transform:translate(-50%, -50%) scale(1);`;
  handle.innerHTML = icon;

  handle.addEventListener("mouseenter", () => {
    handle.style.filter = "brightness(1.05)";
    handle.style.boxShadow = "0 6px 16px rgba(244,63,94,0.45)";
    handle.style.borderColor = "var(--primary-hover, #e11d48)";
    const baseTranslate = handle.dataset.baseTranslate || "translate(-50%, -50%)";
    handle.style.transform = `${baseTranslate} scale(1.06)`;
  });
  handle.addEventListener("mouseleave", () => {
    handle.style.filter = "";
    handle.style.boxShadow = "0 3px 10px rgba(0,0,0,0.35)";
    handle.style.borderColor = "var(--primary, #f43f5e)";
    const baseTranslate = handle.dataset.baseTranslate || "translate(-50%, -50%)";
    handle.style.transform = `${baseTranslate} scale(1)`;
  });

  return { handle, restoreHandleTransition };
}

export function computeWidthGeometryForDrag(
  dx: number,
  dragInitBw: number,
  dragInitBx: number,
  minimumWordWidth: number,
  pageWidth: number,
): { width: number; left: number } {
  const requestedWidth = Math.max(30, dragInitBw + dx);
  const minimumWidth = Math.max(30, minimumWordWidth);
  if (dx < 0 && minimumWidth > pageWidth) {
    return { width: dragInitBw, left: dragInitBx };
  }
  if (dx < 0 && dragInitBw < minimumWidth) {
    return { width: dragInitBw, left: dragInitBx };
  }
  if (dx < 0 && requestedWidth <= minimumWidth) {
    const width = Math.min(minimumWidth, pageWidth);
    return {
      width,
      left: Math.max(0, Math.min(dragInitBx, pageWidth - width)),
    };
  }
  return { width: requestedWidth, left: dragInitBx };
}

export interface BubbleResizeUndoSnapshot {
  bx: number;
  by: number;
  bw: number;
  bh: number;
  rot: number;
  fontMult: number;
  sizing: SourceSizing | undefined;
  userSpace: TranslatedBubble["userTextSpace"];
  targetFs: number | undefined;
  manualMinHeight: number | undefined;
  snapshot: BubbleProportionalLayout | undefined;
}

export function pushBubbleResizeUndoEntry(params: {
  id: ResizeHandleId;
  bubble: TranslatedBubble;
  state: {
    currentBx: number;
    currentBy: number;
    currentBw: number;
    currentBh: number;
    currentRotation: number;
    manualMinHeightPx?: number;
    floorBase: { w: number; h: number } | null;
  };
  initial: BubbleResizeUndoSnapshot;
  final: BubbleResizeUndoSnapshot;
  renderBubble: () => void;
  saveAdjustment: () => void;
}): void {
  const { id, bubble: b, state, initial, final, renderBubble, saveAdjustment } = params;
  if (
    final.bx === initial.bx &&
    final.by === initial.by &&
    final.bw === initial.bw &&
    final.bh === initial.bh &&
    final.rot === initial.rot &&
    final.fontMult === initial.fontMult &&
    final.targetFs === initial.targetFs &&
    final.manualMinHeight === initial.manualMinHeight
  ) {
    return;
  }

  const applySnapshot = (snap: BubbleResizeUndoSnapshot) => {
    state.currentBx = snap.bx;
    state.currentBy = snap.by;
    state.currentBw = snap.bw;
    state.currentBh = snap.bh;
    state.currentRotation = snap.rot;
    b.fontSizeMultiplier = snap.fontMult;
    b.sourceSizing = snap.sizing;
    b.userTextSpace = snap.userSpace;
    b.targetFontSize = snap.targetFs;
    state.manualMinHeightPx = snap.manualMinHeight;
    b.layoutSnapshot = snap.snapshot;
    state.floorBase = { w: snap.bw, h: snap.bh };
    renderBubble();
    saveAdjustment();
  };

  undoManager.push({
    label:
      id === "width"
        ? "ปรับความกว้างกล่องข้อความ"
        : id === "scale"
          ? "ปรับขนาดกล่องข้อความ"
          : id === "rotate"
            ? "หมุนกล่องข้อความ"
            : "ย้ายตำแหน่งกล่องข้อความ",
    undo: () => applySnapshot(initial),
    redo: () => applySnapshot(final),
  });
}

export function pinScaleAnchorPosition(
  state: {
    currentBx: number;
    currentBy: number;
    currentBw: number;
    currentBh: number;
    currentRotation: number;
    textSelection: SelectionRect;
  },
  scaleAnchor: { x: number; y: number },
  pageWidth: number,
  pageHeight: number,
): void {
  const point = rotateLocalPoint(
    state.textSelection.x,
    state.textSelection.y + state.textSelection.height,
    state.currentBw,
    state.currentBh,
    state.currentRotation,
  );
  state.currentBx = scaleAnchor.x - point.x;
  state.currentBy = scaleAnchor.y - point.y;
  if (state.currentRotation === 0 && state.currentBw <= pageWidth && state.currentBh <= pageHeight) {
    if (state.currentBx < 0) state.currentBx = 0;
    if (state.currentBy < 0) state.currentBy = 0;
    if (state.currentBx + state.currentBw > pageWidth) state.currentBx = Math.max(0, pageWidth - state.currentBw);
    if (state.currentBy + state.currentBh > pageHeight) state.currentBy = Math.max(0, pageHeight - state.currentBh);
  }
}

export function prepareWidthDragState(params: {
  bubble: TranslatedBubble;
  state: {
    currentBx: number;
    currentBy: number;
    currentBw: number;
    currentBh: number;
    textSelection: SelectionRect;
    manualMinHeightPx?: number;
    adj?: { isAutoOptimized?: boolean; manualMinHeightPx?: number; bh: number };
  };
  pageWidth: number;
  pageHeight: number;
  textStyle: OverlayTextStyle;
  wordWrapLocale: string;
  initTargetFs: number | undefined;
}): {
  dragInitBx: number;
  dragInitBy: number;
  dragInitBw: number;
  dragTargetFs: number | undefined;
  minimumWordWidth: number;
} {
  const { bubble: b, state, pageWidth: iw, pageHeight: ih, textStyle: currentStyle, wordWrapLocale, initTargetFs } = params;
  let dragInitBx = state.currentBx;
  let dragInitBy = state.currentBy;
  let dragInitBw = state.currentBw;
  let dragTargetFs = initTargetFs;
  let minimumWordWidth = 30;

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
    dragInitBx = snugX;
    dragInitBw = snugW;
  }
  if (state.currentBy < 0 || state.currentBy + state.currentBh > ih) {
    dragInitBy = Math.max(0, Math.min(Math.max(0, ih - Math.min(state.currentBh, ih)), state.currentBy));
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
    const currentFontFam = resolveCanvasFontFamily(currentStyle.fontFamily);
    const bubbleMult = typeof b.fontSizeMultiplier === "number" ? b.fontSizeMultiplier : 1.0;
    const globalMult = currentStyle.fontSizeMultiplier || 1.0;
    if (typeof initTargetFs !== "number") {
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
      dragTargetFs = multiplier > 0 ? prevFit.fontSize / multiplier : prevFit.fontSize;
      b.targetFontSize = dragTargetFs;
    }
    const targetFs = typeof b.targetFontSize === "number" ? b.targetFontSize : dragTargetFs || 16;
    const effectiveFs = Math.max(8, Math.round(targetFs * globalMult * bubbleMult));
    minimumWordWidth = Math.max(
      30,
      minimumBubbleWidthAtFixedFont(text, effectiveFs, currentFontFam, !b.isInvalidBox, wordWrapLocale),
    );
  }

  return { dragInitBx, dragInitBy, dragInitBw, dragTargetFs, minimumWordWidth };
}
