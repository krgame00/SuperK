import {
  applyArtworkConfirmations,
  confirmCandidateArtwork,
  revisionKeyOf,
  type BackgroundInspectionResult,
} from "@/lib/cleaning/backgroundRemnantInspection";
import type { RemnantConfirmationStore } from "@/lib/cleaning/remnantReview";
import { authorizationIdentity } from "@/lib/cleaning/textAuthorization";
import type { CleaningRegion } from "@/lib/cleaning/types";
import {
  activeCleaningMode,
  createBlankMaskBlob,
  CURRENT_PIPELINE_VERSION,
  fingerprintBlob,
  TEXTLESS_PREPARED_IDENTITY,
  TextlessRegistrationError,
  type PageCleaningResult,
} from "@/lib/cleaning/cleaningHelpers";

/**
 * Builds a PageCleaningResult from a textless (no-text) sibling image without
 * running a cleaning job. Carries the real source fingerprint and a blank
 * removal mask so persistence and cache validation remain consistent.
 */
export async function buildTextlessCleanResult(
  pageUrl: string,
  cleanBlob: Blob,
  detectedBoxes: Array<{ x: number; y: number; width: number; height: number }> = [],
): Promise<PageCleaningResult> {
  const bitmap = await createImageBitmap(cleanBlob);
  try {
    const width = bitmap.width;
    const height = bitmap.height;
    const sourceResponse = await fetch(pageUrl, { cache: "no-store" });
    if (!sourceResponse.ok) {
      throw new TextlessRegistrationError("Original page image is unavailable for the textless match.");
    }
    const sourceBlob = await sourceResponse.blob();
    const sourceFingerprintValue = fingerprintBlob(sourceBlob);
    const sourceFingerprint = typeof sourceFingerprintValue === "string"
      ? sourceFingerprintValue
      : await sourceFingerprintValue;
    const maskBlob = await createBlankMaskBlob(width, height);
    const maskFingerprintValue = fingerprintBlob(maskBlob);
    const maskFingerprint = typeof maskFingerprintValue === "string"
      ? maskFingerprintValue
      : await maskFingerprintValue;
    const cleanUrl = URL.createObjectURL(cleanBlob);
    const maskUrl = URL.createObjectURL(maskBlob);
    const regions: CleaningRegion[] = (detectedBoxes || []).map((rect, idx) => ({
      id: String(idx + 1),
      rect,
      route: "flat",
      confidence: 1.0,
      status: "repaired",
      residualScore: 0,
      damageScore: 0,
      pageRole: "comic",
      textRole: "dialogue",
      eligibilityConfidence: 1.0,
      automaticAction: "clean",
      protectionReasons: [],
    }));
    return {
      jobId: `textless:${Date.now()}`,
      sourceHash: sourceFingerprint,
      width,
      height,
      cleanAsset: "",
      maskAsset: "",
      reviewMaskAsset: "",
      protectedMaskAsset: "",
      regions,
      timingsMs: {},
      awaitingReview: false,
      pipelineVersion: CURRENT_PIPELINE_VERSION,
      cleaningMode: activeCleaningMode(),
      cleanUrl,
      maskUrl,
      reviewMaskUrl: maskUrl,
      protectedMaskUrl: maskUrl,
      cleanBlob,
      maskBlob,
      sourceFingerprint,
      maskFingerprint,
      preparedIdentity: TEXTLESS_PREPARED_IDENTITY,
    };
  } finally {
    bitmap.close();
  }
}

export function approveUncertainRegionsInPlace(result: PageCleaningResult): boolean {
  const hasUncertainRegion = result.regions.some(
    (r) =>
      r.status === "needs_review" ||
      r.textRole === "review" ||
      r.protectionReasons?.includes("low-confidence") ||
      (typeof r.confidence === "number" && r.confidence < 0.6),
  );
  if (!hasUncertainRegion) return false;
  for (const r of result.regions) {
    if (r.status === "needs_review") r.status = "repaired";
    if (r.textRole === "review") r.textRole = "dialogue";
    if (Array.isArray(r.protectionReasons)) {
      r.protectionReasons = r.protectionReasons.filter((reason) => reason !== "low-confidence");
    }
    if (typeof r.confidence === "number" && r.confidence < 0.6) {
      r.confidence = 0.95;
    }
    if (r.status !== "preserved") {
      r.maskApproved = true;
    }
  }
  result.awaitingReview = false;
  return true;
}

export function buildConfirmedPageInspection(params: {
  pageUrl: string;
  result?: PageCleaningResult;
  existingInspection?: BackgroundInspectionResult;
  effectiveSourceContext: string;
  evidenceIdentity: string;
  confirmations: RemnantConfirmationStore;
}): BackgroundInspectionResult {
  const {
    pageUrl,
    result,
    existingInspection,
    effectiveSourceContext,
    evidenceIdentity,
    confirmations,
  } = params;

  let inspection = existingInspection;
  if (!inspection || !inspection.revisionKey) {
    const revisions = {
      sourceRevision: result?.sourceFingerprint || effectiveSourceContext,
      backgroundRevision: result?.maskFingerprint || "confirmed-bg",
      removalRevision: `mask:${result?.maskFingerprint || "confirmed-mask"}:auth:${authorizationIdentity(result?.regions ?? [])}`,
      textEvidenceRevision: evidenceIdentity,
    };
    const revKey =
      revisionKeyOf(revisions) ??
      JSON.stringify([
        "background-remnant-inspection-v2",
        revisions.sourceRevision,
        revisions.backgroundRevision,
        revisions.removalRevision,
        evidenceIdentity,
      ]);
    inspection = {
      status: "unverified",
      revisionKey: revKey,
      revisions,
      candidates: [],
      inspectedAreas: 0,
      humanImageInspection: { revisionKey: revKey },
    };
  }

  const newConfirmations = [];
  for (const candidate of inspection.candidates) {
    if (candidate.state !== "human-confirmed-artwork") {
      const conf = confirmCandidateArtwork(inspection, candidate.id) ?? {
        candidateId: candidate.id,
        revisionKey: inspection.revisionKey,
      };
      confirmations.confirm(pageUrl, conf, candidate.rect);
      newConfirmations.push(conf);
    }
  }

  const revisionKey = inspection.revisionKey;
  let nextInspection: BackgroundInspectionResult =
    newConfirmations.length > 0
      ? applyArtworkConfirmations(inspection, newConfirmations)
      : {
          ...inspection,
          candidates: inspection.candidates.map((c) =>
            c.state === "human-confirmed-artwork"
              ? c
              : {
                  ...c,
                  state: "human-confirmed-artwork" as const,
                  artworkConfirmation: { candidateId: c.id, revisionKey },
                },
          ),
        };
  if (nextInspection.truncated) {
    nextInspection = { ...nextInspection, truncated: false };
  }
  return nextInspection;
}
