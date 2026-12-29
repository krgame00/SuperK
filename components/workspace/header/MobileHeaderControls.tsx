import { Loader2, Menu, Send, X } from "lucide-react";
import { WorkspaceAdvancedTools } from "@/components/workspace/WorkspaceAdvancedTools";
import { WorkspacePrimaryAction } from "@/components/workspace/WorkspacePrimaryAction";
import type { WorkspaceHeaderHostProps } from "./types";

type MobileHeaderControlsProps = Pick<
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
  | "isMobileMenuOpen"
  | "isPublishingBack"
  | "onToggleMobileMenu"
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
  | "onPublishBackToReadingView"
>;

export function MobileHeaderControls({
  pages,
  currentPage,
  currentPageUrl,
  currentCleaningResult,
  operationBusy,
  batchFailureCount,
  contaminatedPageCount,
  canOrganizeAll,
  primaryAction,
  isMobileMenuOpen,
  isPublishingBack,
  onToggleMobileMenu,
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
  onPublishBackToReadingView,
}: MobileHeaderControlsProps) {
  return (
      <div
        data-workspace-header-mobile
        className="flex lg:hidden min-w-0 items-center gap-1 sm:gap-2"
      >
        {pages[currentPage]?.originUrl && (
          <button
            type="button"
            onClick={() => void onPublishBackToReadingView()}
            disabled={isPublishingBack}
            aria-label="ส่งคำแปลกลับไปยังหน้าอ่านบนเว็บ"
            className="h-9 px-2 sm:px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors bg-surface hover:bg-surface-hover text-foreground border border-border disabled:opacity-50 cursor-pointer shrink-0"
            title="ส่งกลับหน้าอ่าน"
          >
            {isPublishingBack ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-muted" aria-hidden="true" />
            ) : (
              <>
                <Send className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                <span className="max-[389px]:sr-only">ส่งกลับ</span>
              </>
            )}
          </button>
        )}
        {pages.length > 0 && (
          <div className="hidden sm:inline-flex">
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
          />
          </div>
        )}
        {pages.length > 0 && (
          <WorkspacePrimaryAction
            state={primaryAction}
            onAction={() => void onPrimaryAction()}
            onCancel={onCancelPrimaryAction}
          />
        )}
        <button
          type="button"
          onClick={onToggleMobileMenu}
          aria-expanded={isMobileMenuOpen}
          aria-label={isMobileMenuOpen ? "ปิดเมนู" : "เปิดเมนู"}
          className={`h-9 w-9 flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
            isMobileMenuOpen
              ? "bg-surface text-foreground border border-border"
              : "text-muted hover:text-foreground hover:bg-surface"
          }`}
        >
          {isMobileMenuOpen ? (
            <X className="w-5 h-5" />
          ) : (
            <Menu className="w-5 h-5" />
          )}
        </button>
      </div>
  );
}
