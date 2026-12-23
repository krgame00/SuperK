"use client";

import type { ReactElement } from "react";
import { XCircle } from "lucide-react";
import type { WorkspaceExportPage } from "@/hooks/useExportOrchestrator";
import type { WorkspaceCanvasHostProps } from "./types";

export interface CanvasFailureBannersProps {
  activePage: WorkspaceExportPage | undefined;
  batchFailures: WorkspaceCanvasHostProps["batchFailures"];
  pageTranslationFailures: WorkspaceCanvasHostProps["pageTranslationFailures"];
  onTranslateCurrentPage: WorkspaceCanvasHostProps["onTranslateCurrentPage"];
  onOpenDiagnostics: WorkspaceCanvasHostProps["onOpenDiagnostics"];
  onRetryFailedPages: WorkspaceCanvasHostProps["onRetryFailedPages"];
}

export function CanvasFailureBanners({
  activePage,
  batchFailures,
  pageTranslationFailures,
  onTranslateCurrentPage,
  onOpenDiagnostics,
  onRetryFailedPages,
}: CanvasFailureBannersProps): ReactElement {
  const activeFailure = activePage?.url ? pageTranslationFailures?.[activePage.url] : undefined;

  return (
    <>
      {activeFailure && (
        <div
          role="alert"
          data-testid="page-translation-failure-bar"
          className="w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg border border-red-500/40 bg-red-950/75 text-xs"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 text-red-400 font-semibold shrink-0">
              <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                แปลหน้านี้ไม่สำเร็จ{activeFailure.code ? ` (${activeFailure.code})` : ""}
              </span>
            </span>
            <span className="text-muted text-[11px] truncate">
              {activeFailure.message}
            </span>
            {activeFailure.cropOutcome && (
              <span
                data-testid="page-failure-crop-outcome"
                className="text-red-400 font-mono text-[10px] bg-red-950/40 px-1 py-0.5 rounded border border-red-500/30 shrink-0"
              >
                {activeFailure.cropOutcome}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenDiagnostics}
              className="px-2.5 py-1 rounded-md bg-red-600 hover:bg-red-500 text-white font-medium text-xs transition-colors cursor-pointer"
            >
              ดูสาเหตุและแก้ไข
            </button>
            <button
              type="button"
              onClick={() => void onTranslateCurrentPage?.()}
              className="px-2 py-1 rounded-md bg-surface hover:bg-surface-hover text-foreground text-xs transition-colors cursor-pointer border border-border"
            >
              ลองใหม่
            </button>
          </div>
        </div>
      )}
      {batchFailures.length > 0 && (
        <div className="w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg border border-red-500/40 bg-red-950/75 text-xs">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-red-400 font-semibold">
              <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>แปลไม่สำเร็จ {batchFailures.length} หน้า</span>
            </span>
            <span className="text-muted text-[11px] hidden sm:inline tabular-nums">
              (หน้า{" "}
              {batchFailures
                .map((f) => f.pageIndex + 1)
                .join(", ")}
              )
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenDiagnostics}
              className="px-2.5 py-1 rounded-md bg-red-600 hover:bg-red-500 text-white font-medium text-xs transition-colors cursor-pointer"
            >
              ดูสาเหตุและแก้ไข
            </button>
            <button
              type="button"
              onClick={onRetryFailedPages}
              className="px-2 py-1 rounded-md bg-surface hover:bg-surface-hover text-foreground text-xs transition-colors cursor-pointer border border-border"
            >
              ลองใหม่
            </button>
          </div>
        </div>
      )}
    </>
  );
}
