import { readStoredSfxPolicy, sfxPolicyToCleaningMode } from "@/lib/cleaning/sfxPolicy";
import type {
  CleaningMode,
  CleaningResult,
} from "@/lib/cleaning/types";
import { authorizationIdentity } from "@/lib/cleaning/textAuthorization";
import type { RemnantTextEvidence, BackgroundInspectionResult } from "@/lib/cleaning/backgroundRemnantInspection";
import { blobFingerprint } from "@/lib/cleaning/remnantReview";
import type { BackgroundEligibilityState } from "@/lib/translation/pageEligibility";

export const POLL_INTERVAL_MS = 500;
export const CURRENT_PIPELINE_VERSION = "2.3.1-enclosed-backing";

export const fingerprintBlob = blobFingerprint;

export const buildPreparedIdentity = (
  sourceFingerprint: string,
  maskFingerprint: string,
  pipelineVersion?: string,
  regions: CleaningResult["regions"] = [],
  cleaningMode: CleaningMode = "safe",
) => `${sourceFingerprint}:${maskFingerprint}:${pipelineVersion ?? "unknown-pipeline"}:${authorizationIdentity(regions)}:${cleaningMode}`;

export const safeRestoredRegions = (regions: CleaningResult["regions"]): CleaningResult["regions"] =>
  regions.map((region) => region.maskApproved && !region.approvalRevision
    ? { ...region, maskApproved: false, approvalRevision: null }
    : region);

export const activeCleaningMode = (): CleaningMode => {
  return sfxPolicyToCleaningMode(readStoredSfxPolicy());
};

export class TextlessRegistrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TextlessRegistrationError";
  }
}

export const TEXTLESS_PREPARED_IDENTITY = "textless-matched";

/** An empty removal mask: the app already treats a missing mask as fill-black. */
export const createBlankMaskBlob = async (width: number, height: number): Promise<Blob> => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  try {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Cannot prepare the textless removal mask.");
    context.fillStyle = "#000000";
    context.fillRect(0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Cannot prepare the textless removal mask."))), "image/png"),
    );
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
};

export const regionAliasKey = (pageUrl: string, regionId: string) =>
  `${pageUrl}\u0000${regionId}`;

export async function intersectMaskWithRegion(mask: Blob, rect: CleaningResult["regions"][number]["rect"]): Promise<Blob> {
  const bitmap = await createImageBitmap(mask);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Cannot inspect the recovered Mask.");
    context.drawImage(bitmap, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        if (x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height) continue;
        const index = (y * canvas.width + x) * 4;
        pixels.data[index] = pixels.data[index + 1] = pixels.data[index + 2] = 0;
      }
    }
    try {
      context.putImageData(pixels, 0, 0);
      return await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Cannot save the recovered Mask.")), "image/png"),
      );
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  } finally {
    bitmap.close();
  }
}

export function findRecoveredRegionId(
  previousRegion: CleaningResult["regions"][number] | undefined,
  refreshed: CleaningResult["regions"],
  preferredId: string,
): string | undefined {
  if (refreshed.some((region) => region.id === preferredId)) return preferredId;
  if (!previousRegion) return undefined;

  const previous = previousRegion.rect;
  const previousArea = Math.max(1, previous.width * previous.height);
  let bestId: string | undefined;
  let bestScore = 0;
  let runnerUp = 0;

  for (const region of refreshed) {
    const rect = region.rect;
    const left = Math.max(previous.x, rect.x);
    const top = Math.max(previous.y, rect.y);
    const right = Math.min(previous.x + previous.width, rect.x + rect.width);
    const bottom = Math.min(previous.y + previous.height, rect.y + rect.height);
    const intersection =
      Math.max(0, right - left) * Math.max(0, bottom - top);
    const area = Math.max(1, rect.width * rect.height);
    const union = previousArea + area - intersection;
    const score = union > 0 ? intersection / union : 0;
    const centerDistance = Math.hypot(
      previous.x + previous.width / 2 - rect.x - rect.width / 2,
      previous.y + previous.height / 2 - rect.y - rect.height / 2,
    );
    const centerLimit = Math.min(previous.width, previous.height) / 4;
    if (score < 0.5 || centerDistance > centerLimit) continue;
    if (score > bestScore) {
      runnerUp = bestScore;
      bestScore = score;
      bestId = region.id;
    } else if (score > runnerUp) {
      runnerUp = score;
    }
  }

  return bestScore - runnerUp > 0.05 ? bestId : undefined;
}

export interface PageCleaningResult extends CleaningResult {
  maskAdjustment?: "remapped";
  recoveredRegionId?: string;
  cleanUrl: string;
  maskUrl: string;
  reviewMaskUrl: string;
  protectedMaskUrl: string;
  sourceFingerprint?: string;
  /** Missing on legacy/restored results; such entries are never reused. */
  maskFingerprint?: string;
  preparedIdentity?: string;
  cleanBlob?: Blob;
  maskBlob?: Blob;
  reviewMaskBlob?: Blob;
  protectedMaskBlob?: Blob;
}

/** One page's background-remnant review evidence, bound to exact revisions. */
export interface PageRemnantReview {
  pageUrl: string;
  inspection: BackgroundInspectionResult;
  /** Shared output-eligibility input: never "approved" while unverified. */
  eligibility: BackgroundEligibilityState;
  canConfirmHumanInspection?: boolean;
}
export interface PageRemnantTextEvidence {
  sourceContext: string;
  textEvidence: readonly RemnantTextEvidence[];
}
export interface CleaningHookError {
  message: string;
  recovery: "retry" | "start-local-service" | "reclean";
}
export interface UseCleaningInput {
  pages: string[];
  pageIds?: (string | undefined)[];
  currentPage: number;
}
export class PollingCancelled extends Error {}

export function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
