import type {
  CleanerOverride,
  CleaningJob,
  CleaningJobStage,
  CleaningJobStatus,
  CleaningProgress,
  CleaningRegion,
  CleaningResult,
  ManualRegionAction,
} from "./types";
import { withCleanerProxyHeaders } from "./cleanerEndpoint";

const PROXY_BASE = "/api/clean";

export class CleaningClientError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly recovery: string,
  ) {
    super(message);
    this.name = "CleaningClientError";
    Object.setPrototypeOf(this, CleaningClientError.prototype);
  }
}

export function isCleaningClientError(error: unknown): error is CleaningClientError {
  return (
    error instanceof CleaningClientError ||
    (error instanceof Error &&
      (error.name === "CleaningClientError" ||
        ("status" in error && typeof (error as { status: unknown }).status === "number" && "recovery" in error)))
  );
}

export async function createCleaningJob(
  file: Blob,
  signal?: AbortSignal,
  cleaningMode?: "safe" | "all-text",
): Promise<CleaningJob> {
  const form = new FormData();
  let resolvedFile = file;
  const filename =
    typeof File !== "undefined" && file instanceof File
      ? file.name
      : "page.png";

  const ext = filename.split(".").pop()?.toLowerCase();
  const fallbackMime =
    ext === "jpg" || ext === "jpeg" || ext === "jfif"
      ? "image/jpeg"
      : ext === "webp"
        ? "image/webp"
        : ext === "avif"
          ? "image/avif"
          : ext === "bmp"
            ? "image/bmp"
            : ext === "tiff" || ext === "tif"
              ? "image/tiff"
              : ext === "gif"
                ? "image/gif"
                : "image/png";

  const resolvedMime =
    file.type && file.type !== "application/octet-stream"
      ? file.type
      : fallbackMime;

  if (file.type !== resolvedMime) {
    resolvedFile = new Blob([file], { type: resolvedMime });
  }

  form.append("image", resolvedFile, filename);
  let effectiveCleaningMode: "safe" | "all-text" = cleaningMode ?? "safe";
  if (cleaningMode === undefined && typeof localStorage !== "undefined") {
    try {
      const savedSfx = localStorage.getItem("superk:sfx-policy");
      if (savedSfx === "translate") {
        effectiveCleaningMode = "all-text";
      }
    } catch {
      // ignore storage errors
    }
  }
  form.append("cleaning_mode", effectiveCleaningMode);
  return decodeJob(
    await requestJson(`${PROXY_BASE}/v1/jobs`, {
      method: "POST",
      body: form,
      ...(signal ? {signal} : {}),
    }),
  );
}

export async function getCleaningJob(jobId: string, signal?: AbortSignal): Promise<CleaningJob> {
  return decodeJob(
    await requestJson(`${PROXY_BASE}/v1/jobs/${encodeURIComponent(jobId)}`, signal ? {signal} : undefined),
  );
}

export async function getCleaningResult(
  jobId: string,
  signal?: AbortSignal,
): Promise<CleaningResult> {
  return decodeResult(
    await requestJson(
      `${PROXY_BASE}/v1/jobs/${encodeURIComponent(jobId)}/result`,
      signal ? {signal} : undefined,
    ),
  );
}

export async function retryCleaningRegion(
  jobId: string,
  regionId: string,
  mask: Blob,
  cleaner: CleanerOverride,
  action: ManualRegionAction,
): Promise<CleaningJob> {
  const form = new FormData();
  const typedMask =
    mask.type === "image/png" ? mask : new Blob([mask], { type: "image/png" });
  form.append("mask", typedMask, "mask.png");
  form.append("cleaner", cleaner);
  form.append("action", action);
  return decodeJob(
    await requestJson(
      `${PROXY_BASE}/v1/jobs/${encodeURIComponent(jobId)}/regions/${encodeURIComponent(regionId)}/retry`,
      { method: "POST", body: form },
    ),
  );
}

