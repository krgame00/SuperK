import type { UseTranslationPageRunnerOptions } from "@/lib/translation/pageRunnerTypes";
import { readTranslationResponse, TranslationRequestError, type TranslationObservabilityMeta } from "@/lib/translation/requestError";
import { parseLLMJSON } from "@/lib/parseLLMJSON";
import { planBubbleCrops, remapCropBubbleBox } from "@/lib/translation/bubbleCropPack";
import { classifyTranslationError } from "@/lib/translation/diagnostics";
import { logWarn, logInfo } from "@/lib/logger/clientLogger";
import { waitForImageReady } from "@/lib/translation/runtimeHelpers";

export interface PageRunnerCropPackOptions {
  allowPreviewModels: UseTranslationPageRunnerOptions["allowPreviewModels"];
  cleaningResultsByPageRef: UseTranslationPageRunnerOptions["cleaningResultsByPageRef"];
  glossaryRef: UseTranslationPageRunnerOptions["glossaryRef"];
  lastCropOutcomeRef: UseTranslationPageRunnerOptions["lastCropOutcomeRef"];
  modelPreference: UseTranslationPageRunnerOptions["modelPreference"];
  pageIndex: number;
  pageUrl: string;
  pagesRef: UseTranslationPageRunnerOptions["pagesRef"];
  pronounMatrixRef: UseTranslationPageRunnerOptions["pronounMatrixRef"];
  priorContext: string;
  recognitionUrl: string;
  reportModelSwitch: (event: { model: string; fallbackCount: number }) => void;
  sfxModeRef: UseTranslationPageRunnerOptions["sfxModeRef"];
  signal?: AbortSignal;
  sourceLang: UseTranslationPageRunnerOptions["sourceLang"];
  targetLang: string;
  userApiKey: UseTranslationPageRunnerOptions["userApiKey"];
  wantsProgress: boolean;
}

export async function runBubbleCropPack({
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
}: PageRunnerCropPackOptions): Promise<{
  text: string;
  meta?: TranslationObservabilityMeta;
} | null> {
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
          const imgEl = await waitForImageReady(recognitionUrl, 2000);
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
}
