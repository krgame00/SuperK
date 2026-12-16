import type { ResolvedTextStyle } from "../colorMatching/adaptiveReadability";
import { renderWarpedText } from "../tools/TextWarpRenderer";
import { resolveCategoryTypography, type BubbleCategory } from "../typography/comicTypography";
import type { VerticalTypesetResult } from "../typeset/verticalTypography";
import {
  isStructuredMangaList,
  isStructuredSectionHeaderLine,
} from "../textBoxWidthLayout";
import type { TranslatedBubble } from "./overlayTypes";
import type { BubbleRenderSharedState } from "./bubbleRendererTypes";

export const canvasShadowColor = (color: string, opacity: number): string => {
  const hex = color.trim().match(/^#([0-9a-f]{6})$/i);
  if (!hex) return color;
  const value = hex[1];
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, opacity))})`;
};

export interface PaintBubbleCanvasOptions {
  bubble: TranslatedBubble;
  bCanvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  state: BubbleRenderSharedState;
  pageHeight: number;
  text: string;
  lines: string[];
  fontSize: number;
  lineH: number;
  currentFontFam: string;
  resolvedStyle: ResolvedTextStyle;
  opacity: number;
  snapshotScale: number;
  isVerticalActive: boolean;
  verticalFit: VerticalTypesetResult | null;
}

export interface PaintBubbleCanvasResult {
  structuredRender: boolean;
  totalH: number;
  startY: number;
  leftPad: number;
}

export function paintBubbleCanvas(opts: PaintBubbleCanvasOptions): PaintBubbleCanvasResult {
  const {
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
  } = opts;

  const textColor = resolvedStyle.textColor;
  const outlineColor = resolvedStyle.textOutline;

  const comicCategory = (b.bubbleCategory || (b as { category?: BubbleCategory }).category) as BubbleCategory | undefined;
  const categoryRules = comicCategory ? resolveCategoryTypography(comicCategory, fontSize, b.warp) : undefined;

  state.currentIsItalic = Boolean(
    b.isItalic ?? b.italic ?? (categoryRules?.fontStyle === "italic" ? true : state.currentIsItalic),
  );
  const isBoldFlag = (b as { isBold?: boolean }).isBold ?? true;
  const weightToken = categoryRules?.fontWeight ?? (isBoldFlag ? "bold" : "normal");
  const fontStylePrefix = state.currentIsItalic ? `italic ${weightToken}` : weightToken;
  ctx.globalAlpha = opacity;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `${fontStylePrefix} ${fontSize}px ${currentFontFam}`;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.miterLimit = 2;
  ctx.strokeStyle = outlineColor;
  const customStrokeWidth = (b as { strokeWidth?: number }).strokeWidth;
  const baseOutlineWidth = resolvedStyle.hasOutline
    ? Math.max(
        categoryRules?.dynamicStrokeWidth ?? (resolvedStyle.outlineWidthRatio >= 0.18 ? 3.2 : 1),
        fontSize * resolvedStyle.outlineWidthRatio,
      )
    : 0;
  ctx.lineWidth =
    typeof customStrokeWidth === "number"
      ? customStrokeWidth
      : baseOutlineWidth;

  let fillPaint: string | CanvasGradient = textColor;
  const gradient = resolvedStyle.fillGradient;
  if (gradient && gradient.stops.length >= 2) {
    const angle = (gradient.angleDeg * Math.PI) / 180;
    const half = Math.max(state.currentBw, state.currentBh) / 2;
    const cx = state.currentBw / 2;
    const cy = state.currentBh / 2;
    const dx = Math.cos(angle) * half;
    const dy = Math.sin(angle) * half;
    const canvasGradient = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
    for (const stop of gradient.stops) {
      canvasGradient.addColorStop(Math.max(0, Math.min(1, stop.offset)), stop.color);
    }
    fillPaint = canvasGradient;
  }

  const visualEffect = resolvedStyle.shadow;
  if (visualEffect) {
    ctx.shadowColor = canvasShadowColor(visualEffect.color, visualEffect.opacity);
    ctx.shadowBlur = Math.max(0, fontSize * visualEffect.blurRatio);
    ctx.shadowOffsetX = fontSize * visualEffect.offsetXRatio;
    ctx.shadowOffsetY = fontSize * visualEffect.offsetYRatio;
  } else {
    ctx.shadowColor = "rgba(0,0,0,0)";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
  }

  const structuredRender = isStructuredMangaList(text);
  const lineYOffsets: number[] = [];
  let seenBullet = false;
  if (structuredRender && lines.length > 0) {
    let accY = 0;
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      const isBulletStart = trimmed.startsWith("•") || trimmed.startsWith("-");
      const isHeader = !isBulletStart && isStructuredSectionHeaderLine(trimmed);
      if (i > 0) {
        if (isHeader) {
          accY += fontSize * (seenBullet ? 1.62 : 1.42);
        } else if (isBulletStart) {
          accY += fontSize * 1.36;
        } else {
          accY += fontSize * 1.22;
        }
      }
      if (isBulletStart) seenBullet = true;
      else if (isHeader) seenBullet = false;
      lineYOffsets.push(accY);
    }
  } else {
    for (let i = 0; i < lines.length; i++) {
      lineYOffsets.push(i * lineH);
    }
  }

  const totalH = lineYOffsets.length > 0 ? lineYOffsets[lineYOffsets.length - 1] : 0;
  const neededCanvasH = lines.length > 0 ? Math.ceil(totalH + fontSize * 1.55) : state.currentBh;
  if (structuredRender && !state.resizeDragActive && snapshotScale === 1 && state.currentBh < neededCanvasH) {
    state.currentBh = Math.min(ih, Math.max(state.currentBh, neededCanvasH));
    if (state.currentBy + state.currentBh > ih) {
      state.currentBy = Math.max(0, ih - state.currentBh);
    }
    state.textLayoutOverflow = neededCanvasH > ih;
    bCanvas.height = Math.round(state.currentBh);
    ctx.clearRect(0, 0, state.currentBw, state.currentBh);
    ctx.globalAlpha = opacity;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `${fontStylePrefix} ${fontSize}px ${currentFontFam}`;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.miterLimit = 2;
    ctx.strokeStyle = outlineColor;
    ctx.lineWidth = resolvedStyle.hasOutline
      ? Math.max(resolvedStyle.outlineWidthRatio >= 0.18 ? 3.2 : 1, fontSize * resolvedStyle.outlineWidthRatio)
      : 0;
    if (visualEffect) {
      ctx.shadowColor = canvasShadowColor(visualEffect.color, visualEffect.opacity);
      ctx.shadowBlur = Math.max(0, fontSize * visualEffect.blurRatio);
      ctx.shadowOffsetX = fontSize * visualEffect.offsetXRatio;
      ctx.shadowOffsetY = fontSize * visualEffect.offsetYRatio;
    }
  }

  // Overflow frames anchor the first line to the top padding so the
  // leading lines stay readable instead of symmetric clipping that can
  // hide both the first and last lines behind the frame edges.
  const startY = state.textLayoutOverflow
    ? Math.max(fontSize * 0.75, lineH / 2)
    : (state.currentBh / 2) - (totalH / 2);
  let inBulletItem = false;
  const leftPad = Math.max(6, Math.round(state.currentBw * 0.04));
  const indentPad = leftPad + Math.round(fontSize * 0.85);

  const effectiveWarp =
    b.warp && b.warp.type !== "none"
      ? b.warp
      : categoryRules?.warpConfig;
  const isWarped = Boolean(
    effectiveWarp &&
    (effectiveWarp.type !== "none" ||
      (typeof effectiveWarp.horizontal === "number" && Math.abs(effectiveWarp.horizontal) >= 0.001) ||
      (typeof effectiveWarp.vertical === "number" && Math.abs(effectiveWarp.vertical) >= 0.001))
  );
  let activeCtx: CanvasRenderingContext2D = ctx;
  let warpCanvas: HTMLCanvasElement | OffscreenCanvas | null = null;
  if (isWarped) {
    warpCanvas =
      typeof OffscreenCanvas !== "undefined"
        ? new OffscreenCanvas(bCanvas.width, bCanvas.height)
        : document.createElement("canvas");
    warpCanvas.width = bCanvas.width;
    warpCanvas.height = bCanvas.height;
    activeCtx = warpCanvas.getContext("2d") as CanvasRenderingContext2D;
    activeCtx.globalAlpha = opacity;
    activeCtx.textAlign = "center";
    activeCtx.textBaseline = "middle";
    activeCtx.font = `${fontStylePrefix} ${fontSize}px ${currentFontFam}`;
    activeCtx.lineJoin = "round";
    activeCtx.lineCap = "round";
    activeCtx.miterLimit = 2;
    activeCtx.strokeStyle = outlineColor;
    activeCtx.lineWidth = ctx.lineWidth;
    if (visualEffect) {
      activeCtx.shadowColor = ctx.shadowColor;
      activeCtx.shadowBlur = ctx.shadowBlur;
      activeCtx.shadowOffsetX = ctx.shadowOffsetX;
      activeCtx.shadowOffsetY = ctx.shadowOffsetY;
    }
  }

  const customBoxFill = (b as { boxFill?: string }).boxFill;
  if (typeof customBoxFill === "string" && customBoxFill.trim()) {
    activeCtx.save();
    activeCtx.fillStyle = customBoxFill;
    activeCtx.fillRect(0, 0, state.currentBw, state.currentBh);
    activeCtx.restore();
  }

  const drawLineWithOptionalSlant = (lineText: string, drawX: number, drawY: number) => {
    if (state.currentIsItalic && typeof activeCtx.save === "function" && typeof activeCtx.transform === "function" && typeof activeCtx.restore === "function") {
      activeCtx.save();
      const slant = -0.18;
      activeCtx.transform(1, 0, slant, 1, -drawY * slant, 0);
      if (resolvedStyle.hasOutline && activeCtx.lineWidth > 0) {
        activeCtx.strokeText(lineText, drawX, drawY);
      }
      activeCtx.fillStyle = fillPaint;
      activeCtx.fillText(lineText, drawX, drawY);
      activeCtx.restore();
    } else {
      if (resolvedStyle.hasOutline && activeCtx.lineWidth > 0) {
        activeCtx.strokeText(lineText, drawX, drawY);
      }
      activeCtx.fillStyle = fillPaint;
      activeCtx.fillText(lineText, drawX, drawY);
    }
  };

  if (isVerticalActive && verticalFit) {
    activeCtx.textAlign = "center";
    activeCtx.textBaseline = "middle";
    for (const col of verticalFit.columns) {
      for (const glyph of col.glyphs) {
        const drawX = col.x + (glyph.offsetX ?? 0);
        const drawY = glyph.y;
        if (glyph.rotateDeg) {
          activeCtx.save();
          activeCtx.translate(drawX, drawY);
          activeCtx.rotate((glyph.rotateDeg * Math.PI) / 180);
          drawLineWithOptionalSlant(glyph.char, 0, 0);
          activeCtx.restore();
        } else {
          drawLineWithOptionalSlant(glyph.char, drawX, drawY);
        }
      }
    }
  } else {
    lines.forEach((l, i) => {
      const yPos = startY + (lineYOffsets[i] ?? i * lineH);
      if (structuredRender) {
        const trimmed = l.trim();
        const isBulletStart = trimmed.startsWith("•") || trimmed.startsWith("-");
        const isSectionHeader = !isBulletStart && (isStructuredSectionHeaderLine(trimmed) || !inBulletItem);
        if (isBulletStart) {
          inBulletItem = true;
          activeCtx.textAlign = "left";
          drawLineWithOptionalSlant(l, leftPad, yPos);
        } else if (isSectionHeader) {
          inBulletItem = false;
          activeCtx.textAlign = "center";
          drawLineWithOptionalSlant(l, state.currentBw / 2, yPos);
        } else {
          activeCtx.textAlign = "left";
          drawLineWithOptionalSlant(l, indentPad, yPos);
        }
      } else {
        const customAlign = (b as { align?: "left" | "center" | "right" }).align || "center";
        activeCtx.textAlign = customAlign;
        const alignX =
          customAlign === "left"
            ? leftPad
            : customAlign === "right"
              ? state.currentBw - leftPad
              : state.currentBw / 2;
        drawLineWithOptionalSlant(l, alignX, yPos);
      }
    });
  }
  activeCtx.textAlign = "center";

  if (isWarped && warpCanvas && effectiveWarp) {
    ctx.clearRect(0, 0, state.currentBw, state.currentBh);
    renderWarpedText(ctx, warpCanvas, 0, 0, effectiveWarp);
  }

  return {
    structuredRender,
    totalH,
    startY,
    leftPad,
  };
}
