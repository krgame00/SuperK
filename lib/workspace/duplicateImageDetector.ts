import type { WorkspaceExportPage } from "@/lib/export/types";
import type { TranslatedBubble } from "@/lib/translationOverlay";

export type DuplicateResolutionPolicy = "shared" | "independent";

export interface DuplicatePageGroup {
  hash: string;
  canonicalIndex: number;
  canonicalPage: WorkspaceExportPage;
  duplicateIndices: number[];
  duplicatePages: WorkspaceExportPage[];
}

export interface PageDuplicateInfo {
  hash: string;
  groupSize: number;
  /** 1-based page numbers of all other pages sharing this exact image hash. */
  peerPageNumbers: number[];
  /** 1-based canonical (first) page number in the group. */
  canonicalPageNumber: number;
  canonicalIndex: number;
  isCanonical: boolean;
  policy?: DuplicateResolutionPolicy;
  linkedPageId?: string;
  hasTranslationDrift: boolean;
}

/**
 * Computes a deterministic hex hash of an image Blob's raw bytes.
 * Uses Web Crypto SHA-256 when available, with a deterministic FNV-1a 64-bit
 * fallback for environments without `crypto.subtle`.
 */
export async function computeBlobImageHash(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  const subtle =
    typeof globalThis !== "undefined" ? globalThis.crypto?.subtle : undefined;
  if (subtle && typeof subtle.digest === "function") {
    try {
      const digest = await subtle.digest("SHA-256", bytes);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
    } catch {
      // Fall back to deterministic JS hash below.
    }
  }

  // Deterministic 64-bit FNV-1a (two 32-bit lanes + byte length) fallback.
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes[i];
    h1 ^= byte;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= byte ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `fnv-${bytes.length.toString(16)}-${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

export function getPageStableKey(page: WorkspaceExportPage): string {
  return page.id || page.url;
}

export function findDuplicatePageGroups(
  pages: readonly WorkspaceExportPage[],
): DuplicatePageGroup[] {
  const indicesByHash = new Map<string, number[]>();
  for (let i = 0; i < pages.length; i++) {
    const hash = pages[i]?.imageHash;
    if (!hash) continue;
    const list = indicesByHash.get(hash);
    if (list) list.push(i);
    else indicesByHash.set(hash, [i]);
  }

  const groups: DuplicatePageGroup[] = [];
  for (const [hash, indices] of indicesByHash.entries()) {
    if (indices.length < 2) continue;
    const [canonicalIndex, ...duplicateIndices] = indices;
    groups.push({
      hash,
      canonicalIndex,
      canonicalPage: pages[canonicalIndex],
      duplicateIndices,
      duplicatePages: duplicateIndices.map((idx) => pages[idx]),
    });
  }
  return groups;
}

function getCanonicalBubbleText(bubble: TranslatedBubble): string {
  return (bubble.t ?? bubble.translated ?? bubble.translated_text ?? "").trim();
}

function normalizeBubbleTexts(
  bubbles: readonly TranslatedBubble[] | undefined,
): string[] {
  if (!bubbles || bubbles.length === 0) return [];
  return bubbles
    .filter((b) => !b.deleted)
    .map((b) => getCanonicalBubbleText(b).replace(/\s+/g, " "))
    .filter((text) => text.length > 0);
}

/**
 * Returns true when both pages have translations and their wording differs.
 */
export function detectDuplicateTranslationDrift(
  leftBubbles: readonly TranslatedBubble[] | undefined,
  rightBubbles: readonly TranslatedBubble[] | undefined,
): boolean {
  const left = normalizeBubbleTexts(leftBubbles);
  const right = normalizeBubbleTexts(rightBubbles);
  if (left.length === 0 && right.length === 0) return false;
  if (left.length !== right.length) return true;
  for (let i = 0; i < left.length; i++) {
    if (left[i] !== right[i]) return true;
  }
  return false;
}

export function buildDuplicateInfoByIndex(
  pages: readonly WorkspaceExportPage[],
  bubbleCache?: ReadonlyMap<string, TranslatedBubble[]>,
): Record<number, PageDuplicateInfo> {
  const groups = findDuplicatePageGroups(pages);
  const result: Record<number, PageDuplicateInfo> = {};

  for (const group of groups) {
    const allIndices = [group.canonicalIndex, ...group.duplicateIndices];
    const canonicalBubbles = bubbleCache?.get(group.canonicalPage.url);

    for (const idx of allIndices) {
      const page = pages[idx];
      const isCanonical = idx === group.canonicalIndex;
      const peerPageNumbers = allIndices
        .filter((other) => other !== idx)
        .map((other) => other + 1);

      let hasTranslationDrift = false;
      if (bubbleCache) {
        if (isCanonical) {
          hasTranslationDrift = group.duplicateIndices.some((dupIdx) => {
            const dupPage = pages[dupIdx];
            if (dupPage.duplicatePolicy === "independent") return false;
            return detectDuplicateTranslationDrift(
              canonicalBubbles,
              bubbleCache.get(dupPage.url),
            );
          });
        } else if (page.duplicatePolicy !== "independent") {
          hasTranslationDrift = detectDuplicateTranslationDrift(
            canonicalBubbles,
            bubbleCache.get(page.url),
          );
        }
      }

      result[idx] = {
        hash: group.hash,
        groupSize: allIndices.length,
        peerPageNumbers,
        canonicalPageNumber: group.canonicalIndex + 1,
        canonicalIndex: group.canonicalIndex,
        isCanonical,
        policy: page.duplicatePolicy,
        linkedPageId: page.duplicateOfPageId,
        hasTranslationDrift,
      };
    }
  }

  return result;
}

export function cloneBubblesForPeer(
  bubbles: readonly TranslatedBubble[],
): TranslatedBubble[] {
  return bubbles.map((bubble) => {
    const copy: TranslatedBubble = { ...bubble };
    if (Array.isArray(bubble.box)) {
      copy.box = [...bubble.box];
    }
    delete copy.render;
    return copy;
  });
}

export function computeBubbleTextSignature(
  bubbles: readonly TranslatedBubble[] | undefined,
): string {
  if (!bubbles || bubbles.length === 0) return "";
  return bubbles
    .map(
      (b) =>
        `${b.id ?? ""}|${b.deleted ? "1" : "0"}|${getCanonicalBubbleText(b)}|${Array.isArray(b.box) ? b.box.join(",") : ""}`,
    )
    .join("||");
}
