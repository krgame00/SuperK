import { breakWordIntoHyphenatedLines, canHyphenateWord } from "./text/hyphenation";
import {
  BUBBLE_LINE_HEIGHT_RATIO,
  BUBBLE_OVERFLOW_TOLERANCE,
  BUBBLE_SAFE_PADDING_RATIO,
  OVAL_CHORD_MARGIN_RATIO,
  STRUCTURED_LIST_LINE_HEIGHT_RATIO,
  computeBubbleLineWidth,
  formatStructuredMangaText,
  graphemesOf,
  hasBrokenThaiLineBreak,
  isStructuredMangaList,
  isStructuredSectionHeaderLine,
  segmentTextIntoWords,
} from "./typeset/textLayoutCore";

export {
  formatStructuredMangaText,
  hasBrokenThaiLineBreak,
  isStructuredMangaList,
  isStructuredSectionHeaderLine,
  segmentTextIntoWords,
};

export interface FixedFontWidthInput {
  text: string;
  widthPx: number;
  fontSizePx: number;
  fontFamily: string;
  locale?: string;
  manualMinHeightPx: number;
  availableHeightPx: number;
  isOval: boolean;
  enableHyphenation?: boolean;
  scanlineRatios?: number[];
  measureText: (value: string) => number;
}

export interface FixedFontWidthResult {
  lines: string[];
  fontSizePx: number;
  requiredHeightPx: number;
  heightPx: number;
  overflow: boolean;
}

const MAX_OVAL_LINE_CANDIDATES = 256;

function allowedWidthAt(
  lineIndex: number,
  lineCount: number,
  safeWidthPx: number,
  fontSizePx: number,
  isOval: boolean,
  scanlineRatios?: number[],
): number {
  return computeBubbleLineWidth({
    lineIndex,
    lineCount,
    maxWidth: safeWidthPx,
    fontSizePx,
    isOval,
    scanlineRatios,
    scanlineMargin: OVAL_CHORD_MARGIN_RATIO,
    ovalMargin: OVAL_CHORD_MARGIN_RATIO,
    scanlineFallback: 1.0,
    useScanlineOnSingleLine: true,
  });
}

function singleWordAllowedWidth(
  safeWidthPx: number,
  fontSizePx: number,
  isOval: boolean,
  scanlineRatios?: number[],
): number {
  if (!isOval && (!scanlineRatios || scanlineRatios.length === 0)) return safeWidthPx;
  return allowedWidthAt(0, 2, safeWidthPx, fontSizePx, true, scanlineRatios);
}

function wrapForCandidate(
  text: string,
  candidateLineCount: number,
  safeWidthPx: number,
  fontSizePx: number,
  isOval: boolean,
  locale: string,
  measureText: (value: string) => number,
  enableHyphenation = false,
  scanlineRatios?: number[],
): { lines: string[]; wordOverflow: boolean } {
  const lines: string[] = [];
  let current = "";
  let wordOverflow = false;
  const singleWordLimit = singleWordAllowedWidth(safeWidthPx, fontSizePx, isOval, scanlineRatios);

  const candidateWidthAt = (lineIndex: number): number =>
    allowedWidthAt(lineIndex, candidateLineCount, safeWidthPx, fontSizePx, isOval, scanlineRatios);

  const pushLine = (): void => {
    lines.push(current.trimEnd());
    current = "";
  };

  const isStructured = isStructuredMangaList(text);
  const bulletContinuationReservePx = isStructured ? Math.round(fontSizePx * 0.9) : 0;

  for (const part of text.split(/(\n)/)) {
    if (part === "\n") {
      pushLine();
      continue;
    }

    const trimmedPart = part.trimStart();
    const isBulletParagraph = isStructured && (trimmedPart.startsWith("•") || trimmedPart.startsWith("-"));
    let isContinuationLine = false;

    const effectiveLimitAt = (lineIdx: number): number => {
      const base = candidateWidthAt(lineIdx);
      return isBulletParagraph && isContinuationLine
        ? Math.max(fontSizePx * 2, base - bulletContinuationReservePx)
        : base;
    };

    for (const token of segmentTextIntoWords(part, locale)) {
      if (/^\s+$/.test(token)) {
        if (!current) continue;
        if (measureText(current + token) > effectiveLimitAt(lines.length)) {
          pushLine();
          if (isBulletParagraph) isContinuationLine = true;
        } else {
          current += token;
        }
      } else {
        let remaining = current ? token : token.trimStart();
        if (!remaining) continue;
        if (current && measureText(current + remaining) > effectiveLimitAt(lines.length)) {
          pushLine();
          if (isBulletParagraph) isContinuationLine = true;
          remaining = token.trimStart();
        }
        if (!remaining) continue;
        const limit = current
          ? effectiveLimitAt(lines.length)
          : Math.max(effectiveLimitAt(lines.length), singleWordLimit);
        if (enableHyphenation && canHyphenateWord(remaining) && measureText(remaining) > limit * BUBBLE_OVERFLOW_TOLERANCE) {
          if (current) pushLine();
          const broken = breakWordIntoHyphenatedLines(
            remaining,
            measureText,
            effectiveLimitAt,
            lines.length,
          );
          if (broken.overflow) wordOverflow = true;
          for (let i = 0; i < broken.lines.length - 1; i++) {
            current = broken.lines[i];
            pushLine();
            if (isBulletParagraph) isContinuationLine = true;
          }
          current = broken.lines[broken.lines.length - 1];
          continue;
        }
        if (measureText(remaining) > limit * BUBBLE_OVERFLOW_TOLERANCE) wordOverflow = true;
        current += remaining;
      }
    }
  }

  if (current || lines.length === 0 || text.endsWith("\n")) pushLine();
  return { lines, wordOverflow };
}

