import type { TranslatedBubble } from "./overlayTypes";
import { undoManager } from "../undoManager";
import type { BubbleStyleActions } from "./bubbleStyleActions";
import type { BubbleRenderSharedState, WidthLayoutPreview } from "./bubbleRendererTypes";
import type { SelectionChromeHandle } from "./interactionTypes";

export interface BubbleKeyboardShortcutsDeps {
  bubble: TranslatedBubble;
  wrapper: HTMLElement;
  tlContainer: HTMLElement;
  pageWidth: number;
  pageHeight: number;
  styleActions: BubbleStyleActions;
  renderBubble: (availableHeight?: number, snapshotScale?: number, widthLayoutPreview?: WidthLayoutPreview) => void;
  saveAdjustment: () => void;
  openLiveEditor: () => void;
  deleteBubbleWithUndo: () => void;
  adjustBubbleFontSize: (delta: number) => void;
  chrome: SelectionChromeHandle;
  state: BubbleRenderSharedState;
}

export function wireBubbleKeyboardShortcuts(deps: BubbleKeyboardShortcutsDeps): void {
  const {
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
  } = deps;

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
      chrome.setSelectedBubble(null);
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
}