export interface InpaintCropOptions {
  cleaner?: CleanerOverride;
  dilation?: number;
  extendHints?: boolean;
  featherBlend?: boolean;
  signal?: AbortSignal;
}

export async function inpaintCrop(
  imageBlob: Blob,
  maskBlob: Blob,
  options: InpaintCropOptions = {},
): Promise<Blob> {
  const form = new FormData();
  const typedImage =
    imageBlob.type && imageBlob.type !== "application/octet-stream"
      ? imageBlob
      : new Blob([imageBlob], { type: "image/png" });
  const typedMask =
    maskBlob.type === "image/png"
      ? maskBlob
      : new Blob([maskBlob], { type: "image/png" });

  form.append("image", typedImage, "crop.png");
  form.append("mask", typedMask, "mask.png");
  if (options.cleaner) {
    form.append("cleaner", options.cleaner);
  }
  if (typeof options.dilation === "number" && options.dilation > 0) {
    form.append("dilation", String(Math.round(options.dilation)));
  }
  if (options.extendHints) {
    form.append("extend_hints", "true");
  }
  if (options.featherBlend) {
    form.append("feather_blend", "true");
  }

  const response = await fetch(
    `${PROXY_BASE}/v1/clean/crop`,
    withCleanerProxyHeaders({ method: "POST", body: form, signal: options.signal }),
  );

  if (!response.ok) {
    let message = "Inpainting failed";
    try {
      const err = await response.json();
      if (err.detail) message = err.detail;
    } catch {
      // ignore
    }
    throw new CleaningClientError(response.status, message, recoveryFor(response.status));
  }

  return await response.blob();
}

import type { BubbleCategory } from "../typography/comicTypography";

export interface BubbleContourProfile {
  text_box_id: number;
  bbox: [number, number, number, number];
  polygon: Array<[number, number]>;
  scanline_ratios: number[];
  category?: BubbleCategory;
  shape_features?: {
    q?: number;
    extent?: number;
    defects?: number;
  };
}

export async function detectBubbleProfiles(
  imageBlob: Blob,
  boxes: Array<{ x: number; y: number; width: number; height: number } | [number, number, number, number]>,
  numSlices = 20,
  signal?: AbortSignal,
): Promise<BubbleContourProfile[]> {
  const form = new FormData();
  const typedImage =
    imageBlob.type && imageBlob.type !== "application/octet-stream"
      ? imageBlob
      : new Blob([imageBlob], { type: "image/png" });
  form.append("image", typedImage, "page.png");
  form.append("boxes", JSON.stringify(boxes));
  form.append("num_slices", String(numSlices));

  const payload = await requestJson(`${PROXY_BASE}/v1/detect/bubbles`, {
    method: "POST",
    body: form,
    ...(signal ? { signal } : {}),
  });
  if (isRecord(payload) && Array.isArray(payload.profiles)) {
    return payload.profiles as BubbleContourProfile[];
  }
  return [];
}

