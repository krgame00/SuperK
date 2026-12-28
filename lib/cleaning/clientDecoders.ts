import type {
  CleaningJob,
  CleaningJobStage,
  CleaningJobStatus,
  CleaningProgress,
  CleaningRegion,
  CleaningResult,
} from "./types";

const PROXY_BASE = "/api/clean";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) throw new TypeError(`Invalid ${label} response.`);
  return value;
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

export function decodeJob(payload: unknown): CleaningJob {
  const raw = requireRecord(payload, "cleaning job");
  const queuePos =
    typeof raw.queue_position === "number"
      ? raw.queue_position
      : typeof (raw.progress as Record<string, unknown> | undefined)?.queue_position === "number"
        ? ((raw.progress as Record<string, unknown>).queue_position as number)
        : null;
  const elapsed =
    typeof raw.elapsed_ms === "number"
      ? raw.elapsed_ms
      : typeof (raw.progress as Record<string, unknown> | undefined)?.elapsed_ms === "number"
        ? ((raw.progress as Record<string, unknown>).elapsed_ms as number)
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
    cleaningMode:
      raw.cleaning_mode === "all-text"
        ? "all-text"
        : raw.cleaning_mode === "safe"
          ? "safe"
          : undefined,
    progress,
    error: typeof raw.error === "string" ? raw.error : null,
    queuePosition: queuePos,
    elapsedMs: elapsed,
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

export function decodeResult(payload: unknown): CleaningResult {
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
    pipelineVersion:
      typeof raw.pipeline_version === "string" ? raw.pipeline_version : undefined,
    awaitingReview: raw.awaiting_review === true,
    cleaningMode: raw.cleaning_mode === "all-text" ? "all-text" : "safe",
  };
}
