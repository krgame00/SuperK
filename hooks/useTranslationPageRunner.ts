import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { outsideProtectedAreas, withinTranslationScope } from "@/lib/cleaning/textAuthorization";
import {
  isUserCancelledError,
  readTranslationResponse,
  TranslationRequestError,
  type TranslationObservabilityMeta,
} from "@/lib/translation/requestError";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import { isSfxBubble, type SfxMode } from "@/lib/translation/sfxPolicy";
import type { LRUMap } from "@/lib/lruMap";
import { resolveTranslationOutcome } from "@/lib/translationPipeline";
import { parseLLMJSON } from "@/lib/parseLLMJSON";
import { deduplicateOverlappingTranslations } from "@/lib/translation/completeness";
import { normalizeTargetTranslationPayload } from "@/lib/languagePolicy";
import { createPageTargetIdentity, type PageTargetIdentity } from "@/lib/translation/pageEligibility";
import { auditBubbleWithPersona } from "@/lib/proofreading/personaGuard";
import { classifyTranslationError } from "@/lib/translation/diagnostics";
import type { PageCleaningResult } from "./useCleaning";
import { collectPreviousPagesContext } from "@/lib/translation/crossPageContext";
import { composeTranslationContext } from "@/lib/storyContextStore";
import type { PageTranslationFailure, PageTranslationSuccess, PreparedTranslationPage } from "@/lib/translation/types";
import { deduplicateBubbleSFX } from "@/lib/translation/runtimeHelpers";
import { compressImageForTranslation } from "@/lib/translation/imageCompression";
import { preserveManualStyleProfiles } from "@/lib/colorMatching/resolveTextStyle";
import type { ModelPreference } from "@/lib/translation/modelPreference";
import type { GlossaryEntry } from "@/lib/translation/glossary";
import type { PronounRelation } from "@/lib/translation/pronounMatrix";
import { createPageRunnerReviewHelpers } from "@/lib/translation/pageRunnerReview";
import { runBubbleCropPack } from "@/lib/translation/pageRunnerCropPack";
import { runSlicedPageTranslation } from "@/lib/translation/pageRunnerSlicing";
import { retryZeroBubbleEnhancedImage } from "@/lib/translation/pageRunnerEnhancedRetry";
import { finalizeTranslatedBubbles } from "@/lib/translation/pageRunnerFinalize";
import {
  formatSlicedTranslationBanner,
  formatStandardTranslationBanner,
  recordPageTranslationFailure,
  recordPageTranslationSuccess,
} from "@/lib/translation/pageRunnerReporting";
import { logInfo } from "@/lib/logger/clientLogger";

export interface UseTranslationPageRunnerOptions {
  activePageRef: MutableRefObject<string>;
  allowPreviewModels: boolean;
  applySfxPolicyToBubbles: (bubbles: TranslatedBubble[], mode?: SfxMode) => TranslatedBubble[];
  autoLearnCandidates: (bubbles: TranslatedBubble[]) => void;
  bubbleCacheRef: MutableRefObject<Map<string, TranslatedBubble[]>>;
  cacheBackgroundOnly: (backgroundUrl: string, pageUrl: string, targetIdentity?: PageTargetIdentity) => Promise<void>;
  cleaningResultsByPageRef: MutableRefObject<Map<string, PageCleaningResult> | undefined>;
  clearPageTranslationFailure: (pageUrl: string) => void;
  completedPagesRef: MutableRefObject<Set<string>>;
  getManualBubblesForPage: (pageUrl: string) => TranslatedBubble[];
  getPageSourceRevision: (pageUrl: string) => string | undefined;
  glossaryRef: MutableRefObject<GlossaryEntry[]>;
  lastCropOutcomeRef: MutableRefObject<string | undefined>;
  markPageDirty: (pageUrl: string, evictRenderCache?: boolean) => void;
  modelPreference: ModelPreference;
  nsfwBypassMode: boolean;
  pageTargetCacheRef: MutableRefObject<Map<string, PageTargetIdentity>>;
  pagesRef: MutableRefObject<string[]>;
  preparedSourceFingerprintsRef: MutableRefObject<Map<string, string>>;
  pronounMatrixRef: MutableRefObject<PronounRelation[]>;
  renderAndCacheTranslation: (
    bubbles: TranslatedBubble[],
    backgroundUrl: string,
    pageUrl: string,
    pageIndex: number,
    targetIdentity?: PageTargetIdentity,
    signal?: AbortSignal,
  ) => Promise<void>;
  renderedOutputEvidenceRef: MutableRefObject<Map<string, { url: string; signature: string; backgroundUrl: string }>>;
  runResidueCleanup: (pageUrl: string, bubbles: ReadonlyArray<{ box?: unknown }>) => Promise<void>;
  setPageTranslationFailures: Dispatch<SetStateAction<Record<string, PageTranslationFailure>>>;
  setPageTranslationSuccesses: Dispatch<SetStateAction<Record<string, PageTranslationSuccess>>>;
  setShowTranslate: Dispatch<SetStateAction<boolean>>;
  setTranslationResult: Dispatch<SetStateAction<string | null>>;
  sfxModeRef: MutableRefObject<SfxMode>;
  sizeNewTranslatedBubbles: (bubbles: TranslatedBubble[], originalUrl: string, signal?: AbortSignal) => Promise<boolean>;
  sourceLang: string;
  targetLangRef: MutableRefObject<string>;
  translatedImageCacheRef: MutableRefObject<LRUMap<string, string>>;
  userApiKey: string;
}

