import type { CleaningRegion } from "./types";
import { buildResidueMask, type PromilleBox } from "./residueMask";
import { assertMatchingImageDimensions } from "@/lib/translationPipeline";
import {
  buildPreparedIdentity,
  fingerprintBlob,
  type PageCleaningResult,
} from "./cleaningHelpers";

async function readImageDataAtDimensions(
  blob: Blob | undefined,
  width: number,
  height: number,
  fillBlack = false,
): Promise<ImageData> {
  if (!blob) {
    const blank = new ImageData(new Uint8ClampedArray(width * height * 4), width, height);
    if (fillBlack) {
      for (let i = 3; i < blank.data.length; i += 4) blank.data[i] = 255;
    }
    return blank;
  }
  const bitmap = await createImageBitmap(blob);
  try {
    assertMatchingImageDimensions({ width, height }, { width: bitmap.width, height: bitmap.height });
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    try {
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Cannot read image data for local restore.");
      context.drawImage(bitmap, 0, 0);
      return context.getImageData(0, 0, width, height);
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  } finally {
    bitmap.close();
  }
}

async function encodeImageDataAsPngBlob(data: ImageData): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = data.width;
  canvas.height = data.height;
  try {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Cannot encode restored image.");
    context.putImageData(data, 0, 0);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("Cannot save restored image."))),
        "image/png",
      ),
    );
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Performs a local browser-side pixel restore of a protected region when the
 * Python cleaner endpoint is unavailable (404 / 503 / offline).
 */
export async function computeLocalProtectRegionResult(
  pageUrl: string,
  current: PageCleaningResult,
  region: CleaningRegion,
  mask: Blob,
): Promise<{ nextResult: PageCleaningResult; sourceBlob: Blob }> {
  if (!current.cleanBlob || current.width <= 0 || current.height <= 0) {
    throw new Error("Local cleaning assets are unavailable for restoring.");
  }
  const sourceResponse = await fetch(pageUrl, { cache: "no-store" });
  if (!sourceResponse.ok) {
    throw new Error("Original page image is unavailable for restoring.");
  }
  const sourceBlob = await sourceResponse.blob();
  const width = current.width;
  const height = current.height;

  const [sourceData, cleanData, submittedMaskData, eligibleData, reviewData, protectedData] =
    await Promise.all([
      readImageDataAtDimensions(sourceBlob, width, height),
      readImageDataAtDimensions(current.cleanBlob, width, height),
      readImageDataAtDimensions(mask, width, height),
      readImageDataAtDimensions(current.maskBlob, width, height, true),
      readImageDataAtDimensions(current.reviewMaskBlob, width, height, true),
      readImageDataAtDimensions(current.protectedMaskBlob, width, height, true),
    ]);

  const rect = region.rect;
  const yStart = Math.max(0, rect.y);
  const yEnd = Math.min(height, rect.y + rect.height);
  const xStart = Math.max(0, rect.x);
  const xEnd = Math.min(width, rect.x + rect.width);

  let selectedCount = 0;
  for (let y = yStart; y < yEnd; y++) {
    for (let x = xStart; x < xEnd; x++) {
      const offset = (y * width + x) * 4;
      if (submittedMaskData.data[offset] > 0 && submittedMaskData.data[offset + 3] > 0) {
        selectedCount++;
        cleanData.data[offset] = sourceData.data[offset];
        cleanData.data[offset + 1] = sourceData.data[offset + 1];
        cleanData.data[offset + 2] = sourceData.data[offset + 2];
        cleanData.data[offset + 3] = sourceData.data[offset + 3];

        eligibleData.data[offset] = 0;
        eligibleData.data[offset + 1] = 0;
        eligibleData.data[offset + 2] = 0;
        eligibleData.data[offset + 3] = 255;

        reviewData.data[offset] = 0;
        reviewData.data[offset + 1] = 0;
        reviewData.data[offset + 2] = 0;
        reviewData.data[offset + 3] = 255;

        protectedData.data[offset] = 255;
        protectedData.data[offset + 1] = 255;
        protectedData.data[offset + 2] = 255;
        protectedData.data[offset + 3] = 255;
      }
    }
  }

  if (selectedCount === 0) {
    throw new Error("authorized mask is empty");
  }

  let hasRemainingEligible = false;
  for (let y = yStart; y < yEnd && !hasRemainingEligible; y++) {
    for (let x = xStart; x < xEnd; x++) {
      const offset = (y * width + x) * 4;
      if (eligibleData.data[offset] > 16 && eligibleData.data[offset + 3] > 0) {
        hasRemainingEligible = true;
        break;
      }
    }
  }

  const partialRestore = current.cleaningMode === "all-text" && hasRemainingEligible;
  const updatedRegions = current.regions.map((item) =>
    item.id === region.id
      ? {
          ...item,
          status: partialRestore ? item.status : ("preserved" as const),
          textRole: partialRestore ? item.textRole : ("protected" as const),
          automaticAction: partialRestore ? item.automaticAction : ("preserve" as const),
          textConfirmed: partialRestore ? item.textConfirmed : false,
          maskApproved: false,
          approvalRevision: null,
          protectionReasons: partialRestore
            ? item.protectionReasons
            : (item.protectionReasons ?? []).filter((reason) => reason !== "low-confidence"),
          confidence: partialRestore ? item.confidence : Math.max(item.confidence ?? 0.95, 0.95),
        }
      : item,
  );
  const awaitingReview = updatedRegions.some(
    (item) => item.status === "needs_review" && item.automaticAction === "clean",
  );

  const nextCleanBlob = await encodeImageDataAsPngBlob(cleanData);
  const nextMaskBlob = await encodeImageDataAsPngBlob(eligibleData);
  const nextReviewBlob = await encodeImageDataAsPngBlob(reviewData);
  const nextProtectedBlob = await encodeImageDataAsPngBlob(protectedData);

  const maskFingerprint = await fingerprintBlob(nextMaskBlob);
  const nextCleanUrl = URL.createObjectURL(nextCleanBlob);
  const nextMaskUrl = URL.createObjectURL(nextMaskBlob);
  const nextReviewUrl = URL.createObjectURL(nextReviewBlob);
  const nextProtectedUrl = URL.createObjectURL(nextProtectedBlob);

  const nextResult: PageCleaningResult = {
    ...current,
    cleanAsset: nextCleanUrl,
    maskAsset: nextMaskUrl,
    reviewMaskAsset: nextReviewUrl,
    protectedMaskAsset: nextProtectedUrl,
    cleanUrl: nextCleanUrl,
    maskUrl: nextMaskUrl,
    reviewMaskUrl: nextReviewUrl,
    protectedMaskUrl: nextProtectedUrl,
    cleanBlob: nextCleanBlob,
    maskBlob: nextMaskBlob,
    reviewMaskBlob: nextReviewBlob,
    protectedMaskBlob: nextProtectedBlob,
    maskFingerprint,
    regions: updatedRegions,
    awaitingReview,
    preparedIdentity: current.sourceFingerprint
      ? buildPreparedIdentity(
          current.sourceFingerprint,
          maskFingerprint,
          current.pipelineVersion,
          updatedRegions,
          current.cleaningMode,
        )
      : undefined,
  };

  return { nextResult, sourceBlob };
}

