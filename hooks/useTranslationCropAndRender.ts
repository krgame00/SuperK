"use client";

import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { readTranslationResponse } from "@/lib/translation/requestError";
import { applyTranslationOverlay } from "@/lib/translationOverlay";
import { runElementOverlayCleanup } from "@/lib/overlay/overlayLifecycle";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import type { SfxMode } from "@/lib/translation/sfxPolicy";
import { prepareNewSourceSizing } from "@/lib/sourceTextSizeClient";
import type { LRUMap } from "@/lib/lruMap";
import { parseLLMJSON } from "@/lib/parseLLMJSON";
import { LANGUAGE_POLICY_VERSION, normalizeTargetTranslationPayload } from "@/lib/languagePolicy";
import { createPageTargetIdentity, type PageTargetIdentity } from "@/lib/translation/pageEligibility";
import { auditBubbleWithPersona } from "@/lib/proofreading/personaGuard";
import type { PageCleaningResult } from "./useCleaning";
import { collectPreviousPagesContext } from "@/lib/translation/crossPageContext";
import { composeTranslationContext } from "@/lib/storyContextStore";
import {
  waitForImageReady,
  enrichBubblesWithColorProfiles,
} from "@/lib/translation/runtimeHelpers";
import { readBlobAsDataUrl } from "@/lib/translation/imageCompression";
import { reviewApiKeyProvider, type TranslationTextStyle } from "@/hooks/useTranslationPreferences";
import { isAutoFitBubbleContourEnabled } from "@/lib/state/contourFitSetting";
import type { ModelPreference } from "@/lib/translation/modelPreference";
import type { GlossaryEntry } from "@/lib/translation/glossary";
import type { PronounRelation } from "@/lib/translation/pronounMatrix";

export interface UseTranslationCropAndRenderOptions {
  pages: string[];
  pagesRef: MutableRefObject<string[]>;
  currentPage: number;
  viewMode: "single" | "scroll";
  activeBubbles: TranslatedBubble[];
  setActiveBubbles: Dispatch<SetStateAction<TranslatedBubble[]>>;
  activePageRef: MutableRefObject<string>;
  bubbleCacheRef: MutableRefObject<Map<string, TranslatedBubble[]>>;
  pageTargetCacheRef: MutableRefObject<Map<string, PageTargetIdentity>>;
  translatedImageCacheRef: MutableRefObject<LRUMap<string, string>>;
  setTranslatedImages: Dispatch<SetStateAction<Map<string, string>>>;
  renderedOutputEvidenceRef: MutableRefObject<Map<string, { url: string; signature: string; backgroundUrl: string }>>;
  renderedSignature: (pageUrl: string, bubbles: TranslatedBubble[], backgroundUrl: string) => string;
  pageRevisionsRef: MutableRefObject<Map<string, number>>;
  completedPagesRef: MutableRefObject<Set<string>>;
  suppressedOverlayPagesRef: MutableRefObject<Set<string>>;
  cleaningResultsByPageRef: MutableRefObject<Map<string, PageCleaningResult> | undefined>;
  targetLangRef: MutableRefObject<string>;
  sfxModeRef: MutableRefObject<SfxMode>;
  textStyleRef: MutableRefObject<TranslationTextStyle>;
  glossaryRef: MutableRefObject<GlossaryEntry[]>;
  pronounMatrixRef: MutableRefObject<PronounRelation[]>;
  sourceLang: string;
  modelPreference: ModelPreference;
  userApiKey: string;
  allowPreviewModels: boolean;
  setIsTranslating: Dispatch<SetStateAction<boolean>>;
  setTranslationResult: Dispatch<SetStateAction<string | null>>;
  setShowTranslate: Dispatch<SetStateAction<boolean>>;
  setCacheRevision: Dispatch<SetStateAction<number>>;
  getPageRevision: (pageUrl: string) => number;
  markPageDirty: (pageUrl: string, evictRenderCache?: boolean) => void;
}

