export const BUBBLE_SAFE_PADDING_RATIO = 0.88;
export const BUBBLE_LINE_HEIGHT_RATIO = 1.30;
export const STRUCTURED_LIST_LINE_HEIGHT_RATIO = 1.38;
export const BUBBLE_OVERFLOW_TOLERANCE = 1.05;
export const OVAL_CHORD_MARGIN_RATIO = 0.95;
export const ADAPTIVE_BUBBLE_MAX_SCALE = 1.5;

// One shared measuring context for text fitting — creating a fresh canvas
// per wrap/fit iteration churned dozens of canvases per bubble render.
let sharedMeasureCtx: CanvasRenderingContext2D | null | undefined;
export const getSharedMeasureCtx = (): CanvasRenderingContext2D | null => {
  if (typeof document === "undefined") return null;
  if (sharedMeasureCtx === undefined) {
    sharedMeasureCtx = document.createElement("canvas").getContext("2d");
  }
  return sharedMeasureCtx;
};

const WORD_SEGMENTER_CACHE = new Map<string, Intl.Segmenter>();
const GRAPHEME_SEGMENTER_CACHE = new Map<string, Intl.Segmenter>();

function getWordSegmenter(locale: string): Intl.Segmenter {
  let segmenter = WORD_SEGMENTER_CACHE.get(locale);
  if (!segmenter) {
    segmenter = new Intl.Segmenter(locale, { granularity: "word" });
    WORD_SEGMENTER_CACHE.set(locale, segmenter);
  }
  return segmenter;
}

function getGraphemeSegmenter(locale: string): Intl.Segmenter {
  let segmenter = GRAPHEME_SEGMENTER_CACHE.get(locale);
  if (!segmenter) {
    segmenter = new Intl.Segmenter(locale, { granularity: "grapheme" });
    GRAPHEME_SEGMENTER_CACHE.set(locale, segmenter);
  }
  return segmenter;
}

export const graphemesOf = (value: string, locale = "th"): string[] => {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    try {
      const segmenter = getGraphemeSegmenter(locale);
      return Array.from(segmenter.segment(value), (part) => part.segment);
    } catch {
      // Older runtimes can expose Intl.Segmenter without supporting graphemes.
    }
  }
  return Array.from(value);
};

const THAI_PRE_PROTECT_RE = /(ด้วยเนี่ย|รึเปล่า|หรือเปล่า|เหรอ|รึยัง|รึไง|แม่วัวนม|วัวนม|เรือนร่าง|อวบอั๋น|อวบอั้น|จอมเวท|พรสวรรค์|ลักษณะนิสัย|ตระกูลขุนนาง|จักรวรรดิ|ระดับสูงสุด|ระดับเอส|ระดับเอ|พิกัดมิติ|เคลื่อนย้าย|ความเข้ากันได้)/gu;
const THAI_STOLEN_CODA_PARTICLE_RE = /^([งกนมดบยว])(ด้วยเนี่ย|เนี่ย|มั้ง|มั้ย|งี้|งั้น|รึเปล่า|รึยัง|รึไง|รึ|น่ะ|ล่ะ|อ่ะ|อะ|วะ|เว้ย|โว้ย|ฟะ|เฟ้ย|แฮะ|แหละ|จัง|จ้ะ|จ๋า|ฮะ)[\p{P}\s]*$/u;

const STRUCTURED_HEADER_PREFIX_RE = "(?:สกิล|เวทมนตร์|พลัง|ความสามารถ|ข้อมูล|ประวัติ|ลักษณะ|พรสวรรค์|ฉายา|อาชีพ|เผ่าพันธุ์|สังกัด|ตำแหน่ง|อาวุธ|ธาตุ|ระดับ|จุดเด่น|จุดอ่อน|งานอดิเรก|สิ่งที่ชอบ|สิ่งที่เกลียด|สถานะ|ค่าสถานะ|Skill|Skills|Talent|Talents|Trait|Traits|Personality|Status|Title|Class|Magic|Ability|Abilities)";

export function isStructuredMangaList(text?: string | null): boolean {
  if (!text || typeof text !== "string") return false;
  const bulletMatches = text.match(/(?:^|\n|\s)[•-]\s+\S/gu);
  return (bulletMatches?.length ?? 0) >= 2;
}

export function isStructuredSectionHeaderLine(line?: string | null): boolean {
  if (!line || typeof line !== "string") return false;
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("•") || trimmed.startsWith("-")) return false;
  return trimmed.endsWith(":") && trimmed.length <= 36;
}

