"use client";
/* eslint-disable react-hooks/exhaustive-deps */

import { useState, useRef, useEffect, useCallback } from "react";
import { getWorkspaceSetting, hasStoredWorkspaceSetting, setWorkspaceSetting } from "@/lib/state/workspaceSettingsStore";
import {
  exportImageBlob,
  normalizeExportImageFormat,
  normalizePageExportSource,
  resolvePageExportUrl,
  type ExportImageFormat,
  type PageExportSource,
} from "@/lib/export/pageSource";
import {
  scanPageGeometry,
  type PageGeometryResult,
  type ReadabilityFinding,
} from "@/lib/export/readabilityScan";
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
import { collectExportReviewPagesData } from "@/lib/export/exportReviewCollector";
import {
  renderExportPageImage,
  saveSingleExportPageImage,
} from "@/lib/export/pageRenderer";
import {
  buildExportReportRowsData,
  computeExportInputSignature,
} from "@/lib/export/exportReportHelpers";
import {
  getAskExportDirectory,
  getOrPickExportDirectory,
  isDirectoryPickerSupported,
  type DirectoryHandleLike,
} from "@/lib/export/saveLocation";
import { blobToDataUrl } from "@/lib/projectStore";
import {
  missingTranslationSignature,
  type PageReviewInfo,
} from "@/lib/export/reviewGate";
import type { BackgroundInspectionResult } from "@/lib/cleaning/backgroundRemnantInspection";
import type { PageTargetIdentity } from "@/lib/translation/pageEligibility";
import type {
  PageCleaningResult,
  PageRemnantTextEvidence,
} from "@/hooks/useCleaning";
import type { WorkspaceLayer } from "@/components/cleaning/CleaningToolbar";
import type { ExportReportRow } from "@/components/workspace/ExportReportModal";
import type {
  TranslatedBubble,
  OverlayTextStyle,
} from "@/lib/translationOverlay";

export type WorkspaceExportPage = {
  id?: string;
  url: string;
  name: string;
  originUrl?: string;
  readerImageUrl?: string;
  exportSource?: PageExportSource;
  exportExcluded?: boolean;
  sourceFingerprint?: string;
};

export interface UseExportOrchestratorOptions {
  pages: WorkspaceExportPage[];
  currentPage: number;
  setCurrentPage: (index: number) => void;
  workspaceLayer: WorkspaceLayer;
  setWorkspaceLayer: (layer: WorkspaceLayer) => void;
  setViewLayout: (layout: "single" | "scroll") => void;

  cleaningResultsByPage: Map<string, PageCleaningResult>;
  bubbleCacheRef: React.MutableRefObject<Map<string, TranslatedBubble[]>>;
  textStyleRef: React.MutableRefObject<OverlayTextStyle | undefined>;

  confirmedPages: Set<string>;
  setConfirmedPages: (update: (previous: Set<string>) => Set<string>) => void;
  confirmedPagesRef: React.MutableRefObject<Set<string>>;
  confirmedMissingTranslationsRef: React.MutableRefObject<Map<string, string>>;
  pageTargetCacheRef: React.MutableRefObject<Map<string, PageTargetIdentity>>;

  getPageTargetLanguage: (pageUrl: string) => string | undefined;
  getPageSourceRevision?: (pageUrl: string) => string | undefined;
  getPageSignature?: (pageUrl: string) => string;
  getCurrentRemnantReview?: (
    pageUrl: string,
    evidence: PageRemnantTextEvidence,
  ) => { inspection: BackgroundInspectionResult } | undefined;
  getExpectedRemnantEvidence: (pageUrl: string) => PageRemnantTextEvidence;
  confirmAllPageReviews?: (pageUrl: string) => void;
  confirmAllPageRemnants?: (
    pageUrl: string,
    evidence: PageRemnantTextEvidence,
  ) => void;

  inspectTranslatedPages: () => {
    pageIndex: number;
    total: number;
    contaminated: number;
    invalidBoxes: number;
  }[];
  setTranslationResult: (msg: string | null) => void;

  translationCacheRevision: number;
  cleaningCacheRevision: number;

