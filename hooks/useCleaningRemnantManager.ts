"use client";

import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import {
  applyArtworkConfirmations,
  backgroundEligibilityState,
  confirmCandidateArtwork,
  revisionKeyOf,
  textEvidenceIdentity,
  type BackgroundInspectionResult,
  type BackgroundArtworkConfirmation,
  type RemnantCandidate,
} from "@/lib/cleaning/backgroundRemnantInspection";
import {
  inspectCleanedPage,
  isRectMatchingConfirmed,
  type RemnantConfirmationStore,
} from "@/lib/cleaning/remnantReview";
import { authorizationIdentity } from "@/lib/cleaning/textAuthorization";
import type { CleaningRegion, PixelRect } from "@/lib/cleaning/types";
import type { LRUMap } from "@/lib/lruMap";
import {
  saveCleaningAssets,
  saveCleaningResultMetadata,
} from "@/lib/projectStore";
import {
  activeCleaningMode,
  createBlankMaskBlob,
  CURRENT_PIPELINE_VERSION,
  fingerprintBlob,
  TEXTLESS_PREPARED_IDENTITY,
  TextlessRegistrationError,
  type PageCleaningResult,
  type PageRemnantReview,
  type PageRemnantTextEvidence,
} from "@/lib/cleaning/cleaningHelpers";

export interface ReviewBindingEntry {
  result: PageCleaningResult;
  cleanBlob?: Blob;
  maskBlob?: Blob;
  sourceFingerprint?: string;
  maskFingerprint?: string;
  authorization: string;
  evidenceIdentity: string;
}

export interface UseCleaningRemnantManagerOptions {
  pagesRef: MutableRefObject<string[]>;
  pageIdsRef: MutableRefObject<Array<string | undefined> | undefined>;
  resultsRef: MutableRefObject<Map<string, PageCleaningResult>>;
  pageTokensRef: MutableRefObject<Map<string, number>>;
  remnantReviewsRef: MutableRefObject<Map<string, PageRemnantReview>>;
  textEvidenceRef: MutableRefObject<Map<string, PageRemnantTextEvidence>>;
  reviewBindingsRef: MutableRefObject<Map<string, ReviewBindingEntry>>;
  confirmationsRef: MutableRefObject<RemnantConfirmationStore>;
  humanInspectionsRef: MutableRefObject<LRUMap<string, true>>;
  inspectionOriginalsRef: MutableRefObject<LRUMap<string, Blob>>;
  sessionActiveRef: MutableRefObject<boolean>;
  persistenceQueueRef: MutableRefObject<Map<string, Promise<void>>>;
  inspectionTokensRef: MutableRefObject<Map<string, number>>;
  lastSourceRevisionRef: MutableRefObject<Map<string, string>>;
  explicitlyApprovedRemnantPagesRef: MutableRefObject<Set<string>>;
  setRemnantReviews: Dispatch<SetStateAction<Map<string, PageRemnantReview>>>;
  setResultsByPage: Dispatch<SetStateAction<Map<string, PageCleaningResult>>>;
  setCacheRevision: Dispatch<SetStateAction<number>>;
  replaceResult: (pageUrl: string, next: PageCleaningResult) => void;
  revokeResult: (result: PageCleaningResult) => void;
}

