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
  MoreHorizontal,
  Settings,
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
  onOpenSettings?: () => void;
  /** Desktop moves translate/clean/mask commands to the run menu and canvas toolbar. */
  includeRunActions?: boolean;
  iconOnly?: boolean;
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
  onOpenSettings,
  includeRunActions = true,
  iconOnly = false,
  triggerRef,
}: WorkspaceAdvancedToolsProps): ReactElement {
  const reviewSection = includeRunActions ? undefined : "ตรวจและจัดการ";
  const systemSection = includeRunActions ? undefined : "โปรเจกต์และระบบ";
  const allItems: WorkspaceMenuItem[] = [
    ...(onTranslateCurrent
      ? [
          {
            id: "translate-current",
            label: "แปลหน้านี้ใหม่",
            icon: <Sparkles className="h-4 w-4 text-muted" />,
            disabled: busy || !canClean,
            onSelect: onTranslateCurrent,
          },
        ]
      : []),
    {
      id: "translate-book",
      label: "แปลทุกหน้า + คลีน",
      icon: <Sparkles className="h-4 w-4 text-primary" />,
      disabled: busy,
      onSelect: onTranslateBook,
    },
    ...(onTranslateAllPages
      ? [
          {
            id: "translate-all-pages",
            label: "แปลทุกหน้า",
            icon: <Sparkles className="h-4 w-4 text-muted" />,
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
            icon: <Eraser className="h-4 w-4 text-muted" />,
            disabled: busy,
            onSelect: onCleanAllPages,
          },
        ]
      : []),
    ...(onOpenFindReplace
      ? [
          {
            id: "find-replace",
            section: reviewSection,
            label: "ค้นหาและแทนที่ (Ctrl+F)",
            icon: <Search className="h-4 w-4 text-muted" />,
            disabled: busy,
            onSelect: onOpenFindReplace,
          },
        ]
      : []),
    ...(onOrganizeAllPages
      ? [
          {
            id: "organize-all-pages",
            section: reviewSection,
            label: "จัดระเบียบคำแปลทุกหน้า",
            icon: <Sparkles className="h-4 w-4 text-muted" />,
            disabled: busy || !canOrganizeAll,
            onSelect: onOrganizeAllPages,
          },
        ]
      : []),
    {
      id: "clean",
      label: "คลีนข้อความใหม่",
      icon: <Eraser className="h-4 w-4 text-muted" />,
      disabled: !canClean || busy,
      onSelect: onClean,
    },
    ...(contaminatedPageCount > 0
      ? [
          {
            id: "retranslate-contaminated",
            section: reviewSection,
            label: `แปลใหม่ ${contaminatedPageCount} หน้า (ตัวอักษรปน)`,
            icon: <RotateCcw className="h-4 w-4 text-amber-400" />,
            disabled: busy,
            onSelect: onRetranslateContaminated,
          },
        ]
      : [
          {
            id: "scan-translations",
            section: reviewSection,
            label: "ตรวจคำแปลทั้งเล่ม",
            icon: <ScanSearch className="h-4 w-4 text-muted" />,
            disabled: busy,
            onSelect: onScanTranslations,
          },
        ]),
    {
      id: "export-report",
      section: reviewSection,
      label: "รายงานก่อนส่งออก",
      icon: <ClipboardCheck className="h-4 w-4 text-muted" />,
      disabled: busy,
      onSelect: onOpenExportReport,
    },
    {
      id: "edit-mask",
      label: "แก้ Mask",
      icon: <Paintbrush className="h-4 w-4 text-muted" />,
      disabled: !canEditMask || busy,
      onSelect: onEditMask,
    },
    ...(onExportProjectFile
      ? [
          {
            id: "export-project-file",
            section: systemSection,
            label: "บันทึกไฟล์โปรเจกต์ (.superk)",
            icon: <FolderDown className="h-4 w-4 text-muted" />,
            disabled: busy || !canClean,
            onSelect: onExportProjectFile,
          },
        ]
      : []),
    ...(onImportProjectFile
      ? [
          {
            id: "import-project-file",
            section: systemSection,
            label: "เปิดไฟล์โปรเจกต์ (.superk)",
            icon: <FolderUp className="h-4 w-4 text-muted" />,
            disabled: busy,
            onSelect: onImportProjectFile,
          },
        ]
      : []),
    ...(onOpenLogs
      ? [
          {
            id: "system-logs",
            section: systemSection,
            label: "บันทึกข้อผิดพลาด (Logs)",
            icon: <ScrollText className="h-4 w-4 text-muted" />,
            disabled: false,
            onSelect: onOpenLogs,
          },
        ]
      : []),
    ...(onOpenShortcuts
      ? [
          {
            id: "shortcuts-help",
            section: systemSection,
            label: "คู่มือคีย์ลัด (?)",
            icon: <Keyboard className="h-4 w-4 text-muted" />,
            disabled: false,
            onSelect: onOpenShortcuts,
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
    ...(onOpenSettings
      ? [
          {
            id: "settings",
            section: systemSection,
            label: "ตั้งค่า API, ฟอนต์, คำศัพท์",
            icon: <Settings className="h-4 w-4 text-muted" />,
            disabled: false,
            onSelect: onOpenSettings,
          },
        ]
      : []),
  ];
  const items = includeRunActions
    ? allItems
    : allItems.filter((item) => !RUN_ACTION_IDS.has(item.id));

  return (
    <WorkspaceMenu
      label="เครื่องมือ"
      disabled={busy && includeRunActions}
      triggerRef={triggerRef}
      iconOnly={iconOnly}
      icon={
        iconOnly ? (
          <MoreHorizontal className="h-4 w-4 text-muted" aria-hidden="true" />
        ) : (
          <Wrench className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
        )
      }
      items={items}
    />
  );
}

const RUN_ACTION_IDS = new Set([
  "translate-current",
  "translate-book",
  "translate-all-pages",
  "clean-all-pages",
  "clean",
  "edit-mask",
  "retry-failed",
]);
