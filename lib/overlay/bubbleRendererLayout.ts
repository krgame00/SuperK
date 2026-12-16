import { constrainSourceLayoutHeight } from "../sourceTextSpace";
import {
  calibrateOutputBodyMetric,
  resolveSourceFontSize,
  sourceRegionKey,
  SOURCE_SIZE_POLICY,
  SOURCE_SIZE_FALLBACK_LABEL,
} from "../sourceTextSize";
import {
  hasBrokenThaiLineBreak,
  isStructuredMangaList,
  type FixedFontWidthResult,
} from "../textBoxWidthLayout";
import {
  growBubbleFrameToFit,
  layoutBubbleAtFixedFont,
  measureBubbleRenderFit,
  type BubbleTextFit,
} from "./bubbleTextFit";
import type {
  BubbleProportionalLayout,
  OverlayTextStyle,
} from "./overlayTypes";
import type {
  BubbleRendererDeps,
  WidthLayoutPreview,
} from "./bubbleRendererTypes";

export const LAYOUT_SNAPSHOT_MAX_LINES = 400;

export const isUsableLayoutSnapshot = (
  snapshot: BubbleProportionalLayout | undefined,
  text: string,
  fontFamily: string,
): snapshot is BubbleProportionalLayout =>
  !!snapshot
  && snapshot.text === text
  && snapshot.fontFamily === fontFamily
  && Array.isArray(snapshot.lines)
  && snapshot.lines.length > 0
  && snapshot.lines.length <= LAYOUT_SNAPSHOT_MAX_LINES
  && !hasBrokenThaiLineBreak(snapshot.lines)
  && (!isStructuredMangaList(text) || snapshot.selectionHeight >= (snapshot.lines.length - 1) * snapshot.fontSizePx * 1.15 + snapshot.fontSizePx * 0.85)
  && [
    snapshot.fontSizePx,
    snapshot.lineHeightPx,
    snapshot.frameWidthPx,
    snapshot.frameHeightPx,
    snapshot.selectionX,
    snapshot.selectionY,
    snapshot.selectionWidth,
    snapshot.selectionHeight,
    snapshot.bubbleMult,
    snapshot.globalMult,
  ].every((value) => typeof value === "number" && Number.isFinite(value));

export interface BubbleRenderLayoutResolution {
  bubbleMult: number;
  globalMult: number;
  lockedFs: number | undefined;
  fixedLayout: FixedFontWidthResult | null;
  legacyFit: BubbleTextFit | null;
  snapshotFit: { layout: BubbleProportionalLayout; scale: number } | null;
}

