import type { TranslatedBubble } from "@/lib/translationOverlay";
import { inspectTargetText } from "@/lib/languagePolicy";
import { guardQualityReview, MAX_REVIEW_ITEMS, MAX_REVIEW_TEXT_LENGTH, parseQualityReviews, unavailableReview, withReviewIdentity, type QualityReviewItem, type TranslationReview } from "./qualityReview";
import { modelPreferenceToString, parseModelPreference, type ModelPreferenceWire } from "./modelPreference";

interface ReviewOptions {
  targetLang: string;
  apiKey?: string;
  modelPreference?: ModelPreferenceWire;
  allowPreview?: boolean;
  glossary?: unknown[];
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  /** Exact source evidence revision bound into every recorded snapshot. */
  sourceRevision?: string;
  /** Run the single bounded automatic repair round for locally detected script contamination. */
  repairContamination?: boolean;
  /**
   * Called once per failed review/repair request. The translation itself still
   * succeeds with explicit "unavailable" snapshots, so callers use this to tell
   * the user that the checker was skipped instead of failing silently.
   */
  onFailure?: (failure: ReviewFailure) => void;
}

export interface ReviewFailure {
  /** Which pass failed: the main review or the bounded contamination repair. */
  scope: "review" | "repair";
  /** HTTP status when the server answered; undefined for network/timeout. */
  status?: number;
  message: string;
  /** 1-based chunk position, for "ชิ้นที่ 2/3" style messages. */
  chunkIndex: number;
  chunkCount: number;
}

class ReviewRequestFailed extends Error {
  readonly status: number;
  constructor(status: number) {
    super(String(status));
    this.status = status;
  }
}

function describeReviewFailure(error: unknown): { status?: number; message: string } {
  if (error instanceof ReviewRequestFailed) {
    return { status: error.status, message: `HTTP ${error.status}` };
  }
  if (typeof error === "object" && error !== null && (error as { name?: string }).name === "AbortError") {
    return { message: "หมดเวลาตรวจ (50 วินาที)" };
  }
  return { message: error instanceof Error ? error.message : String(error) };
}

function chunkItems(items: QualityReviewItem[]): QualityReviewItem[][] {
  const chunks: QualityReviewItem[][] = [];
  for (let index = 0; index < items.length; index += MAX_REVIEW_ITEMS) chunks.push(items.slice(index, index + MAX_REVIEW_ITEMS));
  return chunks;
}

/**
 * A failed checker must not discard an otherwise successful translation.
 * Every active (non-deleted) point ends with an explicit snapshot: provider
 * reviewed, or locally marked unavailable. Deleted points never participate.
 */
