import type { TranslationScope } from "@/lib/cleaning/textAuthorization";
import type { CleaningMode } from "@/lib/cleaning/types";
import type { DiagnosticDetail } from "@/lib/translation/diagnostics";
import type { TranslationReview } from "@/lib/translation/qualityReview";

export type SaveStatus = "idle" | "saving" | "saved" | "position_saved" | "error";
export type TranslationWorkflowPhase = "cleaning" | "translating";

export interface BatchPageFailure {
  failureGroupId: string;
  pageIndex: number;
  pageUrl: string;
  stage: "cleaning" | "translation";
  message: string;
  diagnostic?: DiagnosticDetail;
}

export interface PageTranslationFailure {
  status: "failed";
  code?: string;
  message: string;
  at: number;
  cropOutcome?: string;
}

export interface PageTranslationSuccess {
  status: "translated";
  model?: string;
  ladderStep?: string;
  cropOutcome?: string;
  totalTokens?: number;
  elapsedMs?: number;
  at: number;
}

export interface BatchPerformanceMetrics {
  recordedAt: number;
  wallClockMs: number;
  pageDurationsMs: number[];
  medianPageMs?: number;
  p95PageMs?: number;
  completedPages: number;
  failedPages: number;
  cancelled: boolean;
}

export interface TranslateAllSummary {
  cancelled: boolean;
  total: number;
  succeeded: number;
  failed: number;
  failedPages: number[];
}

/** One actionable finding for the per-point review list. */
export interface ReviewIssuePoint {
  /** Bubble index within the page's cached array. */
  index: number;
  /** 1-based display id used by the review list. */
  pointId: string;
  kind: "script" | "unverified";
  hasSource: boolean;
  /** Script failures are never human-confirmable; only clean text with source evidence is. */
  humanConfirmable: boolean;
  characters?: string;
  status?: TranslationReview["status"];
  reason?: string;
  suggestion?: string;
}

export interface PageReviewIssues {
  pageUrl: string;
  pageIndex: number;
  pageTotal: number;
  targetId?: string;
  targetUnconfirmed: boolean;
  scriptIssues: ReviewIssuePoint[];
  unverified: ReviewIssuePoint[];
}

export interface LegacyTargetPage {
  pageUrl: string;
  pageIndex: number;
}

export interface WholeBookRepairSummary {
  pagesRepaired: number;
  pointsRepaired: number;
  cancelled: boolean;
  unresolved: Array<{ pageIndex: number; pageUrl: string; points: number }>;
  skipped: Array<{ pageIndex: number; pageUrl: string; reason: "target-unconfirmed" }>;
}

export interface PreparedTranslationPage {
  sourceFingerprint?: string;
  cleaningMode?: CleaningMode;
  textScope?: TranslationScope;
  recognitionUrl: string;
  backgroundUrl: string;
  maskUrl?: string;
  preparedIdentity?: string;
  awaitingReview?: boolean;
  isLongStrip?: boolean;
}