export async function restoreCleaningJob(params: {
  jobId: string;
  sourceBlob: Blob;
  cleanBlob: Blob;
  maskBlob: Blob;
  reviewMaskBlob: Blob;
  protectedMaskBlob: Blob;
  regions: CleaningRegion[];
  cleaningMode?: "safe" | "all-text";
}): Promise<CleaningJob> {
  const form = new FormData();
  const ensurePng = (blob: Blob) =>
    blob.type === "image/png" ? blob : new Blob([blob], { type: "image/png" });
  form.append("job_id", params.jobId);
  form.append("source", ensurePng(params.sourceBlob), "source.png");
  form.append("clean", ensurePng(params.cleanBlob), "clean.png");
  form.append("mask", ensurePng(params.maskBlob), "mask.png");
  form.append("review_mask", ensurePng(params.reviewMaskBlob), "review-mask.png");
  form.append("protected_mask", ensurePng(params.protectedMaskBlob), "protected-mask.png");
  form.append(
    "regions",
    JSON.stringify(
      params.regions.map((r) => ({
        id: r.id,
        rect: r.rect,
        route: r.route,
        confidence: r.confidence,
        status: r.status,
        residual_score: r.residualScore,
        damage_score: r.damageScore,
        page_role: r.pageRole,
        text_role: r.textRole,
        eligibility_confidence: r.eligibilityConfidence,
        automatic_action: r.automaticAction,
        protection_reasons: r.protectionReasons,
        text_confirmed: r.textConfirmed === true,
        mask_approved: r.maskApproved === true,
        approval_revision: r.approvalRevision ?? null,
      })),
    ),
  );
  form.append("cleaning_mode", params.cleaningMode ?? "safe");
  return decodeJob(
    await requestJson(`${PROXY_BASE}/v1/jobs/restore`, {
      method: "POST",
      body: form,
    }),
  );
}

async function requestJson(
  input: string,
  init: RequestInit = {},
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(input, withCleanerProxyHeaders({ ...init, cache: "no-store" }));
  } catch (error) {
    if (init.signal?.aborted || (error instanceof Error && error.name === "AbortError")) {
      throw new DOMException("Cleaning cancelled", "AbortError");
    }
    throw new CleaningClientError(
      0,
      error instanceof Error ? error.message : "Local cleaning service is unavailable.",
      "Start the local SuperK cleaner and try again.",
    );
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    if (init.signal?.aborted) throw new DOMException("Cleaning cancelled", "AbortError");
    payload = {};
  }
  if (init.signal?.aborted) throw new DOMException("Cleaning cancelled", "AbortError");
  if (!response.ok) {
    const detail =
      isRecord(payload) && typeof payload.detail === "string"
        ? payload.detail
        : `Cleaning service returned ${response.status}.`;
    throw new CleaningClientError(
      response.status,
      detail,
      recoveryFor(response.status),
    );
  }
  return payload;
}

function decodeJob(payload: unknown): CleaningJob {
  const raw = requireRecord(payload, "cleaning job");
  const queuePos =
    typeof raw.queue_position === "number"
      ? raw.queue_position
      : typeof (raw.progress as Record<string, unknown> | undefined)?.queue_position === "number"
        ? (raw.progress as Record<string, unknown>).queue_position as number
        : null;
  const elapsed =
    typeof raw.elapsed_ms === "number"
      ? raw.elapsed_ms
      : typeof (raw.progress as Record<string, unknown> | undefined)?.elapsed_ms === "number"
        ? (raw.progress as Record<string, unknown>).elapsed_ms as number
        : undefined;

  let progress = isRecord(raw.progress)
    ? decodeProgress(raw.progress)
    : undefined;

  if (!progress && (raw.status === "queued" || raw.stage === "queued")) {
    progress = {
      stage: "queued",
      completedRegions: 0,
      totalRegions: 0,
      elapsedMs: elapsed ?? 0,
      queuePosition: queuePos,
    };
  }

  return {
    jobId: requireString(raw.job_id, "job_id"),
    status: requireString(raw.status, "status") as CleaningJobStatus,
    stage: requireString(raw.stage, "stage") as CleaningJobStage,
    progress,
    error: typeof raw.error === "string" ? raw.error : null,
    queuePosition: queuePos,
    elapsedMs: elapsed,
  };
}

function decodeProgress(raw: Record<string, unknown>): CleaningProgress {
  return {
    stage: requireString(raw.stage, "progress.stage") as CleaningJobStage,
    completedRegions: requireNumber(
      raw.completed_regions,
      "progress.completed_regions",
    ),
    totalRegions: requireNumber(
      raw.total_regions,
      "progress.total_regions",
    ),
    elapsedMs: requireNumber(raw.elapsed_ms, "progress.elapsed_ms"),
    queuePosition: typeof raw.queue_position === "number" ? raw.queue_position : null,
  };
}

