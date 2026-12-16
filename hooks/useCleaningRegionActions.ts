"use client";

import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import {
  CleaningClientError,
  getCleaningJob,
  inpaintCrop,
  restoreCleaningJob,
  retryCleaningRegion,
} from "@/lib/cleaning/client";
import type {
  CleanerOverride,
  CleaningJob,
  CleaningProgress,
  CleaningRegion,
  ManualRegionAction,
  PixelRect,
} from "@/lib/cleaning/types";
import type { PromilleBox } from "@/lib/cleaning/residueMask";
import { textEvidenceIdentity } from "@/lib/cleaning/backgroundRemnantInspection";
import { undoManager } from "@/lib/undoManager";
import type { LRUMap } from "@/lib/lruMap";
import {
  findRecoveredRegionId,
  intersectMaskWithRegion,
  PollingCancelled,
  regionAliasKey,
  type CleaningHookError,
  type PageCleaningResult,
  type PageRemnantReview,
  type PageRemnantTextEvidence,
} from "@/lib/cleaning/cleaningHelpers";
import {
  buildResidueSweepMaskBlob,
  computeLocalProtectRegionResult,
} from "@/lib/cleaning/localRegionOps";

export interface UseCleaningRegionActionsOptions {
  pagesRef: MutableRefObject<string[]>;
  pageIdsRef: MutableRefObject<Array<string | undefined> | undefined>;
  pageUrlRef: MutableRefObject<string | undefined>;
  resultsRef: MutableRefObject<Map<string, PageCleaningResult>>;
  pageTokensRef: MutableRefObject<Map<string, number>>;
  inspectionTokensRef: MutableRefObject<Map<string, number>>;
  remnantReviewsRef: MutableRefObject<Map<string, PageRemnantReview>>;
  textEvidenceRef: MutableRefObject<Map<string, PageRemnantTextEvidence>>;
  inspectionOriginalsRef: MutableRefObject<LRUMap<string, Blob>>;
  sessionActiveRef: MutableRefObject<boolean>;
  regionAliasRef: MutableRefObject<Map<string, string>>;
  cancelOnPageChangeRef: MutableRefObject<boolean>;
  activeRequestRef: MutableRefObject<{ token: number; pageUrl: string } | undefined>;
  cleaningHistoryHoldersRef: MutableRefObject<Array<{ snapshots: [PageCleaningResult, PageCleaningResult] | null }>>;
  setProgressState: Dispatch<SetStateAction<{ pageUrl: string; value: CleaningProgress } | undefined>>;
  setError: Dispatch<SetStateAction<CleaningHookError | undefined>>;
  revokeResult: (result: PageCleaningResult) => void;
  replaceResult: (pageUrl: string, next: PageCleaningResult) => void;
  inspectPageRemnants: (pageUrl: string, result: PageCleaningResult, sourceBlob?: Blob) => Promise<void>;
  persistCleaningResult: (pageUrl: string, result: PageCleaningResult, revision: number) => Promise<void>;
  confirmArtworkCandidate: (pageUrl: string, candidateId: string, rect?: PixelRect) => boolean;
  cleanPage: (
    pageUrl: string,
    source: Blob,
    force?: boolean,
    signal?: AbortSignal,
  ) => Promise<PageCleaningResult>;
  runJob: (
    initial: CleaningJob,
    token: number,
    pageUrl: string,
    sourceFingerprint?: string,
    signal?: AbortSignal,
    sourceBlob?: Blob,
    skipHeavyPostProcess?: boolean,
  ) => Promise<PageCleaningResult>;
  handleFailure: (caught: unknown, pageUrl?: string) => void;
}

