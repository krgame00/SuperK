"use client";

import type { ReactElement, RefObject } from "react";
import {
  Eraser,
  Paintbrush,
  RotateCcw,
  ScanSearch,
  Sparkles,
  Wrench,
  ClipboardCheck,
  Search,
  Keyboard,
  FolderDown,
  FolderUp,
  ScrollText,
} from "lucide-react";

import { WorkspaceMenu, type WorkspaceMenuItem } from "@/components/workspace/WorkspaceMenu";

export interface WorkspaceAdvancedToolsProps {
  canClean: boolean;
  canEditMask: boolean;
  busy: boolean;
  batchFailureCount: number;
  contaminatedPageCount: number;
  onClean: () => void;
  onCleanAllPages?: () => void;
  onEditMask: () => void;
  onTranslateBook: () => void;
  onTranslateAllPages?: () => void;
  onTranslateCurrent?: () => void;
  onOrganizeAllPages?: () => void;
  canOrganizeAll?: boolean;
  onRetryFailedPages: () => void;
  onScanTranslations: () => void;
  onRetranslateContaminated: () => void;
  onOpenExportReport: () => void;
  onOpenFindReplace?: () => void;
  onOpenShortcuts?: () => void;
  onExportProjectFile?: () => void;
  onImportProjectFile?: () => void;
  onOpenLogs?: () => void;
  triggerRef?: RefObject<HTMLButtonElement | null>;
}

export function WorkspaceAdvancedTools({
  canClean,
  canEditMask,
  busy,
  batchFailureCount,
  contaminatedPageCount,
  onClean,
  onCleanAllPages,
  onEditMask,
  onTranslateBook,
  onTranslateAllPages,
  onTranslateCurrent,
  onOrganizeAllPages,
  canOrganizeAll = true,
  onRetryFailedPages,
  onScanTranslations,
  onRetranslateContaminated,
  onOpenExportReport,
  onOpenFindReplace,
  onOpenShortcuts,
  onExportProjectFile,
  onImportProjectFile,
  onOpenLogs,
  triggerRef,
}: WorkspaceAdvancedToolsProps): ReactElement {
  const items: WorkspaceMenuItem[] = [
    ...(onTranslateCurrent
      ? [
          {
            id: "translate-current",
            label: "แปลหน้านี้ใหม่",
            icon: <Sparkles className="h-4 w-4 text-primary" />,
            disabled: busy || !canClean,
            onSelect: onTranslateCurrent,
          },
        ]
      : []),
    {
      id: "translate-book",
      label: "แปลทุกหน้า + คลีน",
      icon: <Sparkles className="h-4 w-4 text-amber-500" />,
      disabled: busy,
      onSelect: onTranslateBook,
    },
    ...(onTranslateAllPages
      ? [
          {
            id: "translate-all-pages",
            label: "แปลทุกหน้า",
            icon: <Sparkles className="h-4 w-4 text-primary" />,
            disabled: busy,
            onSelect: onTranslateAllPages,
          },
        ]
      : []),
    ...(onCleanAllPages
      ? [
          {
            id: "clean-all-pages",
            label: "คลีนทุกหน้า",
            icon: <Eraser className="h-4 w-4 text-primary" />,
            disabled: busy,
            onSelect: onCleanAllPages,
          },
        ]
      : []),
    ...(onOrganizeAllPages
      ? [
          {
            id: "organize-all-pages",
            label: "จัดระเบียบคำแปลทุกหน้า",
            icon: <Sparkles className="h-4 w-4 text-primary" />,
            disabled: busy || !canOrganizeAll,
            onSelect: onOrganizeAllPages,
          },
        ]
      : []),
    {
      id: "clean",
      label: "คลีนข้อความใหม่",
      icon: <Eraser className="h-4 w-4 text-primary" />,
      disabled: !canClean || busy,
      onSelect: onClean,
    },
    {
      id: "export-report",
      label: "รายงานก่อนส่งออก",
      icon: <ClipboardCheck className="h-4 w-4 text-primary" />,
      disabled: busy,
      onSelect: onOpenExportReport,
    },
    ...(contaminatedPageCount > 0
      ? [
          {
            id: "retranslate-contaminated",
            label: `แปลใหม่ ${contaminatedPageCount} หน้า (ตัวอักษรปน)`,
            icon: <RotateCcw className="h-4 w-4 text-amber-400" />,
            disabled: busy,
            onSelect: onRetranslateContaminated,
          },
        ]
      : [
          {
            id: "scan-translations",
            label: "ตรวจคำแปลทั้งเล่ม",
            icon: <ScanSearch className="h-4 w-4 text-primary" />,
            disabled: busy,
            onSelect: onScanTranslations,
          },
        ]),
    {
      id: "edit-mask",
      label: "แก้ Mask",
      icon: <Paintbrush className="h-4 w-4 text-primary" />,
      disabled: !canEditMask || busy,
      onSelect: onEditMask,
    },
    ...(onOpenFindReplace
      ? [
          {
            id: "find-replace",
            label: "ค้นหาและแทนที่ (Ctrl+F)",
            icon: <Search className="h-4 w-4 text-primary" />,
            disabled: busy,
            onSelect: onOpenFindReplace,
          },
        ]
      : []),
    ...(onOpenShortcuts
      ? [
          {
            id: "shortcuts-help",
            label: "คู่มือคีย์ลัด (?)",
            icon: <Keyboard className="h-4 w-4 text-primary" />,
            disabled: false,
            onSelect: onOpenShortcuts,
          },
        ]
      : []),
    ...(onExportProjectFile
      ? [
          {
            id: "export-project-file",
            label: "บันทึกไฟล์โปรเจกต์ (.superk)",
            icon: <FolderDown className="h-4 w-4 text-primary" />,
            disabled: busy || !canClean,
            onSelect: onExportProjectFile,
          },
        ]
      : []),
    ...(onImportProjectFile
      ? [
          {
            id: "import-project-file",
            label: "เปิดไฟล์โปรเจกต์ (.superk)",
            icon: <FolderUp className="h-4 w-4 text-primary" />,
            disabled: busy,
            onSelect: onImportProjectFile,
          },
        ]
      : []),
    ...(onOpenLogs
      ? [
          {
            id: "system-logs",
            label: "บันทึกข้อผิดพลาด (Logs)",
            icon: <ScrollText className="h-4 w-4 text-primary" />,
            disabled: false,
            onSelect: onOpenLogs,
          },
        ]
      : []),
    ...(batchFailureCount > 0
      ? [
          {
            id: "retry-failed",
            label: `ลองใหม่ ${batchFailureCount} หน้าที่พลาด`,
            icon: <RotateCcw className="h-4 w-4 text-amber-400" />,
            disabled: busy,
            onSelect: onRetryFailedPages,
          },
        ]
      : []),
  ];

  return (
    <WorkspaceMenu
      label="เครื่องมือ"
      disabled={busy}
      triggerRef={triggerRef}
      icon={<Wrench className="h-3.5 w-3.5 text-muted" aria-hidden="true" />}
      items={items}
    />
  );
}
