import type {
  CleanerOverride,
  CleaningJob,
  CleaningRegion,
  CleaningResult,
  ManualRegionAction,
} from "./types";
import { withCleanerProxyHeaders } from "./cleanerEndpoint";
import {
  decodeJob,
  decodeResult,
  isRecord,
  requireRecord,
} from "./clientDecoders";
import {
  extractResponseErrorMessage,
  formatApiErrorDetail,
  readSafeJsonBody,
} from "../http/extractErrorMessage";
import { getActiveProjectId } from "../storage/activeProjectScope";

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

async function computeCleaningIdempotencyKey(
  blob: Blob,
  cleaningMode: string,
  projectId: string,
): Promise<string | null> {
  try {
    let bytes: Uint8Array;
    if (typeof blob.arrayBuffer === "function") {
      bytes = new Uint8Array(await blob.arrayBuffer());
    } else {
      return `clean-${blob.size}-${cleaningMode}-${projectId || "default"}`.slice(0, 128);
    }
    if (typeof crypto !== "undefined" && crypto.subtle && typeof crypto.subtle.digest === "function") {
      const digest = await crypto.subtle.digest("SHA-256", bytes.slice().buffer);
      const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
      return `clean-${hex.slice(0, 32)}-${cleaningMode}-${projectId || "default"}`.slice(0, 128);
    }
    let h = 0x811c9dc5;
    const step = Math.max(1, Math.floor(bytes.length / 4096));
    for (let i = 0; i < bytes.length; i += step) {
      h ^= bytes[i];
      h = Math.imul(h, 0x01000193);
    }
    return `clean-${bytes.length}-${(h >>> 0).toString(16)}-${cleaningMode}-${projectId || "default"}`.slice(0, 128);
  } catch {
    return null;
  }
}

export async function createCleaningJob(
  file: Blob,
  signal?: AbortSignal,
  cleaningMode?: "safe" | "all-text",
): Promise<CleaningJob> {
  if (signal?.aborted) {
    throw new DOMException("Cleaning cancelled", "AbortError");
  }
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
  const activeProjectId = getActiveProjectId();
  if (activeProjectId) {
    form.append("project_id", activeProjectId);
  }
  const idempotencyKey = await computeCleaningIdempotencyKey(
    resolvedFile,
    effectiveCleaningMode,
    activeProjectId,
  );
  return decodeJob(
    await requestJson(`${PROXY_BASE}/v1/jobs`, {
      method: "POST",
      body: form,
      ...(idempotencyKey ? { headers: { "Idempotency-Key": idempotencyKey } } : {}),
      ...(signal ? { signal } : {}),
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
  const idempotencyKey = await computeCleaningIdempotencyKey(
    typedMask,
    `${cleaner}-${action}`,
    `${jobId.slice(0, 12)}-${regionId.slice(0, 20)}`,
  );
  return decodeJob(
    await requestJson(
      `${PROXY_BASE}/v1/jobs/${encodeURIComponent(jobId)}/regions/${encodeURIComponent(regionId)}/retry`,
      {
        method: "POST",
        body: form,
        ...(idempotencyKey ? { headers: { "Idempotency-Key": idempotencyKey } } : {}),
      },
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

  let response: Response;
  try {
    response = await fetch(
      `${PROXY_BASE}/v1/clean/crop`,
      withCleanerProxyHeaders({ method: "POST", body: form, signal: options.signal }),
    );
  } catch (error) {
    if (options.signal?.aborted || (error instanceof Error && error.name === "AbortError")) {
      throw new DOMException("Cleaning cancelled", "AbortError");
    }
    throw new CleaningClientError(
      0,
      error instanceof Error ? error.message : "Local cleaning service is unavailable.",
      "Start the local SuperK cleaner and try again.",
    );
  }
  if (!response.ok) {
    const message = await extractResponseErrorMessage(response, "Inpainting failed");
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
  projectId?: string;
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
  if (params.projectId) form.append("project_id", params.projectId);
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
        scanline_ratios: r.scanlineRatios ?? null,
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

function generateClientRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `web-${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  }
  return `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

async function requestJson(
  input: string,
  init: RequestInit = {},
): Promise<unknown> {
  let response: Response;
  const headers = new Headers(init.headers);
  if (!headers.has("x-request-id")) {
    headers.set("x-request-id", generateClientRequestId());
  }
  try {
    response = await fetch(
      input,
      withCleanerProxyHeaders({ ...init, headers, cache: "no-store" }),
    );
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
  const { json, rawText } = await readSafeJsonBody(response);
  if (init.signal?.aborted) throw new DOMException("Cleaning cancelled", "AbortError");
  if (!response.ok) {
    const detail =
      formatApiErrorDetail(json) ??
      formatApiErrorDetail(rawText) ??
      `Cleaning service returned ${response.status}.`;
    throw new CleaningClientError(response.status, detail, recoveryFor(response.status));
  }
  return json ?? {};
}

function recoveryFor(status: number): string {
  if (status === 413) return "Use an image smaller than 80 MB.";
  if (status === 415) return "Use a PNG, JPEG, or WebP image.";
  if (status === 503) return "Start the local SuperK cleaner and try again.";
  return "Try again. If it still fails, inspect the local cleaner status.";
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

export async function deleteCleaningJob(jobId: string, signal?: AbortSignal): Promise<boolean> {
  const trimmed = jobId.trim();
  if (!trimmed) return false;
  try {
    const res = await fetch(
      `${PROXY_BASE}/v1/jobs/${encodeURIComponent(trimmed)}`,
      withCleanerProxyHeaders({ method: "DELETE", cache: "no-store", signal }),
    );
    return res.ok;
  } catch {
    return false;
  }
}

export async function deleteCleaningProject(
  projectId: string,
  signal?: AbortSignal,
): Promise<boolean> {
  const trimmed = projectId.trim();
  if (!trimmed) return false;
  try {
    const res = await fetch(
      `${PROXY_BASE}/v1/projects/${encodeURIComponent(trimmed)}`,
      withCleanerProxyHeaders({ method: "DELETE", cache: "no-store", signal }),
    );
    return res.ok;
  } catch {
    return false;
  }
}
