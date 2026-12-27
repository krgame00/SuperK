"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { WorkspaceExportPage } from "@/lib/export/types";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import { EMPTY_BUBBLE_MAP } from "@/lib/translation/observableBubbleMap";
import {
  buildDuplicateInfoByIndex,
  cloneBubblesForPeer,
  computeBubbleTextSignature,
  findDuplicatePageGroups,
  getPageStableKey,
} from "@/lib/workspace/duplicateImageDetector";

export interface UseDuplicatePageManagerOptions {
  pages: WorkspaceExportPage[];
  setPages: Dispatch<SetStateAction<WorkspaceExportPage[]>>;
  currentPage: number;
  bubbleCacheRef: MutableRefObject<Map<string, TranslatedBubble[]>>;
  bubbleCacheSnapshot?: ReadonlyMap<string, TranslatedBubble[]>;
  translationCacheRevision: number;
  setActiveBubbles?: (bubbles: TranslatedBubble[]) => void;
  onPageBubblesSynced?: (pageUrl: string, bubbles: TranslatedBubble[]) => void;
  onDeletePage: (index: number) => void;
}

export function useDuplicatePageManager({
  pages,
  setPages,
  currentPage,
  bubbleCacheRef,
  bubbleCacheSnapshot,
  translationCacheRevision,
  setActiveBubbles,
  onPageBubblesSynced,
  onDeletePage,
}: UseDuplicatePageManagerOptions) {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [promptedSignatures, setPromptedSignatures] = useState<Set<string>>(() => new Set());
  const lastSignatureByPageUrlRef = useRef<Map<string, string>>(new Map());
  const isSyncingRef = useRef(false);

  const duplicateGroups = useMemo(() => findDuplicatePageGroups(pages), [pages]);

  const duplicateInfoByIndex = useMemo(() => {
    void translationCacheRevision;
    return buildDuplicateInfoByIndex(pages, bubbleCacheSnapshot ?? EMPTY_BUBBLE_MAP);
  }, [pages, bubbleCacheSnapshot, translationCacheRevision]);

  // Alert user immediately when newly imported pages introduce unresolved duplicate groups.
  if (duplicateGroups.length === 0) {
    if (promptedSignatures.size > 0) {
      setPromptedSignatures(new Set());
    }
  } else {
    const newSignatures: string[] = [];
    for (const group of duplicateGroups) {
      const unresolvedIndices = group.duplicateIndices.filter(
        (idx) => !pages[idx]?.duplicatePolicy,
      );
      if (unresolvedIndices.length === 0) continue;
      const groupSignature = `${group.hash}:${unresolvedIndices.map((idx) => getPageStableKey(pages[idx])).join(",")}`;
      if (!promptedSignatures.has(groupSignature)) {
        newSignatures.push(groupSignature);
      }
    }
    if (newSignatures.length > 0) {
      const next = new Set(promptedSignatures);
      for (const sig of newSignatures) next.add(sig);
      setPromptedSignatures(next);
      setIsModalOpen(true);
    }
  }

  // Keep linked "shared" duplicate pages synchronized when one page's translation changes.
  useEffect(() => {
    if (isSyncingRef.current) return;
    if (duplicateGroups.length === 0) return;

    const cache = bubbleCacheRef.current;
    const prevSigs = lastSignatureByPageUrlRef.current;
    const changedUrls: string[] = [];

    for (const page of pages) {
      const sig = computeBubbleTextSignature(cache.get(page.url));
      const prev = prevSigs.get(page.url);
      if (prev !== undefined && prev !== sig) {
        changedUrls.push(page.url);
      }
      prevSigs.set(page.url, sig);
    }

    if (changedUrls.length === 0) return;

    const changedSet = new Set(changedUrls);
    isSyncingRef.current = true;
    try {
      for (const group of duplicateGroups) {
        const sharedIndices = [
          group.canonicalIndex,
          ...group.duplicateIndices.filter(
            (idx) => pages[idx]?.duplicatePolicy === "shared",
          ),
        ];
        if (sharedIndices.length < 2) continue;

        const sourceIdx = sharedIndices.find((idx) =>
          changedSet.has(pages[idx].url),
        );
        if (sourceIdx === undefined) continue;

        const sourceUrl = pages[sourceIdx].url;
        const sourceBubbles = cache.get(sourceUrl);
        if (!sourceBubbles) continue;
        const sourceSig = computeBubbleTextSignature(sourceBubbles);

        for (const targetIdx of sharedIndices) {
          if (targetIdx === sourceIdx) continue;
          const targetUrl = pages[targetIdx].url;
          const targetSig = computeBubbleTextSignature(cache.get(targetUrl));
          if (targetSig === sourceSig) continue;

          const cloned = cloneBubblesForPeer(sourceBubbles);
          cache.set(targetUrl, cloned);
          prevSigs.set(targetUrl, sourceSig);
          onPageBubblesSynced?.(targetUrl, cloned);
          if (targetIdx === currentPage) {
            setActiveBubbles?.(cloned);
          }
        }
      }
    } finally {
      isSyncingRef.current = false;
    }
  }, [
    pages,
    currentPage,
    duplicateGroups,
    bubbleCacheRef,
    translationCacheRevision,
    setActiveBubbles,
    onPageBubblesSynced,
  ]);

  const handleShareTranslation = useCallback(
    (canonicalIndex: number, duplicateIndex: number) => {
      const canonicalPage = pages[canonicalIndex];
      const duplicatePage = pages[duplicateIndex];
      if (!canonicalPage || !duplicatePage) return;

      const canonicalKey = getPageStableKey(canonicalPage);
      const cache = bubbleCacheRef.current;
      const canonicalBubbles = cache.get(canonicalPage.url) ?? [];
      const duplicateBubbles = cache.get(duplicatePage.url) ?? [];

      // Never discard existing translation work: copy from whichever side has translations.
      if (canonicalBubbles.length > 0) {
        const cloned = cloneBubblesForPeer(canonicalBubbles);
        cache.set(duplicatePage.url, cloned);
        lastSignatureByPageUrlRef.current.set(
          duplicatePage.url,
          computeBubbleTextSignature(cloned),
        );
        onPageBubblesSynced?.(duplicatePage.url, cloned);
        if (duplicateIndex === currentPage) {
          setActiveBubbles?.(cloned);
        }
      } else if (duplicateBubbles.length > 0) {
        const cloned = cloneBubblesForPeer(duplicateBubbles);
        cache.set(canonicalPage.url, cloned);
        lastSignatureByPageUrlRef.current.set(
          canonicalPage.url,
          computeBubbleTextSignature(cloned),
        );
        onPageBubblesSynced?.(canonicalPage.url, cloned);
        if (canonicalIndex === currentPage) {
          setActiveBubbles?.(cloned);
        }
      }

      setPages((prev) =>
        prev.map((page, idx) =>
          idx === duplicateIndex
            ? {
                ...page,
                duplicatePolicy: "shared",
                duplicateOfPageId: canonicalKey,
              }
            : page,
        ),
      );
    },
    [
      pages,
      currentPage,
      bubbleCacheRef,
      setPages,
      setActiveBubbles,
      onPageBubblesSynced,
    ],
  );

  const handleSeparateTranslation = useCallback(
    (duplicateIndex: number) => {
      setPages((prev) =>
        prev.map((page, idx) =>
          idx === duplicateIndex
            ? {
                ...page,
                duplicatePolicy: "independent",
                duplicateOfPageId: undefined,
              }
            : page,
        ),
      );
    },
    [setPages],
  );

  const handleDeleteDuplicatePage = useCallback(
    (duplicateIndex: number) => {
      onDeletePage(duplicateIndex);
    },
    [onDeletePage],
  );

  const openDuplicateModal = useCallback(() => {
    setIsModalOpen(true);
  }, []);

  const closeDuplicateModal = useCallback(() => {
    setIsModalOpen(false);
  }, []);

  return {
    duplicateGroups,
    duplicateInfoByIndex,
    isDuplicateModalOpen: isModalOpen,
    openDuplicateModal,
    closeDuplicateModal,
    handleShareTranslation,
    handleSeparateTranslation,
    handleDeleteDuplicatePage,
  };
}
