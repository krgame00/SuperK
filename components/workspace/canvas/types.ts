import type React from "react";
import type { ChangeEvent, SetStateAction } from "react";

import type { WorkspaceLayer } from "@/components/cleaning/CleaningToolbar";
import type { PixelRect as OcrPixelRect } from "@/components/editing/OcrAreaTool";
import type { TranscriptPageData } from "@/components/editing/TranscriptModal";
import type { TranslatedBubble, OverlayTextStyle } from "@/lib/translationOverlay";
import type { GlossaryEntry } from "@/lib/translation/glossary";
import type { ModelPreference } from "@/lib/translation/modelPreference";
import type { BwContrastMode } from "@/lib/colorMatching/types";
import type { PageCleaningResult, CleaningHookError } from "@/hooks/useCleaning";
import type { CleaningProgress } from "@/lib/cleaning/types";
import type { ExportImageFormat, PageExportSource } from "@/lib/export/pageSource";
import type { WorkspaceExportPage } from "@/lib/export/types";
import type { DiskBackupSummary } from "@/lib/storage/projectBackupClient";
import type { BatchPageFailure, PageTranslationFailure } from "@/hooks/useTranslation";

export type OrganizeTargetMode = "readable" | "xlarge" | "original";

export interface SavedSessionSnapshot {
  pages: WorkspaceExportPage[];
  currentPage?: number;
  hasUnrecoverableSources?: boolean;
  bubbleCache?: Map<string, unknown>;
  translatedImageCache?: Map<string, unknown>;
}

export interface WorkspaceCanvasHostProps {
  // Focus Mode
  isFocusMode: boolean;
  isFocusToolbarVisible: boolean;
  onToggleFocusToolbar: () => void;
  onExitFocusMode: () => void;

  // Pages & Viewport
  pages: WorkspaceExportPage[];
  currentPage: number;
  onPageChange: (updater: SetStateAction<number>) => void;
  onRemovePage: (index: number) => void;
  onImageError: (url: string) => void;
  viewLayout: "single" | "scroll";
  onViewLayoutChange: (layout: "single" | "scroll") => void;
  isSplitView?: boolean;
  onToggleSplitView?: () => void;
  onToggleFocusMode: () => void;
  isThumbnailsCollapsed: boolean;

  // Dragging & Uploading
  isDragging: boolean;
  isImporting: boolean;
  importStatusMessage?: string;
  onImageUpload: (event: ChangeEvent<HTMLInputElement>) => void;

  // Saved Session Banner
  savedSessionData: SavedSessionSnapshot | null;
  onRestoreSavedSession: () => void | Promise<void>;
  onClearSavedSession: () => void;
  diskBackupSummary?: DiskBackupSummary | null;
  isRestoringDiskBackup?: boolean;
  onRestoreDiskBackup?: () => void | Promise<void>;
  onDismissDiskBackup?: () => void;

  // Workflow message / status
  workflowMessage: string | null;
  translationResult: string | null;
  onDismissTranslationResult: () => void;
  /** True while a translation/checker run is in flight for the current page. */
  isTranslating?: boolean;
  /** Aborts the in-flight run; shown as a "ยกเลิก" button in the status pill. */
  onCancelTranslation?: () => void;
  modelPreference: ModelPreference;
  onSwitchToAutoModel: () => void;

  // Toolbar state & controls
  toolbarPosition: "top" | "bottom";
  onToggleToolbarPosition: () => void;
  isToolbarCollapsed: boolean;
  onToggleToolbarCollapsed: () => void;
  workspaceLayer: WorkspaceLayer;
  onLayerChange: (layer: WorkspaceLayer) => void;
  operationBusy: boolean;

  // Cleaning & Translation state for toolbar
  currentCleaningResult: PageCleaningResult | null | undefined;
  hasCurrentTranslation: boolean;
  cleaningProgress?: CleaningProgress;
  cleaningError?: CleaningHookError;
  onCleanCurrentPage: () => void;
  onEditMask: () => void;

  // Export settings inside toolbar
  targetLang: string;
  pageTargetCache: Map<string, { targetId?: string }>;
  isExportBusy: boolean;
  onPageExportSourceChange: (pageIndex: number, source: PageExportSource) => void;
  exportImageFormat: ExportImageFormat;
  onExportImageFormatChange: (format: ExportImageFormat) => void;

  // Auto-organize menu actions
  onAutoOrganizeCurrentPage: (mode?: OrganizeTargetMode) => void;
  onAutoOrganizeAllPages: (mode?: OrganizeTargetMode) => void;

  // B/W Contrast menu actions
  onApplyBwContrastCurrentPage: (mode: BwContrastMode) => void;
  onApplyBwContrastAllPages: (mode: BwContrastMode) => void;

  // Review & diagnostics
  isPageReviewRequired: boolean;
  onConfirmPageReview: () => void;
  batchFailures: BatchPageFailure[];
  pageTranslationFailures?: Record<string, PageTranslationFailure>;
  onTranslateCurrentPage?: () => void;
  onOpenDiagnostics: () => void;
  onRetryFailedPages: () => void;

  // PageViewer image layers
  cleaningResultsByPage: Map<string, PageCleaningResult>;
  translatedImagesMap: Map<string, string>;
  getBubblesForPage?: (pageUrl: string) => TranslatedBubble[];
  textStyleRef?: React.MutableRefObject<OverlayTextStyle>;
  brokenPages: Set<string>;

  // Optional Studio Tools integration (Ctrl+1..7 / Text / OCR / FindReplace / Shortcuts)
  onOpenFindReplace?: () => void;
  onOpenShortcuts?: () => void;
  onAddManualTextBubble?: () => void;
  onDetectOcrRegion?: (rect: OcrPixelRect) => void | Promise<void>;
  transcriptPagesData?: TranscriptPageData[];
  onApplyTranscriptUpdates?: (updatesByPageUrl: Map<string, Map<number, string>>) => void;
  onExportLayeredArchive?: () => void;
  glossary?: GlossaryEntry[];
  onGlossaryChange?: (entries: GlossaryEntry[]) => void;
  onAutoExtractGlossary?: () => void;
  onQuickExport?: (kind: "image" | "pdf" | "strip" | "zip" | "cbz" | "layered") => void;
  onInspectorOpenChange?: (isOpen: boolean) => void;
  onBatchApplyTypography?: (updates: { fontFamily?: string; isBold?: boolean; isItalic?: boolean }) => void;
  /** Optional docked RemnantReviewPanel node rendered inside the unified RightStudioPane on desktop. */
  dockedRemnantPanel?: React.ReactNode;
  openRemnantCount?: number;
}