/**
 * Builds an alpha PNG mask of residual glyph ink left inside translated-bubble
 * boxes by comparing the cleaned blob against the original page image.
 * Returns undefined when nothing meaningful was found or decoding fails.
 */
export async function buildResidueSweepMaskBlob(
  pageUrl: string,
  cleanBlob: Blob,
  boxes: ReadonlyArray<PromilleBox>,
): Promise<Blob | undefined> {
  let width = 0;
  let height = 0;
  let cleanLuma: Uint8ClampedArray;
  let sourceLuma: Uint8ClampedArray;
  try {
    const toLuma = async (blob: Blob): Promise<Uint8ClampedArray> => {
      const bitmap = await createImageBitmap(blob);
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("2d context unavailable");
      ctx.drawImage(bitmap, 0, 0);
      const size = { w: bitmap.width, h: bitmap.height };
      bitmap.close?.();
      const data = ctx.getImageData(0, 0, size.w, size.h).data;
      const luma = new Uint8ClampedArray(size.w * size.h);
      for (let i = 0; i < luma.length; i++) {
        luma[i] =
          (data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114) | 0;
      }
      return luma;
    };
    const sourceResponse = await fetch(pageUrl, { cache: "no-store" });
    if (!sourceResponse.ok) return undefined;
    sourceLuma = await toLuma(await sourceResponse.blob());
    // Dimensions come from the cleaned blob (same page geometry).
    const bitmap = await createImageBitmap(cleanBlob);
    width = bitmap.width;
    height = bitmap.height;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close?.();
    const data = ctx.getImageData(0, 0, width, height).data;
    cleanLuma = new Uint8ClampedArray(width * height);
    for (let i = 0; i < cleanLuma.length; i++) {
      cleanLuma[i] =
        (data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114) | 0;
    }
  } catch {
    return undefined;
  }

  const { mask, pixels } = buildResidueMask(cleanLuma, sourceLuma, width, height, boxes);
  if (pixels < 200) return undefined; // nothing meaningful to sweep

  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = width;
  maskCanvas.height = height;
  const maskCtx = maskCanvas.getContext("2d");
  if (!maskCtx) return undefined;
  const frame = maskCtx.createImageData(width, height);
  for (let i = 0; i < mask.length; i++) {
    frame.data[i * 4] = 255;
    frame.data[i * 4 + 1] = 255;
    frame.data[i * 4 + 2] = 255;
    frame.data[i * 4 + 3] = mask[i];
  }
  maskCtx.putImageData(frame, 0, 0);
  const maskBlob = await new Promise<Blob | null>((resolve) =>
    maskCanvas.toBlob(resolve, "image/png"),
  );
  return maskBlob ?? undefined;
}