function decodeResult(payload: unknown): CleaningResult {
  const raw = requireRecord(payload, "cleaning result");
  const regions = Array.isArray(raw.regions)
    ? raw.regions.map(decodeRegion)
    : [];
  return {
    jobId: requireString(raw.job_id, "job_id"),
    sourceHash: requireString(raw.source_hash, "source_hash"),
    width: requireNumber(raw.width, "width"),
    height: requireNumber(raw.height, "height"),
    cleanAsset: proxyAsset(requireString(raw.clean_asset, "clean_asset")),
    maskAsset: proxyAsset(requireString(raw.mask_asset, "mask_asset")),
    reviewMaskAsset: proxyAsset(
      requireString(raw.review_mask_asset, "review_mask_asset"),
    ),
    protectedMaskAsset: proxyAsset(
      requireString(raw.protected_mask_asset, "protected_mask_asset"),
    ),
    regions,
    timingsMs: decodeTimings(raw.timings_ms),
    // Older sidecars do not send the policy revision. Keep decoding those
    // responses so restored jobs can be safely rejected as non-reusable by the
    // hook instead of crashing the client at the API boundary.
    pipelineVersion:
      typeof raw.pipeline_version === "string" ? raw.pipeline_version : undefined,
    awaitingReview: raw.awaiting_review === true,
    cleaningMode: raw.cleaning_mode === "all-text" ? "all-text" : "safe",
  };
}

function decodeRegion(value: unknown): CleaningRegion {
  const raw = requireRecord(value, "cleaning region");
  const rect = requireRecord(raw.rect, "region.rect");
  const approvalRevision = typeof raw.approval_revision === "string" ? raw.approval_revision : null;
  return {
    textConfirmed: raw.text_confirmed === true,
    maskApproved: raw.mask_approved === true && approvalRevision !== null,
    approvalRevision,
    id: requireString(raw.id, "region.id"),
    rect: {
      x: requireNumber(rect.x, "rect.x"),
      y: requireNumber(rect.y, "rect.y"),
      width: requireNumber(rect.width, "rect.width"),
      height: requireNumber(rect.height, "rect.height"),
    },
    route: requireString(raw.route, "region.route") as CleaningRegion["route"],
    confidence: requireNumber(raw.confidence, "region.confidence"),
    status: requireString(
      raw.status,
      "region.status",
    ) as CleaningRegion["status"],
    residualScore: requireNumber(
      raw.residual_score,
      "region.residual_score",
    ),
    damageScore: requireNumber(raw.damage_score, "region.damage_score"),
    pageRole: requireString(
      raw.page_role,
      "region.page_role",
    ) as CleaningRegion["pageRole"],
    textRole: requireString(
      raw.text_role,
      "region.text_role",
    ) as CleaningRegion["textRole"],
    eligibilityConfidence: requireNumber(
      raw.eligibility_confidence,
      "region.eligibility_confidence",
    ),
    automaticAction: requireString(
      raw.automatic_action,
      "region.automatic_action",
    ) as CleaningRegion["automaticAction"],
    protectionReasons: decodeStringArray(
      raw.protection_reasons,
      "region.protection_reasons",
    ) as CleaningRegion["protectionReasons"],
    scanlineRatios: Array.isArray(raw.scanline_ratios)
      ? raw.scanline_ratios.filter((n): n is number => typeof n === "number")
      : undefined,
  };
}

function decodeStringArray(value: unknown, field: string): string[] {
  if (
    !Array.isArray(value) ||
    value.some((item) => typeof item !== "string")
  ) {
    throw new TypeError(`Missing ${field} in cleaning service response.`);
  }
  return value;
}

function decodeTimings(value: unknown): Record<string, number | string> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, number | string] =>
        typeof entry[1] === "number" || typeof entry[1] === "string",
    ),
  );
}

