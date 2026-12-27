import type { MutableRefObject } from "react";
import type { PageCleaningResult } from "@/hooks/useCleaning";
import type { WorkspaceExportPage } from "./types";
import { readPageImageLayers } from "@/lib/editing/imageLayerStore";
import {
  convertExportBlobToFormat,
  exportImageBlob,
  exportImageFilename,
  normalizePageExportSource,
  resolvePageExportUrl,
  type ExportImageFormat,
} from "@/lib/export/pageSource";
import {
  getAskExportDirectory,
  getOrPickExportDirectory,
  isDirectoryPickerSupported,
  saveBlob,
  type DirectoryHandleLike,
} from "@/lib/export/saveLocation";
import { shouldReuseCachedTranslatedRender } from "@/lib/export/renderFreshness";
import { workspaceResourceManager } from "@/lib/lifecycle/workspaceResourceManager";
import {
  applyTranslationOverlay,
  type ExportCanvasMimeType,
  type OverlayTextStyle,
  type TranslatedBubble,
} from "@/lib/translationOverlay";

export interface RenderExportPageImageParams {
  pageUrl: string;
  index: number;
  pagesToRender: WorkspaceExportPage[];
  hasUnconfirmedReviewPage: (pages: WorkspaceExportPage[], index: number) => boolean;
  exportInputSignature: (pageUrl: string) => string;
  translatedImageCache: Map<string, string>;
  dirtyExportPages: Set<string>;
  bubbleCache: Map<string, TranslatedBubble[]>;
  cleaningResultsByPage: Map<string, PageCleaningResult>;
  textStyleRef: MutableRefObject<OverlayTextStyle | undefined>;
  getPageSignature?: (pageUrl: string) => string;
  getPageTargetLanguage: (pageUrl: string) => string | undefined;
  exportImageFormat?: ExportImageFormat;
  setTranslationResult: (msg: string | null) => void;
}

function resolveOverlayExportMimeType(format?: ExportImageFormat): ExportCanvasMimeType {
  if (format === "png") return "image/png";
  if (format === "webp") return "image/webp";
  return "image/jpeg";
}

function cachedRenderMatchesFormat(cachedUrl: string, mimeType: ExportCanvasMimeType): boolean {
  if (mimeType === "image/png") return cachedUrl.startsWith("data:image/png");
  if (mimeType === "image/webp") return cachedUrl.startsWith("data:image/webp");
  return cachedUrl.startsWith("data:image/jpeg");
}

// The offscreen pair is one shared DOM node, so concurrent export workers must take turns.
let offscreenRenderQueue: Promise<unknown> = Promise.resolve();

// The image load is part of the wait. Without a bound, an element that never fires
// load or error parks its page and every page queued behind it forever.
const OFFSCREEN_LOAD_TIMEOUT_MS = 15_000;

function withExclusiveOffscreenRender<T>(task: () => Promise<T>): Promise<T> {
  const run = offscreenRenderQueue.then(task);
  offscreenRenderQueue = run.catch(() => {});
  return run;
}

