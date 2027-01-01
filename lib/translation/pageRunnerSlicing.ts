import type { UseTranslationPageRunnerOptions } from "@/lib/translation/pageRunnerTypes";
import {
  getTranslationRetryDelay,
  isUserCancelledError,
  readTranslationResponse,
  TranslationRequestError,
} from "@/lib/translation/requestError";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import { parseLLMJSON } from "@/lib/parseLLMJSON";
import { canvasToBase64Async } from "@/lib/translation/canvasEncode";
import { normalizeTargetTranslationPayload } from "@/lib/languagePolicy";
import { auditBubbleWithPersona } from "@/lib/proofreading/personaGuard";
import { runAdaptiveSlicing, type SliceTranslator } from "@/lib/translation/adaptiveSlicing";
import {
  isWebtoonStrip,
  planWebtoonChunking,
  remapChunkBubbleToGlobal,
  deduplicateGlobalBubbles,
  type GlobalBubbleRecord,
} from "@/lib/webtoon";
import { waitForImageReady } from "@/lib/translation/runtimeHelpers";

export interface PageRunnerSlicingOptions {
  activePageRef: UseTranslationPageRunnerOptions["activePageRef"];
  actualMimeType: string;
  allowPreviewModels: UseTranslationPageRunnerOptions["allowPreviewModels"];
  base64: string;
  glossaryRef: UseTranslationPageRunnerOptions["glossaryRef"];
  modelPreference: UseTranslationPageRunnerOptions["modelPreference"];
  pageUrl: string;
  priorContext: string;
  pronounMatrixRef: UseTranslationPageRunnerOptions["pronounMatrixRef"];
  recognitionUrl: string;
  setTranslationResult: UseTranslationPageRunnerOptions["setTranslationResult"];
  sfxModeRef: UseTranslationPageRunnerOptions["sfxModeRef"];
  signal?: AbortSignal;
  skipFullPagePrePass: boolean;
  sourceLang: UseTranslationPageRunnerOptions["sourceLang"];
  targetLang: string;
  userApiKey: UseTranslationPageRunnerOptions["userApiKey"];
}

export interface PageRunnerSlicingResult {
  allBubbles: TranslatedBubble[];
  fullPageUsed: boolean;
  successCount: number;
  totalSlices?: number;
}

export async function runSlicedPageTranslation({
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
}: PageRunnerSlicingOptions): Promise<PageRunnerSlicingResult> {
  let allBubbles: TranslatedBubble[] = [];
  let successCount = 0;
  let totalSlices: number | undefined;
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
          allowPreview: allowPreviewModels,
          glossary: glossaryRef.current,
          pronounMatrix: pronounMatrixRef.current,
          policy: { sfx: sfxModeRef.current },
          context: priorContext || undefined,
        }),
        signal,
      });
      const fullData = await readTranslationResponse<{ text: string }>(fullRes);
      const fullParsed = (fullData.text ? parseLLMJSON(fullData.text) : null) as
        | { bubbles?: TranslatedBubble[] }
        | null;
      const fullBubbles =
        fullParsed && Array.isArray(fullParsed.bubbles)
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
          totalSlices = totalSoFar;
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

  return { allBubbles, fullPageUsed, successCount, ...(totalSlices ? { totalSlices } : {}) };
}
