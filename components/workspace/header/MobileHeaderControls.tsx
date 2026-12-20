import { Loader2, Menu, X } from "lucide-react";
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
        className="flex lg:hidden min-w-0 items-center gap-1.5 sm:gap-2"
      >
        {pages[currentPage]?.originUrl && (
          <button
            type="button"
            onClick={() => void onPublishBackToReadingView()}
            disabled={isPublishingBack}
            aria-label="ส่งคำแปลกลับไปยังหน้าอ่านบนเว็บ"
            className="h-8.5 px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1 transition-all bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm disabled:opacity-50 cursor-pointer"
            title="ส่งกลับหน้าอ่าน"
          >
            {isPublishingBack ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <span>🚀 ส่งกลับ</span>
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
          className={`p-1.5 rounded-md transition-colors ${
            isMobileMenuOpen
              ? "bg-surface text-foreground"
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
