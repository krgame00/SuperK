import type { UseTranslationPageRunnerOptions } from "@/lib/translation/pageRunnerTypes";
import { getTranslationRetryDelay, isUserCancelledError, readTranslationResponse } from "@/lib/translation/requestError";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import { parseLLMJSON } from "@/lib/parseLLMJSON";
import { excludeDeletedTranslations, findMissingTranslationRegions, recoverMissingTranslations } from "@/lib/translation/completeness";
import { reviewTranslatedBubbles, type ReviewFailure } from "@/lib/translation/qualityReviewClient";
import { showSupplementFailureToast } from "@/lib/notify/supplementFailureToast";
import { canvasToBase64Async } from "@/lib/translation/canvasEncode";
import { needsQualityReview } from "@/lib/translation/qualityReview";
import { inspectTargetText, normalizeTargetTranslationPayload, formatOffendingCharacters } from "@/lib/languagePolicy";
import type { PageTargetIdentity } from "@/lib/translation/pageEligibility";
import type { PreparedTranslationPage } from "@/lib/translation/types";
import { formatElapsedClock, waitForRetry, waitForImageReady } from "@/lib/translation/runtimeHelpers";
import { preserveManualStyleProfiles } from "@/lib/colorMatching/resolveTextStyle";

const RECOVERY_MAX_ATTEMPTS = 3;
const RECOVERY_SLOW_NOTICE_MS = 15_000;

export interface PageRunnerReviewOptions {
  activePageRef: UseTranslationPageRunnerOptions["activePageRef"];
  allowPreviewModels: UseTranslationPageRunnerOptions["allowPreviewModels"];
  backgroundUrl: string;
  bubbleCacheRef: UseTranslationPageRunnerOptions["bubbleCacheRef"];
  getPageSourceRevision: UseTranslationPageRunnerOptions["getPageSourceRevision"];
  getManualBubblesForPage: UseTranslationPageRunnerOptions["getManualBubblesForPage"];
  glossaryRef: UseTranslationPageRunnerOptions["glossaryRef"];
  jobTargetIdentity: PageTargetIdentity;
  markPageDirty: UseTranslationPageRunnerOptions["markPageDirty"];
  modelPreference: UseTranslationPageRunnerOptions["modelPreference"];
  pageIndex: number;
  pageUrl: string;
  pronounMatrixRef: UseTranslationPageRunnerOptions["pronounMatrixRef"];
  priorContext: string;
  recognitionUrl: string;
  renderAndCacheTranslation: UseTranslationPageRunnerOptions["renderAndCacheTranslation"];
  setTranslationResult: UseTranslationPageRunnerOptions["setTranslationResult"];
  sfxModeRef: UseTranslationPageRunnerOptions["sfxModeRef"];
  signal?: AbortSignal;
  sourceLang: UseTranslationPageRunnerOptions["sourceLang"];
  targetLang: string;
  textScope: PreparedTranslationPage["textScope"];
  userApiKey: UseTranslationPageRunnerOptions["userApiKey"];
}

