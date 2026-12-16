// Per-bubble canvas renderer for the overlay. The paint closure hands the
// live per-bubble state through an accessor-backed object so the drag,
// resize and keyboard handlers and this renderer keep mutating the same
// variables instead of drifting onto copies.

import { measureTextSelection } from "../textSelectionBounds";
import { resolveBubbleTextStyle } from "../colorMatching/resolveTextStyle";
import {
  fitTextVertically,
  isCJKLanguage,
  shouldPreferVerticalTypesetting,
  type VerticalTypesetResult,
} from "../typeset/verticalTypography";
import { inspectTargetText, formatOffendingCharacters } from "../languagePolicy";
import { measureBubbleRenderFit } from "./bubbleTextFit";
import { resolveBubbleFontFamily } from "./canvasFont";
import {
  LAYOUT_SNAPSHOT_MAX_LINES,
  resolveBubbleRenderLayout,
} from "./bubbleRendererLayout";
import { paintBubbleCanvas } from "./bubbleRendererPaint";
import type {
  BubbleRendererDeps,
  WidthLayoutPreview,
} from "./bubbleRendererTypes";

export type {
  BubbleRenderSharedState,
  BubbleRendererDeps,
  WidthLayoutPreview,
} from "./bubbleRendererTypes";

export const renderBubbleContent = (
  deps: BubbleRendererDeps,
  availableHeight?: number,
  snapshotScale = 1,
  widthLayoutPreview?: WidthLayoutPreview,
): void => {
  const {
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
    updateBubbleFrame,
  } = deps;
  const state = deps.state;
  const resolvedAvailableHeight = availableHeight === undefined
    ? Math.max(0, ih - state.currentBy)
    : availableHeight;
  const currentStyle = textStyleRef?.current || ts;
  const rawText = b.t || b.translated || "";
  const scriptInspection = inspectTargetText(rawText, effectiveTarget);
  const text = scriptInspection.status === "eligible" ? scriptInspection.normalizedText.trim() : scriptInspection.normalizedText;
  wrapper.dataset.scriptStatus = scriptInspection.status;
  state.scriptNotice = scriptInspection.status === "blocked"
    ? scriptInspection.reason === "excluded-script"
      ? `ซ่อนคำแปลที่ผิดอักษร: ${formatOffendingCharacters(scriptInspection.offendingCharacters)} — เปิดแก้ไขข้อความ`
      : "ยังไม่ยืนยันภาษาของหน้า — เปิดแก้ไขข้อความ"
    : scriptInspection.normalizedText !== rawText ? "แสดงตัวเลขในรูปแบบที่รองรับ โดยเก็บข้อความเดิมไว้" : "";
  if (rawText && scriptInspection.status === "blocked" && viewMode !== "offscreen") {
    scriptWarningBadge.hidden = false;
    scriptWarningBadge.textContent = scriptInspection.reason === "excluded-script"
      ? `⚠️ พบอักษรปน (${formatOffendingCharacters(scriptInspection.offendingCharacters)}) — ดับเบิลคลิกเพื่อแก้`
      : "⚠️ ยังไม่ยืนยันภาษา — ดับเบิลคลิกเพื่อแก้";
  } else {
    scriptWarningBadge.hidden = true;
    scriptWarningBadge.textContent = "";
  }
  wrapper.title = state.scriptNotice;
  wrapper.setAttribute("aria-label", [baseAriaLabel, state.scriptNotice].filter(Boolean).join("; "));

  const currentFontFam = resolveBubbleFontFamily(b, currentStyle);
  const {
    bubbleMult,
    globalMult,
    lockedFs,
    fixedLayout,
    legacyFit,
    snapshotFit,
  } = resolveBubbleRenderLayout(
    deps,
    currentStyle,
    currentFontFam,
    text,
    resolvedAvailableHeight,
    snapshotScale,
    widthLayoutPreview,
  );

  bCanvas.width = Math.round(state.currentBw);
  bCanvas.height = Math.round(state.currentBh);
  const ctx = bCanvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, state.currentBw, state.currentBh);
  if (!text || scriptInspection.status === "blocked") {
    state.textSelection = { x: 0, y: 0, width: state.currentBw, height: state.currentBh };
    // An empty frame has no proportional layout to reuse later.
    if (!text) delete b.layoutSnapshot;
    updateBubbleFrame();
    return;
  }

  const resolvedStyle = resolveBubbleTextStyle(b, currentStyle);
  const customOpacity = (b as { opacity?: number }).opacity;
  const opacity = typeof customOpacity === "number" ? customOpacity : (resolvedStyle.opacity ?? 1.0);
  const fit = snapshotFit
    ? {
        fontSize: snapshotFit.layout.fontSizePx * snapshotFit.scale,
        lines: snapshotFit.layout.lines,
        lineHeight: snapshotFit.layout.lineHeightPx * snapshotFit.scale,
        fits: true,
      }
    : fixedLayout
      ? {
          fontSize: fixedLayout.fontSizePx,
          lines: fixedLayout.lines,
          lineHeight: fixedLayout.fontSizePx * 1.30,
          fits: !state.layoutOverflow,
        }
      : legacyFit ?? measureBubbleRenderFit(
          text,
          state.currentBw,
          state.currentBh,
          iw,
          currentFontFam,
          currentStyle.fontSizeMultiplier || 1.0,
          bubbleMult,
          !b.isInvalidBox,
          lockedFs,
          wordWrapLocale,
          false,
          b.scanlineRatios,
        );
  const isVerticalRequested = Boolean(
    (b as { vertical?: boolean }).vertical ??
    (isCJKLanguage(wordWrapLocale) && shouldPreferVerticalTypesetting(state.currentBw, state.currentBh, wordWrapLocale))
  );
  const verticalFit: VerticalTypesetResult | null = isVerticalRequested
    ? fitTextVertically(
        text,
        {
          x: 0,
          y: 0,
          width: state.currentBw,
          height: state.currentBh,
          scanlineRatios: b.scanlineRatios ?? [],
        },
        10,
        Math.max(14, Math.round(Math.min(state.currentBh * 0.45, state.currentBw * 0.45, 96) * bubbleMult)),
      )
    : null;
  const isVerticalActive = Boolean(verticalFit && verticalFit.columns.length > 0);
  const fontSize = isVerticalActive && verticalFit ? verticalFit.fontSize : fit.fontSize;
  state.renderedFontSize = fontSize;
  const lines = fit.lines;
  const lineH = snapshotFit
    ? snapshotFit.layout.lineHeightPx * snapshotFit.scale
    : fixedLayout ? fontSize * 1.30 : Math.min(fontSize * 1.30, state.currentBh / Math.max(1, lines.length));

  const { structuredRender, totalH, startY, leftPad } = paintBubbleCanvas({
    bubble: b,
    bCanvas,
    ctx,
    state,
    pageHeight: ih,
    text,
    lines,
    fontSize,
    lineH,
    currentFontFam,
    resolvedStyle,
    opacity,
    snapshotScale,
    isVerticalActive,
    verticalFit,
  });

  // Snapshot renders keep the captured selection (scaled for a corner
  // release) so the crisp redraw, reopening, and Undo/Redo all show the
  // exact previewed geometry; its padding is additive while scaling is
  // proportional, so re-measuring would shift the anchor between the
  // previewed and committed states. Fresh renders take the measurement.
  const avgLineH = lines.length > 1 ? totalH / (lines.length - 1) : lineH;
  const baseMeasuredSelection = snapshotFit
    ? {
        x: snapshotFit.layout.selectionX * snapshotFit.scale,
        y: snapshotFit.layout.selectionY * snapshotFit.scale,
        width: snapshotFit.layout.selectionWidth * snapshotFit.scale,
        height: snapshotFit.layout.selectionHeight * snapshotFit.scale,
      }
    : measureTextSelection(ctx, lines, fontSize, avgLineH, state.currentBw, state.currentBh);
  if (structuredRender && lines.length > 0) {
    const strokePad = (ctx.lineWidth > 0 ? ctx.lineWidth / 2 : 0) + 4;
    const topY = Math.max(0, Math.floor(startY - fontSize * 0.85 - strokePad));
    const botY = Math.min(state.currentBh, Math.ceil(startY + totalH + fontSize * 0.65 + strokePad));
    const minX = Math.max(0, Math.min(Math.floor(leftPad - strokePad), Math.floor(baseMeasuredSelection.x)));
    const maxX = Math.min(
      state.currentBw,
      Math.max(
        Math.ceil(state.currentBw - leftPad + strokePad),
        Math.ceil(baseMeasuredSelection.x + baseMeasuredSelection.width),
      ),
    );
    state.textSelection = {
      x: minX,
      y: topY,
      width: Math.max(20, maxX - minX),
      height: Math.max(20, botY - topY),
    };
  } else {
    state.textSelection = baseMeasuredSelection;
  }
  // Capture the bounded proportional layout of this render so corner
  // drags preview with this bitmap and later re-renders (movement,
  // rotation, Undo/Redo, reopen) reproduce it exactly.
  if (lines.length > 0 && lines.length <= LAYOUT_SNAPSHOT_MAX_LINES) {
    b.layoutSnapshot = {
      text,
      fontFamily: currentFontFam,
      fontSizePx: fontSize,
      lineHeightPx: lineH,
      lines: [...lines],
      frameWidthPx: state.currentBw,
      frameHeightPx: state.currentBh,
      selectionX: state.textSelection.x,
      selectionY: state.textSelection.y,
      selectionWidth: state.textSelection.width,
      selectionHeight: state.textSelection.height,
      bubbleMult,
      globalMult,
      isItalic: state.currentIsItalic,
      overflow: state.textLayoutOverflow,
    };
  }
  updateBubbleFrame();
};
