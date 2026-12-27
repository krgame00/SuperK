import type { MutableRefObject } from "react";
import {
  buildPreparedIdentity,
  CURRENT_PIPELINE_VERSION,
  fingerprintBlob,
  safeRestoredRegions,
  type CleaningHookError,
  type PageCleaningResult,
} from "@/lib/cleaning/cleaningHelpers";
import type { RemnantConfirmationStore } from "@/lib/cleaning/remnantReview";
import type { LRUMap } from "@/lib/lruMap";
import {
  loadCleaningResultAssets,
  loadCleaningResultsMetadata,
} from "@/lib/projectStore";

export interface RestorePersistedCleaningParams {
  isActive: () => boolean;
  pagesRef: MutableRefObject<string[]>;
  pageIdsRef: MutableRefObject<Array<string | undefined> | undefined>;
  pageUrlRef: MutableRefObject<string | undefined>;
  resultsRef: MutableRefObject<Map<string, PageCleaningResult>>;
  confirmationsRef: MutableRefObject<RemnantConfirmationStore>;
  humanInspectionsRef: MutableRefObject<LRUMap<string, true>>;
  replaceResult: (pageUrl: string, next: PageCleaningResult) => void;
  revokeResult: (result: PageCleaningResult) => void;
  inspectPageRemnants: (pageUrl: string, result: PageCleaningResult, sourceBlob?: Blob) => Promise<void>;
  setError: (err: CleaningHookError | undefined) => void;
}