export async function renderExportPageImage({
  pageUrl,
  index,
  pagesToRender,
  hasUnconfirmedReviewPage,
  exportInputSignature,
  translatedImageCache,
  dirtyExportPages,
  bubbleCache,
  cleaningResultsByPage,
  textStyleRef,
  getPageSignature,
  getPageTargetLanguage,
  exportImageFormat,
  setTranslationResult,
}: RenderExportPageImageParams): Promise<string | null> {
  if (hasUnconfirmedReviewPage(pagesToRender, index)) {
    throw new Error("กรุณาตรวจหลักฐานหน้านี้ใหม่ เลือกต้นฉบับ หรือข้ามหน้า");
  }
  const overlayExportMimeType = resolveOverlayExportMimeType(exportImageFormat);
  const beforeSignature = exportInputSignature(pageUrl);
  const cachedRender = translatedImageCache.get(pageUrl);
  if (
    cachedRender &&
    cachedRenderMatchesFormat(cachedRender, overlayExportMimeType) &&
    shouldReuseCachedTranslatedRender(dirtyExportPages.has(pageUrl)) &&
    beforeSignature === exportInputSignature(pageUrl) &&
    typeof process !== "undefined" &&
    process.env?.NODE_ENV !== "test"
  ) {
    return cachedRender;
  }
  const pageId = pagesToRender[index]?.id || `page_${index}`;
  const rawBubbles = bubbleCache.get(pageUrl);
  const bubbles = rawBubbles ? rawBubbles.map((b) => ({ ...b })) : rawBubbles;

  const pageImageLayers = readPageImageLayers(pageUrl);
  const hasImageLayers = pageImageLayers.length > 0;
  const hasRenderableBubbles = Boolean(
    bubbles?.some((b) => b && !b.deleted && ((b.t ?? b.translated ?? "").trim() || b.layoutAdjustment)),
  );

  if ((hasRenderableBubbles && bubbles) || hasImageLayers) {
    setTranslationResult(`⏳ กำลังเตรียมรูปภาพหน้า ${index + 1}/${pagesToRender.length}...`);
    try {
      const renderThroughSharedOffscreenImage = () =>
        new Promise<string>((resolve, reject) => {
          const offscreenContainer = document.getElementById("offscreen-container");
          const offscreenImg = document.getElementById("offscreen-image") as HTMLImageElement | null;

          if (!offscreenContainer || !offscreenImg) {
            reject(new Error("ไม่พบพื้นที่เรนเดอร์สำหรับสร้างภาพ"));
            return;
          }

          let timeout: ReturnType<typeof setTimeout> | undefined;
          let settled = false;
          let started = false;

          // Listeners rather than onload/onerror properties: applyTranslationOverlay
          // also assigns img.onload on this shared element while it paints.
          let detachHandlers = () => {};

          // Settle exactly once. A completion that arrives after a timeout, a
          // signature change, or an overlay failure must not write the caches:
          // by then the next queued page owns the shared image element.
          const settleReject = (error: Error) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            detachHandlers();
            reject(error);
          };

          const settleResolve = (renderedUrl: string) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            detachHandlers();
            resolve(renderedUrl);
          };

          const fail = (reason: string) => settleReject(new Error(`เรนเดอร์คำแปลไม่สำเร็จ (${reason})`));

          const armWatchdog = (ms: number) => {
            clearTimeout(timeout);
            timeout = setTimeout(() => fail("หมดเวลา"), ms);
          };

          offscreenContainer.querySelectorAll(".tl-overlay,.tl-canvas").forEach((el) => el.remove());

          const targetSrc = cleaningResultsByPage.get(pageUrl)?.cleanUrl ?? pageUrl;

          const startRender = () => {
            // A duplicate load event must not paint a second overlay over the first.
            if (started || settled) return;
            started = true;
            const megapixels =
              ((offscreenImg.naturalWidth || 1000) * (offscreenImg.naturalHeight || 1000)) / 1_000_000;
            armWatchdog(Math.max(10_000, Math.min(30_000, 2_000 + Math.round(megapixels * 1_000))));
            const overlayRun = applyTranslationOverlay({
              bubbles: bubbles ?? [],
              viewMode: "offscreen",
              currentPage: -1,
              setTranslationResult: () => {},
              onComplete: (renderedUrl) => {
                if (settled) return;
                const approxBytes = Math.round(renderedUrl.length * 0.75);
                if (
                  hasUnconfirmedReviewPage(pagesToRender, index) ||
                  beforeSignature !== exportInputSignature(pageUrl)
                ) {
                  settleReject(new Error("ข้อความหรือหลักฐานเปลี่ยนระหว่างเรนเดอร์ กรุณาลองส่งออกใหม่"));
                  return;
                }
                translatedImageCache.set(pageUrl, renderedUrl);
                const freshSig = getPageSignature?.(pageUrl) ?? "rev-0";
                workspaceResourceManager.registerRenderedImage(pageId, freshSig, renderedUrl, approxBytes);
                dirtyExportPages.delete(pageUrl);
                settleResolve(renderedUrl);
              },
              textStyleRef: textStyleRef as unknown as MutableRefObject<OverlayTextStyle>,
              pageKeyOverride: pageUrl,
              targetLanguage: getPageTargetLanguage(pageUrl),
              exportMimeType: overlayExportMimeType,
            });
            // The overlay is async. When it rejects, the callback above never runs,
            // so fail now with the real cause instead of waiting for the watchdog.
            void Promise.resolve(overlayRun).catch((err) => fail(err instanceof Error ? err.message : String(err)));
          };

          const startRenderOrFail = () => {
            try {
              startRender();
            } catch (err) {
              fail(err instanceof Error ? err.message : String(err));
            }
          };

          const onImageLoad = () => startRenderOrFail();
          const onImageError = () => fail("โหลดภาพไม่สำเร็จ");

          detachHandlers = () => {
            offscreenImg.removeEventListener("load", onImageLoad);
            offscreenImg.removeEventListener("error", onImageError);
          };

          offscreenImg.addEventListener("load", onImageLoad, { once: true });
          offscreenImg.addEventListener("error", onImageError, { once: true });

          // Armed before assigning src so a silent element cannot park the queue.
          armWatchdog(OFFSCREEN_LOAD_TIMEOUT_MS);

          if (offscreenImg.complete && offscreenImg.naturalWidth > 0 && offscreenImg.src === targetSrc) {
            startRenderOrFail();
          } else {
            offscreenImg.src = targetSrc;
          }
      });
      return await withExclusiveOffscreenRender(renderThroughSharedOffscreenImage);
    } catch (err) {
      console.warn(`Offscreen render failed for page ${index + 1}`, err);
      throw err instanceof Error ? err : new Error(String(err));
    }
  }
  return cleaningResultsByPage.get(pageUrl)?.cleanUrl ?? pageUrl;
}

