import type { SelectionRect } from "../textSelectionBounds";
import type { FixedFontWidthResult } from "../textBoxWidthLayout";
import type {
  OverlayAdjustment,
  OverlayTextStyle,
  TranslatedBubble,
} from "./overlayTypes";

export interface WidthLayoutPreview {
  layout: FixedFontWidthResult;
  text: string;
  widthPx: number;
  fontSizePx: number;
  fontFamily: string;
  isOval: boolean;
  manualMinHeightPx: number;
  availableHeightPx: number;
  locale: string;
}

export interface BubbleRenderSharedState {
  currentBx: number;
  currentBy: number;
  currentBw: number;
  currentBh: number;
  currentRotation: number;
  currentIsItalic: boolean;
  widthSelectionPreview: boolean;
  manualMinHeightPx: number | undefined;
  adj: OverlayAdjustment | undefined;
  layoutOverflow: boolean;
  resizeDragActive: boolean;
  floorBase: { w: number; h: number } | null;
  textSelection: SelectionRect;
  textLayoutOverflow: boolean;
  renderedFontSize: number;
  scriptNotice: string;
  sourceFontLoaded: boolean;
}

export interface BubbleRendererDeps {
  bubble: TranslatedBubble;
  wrapper: HTMLElement;
  canvas: HTMLCanvasElement;
  scriptWarningBadge: HTMLElement;
  textStyle: OverlayTextStyle;
  textStyleRef?: { current?: OverlayTextStyle };
  viewMode: "single" | "scroll" | "offscreen";
  pageWidth: number;
  pageHeight: number;
  targetLocale: string;
  effectiveTarget: string;
  baseAriaLabel: string;
  realBubbles: TranslatedBubble[];
  legacyAdjustment: OverlayAdjustment | undefined;
  adjustmentScaleX: number;
  state: BubbleRenderSharedState;
  updateBubbleFrame: () => void;
}