type MinimumWordWidthInput = Pick<FixedFontWidthInput, "text" | "fontSizePx" | "locale" | "isOval" | "measureText">;

function linesFitTheirChords(
  lines: string[],
  widthPx: number,
  fontSizePx: number,
  isOval: boolean,
  locale: string,
  measureText: (value: string) => number,
  scanlineRatios?: number[],
): boolean {
  const hasScanlines = Boolean(scanlineRatios && scanlineRatios.length > 0);
  const safeWidthPx = Math.max(1, widthPx * BUBBLE_SAFE_PADDING_RATIO);
  const singleWordLimit = singleWordAllowedWidth(safeWidthPx, fontSizePx, isOval, scanlineRatios);
  return lines.every((line, lineIndex) => {
    if ((!isOval && !hasScanlines) || (lines.length <= 1 && !hasScanlines)) return measureText(line) <= safeWidthPx * BUBBLE_OVERFLOW_TOLERANCE;
    const chordWidth = allowedWidthAt(lineIndex, lines.length, safeWidthPx, fontSizePx, isOval, scanlineRatios);
    const wordCount = segmentTextIntoWords(line, locale).filter((segment) => !/^\s+$/u.test(segment)).length;
    const effectiveChord = wordCount <= 1 ? Math.max(chordWidth, singleWordLimit) : chordWidth;
    return measureText(line) <= effectiveChord * BUBBLE_OVERFLOW_TOLERANCE;
  });
}

/** Smallest frame width whose complete words can fit with the selected bubble shape. */
export function minimumWidthForWholeWords(input: MinimumWordWidthInput): number {
  const locale = input.locale || "th";
  const words = segmentTextIntoWords(input.text, locale).filter((segment) => !/^\s+$/u.test(segment));
  if (words.length === 0) return 30;

  const widestWordPx = words.reduce((widest, word) => Math.max(widest, input.measureText(word)), 0);
  const rectWidthPx = Math.max(1, Math.ceil(widestWordPx / BUBBLE_SAFE_PADDING_RATIO));
  if (!input.isOval) return rectWidthPx;

  const fitsSingleWordOval = (widthPx: number): boolean => {
    const safeWidthPx = Math.max(1, widthPx * BUBBLE_SAFE_PADDING_RATIO);
    return widestWordPx <= singleWordAllowedWidth(safeWidthPx, input.fontSizePx, true) * BUBBLE_OVERFLOW_TOLERANCE;
  };

  const twoLineChordFactor = BUBBLE_SAFE_PADDING_RATIO * Math.sqrt(0.75) * OVAL_CHORD_MARGIN_RATIO;
  let low = rectWidthPx;
  let high = Math.max(low + 1, Math.ceil(widestWordPx / twoLineChordFactor) + 2);
  while (!fitsSingleWordOval(high)) high *= 2;
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const middle = (low + high) / 2;
    if (fitsSingleWordOval(middle)) high = middle;
    else low = middle;
  }
  return Math.max(rectWidthPx + 1, Math.ceil(high));
}