export async function reviewTranslatedBubbles(bubbles: TranslatedBubble[], options: ReviewOptions): Promise<TranslatedBubble[]> {
  if (options.signal?.aborted) throw new DOMException("Cancelled", "AbortError");
  const parsedPreference = parseModelPreference(options.modelPreference);
  if (parsedPreference?.engine === "local") {
    // Review runs cloud-side, so a local selection must never send derived
    // text to Gemini; every active point keeps an explicit unavailable snapshot.
    return bubbles.map((bubble, index) => {
      if (bubble.deleted) return bubble;
      const item: QualityReviewItem = {
        id: String(index),
        sourceText: typeof bubble.original_text === "string" ? bubble.original_text : "",
        translatedText: bubble.t || bubble.translated || "",
      };
      return {...bubble,translationReview:guardQualityReview(withReviewIdentity(
        unavailableReview(item),options.targetLang,options.sourceRevision),options.targetLang)};
    });
  }
  const result = bubbles.slice();
  const entries = bubbles.flatMap((bubble, index) => {
    if (bubble.deleted) return [];
    // Exact raw text is preserved end-to-end (snapshots and request payloads);
    // only the provider suggestion is trimmed before equivalence checks.
    const sourceText = typeof bubble.original_text === "string" ? bubble.original_text : "";
    const translatedText = bubble.t || bubble.translated || "";
    const item: QualityReviewItem = {id:String(index),sourceText,translatedText};
    const reviewable = !!sourceText.trim() && !!translatedText.trim() &&
      sourceText.length <= MAX_REVIEW_TEXT_LENGTH && translatedText.length <= MAX_REVIEW_TEXT_LENGTH;
    result[index] = {...bubble,translationReview:guardQualityReview(withReviewIdentity(
      unavailableReview(item, !sourceText.trim() ? "ไม่มีข้อความต้นฉบับให้เทียบ กรุณาตรวจจากภาพ" : "ข้อความเกินขอบเขตการตรวจ กรุณาตรวจจากภาพ"),
      options.targetLang,options.sourceRevision),options.targetLang)};
    return [{index,item,reviewable}];
  });
  const items = entries.filter(entry => entry.reviewable).map(entry => entry.item);
  const requestChunk = async (chunk: QualityReviewItem[], mode?: "repair"): Promise<Record<string, TranslationReview>> => {
    // Each chunk owns its own AbortController so one slow chunk timeout never
    // poisons subsequent chunks or the bounded repair pass (ML-F05).
    const chunkController = new AbortController();
    const onParentAbort = () => chunkController.abort();
    options.signal?.addEventListener("abort", onParentAbort, {once:true});
    const timeout = setTimeout(() => chunkController.abort(), 50_000);
    try {
      const response = await (options.fetchImpl ?? fetch)("/api/translation-review", {
        method:"POST",headers:{"Content-Type":"application/json"},signal:chunkController.signal,
        body:JSON.stringify({items:chunk,targetLang:options.targetLang,apiKey:options.apiKey,
          modelPreference:parsedPreference ? modelPreferenceToString(parsedPreference) : undefined,allowPreview:options.allowPreview,
          glossary:Array.isArray(options.glossary) ? options.glossary.slice(0, 256) : [],...(mode ? {mode}:{})}),
      });
      if (options.signal?.aborted) throw new DOMException("Cancelled", "AbortError");
      if (!response.ok) throw new ReviewRequestFailed(response.status);
      return parseQualityReviews(chunk, await response.json(), options.targetLang, options.sourceRevision);
    } finally {
      clearTimeout(timeout);
      options.signal?.removeEventListener("abort", onParentAbort);
    }
  };
  try {
    // Dense pages exceed single-request limits: chunk instead of silently
    // leaving active points unreviewed. A failed chunk keeps its explicit
    // unavailable snapshot; cancellation still propagates to the caller.
    const chunks = chunkItems(items);
    for (const [chunkIndex, chunk] of chunks.entries()) {
      let reviews: Record<string, TranslationReview>;
      try {
        reviews = await requestChunk(chunk);
      } catch (error) {
        if (options.signal?.aborted) throw new DOMException("Cancelled", "AbortError");
        // Report and keep going: one failed chunk must not skip the rest.
        options.onFailure?.({
          scope: "review",
          chunkIndex: chunkIndex + 1,
          chunkCount: chunks.length,
          ...describeReviewFailure(error),
        });
        continue;
      }
      if (options.signal?.aborted) throw new DOMException("Cancelled", "AbortError");
      for (const item of chunk) {
        const index = Number(item.id);
        result[index] = {...result[index],translationReview:reviews[item.id]};
      }
    }
    if (options.repairContamination) {
      // The one logical automatic repair round per page/run: only locally
      // detected script contamination, only affected point IDs, validated once,
      // and never stacked with a whole-image retry. Editorial (clean) review
      // suggestions stay explicit-acceptance and are never applied here.
      const affected = entries
        .filter(entry => entry.reviewable && inspectTargetText(entry.item.translatedText, options.targetLang).status === "blocked")
        .map(entry => entry.item);
      for (const chunk of chunkItems(affected)) {
        if (options.signal?.aborted) throw new DOMException("Cancelled", "AbortError");
        let reviews: Record<string, TranslationReview>;
        try {
          reviews = await requestChunk(chunk, "repair");
        } catch (error) {
          if (options.signal?.aborted) throw new DOMException("Cancelled", "AbortError");
          options.onFailure?.({
            scope: "repair",
            chunkIndex: 1,
            chunkCount: 1,
            ...describeReviewFailure(error),
          });
          break; // A failed repair keeps the unresolved review snapshot; no loop.
        }
        if (options.signal?.aborted) throw new DOMException("Cancelled", "AbortError");
        for (const item of chunk) {
          const review = reviews[item.id];
          // Missing/duplicate/malformed repair rows and provider "ok" without a
          // replacement never resolve the point; the review snapshot stands.
          if (review?.status !== "suggested" || review.suggestion === undefined) continue;
          const replacement = review.suggestion;
          const index = Number(item.id);
          // The suggestion was validated once against the target policy in
          // parseQualityReviews; contaminated repairs never reach this branch.
          result[index] = {...result[index],t:replacement,translated:replacement,
            translationReview:withReviewIdentity({status:"ok",sourceText:item.sourceText,
              reviewedText:replacement,originalTranslation:item.translatedText,autoRepaired:true},
              options.targetLang,options.sourceRevision)};
        }
      }
    }
    return result;
  } catch (error) {
    if (options.signal?.aborted) throw new DOMException("Cancelled", "AbortError");
    // Request timeout, network failure and malformed JSON all leave explicit unavailable snapshots.
    void error;
    return result;
  }
}
