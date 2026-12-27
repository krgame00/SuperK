import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LRUMap } from "@/lib/lruMap";
import { useReviewRepairActions } from "@/lib/translation/reviewRepair";
import { createPageTargetIdentity } from "@/lib/translation/pageEligibility";
import type { TranslatedBubble } from "@/lib/overlay/overlayTypes";

describe("useReviewRepairActions immutability and stale render eviction", () => {
  it("clones updated bubble in confirmPointReview and evicts stale cache when re-render rejects", async () => {
    const pageUrl = "blob:http://127.0.0.1:3000/page-review";
    const originalBubble: TranslatedBubble = {
      t: "สวัสดี",
      translated: "สวัสดี",
      original_text: "Hello",
      translationReview: {
        status: "suggested",
        sourceText: "Hello",
        reviewedText: "สวัสดี",
        suggestion: "หวัดดี",
      },
    };
    const originalList = [originalBubble];
    const bubbleCacheRef = { current: new Map([[pageUrl, originalList]]) };
    const translatedImageCacheRef = { current: new LRUMap<string, string>(4) };
    translatedImageCacheRef.current.set(pageUrl, "data:image/png;base64,stale");
    const setActiveBubbles = vi.fn();
    const setTranslatedImages = vi.fn();
    const renderAndCacheTranslation = vi.fn().mockRejectedValue(new Error("canvas failed"));
    const markPageDirty = vi.fn();

    const { result } = renderHook(() =>
      useReviewRepairActions({
        bubbleCacheRef,
        translatedImageCacheRef,
        activePageRef: { current: pageUrl },
        pageTargetCacheRef: { current: new Map([[pageUrl, createPageTargetIdentity("th")!]]) },
        glossaryRef: { current: [] },
        bookRepairAbortRef: { current: null },
        pagesRef: { current: [pageUrl] },
        preparedSourceFingerprintsRef: { current: new Map([[pageUrl, "a".repeat(64)]]) },
        translationOperationLockRef: { current: false },
        getCleanedPageUrlRef: { current: undefined },
        activeBubbles: originalList,
        setActiveBubbles,
        setTranslatedImages,
        targetLang: "th",
        userApiKey: "",
        modelPreference: { engine: "auto" },
        allowPreviewModels: false,
        glossary: [],
        isTranslating: false,
        isTranslatingAll: false,
        markPageDirty,
        getPageSourceRevision: () => "a".repeat(64),
        getPageTargetLanguage: () => "th",
        renderAndCacheTranslation,
        setCacheRevision: vi.fn(),
      }),
    );

    await act(async () => {
      const ok = result.current.confirmPointReview(pageUrl, 0, true);
      expect(ok).toBe(true);
      await Promise.resolve();
    });

    // Original bubble reference remains untouched.
    expect(originalBubble.t).toBe("สวัสดี");
    expect(originalBubble.translationReview?.status).toBe("suggested");

    // Updated cache and active state contain the cloned bubble with suggestion applied.
    const nextList = bubbleCacheRef.current.get(pageUrl)!;
    expect(nextList).not.toBe(originalList);
    expect(nextList[0]).not.toBe(originalBubble);
    expect(nextList[0].t).toBe("หวัดดี");
    expect(nextList[0].translationReview?.status).toBe("accepted");
    expect(setActiveBubbles).toHaveBeenCalledWith(nextList);

    // Failed re-render evicts the stale translated image cache entry.
    expect(translatedImageCacheRef.current.has(pageUrl)).toBe(false);
    expect(setTranslatedImages).toHaveBeenCalled();
  });
});
