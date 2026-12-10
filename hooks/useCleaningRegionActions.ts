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
import { buildResidueMask, type PromilleBox } from "@/lib/cleaning/residueMask";
import { textEvidenceIdentity } from "@/lib/cleaning/backgroundRemnantInspection";
import { undoManager } from "@/lib/undoManager";
import type { LRUMap } from "@/lib/lruMap";
import { assertMatchingImageDimensions } from "@/lib/translationPipeline";
import {
  buildPreparedIdentity,
  findRecoveredRegionId,
  fingerprintBlob,
  intersectMaskWithRegion,
  PollingCancelled,
  regionAliasKey,
  type CleaningHookError,
  type PageCleaningResult,
  type PageRemnantReview,
  type PageRemnantTextEvidence,
} from "@/lib/cleaning/cleaningHelpers";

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
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (pagesRef, pageIdsRef, resultsRef, pageTokensRef, inspectionTokensRef, textEvidenceRef, sessionActiveRef, cleaningHistoryHoldersRef) have stable identities across renders.
  }, [inspectPageRemnants, replaceResult, persistCleaningResult]);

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
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (pageUrlRef, resultsRef, regionAliasRef) have stable identities across renders.
  }, [cleanPage]);

  const applyLocalProtectRegion = useCallback(
    async (
      pageUrl: string,
      current: PageCleaningResult,
      region: CleaningRegion,
      mask: Blob,
      token: number,
    ): Promise<PageCleaningResult> => {
      if (!current.cleanBlob || current.width <= 0 || current.height <= 0) {
        throw new Error("Local cleaning assets are unavailable for restoring.");
      }
      const sourceResponse = await fetch(pageUrl, { cache: "no-store" });
      if (!sourceResponse.ok) {
        throw new Error("Original page image is unavailable for restoring.");
      }
      const sourceBlob = await sourceResponse.blob();
      const width = current.width;
      const height = current.height;

      const readImageData = async (blob: Blob | undefined, fillBlack = false): Promise<ImageData> => {
        if (!blob) {
          const blank = new ImageData(new Uint8ClampedArray(width * height * 4), width, height);
          if (fillBlack) {
            for (let i = 3; i < blank.data.length; i += 4) blank.data[i] = 255;
          }
          return blank;
        }
        const bitmap = await createImageBitmap(blob);
        try {
          assertMatchingImageDimensions({ width, height }, { width: bitmap.width, height: bitmap.height });
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          try {
            const context = canvas.getContext("2d");
            if (!context) throw new Error("Cannot read image data for local restore.");
            context.drawImage(bitmap, 0, 0);
            return context.getImageData(0, 0, width, height);
          } finally {
            canvas.width = 0;
            canvas.height = 0;
          }
        } finally {
          bitmap.close();
        }
      };

      const encodePngBlob = async (data: ImageData): Promise<Blob> => {
        const canvas = document.createElement("canvas");
        canvas.width = data.width;
        canvas.height = data.height;
        try {
          const context = canvas.getContext("2d");
          if (!context) throw new Error("Cannot encode restored image.");
          context.putImageData(data, 0, 0);
          return await new Promise<Blob>((resolve, reject) =>
            canvas.toBlob(
              (blob) => (blob ? resolve(blob) : reject(new Error("Cannot save restored image."))),
              "image/png",
            ),
          );
        } finally {
          canvas.width = 0;
          canvas.height = 0;
        }
      };

      const [sourceData, cleanData, submittedMaskData, eligibleData, reviewData, protectedData] =
        await Promise.all([
          readImageData(sourceBlob),
          readImageData(current.cleanBlob),
          readImageData(mask),
          readImageData(current.maskBlob, true),
          readImageData(current.reviewMaskBlob, true),
          readImageData(current.protectedMaskBlob, true),
        ]);

      const rect = region.rect;
      const yStart = Math.max(0, rect.y);
      const yEnd = Math.min(height, rect.y + rect.height);
      const xStart = Math.max(0, rect.x);
      const xEnd = Math.min(width, rect.x + rect.width);

      let selectedCount = 0;
      for (let y = yStart; y < yEnd; y++) {
        for (let x = xStart; x < xEnd; x++) {
          const offset = (y * width + x) * 4;
          if (submittedMaskData.data[offset] > 0 && submittedMaskData.data[offset + 3] > 0) {
            selectedCount++;
            cleanData.data[offset] = sourceData.data[offset];
            cleanData.data[offset + 1] = sourceData.data[offset + 1];
            cleanData.data[offset + 2] = sourceData.data[offset + 2];
            cleanData.data[offset + 3] = sourceData.data[offset + 3];

            eligibleData.data[offset] = 0;
            eligibleData.data[offset + 1] = 0;
            eligibleData.data[offset + 2] = 0;
            eligibleData.data[offset + 3] = 255;

            reviewData.data[offset] = 0;
            reviewData.data[offset + 1] = 0;
            reviewData.data[offset + 2] = 0;
            reviewData.data[offset + 3] = 255;

            protectedData.data[offset] = 255;
            protectedData.data[offset + 1] = 255;
            protectedData.data[offset + 2] = 255;
            protectedData.data[offset + 3] = 255;
          }
        }
      }

      if (selectedCount === 0) {
        throw new Error("authorized mask is empty");
      }

      let hasRemainingEligible = false;
      for (let y = yStart; y < yEnd && !hasRemainingEligible; y++) {
        for (let x = xStart; x < xEnd; x++) {
          const offset = (y * width + x) * 4;
          if (eligibleData.data[offset] > 16 && eligibleData.data[offset + 3] > 0) {
            hasRemainingEligible = true;
            break;
          }
        }
      }

      const partialRestore = current.cleaningMode === "all-text" && hasRemainingEligible;
      const updatedRegions = current.regions.map((item) =>
        item.id === region.id
          ? {
              ...item,
              status: partialRestore ? item.status : ("preserved" as const),
              textRole: partialRestore ? item.textRole : ("protected" as const),
              automaticAction: partialRestore ? item.automaticAction : ("preserve" as const),
              textConfirmed: partialRestore ? item.textConfirmed : false,
              maskApproved: false,
              approvalRevision: null,
              protectionReasons: partialRestore
                ? item.protectionReasons
                : (item.protectionReasons ?? []).filter((reason) => reason !== "low-confidence"),
              confidence: partialRestore ? item.confidence : Math.max(item.confidence ?? 0.95, 0.95),
            }
          : item,
      );
      const awaitingReview = updatedRegions.some(
        (item) => item.status === "needs_review" && item.automaticAction === "clean",
      );

      const nextCleanBlob = await encodePngBlob(cleanData);
      const nextMaskBlob = await encodePngBlob(eligibleData);
      const nextReviewBlob = await encodePngBlob(reviewData);
      const nextProtectedBlob = await encodePngBlob(protectedData);

      const maskFingerprint = await fingerprintBlob(nextMaskBlob);
      const nextCleanUrl = URL.createObjectURL(nextCleanBlob);
      const nextMaskUrl = URL.createObjectURL(nextMaskBlob);
      const nextReviewUrl = URL.createObjectURL(nextReviewBlob);
      const nextProtectedUrl = URL.createObjectURL(nextProtectedBlob);

      const nextResult: PageCleaningResult = {
        ...current,
        cleanAsset: nextCleanUrl,
        maskAsset: nextMaskUrl,
        reviewMaskAsset: nextReviewUrl,
        protectedMaskAsset: nextProtectedUrl,
        cleanUrl: nextCleanUrl,
        maskUrl: nextMaskUrl,
        reviewMaskUrl: nextReviewUrl,
        protectedMaskUrl: nextProtectedUrl,
        cleanBlob: nextCleanBlob,
        maskBlob: nextMaskBlob,
        reviewMaskBlob: nextReviewBlob,
        protectedMaskBlob: nextProtectedBlob,
        maskFingerprint,
        regions: updatedRegions,
        awaitingReview,
        preparedIdentity: current.sourceFingerprint
          ? buildPreparedIdentity(
              current.sourceFingerprint,
              maskFingerprint,
              current.pipelineVersion,
              updatedRegions,
              current.cleaningMode,
            )
          : undefined,
      };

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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (pagesRef, pageTokensRef, setProgressState) have stable identities across renders.
    [inspectPageRemnants, persistCleaningResult, replaceResult, revokeResult],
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (pageUrlRef, resultsRef, pageTokensRef, remnantReviewsRef, inspectionOriginalsRef, regionAliasRef, cancelOnPageChangeRef, activeRequestRef, setProgressState, setError) have stable identities across renders.
    [applyLocalProtectRegion, cleanPage, confirmArtworkCandidate, handleFailure, runJob, pushCleaningHistory],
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
      let width = 0;
      let height = 0;
      let cleanLuma: Uint8ClampedArray;
      let sourceLuma: Uint8ClampedArray;
      try {
        const toLuma = async (blob: Blob): Promise<Uint8ClampedArray> => {
          const bitmap = await createImageBitmap(blob);
          const canvas = document.createElement("canvas");
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("2d context unavailable");
          ctx.drawImage(bitmap, 0, 0);
          const size = { w: bitmap.width, h: bitmap.height };
          bitmap.close?.();
          const data = ctx.getImageData(0, 0, size.w, size.h).data;
          const luma = new Uint8ClampedArray(size.w * size.h);
          for (let i = 0; i < luma.length; i++) {
            luma[i] =
              (data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114) | 0;
          }
          return luma;
        };
        const sourceResponse = await fetch(pageUrl, { cache: "no-store" });
        if (!sourceResponse.ok) return undefined;
        sourceLuma = await toLuma(await sourceResponse.blob());
        // Dimensions come from the cleaned blob (same page geometry).
        const bitmap = await createImageBitmap(current.cleanBlob);
        width = bitmap.width;
        height = bitmap.height;
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return undefined;
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close?.();
        const data = ctx.getImageData(0, 0, width, height).data;
        cleanLuma = new Uint8ClampedArray(width * height);
        for (let i = 0; i < cleanLuma.length; i++) {
          cleanLuma[i] =
            (data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114) | 0;
        }
      } catch {
        return undefined;
      }
      const { mask, pixels } = buildResidueMask(cleanLuma, sourceLuma, width, height, boxes);
      if (pixels < 200) return undefined; // nothing meaningful to sweep
      const maskCanvas = document.createElement("canvas");
      maskCanvas.width = width;
      maskCanvas.height = height;
      const maskCtx = maskCanvas.getContext("2d");
      if (!maskCtx) return undefined;
      const frame = maskCtx.createImageData(width, height);
      for (let i = 0; i < mask.length; i++) {
        frame.data[i * 4] = 255;
        frame.data[i * 4 + 1] = 255;
        frame.data[i * 4 + 2] = 255;
        frame.data[i * 4 + 3] = mask[i];
      }
      maskCtx.putImageData(frame, 0, 0);
      const maskBlob = await new Promise<Blob | null>((resolve) =>
        maskCanvas.toBlob(resolve, "image/png"),
      );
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Verbatim monolith deps; omitted ref/setter options (resultsRef) have stable identities across renders.
    [replaceResult],
  );

  return {
    resolveMaskRegion,
    retryRegion,
    cleanupResidues,
  };
}