export function useTranslationCropAndRender({
  pages,
  pagesRef,
  currentPage,
  viewMode,
  activeBubbles,
  setActiveBubbles,
  activePageRef,
  bubbleCacheRef,
  pageTargetCacheRef,
  translatedImageCacheRef,
  setTranslatedImages,
  renderedOutputEvidenceRef,
  renderedSignature,
  pageRevisionsRef,
  completedPagesRef,
  suppressedOverlayPagesRef,
  cleaningResultsByPageRef,
  targetLangRef,
  sfxModeRef,
  textStyleRef,
  glossaryRef,
  pronounMatrixRef,
  sourceLang,
  modelPreference,
  userApiKey,
  allowPreviewModels,
  setIsTranslating,
  setTranslationResult,
  setShowTranslate,
  setCacheRevision,
  getPageRevision,
  markPageDirty,
}: UseTranslationCropAndRenderOptions) {
  const sizeNewTranslatedBubbles = async (bubbles: TranslatedBubble[], originalUrl: string, signal?: AbortSignal) => {
    const revision = pageRevisionsRef.current.get(originalUrl);
    const ownsPage = () => !signal?.aborted && pagesRef.current.includes(originalUrl)
      && pageRevisionsRef.current.get(originalUrl) === revision;
    if (!ownsPage()) return false;
    const original = await waitForImageReady(originalUrl, 2000).catch(() => document.createElement('img'));
    if (!ownsPage()) return false;
    await prepareNewSourceSizing(bubbles, original, textStyleRef.current.fontFamily || 'Itim, sans-serif');
    // Best-effort contour scanline ratio extraction when original image dimensions are available
    if (isAutoFitBubbleContourEnabled() && original.naturalWidth > 0 && original.naturalHeight > 0 && bubbles.length > 0) {
      try {
        const iw = original.naturalWidth;
        const ih = original.naturalHeight;
        const preloadedRegions = cleaningResultsByPageRef.current?.get(originalUrl)?.regions ?? [];
        const validIndices: number[] = [];
        const boxes: Array<[number, number, number, number]> = [];
        bubbles.forEach((b, idx) => {
          if (Array.isArray(b.box) && b.box.length === 4 && !b.isInvalidBox) {
            const [ymin, xmin, ymax, xmax] = b.box;
            const x = Math.max(0, Math.round((xmin / 1000) * iw));
            const y = Math.max(0, Math.round((ymin / 1000) * ih));
            const w = Math.max(8, Math.round(((xmax - xmin) / 1000) * iw));
            const h = Math.max(8, Math.round(((ymax - ymin) / 1000) * ih));

            // Fast-path: Check if pre-extracted scanline_ratios exist in preloadedRegions
            let matchedRatios: number[] | undefined;
            for (const r of preloadedRegions) {
              if (r.scanlineRatios && r.scanlineRatios.length > 0) {
                const rx0 = r.rect.x;
                const ry0 = r.rect.y;
                const rx1 = r.rect.x + r.rect.width;
                const ry1 = r.rect.y + r.rect.height;
                const ix0 = Math.max(x, rx0);
                const iy0 = Math.max(y, ry0);
                const ix1 = Math.min(x + w, rx1);
                const iy1 = Math.min(y + h, ry1);
                const interW = Math.max(0, ix1 - ix0);
                const interH = Math.max(0, iy1 - iy0);
                const interArea = interW * interH;
                if (interArea > 0) {
                  const bubbleArea = w * h;
                  const regionArea = r.rect.width * r.rect.height;
                  const overlapRatio = interArea / Math.min(bubbleArea, regionArea);
                  if (overlapRatio > 0.45) {
                    matchedRatios = r.scanlineRatios;
                    break;
                  }
                }
              }
            }

            if (matchedRatios) {
              b.scanlineRatios = matchedRatios;
            } else {
              validIndices.push(idx);
              boxes.push([x, y, w, h]);
            }
          }
        });
        if (boxes.length > 0 && typeof fetch === "function" && originalUrl.startsWith("blob:")) {
          const blobRes = await fetch(originalUrl);
          if (blobRes.ok) {
            const imgBlob = await blobRes.blob();
            const { detectBubbleProfiles } = await import("@/lib/cleaning/client");
            const profiles = await detectBubbleProfiles(imgBlob, boxes, 20, signal);
            for (const prof of profiles) {
              const targetIdx = validIndices[prof.text_box_id];
              if (targetIdx !== undefined && bubbles[targetIdx] && Array.isArray(prof.scanline_ratios)) {
                bubbles[targetIdx].scanlineRatios = prof.scanline_ratios;
              }
            }
          }
        }
      } catch {
        // Fallback to analytical ellipse chord ratios when local cleaner service is offline or in unit tests
      }
    }
    return ownsPage();
  };

  const translateCrop = async (cropBox: { x: number, y: number, w: number, h: number }, cropBase64: string, fullWidth: number, fullHeight: number) => {
    const pageUrl = pages[currentPage];
    const jobTargetIdentity = createPageTargetIdentity(targetLangRef.current);
    const existingTarget = pageTargetCacheRef.current.get(pageUrl);
    if (!jobTargetIdentity || (activeBubbles.length > 0 && (!existingTarget || existingTarget.targetId !== jobTargetIdentity.targetId || existingTarget.policyVersion !== jobTargetIdentity.policyVersion))) {
      setTranslationResult("❌ ภาษาของจุดใหม่ต้องตรงกับภาษาที่บันทึกไว้ของหน้า กรุณาแปลทั้งหน้าเพื่อเปลี่ยนภาษา");
      return;
    }
    const targetLang = jobTargetIdentity.targetId;
    const basePointContext = collectPreviousPagesContext(
      pagesRef.current,
      currentPage,
      (url) => bubbleCacheRef.current.get(url),
    );
    const pointContext = composeTranslationContext(basePointContext, currentPage);
    setIsTranslating(true);
    setTranslationResult("กำลังแปลเฉพาะจุดที่เลือก...");
    const cropController = new AbortController();
    const cropTimer = setTimeout(() => cropController.abort(), 60_000);
    try {
      const res = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: cropController.signal,
        body: JSON.stringify({
          imageBase64: cropBase64,
          mimeType: "image/jpeg",
          targetLang,
          sourceLang,
          modelPreference,
          apiKey: userApiKey,
          allowPreview: allowPreviewModels, isRetry: true, glossary: glossaryRef.current, pronounMatrix: pronounMatrixRef.current,
          policy: { sfx: sfxModeRef.current },
          context: pointContext || undefined,
        }),
      });
      clearTimeout(cropTimer);
      const data = await readTranslationResponse<{ text: string }>(res);
      const rawParsed = (data.text ? parseLLMJSON(data.text) : data) as
        | ({ bubbles?: unknown[] } & Record<string, unknown>)
        | null;
      const parsed = rawParsed
        ? normalizeTargetTranslationPayload(rawParsed as { bubbles?: TranslatedBubble[] }, targetLang)
        : null;
      if (!parsed || !parsed.bubbles || parsed.bubbles.length === 0) {
        setTranslationResult("❌ ไม่พบข้อความในจุดที่เลือก");
        return;
      }

      const personaAuditedBubbles =
        pronounMatrixRef.current && pronounMatrixRef.current.length > 0
          ? (parsed.bubbles as TranslatedBubble[]).map(
              (b) => auditBubbleWithPersona(b, pronounMatrixRef.current).bubble,
            )
          : (parsed.bubbles as TranslatedBubble[]);

      const newBubbles = personaAuditedBubbles.map((b: TranslatedBubble) => {
        if (!b.box || b.box.length !== 4) return b;
        const cropYminPx = (b.box[0] / 1000) * cropBox.h;
        const cropXminPx = (b.box[1] / 1000) * cropBox.w;
        const cropYmaxPx = (b.box[2] / 1000) * cropBox.h;
        const cropXmaxPx = (b.box[3] / 1000) * cropBox.w;
        return {
          ...b,
          box: [
            ((cropBox.y + cropYminPx) / fullHeight) * 1000,
            ((cropBox.x + cropXminPx) / fullWidth) * 1000,
            ((cropBox.y + cropYmaxPx) / fullHeight) * 1000,
            ((cropBox.x + cropXmaxPx) / fullWidth) * 1000
          ],
          isManual: true
        };
      });

      const coloredNewBubbles = await enrichBubblesWithColorProfiles(
        newBubbles,
        pages[currentPage],
      );
      if (!await sizeNewTranslatedBubbles(coloredNewBubbles, pages[currentPage])) return;
      const updatedBubbles = [...activeBubbles, ...coloredNewBubbles];
      bubbleCacheRef.current.set(pages[currentPage], updatedBubbles);
      pageTargetCacheRef.current.set(pageUrl, jobTargetIdentity);
      markPageDirty(pages[currentPage]);

      if (activePageRef.current === pages[currentPage]) {
        setActiveBubbles(updatedBubbles);
        applyTranslationOverlay({
          bubbles: updatedBubbles,
          viewMode,
          currentPage,
          setTranslationResult,
          onComplete: (dataUrl) => {
            translatedImageCacheRef.current.set(pages[currentPage], dataUrl);
            markPageDirty(pages[currentPage], false);
            setTranslatedImages(new Map(translatedImageCacheRef.current));
          },
          textStyleRef,
          pageKeyOverride: pages[currentPage],
          onBubblesMutated: () => markPageDirty(pages[currentPage]),
          targetLanguage: targetLang,
          reviewApiKeyProvider,
        });
        setTranslationResult("✅ แปลเฉพาะจุดสำเร็จ!");
      }
      completedPagesRef.current.add(pages[currentPage]);

    } catch (error: unknown) {
      setTranslationResult("❌ Error: " + (error instanceof Error ? error.message : String(error)));
    } finally {
      clearTimeout(cropTimer);
      setIsTranslating(false);
      setTimeout(() => setTranslationResult(null), 4000);
    }
  };

  const renderAndCacheTranslation = useCallback(
    async (
      bubbles: TranslatedBubble[],
      backgroundUrl: string,
      pageUrl: string,
      pageIndex: number,
      targetIdentity = pageTargetCacheRef.current.get(pageUrl),
      signal?: AbortSignal,
    ): Promise<void> => {
      if (targetIdentity) pageTargetCacheRef.current.set(pageUrl, targetIdentity);
      const startRevision = getPageRevision(pageUrl);
      const startStyle = JSON.stringify(textStyleRef.current);
      const bubbleRenderSnapshot = (list: TranslatedBubble[]) =>
        JSON.stringify(
          list.map((b) => [
            b.t,
            b.translated,
            b.original_text,
            b.deleted,
            b.rotation,
            b.isItalic ?? b.italic,
            b.layoutAdjustment?.rotation,
            b.layoutAdjustment?.isItalic,
            b.styleProfile?.bwContrastMode,
            b.styleProfile?.fill,
            b.styleProfile?.outline,
          ]),
        );
      const startText = bubbleRenderSnapshot(bubbles);
      const renderTarget = targetIdentity?.policyVersion === LANGUAGE_POLICY_VERSION ? targetIdentity.targetId : undefined;
      const offscreenContainer = document.createElement("div");
      offscreenContainer.dataset.translationOffscreen = pageUrl;
      offscreenContainer.style.cssText =
        "position:fixed;left:-100000px;top:0;pointer-events:none;";
      const image = document.createElement("img");
      image.src = backgroundUrl;
      offscreenContainer.appendChild(image);
      document.body.appendChild(offscreenContainer);

      try {
        await new Promise<void>((resolve, reject) => {
          let settled = false;
          const cleanup = () => clearTimeout(watchdog);
          const rejectOnce = (error: unknown) => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(error);
          };
          const complete = (dataUrl: string) => {
            if (settled) return;
            settled = true;
            cleanup();
            if (!pagesRef.current.includes(pageUrl) || getPageRevision(pageUrl) !== startRevision ||
              signal?.aborted ||
              JSON.stringify(textStyleRef.current) !== startStyle ||
              bubbleRenderSnapshot(bubbles) !== startText) {
              resolve();return;
            }
            bubbleCacheRef.current.set(pageUrl, bubbles);
            if (targetIdentity) pageTargetCacheRef.current.set(pageUrl, targetIdentity);
            translatedImageCacheRef.current.set(pageUrl, dataUrl);
            renderedOutputEvidenceRef.current.set(pageUrl,{url:dataUrl,backgroundUrl,signature:renderedSignature(pageUrl,bubbles,backgroundUrl)});
            markPageDirty(pageUrl, false);
            setTranslatedImages(new Map(translatedImageCacheRef.current));
            setCacheRevision((revision) => revision + 1);
            resolve();
          };
          const watchdog = setTimeout(
            () => rejectOnce(new Error("สร้างภาพคำแปลไม่สำเร็จ")),
            30_000,
          );
          void Promise.resolve()
            .then(() =>
              applyTranslationOverlay({
                bubbles,
                viewMode: "offscreen",
                autoOrganizeUnorganized: true,
                currentPage: pageIndex,
                setTranslationResult: () => {},
                onComplete: complete,
                textStyleRef,
                containerOverride: offscreenContainer,
                pageKeyOverride: pageUrl,
                targetLanguage: renderTarget,
                reviewApiKeyProvider,
              }),
            )
            .catch(rejectOnce);
        });
      } finally {
        image.onload = null;
        image.onerror = null;
        offscreenContainer.querySelectorAll(".tl-overlay,.tl-canvas").forEach((el) => {
          runElementOverlayCleanup(el);
        });
        offscreenContainer.querySelectorAll("canvas").forEach((c) => {
          c.width = 0;
          c.height = 0;
        });
        offscreenContainer.remove();
      }

      suppressedOverlayPagesRef.current.delete(pageUrl);
      if (activePageRef.current === pageUrl) {
        setActiveBubbles(bubbles);
        void applyTranslationOverlay({
          bubbles,
          viewMode,
          currentPage: pageIndex,
          setTranslationResult,
          textStyleRef,
          pageKeyOverride: pageUrl,
          onBubblesMutated: () => markPageDirty(pageUrl),
          targetLanguage: renderTarget,
          reviewApiKeyProvider,
        });
      }
    },
    [
      activePageRef,
      bubbleCacheRef,
      getPageRevision,
      markPageDirty,
      pageTargetCacheRef,
      pagesRef,
      renderedOutputEvidenceRef,
      renderedSignature,
      setActiveBubbles,
      setCacheRevision,
      setTranslatedImages,
      setTranslationResult,
      suppressedOverlayPagesRef,
      textStyleRef,
      translatedImageCacheRef,
      viewMode,
    ],
  );

  const cacheBackgroundOnly = useCallback(
    async (backgroundUrl: string, pageUrl: string, targetIdentity?: PageTargetIdentity): Promise<void> => {
      const response = await fetch(backgroundUrl);
      if (!response.ok) {
        throw new Error(`ไม่สามารถโหลดรูปภาพคลีนได้ (HTTP ${response.status})`);
      }
      const blob = await response.blob();
      const dataUrl = await readBlobAsDataUrl(blob);

      translatedImageCacheRef.current.set(pageUrl, dataUrl);
      bubbleCacheRef.current.set(pageUrl, []);
      if (targetIdentity) pageTargetCacheRef.current.set(pageUrl, targetIdentity);
      completedPagesRef.current.add(pageUrl);
      suppressedOverlayPagesRef.current.delete(pageUrl);
      markPageDirty(pageUrl, false);
      setTranslatedImages(new Map(translatedImageCacheRef.current));
      setCacheRevision((revision) => revision + 1);
      if (activePageRef.current === pageUrl) {
        setActiveBubbles([]);
        setTranslationResult("ไม่พบประโยคที่ต้องแปล");
        setShowTranslate(false);
      }
    },
    [
      activePageRef,
      bubbleCacheRef,
      completedPagesRef,
      markPageDirty,
      pageTargetCacheRef,
      setActiveBubbles,
      setCacheRevision,
      setShowTranslate,
      setTranslatedImages,
      setTranslationResult,
      suppressedOverlayPagesRef,
      translatedImageCacheRef,
    ],
  );

  return {
    sizeNewTranslatedBubbles,
    translateCrop,
    renderAndCacheTranslation,
    cacheBackgroundOnly,
  };
}