/** Wrap content at a fixed visible font size, with bounded oval fitting. */
export function layoutTextAtFixedFont(input: FixedFontWidthInput): FixedFontWidthResult {
  const finiteWidth = Number.isFinite(input.widthPx) ? input.widthPx : 1;
  const finiteFontSize = Number.isFinite(input.fontSizePx) ? input.fontSizePx : 8;
  const finiteAvailableHeight = Number.isFinite(input.availableHeightPx)
    ? Math.max(0, input.availableHeightPx)
    : Number.MAX_SAFE_INTEGER;
  const manualMinHeight = Number.isFinite(input.manualMinHeightPx)
    ? Math.max(0, input.manualMinHeightPx)
    : 0;
  if (!input.text.trim()) {
    return {
      lines: [],
      fontSizePx: input.fontSizePx,
      requiredHeightPx: 0,
      heightPx: Math.min(finiteAvailableHeight, Math.max(manualMinHeight, 25)),
      overflow: manualMinHeight > finiteAvailableHeight,
    };
  }
  const locale = input.locale || "th";
  const structuredList = isStructuredMangaList(input.text);
  const effectiveText = structuredList ? formatStructuredMangaText(input.text) : input.text;
  const hasScanlines = Boolean(input.scanlineRatios && input.scanlineRatios.length > 0);
  const effectiveIsOval = (input.isOval || hasScanlines) && !structuredList;
  const safeWidthPx = Math.max(1, finiteWidth * BUBBLE_SAFE_PADDING_RATIO);
  const graphemeCount = graphemesOf(effectiveText).length;
  const maxCandidates = effectiveIsOval
    ? Math.min(MAX_OVAL_LINE_CANDIDATES, Math.max(1, graphemeCount + 1))
    : 1;

  let chosenLines: string[] = [];
  let fallbackLines: string[] | null = null;
  let fallbackWordOverflow = false;
  let crossoverCandidate: number | null = null;
  let wordOverflow = false;
  let settled = false;

  for (let candidateLineCount = 1; candidateLineCount <= maxCandidates; candidateLineCount += 1) {
    const attempt = wrapForCandidate(
      effectiveText,
      candidateLineCount,
      safeWidthPx,
      finiteFontSize,
      effectiveIsOval,
      locale,
      input.measureText,
      input.enableHyphenation,
      input.scanlineRatios,
    );
    chosenLines = attempt.lines;
    wordOverflow = attempt.wordOverflow;

    if (fallbackLines === null && (!effectiveIsOval || chosenLines.length <= candidateLineCount)) {
      fallbackLines = chosenLines;
      fallbackWordOverflow = wordOverflow;
      crossoverCandidate = candidateLineCount;
    }

    const actualChordsFit = linesFitTheirChords(
      chosenLines,
      finiteWidth,
      finiteFontSize,
      effectiveIsOval,
      locale,
      input.measureText,
      input.scanlineRatios,
    );

    if ((!effectiveIsOval || chosenLines.length <= candidateLineCount) && actualChordsFit && !wordOverflow) {
      settled = true;
      break;
    }

    if (crossoverCandidate !== null && candidateLineCount >= crossoverCandidate + 1) {
      break;
    }
  }

  if (!settled && fallbackLines !== null) {
    chosenLines = fallbackLines;
    wordOverflow = fallbackWordOverflow;
    if (!wordOverflow) {
      settled = true;
    }
  }

  const extraSectionGapPx = structuredList
    ? chosenLines.reduce((sum, line, idx) => {
        if (idx > 0 && isStructuredSectionHeaderLine(line)) {
          return sum + finiteFontSize * 0.35;
        }
        return sum;
      }, 0)
    : 0;
  const requiredHeightPx = chosenLines.length === 0
    ? 0
    : Math.ceil(((chosenLines.length * finiteFontSize * (structuredList ? STRUCTURED_LIST_LINE_HEIGHT_RATIO : BUBBLE_LINE_HEIGHT_RATIO)) + extraSectionGapPx) / BUBBLE_SAFE_PADDING_RATIO);
  const requestedHeight = Math.max(requiredHeightPx, manualMinHeight, 25);
  const heightPx = Math.min(finiteAvailableHeight, requestedHeight);

  return {
    lines: chosenLines,
    fontSizePx: input.fontSizePx,
    requiredHeightPx,
    heightPx,
    overflow: !settled
      || wordOverflow
      || requiredHeightPx > finiteAvailableHeight
      || manualMinHeight > finiteAvailableHeight,
  };
}
