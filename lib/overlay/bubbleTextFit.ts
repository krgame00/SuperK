// Text fitting for overlay bubbles. Extracted from translationOverlay so
// bubbleLayoutOptimizer can consume these helpers without importing the
// overlay painter, which breaks the module cycle at its only value edge.

import {
  layoutTextAtFixedFont,
  minimumWidthForWholeWords,
  type FixedFontWidthResult,
} from "../textBoxWidthLayout";
import { breakWordIntoHyphenatedLines, canHyphenateWord } from "../text/hyphenation";
import { fitTextToBubbleContour } from "../typeset/BubbleTypesetEngine";
import {
  BUBBLE_LINE_HEIGHT_RATIO,
  BUBBLE_OVERFLOW_TOLERANCE,
  BUBBLE_SAFE_PADDING_RATIO,
  OVAL_CHORD_MARGIN_RATIO,
  analyticalOvalChordRatio,
  computeBubbleLineWidth,
  formatStructuredMangaText,
  getSharedMeasureCtx,
  isStructuredMangaList,
  segmentTextIntoWords,
} from "../typeset/textLayoutCore";
import { balanceWrappedLines, stripManualLineBreaks } from "./smartLineBalance";
import { resolveEffectiveScanlineRatios } from "../state/contourFitSetting";

export { getSharedMeasureCtx, stripManualLineBreaks };

export interface BubbleTextFit {
  fontSize: number;
  lines: string[];
  lineHeight: number;
  fits: boolean;
}

export const wrapTextForBubble = (
  text: string,
  maxW: number,
  maxH: number,
  fs: number,
  fontFamily: string = "sans-serif",
  isOval: boolean = true,
  locale: string = "th",
  scanlineRatios?: number[],
  enableHyphenation: boolean = false,
): string[] => {
  if (!text || !text.trim()) return [];

  const structuredList = isStructuredMangaList(text);
  const effectiveText = structuredList ? formatStructuredMangaText(text) : text;
  const effectiveIsOval = isOval && !structuredList;
  const effectiveScanlineRatios = resolveEffectiveScanlineRatios(scanlineRatios);

  let measureFn: (str: string) => number;
  const tempCtx = getSharedMeasureCtx();
  if (tempCtx) {
    tempCtx.font = `bold ${fs}px ${fontFamily}`;
    measureFn = (str: string) => tempCtx.measureText(str).width;
  } else {
    measureFn = (str: string) => str.length * (fs * 0.6);
  }

  if (effectiveText.includes("\n")) {
    const outLines: string[] = [];
    const bulletIndentReserve = structuredList ? Math.round(fs * 0.9) : 0;
    for (const rawParagraph of effectiveText.split(/\r?\n/)) {
      const paragraph = rawParagraph.trim();
      if (!paragraph) continue;
      const isBulletPara = structuredList && (paragraph.startsWith("•") || paragraph.startsWith("-"));
      let isContinuation = false;
      const limitForLine = () =>
        isBulletPara && isContinuation ? Math.max(fs * 2, maxW - bulletIndentReserve) : maxW;
      const paraWords = segmentTextIntoWords(paragraph, locale);
      let cur = "";
      for (const w of paraWords) {
        if (/^\s+$/u.test(w)) {
          if (!cur) continue;
          if (measureFn(cur + w) > limitForLine()) {
            outLines.push(cur.trimEnd());
            cur = "";
            if (isBulletPara) isContinuation = true;
          } else {
            cur += w;
          }
          continue;
        }
        if (
          enableHyphenation &&
          canHyphenateWord(w) &&
          measureFn(w) > limitForLine() * BUBBLE_OVERFLOW_TOLERANCE
        ) {
          if (cur) {
            outLines.push(cur.trimEnd());
            cur = "";
            if (isBulletPara) isContinuation = true;
          }
          const broken = breakWordIntoHyphenatedLines(
            w,
            measureFn,
            () => limitForLine(),
            outLines.length,
          );
          for (let i = 0; i < broken.lines.length - 1; i++) {
            outLines.push(broken.lines[i].trimEnd());
            if (isBulletPara) isContinuation = true;
          }
          cur = broken.lines[broken.lines.length - 1];
          continue;
        }
        const test = cur ? cur + w : w;
        if (measureFn(test) > limitForLine() && cur) {
          outLines.push(cur.trimEnd());
          cur = w.trimStart();
          if (isBulletPara) isContinuation = true;
        } else {
          cur = test;
        }
      }
      if (cur) outLines.push(cur.trimEnd());
    }
    return outLines.length > 0 ? outLines : [text];
  }

  const wds = segmentTextIntoWords(effectiveText, locale);
  const lineH = fs * 1.35;
  const estimatedLineCount = Math.max(1, Math.round(maxH / lineH));

  const getLineMaxW = (lineIndex: number, totalLines: number): number => {
    if (!effectiveIsOval || totalLines <= 1) return maxW;
    return computeBubbleLineWidth({
      lineIndex,
      lineCount: totalLines,
      maxWidth: maxW,
      fontSizePx: fs,
      isOval: effectiveIsOval,
      scanlineRatios: effectiveScanlineRatios,
      scanlineMargin: 1.0,
      ovalMargin: OVAL_CHORD_MARGIN_RATIO,
      scanlineFallback: 0.85,
      minScanlineRatio: 0.25,
      useScanlineOnSingleLine: false,
    });
  };

  let bestLines: string[] = [];
  let bestUsedHyphenation = false;

  for (let tryLines = Math.max(1, estimatedLineCount - 1); tryLines <= estimatedLineCount + 3; tryLines++) {
    const lines: string[] = [];
    let cur = "";
    let lineIdx = 0;
    let usedHyphenation = false;

    for (const w of wds) {
      let allowedW = getLineMaxW(lineIdx, tryLines);
      if (/^\s+$/u.test(w)) {
        if (!cur) continue;
        if (measureFn(cur + w) > allowedW) {
          lines.push(cur.trimEnd());
          cur = "";
          lineIdx++;
          allowedW = getLineMaxW(lineIdx, tryLines);
        } else {
          cur += w;
        }
        continue;
      }

      if (
        enableHyphenation &&
        canHyphenateWord(w) &&
        measureFn(w) > allowedW * BUBBLE_OVERFLOW_TOLERANCE
      ) {
        if (cur) {
          lines.push(cur.trimEnd());
          cur = "";
          lineIdx++;
        }
        const broken = breakWordIntoHyphenatedLines(
          w,
          measureFn,
          (idx) => getLineMaxW(idx, tryLines),
          lineIdx,
        );
        for (let i = 0; i < broken.lines.length - 1; i++) {
          lines.push(broken.lines[i].trimEnd());
          lineIdx++;
        }
        cur = broken.lines[broken.lines.length - 1];
        usedHyphenation = true;
        continue;
      }

      const test = cur ? (cur + w) : w;
      if (measureFn(test) > allowedW && cur) {
        lines.push(cur.trimEnd());
        cur = "";
        lineIdx++;
        allowedW = getLineMaxW(lineIdx, tryLines);
      }

      cur = cur ? (cur + w) : w;
    }
    if (cur) lines.push(cur.trimEnd());

    bestLines = lines;
    bestUsedHyphenation = usedHyphenation;
    if (lines.length * lineH <= maxH * 1.15) {
      break;
    }
  }

  if (!bestUsedHyphenation && bestLines.length >= 2) {
    const dpResult = balanceWrappedLines(
      wds,
      bestLines.length,
      getLineMaxW,
      measureFn,
      effectiveIsOval,
      locale,
    );
    if (dpResult && dpResult.lines.length === bestLines.length) {
      return dpResult.lines;
    }
  }

  return bestLines.length > 0 ? bestLines : [text];
};

