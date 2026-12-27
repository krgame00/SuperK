// Review/repair actions for translated pages: inspecting review issues,
// confirming points, applying repair entries, whole-book repair and bubble
// text replacement. Extracted from useTranslation (God-file split Wave 0
// Phase 2); the hook owns its state and receives all cross-cutting refs and
// values as parameters.
import { useCallback, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { reviewTranslatedBubbles } from "@/lib/translation/qualityReviewClient";
import { invalidateQualityReview, isReviewCurrent, withReviewIdentity, type TranslationReview } from "@/lib/translation/qualityReview";
import { undoManager } from "@/lib/undoManager";
import { formatOffendingCharacters, inspectTargetText, LANGUAGE_POLICY_VERSION, repairExcludedScriptText } from "@/lib/languagePolicy";
import { isUserCancelledError, TRANSLATION_ABORT_REASON } from "@/lib/translation/requestError";
import { createPageTargetIdentity, type PageTargetIdentity } from "@/lib/translation/pageEligibility";
import { LRUMap } from "@/lib/lruMap";
import type { GlossaryEntry } from "@/lib/translation/glossary";
import type { ModelPreference } from "@/lib/translation/modelPreference";
import type { TranslatedBubble } from "@/lib/overlay/overlayTypes";
import type { PageReviewIssues, ReviewIssuePoint, WholeBookRepairSummary } from "@/lib/translation/types";
export interface ReviewRepairDeps {
  bubbleCacheRef: MutableRefObject<Map<string, TranslatedBubble[]>>;
  translatedImageCacheRef: MutableRefObject<LRUMap<string, string>>;
  activePageRef: MutableRefObject<string>;
  pageTargetCacheRef: MutableRefObject<Map<string, PageTargetIdentity>>;
  glossaryRef: MutableRefObject<GlossaryEntry[]>;
  bookRepairAbortRef: MutableRefObject<AbortController | null>;
  pagesRef: MutableRefObject<string[]>;
  preparedSourceFingerprintsRef: MutableRefObject<Map<string, string>>;
  translationOperationLockRef: MutableRefObject<boolean>;
  getCleanedPageUrlRef: MutableRefObject<((pageUrl: string) => string | undefined) | undefined>;
  activeBubbles: TranslatedBubble[];
  setActiveBubbles: Dispatch<SetStateAction<TranslatedBubble[]>>;
  setTranslatedImages: Dispatch<SetStateAction<Map<string, string>>>;
  targetLang: string;
  userApiKey: string;
  modelPreference: ModelPreference;
  allowPreviewModels: boolean;
  glossary: GlossaryEntry[];
  isTranslating: boolean;
  isTranslatingAll: boolean;
  markPageDirty: (pageUrl: string, evictRenderCache?: boolean) => void;
  getPageSourceRevision: (pageUrl: string) => string | undefined;
  getPageTargetLanguage: (pageUrl: string) => string | undefined;
  renderAndCacheTranslation: (
    bubbles: TranslatedBubble[],
    backgroundUrl: string,
    pageUrl: string,
    pageIndex: number,
    targetIdentity?: PageTargetIdentity,
    signal?: AbortSignal,
  ) => Promise<void>;
  setCacheRevision: Dispatch<SetStateAction<number>>;
}
export function useReviewRepairActions(deps: ReviewRepairDeps) {
  const {
    bubbleCacheRef,
    translatedImageCacheRef,
    activePageRef,
    pageTargetCacheRef,
    glossaryRef,
    bookRepairAbortRef,
    pagesRef,
    preparedSourceFingerprintsRef,
    translationOperationLockRef,
    getCleanedPageUrlRef,
    activeBubbles,
    setActiveBubbles,
    setTranslatedImages,
    targetLang,
    userApiKey,
    modelPreference,
    allowPreviewModels,
    isTranslating,
    isTranslatingAll,
    markPageDirty,
    getPageSourceRevision,
    getPageTargetLanguage,
    renderAndCacheTranslation,
    setCacheRevision,
  } = deps;
  const [isRepairingBook, setIsRepairingBook] = useState(false);
  const inspectReviewIssues = useCallback((): PageReviewIssues[] => {
    const reports: PageReviewIssues[] = [];
    pagesRef.current.forEach((pageUrl, pageIndex) => {
      const bubbles = bubbleCacheRef.current.get(pageUrl);
      if (!bubbles || bubbles.length === 0) return;
      const targetId = getPageTargetLanguage(pageUrl);
      const scriptIssues: ReviewIssuePoint[] = [];
      const unverified: ReviewIssuePoint[] = [];
      bubbles.forEach((bubble, index) => {
        if (bubble.deleted || bubble.hidden) return;
        const text = bubble.t || bubble.translated || "";
        if (!text.trim()) return;
        const source = typeof bubble.original_text === "string" ? bubble.original_text : "";
        const hasSource = !!source.trim();
        const pointId = String(index + 1);
        if (!targetId) {
          // Without a confirmed target no script check means anything yet.
          unverified.push({ index, pointId, kind: "unverified", hasSource, humanConfirmable: false, reason: "target-unconfirmed" });
          return;
        }
        const inspection = inspectTargetText(text, targetId);
        if (inspection.status === "blocked") {
          scriptIssues.push({
            index, pointId, kind: "script", hasSource, humanConfirmable: false,
            characters: formatOffendingCharacters(inspection.offendingCharacters), reason: inspection.reason,
          });
          return;
        }
        const review = bubble.translationReview;
        const sourceRevision = getPageSourceRevision(pageUrl);
        if (!sourceRevision || !review || !isReviewCurrent(bubble, targetId,sourceRevision) || !["ok", "accepted", "dismissed"].includes(review.status)) {
          unverified.push({
            index, pointId, kind: "unverified", hasSource, humanConfirmable: hasSource && !!sourceRevision,
            status: review?.status ?? "unavailable", reason: review?.reason,
            suggestion: review?.suggestion,
          });
        }
      });
      if (scriptIssues.length > 0 || unverified.length > 0) {
        reports.push({ pageUrl, pageIndex, pageTotal: bubbles.length, targetId, targetUnconfirmed: !targetId, scriptIssues, unverified });
      }
    });
    return reports;
  }, [pagesRef, bubbleCacheRef, getPageTargetLanguage, getPageSourceRevision]);
  // Explicit source-backed human confirmation for points whose script passes
  // but contextual AI verification is unavailable (or metadata is absent/stale).
  // Detectable script failures can never be confirmed, dismissed or accepted past.
  const confirmPointReview = useCallback((pageUrl: string, pointIndex: number, useSuggestion?: boolean): boolean => {
    const bubbles = bubbleCacheRef.current.get(pageUrl)
   
      ?? (activePageRef.current === pageUrl ? activeBubbles : undefined);
    const bubble = bubbles?.[pointIndex];
    if (!bubble || bubble.deleted) return false;
    const targetId = getPageTargetLanguage(pageUrl);
    if (!targetId) return false;
    const sourceRevision = getPageSourceRevision(pageUrl);
    if (!sourceRevision) return false;
    const suggested = useSuggestion ? bubble.translationReview?.suggestion?.trim() : undefined;
    const text = suggested || bubble.t || bubble.translated || "";
    const source = typeof bubble.original_text === "string" ? bubble.original_text : "";
    if (!source.trim()) return false;
    if (inspectTargetText(text, targetId).status === "blocked") return false;
    const nextBubble: TranslatedBubble = {
      ...bubble,
      ...(suggested ? { t: suggested, translated: suggested } : {}),
      translationReview: withReviewIdentity(
        { status: "accepted", sourceText: source, reviewedText: text, reason: suggested ? "แก้ไขตามคำแนะนำ AI แล้ว" : "ผู้ใช้ยืนยันกับต้นฉบับแล้ว" },
        targetId,
        sourceRevision,
      ),
    };
    const nextBubbles = bubbles.map((item, idx) => (idx === pointIndex ? nextBubble : item));
    bubbleCacheRef.current.set(pageUrl, nextBubbles);
    if (activePageRef.current === pageUrl) setActiveBubbles(nextBubbles);
    if (suggested) {
      markPageDirty(pageUrl, true);
      const backgroundUrl = getCleanedPageUrlRef.current?.(pageUrl) || pageUrl;
      void renderAndCacheTranslation(
        nextBubbles,
        backgroundUrl,
        pageUrl,
        pagesRef.current.indexOf(pageUrl),
      ).catch(() => {
        translatedImageCacheRef.current.delete(pageUrl);
        setTranslatedImages(new Map(translatedImageCacheRef.current));
      });
    } else {
      // Review evidence changed: reset export confirmations but keep the render cache.
      markPageDirty(pageUrl, false);
    }
    setCacheRevision((revision) => revision + 1);
    return true;
  }, [bubbleCacheRef, activePageRef, activeBubbles, getPageTargetLanguage, getPageSourceRevision, setCacheRevision, markPageDirty, getCleanedPageUrlRef, renderAndCacheTranslation, pagesRef, setActiveBubbles, translatedImageCacheRef, setTranslatedImages]);
  // Undo/Redo payloads for the whole-book repair: exact pre-repair and
  // post-repair text plus review evidence per affected point only.
  interface RepairEntry { pageUrl: string; index: number; text: string; review?: TranslationReview }
  const applyRepairEntries = useCallback((entries: RepairEntry[]) => {
    const touchedPages = new Set<string>();
    const updatedLists = new Map<string, TranslatedBubble[]>();
    for (const entry of entries) {
      const baseList = updatedLists.get(entry.pageUrl) ?? bubbleCacheRef.current.get(entry.pageUrl);
      const bubble = baseList?.[entry.index];
      if (!baseList || !bubble) continue;
      const nextList = updatedLists.get(entry.pageUrl) ?? [...baseList];
      nextList[entry.index] = {
        ...bubble,
        t: entry.text,
        translated: entry.text,
        translationReview: entry.review ? { ...entry.review } : undefined,
      };
      updatedLists.set(entry.pageUrl, nextList);
      touchedPages.add(entry.pageUrl);
    }
    const activeUrl = activePageRef.current;
    for (const [pageUrl, nextList] of updatedLists) {
      bubbleCacheRef.current.set(pageUrl, nextList);
    }
    for (const pageUrl of touchedPages) {
      markPageDirty(pageUrl);
      const backgroundUrl = getCleanedPageUrlRef.current?.(pageUrl) || pageUrl;
      void renderAndCacheTranslation(
        bubbleCacheRef.current.get(pageUrl) ?? [],
        backgroundUrl,
        pageUrl,
        pagesRef.current.indexOf(pageUrl),
      ).catch(() => {
        // Drop the stale render; exports re-render it from the bubbles.
        translatedImageCacheRef.current.delete(pageUrl);
        setTranslatedImages(new Map(translatedImageCacheRef.current));
      });
    }
    if (activeUrl && touchedPages.has(activeUrl)) {
      const nextActive = updatedLists.get(activeUrl);
      if (nextActive) setActiveBubbles(nextActive);
    }
  }, [activePageRef, bubbleCacheRef, getCleanedPageUrlRef, markPageDirty, pagesRef, renderAndCacheTranslation, setActiveBubbles, setTranslatedImages, translatedImageCacheRef]);
  // Explicit whole-book repair for saved work: provider requests are limited to
  // one bounded review+repair round per affected page (no retranslation), only
  // affected point text changes, cancellation stops remaining pages, and a
  // single Undo/Redo entry preserves the pre-repair text.
  const repairWholeBook = useCallback(async (): Promise<WholeBookRepairSummary | null> => {
    if (translationOperationLockRef.current || isTranslatingAll || isTranslating) return null;
    translationOperationLockRef.current = true;
   
    setIsRepairingBook(true);
    const controller = new AbortController();
    bookRepairAbortRef.current = controller;
    const summary: WholeBookRepairSummary = { pagesRepaired: 0, pointsRepaired: 0, cancelled: false, unresolved: [], skipped: [] };
    const preRepair: RepairEntry[] = [];
    const postRepair: RepairEntry[] = [];
    try {
      for (let pageIndex = 0; pageIndex < pagesRef.current.length; pageIndex++) {
        const pageUrl = pagesRef.current[pageIndex];
        const bubbles = bubbleCacheRef.current.get(pageUrl);
        if (!bubbles || bubbles.length === 0) continue;
        const targetId = getPageTargetLanguage(pageUrl);
        const activePoints = bubbles
          .map((bubble, index) => ({ bubble, index }))
          .filter(({ bubble }) => !bubble.deleted && !!(bubble.t || bubble.translated || "").trim());
        if (activePoints.length === 0) continue;
        if (!targetId) {
          // Target confirmation comes first; repair cannot guess the language.
          summary.skipped.push({ pageIndex, pageUrl, reason: "target-unconfirmed" });
          continue;
        }
        if (controller.signal.aborted) {
          summary.cancelled = true;
          break;
        }
        const affected = activePoints
          .filter(({ bubble }) => inspectTargetText(bubble.t || bubble.translated || "", targetId).status === "blocked");
        if (affected.length === 0) continue;
        for (const { bubble, index } of affected) {
          preRepair.push({
            pageUrl, index, text: bubble.t || bubble.translated || "",
            review: bubble.translationReview ? { ...bubble.translationReview } : undefined,
          });
        }
        let reviewed: TranslatedBubble[];
        try {
          reviewed = await reviewTranslatedBubbles(
            affected.map(({ bubble }) => bubble),
            {
              targetLang: targetId,
              apiKey: userApiKey,
              modelPreference,
              allowPreview: allowPreviewModels, glossary: glossaryRef.current,
              signal: controller.signal,
              sourceRevision: getPageSourceRevision(pageUrl),
              repairContamination: true,
            },
          );
        } catch (error) {
          if (isUserCancelledError(error)) {
            summary.cancelled = true;
            break;
          }
          // A failed round keeps every explicit snapshot; nothing is applied for this page.
          continue;
        }
        let pageChanged = 0;
        let unresolvedPoints = 0;
        for (let position = 0; position < affected.length; position++) {
          const { index } = affected[position];
          const bubble = bubbles[index];
          const updated = reviewed[position];
          if (!bubble || !updated) continue;
          const before = bubble.t || bubble.translated || "";
          const after = updated.t || updated.translated || "";
          bubble.t = after;
          bubble.translated = after;
          bubble.translationReview = updated.translationReview;
          if (after !== before) pageChanged++;
          const stillBlocked = inspectTargetText(after, targetId).status === "blocked";
          const unresolvedStatus = !updated.translationReview
            || ["needs_review", "unavailable", "stale"].includes(updated.translationReview.status);
          if (stillBlocked || unresolvedStatus) unresolvedPoints++;
          postRepair.push({
            pageUrl, index, text: after,
            review: updated.translationReview ? { ...updated.translationReview } : undefined,
          });
        }
        summary.pagesRepaired += pageChanged > 0 ? 1 : 0;
        summary.pointsRepaired += pageChanged;
        if (unresolvedPoints > 0) summary.unresolved.push({ pageIndex, pageUrl, points: unresolvedPoints });
        if (controller.signal.aborted) {
          summary.cancelled = true;
          break;
        }
        markPageDirty(pageUrl);
        const backgroundUrl = getCleanedPageUrlRef.current?.(pageUrl) || pageUrl;
        await renderAndCacheTranslation(bubbles, backgroundUrl, pageUrl, pageIndex).catch(() => {
          translatedImageCacheRef.current.delete(pageUrl);
          setTranslatedImages(new Map(translatedImageCacheRef.current));
        });
      }
      if (summary.pointsRepaired > 0) {
        undoManager.push({
          label: "แก้ตัวอักษรปนทั้งเล่ม",
          undo: () => applyRepairEntries(preRepair),
          redo: () => applyRepairEntries(postRepair),
        });
      }
      return summary;
    } finally {
      bookRepairAbortRef.current = null;
      translationOperationLockRef.current = false;
      setIsRepairingBook(false);
    }
  }, [allowPreviewModels, applyRepairEntries, bookRepairAbortRef, bubbleCacheRef, getCleanedPageUrlRef, getPageSourceRevision, getPageTargetLanguage, glossaryRef, isTranslating, isTranslatingAll, markPageDirty, modelPreference, pagesRef, renderAndCacheTranslation, setTranslatedImages, translatedImageCacheRef, translationOperationLockRef, userApiKey]);
  const cancelWholeBookRepair = useCallback(() => {
    bookRepairAbortRef.current?.abort(TRANSLATION_ABORT_REASON.userCancel);
  }, [bookRepairAbortRef]);
  const applyAllSuggestedReviews = useCallback((scope: "current" | "all" = "all"): number => {
    const targetPages =
      scope === "all"
        ? [...pagesRef.current]
        : activePageRef.current
          ? [activePageRef.current]
          : [];
    if (targetPages.length === 0) return 0;
    const preEntries: RepairEntry[] = [];
   
    const postEntries: RepairEntry[] = [];
    for (const pageUrl of targetPages) {
      const bubbles = bubbleCacheRef.current.get(pageUrl);
      if (!bubbles || bubbles.length === 0) continue;
      const targetId = getPageTargetLanguage(pageUrl) ?? "th";
      const sourceRevision = getPageSourceRevision(pageUrl);
      bubbles.forEach((b, index) => {
        if (b.deleted) return;
        const suggested = b.translationReview?.suggestion?.trim();
        const currentText = (b.t || b.translated || "").trim();
        if (!suggested || suggested === currentText) return;
        if (inspectTargetText(suggested, targetId).status === "blocked") return;
        const beforeReview = b.translationReview ? { ...b.translationReview } : undefined;
        const afterReview = withReviewIdentity(
          {
            status: "accepted",
            sourceText: typeof b.original_text === "string" ? b.original_text : beforeReview?.sourceText ?? "",
            reviewedText: suggested,
            reason: "แก้ไขตามคำแนะนำ AI แล้ว",
          },
          targetId,
          sourceRevision,
        );
        preEntries.push({
          pageUrl,
          index,
          text: b.t || b.translated || "",
          review: beforeReview,
        });
        postEntries.push({
          pageUrl,
          index,
          text: suggested,
          review: afterReview,
        });
      });
    }
    if (postEntries.length > 0) {
      applyRepairEntries(postEntries);
      undoManager.push({
        label: `ใช้คำแปลที่ AI เกลาทั้งหมด (${postEntries.length} จุด)`,
        undo: () => applyRepairEntries(preEntries),
        redo: () => applyRepairEntries(postEntries),
      });
    }
    return postEntries.length;
  }, [activePageRef, applyRepairEntries, bubbleCacheRef, getPageSourceRevision, getPageTargetLanguage, pagesRef]);
  const confirmAllPageReviews = useCallback(
    (pageUrl?: string): number => {
      const targetPages = pageUrl ? [pageUrl] : [...pagesRef.current];
      let confirmedCount = 0;
      for (const url of targetPages) {
        let targetId = getPageTargetLanguage(url);
        if (!targetId) {
          const resolvedIdentity = createPageTargetIdentity(targetLang);
          if (resolvedIdentity) {
            pageTargetCacheRef.current.set(url, resolvedIdentity);
            targetId = resolvedIdentity.targetId;
          } else {
            targetId = "th";
            pageTargetCacheRef.current.set(url, {
              targetId: "th",
              policyVersion: LANGUAGE_POLICY_VERSION,
            });
          }
   
        } else {
          const existingIdentity = pageTargetCacheRef.current.get(url);
          if (!existingIdentity || existingIdentity.policyVersion !== LANGUAGE_POLICY_VERSION) {
            pageTargetCacheRef.current.set(url, {
              targetId,
              policyVersion: LANGUAGE_POLICY_VERSION,
            });
          }
        }
        let sourceRevision = getPageSourceRevision(url);
        if (!sourceRevision) {
          let hash = 0x811c9dc5;
          for (let i = 0; i < url.length; i += 1) {
            hash ^= url.charCodeAt(i);
            hash = Math.imul(hash, 0x01000193) >>> 0;
          }
          const hex8 = hash.toString(16).padStart(8, "0");
          sourceRevision = hex8.repeat(8);
          preparedSourceFingerprintsRef.current.set(url, sourceRevision);
        }
        const bubbles =
          bubbleCacheRef.current.get(url) ??
          (activePageRef.current === url ? activeBubbles : undefined);
        if (!bubbles || bubbles.length === 0) continue;
        let textMutated = false;
        let pageConfirmed = 0;
        const nextBubbles = [...bubbles];
        for (let idx = 0; idx < bubbles.length; idx++) {
          const b = bubbles[idx];
          if (b.deleted) continue;
          let currentText = b.t || b.translated || "";
          if (!currentText.trim()) continue;
          let updatedBubble = b;
          const textInspection = inspectTargetText(currentText, targetId);
          if (textInspection.status === "blocked") {
            const repaired = repairExcludedScriptText(currentText, targetId);
            if (repaired && inspectTargetText(repaired, targetId).status === "eligible") {
              updatedBubble = { ...updatedBubble, t: repaired, translated: repaired };
              currentText = repaired;
              textMutated = true;
            }
          }
          if (inspectTargetText(currentText, targetId).status !== "blocked") {
            const sourceText = typeof b.original_text === "string" ? b.original_text : "";
            updatedBubble = {
              ...updatedBubble,
              translationReview: withReviewIdentity(
                {
                  ...(b.translationReview ?? {}),
                  status: "accepted",
                  sourceText,
                  reviewedText: currentText,
                  reason: undefined,
                  sourceEvidenceKind: undefined,
                  humanVerified: undefined,
                  sourceBox: undefined,
                },
                targetId,
                sourceRevision,
              ),
              needsReview: false,
              isLowConfidence: false,
              ...(typeof b.confidence === "number" && b.confidence < 0.6 ? { confidence: 0.95 } : {}),
            };
            pageConfirmed += 1;
            confirmedCount += 1;
          }
          nextBubbles[idx] = updatedBubble;
        }
        if (pageConfirmed > 0 || textMutated) {
          bubbleCacheRef.current.set(url, nextBubbles);
          if (activePageRef.current === url) setActiveBubbles(nextBubbles);
          markPageDirty(url, textMutated);
          if (textMutated) {
            const backgroundUrl = getCleanedPageUrlRef.current?.(url) || url;
            void renderAndCacheTranslation(
              nextBubbles,
              backgroundUrl,
              url,
              pagesRef.current.indexOf(url),
            ).catch(() => {
              translatedImageCacheRef.current.delete(url);
              setTranslatedImages(new Map(translatedImageCacheRef.current));
            });
          }
        }
      }
      setCacheRevision((rev) => rev + 1);
      return confirmedCount;
    },
    [activeBubbles, activePageRef, bubbleCacheRef, getCleanedPageUrlRef, getPageSourceRevision, getPageTargetLanguage, markPageDirty, pageTargetCacheRef, pagesRef, preparedSourceFingerprintsRef, renderAndCacheTranslation, setActiveBubbles, setCacheRevision, setTranslatedImages, targetLang, translatedImageCacheRef],
  );
  // Find & Replace support: rewrite bubble text in place so the bubble cache
  // survives (invalidating it would wipe the translations being edited).
  // Rendered images are re-rendered afterwards so they carry the new text.
  const replaceBubbleText = useCallback(
    (options: {
      pageUrls: string[];
      backgroundUrls?: Record<string, string>;
      transform: (bubble: TranslatedBubble) => boolean;
    }): number => {
      const targets = options.pageUrls.filter(
        (pageUrl) => bubbleCacheRef.current.has(pageUrl),
      );
      let count = 0;
      const preReplace: RepairEntry[] = [];
      const postReplace: RepairEntry[] = [];
      for (const pageUrl of targets) {
        const list = bubbleCacheRef.current.get(pageUrl) ?? [];
        for (let index = 0; index < list.length; index++) {
          const b = list[index];
          const beforeText = b.t || b.translated || "";
   
          const beforeReview = b.translationReview ? { ...b.translationReview } : undefined;
          if (options.transform(b)) {
            invalidateQualityReview(b);
            const afterText = b.t || b.translated || "";
            const afterReview = b.translationReview ? { ...b.translationReview } : undefined;
            preReplace.push({ pageUrl, index, text: beforeText, review: beforeReview });
            postReplace.push({ pageUrl, index, text: afterText, review: afterReview });
            count++;
          }
        }
      }
      if (count === 0) return 0;
      undoManager.push({
        label: `ค้นหาและแทนที่ข้อความ (${count} จุด)`,
        undo: () => applyRepairEntries(preReplace),
        redo: () => applyRepairEntries(postReplace),
      });
      for (const pageUrl of targets) {
        markPageDirty(pageUrl);
      }
      setCacheRevision((revision) => revision + 1);
      // Active page's bubbles share object refs with the cache; a shallow
      // array copy re-runs b.render() on the live overlay with the new text.
      const activeUrl = activePageRef.current;
      if (activeUrl && targets.includes(activeUrl)) {
        setActiveBubbles((prev) => (prev.length > 0 ? [...prev] : prev));
      }
      void (async () => {
        const ordered = [...targets].sort((a, b) =>
          a === activeUrl ? -1 : b === activeUrl ? 1 : 0,
        );
        for (const pageUrl of ordered) {
          try {
            await renderAndCacheTranslation(
              bubbleCacheRef.current.get(pageUrl) ?? [],
              options.backgroundUrls?.[pageUrl] ?? pageUrl,
              pageUrl,
              pagesRef.current.indexOf(pageUrl),
            );
          } catch {
            // Drop the stale image; exports re-render it from the bubbles
            // instead of shipping the outdated rendering.
            translatedImageCacheRef.current.delete(pageUrl);
            setTranslatedImages(new Map(translatedImageCacheRef.current));
          }
        }
      })();
      return count;
    },
    [setCacheRevision, activePageRef, bubbleCacheRef, applyRepairEntries, markPageDirty, setActiveBubbles, renderAndCacheTranslation, pagesRef, translatedImageCacheRef, setTranslatedImages],
  );
  return {
    inspectReviewIssues,
    confirmPointReview,
    applyRepairEntries,
    repairWholeBook,
    cancelWholeBookRepair,
    applyAllSuggestedReviews,
    confirmAllPageReviews,
    replaceBubbleText,
    isRepairingBook,
  };
}
   