  translatedImageCacheRef: React.MutableRefObject<Map<string, string>>;
  dirtyExportPagesRef: React.MutableRefObject<Set<string>>;

  exportSnapshotRef?: React.MutableRefObject<{ pages: WorkspaceExportPage[]; currentPage: number } | null>;
  allowUnreviewedExportRef?: React.MutableRefObject<boolean>;
  pendingReviewIndicesRef?: React.MutableRefObject<number[] | undefined>;
  explicitlyApprovedExportPagesRef?: React.MutableRefObject<Set<string>>;
}

export function useExportOrchestrator({
  pages,
  currentPage,
  setCurrentPage,
  workspaceLayer,
  setWorkspaceLayer,
  setViewLayout,
  cleaningResultsByPage,
  bubbleCacheRef,
  textStyleRef,
  setConfirmedPages,
  confirmedPagesRef,
  confirmedMissingTranslationsRef,
  pageTargetCacheRef,
  getPageTargetLanguage,
  getPageSourceRevision,
  getPageSignature,
  getCurrentRemnantReview,
  getExpectedRemnantEvidence,
  confirmAllPageReviews,
  confirmAllPageRemnants,
  inspectTranslatedPages,
  setTranslationResult,
  translationCacheRevision,
  cleaningCacheRevision,
  translatedImageCacheRef,
  dirtyExportPagesRef,
  exportSnapshotRef: externalExportSnapshotRef,
  allowUnreviewedExportRef: externalAllowUnreviewedExportRef,
  pendingReviewIndicesRef: externalPendingReviewIndicesRef,
  explicitlyApprovedExportPagesRef: externalExplicitlyApprovedExportPagesRef,
}: UseExportOrchestratorOptions) {
  const [isChoosingExport, setIsChoosingExport] = useState(false);
  const [isZipping, setIsZipping] = useState(false);
  const [unconfirmedReviewPages, setUnconfirmedReviewPages] = useState<PageReviewInfo[] | null>(null);
  const [pendingExportAction, setPendingExportAction] = useState<(() => void) | null>(null);

  const internalPendingReviewIndicesRef = useRef<number[] | undefined>(undefined);
  const pendingReviewIndicesRef = externalPendingReviewIndicesRef ?? internalPendingReviewIndicesRef;

  const internalExportSnapshotRef = useRef<{ pages: WorkspaceExportPage[]; currentPage: number } | null>(null);
  const exportSnapshotRef = externalExportSnapshotRef ?? internalExportSnapshotRef;

  const internalAllowUnreviewedExportRef = useRef(false);
  const allowUnreviewedExportRef = externalAllowUnreviewedExportRef ?? internalAllowUnreviewedExportRef;

  const internalExplicitlyApprovedExportPagesRef = useRef<Set<string>>(new Set());
  const explicitlyApprovedExportPagesRef = externalExplicitlyApprovedExportPagesRef ?? internalExplicitlyApprovedExportPagesRef;

  const [exportImageFormat, setExportImageFormatState] = useState<ExportImageFormat>("jpg");
  const exportImageFormatRef = useRef<ExportImageFormat>("jpg");
  const exportFormatExplicitRef = useRef(false);

  useEffect(() => {
    if (hasStoredWorkspaceSetting("exportImageFormat")) {
      const saved = getWorkspaceSetting("exportImageFormat");
      setExportImageFormatState(saved);
      exportImageFormatRef.current = saved;
    }
  }, []);

  const setExportImageFormat = useCallback((nextFormat: ExportImageFormat) => {
    const normalized = normalizeExportImageFormat(nextFormat);
    exportFormatExplicitRef.current = true;
    exportImageFormatRef.current = normalized;
    setExportImageFormatState(normalized);
    setWorkspaceSetting("exportImageFormat", normalized);
  }, []);

  const [isExportReportOpen, setIsExportReportOpen] = useState(false);
  const [exportReportRows, setExportReportRows] = useState<ExportReportRow[]>([]);
  const [pendingReadabilityExport, setPendingReadabilityExport] = useState<(() => void) | null>(null);
  const [pendingReadabilityAck, setPendingReadabilityAck] = useState<string | null>(null);
  const acknowledgedReadabilityRef = useRef(new Set<string>());
  const [exportScanProgress, setExportScanProgress] = useState<{ completed: number; total: number } | null>(null);
  const [exportRenderProgress, setExportRenderProgress] = useState<{ completed: number; total: number } | null>(null);
  const reportScanGenerationRef = useRef(0);
  const [pendingReadabilityTarget, setPendingReadabilityTarget] = useState<ReadabilityFinding | null>(null);

  const buildExportReportRows = useCallback(
    (): ExportReportRow[] =>
      buildExportReportRowsData({
        pages,
        inspectedPages: inspectTranslatedPages?.() ?? [],
        cleaningResultsByPage,
      }),
    [pages, inspectTranslatedPages, cleaningResultsByPage],
  );

  const scanReadabilityPage = useCallback(
    async (pageIndex: number): Promise<PageGeometryResult> => {
      const page = (exportSnapshotRef.current?.pages ?? pages)[pageIndex];
      if (page && normalizePageExportSource(page.exportSource) !== "translated") return { findings: [] };
      if (!page) return { findings: [], unavailableReason: "ไม่พบหน้านี้" };
      try {
        return await scanPageGeometry({
          pageUrl: page.url,
          backgroundUrl: cleaningResultsByPage.get(page.url)?.cleanUrl ?? page.url,
          pageIndex,
          bubbles: bubbleCacheRef.current.get(page.url) ?? [],
          textStyle: textStyleRef.current,
        });
      } catch {
        return { findings: [], unavailableReason: "ประเมินหน้านี้ไม่สำเร็จ" };
      }
    },
    [pages, cleaningResultsByPage, bubbleCacheRef, textStyleRef],
  );

  const handleOpenExportReport = useCallback(() => {
    if (exportSnapshotRef.current) return;
    const generation = ++reportScanGenerationRef.current;
    setPendingReadabilityAck(null);
    setPendingReadabilityExport(null);
    const rows = buildExportReportRows();
    setExportReportRows(rows);
    setIsExportReportOpen(true);
    void (async () => {
      for (const row of rows) {
        const page = pages[row.pageIndex];
        const bubbles = bubbleCacheRef.current.get(page.url) ?? [];
        if (bubbles.length === 0) {
          setExportReportRows((current) =>
            current.map((item) =>
              item.pageIndex === row.pageIndex ? { ...item, readabilityFindings: [] } : item,
            ),
          );
          continue;
        }
        const result = await scanReadabilityPage(row.pageIndex);
        if (generation !== reportScanGenerationRef.current) return;
        setExportReportRows((current) =>
          current.map((item) =>
            item.pageIndex === row.pageIndex
              ? { ...item, readabilityFindings: result.findings, readabilityUnavailable: result.unavailableReason }
              : item,
          ),
        );
      }
    })();
  }, [pages, buildExportReportRows, bubbleCacheRef, scanReadabilityPage]);

  const closeExportReport = useCallback(() => {
    reportScanGenerationRef.current += 1;
    setIsExportReportOpen(false);
    setPendingReadabilityExport(null);
    setPendingReadabilityAck(null);
    setExportScanProgress(null);
    setIsChoosingExport(false);
  }, []);

  const continueReadabilityExport = useCallback(() => {
    const action = pendingReadabilityExport;
    if (!exportScanProgress && pendingReadabilityAck) acknowledgedReadabilityRef.current.add(pendingReadabilityAck);
    closeExportReport();
    action?.();
  }, [pendingReadabilityExport, pendingReadabilityAck, exportScanProgress, closeExportReport]);

  const selectReadabilityFinding = useCallback(
    (finding: ReadabilityFinding) => {
      closeExportReport();
      exportSnapshotRef.current = null;
      setViewLayout("single");
      setWorkspaceLayer("translated");
      setCurrentPage(finding.pageIndex);
      setPendingReadabilityTarget(finding);
    },
    [closeExportReport, setViewLayout, setWorkspaceLayer, setCurrentPage],
  );

  useEffect(() => {
    if (!pendingReadabilityTarget || currentPage !== pendingReadabilityTarget.pageIndex || workspaceLayer !== "translated")
      return;
    const host = document.getElementById("pageContainer");
    if (!host) return;
    const findTarget = () => {
      const target = [...host.querySelectorAll<HTMLElement>("[data-bubble-id]")].find(
        (item) => item.dataset.bubbleId === pendingReadabilityTarget.bubbleId,
      );
      if (!target) return false;
      target.dataset.readabilityTarget = "true";
      target.style.outline = "3px solid #f59e0b";
      target.focus();
      target.scrollIntoView?.({ block: "center", inline: "center" });
      window.setTimeout(() => {
        if (target.dataset.readabilityTarget === "true") {
          delete target.dataset.readabilityTarget;
          target.style.outline = "";
        }
      }, 3000);
      setPendingReadabilityTarget(null);
      return true;
    };
    if (findTarget()) return;
    const observer = new MutationObserver(() => {
      if (findTarget()) observer.disconnect();
    });
    observer.observe(host, { childList: true, subtree: true });
    const timeout = window.setTimeout(() => {
      observer.disconnect();
      setPendingReadabilityTarget(null);
      import("react-hot-toast").then((module) => module.default("ไปยังหน้าแล้ว แต่ไม่พบจุดข้อความเดิม"));
    }, 3000);
    return () => {
      observer.disconnect();
      window.clearTimeout(timeout);
    };
  }, [pendingReadabilityTarget, currentPage, workspaceLayer]);

  const collectExportReviewPages = useCallback(
    (snapshotPages: WorkspaceExportPage[], targetIndices?: number[], allowUnreviewedExport = false) =>
      collectExportReviewPagesData({
        snapshotPages,
        targetIndices,
        allowUnreviewedExport,
        cleaningResultsByPage,
        explicitlyApprovedExportPages: explicitlyApprovedExportPagesRef.current,
        confirmedPages: confirmedPagesRef.current,
        bubbleCache: bubbleCacheRef.current,
        confirmedMissingTranslations: confirmedMissingTranslationsRef.current,
        pageTargetCache: pageTargetCacheRef.current,
        getPageSourceRevision,
        getCurrentRemnantReview,
        getExpectedRemnantEvidence,
      }),
    [
      cleaningResultsByPage,
      getPageSourceRevision,
      confirmedPagesRef,
      bubbleCacheRef,
      confirmedMissingTranslationsRef,
      pageTargetCacheRef,
      getCurrentRemnantReview,
      getExpectedRemnantEvidence,
    ],
  );

  const substituteExportPageWithOriginal = useCallback(
    (pageUrl: string) => {
      const snapshot = exportSnapshotRef.current;
      if (!snapshot) return;
      snapshot.pages = snapshot.pages.map((page) =>
        page.url === pageUrl ? { ...page, exportSource: "original" as const } : page,
      );
      setUnconfirmedReviewPages(collectExportReviewPages(snapshot.pages, pendingReviewIndicesRef.current));
    },
    [collectExportReviewPages],
  );

  const excludeExportPage = useCallback(
    (pageUrl: string) => {
      const snapshot = exportSnapshotRef.current;
      if (!snapshot) return;
      snapshot.pages = snapshot.pages.map((page) =>
        page.url === pageUrl ? { ...page, exportExcluded: true } : page,
      );
      const remainingIndices = pendingReviewIndicesRef.current?.filter(
        (index) => snapshot.pages[index]?.url !== pageUrl,
      );
      setUnconfirmedReviewPages(collectExportReviewPages(snapshot.pages, remainingIndices));
    },
    [collectExportReviewPages],
  );

  const approveExportPageInPlace = useCallback(
    (pageUrl: string) => {
      explicitlyApprovedExportPagesRef.current.add(pageUrl);
      confirmAllPageReviews?.(pageUrl);
      confirmAllPageRemnants?.(pageUrl, getExpectedRemnantEvidence(pageUrl));
      const missingSig = missingTranslationSignature(
        cleaningResultsByPage?.get?.(pageUrl),
        bubbleCacheRef.current.get(pageUrl),
      );
      confirmedMissingTranslationsRef.current.set(pageUrl, missingSig);
      confirmedPagesRef.current.add(pageUrl);
      setConfirmedPages((prev) => {
        const next = new Set(prev);
        next.add(pageUrl);
        return next;
      });
      const snapshotPages = exportSnapshotRef.current?.pages ?? pages;
      setUnconfirmedReviewPages(collectExportReviewPages(snapshotPages, pendingReviewIndicesRef.current));
    },
    [
      bubbleCacheRef,
      cleaningResultsByPage,
      collectExportReviewPages,
      confirmAllPageRemnants,
      confirmAllPageReviews,
      confirmedMissingTranslationsRef,
      confirmedPagesRef,
      getExpectedRemnantEvidence,
      pages,
      setConfirmedPages,
    ],
  );

  const approveAllExportPagesInPlace = useCallback(() => {
    if (!unconfirmedReviewPages || unconfirmedReviewPages.length === 0) return;
    for (const p of unconfirmedReviewPages) {
      explicitlyApprovedExportPagesRef.current.add(p.pageUrl);
      confirmAllPageReviews?.(p.pageUrl);
      confirmAllPageRemnants?.(p.pageUrl, getExpectedRemnantEvidence(p.pageUrl));
      const missingSig = missingTranslationSignature(
        cleaningResultsByPage?.get?.(p.pageUrl),
        bubbleCacheRef.current.get(p.pageUrl),
      );
      confirmedMissingTranslationsRef.current.set(p.pageUrl, missingSig);
      confirmedPagesRef.current.add(p.pageUrl);
    }
    setConfirmedPages((prev) => {
      const next = new Set(prev);
      for (const p of unconfirmedReviewPages) {
        next.add(p.pageUrl);
      }
      return next;
    });
    const snapshotPages = exportSnapshotRef.current?.pages ?? pages;
    setUnconfirmedReviewPages(collectExportReviewPages(snapshotPages, pendingReviewIndicesRef.current));
  }, [
    bubbleCacheRef,
    cleaningResultsByPage,
    collectExportReviewPages,
    confirmAllPageRemnants,
    confirmAllPageReviews,
    confirmedMissingTranslationsRef,
    confirmedPagesRef,
    getExpectedRemnantEvidence,
    pages,
    setConfirmedPages,
    unconfirmedReviewPages,
  ]);

  useEffect(() => {
    if (!unconfirmedReviewPages || !exportSnapshotRef.current) return;
    setUnconfirmedReviewPages(
      collectExportReviewPages(exportSnapshotRef.current.pages, pendingReviewIndicesRef.current),
    );
  }, [translationCacheRevision, cleaningCacheRevision, collectExportReviewPages]);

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
        setTranslationResult,
      }),
    [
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
        exportSnapshotRef.current = null;
      }
    },
    [
      exportInputSignature,
      collectExportReviewPages,
      setTranslationResult,
      cleaningResultsByPage,
      renderExportImage,
      getPageTargetLanguage,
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
    [pages, collectExportReviewPages, executeDownloadAll],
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
      exportSnapshotRef.current = null;
    }
  }, [
    collectExportReviewPages,
    exportInputSignature,
    cleaningResultsByPage,
    renderExportImage,
    setTranslationResult,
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
  }, [collectExportReviewPages, pages, currentPage, executeSaveCurrentPageImage]);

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
    isChoosingExport,
    isZipping,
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
      pages,
      currentPage,
      isChoosingExport,
      isZipping,
      buildExportReportRows,
      handleDownloadAll,
      scanReadabilityPage,
      getPageSignature,
      closeExportReport,
    ],
  );

  const handleCancelReview = useCallback(() => {
    setUnconfirmedReviewPages(null);
    setPendingExportAction(null);
    setIsChoosingExport(false);
    allowUnreviewedExportRef.current = false;
    exportSnapshotRef.current = null;
  }, []);

  const handleProceedWithHold = useCallback(() => {
    const action = pendingExportAction;
    allowUnreviewedExportRef.current = true;
    setUnconfirmedReviewPages(null);
    setPendingExportAction(null);
    action?.();
  }, [pendingExportAction]);

  const handleProceedWithExport = useCallback(() => {
    const currentReview = collectExportReviewPages(
      exportSnapshotRef.current?.pages ?? pages,
      pendingReviewIndicesRef.current,
    );
    const shown = new Map(unconfirmedReviewPages?.map((p) => [p.pageUrl, p]) ?? []);
    const hasNewWarning = currentReview.some((p) => {
      const previous = shown.get(p.pageUrl);
      return (
        !previous ||
        previous.missingTranslationSignature !== p.missingTranslationSignature ||
        previous.hasUncertainCleaning !== p.hasUncertainCleaning ||
        previous.hasUncertainTranslation !== p.hasUncertainTranslation ||
        previous.hasHardBlockers !== p.hasHardBlockers ||
        previous.scriptIssueCount !== p.scriptIssueCount ||
        previous.unverifiedReviewCount !== p.unverifiedReviewCount ||
        previous.targetUnconfirmed !== p.targetUnconfirmed ||
        previous.backgroundBlocked !== p.backgroundBlocked
      );
    });
    if (hasNewWarning) {
      setUnconfirmedReviewPages(currentReview);
      return;
    }
    unconfirmedReviewPages?.forEach((p) => {
      explicitlyApprovedExportPagesRef.current.add(p.pageUrl);
      confirmAllPageReviews?.(p.pageUrl);
      confirmAllPageRemnants?.(p.pageUrl, getExpectedRemnantEvidence(p.pageUrl));
      confirmedMissingTranslationsRef.current.set(p.pageUrl, p.missingTranslationSignature);
      confirmedPagesRef.current.add(p.pageUrl);
    });
    setConfirmedPages((prev) => {
      const next = new Set(prev);
      unconfirmedReviewPages?.forEach((p) => next.add(p.pageUrl));
      return next;
    });
    const action = pendingExportAction;
    setUnconfirmedReviewPages(null);
    setPendingExportAction(null);
    action?.();
  }, [
    collectExportReviewPages,
    pages,
    unconfirmedReviewPages,
    confirmAllPageReviews,
    confirmAllPageRemnants,
    getExpectedRemnantEvidence,
    confirmedMissingTranslationsRef,
    confirmedPagesRef,
    setConfirmedPages,
    pendingExportAction,
  ]);

  const handleNavigateToReviewPage = useCallback(
    (pageIndex: number) => {
      exportSnapshotRef.current = null;
      setIsChoosingExport(false);
      setCurrentPage(pageIndex);
      setUnconfirmedReviewPages(null);
      setPendingExportAction(null);
    },
    [setCurrentPage],
  );

  const handleCloseExportReport = useCallback(() => {
    if (isZipping) return;
    closeExportReport();
    exportSnapshotRef.current = null;
  }, [isZipping, closeExportReport]);

  const handleSelectReportPage = useCallback(
    (pageIndex: number) => {
      closeExportReport();
      exportSnapshotRef.current = null;
      setViewLayout("single");
      setCurrentPage(pageIndex);
    },
    [closeExportReport, setViewLayout, setCurrentPage],
  );

  return {
    isChoosingExport,
    setIsChoosingExport,
    isZipping,
    setIsZipping,
    unconfirmedReviewPages,
    setUnconfirmedReviewPages,
    pendingExportAction,
    setPendingExportAction,
    pendingReviewIndicesRef,
    exportSnapshotRef,
    allowUnreviewedExportRef,
    explicitlyApprovedExportPagesRef,

    exportImageFormat,
    setExportImageFormat,

    isExportReportOpen,
    exportReportRows,
    exportScanProgress,
    exportRenderProgress,
    pendingReadabilityExport,
    handleOpenExportReport,
    closeExportReport,
    continueReadabilityExport,
    selectReadabilityFinding,

    buildExportReportRows,
    scanReadabilityPage,
    collectExportReviewPages,
    exportInputSignature,
    renderExportImage,

    substituteExportPageWithOriginal,
    excludeExportPage,
    approveExportPageInPlace,
    approveAllExportPagesInPlace,

    executeDownloadAll,
    handleDownloadAll,
    executeSaveCurrentPageImage,
    saveCurrentPageImage,
    requestSinglePageExport,
    requestBookExport,

    handleCancelReview,
    handleProceedWithHold,
    handleProceedWithExport,
    handleNavigateToReviewPage,
    handleCloseExportReport,
    handleSelectReportPage,
  };
}