export function layoutBubbleAtFixedFont(
  text: string,
  widthPx: number,
  fontSizePx: number,
  fontFamily: string,
  isOval: boolean,
  manualMinHeightPx: number,
  availableHeightPx: number,
  locale = "th",
  enableHyphenation = false,
  scanlineRatios?: number[],
): FixedFontWidthResult {
  const measureContext = getSharedMeasureCtx();
  if (measureContext) measureContext.font = `bold ${fontSizePx}px ${fontFamily}`;
  return layoutTextAtFixedFont({
    text,
    widthPx,
    fontSizePx,
    fontFamily,
    locale,
    manualMinHeightPx,
    availableHeightPx,
    isOval,
    enableHyphenation,
    scanlineRatios: resolveEffectiveScanlineRatios(scanlineRatios),
    measureText: measureContext
      ? (value) => measureContext.measureText(value).width
      : (value) => value.length * (fontSizePx * 0.6),
  });
}

export function fitTextForBubble(
  text: string,
  width: number,
  height: number,
  fontFamily: string = "sans-serif",
  isOval: boolean = true,
  fontSizeMultiplier = 1,
  minFontSize = 14,
  locale = "th",
  enableHyphenation = false,
  scanlineRatios?: number[],
): BubbleTextFit {
  const effectiveIsOval = isOval && !isStructuredMangaList(text);
  const effectiveScanlineRatios = resolveEffectiveScanlineRatios(scanlineRatios);
  const safeW = width * BUBBLE_SAFE_PADDING_RATIO;
  const safeH = height * BUBBLE_SAFE_PADDING_RATIO;
  const maxFs = Math.max(minFontSize, Math.round(Math.min(height * 0.55, width * 0.55, 96) * fontSizeMultiplier));

  const tempCtx = getSharedMeasureCtx();

  // If authentic contour scanlineRatios are provided, delegate to BubbleTypesetEngine
  if (effectiveIsOval && Array.isArray(effectiveScanlineRatios) && effectiveScanlineRatios.length > 0) {
    const measureFn = tempCtx
      ? (str: string, fs: number, fam: string) => {
          tempCtx.font = `bold ${fs}px ${fam}`;
          return tempCtx.measureText(str).width;
        }
      : (str: string, fs: number) => str.length * (fs * 0.6);
    const contourRes = fitTextToBubbleContour(
      measureFn,
      text,
      { x: 0, y: 0, width: safeW, height: safeH, scanlineRatios: effectiveScanlineRatios },
      fontFamily,
      minFontSize,
      maxFs,
      BUBBLE_LINE_HEIGHT_RATIO,
      locale,
      enableHyphenation,
    );
    const lines = contourRes.lines.map((l) => l.text);
    const totalH = lines.length * contourRes.lineHeight;
    let maxWidthOk = true;
    for (let i = 0; i < contourRes.lines.length; i++) {
      const w = measureFn(contourRes.lines[i].text, contourRes.fontSize, fontFamily);
      if (w > contourRes.lines[i].maxWidth * BUBBLE_OVERFLOW_TOLERANCE) {
        maxWidthOk = false;
        break;
      }
    }
    return {
      fontSize: contourRes.fontSize,
      lines: lines.length > 0 ? lines : [text],
      lineHeight: contourRes.lineHeight,
      fits: totalH <= safeH && maxWidthOk,
    };
  }

  let bestFit: BubbleTextFit = {
    fontSize: minFontSize,
    lines: wrapTextForBubble(text, safeW, safeH, minFontSize, fontFamily, effectiveIsOval, locale, effectiveScanlineRatios, enableHyphenation),
    lineHeight: minFontSize * BUBBLE_LINE_HEIGHT_RATIO,
    fits: false,
  };

  for (let fs = maxFs; fs >= minFontSize; fs--) {
    const lineH = fs * BUBBLE_LINE_HEIGHT_RATIO;
    const lines = wrapTextForBubble(text, safeW, safeH, fs, fontFamily, effectiveIsOval, locale, effectiveScanlineRatios, enableHyphenation);
    const totalH = lines.length * lineH;

    let maxWidthOk = true;
    if (tempCtx) {
      tempCtx.font = `bold ${fs}px ${fontFamily}`;
      for (let i = 0; i < lines.length; i++) {
        const allowed = effectiveIsOval && lines.length > 1
          ? safeW * analyticalOvalChordRatio(i, lines.length)
          : safeW;
        if (tempCtx.measureText(lines[i]).width > allowed * BUBBLE_OVERFLOW_TOLERANCE) {
          maxWidthOk = false;
          break;
        }
      }
    } else {
      for (const l of lines) {
        if (l.length * (fs * 0.6) > safeW * BUBBLE_OVERFLOW_TOLERANCE) {
          maxWidthOk = false;
          break;
        }
      }
    }

    if (totalH <= safeH && maxWidthOk) {
      return {
        fontSize: fs,
        lines,
        lineHeight: lineH,
        fits: true,
      };
    }
    if (fs === minFontSize) {
      bestFit = {
        fontSize: fs,
        lines,
        lineHeight: lineH,
        fits: totalH <= safeH && maxWidthOk,
      };
    }
  }

  return bestFit;
}

