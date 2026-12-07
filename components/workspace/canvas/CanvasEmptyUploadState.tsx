"use client";

import type { ReactElement } from "react";
import { AlertTriangle, FolderOpen, HardDrive, Loader2, Save, ShieldCheck, Upload } from "lucide-react";
import type { WorkspaceCanvasHostProps } from "./types";

export type CanvasEmptyUploadStateProps = Pick<
  WorkspaceCanvasHostProps,
  | "isDragging"
  | "isImporting"
  | "importStatusMessage"
  | "onImageUpload"
  | "savedSessionData"
  | "onRestoreSavedSession"
  | "onClearSavedSession"
  | "diskBackupSummary"
  | "isRestoringDiskBackup"
  | "onRestoreDiskBackup"
  | "onDismissDiskBackup"
>;

function formatBackupSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function CanvasEmptyUploadState({
  isDragging,
  isImporting,
  importStatusMessage,
  onImageUpload,
  savedSessionData,
  onRestoreSavedSession,
  onClearSavedSession,
  diskBackupSummary,
  isRestoringDiskBackup,
  onRestoreDiskBackup,
  onDismissDiskBackup,
}: CanvasEmptyUploadStateProps): ReactElement {
  return (
    <div className="flex-1 flex flex-col items-center justify-center w-full max-w-2xl px-4 gap-4">
      {savedSessionData && (
        <div
          className={`w-full ${
            savedSessionData.hasUnrecoverableSources
              ? "bg-amber-500/10 border-amber-500/30"
              : "bg-primary/10 border-primary/30"
          } border rounded-lg p-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left animate-in fade-in slide-in-from-top-2 duration-150`}
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface border border-border">
              {savedSessionData.hasUnrecoverableSources ? (
                <AlertTriangle className="h-4 w-4 text-amber-400" aria-hidden="true" />
              ) : (
                <Save className="h-4 w-4 text-primary" aria-hidden="true" />
              )}
            </div>
            <div>
              <h4 className="text-sm font-semibold text-foreground">
                {savedSessionData.hasUnrecoverableSources
                  ? `พบข้อมูลคำแปลค้างไว้ (${savedSessionData.pages.length} หน้า) แต่รูปต้นฉบับหมดอายุ`
                  : `พบงานแปลค้างไว้ล่าสุด (${savedSessionData.pages.length} หน้า)`}
              </h4>
              <p className="text-xs text-muted">
                {savedSessionData.hasUnrecoverableSources
                  ? "ระบบจำข้อมูลคำแปลและตำแหน่งบอลลูนไว้ แต่รูปต้นฉบับ session เดิมหมดอายุแล้ว กรุณานำเข้ารูปภาพใหม่เพื่อทำต่อ"
                  : "ระบบจำสถานะคำแปลและรูปภาพเดิมไว้ สามารถดึงกลับมาทำต่อได้ทันที"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={() => void onRestoreSavedSession()}
              className="inline-flex items-center gap-1.5 bg-primary text-primary-content hover:bg-primary-hover px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
              <span>คืนค่างานเดิม</span>
            </button>
            <button
              type="button"
              onClick={onClearSavedSession}
              className="bg-surface hover:bg-surface-hover text-muted hover:text-foreground border border-surface-hover px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer"
            >
              ล้างแล้วเริ่มใหม่
            </button>
          </div>
        </div>
      )}

      {!savedSessionData && diskBackupSummary && onRestoreDiskBackup && (
        <div
          data-testid="disk-backup-recovery-banner"
          className="w-full bg-emerald-500/10 border-emerald-500/30 border rounded-lg p-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left animate-in fade-in slide-in-from-top-2 duration-150"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface border border-border"><ShieldCheck className="h-4 w-4 text-emerald-400" aria-hidden="true" /></div>
            <div>
              <h4 className="text-sm font-semibold text-foreground">
                พบไฟล์สำรองอัตโนมัติบนดิสก์ ({formatBackupSize(diskBackupSummary.bytes)})
              </h4>
              <p className="text-xs text-muted">
                อัปเดตล่าสุด {new Date(diskBackupSummary.updatedAt).toLocaleString("th-TH")} · กู้คืนงานแปลและภาพคลีนได้ทันทีแม้ล้างข้อมูลเบราว์เซอร์แล้ว
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              type="button"
              disabled={isRestoringDiskBackup}
              onClick={() => void onRestoreDiskBackup()}
              className="inline-flex items-center gap-1.5 bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isRestoringDiskBackup ? "กำลังกู้คืน..." : "กู้คืนจากดิสก์"}</span>
            </button>
            {onDismissDiskBackup && (
              <button
                type="button"
                disabled={isRestoringDiskBackup}
                onClick={onDismissDiskBackup}
                className="bg-surface hover:bg-surface-hover text-muted hover:text-foreground border border-surface-hover px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer"
              >
                ซ่อน
              </button>
            )}
          </div>
        </div>
      )}

      <div
        className={`w-full aspect-video rounded-lg border border-dashed flex flex-col items-center justify-center transition-colors duration-150 ${
          isDragging
            ? "border-primary bg-primary/5"
            : "border-surface-hover hover:border-muted"
        }`}
      >
        {isImporting ? (
          <div className="flex flex-col items-center justify-center p-6 gap-3 animate-in fade-in duration-150">
            <Loader2 className="w-8 h-8 animate-spin text-primary" />
            <p className="text-foreground text-base font-medium">
              {importStatusMessage || "กำลังนำเข้าไฟล์..."}
            </p>
            <p className="text-muted text-xs">
              กรุณารอสักครู่ ระบบกำลังประมวลผลหน้ามังงะ
            </p>
          </div>
        ) : (
          <>
            <Upload
              className={`w-8 h-8 mb-4 ${
                isDragging ? "text-primary" : "text-muted"
              }`}
            />
            <p className="text-foreground text-lg mb-1 font-medium">
              Drag & Drop manga pages
            </p>
            <p className="text-muted text-sm mb-6">
              Support for Images, ZIP, CBZ, and PDF
            </p>

            <label
              htmlFor="file-upload-input"
              className="bg-surface hover:bg-surface-hover text-foreground px-6 py-2 rounded-md text-sm font-medium cursor-pointer transition-colors duration-150 border border-surface-hover focus-within:ring-2 focus-within:ring-primary focus-within:outline-none inline-flex items-center gap-2"
            >
              <span>เลือกไฟล์มังงะ (Browse Files)</span>
              <input
                id="file-upload-input"
                type="file"
                multiple
                accept="image/*,.zip,.cbz,.pdf"
                className="sr-only"
                tabIndex={0}
                disabled={isImporting}
                onChange={onImageUpload}
              />
            </label>
          </>
        )}
      </div>
    </div>
  );
}
