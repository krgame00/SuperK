import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { outsideProtectedAreas, withinTranslationScope } from "@/lib/cleaning/textAuthorization";
import {
  getTranslationRetryDelay,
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
import {
  deduplicateOverlappingTranslations,
  excludeDeletedTranslations,
  findMissingTranslationRegions,
  recoverMissingTranslations,
} from "@/lib/translation/completeness";
import { reviewTranslatedBubbles, type ReviewFailure } from "@/lib/translation/qualityReviewClient";
import { showSupplementFailureToast } from "@/lib/notify/supplementFailureToast";
import { canvasToBase64Async } from "@/lib/translation/canvasEncode";
import { needsQualityReview } from "@/lib/translation/qualityReview";
import { inspectTargetText, normalizeTargetTranslationPayload, formatOffendingCharacters } from "@/lib/languagePolicy";
import { createPageTargetIdentity, type PageTargetIdentity } from "@/lib/translation/pageEligibility";
import { auditBubbleWithPersona } from "@/lib/proofreading/personaGuard";
import { runAdaptiveSlicing, type SliceTranslator } from "@/lib/translation/adaptiveSlicing";
import { planBubbleCrops, remapCropBubbleBox } from "@/lib/translation/bubbleCropPack";
import { classifyTranslationError } from "@/lib/translation/diagnostics";
import type { PageCleaningResult } from "./useCleaning";
import { collectPreviousPagesContext } from "@/lib/translation/crossPageContext";
import {
  isWebtoonStrip,
  planWebtoonChunking,
  remapChunkBubbleToGlobal,
  deduplicateGlobalBubbles,
  type GlobalBubbleRecord,
} from "@/lib/webtoon";
import { logError, logWarn, logInfo } from "@/lib/logger/clientLogger";
import type {
  PageTranslationFailure,
  PageTranslationSuccess,
  PreparedTranslationPage,
} from "@/lib/translation/types";
import {
  formatElapsedClock,
  waitForRetry,
  deduplicateBubbleSFX,
  waitForImageReady,
  enrichBubblesWithColorProfiles,
} from "@/lib/translation/runtimeHelpers";
import { compressImageForTranslation, readBlobAsBase64 } from "@/lib/translation/imageCompression";
import { preserveManualStyleProfiles } from "@/lib/colorMatching/resolveTextStyle";
import type { ModelPreference } from "@/lib/translation/modelPreference";
import type { GlossaryEntry } from "@/lib/translation/glossary";
import type { PronounRelation } from "@/lib/translation/pronounMatrix";

const RECOVERY_MAX_ATTEMPTS = 3;
const RECOVERY_SLOW_NOTICE_MS = 15_000;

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
  glossary: GlossaryEntry[];
  glossaryRef: MutableRefObject<GlossaryEntry[]>;
  lastCropOutcomeRef: MutableRefObject<string | undefined>;
  markPageDirty: (pageUrl: string, evictRenderCache?: boolean) => void;
  modelPreference: ModelPreference;
  nsfwBypassMode: boolean;
  pageTargetCacheRef: MutableRefObject<Map<string, PageTargetIdentity>>;
  pagesRef: MutableRefObject<string[]>;
  preparedSourceFingerprintsRef: MutableRefObject<Map<string, string>>;
  pronounMatrix: PronounRelation[];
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
  glossary,
  glossaryRef,
  lastCropOutcomeRef,
  markPageDirty,
  modelPreference,
  nsfwBypassMode,
  pageTargetCacheRef,
  pagesRef,
  preparedSourceFingerprintsRef,
  pronounMatrix,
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

      if (preparedPage.isLongStrip || nsfwBypassMode || forceNsfwBypass) {
        let allBubbles: TranslatedBubble[] = [];
        let successCount = 0;
        let validPayloadCount = 0;
        let fullPageUsed = false;
        // Token saver: one full-page attempt first if not already escalated via skipFullPagePrePass.
        // Only when it comes back empty (soft refusal / recognition miss) do we pay the slicing cost.
        if (!skipFullPagePrePass) {
          try {
            if (activePageRef.current === pageUrl) {
              setTranslationResult("กำลังแปลทั้งหน้าก่อน (ประหยัดโทเคน) — จะซอยเฉพาะเมื่อโมเดลปฏิเสธ…");
            }
            const fullRes = await fetch("/api/translate", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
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
            const fullData = await readTranslationResponse<{ text: string }>(fullRes);
            const fullParsed = (fullData.text ? parseLLMJSON(fullData.text) : null) as
              | { bubbles?: TranslatedBubble[] }
              | null;
            const fullBubbles = fullParsed && Array.isArray(fullParsed.bubbles)
              ? normalizeTargetTranslationPayload(fullParsed, targetLang).bubbles ?? []
              : [];
            if (fullBubbles.length > 0) {
              allBubbles = fullBubbles.filter((b) => b.box?.length === 4 && b.box.every(Number.isFinite));
              successCount = 1;
              validPayloadCount = 1;
              fullPageUsed = true;
            }
          } catch (err: unknown) {
            console.warn("Full-page pre-pass failed; falling back to NSFW slicing:", err);
            if (isUserCancelledError(err)) throw err;
          }
        }
        if (!fullPageUsed) {
        const imgEl = await waitForImageReady(recognitionUrl);
        const isLongStrip = isWebtoonStrip(imgEl.naturalWidth, imgEl.naturalHeight);

        if (isLongStrip) {
          const chunkPlan = planWebtoonChunking(imgEl.naturalWidth, imgEl.naturalHeight);
          const chunkSlices: { chunk: (typeof chunkPlan.chunks)[number]; base64: string }[] = [];

          for (const chunk of chunkPlan.chunks) {
            const canvas = document.createElement("canvas");
            canvas.width = chunk.width;
            canvas.height = chunk.height;
            const ctx = canvas.getContext("2d");
            if (!ctx) {
              throw new Error("Canvas 2D context is unavailable for Webtoon chunk slicing");
            }
            ctx.drawImage(imgEl, 0, chunk.sourceY, chunk.width, chunk.height, 0, 0, chunk.width, chunk.height);
            const chunkBase64 = await canvasToBase64Async(canvas, "image/jpeg", 0.95);
            canvas.width = 0;
            canvas.height = 0;
            chunkSlices.push({ chunk, base64: chunkBase64 });
          }

          setTranslationResult(`กำลังแปลเว็บตูนขนาดยาวทั้งหมด ${chunkSlices.length} ชิ้นส่วนพร้อมกัน...`);
          const chunkResults = await Promise.all(
            chunkSlices.map(async ({ chunk, base64: chunkBase64 }) => {
              try {
                const res = await fetch("/api/translate", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    imageBase64: chunkBase64,
                    mimeType: "image/jpeg",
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
                const data = await readTranslationResponse<{ text: string }>(res);

                let parsed = parseLLMJSON(data.text) as
                  | { bubbles?: TranslatedBubble[] }
                  | null;
                if (!parsed || !Array.isArray(parsed.bubbles)) {
                  throw new Error("Translation response malformed: bubbles array missing.");
                }
                parsed = normalizeTargetTranslationPayload(parsed, targetLang);
                const sliceBubbles =
                  pronounMatrixRef.current && pronounMatrixRef.current.length > 0 && Array.isArray(parsed.bubbles)
                    ? parsed.bubbles.map((b) => auditBubbleWithPersona(b, pronounMatrixRef.current).bubble)
                    : (parsed.bubbles ?? []);
                return { ok: true as const, chunk, sliceBubbles };
              } catch (err: unknown) {
                console.warn(`Webtoon chunk ${chunk.index} failed:`, err);
                return { ok: false as const, err };
              }
            }),
          );

          const rawGlobalBubbles: GlobalBubbleRecord[] = [];
          for (const result of chunkResults) {
            if (!result.ok) {
              const err = result.err;
              if (isUserCancelledError(err)) throw err;
              if (getTranslationRetryDelay(err) !== null) {
                throw err;
              }
              continue;
            }
            const { chunk, sliceBubbles } = result;
            for (const b of sliceBubbles) {
              const validBox: [number, number, number, number] =
                b.box && b.box.length === 4
                  ? [b.box[0], b.box[1], b.box[2], b.box[3]]
                  : [0, 0, 1000, 1000];
              const remapped = remapChunkBubbleToGlobal(
                { ...b, box: validBox, chunkIndex: chunk.index },
                chunk,
                imgEl.naturalWidth,
                imgEl.naturalHeight,
              );
              rawGlobalBubbles.push(remapped);
            }
            validPayloadCount++;
            successCount++;
          }

          if (validPayloadCount === 0) {
            throw new Error("Translation failed: no valid webtoon chunk responses.");
          }

          const dedupedGlobal = deduplicateGlobalBubbles(rawGlobalBubbles);
          for (const b of dedupedGlobal) {
            allBubbles.push(b as TranslatedBubble);
          }
        } else {
          // Adaptive Slicing (Ladder Plan Phase 3):
          // Begins with 2 horizontal slices (Level 1). Subdivides only slices that
          // encounter SAFETY_BLOCKED, errors, or empty bubbles down to Level 2 (columns).
          setTranslationResult("กำลังเริ่มแปลด้วย Adaptive Slicing...");
          const sliceTranslator: SliceTranslator = async (slice) => {
            const canvas = document.createElement("canvas");
            canvas.width = slice.sWidth;
            canvas.height = slice.sHeight;
            const ctx = canvas.getContext("2d");
            if (!ctx) {
              throw new Error("Canvas 2D context is unavailable for adaptive slicing");
            }
            ctx.drawImage(imgEl, slice.sx, slice.sy, slice.sWidth, slice.sHeight, 0, 0, slice.sWidth, slice.sHeight);
            const sliceBase64 = await canvasToBase64Async(canvas, "image/jpeg", 0.95);
            canvas.width = 0;
            canvas.height = 0;

            try {
              const res = await fetch("/api/translate", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  imageBase64: sliceBase64,
                  mimeType: "image/jpeg",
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
              const data = await readTranslationResponse<{ text: string }>(res);

              let parsed = parseLLMJSON(data.text) as
                | { bubbles?: TranslatedBubble[] }
                | null;
              if (!parsed || !Array.isArray(parsed.bubbles)) {
                throw new Error("Translation response malformed: bubbles array missing.");
              }
              parsed = normalizeTargetTranslationPayload(parsed, targetLang);
              const sliceBubbles =
                pronounMatrixRef.current && pronounMatrixRef.current.length > 0 && Array.isArray(parsed.bubbles)
                  ? parsed.bubbles.map((b) => auditBubbleWithPersona(b, pronounMatrixRef.current).bubble)
                  : (parsed.bubbles ?? []);

              validPayloadCount++;
              successCount++;
              return {
                ok: true,
                bubbles: sliceBubbles,
                isBlockedOrEmpty: sliceBubbles.length === 0,
              };
            } catch (err: unknown) {
              if (isUserCancelledError(err)) throw err;
              if (getTranslationRetryDelay(err) !== null) {
                throw err;
              }
              console.warn(`Adaptive slice ${slice.id} failed:`, err);
              return {
                ok: false,
                bubbles: [],
                isBlockedOrEmpty: true,
                error: err,
              };
            }
          };

          const adaptiveResult = await runAdaptiveSlicing({
            pageWidth: imgEl.naturalWidth || 1000,
            pageHeight: imgEl.naturalHeight || 1600,
            translator: sliceTranslator,
            onSliceStart: (slice, totalSoFar) => {
              setTranslationResult(`กำลังแปลชิ้นส่วน Adaptive Slicing (${slice.id}, รวม ${totalSoFar} ชิ้น)...`);
            },
          });

          if (adaptiveResult.successfulSlices.length === 0 && adaptiveResult.bubbles.length === 0) {
            throw new TranslationRequestError(
              "Translation failed: no valid NSFW slice responses.",
              400,
              "SAFETY_BLOCKED",
            );
          }

          for (const b of adaptiveResult.bubbles) {
            allBubbles.push(b);
          }
        }
        }

        allBubbles = applySfxPolicyToBubbles(
          deduplicateOverlappingTranslations(deduplicateBubbleSFX(allBubbles, 3)),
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
      const attemptBubbleCropPack = async (): Promise<{
        text: string;
        meta?: TranslationObservabilityMeta;
      } | null> => {
        try {
          const cleaningResult =
            cleaningResultsByPageRef.current?.get(pageUrl) ??
            (pagesRef.current?.[pageIndex]
              ? cleaningResultsByPageRef.current?.get(pagesRef.current[pageIndex])
              : undefined);
          const regions = cleaningResult?.regions ?? [];
          if (regions.length === 0) {
            logWarn(
              "translate",
              `แปลหน้า ${pageIndex + 1}: ข้าม Bubble Crop Pack (ไม่มี text regions ในผลคลีน)`,
              {
                page: pageIndex + 1,
                pageUrl,
                reason: "crop:skipped-no-regions",
              },
            );
            lastCropOutcomeRef.current = "crop:skipped-no-regions";
            return null;
          }
          const imgEl = await waitForImageReady(preparedPage.recognitionUrl, 2000);
          const pageW = imgEl.naturalWidth;
          const pageH = imgEl.naturalHeight;
          if (!pageW || !pageH) {
            logWarn(
              "translate",
              `แปลหน้า ${pageIndex + 1}: ข้าม Bubble Crop Pack (ขนาดภาพไม่ถูกต้อง)`,
              {
                page: pageIndex + 1,
                pageUrl,
                reason: "crop:skipped-no-plan",
              },
            );
            lastCropOutcomeRef.current = "crop:skipped-no-plan";
            return null;
          }
          // Region rects live in cleaning-source pixel space; rescale to
          // the recognition image if its dimensions differ.
          const scaleX = cleaningResult?.width ? pageW / cleaningResult.width : 1;
          const scaleY = cleaningResult?.height ? pageH / cleaningResult.height : 1;
          const rects = regions.map((r) => ({
            x: r.rect.x * scaleX,
            y: r.rect.y * scaleY,
            width: r.rect.width * scaleX,
            height: r.rect.height * scaleY,
          }));
          const plan = planBubbleCrops(rects, pageW, pageH);
          if (!plan) {
            logWarn(
              "translate",
              `แปลหน้า ${pageIndex + 1}: ข้าม Bubble Crop Pack (planBubbleCrops คืนค่า null)`,
              {
                page: pageIndex + 1,
                pageUrl,
                reason: "crop:skipped-no-plan",
                regionsCount: regions.length,
              },
            );
            lastCropOutcomeRef.current = "crop:skipped-no-plan";
            return null;
          }
          const renderCrop = (
            rect: { x: number; y: number; width: number; height: number },
            maxDim?: number,
          ): string => {
            const scale = maxDim
              ? Math.min(1, maxDim / Math.max(rect.width, rect.height))
              : 1;
            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.round(rect.width * scale));
            canvas.height = Math.max(1, Math.round(rect.height * scale));
            const ctx = canvas.getContext("2d");
            if (!ctx) throw new Error("Canvas 2D context is unavailable for crop pack");
            ctx.drawImage(
              imgEl,
              rect.x,
              rect.y,
              rect.width,
              rect.height,
              0,
              0,
              canvas.width,
              canvas.height,
            );
            const data = canvas.toDataURL("image/jpeg", 0.9).split(",")[1];
            canvas.width = 0;
            canvas.height = 0;
            return data;
          };
          const crops = plan.crops.map((c) => ({ base64: renderCrop(c.rect) }));

          const executeCropRequest = async (omitContextThumbnail: boolean) => {
            const thumbnailBase64 = omitContextThumbnail
              ? undefined
              : renderCrop({ x: 0, y: 0, width: pageW, height: pageH }, 640);
            const cropRes = await fetch("/api/translate", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                ...(wantsProgress ? { Accept: "application/x-ndjson" } : {}),
              },
              body: JSON.stringify({
                imageBase64: thumbnailBase64,
                mimeType: "image/jpeg",
                targetLang,
                sourceLang,
                modelPreference,
                apiKey: userApiKey,
                allowPreview: allowPreviewModels,
                glossary: glossaryRef.current,
                pronounMatrix: pronounMatrixRef.current,
                policy: { sfx: sfxModeRef.current },
                context: priorContext || undefined,
                cropPack: { crops, omitContextThumbnail },
              }),
              signal,
            });
            return await readTranslationResponse<{
              text: string;
              meta?: TranslationObservabilityMeta;
            }>(cropRes, wantsProgress ? reportModelSwitch : undefined);
          };

          let cropData: { text: string; meta?: TranslationObservabilityMeta } | null = null;
          let omittedContext = false;
          try {
            cropData = await executeCropRequest(false);
          } catch (firstErr) {
            const isSafety =
              (firstErr instanceof TranslationRequestError && firstErr.code === "SAFETY_BLOCKED") ||
              classifyTranslationError(firstErr).code === "SAFETY_BLOCKED";
            if (isSafety) {
              logWarn(
                "translate",
                `แปลหน้า ${pageIndex + 1}: Crop Pack ติดคัดกรอง (SAFETY_BLOCKED) มีแนวโน้มเกิดจากภาพบริบททั้งหน้า — กำลังลองใหม่แบบตัด context thumbnail ออก...`,
                { page: pageIndex + 1, pageUrl },
              );
              try {
                cropData = await executeCropRequest(true);
                omittedContext = true;
              } catch (secondErr) {
                const classified = classifyTranslationError(secondErr);
                const code =
                  (secondErr instanceof TranslationRequestError &&
                  secondErr.code &&
                  secondErr.code !== "bad_request"
                    ? secondErr.code
                    : classified.code) || "UNKNOWN";
                const outcome = `crop:request-failed:${code}`;
                logWarn("translate", `แปลหน้า ${pageIndex + 1}: Crop Pack ล้มเหลว (${outcome})`, {
                  page: pageIndex + 1,
                  pageUrl,
                  reason: outcome,
                  error: secondErr instanceof Error ? secondErr.message : String(secondErr),
                });
                lastCropOutcomeRef.current = outcome;
                return null;
              }
            } else {
              const classified = classifyTranslationError(firstErr);
              const code =
                (firstErr instanceof TranslationRequestError &&
                firstErr.code &&
                firstErr.code !== "bad_request"
                  ? firstErr.code
                  : classified.code) || "UNKNOWN";
              const outcome = `crop:request-failed:${code}`;
              logWarn("translate", `แปลหน้า ${pageIndex + 1}: Crop Pack ล้มเหลว (${outcome})`, {
                page: pageIndex + 1,
                pageUrl,
                reason: outcome,
                error: firstErr instanceof Error ? firstErr.message : String(firstErr),
              });
              lastCropOutcomeRef.current = outcome;
              return null;
            }
          }

          if (!cropData) return null;
          const cropParsed = (cropData.text ? parseLLMJSON(cropData.text) : cropData) as
            | { bubbles?: unknown[] }
            | null;
          if (!cropParsed || !Array.isArray(cropParsed.bubbles)) {
            const outcome = "crop:invalid-response";
            logWarn("translate", `แปลหน้า ${pageIndex + 1}: Crop Pack ตอบกลับไม่ถูกต้อง (${outcome})`, {
              page: pageIndex + 1,
              pageUrl,
              reason: outcome,
            });
            lastCropOutcomeRef.current = outcome;
            return null;
          }
          const remapped: Record<string, unknown>[] = [];
          for (const raw of cropParsed.bubbles) {
            if (!raw || typeof raw !== "object") continue;
            const bubble = raw as Record<string, unknown>;
            const cropIndex = typeof bubble.crop === "number" ? bubble.crop : NaN;
            const item = plan.crops.find((c) => c.index === cropIndex);
            if (!item || !Array.isArray(bubble.box) || bubble.box.length !== 4) continue;
            const rest: Record<string, unknown> = { ...bubble };
            delete rest.crop;
            remapped.push({
              ...rest,
              box: remapCropBubbleBox(
                bubble.box as number[],
                item.rect,
                pageW,
                pageH,
              ),
            });
          }
          if (remapped.length === 0) {
            const outcome = "crop:invalid-response";
            logWarn("translate", `แปลหน้า ${pageIndex + 1}: Crop Pack ไม่มีบับเบิลที่ remap ได้ (${outcome})`, {
              page: pageIndex + 1,
              pageUrl,
              reason: outcome,
            });
            lastCropOutcomeRef.current = outcome;
            return null;
          }
          logInfo(
            "translate",
            `แปลหน้า ${pageIndex + 1}: กู้คืนสำเร็จด้วย Bubble Crop Pack (crop:recovered)`,
            {
              page: pageIndex + 1,
              pageUrl,
              reason: "crop:recovered",
              bubbleCount: remapped.length,
              omittedContext,
            },
          );
          lastCropOutcomeRef.current = "crop:recovered";
          return {
            text: JSON.stringify({ bubbles: remapped }),
            meta: cropData.meta,
          };
        } catch (unhandledErr) {
          const outcome = "crop:invalid-response";
          logWarn("translate", `แปลหน้า ${pageIndex + 1}: Crop Pack ขัดข้อง (${outcome})`, {
            page: pageIndex + 1,
            pageUrl,
            reason: outcome,
            error: unhandledErr instanceof Error ? unhandledErr.message : String(unhandledErr),
          });
          lastCropOutcomeRef.current = outcome;
          return null;
        }
      };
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
        console.log(`[Auto-Retry] 0 bubbles found for page ${pageIndex + 1}. Retrying with enhanced single image...`);
        if (activePageRef.current === pageUrl) {
          setTranslationResult(
            "⏳ ไม่พบข้อความ! กำลังปรับความคมชัดภาพและ Auto-Retry...",
          );
        }

        const imgEl = await waitForImageReady(recognitionUrl);
        const canvas = document.createElement("canvas");
        canvas.width = imgEl.naturalWidth;
        canvas.height = imgEl.naturalHeight;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          throw new Error("Translation failed: enhanced image canvas unavailable.");
        }
        ctx.filter = "contrast(1.35) brightness(1.05)";
        ctx.drawImage(imgEl, 0, 0);
        let enhancedBase64 = "";
        let enhancedMime = "image/jpeg";
        if (typeof navigator === "undefined" || !navigator.userAgent.includes("jsdom")) {
          const enhancedBlob = await new Promise<Blob | null>((resolve) => {
            const timeout = setTimeout(() => resolve(null), 500);
            try {
              canvas.toBlob((b) => {
                clearTimeout(timeout);
                resolve(b);
              }, "image/webp", 0.85);
            } catch {
              clearTimeout(timeout);
              resolve(null);
            }
          });
          if (enhancedBlob && enhancedBlob.type === "image/webp" && enhancedBlob.size > 0) {
            enhancedBase64 = await readBlobAsBase64(enhancedBlob);
            enhancedMime = "image/webp";
          }
        }
        if (!enhancedBase64) {
          enhancedBase64 = await canvasToBase64Async(canvas, "image/jpeg", 0.95);
          enhancedMime = "image/jpeg";
        }
        canvas.width = 0;
        canvas.height = 0;
        if (!enhancedBase64) {
          throw new Error("Translation failed: enhanced image encoding failed.");
        }

        const retryRes = await fetch("/api/translate", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(wantsProgress ? { Accept: "application/x-ndjson" } : {}),
          },
          body: JSON.stringify({
            imageBase64: enhancedBase64,
            mimeType: enhancedMime,
            targetLang,
            sourceLang,
            modelPreference,
            apiKey: userApiKey,
            allowPreview: allowPreviewModels, isRetry: true, glossary: glossaryRef.current, pronounMatrix: pronounMatrixRef.current,
            policy: { sfx: sfxModeRef.current },
            context: priorContext || undefined,
          }),
          signal,
        });
        const retryData =
          await readTranslationResponse<{
            text: string;
            meta?: TranslationObservabilityMeta;
          }>(retryRes, wantsProgress ? reportModelSwitch : undefined);
        responseMeta = retryData.meta;
        const retryParsed = (retryData.text
          ? parseLLMJSON(retryData.text)
          : retryData) as { bubbles?: unknown[] } | null;
        if (!retryParsed || !Array.isArray(retryParsed.bubbles)) {
          throw new Error("Translation retry response malformed: bubbles array missing.");
        }
        const retryNormalized = normalizeTargetTranslationPayload(
          retryParsed as { bubbles?: unknown[] } & Record<string, unknown>,
          targetLang,
        );
        const retryBubbles: TranslatedBubble[] =
          (retryNormalized as { bubbles?: TranslatedBubble[] }).bubbles ?? [];
        // The retry replaced the first response only when the first pass had
        // nothing to keep (0 bubbles); contamination is handled per point by
        // the bounded repair round, not by swapping whole-image passes.
        if (pageBubbles.length === 0) {
          parsed = retryNormalized;
          pageBubbles = retryBubbles;
        }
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
          // eslint-disable-next-line react-hooks/purity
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