export const getReadableMinimumFontSize = (pageWidth: number): number => {
  if (!pageWidth || pageWidth <= 0) return 14;
  return Math.max(14, Math.round(pageWidth * 0.0225));
};

export function measureBubbleRenderFit(
  text: string,
  width: number,
  height: number,
  pageWidth: number,
  fontFamily: string,
  globalMultiplier: number,
  bubbleMultiplier: number,
  isOval: boolean,
  targetFontSize?: number,
  locale = "th",
  enableHyphenation = false,
  scanlineRatios?: number[],
): BubbleTextFit {
  if (typeof targetFontSize === "number" && targetFontSize > 0) {
    const effectiveFs = Math.max(8, Math.round(targetFontSize * globalMultiplier * bubbleMultiplier));
    const layout = layoutBubbleAtFixedFont(
      text, width, effectiveFs, fontFamily, isOval, 0, height, locale, enableHyphenation, scanlineRatios,
    );
    return {
      fontSize: effectiveFs,
      lines: layout.lines,
      lineHeight: effectiveFs * BUBBLE_LINE_HEIGHT_RATIO,
      fits: !layout.overflow,
    };
  }
  const targetMinimum = Math.max(14, Math.round(getReadableMinimumFontSize(pageWidth) * 0.75));
  const allowedMinimum = Math.max(8, Math.round(targetMinimum * Math.min(1, bubbleMultiplier)));
  return fitTextForBubble(
    text,
    width * 0.92,
    height * 0.92,
    fontFamily,
    isOval,
    globalMultiplier * bubbleMultiplier,
    allowedMinimum,
    locale,
    enableHyphenation,
    scanlineRatios,
  );
}

