import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { outsideProtectedAreas, withinTranslationScope } from "@/lib/cleaning/textAuthorization";
import {
  isSilentAbortError,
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
import { needsQualityReview } from "@/lib/translation/qualityReview";
import { normalizeTargetTranslationPayload } from "@/lib/languagePolicy";
import { createPageTargetIdentity, type PageTargetIdentity } from "@/lib/translation/pageEligibility";
import { auditBubbleWithPersona } from "@/lib/proofreading/personaGuard";
import { classifyTranslationError } from "@/lib/translation/diagnostics";
import type { PageCleaningResult } from "./useCleaning";
import { collectPreviousPagesContext } from "@/lib/translation/crossPageContext";
import { logError, logInfo } from "@/lib/logger/clientLogger";
import type { PageTranslationFailure, PageTranslationSuccess, PreparedTranslationPage } from "@/lib/translation/types";
import { deduplicateBubbleSFX, enrichBubblesWithColorProfiles } from "@/lib/translation/runtimeHelpers";
import { compressImageForTranslation } from "@/lib/translation/imageCompression";
import { preserveManualStyleProfiles } from "@/lib/colorMatching/resolveTextStyle";
import type { ModelPreference } from "@/lib/translation/modelPreference";
import type { GlossaryEntry } from "@/lib/translation/glossary";
import type { PronounRelation } from "@/lib/translation/pronounMatrix";
import { createPageRunnerReviewHelpers } from "@/lib/translation/pageRunnerReview";
import { runBubbleCropPack } from "@/lib/translation/pageRunnerCropPack";
import { runSlicedPageTranslation } from "@/lib/translation/pageRunnerSlicing";
import { retryZeroBubbleEnhancedImage } from "@/lib/translation/pageRunnerEnhancedRetry";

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
      const priorContext = collectPreviousPagesContext(
        pagesRef.current,
        pageIndex,
        (url) => bubbleCacheRef.current.get(url),
      );
      const { backgroundUrl, textScope } = preparedPage;
      if (preparedPage.sourceFingerprint) preparedSourceFingerprintsRef.current.set(pageUrl,preparedPage.sourceFingerprint);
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
        ).filter(b =>
          withinTranslationScope(b.box, textScope) || outsideProtectedAreas(b.box, textScope));
        const completeness = await recoverDetectedOmissions(allBubbles);
        console.info("[Translation Coverage]", {page:pageIndex+1, detected:textScope?.allowed.length ?? null,
          retained:allBubbles.length, recovered:completeness.bubbles.length-allBubbles.length, missing:completeness.missing.length});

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

        const reviewedBubbles = await reviewPage(outcome.bubbles);
        const styledBubbles = preserveManualStyleProfiles(
          reviewedBubbles,
          bubbleCacheRef.current.get(pageUrl) ?? [],
        );
        const coloredBubbles = await enrichBubblesWithColorProfiles(
          styledBubbles,
          recognitionUrl,
        );
        if (!await sizeNewTranslatedBubbles(coloredBubbles.filter(bubble => !bubble.isManual), pageUrl, signal)) return false;
        await renderAndCacheTranslation(
          coloredBubbles,
          backgroundUrl,
          pageUrl,
          pageIndex,
          jobTargetIdentity,
        );
        bubbleCacheRef.current.set(pageUrl, coloredBubbles);
        installReviewRetry();
        autoLearnCandidates(coloredBubbles);
        pageTargetCacheRef.current.set(pageUrl, jobTargetIdentity);
        completedPagesRef.current.add(pageUrl);
        markPageDirty(pageUrl, false);
        void runResidueCleanup(pageUrl, coloredBubbles);

        if (activePageRef.current === pageUrl) {
          const scriptWarning = unresolvedScriptWarning(coloredBubbles);
          setTranslationResult(scriptWarning ?? (completeness.missing.length > 0
            ? `⚠️ ยังขาดคำแปล ${completeness.missing.length} จุด กรุณาตรวจหน้านี้ก่อนส่งออก`
            : coloredBubbles.some(needsQualityReview)
              ? "⚠️ แปลสำเร็จ แต่มีคำแปลที่ต้องตรวจ เปิดแก้ไขข้อความเพื่อเทียบต้นฉบับและดูคำแนะนำ"
              : `✅ แปลสำเร็จ!${fullPageUsed ? " (ทั้งหน้า — ไม่ต้องซอย)" : ` (ได้ ${successCount}/6 ส่วน)`}`));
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
      // Ladder Phase 2: one crop-pack request (low-res page thumbnail as
      // context + one tight crop per pre-detected text region from the
      // cleaning pipeline). Tried when the whole-page attempt is
      // safety-blocked on every model, before escalating to slicing.
      // Returns a response payload shaped like a normal translation
      // response (boxes already remapped to page coordinates), or null
      // when the rung is not viable for this page.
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
            allowPreview: allowPreviewModels, glossary: glossaryRef.current, pronounMatrix: pronounMatrixRef.current,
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
              console.log(
                `[Auto-Ladder] Page ${pageIndex + 1} safety-blocked on whole-page attempt. Recovered via bubble crop pack.`,
              );
              if (activePageRef.current === pageUrl) {
                setTranslationResult(
                  "🛡️ ติดระบบคัดกรองเนื้อหา — แปลสำเร็จด้วยชุดภาพตัดบับเบิล (Crop Pack)...",
                );
              }
              data = cropData;
            } else {
              console.log(
                `[Auto-Ladder] Page ${pageIndex + 1} safety-blocked on whole-page attempt. Escalating to Adaptive Slicing...`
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
      // Gemini sometimes returns a valid JSON object that omits "bubbles"
      // (e.g. an explanatory reply or an empty-scan response). Treat that as
      // "no text found" instead of a hard failure so the page can fall
      // through to clean-only / auto-retry handling below.
      if (!parsed || typeof parsed !== "object") {
        throw new Error("Translation response malformed: invalid JSON.");
      }
      if (!Array.isArray(parsed.bubbles)) {
        parsed = { ...parsed, bubbles: [] as TranslatedBubble[] };
      }
      const typedParsed = parsed as { bubbles?: TranslatedBubble[] } & Record<string, unknown>;
      const normalized = normalizeTargetTranslationPayload(typedParsed, targetLang);
      let pageBubbles: TranslatedBubble[] = normalized.bubbles ?? [];
      // Foreign-script leakage is repaired per point by the single bounded
      // repair round inside reviewPage below. A whole-image retry here would
      // stack a second automatic correction pass on top of point repair, so
      // only the genuinely distinct 0-bubble recognition failure retries the
      // enhanced image.
      if (
        pageBubbles.length === 0
        && !isAutoRetry
        && !nsfwBypassMode
        && !forceNsfwBypass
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
        (b) => isSfxBubble(b) || withinTranslationScope(b.box, textScope) ||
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
        // Preserve manual style overrides from the previous generation — the
        // optimistic cache write would otherwise clobber them before the final
        // render's own preservation runs.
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
        )
          .catch(() => {
            // Non-blocking optimistic preview: final renderAndCacheTranslation handles full delivery
          });
      }

      const completeness = await recoverDetectedOmissions(filteredParsed);
      console.info("[Translation Coverage]", {page:pageIndex+1, detected:textScope?.allowed.length ?? null,
        received:pageBubbles.length, retained:filteredParsed.length, recovered:completeness.bubbles.length-filteredParsed.length,
        missing:completeness.missing.length});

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

      const reviewedBubbles = await reviewPage(outcome.bubbles);
      const styledBubbles = preserveManualStyleProfiles(
        reviewedBubbles,
        bubbleCacheRef.current.get(pageUrl) ?? [],
      );
      const coloredBubbles = await enrichBubblesWithColorProfiles(
        styledBubbles,
        recognitionUrl,
      );
      if (!await sizeNewTranslatedBubbles(coloredBubbles.filter(bubble => !bubble.isManual), pageUrl, signal)) return false;
      await renderAndCacheTranslation(
        coloredBubbles,
        backgroundUrl,
        pageUrl,
        pageIndex,
        jobTargetIdentity,
      );
      discardOptimisticResidue = false;
      bubbleCacheRef.current.set(pageUrl, coloredBubbles);
      installReviewRetry();
        autoLearnCandidates(coloredBubbles);
      pageTargetCacheRef.current.set(pageUrl, jobTargetIdentity);
      completedPagesRef.current.add(pageUrl);
      markPageDirty(pageUrl, false);
      void runResidueCleanup(pageUrl, coloredBubbles);

      if (activePageRef.current === pageUrl) {
        const scriptWarning = unresolvedScriptWarning(coloredBubbles);
        if (scriptWarning) {
          setTranslationResult(scriptWarning);
        } else if (completeness.missing.length > 0) {
          setTranslationResult(`⚠️ ยังขาดคำแปล ${completeness.missing.length} จุด กรุณาตรวจหน้านี้ก่อนส่งออก`);
        } else if (coloredBubbles.some(needsQualityReview)) {
          setTranslationResult("⚠️ แปลสำเร็จ แต่มีคำแปลที่ต้องตรวจ เปิดแก้ไขข้อความเพื่อเทียบต้นฉบับและดูคำแนะนำ");
        } else if (responseMeta) {
          const elapsedSeconds = Math.max(0, responseMeta.elapsedMs / 1000).toFixed(1);
          const stepLabel = responseMeta.ladderStep || (forceNsfwBypass ? "slice" : "full");
          const tokensText = responseMeta.usageMetadata?.totalTokenCount
            ? ` · ${responseMeta.usageMetadata.totalTokenCount.toLocaleString()} tokens`
            : "";
          const fallbackText = responseMeta.fallbackCount > 0
            ? ` · fallback ${responseMeta.fallbackCount} ครั้ง`
            : "";
          setTranslationResult(
            `✅ แปลล่าสุด: ${stepLabel} · ${responseMeta.model}${tokensText} · ${elapsedSeconds} วิ${fallbackText}`,
          );
        } else {
          setTranslationResult("✅ แปลสำเร็จ! ข้อความถูกวาดทับลงบนภาพแล้ว");
        }
        setShowTranslate(false);
      }

      logInfo(
        "translate",
        `แปลหน้า ${pageIndex + 1} สำเร็จ (${responseMeta?.model || "unknown"}, ladder=${responseMeta?.ladderStep || (forceNsfwBypass ? "slice" : "full")}${responseMeta?.usageMetadata ? `, tokens=${responseMeta.usageMetadata.totalTokenCount}` : ""})`,
        {
          page: pageIndex + 1,
          model: responseMeta?.model,
          ladderStep: responseMeta?.ladderStep || (forceNsfwBypass ? "slice" : "full"),
          usageMetadata: responseMeta?.usageMetadata,
          elapsedMs: responseMeta?.elapsedMs,
        },
      );

      setPageTranslationSuccesses((prev) => ({
        ...prev,
        [pageUrl]: {
          status: "translated",
          model: responseMeta?.model,
          ladderStep:
            responseMeta?.ladderStep || (forceNsfwBypass ? "slice" : "full"),
          cropOutcome: lastCropOutcomeRef.current,
          totalTokens: responseMeta?.usageMetadata?.totalTokenCount,
          elapsedMs: responseMeta?.elapsedMs,
          at: Date.now(),
        },
      }));
      clearPageTranslationFailure(pageUrl);
    if (!forceNsfwBypass) {
      lastCropOutcomeRef.current = undefined;
    }
      return true;
    } catch (error: unknown) {
      // Only aborts this app initiated on purpose (user cancel, unmount,
      // quota stop, batch teardown) stay silent. A bare AbortError from
      // the request layer is an unexpected interruption: record it as a
      // page failure so the UI can show what happened (checklist P0-5).
      const silentAbort = isSilentAbortError(error, signal);
      if (!silentAbort) {
        const classified = classifyTranslationError(error);
        const failure: PageTranslationFailure = {
          status: "failed",
          code: classified.code,
          message:
            classified.description ||
            (error instanceof Error ? error.message : String(error)),
          at: Date.now(),
          cropOutcome: lastCropOutcomeRef.current,
        };
        setPageTranslationFailures((prev) => ({
          ...prev,
          [pageUrl]: failure,
        }));
        setPageTranslationSuccesses((prev) => {
          if (!prev[pageUrl]) return prev;
          const next = { ...prev };
          delete next[pageUrl];
          return next;
        });
        logError(
          "translate",
          `แปลหน้า ${pageIndex + 1} ไม่สำเร็จ (${classified.code || "ERROR"}): ${failure.message}`,
          {
            page: pageIndex + 1,
            code: classified.code,
            cropOutcome: lastCropOutcomeRef.current,
          },
        );
      }
      if (
        activePageRef.current === pageUrl
        && !silentAbort
      ) {
        setTranslationResult("❌ Error: " + (error instanceof Error ? error.message : String(error)));
      }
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
