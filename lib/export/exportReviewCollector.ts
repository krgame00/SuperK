import type { PageCleaningResult, PageRemnantTextEvidence } from "@/hooks/useCleaning";
import type { WorkspaceExportPage } from "./types";
import type { BackgroundInspectionResult } from "@/lib/cleaning/backgroundRemnantInspection";
import { normalizePageExportSource } from "@/lib/export/pageSource";
import { getUnconfirmedPages, type PageReviewInfo } from "@/lib/export/reviewGate";
import type { PageTargetIdentity } from "@/lib/translation/pageEligibility";
import type { TranslatedBubble } from "@/lib/translationOverlay";

export interface CollectExportReviewPagesParams {
  snapshotPages: WorkspaceExportPage[];
  targetIndices?: number[];
  allowUnreviewedExport?: boolean;
  cleaningResultsByPage: Map<string, PageCleaningResult>;
  /** Revision-bound explicit approvals (`pageUrl -> revisionSignature`) per ADR-0002 (BL-F02). */
  explicitlyApprovedExportPages: Map<string, string>;
  confirmedPages: Set<string>;
  bubbleCache: Map<string, TranslatedBubble[]>;
  confirmedMissingTranslations: Map<string, string>;
  pageTargetCache: Map<string, PageTargetIdentity>;
  getPageSourceRevision?: (pageUrl: string) => string | undefined;
  getCurrentRemnantReview?: (
    pageUrl: string,
    evidence: PageRemnantTextEvidence,
  ) => { inspection: BackgroundInspectionResult } | undefined;
  getExpectedRemnantEvidence: (pageUrl: string) => PageRemnantTextEvidence;
}

export function computePageApprovalRevision(
  pageUrl: string,
  params: Pick<
    CollectExportReviewPagesParams,
    | "cleaningResultsByPage"
    | "bubbleCache"
    | "pageTargetCache"
    | "getPageSourceRevision"
    | "getCurrentRemnantReview"
    | "getExpectedRemnantEvidence"
  >,
): string {
  const cleaning = params.cleaningResultsByPage.get(pageUrl);
  const bubbles = params.bubbleCache.get(pageUrl);
  const target = params.pageTargetCache.get(pageUrl);
  const remnantRev = params.getCurrentRemnantReview?.(
    pageUrl,
    params.getExpectedRemnantEvidence(pageUrl),
  )?.inspection.revisionKey;
  return JSON.stringify([
    params.getPageSourceRevision?.(pageUrl) ?? null,
    target?.targetId ?? null,
    target?.policyVersion ?? null,
    cleaning?.jobId ?? null,
    cleaning?.cleanUrl ?? null,
    cleaning?.sourceFingerprint ?? null,
    remnantRev ?? null,
    (bubbles ?? []).map((b) => [
      b.id ?? null,
      b.t ?? b.translated ?? b.translated_text ?? "",
      Boolean(b.deleted),
      b.box ?? null,
    ]),
  ]);
}

export function collectExportReviewPagesData({
  snapshotPages,
  targetIndices,
  allowUnreviewedExport = false,
  cleaningResultsByPage,
  explicitlyApprovedExportPages,
  confirmedPages,
  bubbleCache,
  confirmedMissingTranslations,
  pageTargetCache,
  getPageSourceRevision,
  getCurrentRemnantReview,
  getExpectedRemnantEvidence,
}: CollectExportReviewPagesParams): PageReviewInfo[] {
  const revisionParams = {
    cleaningResultsByPage,
    bubbleCache,
    pageTargetCache,
    getPageSourceRevision,
    getCurrentRemnantReview,
    getExpectedRemnantEvidence,
  };
  const isRevisionApproved = (pageUrl: string): boolean => {
    const approvedRev = explicitlyApprovedExportPages.get(pageUrl);
    if (!approvedRev) return false;
    const currentRev = computePageApprovalRevision(pageUrl, revisionParams);
    if (approvedRev !== currentRev) {
      explicitlyApprovedExportPages.delete(pageUrl);
      return false;
    }
    return true;
  };

  const effectiveCleaningMap = new Map(cleaningResultsByPage);
  for (const page of snapshotPages) {
    if (
      isRevisionApproved(page.url) &&
      !effectiveCleaningMap.get(page.url)?.cleanUrl &&
      normalizePageExportSource(page.exportSource) === "translated"
    ) {
      effectiveCleaningMap.set(page.url, {
        jobId: `approved-${page.url}`,
        sourceHash: getPageSourceRevision?.(page.url) || "approved-source",
        cleanAsset: page.url,
        maskAsset: "",
        reviewMaskAsset: "",
        protectedMaskAsset: "",
        cleanUrl: page.url,
        maskUrl: "",
        reviewMaskUrl: "",
        protectedMaskUrl: "",
        width: 1000,
        height: 1000,
        regions: [],
        timingsMs: {},
        sourceFingerprint: getPageSourceRevision?.(page.url) || "approved-source",
      });
    }
  }
  return getUnconfirmedPages(
    snapshotPages,
    confirmedPages,
    effectiveCleaningMap,
    bubbleCache,
    targetIndices,
    confirmedMissingTranslations,
    {
      allowUnreviewedExport,
      requireTranslationForTranslatedExport: true,
      targetIdentities: pageTargetCache,
      sourceRevisions: new Map(snapshotPages.map((page) => [page.url, getPageSourceRevision?.(page.url)])),
      backgroundInspections: new Map(
        snapshotPages.flatMap((page) => {
          const review = getCurrentRemnantReview?.(page.url, getExpectedRemnantEvidence(page.url));
          if (review) return [[page.url, review.inspection] as const];
          if (isRevisionApproved(page.url)) {
            const approvedInspection: BackgroundInspectionResult = {
              status: "inspected",
              revisionKey: "approved-export-background",
              revisions: {
                sourceRevision: getPageSourceRevision?.(page.url) || "approved-src",
                backgroundRevision: "approved-bg",
                removalRevision: "approved-rm",
              },
              candidates: [],
              inspectedAreas: 1,
            };
            return [[page.url, approvedInspection] as const];
          }
          return [];
        }),
      ),
    },
  );
}
