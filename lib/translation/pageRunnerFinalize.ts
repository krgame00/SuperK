import type { MutableRefObject } from "react";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import type { PageTargetIdentity } from "@/lib/translation/pageEligibility";
import { enrichBubblesWithColorProfiles } from "@/lib/translation/runtimeHelpers";
import { preserveManualStyleProfiles } from "@/lib/colorMatching/resolveTextStyle";
import { syncPageMemoryFromBubbles } from "@/lib/storyContextStore";

export interface FinalizeTranslatedBubblesParams {
  bubbles: TranslatedBubble[];
  backgroundUrl: string;
  recognitionUrl: string;
  pageUrl: string;
  pageIndex: number;
  jobTargetIdentity: PageTargetIdentity;
  signal?: AbortSignal;
  bubbleCacheRef: MutableRefObject<Map<string, TranslatedBubble[]>>;
  pageTargetCacheRef: MutableRefObject<Map<string, PageTargetIdentity>>;
  completedPagesRef: MutableRefObject<Set<string>>;
  reviewPage: (bubbles: TranslatedBubble[]) => Promise<TranslatedBubble[]>;
  sizeNewTranslatedBubbles: (
    bubbles: TranslatedBubble[],
    originalUrl: string,
    signal?: AbortSignal,
  ) => Promise<boolean>;
  renderAndCacheTranslation: (
    bubbles: TranslatedBubble[],
    backgroundUrl: string,
    pageUrl: string,
    pageIndex: number,
    targetIdentity?: PageTargetIdentity,
    signal?: AbortSignal,
  ) => Promise<void>;
  installReviewRetry: () => void;
  autoLearnCandidates: (bubbles: TranslatedBubble[]) => void;
  markPageDirty: (pageUrl: string, evictRenderCache?: boolean) => void;
  runResidueCleanup: (pageUrl: string, bubbles: ReadonlyArray<{ box?: unknown }>) => Promise<void>;
  onRendered?: () => void;
}

/**
 * Runs the shared post-translation finalization pipeline: review pass, manual
 * style preservation, color-profile enrichment, font sizing, final canvas
 * render, cache commits, glossary auto-learning, and residue cleanup.
 * Returns the finalized bubbles, or `null` if sizing aborted/failed.
 */
export async function finalizeTranslatedBubbles(
  params: FinalizeTranslatedBubblesParams,
): Promise<TranslatedBubble[] | null> {
  const {
    bubbles,
    backgroundUrl,
    recognitionUrl,
    pageUrl,
    pageIndex,
    jobTargetIdentity,
    signal,
    bubbleCacheRef,
    pageTargetCacheRef,
    completedPagesRef,
    reviewPage,
    sizeNewTranslatedBubbles,
    renderAndCacheTranslation,
    installReviewRetry,
    autoLearnCandidates,
    markPageDirty,
    runResidueCleanup,
    onRendered,
  } = params;

  const reviewedBubbles = await reviewPage(bubbles);
  const styledBubbles = preserveManualStyleProfiles(
    reviewedBubbles,
    bubbleCacheRef.current.get(pageUrl) ?? [],
  );
  const coloredBubbles = await enrichBubblesWithColorProfiles(
    styledBubbles,
    recognitionUrl,
  );
  if (
    !(await sizeNewTranslatedBubbles(
      coloredBubbles.filter((bubble) => !bubble.isManual),
      pageUrl,
      signal,
    ))
  ) {
    return null;
  }
  await renderAndCacheTranslation(
    coloredBubbles,
    backgroundUrl,
    pageUrl,
    pageIndex,
    jobTargetIdentity,
  );
  onRendered?.();
  bubbleCacheRef.current.set(pageUrl, coloredBubbles);
  syncPageMemoryFromBubbles(pageIndex, pageUrl, coloredBubbles);
  installReviewRetry();
  autoLearnCandidates(coloredBubbles);
  pageTargetCacheRef.current.set(pageUrl, jobTargetIdentity);
  completedPagesRef.current.add(pageUrl);
  markPageDirty(pageUrl, false);
  void runResidueCleanup(pageUrl, coloredBubbles);
  return coloredBubbles;
}
