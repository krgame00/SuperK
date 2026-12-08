// Multi-language DP balanced line breaking for manga bubbles.
// Grounded in W3C typographic line-breaking standards:
// - Thai (tlreq / Royal Society): spaced ๆ & ฯลฯ glue, syntactic line-end penalties, clause-break bonus
// - Japanese (JLReq kinsoku shori): forbidden line-start (。、」』small kana ー 々) & line-end (「『（【)
// - Chinese (CLReq): forbidden line-start (，。、：；！？）》】」』…—～) & line-end (（《【「『)
// - Korean (KLReq): preserves Eojeol word units + CJK/Latin punctuation glue
// - English / European Latin: ¡¿«» glue + hanging article/preposition penalty

// Line-start prohibited tokens (attach to preceding word).
const TRAILING_GLUE_RE =
  /^[ๆฯ!?.,;:…~—–)\]}”’»。、．，！？：；・ー々ゝゞヽヾぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ」』）】〉》〕〗〙〛～]+$/u;

// Tokens that may be preceded by a Royal Society / French space yet must still never start a line alone.
const SPACED_TRAILING_GLUE_RE = /^(?:ๆ|ฯลฯ|ฯ|»|!+|\?+|:|;)$/u;

// Line-end prohibited tokens (attach to following word).
const LEADING_GLUE_RE = /^[([{“‘«¡¿「『（【〈《〔〖〘〚]+$/u;

// Thai lone sentence-final orphan particles (soft penalty on last line).
const THAI_ORPHAN_PARTICLE_RE =
  /^(?:ครับ|ค่ะ|คะ|นะ|นะครับ|นะคะ|สิ|จ๊ะ|จ้า|เถอะ|เหรอ|หรอ|ล่ะ|เลย|ด้วย|ด้วยนะ|นะ…|\.{2,}|…|!+|\?+)$/u;

// Thai words that strongly bind to the following word (avoid stranding at line-end).
const THAI_NO_HANG_LINE_END = new Set([
  "ไม่",
  "จะ",
  "กำลัง",
  "ต้อง",
  "อย่า",
  "ควร",
  "อาจ",
  "ให้",
  "ของ",
  "ใน",
  "กับ",
  "จาก",
  "ถึง",
  "ที่",
  "ซึ่ง",
  "ผู้",
  "การ",
  "ความ",
  "คุณ",
  "ท่าน",
  "นาย",
  "นาง",
  "พี่",
  "น้อง",
  "อาจารย์",
]);

// Thai conjunctions / clause starters (prefer breaking right BEFORE these).
const THAI_CLAUSE_STARTERS = new Set([
  "แต่",
  "เพราะ",
  "ถ้า",
  "หาก",
  "แล้ว",
  "ก็",
  "หรือ",
  "ส่วน",
  "จน",
  "เพื่อ",
  "แม้",
  "ทั้งที่",
  "ไม่งั้น",
  "งั้น",
  "ดังนั้น",
]);

// English short function words to avoid stranding at the end of a non-final line.
const EN_NO_HANG_LINE_END = new Set([
  "a",
  "an",
  "the",
  "to",
  "of",
  "in",
  "on",
  "at",
  "by",
  "for",
  "with",
  "and",
  "or",
  "but",
  "my",
  "your",
  "his",
  "her",
  "our",
  "their",
]);

const SENTENCE_END_PUNCT_RE = /(?:[.!?…！？。]|…|\.\.\.)$/u;

// Scripts that do not use inter-word spaces (avoid inserting spaces when stripping manual newlines).
const NO_SPACE_SCRIPT_CHAR_RE =
  /[\u0E00-\u0E7F\u0E80-\u0EFF\u1780-\u17FF\u1000-\u109F\u3040-\u30FF\u4E00-\u9FFF]/u;

const MAX_DP_TOKENS = 60;

/**
 * Merges punctuation, CJK kinsoku marks, small kana, inverted Spanish marks,
 * and Royal-Society spaced Thai `ๆ` / `ฯลฯ` onto their adjacent word so they
 * never violate line-start or line-end prohibition rules.
 */
export function gluePunctuationTokens(rawWords: string[]): string[] {
  const glued: string[] = [];
  let pendingLeading = "";

  for (const raw of rawWords) {
    if (!raw) continue;
    if (/^\s+$/u.test(raw)) {
      if (pendingLeading) {
        glued.push(pendingLeading);
        pendingLeading = "";
      }
      glued.push(raw);
      continue;
    }

    if (LEADING_GLUE_RE.test(raw)) {
      pendingLeading += raw;
      continue;
    }

    if (!pendingLeading && glued.length > 0) {
      const prev = glued[glued.length - 1];
      if (!/^\s+$/u.test(prev) && TRAILING_GLUE_RE.test(raw)) {
        glued[glued.length - 1] = prev + raw;
        continue;
      }
      // Handle Royal Society spaced Thai "จริง ๆ" / "ฯลฯ" or French "bonjour !" across a single space.
      if (
        /^\s+$/u.test(prev) &&
        glued.length >= 2 &&
        SPACED_TRAILING_GLUE_RE.test(raw) &&
        !/^\s+$/u.test(glued[glued.length - 2])
      ) {
        const space = glued.pop()!;
        glued[glued.length - 1] = glued[glued.length - 1] + space + raw;
        continue;
      }
    }

    glued.push(pendingLeading + raw);
    pendingLeading = "";
  }

  if (pendingLeading) {
    glued.push(pendingLeading);
  }

  return glued;
}

/**
 * Merges multi-segment glossary terms (e.g. character names like "โองุริแคป")
 * into single unbreakable tokens before DP balancing.
 */
export function mergeProtectedTerms(tokens: string[], protectedTerms?: readonly string[]): string[] {
  if (!protectedTerms || protectedTerms.length === 0 || tokens.length <= 1) return tokens;
  const cleanedTerms = protectedTerms
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
    .sort((a, b) => b.length - a.length);
  if (cleanedTerms.length === 0) return tokens;

  const result: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    let matchedEnd = -1;
    let acc = "";
    for (let j = i; j < Math.min(tokens.length, i + 8); j++) {
      acc += tokens[j];
      if (cleanedTerms.includes(acc)) {
        matchedEnd = j;
      }
    }
    if (matchedEnd > i) {
      result.push(tokens.slice(i, matchedEnd + 1).join(""));
      i = matchedEnd + 1;
    } else {
      result.push(tokens[i]);
      i++;
    }
  }
  return result;
}

/**
 * Strips manual line breaks for 1-click Auto-Reflow.
 * Avoids inserting artificial spaces between adjacent non-spaced script chars
 * (Thai, Lao, Khmer, Myanmar, Japanese, Chinese) while preserving spaces for Latin/Korean/Cyrillic.
 */
export function stripManualLineBreaks(text: string): string {
  const parts = text
    .split(/\r?\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (parts.length <= 1) return parts[0] ?? "";

  let result = parts[0];
  for (let i = 1; i < parts.length; i++) {
    const next = parts[i];
    const lastChar = result.slice(-1);
    const firstChar = next.slice(0, 1);
    const noSpaceBoundary =
      NO_SPACE_SCRIPT_CHAR_RE.test(lastChar) && NO_SPACE_SCRIPT_CHAR_RE.test(firstChar);
    result += noSpaceBoundary ? next : ` ${next}`;
  }
  return result;
}

interface WordUnit {
  text: string;
  leadingSpace: string;
}

function collapseToWordUnits(tokens: string[]): WordUnit[] {
  const units: WordUnit[] = [];
  let pendingSpace = "";
  for (const tok of tokens) {
    if (/^\s+$/u.test(tok)) {
      if (units.length > 0) pendingSpace = tok;
      continue;
    }
    units.push({
      text: tok,
      leadingSpace: units.length === 0 ? "" : pendingSpace,
    });
    pendingSpace = "";
  }
  return units;
}

function joinRange(units: WordUnit[], start: number, end: number): string {
  let out = units[start].text;
  for (let i = start + 1; i <= end; i++) {
    out += units[i].leadingSpace + units[i].text;
  }
  return out;
}

function linguisticBreakAdjustment(
  units: WordUnit[],
  endIdx: number,
  isLastLine: boolean,
  locale: string,
): number {
  if (isLastLine) return 0;
  let delta = 0;
  const endWord = units[endIdx].text;
  const nextWord = units[endIdx + 1]?.text ?? "";
  const baseLocale = locale.toLowerCase().split("-")[0];

  if (baseLocale === "th") {
    if (THAI_NO_HANG_LINE_END.has(endWord)) {
      delta += 28;
    }
    if (THAI_CLAUSE_STARTERS.has(nextWord)) {
      delta -= 10;
    }
  } else if (baseLocale === "en") {
    if (EN_NO_HANG_LINE_END.has(endWord.toLowerCase())) {
      delta += 22;
    }
  }

  // Prefer breaking cleanly right after sentence-ending punctuation across all languages.
  if (SENTENCE_END_PUNCT_RE.test(endWord)) {
    delta -= 12;
  }

  return delta;
}

/**
 * Balances `rawWords` into EXACTLY `exactLines` lines using dynamic programming
 * while strictly enforcing `lineWidth <= getLineMaxW(lineIdx, exactLines)` on
 * every line. Returns null if no strict-fit solution exists (e.g. an oversized
 * single word or token count exceeding MAX_DP_TOKENS), so the caller cleanly
 * retains the greedy baseline layout.
 */
export function balanceWrappedLines(
  rawWords: string[],
  exactLines: number,
  getLineMaxW: (lineIndex: number, totalLines: number) => number,
  measureFn: (str: string) => number,
  isOval: boolean,
  locale: string = "th",
  protectedTerms?: readonly string[],
): { lines: string[]; cost: number } | null {
  if (exactLines < 2) return null;

  const glued = gluePunctuationTokens(rawWords);
  const protectedTokens = mergeProtectedTerms(glued, protectedTerms);
  const units = collapseToWordUnits(protectedTokens);
  const n = units.length;
  if (n < exactLines || n > MAX_DP_TOKENS) return null;

  const rangeWidth: number[][] = Array.from({ length: n }, () => new Array<number>(n));
  for (let i = 0; i < n; i++) {
    let cur = units[i].text;
    rangeWidth[i][i] = measureFn(cur);
    for (let j = i + 1; j < n; j++) {
      cur += units[j].leadingSpace + units[j].text;
      rangeWidth[i][j] = measureFn(cur);
    }
  }

  const dp: number[][] = Array.from({ length: exactLines + 1 }, () =>
    new Array<number>(n + 1).fill(Number.POSITIVE_INFINITY),
  );
  const parent: number[][] = Array.from({ length: exactLines + 1 }, () =>
    new Array<number>(n + 1).fill(-1),
  );
  dp[0][0] = 0;

  for (let lineIdx = 0; lineIdx < exactLines; lineIdx++) {
    const allowedW = Math.max(1, getLineMaxW(lineIdx, exactLines));
    const isLastLine = lineIdx === exactLines - 1;
    const minStart = lineIdx;
    const maxStart = n - (exactLines - lineIdx);

    for (let i = minStart; i <= maxStart; i++) {
      const prevCost = dp[lineIdx][i];
      if (!Number.isFinite(prevCost)) continue;

      const maxEnd = isLastLine ? n - 1 : n - (exactLines - lineIdx - 1) - 1;
      const minEnd = isLastLine ? n - 1 : i;

      for (let j = minEnd; j <= maxEnd; j++) {
        const w = rangeWidth[i][j];
        // Strict geometry bound: never exceed allowedW; oversized single words fall back to greedy.
        if (w > allowedW) break;

        const slackRatio = (allowedW - w) / allowedW;
        let lineCost = slackRatio * slackRatio * 100;
        lineCost += linguisticBreakAdjustment(units, j, isLastLine, locale);

        if (isLastLine) {
          if (w < allowedW * 0.28) {
            lineCost += 45;
          }
          if (i === j && THAI_ORPHAN_PARTICLE_RE.test(units[i].text)) {
            lineCost += 35;
          }
        }

        const nextCost = prevCost + lineCost;
        if (nextCost < dp[lineIdx + 1][j + 1]) {
          dp[lineIdx + 1][j + 1] = nextCost;
          parent[lineIdx + 1][j + 1] = i;
        }
      }
    }
  }

  const totalCost = dp[exactLines][n];
  if (!Number.isFinite(totalCost)) return null;

  const lines = new Array<string>(exactLines);
  const widths = new Array<number>(exactLines);
  let end = n;
  for (let lineIdx = exactLines - 1; lineIdx >= 0; lineIdx--) {
    const start = parent[lineIdx + 1][end];
    lines[lineIdx] = joinRange(units, start, end - 1);
    widths[lineIdx] = rangeWidth[start][end - 1];
    end = start;
  }

  let adjustedCost = totalCost;
  if (isOval && exactLines >= 3) {
    const midIdx = Math.floor(exactLines / 2);
    if (widths[midIdx] < widths[0] || widths[midIdx] < widths[exactLines - 1]) {
      adjustedCost += 15;
    }
  }

  return { lines, cost: adjustedCost };
}
