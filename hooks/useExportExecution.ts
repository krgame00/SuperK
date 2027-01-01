"use client";

import { useCallback, type Dispatch, type SetStateAction } from "react";
import {
  exportImageBlob,
  normalizePageExportSource,
  resolvePageExportUrl,
  type ExportImageFormat,
} from "@/lib/export/pageSource";
import {
  readabilityAcknowledgmentKey,
  type ReadabilityPageSnapshot,
} from "@/lib/export/readabilityAcknowledgment";
import {
  exportArchiveZipCbz,
  exportLayeredPack,
  exportPdfBook,
  exportWebtoonStrip,
} from "@/lib/export/exportStrategies";
import { renderExportPageImage, saveSingleExportPageImage } from "@/lib/export/pageRenderer";
import { computeExportInputSignature } from "@/lib/export/exportReportHelpers";
import {
  getAskExportDirectory,
  getOrPickExportDirectory,
  isDirectoryPickerSupported,
  type DirectoryHandleLike,
} from "@/lib/export/saveLocation";
import { blobToDataUrl } from "@/lib/projectStore";
import type { PageReviewInfo } from "@/lib/export/reviewGate";
import type { BackgroundInspectionResult } from "@/lib/cleaning/backgroundRemnantInspection";
import type { PageTargetIdentity } from "@/lib/translation/pageEligibility";
import type { PageCleaningResult, PageRemnantTextEvidence } from "@/hooks/useCleaning";
import type { TranslatedBubble, OverlayTextStyle } from "@/lib/translationOverlay";
import type { WorkspaceExportPage } from "@/lib/export/types";
import type { ExportReportRow } from "@/components/workspace/ExportReportModal";
import type { ReadabilityFinding } from "@/lib/export/readabilityScan";

export interface UseExportExecutionOptions {
  pages: WorkspaceExportPage[];
  currentPage: number;
  isChoosingExport: boolean;
  setIsChoosingExport: (value: boolean) => void;
  isZipping: boolean;
  setIsZipping: (value: boolean) => void;
  cleaningResultsByPage: Map<string, PageCleaningResult>;
  bubbleCacheRef: React.MutableRefObject<Map<string, TranslatedBubble[]>>;
  textStyleRef: React.MutableRefObject<OverlayTextStyle | undefined>;
  pageTargetCacheRef: React.MutableRefObject<Map<string, PageTargetIdentity>>;
  getPageTargetLanguage: (pageUrl: string) => string | undefined;
  getPageSourceRevision?: (pageUrl: string) => string | undefined;
  getPageSignature?: (pageUrl: string) => string;
  getCurrentRemnantReview?: (
    pageUrl: string,
    evidence: PageRemnantTextEvidence,
  ) => { inspection: BackgroundInspectionResult } | undefined;
  getExpectedRemnantEvidence: (pageUrl: string) => PageRemnantTextEvidence;
  inspectTranslatedPages: () => {
    pageIndex: number;
    total: number;
    contaminated: number;
    invalidBoxes: number;
  }[];
  setTranslationResult: (msg: string | null) => void;
  translatedImageCacheRef: React.MutableRefObject<Map<string, string>>;
  dirtyExportPagesRef: React.MutableRefObject<Set<string>>;
  exportSnapshotRef: React.MutableRefObject<{ pages: WorkspaceExportPage[]; currentPage: number } | null>;
  allowUnreviewedExportRef: React.MutableRefObject<boolean>;
  explicitlyApprovedExportPagesRef: React.MutableRefObject<Map<string, string>>;
  pendingReviewIndicesRef: React.MutableRefObject<number[] | undefined>;
  exportImageFormatRef: React.MutableRefObject<ExportImageFormat>;
  exportFormatExplicitRef: React.MutableRefObject<boolean>;
  collectExportReviewPages: (
    snapshotPages: WorkspaceExportPage[],
    targetIndices?: number[],
    allowUnreviewedExport?: boolean,
  ) => PageReviewInfo[];
  setUnconfirmedReviewPages: Dispatch<SetStateAction<PageReviewInfo[] | null>>;
  setPendingExportAction: Dispatch<SetStateAction<(() => void) | null>>;
  setIsExportReportOpen: (value: boolean) => void;
  setExportReportRows: Dispatch<SetStateAction<ExportReportRow[]>>;
  setPendingReadabilityExport: Dispatch<SetStateAction<(() => void) | null>>;
  setPendingReadabilityAck: Dispatch<SetStateAction<string | null>>;
  acknowledgedReadabilityRef: React.MutableRefObject<Set<string>>;
  setExportScanProgress: Dispatch<SetStateAction<{ completed: number; total: number } | null>>;
  setExportRenderProgress: Dispatch<SetStateAction<{ completed: number; total: number } | null>>;
  reportScanGenerationRef: React.MutableRefObject<number>;
  buildExportReportRows: () => ExportReportRow[];
  scanReadabilityPage: (pageIndex: number) => Promise<{
    findings: ReadabilityFinding[];
    unavailableReason?: string;
  }>;
  closeExportReport: () => void;
}

