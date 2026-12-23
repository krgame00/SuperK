import type { ReactElement, RefObject } from "react";
import {
  Archive,
  BookOpen,
  ChevronDown,
  FileText,
  ImageDown,
  Layers,
  Rows3,
  Send,
  Wand2,
} from "lucide-react";

import { WorkspaceMenu, type WorkspaceMenuItem } from "@/components/workspace/WorkspaceMenu";
import {
  normalizePageExportSource,
  type ExportImageFormat,
  type PageExportSource,
} from "@/lib/export/pageSource";

export type WorkspaceExportKind =
  | "image"
  | "pdf"
  | "strip"
  | "zip"
  | "cbz"
  | "layered";

export interface WorkspaceExportPageSourceControl {
  pageNumber: number;
  value: PageExportSource | undefined;
  cleanAvailable: boolean;
  disabled: boolean;
  onChange: (source: PageExportSource) => void;
}

export interface WorkspaceExportImageFormatControl {
  value: ExportImageFormat;
  disabled: boolean;
  onChange: (format: ExportImageFormat) => void;
}

export interface WorkspaceExportPublishBack {
  busy: boolean;
  onSelect: () => void;
}

interface WorkspaceExportMenuProps {
  disabled: boolean;
  disabledKinds?: Partial<Record<WorkspaceExportKind, boolean>>;
  onExport: (kind: WorkspaceExportKind) => void;
  triggerRef?: RefObject<HTMLButtonElement | null>;
  variant?: "default" | "primary";
  pageSource?: WorkspaceExportPageSourceControl;
  imageFormat?: WorkspaceExportImageFormatControl;
  publishBack?: WorkspaceExportPublishBack;
}

const selectClass =
  "w-full appearance-none cursor-pointer rounded-md border border-border bg-background px-2.5 py-1.5 pr-7 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-40";

function ExportOptionsHeader({
  pageSource,
  imageFormat,
}: Pick<WorkspaceExportMenuProps, "pageSource" | "imageFormat">): ReactElement | null {
  if (!pageSource && !imageFormat) return null;
  return (
    <div className="mb-1.5 space-y-2 border-b border-border/70 px-1.5 pb-2.5 pt-1">
      {pageSource && (
        <label className="block space-y-1">
          <span className="block text-[11px] font-medium text-muted">
            หน้า {pageSource.pageNumber} · ส่งออกหน้านี้เป็น
          </span>
          <span className="relative block">
            <select
              aria-label="ส่งออกหน้านี้เป็น"
              className={selectClass}
              value={normalizePageExportSource(pageSource.value)}
              disabled={pageSource.disabled}
              onChange={(event) => {
                if (pageSource.disabled) return;
                pageSource.onChange(normalizePageExportSource(event.target.value));
              }}
            >
              <option value="translated">พร้อมคำแปล</option>
              <option value="original">ต้นฉบับ</option>
              <option value="clean" disabled={!pageSource.cleanAvailable}>
                ภาพคลีน
              </option>
            </select>
            <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted" />
          </span>
        </label>
      )}
      {imageFormat && (
        <label className="block space-y-1">
          <span className="block text-[11px] font-medium text-muted">นามสกุลไฟล์ภาพ</span>
          <span className="relative block">
            <select
              aria-label="สกุลไฟล์ภาพส่งออก"
              title="กำหนดให้ไฟล์ภาพตอนส่งออก (ZIP / CBZ / รูปหน้านี้) มีนามสกุลเดียวกันทั้งหมด"
              className={selectClass}
              value={imageFormat.value}
              disabled={imageFormat.disabled}
              onChange={(event) => {
                if (imageFormat.disabled) return;
                imageFormat.onChange(event.target.value as ExportImageFormat);
              }}
            >
              <option value="jpg">.JPG ทั้งหมด</option>
              <option value="png">.PNG ทั้งหมด</option>
              <option value="webp">.WEBP ทั้งหมด</option>
              <option value="auto">ตามไฟล์จริง</option>
            </select>
            <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted" />
          </span>
        </label>
      )}
    </div>
  );
}

export function WorkspaceExportMenu({
  disabled,
  disabledKinds = {},
  onExport,
  triggerRef,
  variant = "default",
  pageSource,
  imageFormat,
  publishBack,
}: WorkspaceExportMenuProps): ReactElement {
  const kinds: WorkspaceExportKind[] = [
    "image",
    "pdf",
    "strip",
    "zip",
    "cbz",
    "layered",
  ];
  const allKindsDisabled = kinds.every((kind) => disabledKinds[kind]);
  const publishItems: WorkspaceMenuItem[] = publishBack
    ? [{
        id: "publish-back",
        section: "ส่งกลับ",
        label: "ส่งคำแปลกลับไปยังหน้าอ่านบนเว็บ",
        icon: <Send className="h-4 w-4" />,
        disabled: publishBack.busy,
        onSelect: publishBack.onSelect,
      }]
    : [];

  return (
    <WorkspaceMenu
      label="ส่งออก"
      variant={variant}
      icon={
        variant === "primary" ? (
          <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
        ) : undefined
      }
      disabled={disabled || (allKindsDisabled && !publishBack)}
      triggerRef={triggerRef}
      header={<ExportOptionsHeader pageSource={pageSource} imageFormat={imageFormat} />}
      items={[
        {
          id: "image",
          label: "รูปภาพหน้านี้",
          icon: <ImageDown className="h-4 w-4" />,
          disabled: disabled || disabledKinds.image,
          onSelect: () => onExport("image"),
        },
        {
          id: "pdf",
          label: "PDF",
          icon: <FileText className="h-4 w-4" />,
          disabled: disabled || disabledKinds.pdf,
          onSelect: () => onExport("pdf"),
        },
        {
          id: "strip",
          label: "Strip ภาพยาว (JPG เดียว หรือ ZIP เมื่อแบ่งหลายส่วน)",
          icon: <Rows3 className="h-4 w-4" />,
          disabled: disabled || disabledKinds.strip,
          onSelect: () => onExport("strip"),
        },
        {
          id: "zip",
          label: "ZIP",
          icon: <Archive className="h-4 w-4" />,
          disabled: disabled || disabledKinds.zip,
          onSelect: () => onExport("zip"),
        },
        {
          id: "cbz",
          label: "CBZ",
          icon: <BookOpen className="h-4 w-4" />,
          disabled: disabled || disabledKinds.cbz,
          onSelect: () => onExport("cbz"),
        },
        {
          id: "layered",
          label: "Layered PSD / Photopea Pack (.zip)",
          icon: <Layers className="h-4 w-4 text-primary" />,
          disabled: disabled || Boolean(disabledKinds.layered),
          onSelect: () => onExport("layered"),
        },
        ...publishItems,
      ]}
    />
  );
}
