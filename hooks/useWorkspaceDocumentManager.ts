"use client";

import {
  useState,
  useRef,
  useEffect,
  useCallback,
  useMemo,
  type SetStateAction,
  type ChangeEvent,
  type DragEvent,
  type MutableRefObject,
} from "react";
import { undoManager } from "@/lib/undoManager";
import { clearAllImageLayers } from "@/lib/editing/imageLayerStore";
import {
  clearStoryContextStorage,
  loadStoryContextState,
  reconcileStoryContextPages,
  saveStoryContextState,
} from "@/lib/storyContextStore";
import { pageBlobStore } from "@/lib/lifecycle/pageBlobStore";
import { deleteCleaningResultForPage } from "@/lib/projectStore";
import {
  createNewProjectId,
  getActiveProjectId,
  setActiveProjectId,
} from "@/lib/storage/activeProjectScope";
import { deleteCleaningProject } from "@/lib/cleaning/client";
import { deleteRollingDiskBackups } from "@/lib/storage/projectBackupClient";
import { getGlossaryStorageKey } from "@/lib/translation/glossary";
import { getPronounMatrixStorageKey } from "@/lib/translation/pronounMatrix";
import { workspaceResourceManager } from "@/lib/lifecycle/workspaceResourceManager";
import {
  fetchExtensionPairingToken,
  importWorkspaceFiles,
} from "@/lib/workspace/workspaceFileImport";
import {
  useWorkspaceSessionRecovery,
  type SavedSessionData,
  type WorkspaceDocumentSessionBridge,
} from "@/hooks/useWorkspaceSessionRecovery";
import type { PageExportSource } from "@/lib/export/pageSource";
import type { WorkspaceExportPage } from "@/hooks/useExportOrchestrator";

export type { SavedSessionData, WorkspaceDocumentSessionBridge };
export { fetchExtensionPairingToken };

export interface UseWorkspaceDocumentManagerOptions {
  exportSnapshotRef: MutableRefObject<{
    pages: WorkspaceExportPage[];
    currentPage: number;
  } | null>;
  sessionBridgeRef: MutableRefObject<WorkspaceDocumentSessionBridge>;
}

/** A matched pair awaiting registration of the textless image as the page's clean base. */
export interface PendingTextlessMatch {
  textPageUrl: string;
  scaledCleanBlob: Blob;
  detectedBoxes?: Array<{ x: number; y: number; width: number; height: number }>;
}

