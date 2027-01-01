"use client";

import {
  useState,
  useEffect,
  useCallback,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import { deriveProjectExportName } from "@/lib/export/exportManager";
import {
  fetchLatestDiskBackupSummary,
  restoreLatestDiskProjectBackup,
  type DiskBackupSummary,
} from "@/lib/storage/projectBackupClient";
import { fetchExtensionPairingToken } from "@/lib/workspace/workspaceFileImport";
import type { WorkspaceExportPage } from "@/lib/export/types";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import type { WorkspaceLayer } from "@/components/cleaning/CleaningToolbar";
import type { LegacyTargetPage } from "@/hooks/useTranslation";

export interface SavedSessionData {
  pages: {
    url: string;
    name: string;
    originUrl?: string;
    unrecoverableSource?: boolean;
  }[];
  currentPage: number;
  hasUnrecoverableSources?: boolean;
}

export interface WorkspaceDocumentSessionBridge {
  restoreSavedSession?: () => Promise<{
    pages: WorkspaceExportPage[];
    currentPage: number;
    hasUnrecoverableSources?: boolean;
    bubbleCache?: Map<string, TranslatedBubble[]>;
    translatedImageCache?: Map<string, string>;
  } | null>;
  clearSavedSession?: () => Promise<void> | void;
  setActiveBubbles?: (bubbles: TranslatedBubble[]) => void;
  setWorkspaceLayer?: (layer: WorkspaceLayer) => void;
  inspectLegacyTargets?: () => LegacyTargetPage[];
  setLegacyTargetPages?: (pages: LegacyTargetPage[]) => void;
}

export interface UseWorkspaceSessionRecoveryOptions {
  sessionBridgeRef: MutableRefObject<WorkspaceDocumentSessionBridge>;
  pagesRef: MutableRefObject<WorkspaceExportPage[]>;
  setPages: Dispatch<SetStateAction<WorkspaceExportPage[]>>;
  setCurrentPage: (updater: SetStateAction<number>) => void;
}

export function useWorkspaceSessionRecovery({
  sessionBridgeRef,
  pagesRef,
  setPages,
  setCurrentPage,
}: UseWorkspaceSessionRecoveryOptions) {
  const [savedSessionData, setSavedSessionData] =
    useState<SavedSessionData | null>(null);
  const [diskBackupSummary, setDiskBackupSummary] =
    useState<DiskBackupSummary | null>(null);
  const [isRestoringDiskBackup, setIsRestoringDiskBackup] = useState(false);

  // Check for saved IndexedDB session on mount; fall back to local disk auto-backup if empty
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(async () => {
      if (cancelled) return;
      const restoreFn = sessionBridgeRef.current?.restoreSavedSession;
      if (!restoreFn) return;
      const saved = await restoreFn();
      if (cancelled) return;
      if (saved && saved.pages && saved.pages.length > 0) {
        setSavedSessionData({
          pages: saved.pages,
          currentPage: saved.currentPage,
          hasUnrecoverableSources: saved.hasUnrecoverableSources,
        });
        setDiskBackupSummary(null);
        return;
      }
      if (typeof process !== "undefined" && process.env?.NODE_ENV === "test") return;
      const latestBackup = await fetchLatestDiskBackupSummary();
      if (!cancelled && latestBackup) {
        setDiskBackupSummary(latestBackup);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [sessionBridgeRef]);

  // Check for extension workspace handoff parameter (?handoff=hnd_...)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const handoffId = params.get("handoff");
    if (!handoffId) return;

    window.history.replaceState({}, document.title, window.location.pathname);

    (async () => {
      try {
        const pairingToken = await fetchExtensionPairingToken();
        const authHeaders = pairingToken
          ? { Authorization: `Bearer ${pairingToken}` }
          : undefined;
        const res = await fetch(
          `/api/extension/workspace/append?id=${encodeURIComponent(handoffId)}&ack=manual`,
          {
            headers: authHeaders,
          },
        );
        if (!res.ok) return;
        const handoffData = await res.json();

        const [{ appendPageToProjectSession }, { verifyWorkspaceHandoff }] =
          await Promise.all([
            import("@/lib/projectStore"),
            import("@/lib/extension/workspaceHandoff"),
          ]);
        const verifiedHandoff = await verifyWorkspaceHandoff(handoffData);
        const appendRes = await appendPageToProjectSession({
          pageUrl: verifiedHandoff.pageUrl,
          name: handoffData.name || `Extension Page`,
          cleanUrl: handoffData.cleanUrl,
          bubbles: verifiedHandoff.bubbles,
          originUrl: handoffData.originUrl,
          readerImageUrl: verifiedHandoff.readerImageUrl,
          targetIdentity: verifiedHandoff.targetIdentity,
          sourceFingerprint: verifiedHandoff.sourceRevision,
        });
        // Explicit ack (INT-F02): consume server handoff only after durable IDB append succeeds.
        void fetch(
          `/api/extension/workspace/append?id=${encodeURIComponent(handoffId)}`,
          { method: "DELETE", headers: authHeaders },
        ).catch(() => {});

        const restoreFn = sessionBridgeRef.current?.restoreSavedSession;
        const restored = restoreFn ? await restoreFn() : null;
        if (restored && restored.pages.length > 0) {
          setPages(restored.pages);
          setCurrentPage(appendRes.pageIndex);
          setSavedSessionData(null);
          const pendingLegacy =
            sessionBridgeRef.current?.inspectLegacyTargets?.();
          if (pendingLegacy && pendingLegacy.length > 0) {
            sessionBridgeRef.current?.setLegacyTargetPages?.(pendingLegacy);
          }
        }
        const toast = (await import("react-hot-toast")).default;
        toast("✨ นำเข้าภาพจาก Chrome Extension เรียบร้อยแล้ว!", {
          duration: 2500,
        });
      } catch (err) {
        console.error("Failed to process extension handoff:", err);
      }
    })();
  }, [sessionBridgeRef, setCurrentPage, setPages]);

  const handleRestoreSavedSession = useCallback(async () => {
    const restoreFn = sessionBridgeRef.current?.restoreSavedSession;
    if (!restoreFn) return;
    const restored = await restoreFn();
    if (restored && restored.pages.length > 0) {
      setPages(restored.pages);
      setCurrentPage(restored.currentPage || 0);
      setSavedSessionData(null);
      const hasTranslations = Boolean(
        (restored.bubbleCache && restored.bubbleCache.size > 0) ||
          (restored.translatedImageCache &&
            restored.translatedImageCache.size > 0),
      );
      if (hasTranslations) {
        sessionBridgeRef.current?.setWorkspaceLayer?.("translated");
      }
      const pendingLegacy =
        sessionBridgeRef.current?.inspectLegacyTargets?.();
      if (pendingLegacy && pendingLegacy.length > 0) {
        sessionBridgeRef.current?.setLegacyTargetPages?.(pendingLegacy);
      }
    }
    const toast = (await import("react-hot-toast")).default;
    if (savedSessionData?.hasUnrecoverableSources) {
      toast(
        "ดึงข้อมูลคำแปลกลับมาแล้ว กรุณานำเข้ารูปภาพต้นฉบับใหม่",
        { duration: 4000, icon: "⚠️" },
      );
    } else {
      toast("ดึงค่างานเดิมกลับมาเรียบร้อย!", { duration: 2000 });
    }
  }, [sessionBridgeRef, setCurrentPage, setPages, savedSessionData]);

  const handleClearSavedSession = useCallback(() => {
    sessionBridgeRef.current?.clearSavedSession?.();
    setSavedSessionData(null);
    void import("react-hot-toast").then((m) =>
      m.default("ล้างเซสชันเก่าแล้ว", { duration: 1500 }),
    );
  }, [sessionBridgeRef]);

  const handleRestoreDiskBackup = useCallback(async () => {
    if (isRestoringDiskBackup) return;
    setIsRestoringDiskBackup(true);
    const toast = (await import("react-hot-toast")).default;
    try {
      const imported = await restoreLatestDiskProjectBackup();
      if (!imported || imported.pages.length === 0) {
        toast.error("ไม่พบไฟล์สำรองบนดิสก์หรือไฟล์ไม่สามารถกู้คืนได้");
        return;
      }
      const restoreFn = sessionBridgeRef.current?.restoreSavedSession;
      const restored = restoreFn ? await restoreFn() : imported;
      if (restored && restored.pages.length > 0) {
        setPages(restored.pages);
        setCurrentPage(restored.currentPage);
        setSavedSessionData(null);
        setDiskBackupSummary(null);
        const hasTranslations = Boolean(
          (restored.bubbleCache && restored.bubbleCache.size > 0) ||
            (restored.translatedImageCache &&
              restored.translatedImageCache.size > 0),
        );
        if (hasTranslations) {
          sessionBridgeRef.current?.setWorkspaceLayer?.("translated");
        }
        toast.success(`💾 กู้คืนงานจากดิสก์สำเร็จ (${restored.pages.length} หน้า)!`);
      }
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : "กู้คืนไฟล์สำรองจากดิสก์ไม่สำเร็จ",
      );
    } finally {
      setIsRestoringDiskBackup(false);
    }
  }, [isRestoringDiskBackup, sessionBridgeRef, setCurrentPage, setPages]);

  const handleDismissDiskBackup = useCallback(() => {
    setDiskBackupSummary(null);
  }, []);

  const handleExportProjectFile = useCallback(async () => {
    const toast = (await import("react-hot-toast")).default;
    try {
      const { exportPortableProjectBundle } = await import(
        "@/lib/projectStore"
      );
      const bundle = await exportPortableProjectBundle();
      if (!bundle) {
        toast.error("ยังไม่มีข้อมูลโปรเจกต์ให้บันทึก");
        return;
      }
      const blob = new Blob([JSON.stringify(bundle)], {
        type: "application/octet-stream;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${deriveProjectExportName(pagesRef.current, "SuperK_Project")}.superk`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("💾 บันทึกไฟล์โปรเจกต์ (.superk) เรียบร้อยแล้ว!");
    } catch {
      toast.error("บันทึกไฟล์โปรเจกต์ไม่สำเร็จ");
    }
  }, [pagesRef]);

  const handleImportProjectFile = useCallback(() => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".superk,.superk.json,.json,application/json,application/octet-stream";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      const toast = (await import("react-hot-toast")).default;
      try {
        const { importPortableProjectBundle } = await import(
          "@/lib/projectStore"
        );
        const raw = await file.text();
        await importPortableProjectBundle(raw);
        const restoreFn = sessionBridgeRef.current?.restoreSavedSession;
        const restored = restoreFn ? await restoreFn() : null;
        if (restored && restored.pages.length > 0) {
          setPages(restored.pages);
          setCurrentPage(restored.currentPage);
          setSavedSessionData(null);
          toast.success(`📂 เปิดโปรเจกต์สำเร็จ (${restored.pages.length} หน้า)!`);
        }
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : "ไม่สามารถเปิดไฟล์โปรเจกต์นี้ได้",
        );
      }
    };
    input.click();
  }, [sessionBridgeRef, setCurrentPage, setPages]);

  return {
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
  };
}