export function useCleaningRegionActions({
  pagesRef,
  pageIdsRef,
  pageUrlRef,
  resultsRef,
  pageTokensRef,
  inspectionTokensRef,
  remnantReviewsRef,
  textEvidenceRef,
  inspectionOriginalsRef,
  sessionActiveRef,
  regionAliasRef,
  cancelOnPageChangeRef,
  activeRequestRef,
  cleaningHistoryHoldersRef,
  setProgressState,
  setError,
  revokeResult,
  replaceResult,
  inspectPageRemnants,
  persistCleaningResult,
  confirmArtworkCandidate,
  cleanPage,
  runJob,
  handleFailure,
}: UseCleaningRegionActionsOptions) {
  /** History holds immutable blobs, never revoked object URLs or provider jobs. */
  const pushCleaningHistory = useCallback((pageUrl: string, before: PageCleaningResult, after: PageCleaningResult) => {
    if (![before, after].every(result => result.cleanBlob && result.maskBlob && result.reviewMaskBlob && result.protectedMaskBlob) ||
        !before.sourceFingerprint || before.sourceFingerprint !== after.sourceFingerprint) return;
    const clone = (value: PageCleaningResult): PageCleaningResult => ({ ...value, regions: value.regions.map(region => ({ ...region, rect: { ...region.rect }, protectionReasons: [...region.protectionReasons] })) });
    const holder: { snapshots: [PageCleaningResult, PageCleaningResult] | null } = {
      snapshots: [clone(before), clone(after)],
    };
    cleaningHistoryHoldersRef.current.push(holder);
    while (cleaningHistoryHoldersRef.current.length > 8) {
      const evicted = cleaningHistoryHoldersRef.current.shift();
      if (evicted) evicted.snapshots = null;
    }
    const pageId = pageIdsRef.current?.[pagesRef.current.indexOf(pageUrl)];
    const evidenceIdentity = textEvidenceIdentity(textEvidenceRef.current.get(pageUrl)?.textEvidence, textEvidenceRef.current.get(pageUrl)?.sourceContext);
    const restore = (index: 0 | 1) => {
      const snapshot = holder.snapshots?.[index];
      if (!snapshot) return;
      const current = resultsRef.current.get(pageUrl);
      if (!sessionActiveRef.current || !pagesRef.current.includes(pageUrl) || !current ||
          pageIdsRef.current?.[pagesRef.current.indexOf(pageUrl)] !== pageId || current.sourceFingerprint !== snapshot.sourceFingerprint ||
          textEvidenceIdentity(textEvidenceRef.current.get(pageUrl)?.textEvidence, textEvidenceRef.current.get(pageUrl)?.sourceContext) !== evidenceIdentity) return;
      pageTokensRef.current.set(pageUrl, (pageTokensRef.current.get(pageUrl) ?? 0) + 1);
      inspectionTokensRef.current.set(pageUrl, (inspectionTokensRef.current.get(pageUrl) ?? 0) + 1);
      const restored = { ...clone(snapshot), cleanUrl: URL.createObjectURL(snapshot.cleanBlob!), maskUrl: URL.createObjectURL(snapshot.maskBlob!),
        reviewMaskUrl: URL.createObjectURL(snapshot.reviewMaskBlob!), protectedMaskUrl: URL.createObjectURL(snapshot.protectedMaskBlob!) };
      replaceResult(pageUrl, restored);
      const revision = pageTokensRef.current.get(pageUrl)!;
      void inspectPageRemnants(pageUrl, restored).then(() => persistCleaningResult(pageUrl, restored, revision));
    };
    undoManager.push({ label: "แก้ไขภาพคลีน / Mask", undo: () => restore(0), redo: () => restore(1) });
  }, [cleaningHistoryHoldersRef, pageIdsRef, pagesRef, textEvidenceRef, resultsRef, sessionActiveRef, pageTokensRef, inspectionTokensRef, replaceResult, inspectPageRemnants, persistCleaningResult]);

  const resolveMaskRegion = useCallback(async (region: CleaningRegion): Promise<{
    region: CleaningRegion;
    proposalMaskUrl: string;
    remapped: boolean;
  } | undefined> => {
    const pageUrl = pageUrlRef.current;
    const current = pageUrl ? resultsRef.current.get(pageUrl) : undefined;
    if (!pageUrl || !current) return undefined;
    const aliasedId = regionAliasRef.current.get(regionAliasKey(pageUrl, region.id)) ?? region.id;
    try {
      await getCleaningJob(current.jobId);
      const selected = current.regions.find((item) => item.id === aliasedId);
      return selected ? { region: selected, proposalMaskUrl: current.reviewMaskUrl, remapped: aliasedId !== region.id } : undefined;
    } catch (error) {
      if (!(error instanceof CleaningClientError) || error.status !== 404) throw error;
      const response = await fetch(pageUrl, { cache: "no-store" });
      if (!response.ok) throw error;
      const sourceBlob = await response.blob();
      if (
        current.cleanBlob &&
        current.maskBlob &&
        current.reviewMaskBlob &&
        current.protectedMaskBlob &&
        current.cleanBlob.size > 64
      ) {
        try {
          const restoredJob = await restoreCleaningJob({
            jobId: current.jobId,
            sourceBlob,
            cleanBlob: current.cleanBlob,
            maskBlob: current.maskBlob,
            reviewMaskBlob: current.reviewMaskBlob,
            protectedMaskBlob: current.protectedMaskBlob,
            regions: current.regions,
            cleaningMode: current.cleaningMode,
          });
          const selected = current.regions.find((item) => item.id === aliasedId);
          if (selected && restoredJob.jobId) {
            return {
              region: selected,
              proposalMaskUrl: current.reviewMaskUrl,
              remapped: aliasedId !== region.id,
            };
          }
        } catch {
          // Fall back to full-page clean if restore endpoint is unavailable
        }
      }
      const refreshed = await cleanPage(pageUrl, sourceBlob, true);
      const recoveredId = findRecoveredRegionId(region, refreshed.regions, aliasedId);
      const recovered = refreshed.regions.find((item) => item.id === recoveredId);
      if (!recovered) throw new Error("ไม่พบพื้นที่ Mask ที่ตรงกันอย่างปลอดภัย กรุณาตรวจและเลือกพื้นที่ใหม่");
      const remapped = recovered.id !== region.id ||
        JSON.stringify(recovered.rect) !== JSON.stringify(region.rect);
      if (remapped) regionAliasRef.current.set(regionAliasKey(pageUrl, region.id), recovered.id);
      return { region: recovered, proposalMaskUrl: refreshed.reviewMaskUrl, remapped };
    }
  }, [cleanPage, pageUrlRef, regionAliasRef, resultsRef]);

  const applyLocalProtectRegion = useCallback(
    async (
      pageUrl: string,
      current: PageCleaningResult,
      region: CleaningRegion,
      mask: Blob,
      token: number,
    ): Promise<PageCleaningResult> => {
      const { nextResult, sourceBlob } = await computeLocalProtectRegionResult(
        pageUrl,
        current,
        region,
        mask,
      );

      if (token !== pageTokensRef.current.get(pageUrl) || !pagesRef.current.includes(pageUrl)) {
        revokeResult(nextResult);
        throw new PollingCancelled();
      }

      replaceResult(pageUrl, nextResult);
      await inspectPageRemnants(pageUrl, nextResult, sourceBlob);
      await persistCleaningResult(pageUrl, nextResult, token);
      setProgressState((previous) => (previous?.pageUrl === pageUrl ? undefined : previous));
      return nextResult;
    },
    [inspectPageRemnants, pageTokensRef, pagesRef, persistCleaningResult, replaceResult, revokeResult, setProgressState],
  );

  const retryRegion = useCallback(
    async (
      regionId: string,
      mask: Blob,
      cleaner: CleanerOverride = "auto",
      action: ManualRegionAction = "automatic",
    ): Promise<PageCleaningResult | undefined> => {
      const pageUrl = pageUrlRef.current;
      let current = pageUrl
        ? resultsRef.current.get(pageUrl)
        : undefined;
      if (!pageUrl || !current) return;

      const originalRegionId = regionId;
      const aliasKey = regionAliasKey(pageUrl, regionId);
      let resolvedRegionId =
        regionAliasRef.current.get(aliasKey) ?? regionId;
      const priorConfirmedRects = (remnantReviewsRef.current.get(pageUrl)?.inspection.candidates ?? [])
        .filter(
          (c) =>
            c.state === "human-confirmed-artwork" &&
            !c.evidence.removalRegionIds.includes(resolvedRegionId) &&
            !c.evidence.removalRegionIds.includes(originalRegionId),
        )
        .map((c) => `${c.rect.x},${c.rect.y},${c.rect.width},${c.rect.height}`);
      let previousRegion = current.regions.find(
        (region) => region.id === resolvedRegionId || region.id === originalRegionId,
      );
      let remapped = false;
      let token = (pageTokensRef.current.get(pageUrl) ?? 0) + 1;
      pageTokensRef.current.set(pageUrl, token);
      activeRequestRef.current = { token, pageUrl };
      cancelOnPageChangeRef.current = true;
      setError(undefined);

      try {
        // A previous 404 may already have established an alias. Subsequent
        // actions can still carry the editor's original mask.
        const maskForCurrentRegion = regionAliasRef.current.has(aliasKey) && previousRegion
          ? await intersectMaskWithRegion(mask, previousRegion.rect)
          : mask;
        let job;
        try {
          job = await retryCleaningRegion(
            current.jobId,
            resolvedRegionId,
            maskForCurrentRegion,
            cleaner,
            action,
          );
        } catch (caught) {
          if (
            action === "protect" &&
            previousRegion &&
            current.cleanBlob &&
            caught instanceof CleaningClientError &&
            (caught.status === 404 || caught.status === 503 || caught.status === 0)
          ) {
            const localResult = await applyLocalProtectRegion(
              pageUrl,
              current,
              previousRegion,
              maskForCurrentRegion,
              token,
            );
            const postProtectReview = remnantReviewsRef.current.get(pageUrl);
            if (postProtectReview?.inspection.status === "inspected") {
              for (const cand of postProtectReview.inspection.candidates) {
                const rectKey = `${cand.rect.x},${cand.rect.y},${cand.rect.width},${cand.rect.height}`;
                if (
                  cand.state !== "human-confirmed-artwork" &&
                  (priorConfirmedRects.includes(rectKey) ||
                    cand.evidence.removalRegionIds.includes(resolvedRegionId) ||
                    cand.evidence.removalRegionIds.includes(originalRegionId))
                ) {
                  confirmArtworkCandidate(pageUrl, cand.id);
                }
              }
            }
            pushCleaningHistory(pageUrl, current, localResult);
            return remapped
              ? { ...localResult, maskAdjustment: "remapped", recoveredRegionId: resolvedRegionId }
              : localResult;
          }

          if (!(caught instanceof CleaningClientError) || caught.status !== 404) {
            throw caught;
          }

          // The browser can restore a persisted clean result after the local
          // Python cleaner has restarted, leaving its jobId stale. Rebuild the
          // page job from the original image, remap the region, then retry the
          // user's Mask action transparently.
          const sourceResponse = await fetch(pageUrl, { cache: "no-store" });
          if (!sourceResponse.ok) throw caught;
          const sourceBlob = await sourceResponse.blob();
          let restoredFast: PageCleaningResult | undefined;
          if (
            current.cleanBlob &&
            current.maskBlob &&
            current.reviewMaskBlob &&
            current.protectedMaskBlob &&
            current.cleanBlob.size > 64
          ) {
            try {
              const restoredJob = await restoreCleaningJob({
                jobId: current.jobId,
                sourceBlob,
                cleanBlob: current.cleanBlob,
                maskBlob: current.maskBlob,
                reviewMaskBlob: current.reviewMaskBlob,
                protectedMaskBlob: current.protectedMaskBlob,
                regions: current.regions,
                cleaningMode: current.cleaningMode,
              });
              if (restoredJob.jobId) {
                restoredFast = { ...current, jobId: restoredJob.jobId };
              }
            } catch {
              // Fall back to full-page clean if restore endpoint is unavailable
            }
          }
          const refreshed = restoredFast ?? (await cleanPage(pageUrl, sourceBlob, true));
          current = refreshed;
          const recoveredRegionId = findRecoveredRegionId(
            previousRegion,
            refreshed.regions,
            resolvedRegionId,
          );
          if (!recoveredRegionId) {
            throw new CleaningClientError(
              404,
              "Cleaning job expired and the matching Mask region could not be restored.",
              "Re-clean this page and reopen Mask.",
            );
          }

          const recoveredRegion = refreshed.regions.find((region) => region.id === recoveredRegionId);
          if (!recoveredRegion) throw new Error("Recovered Mask region is unavailable.");
          const oldRect = previousRegion?.rect;
          const maskForRecoveredRegion = oldRect && JSON.stringify(oldRect) !== JSON.stringify(recoveredRegion.rect)
            ? await intersectMaskWithRegion(mask, recoveredRegion.rect)
            : maskForCurrentRegion;
          resolvedRegionId = recoveredRegionId;
          remapped = recoveredRegionId !== originalRegionId ||
            Boolean(oldRect && JSON.stringify(oldRect) !== JSON.stringify(recoveredRegion.rect));
          if (remapped || (oldRect && JSON.stringify(oldRect) !== JSON.stringify(recoveredRegion.rect))) {
            regionAliasRef.current.set(aliasKey, recoveredRegionId);
          }
          previousRegion = recoveredRegion;
          token = (pageTokensRef.current.get(pageUrl) ?? 0) + 1;
          pageTokensRef.current.set(pageUrl, token);
          activeRequestRef.current = { token, pageUrl };
          job = await retryCleaningRegion(
            refreshed.jobId,
            recoveredRegionId,
            maskForRecoveredRegion,
            cleaner,
            action,
          );
        }

        const isConfirmOnly = action === "confirm-text";
        const cachedSourceBlob = inspectionOriginalsRef.current.get(pageUrl);
        const result = await runJob(job, token, pageUrl, current.sourceFingerprint, undefined, cachedSourceBlob, isConfirmOnly);
        const postRetryReview = remnantReviewsRef.current.get(pageUrl);
        if (postRetryReview?.inspection.status === "inspected") {
          for (const cand of postRetryReview.inspection.candidates) {
            const rectKey = `${cand.rect.x},${cand.rect.y},${cand.rect.width},${cand.rect.height}`;
            const isProtectedTarget =
              action === "protect" &&
              (cand.evidence.removalRegionIds.includes(resolvedRegionId) ||
                cand.evidence.removalRegionIds.includes(originalRegionId));
            if (cand.state !== "human-confirmed-artwork" && (priorConfirmedRects.includes(rectKey) || isProtectedTarget)) {
              confirmArtworkCandidate(pageUrl, cand.id);
            }
          }
        }
        if (!isConfirmOnly) {
          pushCleaningHistory(pageUrl, current, result);
        }
        return remapped
          ? { ...result, maskAdjustment: "remapped", recoveredRegionId: resolvedRegionId }
          : result;
      } catch (caught) {
        handleFailure(caught, pageUrl);
      } finally {
        setProgressState((previous) => (previous?.pageUrl === pageUrl ? undefined : previous));
        cancelOnPageChangeRef.current = false;
        if (activeRequestRef.current?.token === token && activeRequestRef.current?.pageUrl === pageUrl) {
          activeRequestRef.current = undefined;
        }
      }
    },
    [pageUrlRef, resultsRef, regionAliasRef, remnantReviewsRef, pageTokensRef, activeRequestRef, cancelOnPageChangeRef, setError, inspectionOriginalsRef, runJob, cleanPage, applyLocalProtectRegion, pushCleaningHistory, confirmArtworkCandidate, handleFailure, setProgressState],
  );

  /**
   * Second-pass cleanup driven by translated-bubble boxes: detect glyph ink
   * the detector-based pass left inside each box and inpaint it via
   * /v1/clean/crop. Returns the new clean URL, or undefined when nothing
   * meaningful was found (or the pass could not run).
   */
  const cleanupResidues = useCallback(
    async (
      pageUrl: string,
      boxes: ReadonlyArray<PromilleBox>,
    ): Promise<string | undefined> => {
      const current = resultsRef.current.get(pageUrl);
      if (!current?.cleanBlob || boxes.length === 0) return undefined;
      const maskBlob = await buildResidueSweepMaskBlob(pageUrl, current.cleanBlob, boxes);
      if (!maskBlob) return undefined;
      try {
        const cleaned = await inpaintCrop(current.cleanBlob, maskBlob, {
          featherBlend: true,
        });
        const cleanUrl = URL.createObjectURL(cleaned);
        replaceResult(pageUrl, {
          ...current,
          cleanBlob: cleaned,
          cleanUrl,
        });
        return cleanUrl;
      } catch (error) {
        // Inpainting failures must never break the translation flow, but they
        // must be visible: the caller shows a dismissible warning with a retry
        // and keeps the previous clean image.
        throw error instanceof Error ? error : new Error(String(error));
      }
    },
    [replaceResult, resultsRef],
  );

  return {
    resolveMaskRegion,
    retryRegion,
    cleanupResidues,
  };
}
