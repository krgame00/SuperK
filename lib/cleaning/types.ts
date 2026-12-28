export type CleaningJobStatus =
  | "queued"
  | "running"
  | "succeeded"
  | "failed";

export type CleaningJobStage =
  | "queued"
  | "detecting"
  | "refining"
  | "cleaning"
  | "verifying"
  | "encoding"
  | "complete";

export type CleanerOverride =
  | "auto"
  | "flat"
  | "opencv"
  | "gradient"
  | "aot"
  | "anime-lama"
  | "lama-large"
  | "hybrid";

export type PageRole = "comic" | "credits" | "ui" | "unknown";

export type TextRole =
  | "dialogue"
  | "narration"
  | "sfx"
  | "protected"
  | "review";

export type AutomaticAction = "clean" | "preserve";
export type CleaningMode = "safe" | "all-text";
export type ManualRegionAction = "automatic" | "force-clean" | "protect" | "confirm-text";

export type ProtectionReason =
  | "qr"
  | "credit-page"
  | "ui-page"
  | "margin-mark"
  | "logo"
  | "low-confidence"
  | "sfx-policy";

export interface CleaningProgress {
  stage: CleaningJobStage;
  completedRegions: number;
  totalRegions: number;
  elapsedMs: number;
  queuePosition?: number | null;
}

export interface CleaningJob {
  jobId: string;
  status: CleaningJobStatus;
  stage: CleaningJobStage;
  cleaningMode?: CleaningMode;
  progress?: CleaningProgress;
  error?: string | null;
  queuePosition?: number | null;
  elapsedMs?: number;
}

export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CleaningRegion {
  textConfirmed?: boolean;
  maskApproved?: boolean;
  approvalRevision?: string | null;
  id: string;
  rect: PixelRect;
  route: "flat" | "gradient" | "artwork";
  confidence: number;
  status: "ready" | "repaired" | "needs_review" | "preserved";
  residualScore: number;
  damageScore: number;
  pageRole: PageRole;
  textRole: TextRole;
  eligibilityConfidence: number;
  automaticAction: AutomaticAction;
  protectionReasons: ProtectionReason[];
  scanlineRatios?: number[];
}

export interface CleaningResult {
  cleaningMode?: CleaningMode;
  jobId: string;
  sourceHash: string;
  width: number;
  height: number;
  cleanAsset: string;
  maskAsset: string;
  reviewMaskAsset: string;
  protectedMaskAsset: string;
  regions: CleaningRegion[];
  timingsMs: Record<string, number | string>;
  pipelineVersion?: string;
  awaitingReview?: boolean;
}