export function useCleaningRemnantManager({
  pagesRef,
  pageIdsRef,
  resultsRef,
  pageTokensRef,
  remnantReviewsRef,
  textEvidenceRef,
  reviewBindingsRef,
  confirmationsRef,
  humanInspectionsRef,
  inspectionOriginalsRef,
  sessionActiveRef,
  persistenceQueueRef,
  inspectionTokensRef,
  lastSourceRevisionRef,
  explicitlyApprovedRemnantPagesRef,
  setRemnantReviews,
  setResultsByPage,
  setCacheRevision,
  replaceResult,
  revokeResult,
}: UseCleaningRemnantManagerOptions) {
  const publishRemnantReview = useCallback(
    (pageUrl: string, inspection: BackgroundInspectionResult) => {
      const updated = new Map(remnantReviewsRef.current);
      const canConfirmHumanInspection = inspection.status === "unverified" && !!inspection.revisionKey &&
        !!inspectionOriginalsRef.current.get(pageUrl) && !!resultsRef.current.get(pageUrl)?.cleanBlob &&
        !inspection.candidates.some(candidate => candidate.state !== "human-confirmed-artwork") && !inspection.truncated;
      const reviewed =
        (canConfirmHumanInspection && humanInspectionsRef.current.get(`${pageUrl}:${inspection.revisionKey}`)) ||
        (inspection.status === "unverified" &&
          !!inspection.revisionKey &&
          inspection.humanImageInspection?.revisionKey === inspection.revisionKey)
          ? { ...inspection, humanImageInspection: { revisionKey: inspection.revisionKey } }
          : inspection;
      updated.set(pageUrl, { pageUrl, inspection: reviewed, eligibility: backgroundEligibilityState(reviewed), canConfirmHumanInspection });
      remnantReviewsRef.current = updated;
      setRemnantReviews(updated);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (resultsRef, remnantReviewsRef, humanInspectionsRef, inspectionOriginalsRef, setRemnantReviews) have stable identities across renders.
    [],
  );

  const getCurrentRemnantReview = useCallback((pageUrl: string, expectedEvidence?: PageRemnantTextEvidence): PageRemnantReview | undefined => {
    if (explicitlyApprovedRemnantPagesRef.current.has(pageUrl)) {
      const approvedReview = remnantReviewsRef.current.get(pageUrl);
      if (approvedReview) return approvedReview;
    }
    const result = resultsRef.current.get(pageUrl);
    const binding = reviewBindingsRef.current.get(pageUrl);
    const evidence = textEvidenceRef.current.get(pageUrl);
    const identity = textEvidenceIdentity(evidence?.textEvidence, evidence?.sourceContext);
    if (expectedEvidence && (!expectedEvidence.sourceContext || !evidence ||
        textEvidenceIdentity(expectedEvidence.textEvidence, expectedEvidence.sourceContext) !== identity)) return undefined;
    if (!result || !binding || result !== binding.result ||
        binding.evidenceIdentity !== identity || (evidence && evidence.sourceContext !== result.sourceFingerprint) ||
        result.cleanBlob !== binding.cleanBlob || result.maskBlob !== binding.maskBlob ||
        result.sourceFingerprint !== binding.sourceFingerprint || result.maskFingerprint !== binding.maskFingerprint ||
        authorizationIdentity(result.regions) !== binding.authorization) return undefined;
    return remnantReviewsRef.current.get(pageUrl);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (resultsRef, remnantReviewsRef, textEvidenceRef, reviewBindingsRef, explicitlyApprovedRemnantPagesRef) have stable identities across renders.
  }, []);

  /**
   * Inspect one page's clean background against its original at a processing
   * boundary. Provider-free and read-only: a failed or unavailable inspection
   * publishes an unverified state, never a clean one. Findings and artwork
   * confirmations bind to the exact source/background/removal revisions, so
   * recleaning, mask edits, source replacement and Undo/Redo naturally
   * invalidate or restore exactly the revision-bound review state.
   */
  const inspectPageRemnants = useCallback(
    async (pageUrl: string, result: PageCleaningResult, sourceBlob?: Blob) => {
      let evidence = textEvidenceRef.current.get(pageUrl);
      if (evidence && !evidence.sourceContext && evidence.textEvidence.length === 0 && result.sourceFingerprint) {
        evidence = { sourceContext: result.sourceFingerprint, textEvidence: [] };
        textEvidenceRef.current.set(pageUrl, evidence);
      }
      const previousInspection = remnantReviewsRef.current.get(pageUrl)?.inspection;
      const token = (inspectionTokensRef.current.get(pageUrl) ?? 0) + 1;
      inspectionTokensRef.current.set(pageUrl, token);
      reviewBindingsRef.current.delete(pageUrl);
      const pendingReviews = new Map(remnantReviewsRef.current);
      pendingReviews.delete(pageUrl);
      remnantReviewsRef.current = pendingReviews;
      setRemnantReviews(pendingReviews);
      const binding = {
        result, cleanBlob: result.cleanBlob, maskBlob: result.maskBlob,
        sourceFingerprint: result.sourceFingerprint, maskFingerprint: result.maskFingerprint,
        authorization: authorizationIdentity(result.regions),
        evidenceIdentity: textEvidenceIdentity(evidence?.textEvidence, evidence?.sourceContext),
      };
      const inspectionResult = { ...result, regions: result.regions.map(region => ({ ...region, rect: { ...region.rect } })) };
      let original = sourceBlob;
      let sourceMismatch = false;
      if (!original) {
        try {
          const response = await fetch(pageUrl, { cache: "no-store" });
          original = response.ok ? await response.blob() : undefined;
        } catch {
          original = undefined;
        }
      }
      // Source replacement: old confirmations could never bind the new source.
      const sourceRevision = result.sourceFingerprint ?? "";
      const cachedOriginal = inspectionOriginalsRef.current.get(pageUrl);
      const alreadyVerifiedOriginal = Boolean(
        original &&
          original === cachedOriginal &&
          sourceRevision &&
          lastSourceRevisionRef.current.get(pageUrl) === sourceRevision,
      );
      // A URL can keep its identity while its bytes change. Never inspect new
      // original pixels under the old saved source revision or cached approval.
      if (original && !alreadyVerifiedOriginal && await fingerprintBlob(original) !== sourceRevision) {
        sourceMismatch = true;
        confirmationsRef.current.invalidatePage(pageUrl);
        for (const key of humanInspectionsRef.current.keys()) if (key.startsWith(`${pageUrl}:`)) humanInspectionsRef.current.delete(key);
        original = undefined;
      }
      const previousSource = lastSourceRevisionRef.current.get(pageUrl);
      if (previousSource && sourceRevision && previousSource !== sourceRevision) {
        confirmationsRef.current.invalidatePage(pageUrl);
        for (const key of humanInspectionsRef.current.keys()) if (key.startsWith(`${pageUrl}:`)) humanInspectionsRef.current.delete(key);
      }
      if (sourceRevision) lastSourceRevisionRef.current.set(pageUrl, sourceRevision);
      let inspection = await inspectCleanedPage({
        result: inspectionResult,
        ...(original && (!evidence || evidence.sourceContext === result.sourceFingerprint) ? { sourceBlob: original } : {}),
        textEvidence: evidence?.textEvidence,
        sourceContext: evidence?.sourceContext,
        confirmations: confirmationsRef.current.allForPage(pageUrl),
      });
      const confirmedRects = confirmationsRef.current.getConfirmedRects(pageUrl);
      if (confirmedRects.length > 0 && inspection.status === "inspected") {
        let changed = false;
        const candidates = inspection.candidates.map((cand) => {
          if (cand.state === "human-confirmed-artwork") return cand;
          if (isRectMatchingConfirmed(cand.rect, confirmedRects)) {
            changed = true;
            const conf: BackgroundArtworkConfirmation = {
              candidateId: cand.id,
              revisionKey: inspection.revisionKey,
            };
            confirmationsRef.current.confirm(pageUrl, conf, cand.rect);
            return {
              ...cand,
              state: "human-confirmed-artwork" as const,
              artworkConfirmation: conf,
            };
          }
          return cand;
        });
        // The inspection may be a shared cache entry: rebuild instead of
        // baking approvals into it, or an unconfirm could not un-confirm it.
        if (changed) inspection = { ...inspection, candidates };
      }
      // A newer result superseded this run; it schedules its own inspection.
      if (inspectionTokensRef.current.get(pageUrl) !== token || resultsRef.current.get(pageUrl) !== result ||
          textEvidenceIdentity(textEvidenceRef.current.get(pageUrl)?.textEvidence, textEvidenceRef.current.get(pageUrl)?.sourceContext) !== binding.evidenceIdentity ||
          result.cleanBlob !== binding.cleanBlob || result.maskBlob !== binding.maskBlob ||
          result.sourceFingerprint !== binding.sourceFingerprint || result.maskFingerprint !== binding.maskFingerprint ||
          authorizationIdentity(result.regions) !== binding.authorization) return;
      if (original && (!evidence || evidence.sourceContext === result.sourceFingerprint)) inspectionOriginalsRef.current.set(pageUrl, original);
      else inspectionOriginalsRef.current.delete(pageUrl);
      if (!sourceMismatch && inspection.status === "unverified" && previousInspection?.revisionKey === inspection.revisionKey) {
        inspection.candidates = previousInspection.candidates;
        inspection.truncated = previousInspection.truncated;
      }
      reviewBindingsRef.current.set(pageUrl, binding);
      publishRemnantReview(pageUrl, inspection);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (resultsRef, remnantReviewsRef, textEvidenceRef, reviewBindingsRef, confirmationsRef, humanInspectionsRef, inspectionOriginalsRef, inspectionTokensRef, lastSourceRevisionRef, setRemnantReviews) have stable identities across renders.
    [publishRemnantReview],
  );

  const setPageRemnantTextEvidence = useCallback((pageUrl: string, evidence?: PageRemnantTextEvidence) => {
    const previous = textEvidenceRef.current.get(pageUrl);
    if (textEvidenceIdentity(previous?.textEvidence, previous?.sourceContext) === textEvidenceIdentity(evidence?.textEvidence, evidence?.sourceContext)) return;
    // A bubble-list edit says nothing about whether artwork was approved at a location.
    confirmationsRef.current.invalidateRevisionsKeepingRects(pageUrl);
    if (evidence) textEvidenceRef.current.set(pageUrl, { sourceContext: evidence.sourceContext, textEvidence: evidence.textEvidence.map(e => ({ id: e.id, box: [...e.box] })) });
    else textEvidenceRef.current.delete(pageUrl);
    if (explicitlyApprovedRemnantPagesRef.current.has(pageUrl) && remnantReviewsRef.current.has(pageUrl)) {
      return;
    }
    inspectionTokensRef.current.set(pageUrl, (inspectionTokensRef.current.get(pageUrl) ?? 0) + 1);
    reviewBindingsRef.current.delete(pageUrl);
    const reviews = new Map(remnantReviewsRef.current);
    reviews.delete(pageUrl);
    remnantReviewsRef.current = reviews;
    setRemnantReviews(reviews);
    queueMicrotask(() => {
      const result = resultsRef.current.get(pageUrl);
      if (result && pagesRef.current.includes(pageUrl)) void inspectPageRemnants(pageUrl, result);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (pagesRef, resultsRef, remnantReviewsRef, textEvidenceRef, reviewBindingsRef, confirmationsRef, inspectionTokensRef, explicitlyApprovedRemnantPagesRef, setRemnantReviews) have stable identities across renders.
  }, [inspectPageRemnants]);

  // Serialize writes for each page: a quick Undo/Redo must leave the newest
  // visible snapshot on disk even if the preceding asset write is still pending.
  const persistCleaningResult = useCallback((pageUrl: string, result: PageCleaningResult, revision: number): Promise<void> => {
    const pageId = pageIdsRef.current?.[pagesRef.current.indexOf(pageUrl)];
    const isCurrent = () => sessionActiveRef.current && pagesRef.current.includes(pageUrl) &&
      resultsRef.current.get(pageUrl) === result && pageIdsRef.current?.[pagesRef.current.indexOf(pageUrl)] === pageId;
    const operation = (persistenceQueueRef.current.get(pageUrl) ?? Promise.resolve()).then(async () => {
      if (!isCurrent()) return;
      const assetIds = result.cleanBlob ? await saveCleaningAssets(pageUrl, {
        cleanBlob: result.cleanBlob, maskBlob: result.maskBlob,
        reviewMaskBlob: result.reviewMaskBlob, protectedMaskBlob: result.protectedMaskBlob,
      }, pageId) : {};
      if (!isCurrent()) return;
      const inspection = remnantReviewsRef.current.get(pageUrl)?.inspection;
      const humanImageConfirmations = inspection && result.sourceFingerprint && result.maskFingerprint &&
        humanInspectionsRef.current.has(`${pageUrl}:${inspection.revisionKey}`)
        ? [{ revisionKey: inspection.revisionKey, sourceFingerprint: result.sourceFingerprint, maskFingerprint: result.maskFingerprint }] : [];
      await saveCleaningResultMetadata({
        pageId,
        pageUrl, sourceHash: result.sourceHash, sourceFingerprint: result.sourceFingerprint,
        maskFingerprint: result.maskFingerprint, pipelineVersion: result.pipelineVersion,
        revision, jobId: result.jobId, regions: result.regions, updatedAt: Date.now(),
        width: result.width, height: result.height, timingsMs: result.timingsMs,
        awaitingReview: result.awaitingReview, cleaningMode: result.cleaningMode ?? "safe",
        artworkConfirmations: confirmationsRef.current.allForPage(pageUrl), humanImageConfirmations, ...assetIds,
      });
    }).catch(error => { console.warn("Failed to persist cleaning result:", error); });
    persistenceQueueRef.current.set(pageUrl, operation);
    void operation.then(() => { if (persistenceQueueRef.current.get(pageUrl) === operation) persistenceQueueRef.current.delete(pageUrl); });
    return operation;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (pagesRef, pageIdsRef, resultsRef, remnantReviewsRef, confirmationsRef, humanInspectionsRef, sessionActiveRef, persistenceQueueRef) have stable identities across renders.
  }, []);

  /**
   * Adopts a textless (no-text) sibling image as a page's clean base without a
   * cleaning job. The result carries the real source fingerprint so the
   * cleanPage cache keeps it across translation prepare, and a blank removal
   * mask (persistence and restore both require one; blank equals "nothing to
   * remove").
   */
  const registerTextlessCleanResult = useCallback(
    async (
      pageUrl: string,
      cleanBlob: Blob,
      detectedBoxes: Array<{ x: number; y: number; width: number; height: number }> = [],
    ): Promise<string> => {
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
        const nextResult: PageCleaningResult = {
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
        replaceResult(pageUrl, nextResult);
        await persistCleaningResult(pageUrl, nextResult, pageTokensRef.current.get(pageUrl) ?? 0);
        return cleanUrl;
      } finally {
        bitmap.close();
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (pageTokensRef) have stable identities across renders.
    [persistCleaningResult, replaceResult],
  );

  const clearTextlessCleanResult = useCallback(
    (pageUrl: string) => {
      const existing = resultsRef.current.get(pageUrl);
      if (!existing || existing.preparedIdentity !== TEXTLESS_PREPARED_IDENTITY) return;
      revokeResult(existing);
      const updated = new Map(resultsRef.current);
      updated.delete(pageUrl);
      resultsRef.current = updated;
      setResultsByPage(updated);
      setCacheRevision((revision) => revision + 1);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (resultsRef, setResultsByPage, setCacheRevision) have stable identities across renders.
    [revokeResult],
  );

  /**
   * Explicitly confirm one candidate of the current inspection as artwork.
   * Scoped to that exact candidate id and inspection revisionKey — never a
   * broad or future approval. Unverified pages cannot be confirmed away.
   */
  const confirmArtworkCandidate = useCallback(
    (pageUrl: string, candidateId: string, rect?: PixelRect): boolean => {
      const review = getCurrentRemnantReview(pageUrl);
      if (!review || review.inspection.status !== "inspected") return false;
      const targetCandidate = review.inspection.candidates.find((c) => c.id === candidateId);
      const targetRect = rect ?? targetCandidate?.rect;
      const confirmation =
        confirmCandidateArtwork(review.inspection, candidateId) ??
        (targetCandidate
          ? {
              candidateId,
              revisionKey: review.inspection.revisionKey,
            }
          : undefined);
      if (!confirmation) return false;
      confirmationsRef.current.confirm(pageUrl, confirmation, targetRect);
      publishRemnantReview(pageUrl, applyArtworkConfirmations(review.inspection, [confirmation]));
      const result = resultsRef.current.get(pageUrl);
      if (result) void persistCleaningResult(pageUrl, result, pageTokensRef.current.get(pageUrl) ?? 0);
      return true;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (resultsRef, pageTokensRef, confirmationsRef) have stable identities across renders.
    [getCurrentRemnantReview, persistCleaningResult, publishRemnantReview],
  );

  const unconfirmArtworkCandidate = useCallback(
    (pageUrl: string, candidate: RemnantCandidate): void => {
      // Kill the id-bound pair too, or the next same-revision inspection re-marks it confirmed.
      confirmationsRef.current.unconfirmRect(pageUrl, candidate.rect, candidate.artworkConfirmation);
      const review = getCurrentRemnantReview(pageUrl);
      if (!review || review.inspection.status !== "inspected") return;
      const updatedInspection: BackgroundInspectionResult = {
        ...review.inspection,
        candidates: review.inspection.candidates.map((c) =>
          c.id === candidate.id || isRectMatchingConfirmed(c.rect, [candidate.rect])
            ? { ...c, state: "unchanged-candidate" as const, artworkConfirmation: undefined }
            : c,
        ),
      };
      publishRemnantReview(pageUrl, updatedInspection);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (confirmationsRef) have stable identities across renders.
    [getCurrentRemnantReview, publishRemnantReview],
  );

  const confirmHumanImageInspection = useCallback((pageUrl: string, revisionKey: string, sourceUrl: string, cleanUrl: string): boolean => {
    const review = getCurrentRemnantReview(pageUrl);
    const result = resultsRef.current.get(pageUrl);
    if (!review?.canConfirmHumanInspection || !result || review.inspection.status !== "unverified" ||
        !revisionKey || review.inspection.revisionKey !== revisionKey ||
        review.inspection.candidates.some(candidate => candidate.state !== "human-confirmed-artwork") ||
        sourceUrl !== pageUrl || cleanUrl !== result?.cleanUrl || !inspectionOriginalsRef.current.has(pageUrl)) return false;
    humanInspectionsRef.current.set(`${pageUrl}:${revisionKey}`, true);
    publishRemnantReview(pageUrl, review.inspection);
    void persistCleaningResult(pageUrl, result, pageTokensRef.current.get(pageUrl) ?? 0);
    return true;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (resultsRef, pageTokensRef, humanInspectionsRef, inspectionOriginalsRef) have stable identities across renders.
  }, [getCurrentRemnantReview, publishRemnantReview, persistCleaningResult]);

  const confirmAllPageRemnants = useCallback(
    (pageUrl: string, expectedEvidence?: PageRemnantTextEvidence): boolean => {
      // Cancel any in-flight async remnant inspection so it cannot overwrite explicit user approval
      inspectionTokensRef.current.set(pageUrl, (inspectionTokensRef.current.get(pageUrl) ?? 0) + 1);
      explicitlyApprovedRemnantPagesRef.current.add(pageUrl);
      const result = resultsRef.current.get(pageUrl);
      if (result) {
        const hasUncertainRegion = result.regions.some(
          (r) =>
            r.status === "needs_review" ||
            r.textRole === "review" ||
            r.protectionReasons?.includes("low-confidence") ||
            (typeof r.confidence === "number" && r.confidence < 0.6),
        );
        if (hasUncertainRegion) {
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
          const updatedResults = new Map(resultsRef.current);
          updatedResults.set(pageUrl, result);
          resultsRef.current = updatedResults;
          setResultsByPage(updatedResults);
        }
      }

      const effectiveSourceContext =
        result?.sourceFingerprint ||
        expectedEvidence?.sourceContext ||
        textEvidenceRef.current.get(pageUrl)?.sourceContext ||
        "confirmed-source";
      if (result && !result.sourceFingerprint) {
        result.sourceFingerprint = effectiveSourceContext;
      }
      if (result && !result.maskFingerprint) {
        result.maskFingerprint = "confirmed-mask";
      }
      if (expectedEvidence || textEvidenceRef.current.has(pageUrl)) {
        const sourceCtx = result?.sourceFingerprint || expectedEvidence?.sourceContext || effectiveSourceContext;
        const boxes = expectedEvidence?.textEvidence ?? textEvidenceRef.current.get(pageUrl)?.textEvidence ?? [];
        textEvidenceRef.current.set(pageUrl, {
          sourceContext: sourceCtx,
          textEvidence: boxes.map((e) => ({ id: e.id, box: [...e.box] })),
        });
      }

      const evidence = textEvidenceRef.current.get(pageUrl);
      const evidenceIdentity = textEvidenceIdentity(evidence?.textEvidence, evidence?.sourceContext);
      if (result) {
        reviewBindingsRef.current.set(pageUrl, {
          result,
          cleanBlob: result.cleanBlob,
          maskBlob: result.maskBlob,
          sourceFingerprint: result.sourceFingerprint,
          maskFingerprint: result.maskFingerprint,
          authorization: authorizationIdentity(result.regions),
          evidenceIdentity,
        });
      }

      let inspection = remnantReviewsRef.current.get(pageUrl)?.inspection;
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
          confirmationsRef.current.confirm(pageUrl, conf, candidate.rect);
          newConfirmations.push(conf);
        }
      }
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
                      artworkConfirmation: { candidateId: c.id, revisionKey: inspection!.revisionKey },
                    },
              ),
            };
      if (nextInspection.truncated) {
        nextInspection = { ...nextInspection, truncated: false };
      }
      if (nextInspection.status === "unverified" && nextInspection.revisionKey) {
        humanInspectionsRef.current.set(`${pageUrl}:${nextInspection.revisionKey}`, true);
        nextInspection = {
          ...nextInspection,
          humanImageInspection: { revisionKey: nextInspection.revisionKey },
        };
      }

      publishRemnantReview(pageUrl, nextInspection);
      setCacheRevision((rev) => rev + 1);
      if (result) {
        void persistCleaningResult(pageUrl, result, pageTokensRef.current.get(pageUrl) ?? 0);
      }
      return true;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (resultsRef, pageTokensRef, remnantReviewsRef, textEvidenceRef, reviewBindingsRef, confirmationsRef, humanInspectionsRef, inspectionTokensRef, explicitlyApprovedRemnantPagesRef, setResultsByPage, setCacheRevision) have stable identities across renders.
    [persistCleaningResult, publishRemnantReview],
  );

  return {
    publishRemnantReview,
    getCurrentRemnantReview,
    inspectPageRemnants,
    setPageRemnantTextEvidence,
    persistCleaningResult,
    registerTextlessCleanResult,
    clearTextlessCleanResult,
    confirmArtworkCandidate,
    unconfirmArtworkCandidate,
    confirmHumanImageInspection,
    confirmAllPageRemnants,
  };
}