export function useExportExecution({
  pages,
  currentPage,
  isChoosingExport,
  setIsChoosingExport,
  isZipping,
  setIsZipping,
  cleaningResultsByPage,
  bubbleCacheRef,
  textStyleRef,
  pageTargetCacheRef,
  getPageTargetLanguage,
  getPageSourceRevision,
  getPageSignature,
  getCurrentRemnantReview,
  getExpectedRemnantEvidence,
  inspectTranslatedPages,
  setTranslationResult,
  translatedImageCacheRef,
  dirtyExportPagesRef,
  exportSnapshotRef,
  allowUnreviewedExportRef,
  explicitlyApprovedExportPagesRef,
  pendingReviewIndicesRef,
  exportImageFormatRef,
  exportFormatExplicitRef,
  collectExportReviewPages,
  setUnconfirmedReviewPages,
  setPendingExportAction,
  setIsExportReportOpen,
  setExportReportRows,
  setPendingReadabilityExport,
  setPendingReadabilityAck,
  acknowledgedReadabilityRef,
  setExportScanProgress,
  setExportRenderProgress,
  reportScanGenerationRef,
  buildExportReportRows,
  scanReadabilityPage,
  closeExportReport,
}: UseExportExecutionOptions) {
  const exportInputSignature = useCallback(
    (pageUrl: string) =>
      computeExportInputSignature({
        pageTarget: pageTargetCacheRef.current.get(pageUrl),
        bubbles: bubbleCacheRef.current.get(pageUrl),
        textStyle: textStyleRef.current,
        remnantRevisionKey: getCurrentRemnantReview?.(
          pageUrl,
          getExpectedRemnantEvidence(pageUrl),
        )?.inspection.revisionKey,
        pageSourceRevision: getPageSourceRevision?.(pageUrl),
        cleaningResult: cleaningResultsByPage.get(pageUrl),
      }),
    [
      pageTargetCacheRef,
      bubbleCacheRef,
      textStyleRef,
      getCurrentRemnantReview,
      getExpectedRemnantEvidence,
      getPageSourceRevision,
      cleaningResultsByPage,
    ],
  );

  const renderExportImage = useCallback(
    (pageUrl: string, index: number, pagesToRender: WorkspaceExportPage[]): Promise<string | null> =>
      renderExportPageImage({
        pageUrl,
        index,
        pagesToRender,
        hasUnconfirmedReviewPage: (pagesList, idx) =>
          collectExportReviewPages(pagesList, [idx], allowUnreviewedExportRef.current).length > 0,
        exportInputSignature,
        translatedImageCache: translatedImageCacheRef.current,
        dirtyExportPages: dirtyExportPagesRef.current,
        bubbleCache: bubbleCacheRef.current,
        cleaningResultsByPage,
        textStyleRef,
        getPageSignature,
        getPageTargetLanguage,
        exportImageFormat: exportImageFormatRef.current,
        setTranslationResult,
      }),
    [
      allowUnreviewedExportRef,
      collectExportReviewPages,
      exportInputSignature,
      bubbleCacheRef,
      setTranslationResult,
      cleaningResultsByPage,
      textStyleRef,
      getPageTargetLanguage,
      translatedImageCacheRef,
      getPageSignature,
      dirtyExportPagesRef,
      exportImageFormatRef,
    ],
  );

  const executeDownloadAll = useCallback(
    async (format: "zip" | "cbz" | "pdf" | "strip" | "layered" = "zip") => {
      const activePages = exportSnapshotRef.current?.pages ?? [];
      if (activePages.length === 0) {
        allowUnreviewedExportRef.current = false;
        return;
      }
      const outputSignatures = new Map(activePages.map((page) => [page.url, exportInputSignature(page.url)]));
      const assertCurrentOutput = () => {
        if (
          collectExportReviewPages(activePages, undefined, allowUnreviewedExportRef.current).length ||
          activePages.some(
            (page) =>
              !page.exportExcluded &&
              normalizePageExportSource(page.exportSource) !== "original" &&
              outputSignatures.get(page.url) !== exportInputSignature(page.url),
          )
        ) {
          throw new Error("หลักฐานหรือข้อความเปลี่ยนระหว่างส่งออก กรุณาตรวจหน้าและส่งออกใหม่");
        }
      };
      setIsChoosingExport(false);
      setIsZipping(true);

      let destDir: DirectoryHandleLike | null = null;
      if (getAskExportDirectory()) {
        if (!isDirectoryPickerSupported()) {
          import("react-hot-toast").then((m) =>
            m.default("เบราว์เซอร์นี้ไม่รองรับการเลือกโฟลเดอร์ จะดาวน์โหลดตามค่าตั้งต้นแทน", { duration: 3000 }),
          );
        } else {
          destDir = await getOrPickExportDirectory();
          if (!destDir) {
            setIsZipping(false);
            allowUnreviewedExportRef.current = false;
            exportSnapshotRef.current = null;
            return;
          }
        }
      }

      const failedExportPages: number[] = [];
      const exportErrors: string[] = [];
      const excludedCount = activePages.filter((page) => page.exportExcluded).length;
      const excludedNote = excludedCount > 0 ? ` — ตัด ${excludedCount} หน้าออกตามที่เลือก` : "";
      const exportableTotal = activePages.filter((page) => !page.exportExcluded).length;
      const reportRenderFailures = () => {
        setTranslationResult(
          `❌ Export ไม่สำเร็จที่หน้า ${failedExportPages.join(", ")} ${exportErrors.join("; ")} — ลองใหม่อีกครั้ง`,
        );
        setTimeout(() => setTranslationResult(null), 5000);
      };

      const getExportDataUrl = async (pageUrl: string, index: number): Promise<string> => {
        if (collectExportReviewPages(activePages, [index], allowUnreviewedExportRef.current).length) {
          throw new Error("กรุณาตรวจหลักฐานหน้านี้ใหม่ เลือกต้นฉบับ หรือข้ามหน้า");
        }
        const selectedUrl = await resolvePageExportUrl(
          activePages[index],
          cleaningResultsByPage.get(pageUrl)?.cleanUrl,
          () => renderExportImage(pageUrl, index, activePages),
        );
        return selectedUrl.startsWith("data:") ? selectedUrl : blobToDataUrl(await exportImageBlob(selectedUrl));
      };

      const baseContext = {
        activePages,
        destDir,
        excludedNote,
        exportableTotal,
        failedExportPages,
        exportErrors,
        assertCurrentOutput,
        reportRenderFailures,
        setTranslationResult,
        setExportRenderProgress,
      };

      try {
        if (format === "layered") {
          await exportLayeredPack({
            ...baseContext,
            cleaningResultsByPage,
            getPageBubbles: (pageUrl) => bubbleCacheRef.current.get(pageUrl) ?? [],
          });
          return;
        }

        if (format === "strip") {
          await exportWebtoonStrip({
            ...baseContext,
            getExportDataUrl,
          });
          return;
        }

        if (format === "pdf") {
          await exportPdfBook({
            ...baseContext,
            getExportDataUrl,
          });
          return;
        }

        await exportArchiveZipCbz({
          ...baseContext,
          format,
          cleaningResultsByPage,
          exportImageFormat: exportImageFormatRef.current,
          exportFormatExplicit: exportFormatExplicitRef.current,
          hasUnconfirmedReviewPage: (index) =>
            collectExportReviewPages(activePages, [index], allowUnreviewedExportRef.current).length > 0,
          renderExportImage,
          getPageTargetLanguage,
        });
      } finally {
        setIsZipping(false);
        allowUnreviewedExportRef.current = false;
        explicitlyApprovedExportPagesRef.current.clear();
        exportSnapshotRef.current = null;
      }
    },
    [
      allowUnreviewedExportRef,
      bubbleCacheRef,
      explicitlyApprovedExportPagesRef,
      exportInputSignature,
      exportSnapshotRef,
      collectExportReviewPages,
      setExportRenderProgress,
      setTranslationResult,
      cleaningResultsByPage,
      renderExportImage,
      getPageTargetLanguage,
      setIsChoosingExport,
      setIsZipping,
      exportImageFormatRef,
      exportFormatExplicitRef,
    ],
  );

  const handleDownloadAll = useCallback(
    async (format: "zip" | "cbz" | "pdf" | "strip" | "layered" = "zip") => {
      if (pages.length === 0) return;

      const unconfirmed = collectExportReviewPages(exportSnapshotRef.current?.pages ?? pages);
      if (unconfirmed.length > 0) {
        pendingReviewIndicesRef.current = undefined;
        setUnconfirmedReviewPages(unconfirmed);
        setPendingExportAction(() => () => void executeDownloadAll(format));
        return;
      }

      await executeDownloadAll(format);
    },
    [
      pages,
      collectExportReviewPages,
      executeDownloadAll,
      exportSnapshotRef,
      pendingReviewIndicesRef,
      setUnconfirmedReviewPages,
      setPendingExportAction,
    ],
  );

  const executeSaveCurrentPageImage = useCallback(async () => {
    const activePages = exportSnapshotRef.current?.pages ?? [];
    const activeCurrentPage = exportSnapshotRef.current?.currentPage ?? 0;
    setIsChoosingExport(false);
    setIsZipping(true);
    try {
      await saveSingleExportPageImage({
        activePages,
        activeCurrentPage,
        hasUnconfirmedReviewPage: () =>
          collectExportReviewPages(activePages, [activeCurrentPage], allowUnreviewedExportRef.current).length > 0,
        exportInputSignature,
        cleaningResultsByPage,
        renderExportImage,
        exportImageFormat: exportImageFormatRef.current,
        exportFormatExplicit: exportFormatExplicitRef.current,
        setTranslationResult,
      });
    } catch (error) {
      setTranslationResult(`❌ ส่งออกไม่สำเร็จ: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setIsZipping(false);
      allowUnreviewedExportRef.current = false;
      explicitlyApprovedExportPagesRef.current.clear();
      exportSnapshotRef.current = null;
    }
  }, [
    allowUnreviewedExportRef,
    collectExportReviewPages,
    explicitlyApprovedExportPagesRef,
    exportInputSignature,
    exportSnapshotRef,
    cleaningResultsByPage,
    renderExportImage,
    setTranslationResult,
    setIsChoosingExport,
    setIsZipping,
    exportImageFormatRef,
    exportFormatExplicitRef,
  ]);

  const saveCurrentPageImage = useCallback(async () => {
    const unconfirmed = collectExportReviewPages(
      exportSnapshotRef.current?.pages ?? pages,
      [exportSnapshotRef.current?.currentPage ?? currentPage],
    );
    if (unconfirmed.length > 0) {
      pendingReviewIndicesRef.current = [exportSnapshotRef.current?.currentPage ?? currentPage];
      setUnconfirmedReviewPages(unconfirmed);
      setPendingExportAction(() => () => void executeSaveCurrentPageImage());
      return;
    }

    await executeSaveCurrentPageImage();
  }, [
    collectExportReviewPages,
    pages,
    currentPage,
    executeSaveCurrentPageImage,
    exportSnapshotRef,
    pendingReviewIndicesRef,
    setUnconfirmedReviewPages,
    setPendingExportAction,
  ]);

  const requestSinglePageExport = useCallback(async () => {
    const page = pages[currentPage];
    if (!page || isChoosingExport || isZipping) return;
    exportSnapshotRef.current = { pages: pages.map((p) => ({ ...p })), currentPage };
    setIsChoosingExport(true);
    const generation = ++reportScanGenerationRef.current;
    const result = await scanReadabilityPage(currentPage);
    if (generation !== reportScanGenerationRef.current) return;
    if (result.findings.length === 0 && !result.unavailableReason) {
      await saveCurrentPageImage();
      return;
    }
    const ackKey = readabilityAcknowledgmentKey([
      {
        pageUrl: page.url,
        revision: getPageSignature?.(page.url) ?? "rev-0",
        findings: result.findings,
        unavailable: result.unavailableReason,
      },
    ]);
    if (ackKey && acknowledgedReadabilityRef.current.has(ackKey)) {
      await saveCurrentPageImage();
      return;
    }
    const info = inspectTranslatedPages().find((item) => item.pageIndex === currentPage);
    const cleaning = cleaningResultsByPage.get(page.url);
    setExportReportRows([
      {
        pageIndex: currentPage,
        exportSource: normalizePageExportSource(page.exportSource),
        translated: Boolean(info),
        totalBubbles: info?.total ?? 0,
        contaminated: info?.contaminated ?? 0,
        invalidBoxes: info?.invalidBoxes ?? 0,
        pendingCleaning:
          cleaning?.regions.filter((region) => region.status === "needs_review").length ?? 0,
        readabilityFindings: result.findings,
        readabilityUnavailable: result.unavailableReason,
      },
    ]);
    setPendingReadabilityExport(() => () => {
      void saveCurrentPageImage();
    });
    setPendingReadabilityAck(ackKey);
    setIsExportReportOpen(true);
  }, [
    acknowledgedReadabilityRef,
    exportSnapshotRef,
    reportScanGenerationRef,
    setExportReportRows,
    setIsExportReportOpen,
    setPendingReadabilityAck,
    setPendingReadabilityExport,
    isChoosingExport,
    isZipping,
    setIsChoosingExport,
    pages,
    currentPage,
    scanReadabilityPage,
    getPageSignature,
    inspectTranslatedPages,
    cleaningResultsByPage,
    saveCurrentPageImage,
  ]);

  const requestBookExport = useCallback(
    async (format: "zip" | "cbz" | "pdf" | "strip" | "layered") => {
      if (pages.length === 0 || isChoosingExport || isZipping) return;
      exportSnapshotRef.current = { pages: pages.map((p) => ({ ...p })), currentPage };
      setIsChoosingExport(true);
      const generation = ++reportScanGenerationRef.current;
      const rows = buildExportReportRows();
      setExportReportRows(rows);
      setExportScanProgress({ completed: 0, total: rows.length });
      setPendingReadabilityAck(null);
      setPendingReadabilityExport(() => () => {
        void handleDownloadAll(format);
      });
      setIsExportReportOpen(true);

      let needsReview = false;
      const snapshots: ReadabilityPageSnapshot[] = [];
      for (const row of rows) {
        const page = pages[row.pageIndex];
        const result = await scanReadabilityPage(row.pageIndex);
        if (generation !== reportScanGenerationRef.current) return;
        needsReview ||= result.findings.length > 0 || Boolean(result.unavailableReason);
        snapshots.push({
          pageUrl: page.url,
          revision: getPageSignature?.(page.url) ?? "rev-0",
          findings: result.findings,
          unavailable: result.unavailableReason,
        });
        setExportReportRows((current) =>
          current.map((item) =>
            item.pageIndex === row.pageIndex
              ? { ...item, readabilityFindings: result.findings, readabilityUnavailable: result.unavailableReason }
              : item,
          ),
        );
        setExportScanProgress({ completed: row.pageIndex + 1, total: rows.length });
      }
      if (generation !== reportScanGenerationRef.current) return;
      setExportScanProgress(null);
      const ackKey = readabilityAcknowledgmentKey(snapshots);
      if (!needsReview || (ackKey && acknowledgedReadabilityRef.current.has(ackKey))) {
        closeExportReport();
        await handleDownloadAll(format);
      } else {
        setPendingReadabilityAck(ackKey);
      }
    },
    [
      acknowledgedReadabilityRef,
      exportSnapshotRef,
      reportScanGenerationRef,
      setExportReportRows,
      setExportScanProgress,
      setIsExportReportOpen,
      setPendingReadabilityAck,
      setPendingReadabilityExport,
      pages,
      currentPage,
      isChoosingExport,
      isZipping,
      setIsChoosingExport,
      buildExportReportRows,
      handleDownloadAll,
      scanReadabilityPage,
      getPageSignature,
      closeExportReport,
    ],
  );

  return {
    exportInputSignature,
    renderExportImage,
    executeDownloadAll,
    handleDownloadAll,
    executeSaveCurrentPageImage,
    saveCurrentPageImage,
    requestSinglePageExport,
    requestBookExport,
  };
}