export function useTranslationPageRunner({
  activePageRef,
  allowPreviewModels,
  applySfxPolicyToBubbles,
  autoLearnCandidates,
  bubbleCacheRef,
  cacheBackgroundOnly,
  cleaningResultsByPageRef,
  clearPageTranslationFailure,
  completedPagesRef,
  getManualBubblesForPage,
  getPageSourceRevision,
  glossaryRef,
  lastCropOutcomeRef,
  markPageDirty,
  modelPreference,
  nsfwBypassMode,
  pageTargetCacheRef,
  pagesRef,
  preparedSourceFingerprintsRef,
  pronounMatrixRef,
  renderAndCacheTranslation,
  renderedOutputEvidenceRef,
  runResidueCleanup,
  setPageTranslationFailures,
  setPageTranslationSuccesses,
  setShowTranslate,
  setTranslationResult,
  sfxModeRef,
  sizeNewTranslatedBubbles,
  sourceLang,
  targetLangRef,
  translatedImageCacheRef,
  userApiKey,
}: UseTranslationPageRunnerOptions) {
  const performTranslation = async (
    preparedPage: PreparedTranslationPage,
    pageUrl: string,
    pageIndex: number,
    forceNsfwBypass: boolean = false,
    isAutoRetry: boolean = false,
    signal?: AbortSignal,
    requestedTarget = targetLangRef.current,
    skipFullPagePrePass: boolean = false,
  ): Promise<boolean> => {
    const jobTargetIdentity = createPageTargetIdentity(requestedTarget);
    if (!jobTargetIdentity) throw new Error("กรุณาเลือกภาษาปลายทางที่รองรับพร้อมรูปแบบอักษร");
    // The optimistic preview is fire-and-forget: its render guard refuses to
    // write once the run is aborted or the page is gone, and the finally below
    // is the single place that deletes residue when the run settles without a
    // final render. A revision invalidation is not residue —
    // invalidatePageTranslation already deletes the caches itself.
    let discardOptimisticResidue = false;
    clearPageTranslationFailure(pageUrl);
    if (!forceNsfwBypass) {
      lastCropOutcomeRef.current = undefined;
    }
    try {
      const targetLang = jobTargetIdentity.targetId;
      const basePriorContext = collectPreviousPagesContext(
        pagesRef.current,
        pageIndex,
        (url) => bubbleCacheRef.current.get(url),
      );
      const priorContext = composeTranslationContext(basePriorContext, pageIndex);
      const { backgroundUrl, textScope } = preparedPage;
      if (preparedPage.sourceFingerprint) preparedSourceFingerprintsRef.current.set(pageUrl, preparedPage.sourceFingerprint);
      const recognitionUrl = preparedPage.recognitionUrl;
      const resImg = await fetch(recognitionUrl, signal ? { signal } : undefined);
      if (!resImg.ok) throw new Error(`ไม่สามารถโหลดรูปภาพได้ (HTTP ${resImg.status})`);
      const blob = await resImg.blob();
      const { base64, mimeType: actualMimeType } = await compressImageForTranslation(blob);

      // Set once the final bubbles are cached, so a failed checker can offer a
      // retry that only re-runs the review instead of re-translating the page.
      const {
        reviewPage,
        unresolvedScriptWarning,
        recoverDetectedOmissions,
        installReviewRetry,
      } = createPageRunnerReviewHelpers({
        activePageRef,
        allowPreviewModels,
        backgroundUrl,
        bubbleCacheRef,
        getPageSourceRevision,
        getManualBubblesForPage,
        glossaryRef,
        jobTargetIdentity,
        markPageDirty,
        modelPreference,
        pageIndex,
        pageUrl,
        pronounMatrixRef,
        priorContext,
        recognitionUrl,
        renderAndCacheTranslation,
        setTranslationResult,
        sfxModeRef,
        signal,
        sourceLang,
        targetLang,
        textScope,
        userApiKey,
      });

      if (preparedPage.isLongStrip || nsfwBypassMode || forceNsfwBypass) {
        const {
          allBubbles: slicedBubbles,
          fullPageUsed,
          successCount,
        } = await runSlicedPageTranslation({
          activePageRef,
          actualMimeType,
          allowPreviewModels,
          base64,
          glossaryRef,
          modelPreference,
          pageUrl,
          priorContext,
          pronounMatrixRef,
          recognitionUrl,
          setTranslationResult,
          sfxModeRef,
          signal,
          skipFullPagePrePass,
          sourceLang,
          targetLang,
          userApiKey,
        });

        const allBubbles = applySfxPolicyToBubbles(
          deduplicateOverlappingTranslations(deduplicateBubbleSFX(slicedBubbles, 3)),
        ).filter((b) =>
          withinTranslationScope(b.box, textScope) || outsideProtectedAreas(b.box, textScope));
        const completeness = await recoverDetectedOmissions(allBubbles);
        console.info("[Translation Coverage]", {
          page: pageIndex + 1,
          detected: textScope?.allowed.length ?? null,
          retained: allBubbles.length,
          recovered: completeness.bubbles.length - allBubbles.length,
          missing: completeness.missing.length,
        });

        const outcome = resolveTranslationOutcome(
          completeness.bubbles,
          getManualBubblesForPage(pageUrl),
        );
        if (outcome.kind === "clean-only") {
          await cacheBackgroundOnly(backgroundUrl, pageUrl, jobTargetIdentity);
          if (completeness.missing.length > 0 && activePageRef.current === pageUrl) {
            setTranslationResult(`⚠️ ยังขาดคำแปล ${completeness.missing.length} จุด กรุณาตรวจหน้านี้ก่อนส่งออก`);
          }
          return true;
        }

        const coloredBubbles = await finalizeTranslatedBubbles({
          bubbles: outcome.bubbles,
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
        });
        if (!coloredBubbles) return false;

        if (activePageRef.current === pageUrl) {
          setTranslationResult(
            formatSlicedTranslationBanner({
              coloredBubbles,
              missingCount: completeness.missing.length,
              scriptWarning: unresolvedScriptWarning(coloredBubbles),
              fullPageUsed,
              successCount,
            }),
          );
          setShowTranslate(false);
        }
        return true;
      }

      let res: Response;
      if (
        activePageRef.current === pageUrl &&
        modelPreference.engine === "auto"
      ) {
        setTranslationResult("กำลังแปลด้วย Auto · จะสลับโมเดลที่พร้อมใช้เมื่อจำเป็น…");
      } else if (
        activePageRef.current === pageUrl &&
        modelPreference.engine === "local"
      ) {
        setTranslationResult(
          `กำลังแปลด้วยโมเดลโลคอล ${modelPreference.model || "Ollama"} บนเครื่องของคุณ (อาจใช้เวลา 30-90 วินาที)…`,
        );
      }
      const reportModelSwitch = (event: { model: string; fallbackCount: number }) => {
        if (activePageRef.current === pageUrl) {
          setTranslationResult(`กำลังแปลด้วย Auto · สลับไป ${event.model} (fallback ${event.fallbackCount} ครั้ง)…`);
        }
      };
      const wantsProgress = modelPreference.engine === "auto";
      const attemptBubbleCropPack = () =>
        runBubbleCropPack({
          allowPreviewModels,
          cleaningResultsByPageRef,
          glossaryRef,
          lastCropOutcomeRef,
          modelPreference,
          pageIndex,
          pageUrl,
          pagesRef,
          pronounMatrixRef,
          priorContext,
          recognitionUrl,
          reportModelSwitch,
          sfxModeRef,
          signal,
          sourceLang,
          targetLang,
          userApiKey,
          wantsProgress,
        });
      try {
        res = await fetch("/api/translate", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(wantsProgress ? { Accept: "application/x-ndjson" } : {}),
          },
          body: JSON.stringify({
            imageBase64: base64,
            mimeType: actualMimeType,
            targetLang,
            sourceLang,
            modelPreference,
            apiKey: userApiKey,
            allowPreview: allowPreviewModels,
            glossary: glossaryRef.current,
            pronounMatrix: pronounMatrixRef.current,
            policy: { sfx: sfxModeRef.current },
            context: priorContext || undefined,
          }),
          signal,
        });
      } catch (err) {
        if (isUserCancelledError(err)) throw err;
        // Network-level failure ("Failed to fetch"): transient, retryable.
        throw new TranslationRequestError(
          "Network error: ลองใหม่อีกครั้ง",
          0,
          "NETWORK",
          true,
        );
      }

      let data: { text: string; meta?: TranslationObservabilityMeta } = { text: "" };
      try {
        data = await readTranslationResponse<{
          text: string;
          meta?: TranslationObservabilityMeta;
        }>(res, wantsProgress ? reportModelSwitch : undefined);
      } catch (err: unknown) {
        if (!forceNsfwBypass && !nsfwBypassMode) {
          const isSafety =
            (err instanceof TranslationRequestError && err.code === "SAFETY_BLOCKED") ||
            classifyTranslationError(err).code === "SAFETY_BLOCKED";
          if (isSafety) {
            // Ladder Phase 2 sits between the model hop (server-side) and
            // adaptive slicing: try one crop-pack request first.
            const cropData = await attemptBubbleCropPack();
            if (cropData) {
              logInfo(
                "translate",
                `[Auto-Ladder] Page ${pageIndex + 1} safety-blocked on whole-page attempt. Recovered via bubble crop pack.`,
              );
              if (activePageRef.current === pageUrl) {
                setTranslationResult(
                  "🛡️ ติดระบบคัดกรองเนื้อหา — แปลสำเร็จด้วยชุดภาพตัดบับเบิล (Crop Pack)...",
                );
              }
              data = cropData;
            } else {
              logInfo(
                "translate",
                `[Auto-Ladder] Page ${pageIndex + 1} safety-blocked on whole-page attempt. Escalating to Adaptive Slicing...`,
              );
              if (activePageRef.current === pageUrl) {
                setTranslationResult(
                  "🛡️ ติดระบบคัดกรองเนื้อหา — กำลังไต่บันไดไป Adaptive Slicing อัตโนมัติ...",
                );
              }
              return await performTranslation(
                preparedPage,
                pageUrl,
                pageIndex,
                true, // forceNsfwBypass = true
                isAutoRetry,
                signal,
                requestedTarget,
                true, // skipFullPagePrePass = true
              );
            }
          } else {
            throw err;
          }
        } else {
          throw err;
        }
      }
      let responseMeta = data.meta;
      let parsed = (data.text ? parseLLMJSON(data.text) : data) as
        | ({ bubbles?: unknown[] } & Record<string, unknown>)
        | null;
      if (!parsed || typeof parsed !== "object") {
        throw new Error("Translation response malformed: invalid JSON.");
      }
      if (!Array.isArray(parsed.bubbles)) {
        parsed = { ...parsed, bubbles: [] as TranslatedBubble[] };
      }
      const typedParsed = parsed as { bubbles?: TranslatedBubble[] } & Record<string, unknown>;
      const normalized = normalizeTargetTranslationPayload(typedParsed, targetLang);
      let pageBubbles: TranslatedBubble[] = normalized.bubbles ?? [];
      if (
        pageBubbles.length === 0 &&
        !isAutoRetry &&
        !nsfwBypassMode &&
        !forceNsfwBypass
      ) {
        const retryResult = await retryZeroBubbleEnhancedImage({
          activePageRef,
          allowPreviewModels,
          glossaryRef,
          modelPreference,
          pageIndex,
          pageUrl,
          priorContext,
          pronounMatrixRef,
          recognitionUrl,
          reportModelSwitch,
          setTranslationResult,
          sfxModeRef,
          signal,
          sourceLang,
          targetLang,
          userApiKey,
          wantsProgress,
        });
        responseMeta = retryResult.meta;
        pageBubbles = retryResult.bubbles;
      }

      if (pronounMatrixRef.current && pronounMatrixRef.current.length > 0) {
        pageBubbles = pageBubbles.map((bubble) => {
          return auditBubbleWithPersona(bubble, pronounMatrixRef.current).bubble;
        });
      }

      const dedupedBubbles = deduplicateOverlappingTranslations(deduplicateBubbleSFX(pageBubbles, 3));
      const withPolicy = applySfxPolicyToBubbles(dedupedBubbles);
      const filteredParsed = withPolicy.filter(
        (b) =>
          isSfxBubble(b) ||
          withinTranslationScope(b.box, textScope) ||
          outsideProtectedAreas(b.box, textScope),
      );

      // Fast optimistic render: display the primary translated bubbles on the canvas
      // immediately (~3.5s) so the user never sees a bare English page while omission
      // checks or style enrichments finish.
      const initialOutcome = resolveTranslationOutcome(
        filteredParsed,
        getManualBubblesForPage(pageUrl),
      );
      if (initialOutcome.kind !== "clean-only" && initialOutcome.bubbles.length > 0) {
        const previousCached = bubbleCacheRef.current.get(pageUrl) ?? [];
        const optimisticPreserved = preserveManualStyleProfiles(
          initialOutcome.bubbles,
          previousCached,
        );
        discardOptimisticResidue = true;
        void renderAndCacheTranslation(
          optimisticPreserved,
          backgroundUrl,
          pageUrl,
          pageIndex,
          jobTargetIdentity,
          signal,
        ).catch(() => {
          // Non-blocking optimistic preview: final renderAndCacheTranslation handles full delivery
        });
      }

      const completeness = await recoverDetectedOmissions(filteredParsed);
      console.info("[Translation Coverage]", {
        page: pageIndex + 1,
        detected: textScope?.allowed.length ?? null,
        received: pageBubbles.length,
        retained: filteredParsed.length,
        recovered: completeness.bubbles.length - filteredParsed.length,
        missing: completeness.missing.length,
      });

      const outcome = resolveTranslationOutcome(
        completeness.bubbles,
        getManualBubblesForPage(pageUrl),
      );
      if (outcome.kind === "clean-only") {
        // cacheBackgroundOnly owns this page's caches from here on.
        discardOptimisticResidue = false;
        await cacheBackgroundOnly(backgroundUrl, pageUrl, jobTargetIdentity);
        if (completeness.missing.length > 0 && activePageRef.current === pageUrl) {
          setTranslationResult(`⚠️ ยังขาดคำแปล ${completeness.missing.length} จุด กรุณาตรวจหน้านี้ก่อนส่งออก`);
        }
        return true;
      }

      const coloredBubbles = await finalizeTranslatedBubbles({
        bubbles: outcome.bubbles,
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
        onRendered: () => {
          discardOptimisticResidue = false;
        },
      });
      if (!coloredBubbles) return false;

      if (activePageRef.current === pageUrl) {
        setTranslationResult(
          formatStandardTranslationBanner({
            coloredBubbles,
            missingCount: completeness.missing.length,
            scriptWarning: unresolvedScriptWarning(coloredBubbles),
            responseMeta,
            forceNsfwBypass,
          }),
        );
        setShowTranslate(false);
      }

      recordPageTranslationSuccess({
        pageIndex,
        pageUrl,
        responseMeta,
        forceNsfwBypass,
        lastCropOutcomeRef,
        setPageTranslationSuccesses,
        clearPageTranslationFailure,
      });
      return true;
    } catch (error: unknown) {
      recordPageTranslationFailure({
        error,
        signal,
        pageIndex,
        pageUrl,
        activePageRef,
        lastCropOutcomeRef,
        setPageTranslationFailures,
        setPageTranslationSuccesses,
        setTranslationResult,
      });
      throw error; // Rethrow so the caller can handle 429
    } finally {
      if (discardOptimisticResidue) {
        bubbleCacheRef.current.delete(pageUrl);
        translatedImageCacheRef.current.delete(pageUrl);
        renderedOutputEvidenceRef.current.delete(pageUrl);
      }
    }
  };

  return { performTranslation };
}