function proxyAsset(path: string): string {
  if (!path.startsWith("/v1/")) {
    throw new TypeError("Cleaning service returned an invalid asset path.");
  }
  return `${PROXY_BASE}${path}`;
}

function recoveryFor(status: number): string {
  if (status === 413) return "Use an image smaller than 80 MB.";
  if (status === 415) return "Use a PNG, JPEG, or WebP image.";
  if (status === 503) return "Start the local SuperK cleaner and try again.";
  return "Try again. If it still fails, inspect the local cleaner status.";
}

function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) throw new TypeError(`Invalid ${label} response.`);
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== "string") {
    throw new TypeError(`Missing ${field} in cleaning service response.`);
  }
  return value;
}

function requireNumber(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`Missing ${field} in cleaning service response.`);
  }
  return value;
}

export interface TextlessPairBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TextlessPairResult {
  is_match: boolean;
  text_role: "a_has_text" | "b_has_text" | "none";
  background_variant?: "with_bubbles" | "bubbleless" | "none";
  needs_resize?: boolean;
  similarity: number;
  aspect_diff_ratio: number;
  text_blocks_a: number;
  text_blocks_b: number;
  detected_boxes?: TextlessPairBox[];
  scaled_textless_base64: string | null;
}

export async function detectTextlessPair(
  blobA: Blob,
  blobB: Blob,
  signal?: AbortSignal,
): Promise<TextlessPairResult> {
  const form = new FormData();
  const typedA = blobA.type && blobA.type !== "application/octet-stream" ? blobA : new Blob([blobA], { type: "image/png" });
  const typedB = blobB.type && blobB.type !== "application/octet-stream" ? blobB : new Blob([blobB], { type: "image/png" });
  form.append("image_a", typedA, "page_a.png");
  form.append("image_b", typedB, "page_b.png");

  const payload = await requestJson(`${PROXY_BASE}/v1/detect/textless-pair`, {
    method: "POST",
    body: form,
    ...(signal ? { signal } : {}),
  });
  const rec = requireRecord(payload, "textless pair");
  const rawBoxes = Array.isArray(rec.detected_boxes) ? rec.detected_boxes : [];
  const detected_boxes: TextlessPairBox[] = rawBoxes
    .filter((b): b is Record<string, unknown> => typeof b === "object" && b !== null)
    .map((b) => ({
      x: Number(b.x) || 0,
      y: Number(b.y) || 0,
      width: Number(b.width) || 0,
      height: Number(b.height) || 0,
    }));

  return {
    is_match: Boolean(rec.is_match),
    text_role: rec.text_role === "a_has_text" || rec.text_role === "b_has_text" ? rec.text_role : "none",
    background_variant:
      rec.background_variant === "bubbleless" || rec.background_variant === "with_bubbles"
        ? rec.background_variant
        : "none",
    needs_resize: typeof rec.needs_resize === "boolean" ? rec.needs_resize : undefined,
    similarity: typeof rec.similarity === "number" ? rec.similarity : 0,
    aspect_diff_ratio: typeof rec.aspect_diff_ratio === "number" ? rec.aspect_diff_ratio : 1,
    text_blocks_a: typeof rec.text_blocks_a === "number" ? rec.text_blocks_a : 0,
    text_blocks_b: typeof rec.text_blocks_b === "number" ? rec.text_blocks_b : 0,
    detected_boxes,
    scaled_textless_base64: typeof rec.scaled_textless_base64 === "string" ? rec.scaled_textless_base64 : null,
  };
}

export async function flushCleaningMemory(signal?: AbortSignal): Promise<boolean> {
  try {
    const res = await fetch(
      `${PROXY_BASE}/v1/jobs/flush-memory`,
      withCleanerProxyHeaders({ method: "POST", signal }),
    );
    return res.ok;
  } catch {
    return false;
  }
}
