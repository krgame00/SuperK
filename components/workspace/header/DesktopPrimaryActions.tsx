import { WorkspaceAdvancedTools } from "@/components/workspace/WorkspaceAdvancedTools";
import { WorkspaceExportMenu } from "@/components/workspace/WorkspaceExportMenu";
import { WorkspacePrimaryAction } from "@/components/workspace/WorkspacePrimaryAction";
import { WorkspaceRunMenu } from "@/components/workspace/WorkspaceRunMenu";
import { normalizePageExportSource } from "@/lib/export/pageSource";
import type { WorkspaceHeaderHostProps } from "./types";

type DesktopPrimaryActionsProps = Pick<
  WorkspaceHeaderHostProps,
  | "pages"
  | "currentPage"
  | "currentPageUrl"
  | "currentCleaningResult"
  | "operationBusy"
  | "batchFailureCount"
  | "contaminatedPageCount"
  | "canOrganizeAll"
  | "primaryAction"
  | "isZipping"
  | "isChoosingExport"
  | "isExportBusy"
  | "activeBubbles"
  | "workspaceLayer"
  | "exportRenderProgress"
  | "exportImageFormat"
  | "isPublishingBack"
  | "exportTriggerRef"
  | "advancedToolsTriggerRef"
  | "onToggleSettings"
  | "onCleanCurrentPage"
  | "onCleanAllPages"
  | "onEditMask"
  | "onTranslateBook"
  | "onTranslateAllPages"
  | "onTranslateCurrent"
  | "onOrganizeAllPages"
  | "onRetryFailedPages"
  | "onScanTranslations"
  | "onRetranslateContaminated"
  | "onOpenExportReport"
  | "onOpenFindReplace"
  | "onOpenShortcuts"
  | "onExportProjectFile"
  | "onImportProjectFile"
  | "onOpenLogs"
  | "onPrimaryAction"
  | "onCancelPrimaryAction"
  | "onRequestSinglePageExport"
  | "onRequestBookExport"
  | "onPageExportSourceChange"
  | "onExportImageFormatChange"
  | "onPublishBackToReadingView"
>;

