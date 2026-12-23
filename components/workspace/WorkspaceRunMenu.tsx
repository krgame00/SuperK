"use client";

import type { ReactElement } from "react";
import { ChevronDown, Eraser, Languages, RotateCcw, Sparkles } from "lucide-react";
import { WorkspaceMenu, type WorkspaceMenuItem } from "@/components/workspace/WorkspaceMenu";

export interface WorkspaceRunMenuProps {
  busy: boolean;
  canRunPage: boolean;
  pageCount: number;
  batchFailureCount: number;
  attachedToPrimary: boolean;
  onTranslateCurrent: () => void;
  onCleanCurrent: () => void;
  onTranslateBook: () => void;
  onTranslateAllPages?: () => void;
  onCleanAllPages?: () => void;
  onRetryFailedPages: () => void;
}

export function WorkspaceRunMenu({
  busy,
  canRunPage,
  pageCount,
  batchFailureCount,
  attachedToPrimary,
  onTranslateCurrent,
  onCleanCurrent,
  onTranslateBook,
  onTranslateAllPages,
  onCleanAllPages,
  onRetryFailedPages,
}: WorkspaceRunMenuProps): ReactElement {
  const pageSection = "หน้านี้";
  const bookSection = `ทั้งเล่ม (${pageCount} หน้า)`;
  const items: WorkspaceMenuItem[] = [
    {
      id: "translate-current",
      section: pageSection,
      label: "แปลหน้านี้ใหม่",
      icon: <Sparkles className="h-4 w-4 text-muted" />,
      disabled: busy || !canRunPage,
      onSelect: onTranslateCurrent,
    },
    {
      id: "clean",
      section: pageSection,
      label: "คลีนข้อความใหม่",
      icon: <Eraser className="h-4 w-4 text-muted" />,
      disabled: busy || !canRunPage,
      onSelect: onCleanCurrent,
    },
    {
      id: "translate-book",
      section: bookSection,
      label: "แปลทุกหน้า + คลีน",
      icon: <Sparkles className="h-4 w-4 text-primary" />,
      disabled: busy,
      onSelect: onTranslateBook,
    },
    ...(onTranslateAllPages
      ? [{
          id: "translate-all-pages",
          section: bookSection,
          label: "แปลทุกหน้า",
          icon: <Sparkles className="h-4 w-4 text-muted" />,
          disabled: busy,
          onSelect: onTranslateAllPages,
        }]
      : []),
    ...(onCleanAllPages
      ? [{
          id: "clean-all-pages",
          section: bookSection,
          label: "คลีนทุกหน้า",
          icon: <Eraser className="h-4 w-4 text-muted" />,
          disabled: busy,
          onSelect: onCleanAllPages,
        }]
      : []),
    ...(batchFailureCount > 0
      ? [{
          id: "retry-failed",
          section: bookSection,
          label: `ลองใหม่ ${batchFailureCount} หน้าที่พลาด`,
          icon: <RotateCcw className="h-4 w-4 text-amber-400" />,
          disabled: busy,
          onSelect: onRetryFailedPages,
        }]
      : []),
  ];

  if (attachedToPrimary) {
    return (
      <WorkspaceMenu
        label="ตัวเลือกการแปล"
        iconOnly
        variant="primary"
        icon={<ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />}
        triggerClassName="rounded-l-none border-l border-l-primary-content/25"
        disabled={busy}
        items={items}
      />
    );
  }

  return (
    <WorkspaceMenu
      label="แปล"
      icon={<Languages className="h-3.5 w-3.5 text-muted" aria-hidden="true" />}
      disabled={busy}
      items={items}
    />
  );
}