export function resolveBubbleRenderLayout(
  deps: BubbleRendererDeps,
  currentStyle: OverlayTextStyle,
  currentFontFam: string,
  text: string,
  availableHeight: number,
  snapshotScale: number,
  widthLayoutPreview?: WidthLayoutPreview,
): BubbleRenderLayoutResolution {
  const {
    bubble: b,
    canvas: bCanvas,
    pageWidth: iw,
    pageHeight: ih,
    targetLocale: wordWrapLocale,
    realBubbles: real,
    legacyAdjustment: legacyAdj,
    adjustmentScaleX: adjSx,
    state,
  } = deps;

  const isExplicitlyLaidOut = Boolean(
    b.layoutAdjustment?.isAutoOptimized
    || b.layoutAdjustment?.userModified
    || state.adj?.isAutoOptimized
    || state.adj?.userModified,
  );
  const autoSizing = !isExplicitlyLaidOut && b.sourceSizing?.mode === "auto" ? b.sourceSizing : undefined;
  const discardDerivedSize = () => {
    if (b.targetFontSize === autoSizing?.baseFontSizePx) delete b.targetFontSize;
    if (state.adj && autoSizing?.baseFontSizePx !== undefined && state.adj.targetFontSize === autoSizing.baseFontSizePx) delete state.adj.targetFontSize;
    if (legacyAdj && autoSizing?.baseFontSizePx !== undefined && legacyAdj.targetFontSize === autoSizing.baseFontSizePx) delete legacyAdj.targetFontSize;
  };
  if (autoSizing) {
    const evidence = autoSizing.evidence;
    if (evidence.regionKey !== sourceRegionKey(b.box) || evidence.policyVersion !== SOURCE_SIZE_POLICY) {
      b.sourceSizing = {
        mode: "auto",
        status: "fallback",
        evidence: { ...evidence, quality: "unreliable", confidence: 0, reason: "stale-source-region-or-policy" },
        fallbackLabel: SOURCE_SIZE_FALLBACK_LABEL,
      };
      discardDerivedSize();
    } else if (autoSizing.font?.family !== currentFontFam || autoSizing.font?.textKey !== text || !state.sourceFontLoaded) {
      const metricContext = bCanvas.getContext("2d");
      if (metricContext) {
        b.sourceSizing = { ...autoSizing, ...resolveSourceFontSize(evidence, calibrateOutputBodyMetric(metricContext, evidence, currentFontFam, text, state.sourceFontLoaded)) };
        if (b.sourceSizing.status === "matched") b.targetFontSize = b.sourceSizing.baseFontSizePx;
        else discardDerivedSize();
      }
    }
  }

  const bubbleMult = typeof b.fontSizeMultiplier === "number" ? b.fontSizeMultiplier : 1.0;
  const globalMult = currentStyle.fontSizeMultiplier || 1.0;
  const rawLockedFs = typeof b.targetFontSize === "number" && Number.isFinite(b.targetFontSize) && b.targetFontSize > 0
    ? b.targetFontSize
    : (typeof state.adj?.targetFontSize === "number" && Number.isFinite(state.adj.targetFontSize) && state.adj.targetFontSize > 0
      ? state.adj.targetFontSize
      : undefined);
  const lockedFs = typeof rawLockedFs === "number" && adjSx !== 1
    ? Math.max(8, Math.round(rawLockedFs * adjSx))
    : rawLockedFs;

  let fixedLayout: FixedFontWidthResult | null = null;
  let legacyFit: BubbleTextFit | null = null;
  let snapshotFit: { layout: BubbleProportionalLayout; scale: number } | null = null;

  // A usable proportional snapshot replaces re-wrapping: movement,
  // rotation, Undo/Redo and reopening re-render the committed layout
  // exactly (float font size, same lines). A corner release passes an
  // explicit scale to rescale the captured layout crisply in one pass.
  // Matched-auto bubbles always keep the fresh constrained layout so
  // source-space evidence and neighbor caps govern every render.
  const isMatchedAuto = !isExplicitlyLaidOut && b.sourceSizing?.mode === "auto" && b.sourceSizing.status === "matched";
  if (text && !isMatchedAuto && isUsableLayoutSnapshot(b.layoutSnapshot, text, currentFontFam)) {
    if (snapshotScale !== 1) {
      snapshotFit = { layout: b.layoutSnapshot, scale: snapshotScale };
    } else if (
      b.layoutSnapshot.globalMult === globalMult
      && b.layoutSnapshot.bubbleMult === bubbleMult
      && Boolean(b.layoutSnapshot.isItalic) === Boolean(b.isItalic ?? b.italic ?? state.currentIsItalic)
      && Math.abs(state.currentBw - b.layoutSnapshot.frameWidthPx) < 0.5
      && Math.abs(state.currentBh - b.layoutSnapshot.frameHeightPx) < 0.5
    ) {
      snapshotFit = { layout: b.layoutSnapshot, scale: 1 };
    }
  }

  if (snapshotFit) {
    state.textLayoutOverflow = snapshotFit.layout.overflow === true;
  } else {
    if (text && typeof lockedFs === "number") {
      const matchedAuto = !isExplicitlyLaidOut && b.sourceSizing?.mode === "auto" && b.sourceSizing.status === "matched";
      const scaledFs = lockedFs * (currentStyle.fontSizeMultiplier || 1.0) * bubbleMult;
      const effectiveFs = matchedAuto ? scaledFs : Math.max(8, Math.round(scaledFs));
      const savedManualMinimum = state.manualMinHeightPx
        ?? state.adj?.manualMinHeightPx
        ?? (state.adj ? state.currentBh : 25);
      const canReuseWidthPreview = widthLayoutPreview
        && widthLayoutPreview.text === text
        && widthLayoutPreview.widthPx === state.currentBw
        && widthLayoutPreview.fontSizePx === effectiveFs
        && widthLayoutPreview.fontFamily === currentFontFam
        && widthLayoutPreview.isOval === !b.isInvalidBox
        && widthLayoutPreview.manualMinHeightPx === savedManualMinimum
        && widthLayoutPreview.availableHeightPx === availableHeight
        && widthLayoutPreview.locale === wordWrapLocale;
      fixedLayout = canReuseWidthPreview
        ? widthLayoutPreview.layout
        : layoutBubbleAtFixedFont(
            text,
            state.currentBw,
            effectiveFs,
            currentFontFam,
            !b.isInvalidBox,
            savedManualMinimum,
            availableHeight,
            wordWrapLocale,
            false,
            b.scanlineRatios,
          );
      if (matchedAuto) {
        const neighbors = real.filter((other) => other !== b && !other.deleted).flatMap((other) => {
          const layout = other.layoutAdjustment;
          if (!layout) return [];
          const sx = iw / layout.iw, sy = ih / layout.ih;
          const width = layout.bw * sx, height = layout.bh * sy;
          const radians = (layout.rotation || 0) * Math.PI / 180;
          const boundWidth = Math.abs(width * Math.cos(radians)) + Math.abs(height * Math.sin(radians));
          const boundHeight = Math.abs(width * Math.sin(radians)) + Math.abs(height * Math.cos(radians));
          return [{
            x: layout.bx * sx + (width - boundWidth) / 2,
            y: layout.by * sy + (height - boundHeight) / 2,
            width: boundWidth,
            height: boundHeight,
          }];
        });
        const space = b.sourceSizing?.space;
        const evidence = space && space.sourceRevision === b.sourceSizing?.evidence.sourceRevision &&
          space.regionKey === b.sourceSizing?.evidence.regionKey ? space : undefined;
        const constrained = constrainSourceLayoutHeight(
          { x: state.currentBx, y: state.currentBy, width: state.currentBw, height: state.currentBh },
          Math.max(fixedLayout.requiredHeightPx, savedManualMinimum),
          evidence,
          b.userTextSpace && b.userTextSpace.imageWidth === iw && b.userTextSpace.imageHeight === ih ? b.userTextSpace.rect : undefined,
          neighbors,
        );
        state.currentBh = constrained.height;
        fixedLayout = { ...fixedLayout, heightPx: state.currentBh, overflow: fixedLayout.overflow || constrained.overflow };
      } else {
        state.currentBh = fixedLayout.heightPx;
      }
    } else {
      legacyFit = null;
    }

    // Frame floor: when the font has already reached its floor and the
    // text still cannot fit, grow the frame around its center instead of
    // letting the text overflow the bubble. Growth is anchored to the
    // last committed/fitting size (floorBase) so re-renders never
    // compound it, and it pauses entirely while a resize drag is live —
    // otherwise dragging smaller made the frame snap back and balloon.
    if (text && !state.resizeDragActive && !fixedLayout) {
      legacyFit = measureBubbleRenderFit(
        text, state.currentBw, state.currentBh, iw, currentFontFam,
        currentStyle.fontSizeMultiplier || 1.0, bubbleMult, !b.isInvalidBox,
        lockedFs,
        wordWrapLocale,
        false,
        b.scanlineRatios,
      );
      if (legacyFit.fits) {
        state.floorBase = { w: state.currentBw, h: state.currentBh };
      } else {
        if (!state.floorBase) state.floorBase = { w: state.currentBw, h: state.currentBh };
        const lockWidth = Boolean(state.adj || b.layoutAdjustment || lockedFs);
        const baseW = lockWidth ? state.currentBw : state.floorBase.w;
        const grown = growBubbleFrameToFit(
          text, baseW, state.floorBase.h, iw, ih, currentFontFam,
          currentStyle.fontSizeMultiplier || 1.0, bubbleMult, !b.isInvalidBox,
          lockWidth,
          lockedFs,
          wordWrapLocale,
          false,
          b.scanlineRatios,
        );
        state.currentBw = grown.width;
        state.currentBh = grown.height;
        state.floorBase = { w: state.currentBw, h: state.currentBh };
        if (!lockWidth) {
          const cx = state.currentBx + state.currentBw / 2;
          const cy = state.currentBy + state.currentBh / 2;
          state.currentBx = Math.max(0, Math.min(iw - state.currentBw, cx - state.currentBw / 2));
          state.currentBy = Math.max(0, Math.min(ih - state.currentBh, cy - state.currentBh / 2));
        }
        legacyFit = measureBubbleRenderFit(
          text, state.currentBw, state.currentBh, iw, currentFontFam,
          currentStyle.fontSizeMultiplier || 1.0, bubbleMult, !b.isInvalidBox,
          lockedFs, wordWrapLocale,
          false,
          b.scanlineRatios,
        );
      }
    }

    if (text && !fixedLayout && !legacyFit) {
      legacyFit = measureBubbleRenderFit(
        text, state.currentBw, state.currentBh, iw, currentFontFam,
        currentStyle.fontSizeMultiplier || 1.0, bubbleMult, !b.isInvalidBox,
        lockedFs, wordWrapLocale,
        false,
        b.scanlineRatios,
      );
    }
    state.textLayoutOverflow = fixedLayout ? fixedLayout.overflow : Boolean(text && !legacyFit?.fits);
  }

  return {
    bubbleMult,
    globalMult,
    lockedFs,
    fixedLayout,
    legacyFit,
    snapshotFit,
  };
}