export function DesktopPrimaryActions({
  pages,
  currentPage,
  currentPageUrl,
  currentCleaningResult,
  operationBusy,
  batchFailureCount,
  contaminatedPageCount,
  canOrganizeAll,
  primaryAction,
  isZipping,
  isChoosingExport,
  isExportBusy,
  activeBubbles,
  workspaceLayer,
  exportRenderProgress,
  exportImageFormat,
  isPublishingBack,
  exportTriggerRef,
  advancedToolsTriggerRef,
  onToggleSettings,
  onCleanCurrentPage,
  onCleanAllPages,
  onEditMask,
  onTranslateBook,
  onTranslateAllPages,
  onTranslateCurrent,
  onOrganizeAllPages,
  onRetryFailedPages,
  onScanTranslations,
  onRetranslateContaminated,
  onOpenExportReport,
  onOpenFindReplace,
  onOpenShortcuts,
  onExportProjectFile,
  onImportProjectFile,
  onOpenLogs,
  onPrimaryAction,
  onCancelPrimaryAction,
  onRequestSinglePageExport,
  onRequestBookExport,
  onPageExportSourceChange,
  onExportImageFormatChange,
  onPublishBackToReadingView,
}: DesktopPrimaryActionsProps) {
  const activePage = pages[currentPage];
  const exportControlsDisabled = Boolean(isExportBusy ?? (isZipping || isChoosingExport));

  return (
    <div className="flex items-center gap-1.5" role="group" aria-label="การดำเนินการหลัก">
      {/* Primary CTA + attached Run Menu (or detached Run Menu when Export is primary) */}
      {primaryAction.kind === "busy" ? (
        <WorkspacePrimaryAction
          state={primaryAction}
          onAction={() => void onPrimaryAction()}
          onCancel={onCancelPrimaryAction}
        />
      ) : primaryAction.kind === "export" ? (
        <WorkspaceRunMenu
          busy={operationBusy}
          canRunPage={Boolean(currentPageUrl)}
          pageCount={pages.length}
          batchFailureCount={batchFailureCount}
          attachedToPrimary={false}
          onTranslateCurrent={() => void onTranslateCurrent()}
          onCleanCurrent={() => void onCleanCurrentPage()}
          onTranslateBook={() => void onTranslateBook()}
          onTranslateAllPages={onTranslateAllPages ? () => void onTranslateAllPages() : undefined}
          onCleanAllPages={onCleanAllPages ? () => void onCleanAllPages() : undefined}
          onRetryFailedPages={() => void onRetryFailedPages()}
        />
      ) : (
        <div className="inline-flex items-center">
          <WorkspacePrimaryAction
            state={primaryAction}
            attached
            onAction={() => void onPrimaryAction()}
            onCancel={onCancelPrimaryAction}
          />
          <WorkspaceRunMenu
            busy={operationBusy}
            canRunPage={Boolean(currentPageUrl)}
            pageCount={pages.length}
            batchFailureCount={batchFailureCount}
            attachedToPrimary
            onTranslateCurrent={() => void onTranslateCurrent()}
            onCleanCurrent={() => void onCleanCurrentPage()}
            onTranslateBook={() => void onTranslateBook()}
            onTranslateAllPages={onTranslateAllPages ? () => void onTranslateAllPages() : undefined}
            onCleanAllPages={onCleanAllPages ? () => void onCleanAllPages() : undefined}
            onRetryFailedPages={() => void onRetryFailedPages()}
          />
        </div>
      )}

      {/* Export Menu (holds per-page source, file format, export formats & publish-back) */}
      <WorkspaceExportMenu
        triggerRef={exportTriggerRef}
        variant={primaryAction.kind === "export" ? "primary" : "default"}
        disabled={pages.length === 0}
        disabledKinds={{
          image:
            isZipping ||
            isChoosingExport ||
            (normalizePageExportSource(activePage?.exportSource) ===
              "translated" &&
              activeBubbles.length > 0 &&
              workspaceLayer !== "translated"),
          pdf: isZipping || isChoosingExport || pages.length === 0,
          strip: isZipping || isChoosingExport || pages.length === 0,
          zip: isZipping || isChoosingExport || pages.length === 0,
          cbz: isZipping || isChoosingExport || pages.length === 0,
          layered: isZipping || isChoosingExport || pages.length === 0,
        }}
        pageSource={
          activePage && onPageExportSourceChange
            ? {
                pageNumber: currentPage + 1,
                value: activePage.exportSource,
                cleanAvailable: Boolean(currentCleaningResult?.cleanUrl),
                disabled: exportControlsDisabled,
                onChange: (source) => onPageExportSourceChange(currentPage, source),
              }
            : undefined
        }
        imageFormat={
          exportImageFormat && onExportImageFormatChange
            ? {
                value: exportImageFormat,
                disabled: exportControlsDisabled,
                onChange: onExportImageFormatChange,
              }
            : undefined
        }
        publishBack={
          activePage?.originUrl
            ? {
                busy: isPublishingBack,
                onSelect: () => void onPublishBackToReadingView(),
              }
            : undefined
        }
        onExport={(kind) => {
          if (kind === "image") {
            void onRequestSinglePageExport();
          } else {
            void onRequestBookExport(kind);
          }
        }}
      />

      {/* Batch export render progress */}
      {isZipping && exportRenderProgress && exportRenderProgress.total > 1 && (
        <span
          className="text-[11px] font-medium text-accent whitespace-nowrap tabular-nums"
          role="status"
          aria-live="polite"
        >
          กำลังสร้างภาพหน้า {exportRenderProgress.completed}/{exportRenderProgress.total}…
        </span>
      )}

      {/* Overflow Tools & Settings Menu (⋯) */}
      <WorkspaceAdvancedTools
        canClean={Boolean(currentPageUrl)}
        canEditMask={Boolean(currentCleaningResult)}
        busy={operationBusy}
        batchFailureCount={batchFailureCount}
        contaminatedPageCount={contaminatedPageCount}
        onClean={() => void onCleanCurrentPage()}
        onCleanAllPages={onCleanAllPages ? () => void onCleanAllPages() : undefined}
        onEditMask={onEditMask}
        onTranslateBook={() => void onTranslateBook()}
        onTranslateAllPages={onTranslateAllPages ? () => void onTranslateAllPages() : undefined}
        onTranslateCurrent={() => void onTranslateCurrent()}
        onOrganizeAllPages={() => void onOrganizeAllPages()}
        canOrganizeAll={canOrganizeAll}
        onRetryFailedPages={() => void onRetryFailedPages()}
        onScanTranslations={onScanTranslations}
        onRetranslateContaminated={() => void onRetranslateContaminated()}
        onOpenExportReport={onOpenExportReport}
        onOpenFindReplace={onOpenFindReplace}
        onOpenShortcuts={onOpenShortcuts}
        onExportProjectFile={onExportProjectFile}
        onImportProjectFile={onImportProjectFile}
        onOpenLogs={onOpenLogs}
        onOpenSettings={onToggleSettings}
        includeRunActions={false}
        iconOnly
        triggerRef={advancedToolsTriggerRef}
      />
    </div>
  );
}