export function createPageRunnerReviewHelpers({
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
}: PageRunnerReviewOptions) {
      let rerunReview: (() => Promise<void>) | null = null;
      const reportReviewFailure = (failure: ReviewFailure) => {
        if (activePageRef.current !== pageUrl) return;
        const chunkNote = failure.chunkCount > 1
          ? ` · ชิ้นที่ ${failure.chunkIndex}/${failure.chunkCount}`
          : "";
        void showSupplementFailureToast({
          id: "quality-review",
          title: failure.scope === "repair" ? "ซ่อมคำแปลที่ปนภาษาอื่นไม่สำเร็จ" : "ตรวจคำแปลไม่สำเร็จ",
          detail: `${failure.message}${chunkNote} · ใช้ผลแปลปกติ`,
          // Resolved lazily: the retry is installed only after the page renders.
          onRetry: () => {
            if (rerunReview) {
              void rerunReview();
              return;
            }
            setTranslationResult("⚠️ ยังไม่มีผลแปลให้ตรวจซ้ำ กรุณาแปลหน้านี้ใหม่");
          },
        });
      };
      const reviewPage = async (bubbles: TranslatedBubble[]) => {
        if (activePageRef.current === pageUrl && bubbles.some(b => !b.isManual && !b.deleted)) {
          setTranslationResult("กำลังตรวจความหมายและสำนวนคำแปล…");
        }
        return reviewTranslatedBubbles(bubbles,{targetLang,apiKey:userApiKey,modelPreference,
          allowPreview:allowPreviewModels,glossary:glossaryRef.current,signal,
          sourceRevision:getPageSourceRevision(pageUrl),repairContamination:true,
          onFailure:reportReviewFailure});
      };
      const unresolvedScriptWarning = (bubbles: TranslatedBubble[]) => {
        const points = bubbles.flatMap((bubble,index) => {
          if (bubble.deleted) return [];
          const foreign = inspectTargetText(bubble.t || bubble.translated || "", targetLang).offendingCharacters;
          return foreign.length ? [`#${index+1}: ${formatOffendingCharacters(foreign)}`] : [];
        });
        return points.length ? `⚠️ ยังมีตัวอักษรภาษาอื่นปน ${points.length} จุด (${points.slice(0,5).join(" · ")}) เปิดแก้ไขข้อความเพื่อเทียบต้นฉบับ` : null;
      };

      const recoverDetectedOmissions = async (initial: TranslatedBubble[]) => {
        const manual = getManualBubblesForPage(pageUrl);
        initial = excludeDeletedTranslations(initial, manual);
        const seed = [...initial, ...manual];
        const missingTargets = findMissingTranslationRegions(seed, textScope);
        if (missingTargets.length === 0) return {bubbles:initial,missing:[] as number[][]};
        // recoverMissingTranslations caps the work at six targets; mirror the cap
        // so the progress label never promises more points than it will visit.
        const totalTargets = Math.min(missingTargets.length, 6);
        let targetIndex = 0;
        let original: HTMLImageElement | undefined;
        const reportRecovery = (message: string) => {
          if (activePageRef.current === pageUrl) setTranslationResult(message);
        };
        const isTestRuntime =
          typeof process !== "undefined" && process.env?.NODE_ENV === "test";
        const recovered = await recoverMissingTranslations(seed, textScope, async target => {
          targetIndex += 1;
          const label = `จุด ${Math.min(targetIndex, totalTargets)}/${totalTargets}`;
          const startedAt = Date.now();
          const elapsed = () => formatElapsedClock(Date.now() - startedAt);
          original ??= await waitForImageReady(recognitionUrl);
          const width = original.naturalWidth;
          const height = original.naturalHeight;
          if (!(width > 0 && height > 0)) throw new Error("Cannot load original image for missing translation recovery.");
          const paddingX = Math.max(4, (target[3]-target[1])*width/1000*.125);
          const paddingY = Math.max(4, (target[2]-target[0])*height/1000*.125);
          const sx = Math.max(0, Math.round(target[1]*width/1000-paddingX));
          const sy = Math.max(0, Math.round(target[0]*height/1000-paddingY));
          const ex = Math.min(width, Math.round(target[3]*width/1000+paddingX));
          const ey = Math.min(height, Math.round(target[2]*height/1000+paddingY));
          const crop = document.createElement("canvas");
          crop.width = ex-sx; crop.height = ey-sy;
          const context = crop.getContext("2d");
          if (!context) throw new Error("Canvas unavailable for missing translation recovery.");
          context.drawImage(original, sx, sy, crop.width, crop.height, 0, 0, crop.width, crop.height);
          context.fillStyle = "white";
          for (const protectedBox of textScope?.excluded ?? []) {
            context.fillRect(protectedBox[1]*width/1000-sx, protectedBox[0]*height/1000-sy,
              (protectedBox[3]-protectedBox[1])*width/1000, (protectedBox[2]-protectedBox[0])*height/1000);
          }
          const cropW = crop.width;
          const cropH = crop.height;
          let cropBase64 = "";
          try {
            // JPEG 0.95 keeps the crop visually lossless for the retry prompt
            // while cutting the upload payload ~60% vs PNG.
            cropBase64 = await canvasToBase64Async(crop, "image/jpeg", 0.95);
          } finally {
            crop.width = 0;
            crop.height = 0;
          }
          // A single model call can sit for two minutes. Tick the elapsed clock
          // so the pill never looks frozen, and switch to the "still waiting"
          // wording at 15 s — long before the server's 120 s timeout.
          let isWaitingOnRetry = false;
          const slowTimer = isTestRuntime
            ? null
            : setInterval(() => {
                if (isWaitingOnRetry) return;
                const waitedMs = Date.now() - startedAt;
                reportRecovery(waitedMs >= RECOVERY_SLOW_NOTICE_MS
                  ? `⏳ โมเดลยังไม่ตอบ — กำลังลองใหม่… (${label} · ${formatElapsedClock(waitedMs)} · กดยกเลิกได้)`
                  : `กำลังตรวจและเติมคำแปลที่ตกหล่น… (${label} · ${formatElapsedClock(waitedMs)})`);
              }, 1_000);
          let lastError: unknown = new Error("Missing translation recovery failed.");
          try {
            for (let attempt = 1; attempt <= RECOVERY_MAX_ATTEMPTS; attempt++) {
              reportRecovery(`กำลังตรวจและเติมคำแปลที่ตกหล่น… (${label}${
                attempt > 1 ? ` · ลองครั้งที่ ${attempt}/${RECOVERY_MAX_ATTEMPTS}` : ""
              } · ${elapsed()})`);
              try {
                const response = await fetch("/api/translate", {
                  method:"POST", headers:{"Content-Type":"application/json"}, signal,
                  // isRetry: the full-page pass already missed this region, so the
                  // crop gets the high-precision retry prompt and model rotation.
                  body:JSON.stringify({imageBase64:cropBase64,mimeType:"image/jpeg",
                    targetLang,sourceLang,modelPreference,apiKey:userApiKey,allowPreview:allowPreviewModels,glossary:glossaryRef.current,pronounMatrix:pronounMatrixRef.current,isRetry:true,policy:{sfx:sfxModeRef.current},context:priorContext || undefined}),
                });
                const data = await readTranslationResponse<{text:string}>(response);
                const parsed = parseLLMJSON(data.text) as {bubbles?:TranslatedBubble[]} | null;
                if (!Array.isArray(parsed?.bubbles)) throw new Error("Missing translation recovery response malformed.");
                const candidates = normalizeTargetTranslationPayload(parsed!, targetLang).bubbles ?? [];
                return candidates.filter(b=>b.box?.length===4 && b.box.every(Number.isFinite)).map(b=>({...b,box:[
                  Math.round((sy+b.box![0]*cropH/1000)/height*1000),
                  Math.round((sx+b.box![1]*cropW/1000)/width*1000),
                  Math.round((sy+b.box![2]*cropH/1000)/height*1000),
                  Math.round((sx+b.box![3]*cropW/1000)/width*1000),
                ]}));
              } catch (error) {
                lastError = error;
                if (signal?.aborted || isUserCancelledError(error)) throw error;
                // Only retry failures the transport layer marks as transient.
                const delay = getTranslationRetryDelay(error, attempt - 1);
                if (attempt >= RECOVERY_MAX_ATTEMPTS || delay === null) throw error;
                reportRecovery(`⚠️ เติมคำแปลไม่สำเร็จ (${label}) — กำลังลองใหม่ครั้งที่ ${attempt + 1}/${RECOVERY_MAX_ATTEMPTS} · ${elapsed()}`);
                isWaitingOnRetry = true;
                await waitForRetry(Math.min(delay, 8_000), signal);
                isWaitingOnRetry = false;
              }
            }
            throw lastError;
          } finally {
            if (slowTimer) clearInterval(slowTimer);
          }
        }, signal);
        return {...recovered,bubbles:recovered.bubbles.filter(b=>!manual.includes(b))};
      };

      /**
       * The checker runs after the page is already rendered, so a failure must
       * not force a full re-translation. This retry re-runs only the review on
       * the cached bubbles and re-renders the overlay.
       */
      const installReviewRetry = () => {
        rerunReview = async () => {
          const cached = bubbleCacheRef.current.get(pageUrl);
          if (!cached || activePageRef.current !== pageUrl) return;
          try {
            setTranslationResult("กำลังตรวจคำแปลใหม่…");
            const reviewed = await reviewPage(cached);
            const styled = preserveManualStyleProfiles(reviewed, cached);
            await renderAndCacheTranslation(
              styled,
              backgroundUrl,
              pageUrl,
              pageIndex,
              jobTargetIdentity,
            );
            bubbleCacheRef.current.set(pageUrl, styled);
            markPageDirty(pageUrl, true);
            setTranslationResult(styled.some(needsQualityReview)
              ? "⚠️ ตรวจใหม่แล้ว แต่ยังมีคำแปลที่ต้องตรวจ"
              : "✅ ตรวจคำแปลใหม่แล้ว");
          } catch (error) {
            if (isUserCancelledError(error)) {
              setTranslationResult("⏹ ยกเลิกการตรวจคำแปลแล้ว");
              return;
            }
            setTranslationResult(
              `❌ ตรวจคำแปลใหม่ไม่สำเร็จ: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        };
      };

  return {
    reviewPage,
    unresolvedScriptWarning,
    recoverDetectedOmissions,
    installReviewRetry,
  };
}