export function useWorkspaceDocumentManager({
  exportSnapshotRef,
  sessionBridgeRef,
}: UseWorkspaceDocumentManagerOptions) {
  const [pages, setPages] = useState<WorkspaceExportPage[]>([]);
  const [currentPage, setCurrentPageState] = useState(0);

  const setCurrentPage = useCallback(
    (updater: SetStateAction<number>) => {
      if (!exportSnapshotRef.current) {
        setCurrentPageState(updater);
      }
    },
    [exportSnapshotRef],
  );

  const currentPageRef = useRef(currentPage);
  const pagesRef = useRef(pages);

  useEffect(() => {
    currentPageRef.current = currentPage;
  }, [currentPage]);

  useEffect(() => {
    pagesRef.current = pages;
  }, [pages]);

  const [confirmedPages, setConfirmedPagesState] = useState<Set<string>>(
    new Set(),
  );
  const confirmedPagesRef = useRef(confirmedPages);
  const setConfirmedPages = useCallback(
    (update: (previous: Set<string>) => Set<string>) => {
      const next = update(confirmedPagesRef.current);
      confirmedPagesRef.current = next;
      setConfirmedPagesState(next);
    },
    [],
  );

  const confirmedMissingTranslationsRef = useRef<Map<string, string>>(
    new Map(),
  );
  const [brokenPages, setBrokenPages] = useState<Set<string>>(new Set());

  const [isDragging, setIsDragging] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importStatusMessage, setImportStatusMessage] = useState<string | null>(
    null,
  );

  const [pendingTextlessMatches, setPendingTextlessMatches] = useState<
    PendingTextlessMatch[]
  >([]);
  const textlessScanActiveRef = useRef(false);

  // Sync workspace resource manager navigation
  useEffect(() => {
    if (pages.length > 0) {
      const pageIds = pages.map((p, idx) => p.id || `page_${idx}`);
      workspaceResourceManager.updateNavigation(pageIds, currentPage);
    }
  }, [pages, currentPage]);

  const pageUrls = useMemo(() => pages.map((p) => p.url), [pages]);
  const pageIds = useMemo(() => pages.map((p) => p.id), [pages]);
  const pageNames = useMemo(() => pages.map((p) => p.name), [pages]);

  const {
    savedSessionData,
    setSavedSessionData,
    diskBackupSummary,
    isRestoringDiskBackup,
    handleRestoreSavedSession,
    handleClearSavedSession,
    handleRestoreDiskBackup,
    handleDismissDiskBackup,
    handleExportProjectFile,
    handleImportProjectFile,
  } = useWorkspaceSessionRecovery({
    sessionBridgeRef,
    pagesRef,
    setPages,
    setCurrentPage,
  });

  /** Batch removal with the same blob-cleanup and pagination rules as handleDeletePage. */
  const detachPagesByUrl = useCallback(
    (urls: string[]) => {
      if (exportSnapshotRef.current) return;
      const removeUrls = new Set(urls);
      for (const page of pagesRef.current) {
        if (removeUrls.has(page.url) && page.id) {
          pageBlobStore.delete(page.id);
        }
      }
      setPages((prev) => {
        const next = prev.filter((page) => !removeUrls.has(page.url));
        let removedBeforeCurrent = 0;
        for (let i = 0; i < prev.length && i < currentPageRef.current; i++) {
          if (removeUrls.has(prev[i].url)) removedBeforeCurrent += 1;
        }
        const nextCurrent = Math.max(0, currentPageRef.current - removedBeforeCurrent);
        if (next.length === 0) setCurrentPage(0);
        else if (nextCurrent >= next.length) setCurrentPage(next.length - 1);
        else setCurrentPage(nextCurrent);
        return next;
      });
    },
    [exportSnapshotRef, setCurrentPage],
  );

  const startTextlessPairScan = useCallback(
    (candidates: { url: string; name: string }[]) => {
      if (textlessScanActiveRef.current) return;
      textlessScanActiveRef.current = true;
      void (async () => {
        try {
          const { detectAndPairTextlessPages } = await import(
            "@/lib/cleaning/textlessMatcher"
          );
          const outcome = await detectAndPairTextlessPages(candidates);
          if (outcome.matchedPairs.length === 0) return;
          detachPagesByUrl(outcome.matchedPairs.map((pair) => pair.textlessPage.url));
          setPendingTextlessMatches(
            outcome.matchedPairs.map((pair) => ({
              textPageUrl: pair.textPage.url,
              scaledCleanBlob: pair.scaledCleanBlob,
              detectedBoxes: pair.detectedBoxes,
            })),
          );
          const toast = (await import("react-hot-toast")).default;
          toast.success(
            `จับคู่หน้า textless ได้ ${outcome.matchedPairs.length} คู่ — ใช้ภาพ no-text เป็นพื้นหลังแล้ว`,
          );
        } catch {
          // The matcher fails open; a crashed scan must never drop user pages.
        } finally {
          textlessScanActiveRef.current = false;
        }
      })();
    },
    [detachPagesByUrl],
  );

  const processFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0 || isImporting || exportSnapshotRef.current) return;

      setIsImporting(true);
      setImportStatusMessage("กำลังจัดเตรียมไฟล์...");

      try {
        const { newPages, failureCount, importedProject } =
          await importWorkspaceFiles({
            files,
            onStatusMessage: setImportStatusMessage,
            restoreSavedSession: sessionBridgeRef.current?.restoreSavedSession,
            onProjectRestored: (restoredPages, restoredCurrentPage) => {
              setPages(restoredPages);
              setCurrentPage(restoredCurrentPage);
              setSavedSessionData(null);
            },
          });

        if (importedProject) return;

        if (newPages.length > 0) {
          setPages((prev) => {
            const updated = [...prev, ...newPages];
            if (prev.length === 0) {
              setCurrentPage(0);
              sessionBridgeRef.current?.setActiveBubbles?.([]);
            }
            return updated;
          });
          const toast = (await import("react-hot-toast")).default;
          toast.success(`นำเข้าสำเร็จ ${newPages.length} หน้า`);
          if (newPages.length >= 2) startTextlessPairScan(newPages);
        } else if (failureCount > 0) {
          const toast = (await import("react-hot-toast")).default;
          toast.error("ไม่สามารถนำเข้าไฟล์ที่เลือกได้ กรุณาตรวจสอบรูปแบบไฟล์");
        }
      } finally {
        setIsImporting(false);
        setImportStatusMessage(null);
      }
    },
    [
      isImporting,
      exportSnapshotRef,
      setCurrentPage,
      sessionBridgeRef,
      startTextlessPairScan,
      setSavedSessionData,
    ],
  );

  const handleImageUpload = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(e.target.files || []);
      if (files.length === 0) return;
      await processFiles(files);
      e.target.value = "";
    },
    [processFiles],
  );

  const handleDragOver = useCallback((e: DragEvent) => {
    const hasFiles =
      e.dataTransfer.types &&
      Array.from(e.dataTransfer.types).includes("Files");
    if (hasFiles) {
      e.preventDefault();
      setIsDragging(true);
    }
  }, []);

  const handleDragLeave = useCallback((e: DragEvent) => {
    e.preventDefault();
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsDragging(false);
    }
  }, []);

  const handleDrop = useCallback(
    async (e: DragEvent) => {
      e.preventDefault();
      setIsDragging(false);
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        const files = Array.from(e.dataTransfer.files);
        await processFiles(files);
      }
    },
    [processFiles],
  );

  const handleDeletePage = useCallback(
    (i: number) => {
      if (exportSnapshotRef.current) return;
      const targetPage = pagesRef.current[i];
      if (targetPage?.id) {
        pageBlobStore.delete(targetPage.id);
      }
      if (targetPage) {
        void deleteCleaningResultForPage(targetPage.url, targetPage.id);
      }
      setPages((prev) => {
        const newPages = prev.filter((_, idx) => idx !== i);
        saveStoryContextState(
          reconcileStoryContextPages(
            loadStoryContextState(),
            newPages.map((p) => p.url),
          ),
        );
        if (newPages.length === 0) setCurrentPage(0);
        else if (currentPageRef.current >= newPages.length)
          setCurrentPage(newPages.length - 1);
        else if (currentPageRef.current > i)
          setCurrentPage(currentPageRef.current - 1);
        return newPages;
      });
    },
    [exportSnapshotRef, setCurrentPage],
  );

  const handleRemovePage = useCallback(
    (idx: number) => {
      if (exportSnapshotRef.current) return;
      const targetPage = pagesRef.current[idx];
      if (targetPage?.id) {
        pageBlobStore.delete(targetPage.id);
      }
      if (targetPage) {
        void deleteCleaningResultForPage(targetPage.url, targetPage.id);
      }
      setPages((prev) => {
        const newPages = prev.filter((_, i) => i !== idx);
        saveStoryContextState(
          reconcileStoryContextPages(
            loadStoryContextState(),
            newPages.map((p) => p.url),
          ),
        );
        if (newPages.length === 0) setCurrentPage(0);
        else if (currentPageRef.current >= newPages.length)
          setCurrentPage(newPages.length - 1);
        return newPages;
      });
      void import("react-hot-toast").then((m) =>
        m.default("ลบรูปพังออกแล้ว", { duration: 1500 }),
      );
    },
    [exportSnapshotRef, setCurrentPage],
  );

  const handleReorderPages = useCallback(
    (reordered: WorkspaceExportPage[]) => {
      if (!exportSnapshotRef.current) {
        saveStoryContextState(
          reconcileStoryContextPages(
            loadStoryContextState(),
            reordered.map((p) => p.url),
          ),
        );
        setPages(reordered);
      }
    },
    [exportSnapshotRef],
  );

  const handleClearAllPages = useCallback(() => {
    if (exportSnapshotRef.current) return;
    const previousProjectId = getActiveProjectId();
    undoManager.clear();
    workspaceResourceManager.clear();
    clearAllImageLayers();
    clearStoryContextStorage(previousProjectId);
    if (typeof window !== "undefined") {
      try {
        window.localStorage?.removeItem(getGlossaryStorageKey(previousProjectId));
        window.localStorage?.removeItem(getPronounMatrixStorageKey(previousProjectId));
      } catch {
        // Ignore storage removal errors
      }
    }
    setActiveProjectId(createNewProjectId());
    setPages([]);
    setCurrentPage(0);
    sessionBridgeRef.current?.clearSavedSession?.();
    if (previousProjectId) {
      void deleteCleaningProject(previousProjectId);
    }
    void deleteRollingDiskBackups();
  }, [exportSnapshotRef, setCurrentPage, sessionBridgeRef]);

  const handleImageError = useCallback((url: string) => {
    const matched = pagesRef.current.find((p) => p.url === url);
    if (matched?.id && url.startsWith("blob:")) {
      const rehydratedUrl = workspaceResourceManager.rehydrateSourceUrl(matched.id);
      if (rehydratedUrl && rehydratedUrl !== url) {
        setPages((prev) =>
          prev.map((p) => (p.id === matched.id ? { ...p, url: rehydratedUrl } : p)),
        );
        setBrokenPages((prev) => {
          if (!prev.has(url)) return prev;
          const next = new Set(prev);
          next.delete(url);
          return next;
        });
        return;
      }
    }
    setBrokenPages((prev) => new Set(prev).add(url));
  }, []);

  const handlePageExportSourceChange = useCallback(
    (pageIndex: number, source: PageExportSource) => {
      setPages((current) =>
        current.map((page, index) =>
          index === pageIndex ? { ...page, exportSource: source } : page,
        ),
      );
    },
    [],
  );

  return {
    pages,
    setPages,
    currentPage,
    setCurrentPage,
    currentPageRef,
    pagesRef,
    confirmedPages,
    setConfirmedPages,
    confirmedPagesRef,
    confirmedMissingTranslationsRef,
    brokenPages,
    setBrokenPages,
    pageUrls,
    pageIds,
    pageNames,
    isDragging,
    isImporting,
    importStatusMessage,
    processFiles,
    savedSessionData,
    setSavedSessionData,
    diskBackupSummary,
    isRestoringDiskBackup,
    handleRestoreDiskBackup,
    handleDismissDiskBackup,
    pendingTextlessMatches,
    setPendingTextlessMatches,
    handleImageUpload,
    handleDragOver,
    handleDragLeave,
    handleDrop,
    handleDeletePage,
    handleRemovePage,
    handleReorderPages,
    handleClearAllPages,
    handleImageError,
    handlePageExportSourceChange,
    handleRestoreSavedSession,
    handleClearSavedSession,
    handleExportProjectFile,
    handleImportProjectFile,
  };
}
