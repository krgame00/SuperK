import type React from "react";
import type { SavedSizeAction } from "@/components/workspace/SavedTextSizeControls";
import type { WorkspaceLayer } from "@/components/cleaning/CleaningToolbar";
import type { PageExportSource, ExportImageFormat } from "@/lib/export/pageSource";
import type { WorkspacePrimaryActionState } from "@/lib/workspacePrimaryAction";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import type { PageCleaningResult } from "@/hooks/useCleaning";
import type { SaveStatus } from "@/lib/translation/types";

export interface WorkspaceHeaderHostProps {
  isFocusMode: boolean;
  pages: Array<{
    url: string;
    name?: string;
    originUrl?: string;
    exportSource?: PageExportSource;
  }>;
  currentPage: number;
  currentPageUrl?: string;
  saveStatus: SaveStatus;
  saveError?: string | null;
  onRetrySaveSession: () => void | Promise<void>;

  isSettingsOpen: boolean;
  onToggleSettings: () => void;
  onOpenSettings: () => void;

  canUndo: boolean;
  canRedo: boolean;
  onUndo?: () => void;
  onRedo?: () => void;

  workspaceLayer: WorkspaceLayer;
  hasCurrentTranslation: boolean;
  onToggleOriginalTranslated: () => void;
  onLayerChange?: (layer: WorkspaceLayer) => void;

  viewLayout: "single" | "scroll";
  onToggleViewLayout: () => void;
  isSplitView?: boolean;
  onToggleSplitView?: () => void;

  textSizePoints: TranslatedBubble[];
  operationBusy: boolean;
  onResizeSavedText: (options: SavedSizeAction) => Promise<number>;

  // WorkspaceAdvancedTools props
  currentCleaningResult?: PageCleaningResult | null;
  batchFailureCount: number;
  contaminatedPageCount: number;
  canOrganizeAll: boolean;
  onCleanCurrentPage: () => void | Promise<void>;
  onCleanAllPages?: () => void | Promise<void>;
  onEditMask: () => void;
  onTranslateBook: () => void | Promise<void>;
  onTranslateAllPages?: () => void | Promise<void>;
  onTranslateCurrent: () => void | Promise<void>;
  onOrganizeAllPages: () => void | Promise<void>;
  onRetryFailedPages: () => void | Promise<void>;
  onScanTranslations: () => void;
  onRetranslateContaminated: () => void | Promise<void>;
  onOpenExportReport: () => void;
  onOpenFindReplace: () => void;
  onOpenShortcuts: () => void;
  onExportProjectFile?: () => void | Promise<void>;
  onImportProjectFile?: () => void;
  onOpenLogs?: () => void;
  advancedToolsTriggerRef?: React.RefObject<HTMLButtonElement | null>;

  // Primary action & export
  primaryAction: WorkspacePrimaryActionState;
  onPrimaryAction: () => void | Promise<void>;
  onCancelPrimaryAction: () => void;
  exportTriggerRef?: React.RefObject<HTMLButtonElement | null>;
  isZipping: boolean;
  exportRenderProgress?: { completed: number; total: number } | null;
  isChoosingExport: boolean;
  activeBubbles: TranslatedBubble[];
  onRequestSinglePageExport: () => void | Promise<void>;
  onRequestBookExport: (kind: "strip" | "zip" | "cbz" | "pdf" | "layered") => void | Promise<void>;
  isExportBusy?: boolean;
  onPageExportSourceChange?: (pageIndex: number, source: PageExportSource) => void;
  exportImageFormat?: ExportImageFormat;
  onExportImageFormatChange?: (format: ExportImageFormat) => void;

  // Reading view return
  isPublishingBack: boolean;
  onPublishBackToReadingView: () => void | Promise<void>;

  // Mobile menu / drawer
  isMobileMenuOpen: boolean;
  onToggleMobileMenu: () => void;
  onCloseMobileMenu: () => void;
  isTranslatingAll: boolean;
  translateAllProgress: {
    current: number;
    total: number;
    message?: string;
    secondaryMessage?: string;
    elapsedMs: number;
    pageElapsedMs: number;
  } | null;
  nsfwBypassMode: boolean;
  onToggleNsfwBypassMode: () => void;
}