export function formatStructuredMangaText(text: string): string {
  if (!isStructuredMangaList(text)) return text;
  let formatted = text.replace(/\r\n/g, "\n");

  // 1. Multi-word section headers starting with a known header keyword (e.g. "สกิลที่ครอบครอง:", "เวทมนตร์ที่ใช้ได้:")
  const multiWordHeaderRe = new RegExp(
    `\\s+(${STRUCTURED_HEADER_PREFIX_RE}[^\\s\\n:•-]*(?:\\s+[^\\s\\n:•-]{1,20})?:)\\s*(?=[•-]\\s+\\S|$|\\n)`,
    "gu",
  );
  formatted = formatted.replace(multiWordHeaderRe, "\n$1\n");

  // 2. Single-token section headers immediately preceding a bullet marker or newline (e.g. "พรสวรรค์:", "ลักษณะนิสัย:")
  // Never match across spaces so preceding sentence clauses (like "แต่เธอก็ไม่ได้ใส่ใจ") stay on the bullet line!
  formatted = formatted.replace(
    /\s+([^\s\n:•-]{2,26}:)\s*(?=[•-]\s+\S|\n|$)/gu,
    "\n$1\n",
  );

  // 3. Turn inline bullet markers (" - item" or " • item") into explicit newline bullets
  formatted = formatted.replace(/(?:^|\s+)[•-]\s+(?=\S)/gu, (match) =>
    match === "• " || match === "- " ? "• " : "\n• ",
  );

  // 4. If a line still has a trailing section header at the very end after a sentence (e.g. "...แต่เธอก็ไม่ได้ใส่ใจ พรสวรรค์:")
  formatted = formatted
    .split("\n")
    .flatMap((rawLine) => {
      const line = rawLine.trim();
      if (!line) return [];
      const trailingHeaderMatch = line.match(
        new RegExp(
          `^(.+?\\S)\\s+((?:${STRUCTURED_HEADER_PREFIX_RE}[^\\s:•-]*(?:\\s+[^\\s:•-]{1,18})?|[^\\s:•-]{2,24}):)$`,
          "u",
        ),
      );
      if (trailingHeaderMatch) {
        return [trailingHeaderMatch[1].trim(), trailingHeaderMatch[2].trim()];
      }
      return [line];
    })
    .filter(Boolean)
    .join("\n");
  return formatted;
}

export function hasBrokenThaiLineBreak(lines?: string[] | null): boolean {
  if (!Array.isArray(lines) || lines.length <= 1) return false;
  const joined = lines.join(" ");
  if (isStructuredMangaList(joined) || /(?:^|\s)[•-]\s+\S/u.test(joined)) {
    for (const rawLine of lines) {
      const line = (rawLine || "").trim();
      if (/\S\s+[•-]\s+\S/u.test(line)) return true;
      // Also detect a sentence glued onto a trailing section header like "แต่เธอก็ไม่ได้ใส่ใจ พรสวรรค์:"
      if (/\S\s+[^\s:•-]{2,24}:$/u.test(line) && !new RegExp(`^${STRUCTURED_HEADER_PREFIX_RE}`, "u").test(line)) {
        return true;
      }
    }
  }
  for (let i = 1; i < lines.length; i++) {
    const line = (lines[i] || "").trim();
    if (!line) continue;
    if (THAI_STOLEN_CODA_PARTICLE_RE.test(line)) return true;
    if (/^รอ/u.test(line) && /เห$/u.test((lines[i - 1] || "").trim())) {
      return true;
    }
  }
  return false;
}

function segmentRawWithThaiFix(
  value: string,
  segmenter: Intl.Segmenter,
  locale: string,
): Array<{ segment: string; isWordLike?: boolean }> {
  if (!locale.toLowerCase().startsWith("th")) {
    return Array.from(segmenter.segment(value));
  }

  const rawParts: Array<{ segment: string; isWordLike?: boolean }> = [];
  let lastIdx = 0;
  for (const m of value.matchAll(THAI_PRE_PROTECT_RE)) {
    const idx = m.index ?? 0;
    if (idx > lastIdx) {
      for (const p of segmenter.segment(value.slice(lastIdx, idx))) {
        rawParts.push({ segment: p.segment, isWordLike: p.isWordLike });
      }
    }
    const token = m[0];
    if (token === "ด้วยเนี่ย") {
      rawParts.push({ segment: "ด้วย", isWordLike: true }, { segment: "เนี่ย", isWordLike: true });
    } else if (token === "รึเปล่า") {
      rawParts.push({ segment: "รึ", isWordLike: true }, { segment: "เปล่า", isWordLike: true });
    } else if (token === "หรือเปล่า") {
      rawParts.push({ segment: "หรือ", isWordLike: true }, { segment: "เปล่า", isWordLike: true });
    } else if (token === "รึยัง") {
      rawParts.push({ segment: "รึ", isWordLike: true }, { segment: "ยัง", isWordLike: true });
    } else if (token === "รึไง") {
      rawParts.push({ segment: "รึ", isWordLike: true }, { segment: "ไง", isWordLike: true });
    } else {
      rawParts.push({ segment: token, isWordLike: true });
    }
    lastIdx = idx + token.length;
  }
  if (lastIdx < value.length) {
    for (const p of segmenter.segment(value.slice(lastIdx))) {
      rawParts.push({ segment: p.segment, isWordLike: p.isWordLike });
    }
  }

  const repaired: Array<{ segment: string; isWordLike?: boolean }> = [];
  for (let i = 0; i < rawParts.length; i++) {
    const cur = rawParts[i];
    const prev = repaired[repaired.length - 1];
    const match = cur.segment.match(THAI_STOLEN_CODA_PARTICLE_RE);
    if (match && prev && prev.isWordLike && /[\u0E01-\u0E4E]$/u.test(prev.segment)) {
      const coda = match[1];
      const particle = match[2];
      const candidateWord = prev.segment + coda;
      if (Array.from(segmenter.segment(candidateWord)).length === 1) {
        prev.segment = candidateWord;
        repaired.push({ segment: particle, isWordLike: true });
        continue;
      }
    }
    repaired.push(cur);
  }

  return repaired;
}

