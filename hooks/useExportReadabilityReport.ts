"use client";

import {
  useState,
  useRef,
  useEffect,
  useCallback,
  type MutableRefObject,
} from "react";
import { normalizePageExportSource } from "@/lib/export/pageSource";
import { scanPageGeometry, type PageGeometryResult, type ReadabilityFinding } from "@/lib/export/readabilityScan";
import { buildExportReportRowsData, type InspectedTranslatedPageSummary } from "@/lib/export/exportReportHelpers";
import type { PageCleaningResult } from "@/hooks/useCleaning";
import type { WorkspaceLayer } from "@/components/cleaning/CleaningToolbar";
import type { ExportReportRow } from "@/components/workspace/ExportReportModal";
import type { TranslatedBubble, OverlayTextStyle } from "@/lib/translationOverlay";
import type { WorkspaceExportPage } from "@/lib/export/types";

export interface UseExportReadabilityReportOptions {
  pages: WorkspaceExportPage[];
  currentPage: number;
  setCurrentPage: (page: number) => void;
  workspaceLayer: WorkspaceLayer;
  setWorkspaceLayer: (layer: WorkspaceLayer) => void;
  setViewLayout: (layout: "single" | "scroll") => void;
  cleaningResultsByPage: Map<string, PageCleaningResult>;
  bubbleCacheRef: MutableRefObject<Map<string, TranslatedBubble[]>>;
  textStyleRef: MutableRefObject<OverlayTextStyle | undefined>;
  exportSnapshotRef: MutableRefObject<{ pages: WorkspaceExportPage[]; currentPage: number } | null>;
  inspectTranslatedPages?: () => InspectedTranslatedPageSummary[];
  setIsChoosingExport: (choosing: boolean) => void;
}

export function useExportReadabilityReport({
  pages,
  currentPage,
  setCurrentPage,
  workspaceLayer,
  setWorkspaceLayer,
  setViewLayout,
  cleaningResultsByPage,
  bubbleCacheRef,
  textStyleRef,
  exportSnapshotRef,
  inspectTranslatedPages,
  setIsChoosingExport,
}: UseExportReadabilityReportOptions) {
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
    [pages, cleaningResultsByPage, bubbleCacheRef, textStyleRef, exportSnapshotRef],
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
  }, [pages, buildExportReportRows, bubbleCacheRef, scanReadabilityPage, exportSnapshotRef]);

  const closeExportReport = useCallback(() => {
    reportScanGenerationRef.current += 1;
    setIsExportReportOpen(false);
    setPendingReadabilityExport(null);
    setPendingReadabilityAck(null);
    setExportScanProgress(null);
    setIsChoosingExport(false);
  }, [setIsChoosingExport]);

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
    [closeExportReport, setViewLayout, setWorkspaceLayer, setCurrentPage, exportSnapshotRef],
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

  return {
    isExportReportOpen,
    setIsExportReportOpen,
    exportReportRows,
    setExportReportRows,
    pendingReadabilityExport,
    setPendingReadabilityExport,
    pendingReadabilityAck,
    setPendingReadabilityAck,
    acknowledgedReadabilityRef,
    exportScanProgress,
    setExportScanProgress,
    exportRenderProgress,
    setExportRenderProgress,
    reportScanGenerationRef,
    buildExportReportRows,
    scanReadabilityPage,
    handleOpenExportReport,
    closeExportReport,
    continueReadabilityExport,
    selectReadabilityFinding,
  };
}