/** The export overlay may grow a non-fitting frame up to 2.5x before drawing. */
export function growBubbleFrameToFit(
  text: string,
  baseWidth: number,
  baseHeight: number,
  pageWidth: number,
  pageHeight: number,
  fontFamily: string,
  globalMultiplier: number,
  bubbleMultiplier: number,
  isOval: boolean,
  lockWidth = false,
  targetFontSize?: number,
  locale = "th",
  enableHyphenation = false,
  scanlineRatios?: number[],
): { width: number; height: number } {
  const maxWidth = lockWidth ? baseWidth : Math.min(pageWidth, baseWidth * 1.4);
  const maxHeight = Math.min(pageHeight, baseHeight * 2.5);
  let width = baseWidth;
  let height = baseHeight;
  if (measureBubbleRenderFit(text, width, height, pageWidth, fontFamily, globalMultiplier, bubbleMultiplier, isOval, targetFontSize, locale, enableHyphenation, scanlineRatios).fits) {
    return { width, height };
  }
  for (let guard = 0; guard < 30; guard++) {
    const nextWidth = lockWidth ? width : Math.min(maxWidth, width * 1.12);
    const nextHeight = Math.min(maxHeight, height * 1.12);
    if (nextWidth <= width + 0.5 && nextHeight <= height + 0.5) break;
    width = nextWidth;
    height = nextHeight;
    if (measureBubbleRenderFit(text, width, height, pageWidth, fontFamily, globalMultiplier, bubbleMultiplier, isOval, targetFontSize, locale, enableHyphenation, scanlineRatios).fits) break;
  }
  return { width, height };
}

export function minimumBubbleWidthAtFixedFont(
  text: string,
  fontSizePx: number,
  fontFamily: string,
  isOval: boolean,
  locale: string,
): number {
  const measureContext = getSharedMeasureCtx();
  if (measureContext) measureContext.font = `bold ${fontSizePx}px ${fontFamily}`;
  return minimumWidthForWholeWords({
    text,
    fontSizePx,
    isOval,
    locale,
    measureText: measureContext
      ? (value) => measureContext.measureText(value).width
      : (value) => value.length * (fontSizePx * 0.6),
  });
}

export function measureTextLinesWidth(
  lines: string[],
  fontSize: number,
  fontFamily: string = "sans-serif",
): number {
  if (!lines || lines.length === 0) return 0;
  const tempCtx = getSharedMeasureCtx();
  if (tempCtx) {
    tempCtx.font = `bold ${fontSize}px ${fontFamily}`;
    let maxW = 0;
    for (const line of lines) {
      const w = tempCtx.measureText(line).width;
      if (w > maxW) maxW = w;
    }
    return maxW;
  }
  let maxLen = 0;
  for (const line of lines) {
    if (line.length > maxLen) maxLen = line.length;
  }
  return maxLen * (fontSize * 0.6);
}

export interface AdaptiveBubbleLayout extends BubbleTextFit {
  width: number;
  height: number;
}

export function fitTextInAdaptiveBubble(
  text: string,
  width: number,
  height: number,
  fontFamily: string = "sans-serif",
  isOval: boolean = true,
  fontSizeMultiplier = 1,
  minFontSize = 14,
  maxScale = 3.0,
  locale = "th",
): AdaptiveBubbleLayout {
  let curW = width;
  let curH = height;
  const maxW = width * maxScale;
  const maxH = height * maxScale;

  let fit = fitTextForBubble(text, curW, curH, fontFamily, isOval, fontSizeMultiplier, minFontSize, locale);

  while ((curW < maxW || curH < maxH) && !fit.fits) {
    curW = Math.min(maxW, curW * 1.25);
    curH = Math.min(maxH, curH * 1.25);
    fit = fitTextForBubble(text, curW, curH, fontFamily, isOval, fontSizeMultiplier, minFontSize, locale);
    if (fit.fits) break;
  }

  if (fit.lines.length > 0) {
    const textH = (fit.lines.length - 1) * fit.lineHeight + fit.fontSize * 1.25;
    const textW = measureTextLinesWidth(fit.lines, fit.fontSize, fontFamily);
    const snugW = Math.max(28, Math.min(curW, Math.ceil(textW * 1.22)));
    const snugH = Math.max(20, Math.min(curH, Math.ceil(textH * 1.22)));
    return {
      ...fit,
      width: snugW,
      height: snugH,
    };
  }

  return { ...fit, width: curW, height: curH };
}