export const segmentTextIntoWords = (value: string, locale = "th"): string[] => {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    try {
      const segmenter = getWordSegmenter(locale);
      const segments: string[] = [];
      const rawParts = segmentRawWithThaiFix(value, segmenter, locale);

      for (let index = 0; index < rawParts.length; index += 1) {
        const part = rawParts[index];
        const segment = part.segment;
        const nextPart = rawParts[index + 1];
        const isInternalConnector = /^[\p{Pd}\p{Pc}'’]+$/u.test(segment);
        if (
          isInternalConnector
          && nextPart?.isWordLike
          && segments.length > 0
          && !/^\s+$/u.test(segments[segments.length - 1])
        ) {
          segments[segments.length - 1] += segment + nextPart.segment;
          index += 1;
          continue;
        }
        const isTrailingPunctuation = /^[\p{Pd}\p{Pe}\p{Pf}\p{Po}]+$/u.test(segment);
        if (isTrailingPunctuation && segments.length > 0 && !/^\s+$/u.test(segments[segments.length - 1])) {
          segments[segments.length - 1] += segment;
        } else {
          segments.push(segment);
        }
      }
      return segments;
    } catch {
      // Fall back to whitespace boundaries in older runtimes.
    }
  }
  return value.split(/(\s+)/).filter(Boolean);
};

export function sampleScanlineRatio(
  scanlineRatios: readonly number[],
  lineIndex: number,
  lineCount: number,
  fallback = 0.85,
): number {
  if (lineCount <= 1) {
    return scanlineRatios[Math.floor(scanlineRatios.length / 2)] ?? fallback;
  }
  const verticalProgress = (lineIndex + 0.5) / lineCount;
  const sliceIdx = Math.min(
    scanlineRatios.length - 1,
    Math.max(0, Math.floor(verticalProgress * scanlineRatios.length)),
  );
  return scanlineRatios[sliceIdx] ?? fallback;
}

export function analyticalOvalChordRatio(
  lineIndex: number,
  lineCount: number,
): number {
  if (lineCount <= 1) return 1;
  const vertical = ((lineIndex + 0.5) / lineCount - 0.5) * 2;
  return Math.sqrt(Math.max(0.2, 1 - vertical * vertical));
}

export interface BubbleLineWidthOptions {
  lineIndex: number;
  lineCount: number;
  maxWidth: number;
  fontSizePx: number;
  isOval: boolean;
  scanlineRatios?: readonly number[];
  scanlineMargin?: number;
  ovalMargin?: number;
  scanlineFallback?: number;
  minScanlineRatio?: number;
  useScanlineOnSingleLine?: boolean;
}

export function computeBubbleLineWidth(opts: BubbleLineWidthOptions): number {
  if (
    opts.scanlineRatios &&
    opts.scanlineRatios.length > 0 &&
    (opts.useScanlineOnSingleLine || opts.lineCount > 1)
  ) {
    const rawRatio = sampleScanlineRatio(
      opts.scanlineRatios,
      opts.lineIndex,
      opts.lineCount,
      opts.scanlineFallback ?? 1.0,
    );
    const chordRatio =
      opts.minScanlineRatio !== undefined
        ? Math.max(opts.minScanlineRatio, Math.min(1.0, rawRatio))
        : rawRatio;
    const margin = opts.scanlineMargin ?? 1.0;
    return Math.min(
      opts.maxWidth,
      Math.max(Math.min(opts.maxWidth, opts.fontSizePx * 1.5), opts.maxWidth * chordRatio * margin),
    );
  }
  if (!opts.isOval || opts.lineCount <= 1) return opts.maxWidth;
  const chordRatio = analyticalOvalChordRatio(opts.lineIndex, opts.lineCount);
  const margin = opts.ovalMargin ?? OVAL_CHORD_MARGIN_RATIO;
  return Math.min(
    opts.maxWidth,
    Math.max(Math.min(opts.maxWidth, opts.fontSizePx * 1.5), opts.maxWidth * chordRatio * margin),
  );
}