export interface SaveSingleExportPageImageParams {
  activePages: WorkspaceExportPage[];
  activeCurrentPage: number;
  hasUnconfirmedReviewPage: () => boolean;
  exportInputSignature: (pageUrl: string) => string;
  cleaningResultsByPage: Map<string, PageCleaningResult>;
  renderExportImage: (
    pageUrl: string,
    index: number,
    pagesToRender: WorkspaceExportPage[],
  ) => Promise<string | null>;
  exportImageFormat: ExportImageFormat;
  exportFormatExplicit: boolean;
  setTranslationResult: (msg: string | null) => void;
}

export async function saveSingleExportPageImage({
  activePages,
  activeCurrentPage,
  hasUnconfirmedReviewPage,
  exportInputSignature,
  cleaningResultsByPage,
  renderExportImage,
  exportImageFormat,
  exportFormatExplicit,
  setTranslationResult,
}: SaveSingleExportPageImageParams): Promise<void> {
  const page = activePages[activeCurrentPage];
  if (!page) return;
  if (hasUnconfirmedReviewPage()) {
    throw new Error("หน้านี้ยังต้องตรวจคำแปลหรือภาพพื้นหลัง กรุณาตรวจใหม่ เลือกต้นฉบับ หรือข้ามหน้า");
  }
  const beforeSignature = exportInputSignature(page.url);
  const url = await resolvePageExportUrl(
    page,
    cleaningResultsByPage.get(page.url)?.cleanUrl,
    () => renderExportImage(page.url, activeCurrentPage, activePages),
  );
  const rawBlob = await exportImageBlob(url);
  const blob = await convertExportBlobToFormat(
    rawBlob,
    exportImageFormat,
    exportFormatExplicit,
  );
  const filename = exportImageFilename(page.name, activeCurrentPage, blob.type);
  let directory: DirectoryHandleLike | null = null;
  if (getAskExportDirectory() && isDirectoryPickerSupported()) {
    directory = await getOrPickExportDirectory();
    if (!directory) return;
  }
  if (
    hasUnconfirmedReviewPage() ||
    (normalizePageExportSource(page.exportSource) !== "original" && beforeSignature !== exportInputSignature(page.url))
  ) {
    throw new Error("หลักฐานเปลี่ยนระหว่างส่งออก กรุณาตรวจหน้าอีกครั้ง");
  }
  await saveBlob(blob, filename, directory);
  setTranslationResult(`✅ บันทึก ${filename} สำเร็จ!`);
}
