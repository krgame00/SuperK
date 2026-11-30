import type { BackgroundEligibilityState } from "../translation/pageEligibility";
import type { PixelRect } from "./types";

export interface BackgroundInspectionRevisions {
  /** Original image identity, e.g. StoredCleaningResult.sourceFingerprint. */
  sourceRevision: string;
  /** Clean background identity (the exact cleaned asset revision). */
  backgroundRevision: string;
  /** Removal-evidence identity, e.g. mask fingerprint + region authorization. */
  removalRevision: string;
  /** Known source boxes and their original-image context. */
  textEvidenceRevision?: string;
}

export interface BackgroundArtworkConfirmation {
  /** Exact candidate id from a prior inspection of the same revisionKey. */
  candidateId: string;
  /** The inspection revisionKey this confirmation was recorded against. */
  revisionKey: string;
  /** Where the approval was given, so a reload can re-seed the spatial approval even across revisions. */
  rect?: PixelRect;
}

export type RemnantCandidateState =
  | "suspected-remnant"
  | "unchanged-candidate"
  | "uncertain"
  | "human-confirmed-artwork";

export type RemnantCandidateDetail =
  | "full-glyph"
  | "partial-glyph"
  | "unchanged"
  | "line-like";

export interface RemnantCandidate {
  /** Deterministic for a given revisionKey + evidence geometry, so confirmations can bind. */
  id: string;
  state: RemnantCandidateState;
  detail: RemnantCandidateDetail;
  /** Page-pixel location of the surviving marks. */
  rect: PixelRect;
  /** Same location as [ymin, xmin, ymax, xmax] in 0-1000 page scale. */
  box: [number, number, number, number];
  /** Honest bounded score. Uncertain/line-like findings never exceed 0.35. */
  confidence: number;
  evidence: {
    removalRegionIds: string[];
    textEvidenceIds: string[];
    originalInkPixels: number;
    survivingInkPixels: number;
    meanLumaOriginal: number;
    meanLumaClean: number;
  };
  artworkConfirmation?: BackgroundArtworkConfirmation;
}

export type BackgroundInspectionUnverifiedReason =
  | "missing-revisions"
  | "missing-original"
  | "missing-clean"
  | "dimension-mismatch"
  | "detection-failed"
  | "no-removal-evidence";

export interface BackgroundInspectionResult {
  /** Separate explicit whole-image comparison, never candidate artwork approval. */
  humanImageInspection?: { revisionKey: string };
  /** "inspected" only when detection actually ran over a non-empty bounded area. */
  status: "inspected" | "unverified";
  unverifiedReason?: BackgroundInspectionUnverifiedReason;
  unverifiedDetail?: string;
  revisionKey: string;
  revisions: BackgroundInspectionRevisions;
  /** All candidates, including human-confirmed artwork (kept visible, marked resolved). */
  candidates: RemnantCandidate[];
  inspectedAreas: number;
  /** True when maxCandidates hid further findings; the page stays unresolved. */
  truncated?: boolean;
}

/** Bump when inspection revision identity or output eligibility semantics change. */
export const BACKGROUND_REMNANT_INSPECTION_VERSION = 2;

export function revisionKeyOf(revisions: BackgroundInspectionRevisions): string | undefined {
  const { sourceRevision, backgroundRevision, removalRevision } = revisions;
  if (![sourceRevision, backgroundRevision, removalRevision].every((value) => typeof value === "string" && value.length > 0)) return undefined;
  const textRevision = revisions.textEvidenceRevision ?? JSON.stringify(["source-box-policy-v1", "", []]);
  return JSON.stringify([`background-remnant-inspection-v${BACKGROUND_REMNANT_INSPECTION_VERSION}`, sourceRevision, backgroundRevision, removalRevision, textRevision]);
}

export function backgroundEligibilityState(result: BackgroundInspectionResult): BackgroundEligibilityState {
  const open = result.candidates.some((candidate) => candidate.state !== "human-confirmed-artwork");
  if (open || result.truncated) return "unresolved";
  if (result.status === "unverified") return result.revisionKey && result.humanImageInspection?.revisionKey === result.revisionKey ? "human-confirmed" : "unavailable";
  return result.candidates.length > 0 ? "human-confirmed" : "approved";
}