export async function restorePersistedCleaningResults({
  isActive,
  pagesRef,
  pageIdsRef,
  pageUrlRef,
  resultsRef,
  confirmationsRef,
  humanInspectionsRef,
  replaceResult,
  revokeResult,
  inspectPageRemnants,
  setError,
}: RestorePersistedCleaningParams): Promise<boolean> {
      let saved: Awaited<ReturnType<typeof loadCleaningResultsMetadata>>;
      try {
        saved = await loadCleaningResultsMetadata();
      } catch (error) {
        // A metadata store failure must not kill the whole session restore —
        // the affected pages simply reclean.
        console.warn("Failed to load cleaning results metadata; skipping clean restore", error);
        return false;
      }
      const orderedSaved = [...saved.entries()].sort(
        ([, a], [, b]) =>
          (b.revision ?? 0) - (a.revision ?? 0) ||
          (b.updatedAt ?? 0) - (a.updatedAt ?? 0),
      );
      for (const [savedUrl, metadata] of orderedSaved) {
        if (!isActive()) break;
        const targetUrl = pagesRef.current.includes(savedUrl)
          ? savedUrl
          : (metadata.pageId && pageIdsRef.current
            ? pagesRef.current[pageIdsRef.current.indexOf(metadata.pageId)]
            : undefined);
        if (
          !targetUrl ||
          !pagesRef.current.includes(targetUrl) ||
          resultsRef.current.has(targetUrl)
        ) {
          continue;
        }
        try {
          // A page URL can remain stable while its underlying image changes.
          // Verify the current source bytes before restoring a persisted clean
          // result; if the source cannot be read, safely leave it for reclean.
          if (!metadata.sourceFingerprint || !metadata.maskFingerprint || metadata.pipelineVersion !== CURRENT_PIPELINE_VERSION) {
            continue;
          }
          let sourceResponse: Response;
          try {
            sourceResponse = await fetch(targetUrl, { cache: "no-store" });
          } catch {
            continue;
          }
          if (!sourceResponse.ok) continue;
          const sourceBlob = await sourceResponse.blob();
          const sourceFingerprintValue = fingerprintBlob(sourceBlob);
          const sourceFingerprint = typeof sourceFingerprintValue === "string"
            ? sourceFingerprintValue
            : await sourceFingerprintValue;
          if (sourceFingerprint !== metadata.sourceFingerprint) continue;

          // Restoring with zero dimensions makes translationScope normalize
          // rects against zero (NaN boxes) and the page silently degrades to
          // clean-only — when dimensions are unusable, skip the fast path and
          // let the guarded hydration path below run instead.
          const canUseFastPath = !!metadata.width && !!metadata.height
            && metadata.width > 0 && metadata.height > 0;

          // Fast Path: Check if cleaning image blobs were persisted locally in IndexedDB!
          const localAssets = canUseFastPath
            ? await loadCleaningResultAssets(metadata)
            : null;
          if (localAssets && localAssets.cleanBlob && localAssets.maskBlob &&
            await fingerprintBlob(localAssets.maskBlob) === metadata.maskFingerprint) {
            const cleanUrl = URL.createObjectURL(localAssets.cleanBlob);
            const maskUrl = URL.createObjectURL(localAssets.maskBlob);
            const reviewMaskUrl = localAssets.reviewMaskBlob ? URL.createObjectURL(localAssets.reviewMaskBlob) : maskUrl;
            const protectedMaskUrl = localAssets.protectedMaskBlob ? URL.createObjectURL(localAssets.protectedMaskBlob) : maskUrl;

            const restored: PageCleaningResult = {
              jobId: metadata.jobId,
              sourceHash: metadata.sourceHash,
              width: metadata.width ?? 0,
              height: metadata.height ?? 0,
              cleanAsset: cleanUrl,
              maskAsset: maskUrl,
              reviewMaskAsset: reviewMaskUrl,
              protectedMaskAsset: protectedMaskUrl,
              regions: safeRestoredRegions(metadata.regions),
              timingsMs: metadata.timingsMs ?? {},
              awaitingReview: metadata.awaitingReview ?? metadata.regions.some(
                (region) => region.status === "needs_review" && region.automaticAction === "clean",
              ),
              pipelineVersion: metadata.pipelineVersion,
              cleaningMode: metadata.cleaningMode ?? "safe",
              cleanUrl,
              maskUrl,
              reviewMaskUrl,
              protectedMaskUrl,
              cleanBlob: localAssets.cleanBlob,
              maskBlob: localAssets.maskBlob ?? undefined,
              reviewMaskBlob: localAssets.reviewMaskBlob ?? undefined,
              protectedMaskBlob: localAssets.protectedMaskBlob ?? undefined,
              sourceFingerprint: metadata.sourceFingerprint,
              maskFingerprint: metadata.maskFingerprint,
              preparedIdentity: metadata.sourceFingerprint
                ? buildPreparedIdentity(
                    metadata.sourceFingerprint,
                    metadata.maskFingerprint ?? "unknown-mask",
                    metadata.pipelineVersion,
                    safeRestoredRegions(metadata.regions),
                    metadata.cleaningMode,
                  )
                : undefined,
            };

            if (
              !isActive() ||
              !pagesRef.current.includes(targetUrl) ||
              resultsRef.current.has(targetUrl)
            ) {
              revokeResult(restored);
              if (!isActive()) return false;
              continue;
            }
            replaceResult(targetUrl, restored);
            // Restoring is local-only: the persisted revision-bound artwork
            // confirmations are re-seeded and the stored background is
            // inspected without any provider call and without altering pixels.
            if (metadata.artworkConfirmations?.length) {
              confirmationsRef.current.replacePage(targetUrl, metadata.artworkConfirmations);
            }
            for (const item of metadata.humanImageConfirmations ?? []) {
              if (item.sourceFingerprint === metadata.sourceFingerprint && item.maskFingerprint === metadata.maskFingerprint &&
                  /^[a-f0-9]{64}$/.test(item.sourceFingerprint) && item.revisionKey) {
                humanInspectionsRef.current.set(`${targetUrl}:${item.revisionKey}`, true);
              }
            }
            await inspectPageRemnants(targetUrl, restored, sourceBlob);
            continue;
          }

          // Opening saved work reads local evidence only. Missing assets remain unavailable.
          if (targetUrl === pageUrlRef.current) setError({ message: "Saved cleaning assets are unavailable.", recovery: "reclean" });
        } catch {
          if (isActive() && targetUrl === pageUrlRef.current) {
            setError({
              message: "Saved cleaning result is no longer available.",
              recovery: "reclean",
            });
          }
        }
      }
  return true;
}
