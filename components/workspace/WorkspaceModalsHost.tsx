"use client";

import dynamic from "next/dynamic";
import type { ReactNode, ComponentProps } from "react";
import { useDismissable } from "@/hooks/useDismissable";
import type { MaskEditor as MaskEditorComponent } from "@/components/cleaning/MaskEditor";
import { SettingsModal } from "@/components/workspace/SettingsModal";
import { FindReplaceDialog } from "@/components/editing/FindReplaceDialog";
import { KeyboardShortcutsDialog } from "@/components/editing/KeyboardShortcutsDialog";

const MaskEditor = dynamic(
  () => import("@/components/cleaning/MaskEditor").then((m) => m.MaskEditor),
  { ssr: false },
);
const ExportReportModal = dynamic(
  () => import("@/components/workspace/ExportReportModal").then((m) => m.ExportReportModal),
  { ssr: false },
);
const TranslationDiagnosticModal = dynamic(
  () =>
    import("@/components/workspace/TranslationDiagnosticModal").then(
      (m) => m.TranslationDiagnosticModal,
    ),
  { ssr: false },
);
const SystemLogsModal = dynamic(
  () => import("@/components/workspace/SystemLogsModal").then((m) => m.SystemLogsModal),
  { ssr: false },
);
import {
  WorkspaceExportReviewModal,
  type WorkspaceExportPageItem,
} from "@/components/workspace/WorkspaceExportReviewModal";
import {
  ActionableReviewListModal,
  LegacyTargetConfirmModal,
  TranslateBookConfirmModal,
  type ReviewIssuePage,
  type ReviewIssuePoint,
} from "@/components/workspace/WorkspaceTranslationReviewModals";
import type { PixelRect } from "@/lib/cleaning/types";
import type { PageCleaningResult } from "@/hooks/useCleaning";
import type { PageReviewInfo } from "@/lib/export/reviewGate";
import type { ModelPreference } from "@/lib/translation/modelPreference";

export type { WorkspaceExportPageItem, ReviewIssuePoint, ReviewIssuePage };

export interface WorkspaceModalsHostProps {
  // 1. Mask Editor
  isMaskEditorOpen: boolean;
  currentCleaningResult?: PageCleaningResult | null;
  currentPageItem?: WorkspaceExportPageItem | null;
  maskFocusRect?: PixelRect;
  onCloseMaskEditor: () => void;
  onRetryRegion: ComponentProps<typeof MaskEditorComponent>["onRetry"];
  onResolveRegion: ComponentProps<typeof MaskEditorComponent>["onResolveRegion"];
  onRefreshProposal: ComponentProps<typeof MaskEditorComponent>["onRefreshProposal"];

  // 2. Settings Modal
  isSettingsOpen: boolean;
  onCloseSettings: () => void;
  sourceLang: string;
  targetLang: string;
  onTargetLangChange: (lang: string) => void;
  onSourceLangChange: (lang: string) => void;
  textStyle: ComponentProps<typeof SettingsModal>["textStyle"];
  onTextStyleChange: ComponentProps<typeof SettingsModal>["onTextStyleChange"];
  modelPreference: ModelPreference;
  onModelPreferenceChange: (model: ModelPreference) => void;
  allowPreviewModels: boolean;
  onAllowPreviewModelsChange: (allow: boolean) => void;
  userApiKey: string;
  onUserApiKeyChange: (key: string) => void;
  focusApiKey?: boolean;
  onValidateApiKey: ComponentProps<typeof SettingsModal>["onValidateApiKey"];
  onApiKeyValidated: () => void;
  glossary: ComponentProps<typeof SettingsModal>["glossary"];
  onGlossaryChange: ComponentProps<typeof SettingsModal>["onGlossaryChange"];
  onAutoExtractGlossary: () => void;
  sfxMode: ComponentProps<typeof SettingsModal>["sfxMode"];
  onSfxModeChange: ComponentProps<typeof SettingsModal>["onSfxModeChange"];
  nsfwBypassMode: boolean;
  onNsfwBypassModeChange: (enabled: boolean) => void;
  autoProceedOnReview: boolean;
  onAutoProceedOnReviewChange: (enabled: boolean) => void;
  autoLearnGlossary?: boolean;
  onAutoLearnGlossaryChange?: (enabled: boolean) => void;
  pronounMatrix?: ComponentProps<typeof SettingsModal>["pronounMatrix"];
  onPronounMatrixChange?: ComponentProps<typeof SettingsModal>["onPronounMatrixChange"];
  autoFitBubbleContour?: boolean;
  onAutoFitBubbleContourChange?: (enabled: boolean) => void;
  parallelPages?: number;
  onParallelPagesChange?: (count: number) => void;

  // 3. Find & Replace Dialog
  isFindReplaceOpen: boolean;
  onCloseFindReplace: () => void;
  onReplaceText: ComponentProps<typeof FindReplaceDialog>["onReplace"];

  // 4. Keyboard Shortcuts Dialog
  isShortcutsOpen: boolean;
  onCloseShortcuts: () => void;

  // 5. Legacy Saved-Work Target Confirmation
  legacyTargetPages?: { pageIndex: number; pageUrl: string }[] | null;
  onPostponeLegacyTarget: () => void;
  onConfirmLegacyTarget: () => void;

  // 6. Actionable Review List
  reviewIssues?: ReviewIssuePage[] | null;
  isRepairingBook?: boolean;
  operationBusy?: boolean;
  onCancelWholeBookRepair?: () => void;
  onApplyAllSuggestedReviews?: () => void;
  onRepairWholeBook?: () => void;
  onConfirmLegacyTargetFromReview?: () => void;
  onNavigateToReviewIssuePage?: (pageIndex: number) => void;
  onConfirmPointReview?: (pageUrl: string, pointIndex: number, useSuggestion?: boolean) => void;
  onCloseReviewIssues?: () => void;

  // 7. Human Review Confirmation Gate Modal
  unconfirmedReviewPages?: PageReviewInfo[] | null;
  pendingExportAction?: (() => void) | null;
  pages: WorkspaceExportPageItem[];
  cleaningResultsByPage: Map<string, PageCleaningResult>;
  exportSnapshotPages?: WorkspaceExportPageItem[] | null;
  pendingReviewIndices?: number[];
  onApproveExportPageInPlace: (pageUrl: string) => void;
  onSubstituteExportPageWithOriginal: (pageUrl: string) => void;
  onExcludeExportPage: (pageUrl: string) => void;
  onNavigateToReviewPage: (pageIndex: number) => void;
  onCancelReview: () => void;
  onProceedWithHold: () => void;
  onApproveAllPagesInPlace: () => void;
  onProceedWithExport: () => void;

  // 8. Export Report Modal
  isExportReportOpen: boolean;
  exportReportRows: ComponentProps<typeof ExportReportModal>["rows"];
  isZipping?: boolean;
  onCloseExportReport: () => void;
  onSelectReadabilityFinding: ComponentProps<typeof ExportReportModal>["onSelectFinding"];
  onSelectReportPage: ComponentProps<typeof ExportReportModal>["onSelectPage"];
  onContinueExport?: ComponentProps<typeof ExportReportModal>["onContinueExport"];
  hasPendingReadabilityExport?: boolean;
  exportScanProgress?: ComponentProps<typeof ExportReportModal>["scanProgress"];
  exportImageFormat: ComponentProps<typeof ExportReportModal>["exportImageFormat"];
  onExportImageFormatChange: ComponentProps<typeof ExportReportModal>["onExportImageFormatChange"];

  // 9. Translation Diagnostic Modal
  isDiagnosticModalOpen: boolean;
  onCloseDiagnosticModal: () => void;
  failureGroups: ComponentProps<typeof TranslationDiagnosticModal>["failureGroups"];
  onRetryFailureGroup: ComponentProps<typeof TranslationDiagnosticModal>["onRetryFailureGroup"];
  onEnableNsfwBypassAndRetry: ComponentProps<typeof TranslationDiagnosticModal>["onEnableNsfwBypassAndRetry"];
  onOpenSettingsApiKey: ComponentProps<typeof TranslationDiagnosticModal>["onOpenSettingsApiKey"];
  onRecoverCleaner: ComponentProps<typeof TranslationDiagnosticModal>["onRecoverCleaner"];
  cleanerRecoveryByGroup: ComponentProps<typeof TranslationDiagnosticModal>["cleanerRecoveryByGroup"];
  apiKeyReadyByGroup: ComponentProps<typeof TranslationDiagnosticModal>["apiKeyReadyByGroup"];

  // 10. System Logs Modal
  isLogsOpen?: boolean;
  onCloseLogs?: () => void;
  onOpenLogs?: () => void;

  // 11. Translate Book Confirm Dialog
  isTranslateBookConfirmOpen?: boolean;
  translateBookPagesCount?: number;
  onConfirmTranslateBook?: () => void;
  onCloseTranslateBookConfirm?: () => void;
}

export function WorkspaceModalsHost(props: WorkspaceModalsHostProps): ReactNode {
  const {
    isMaskEditorOpen,
    currentCleaningResult,
    currentPageItem,
    maskFocusRect,
    onCloseMaskEditor,
    onRetryRegion,
    onResolveRegion,
    onRefreshProposal,

    isSettingsOpen,
    onCloseSettings,
    sourceLang,
    targetLang,
    onTargetLangChange,
    onSourceLangChange,
    textStyle,
    onTextStyleChange,
    modelPreference,
    onModelPreferenceChange,
    allowPreviewModels,
    onAllowPreviewModelsChange,
    userApiKey,
    onUserApiKeyChange,
    focusApiKey,
    onValidateApiKey,
    onApiKeyValidated,
    glossary,
    onGlossaryChange,
    onAutoExtractGlossary,
    sfxMode,
    onSfxModeChange,
    nsfwBypassMode,
    onNsfwBypassModeChange,
    autoProceedOnReview,
    onAutoProceedOnReviewChange,
    autoLearnGlossary,
    onAutoLearnGlossaryChange,
    pronounMatrix,
    onPronounMatrixChange,
    autoFitBubbleContour,
    onAutoFitBubbleContourChange,
    parallelPages,
    onParallelPagesChange,

    isFindReplaceOpen,
    onCloseFindReplace,
    onReplaceText,

    isShortcutsOpen,
    onCloseShortcuts,

    legacyTargetPages,
    onPostponeLegacyTarget,
    onConfirmLegacyTarget,

    reviewIssues,
    isRepairingBook,
    operationBusy,
    onCancelWholeBookRepair,
    onApplyAllSuggestedReviews,
    onRepairWholeBook,
    onConfirmLegacyTargetFromReview,
    onNavigateToReviewIssuePage,
    onConfirmPointReview,
    onCloseReviewIssues,

    unconfirmedReviewPages,
    pendingExportAction,
    pages,
    cleaningResultsByPage,
    exportSnapshotPages,
    pendingReviewIndices,
    onApproveExportPageInPlace,
    onSubstituteExportPageWithOriginal,
    onExcludeExportPage,
    onNavigateToReviewPage,
    onCancelReview,
    onProceedWithHold,
    onApproveAllPagesInPlace,
    onProceedWithExport,

    isExportReportOpen,
    exportReportRows,
    onCloseExportReport,
    onSelectReadabilityFinding,
    onSelectReportPage,
    onContinueExport,
    hasPendingReadabilityExport,
    exportScanProgress,
    exportImageFormat,
    onExportImageFormatChange,

    isDiagnosticModalOpen,
    onCloseDiagnosticModal,
    failureGroups,
    onRetryFailureGroup,
    onEnableNsfwBypassAndRetry,
    onOpenSettingsApiKey,
    onRecoverCleaner,
    cleanerRecoveryByGroup,
    apiKeyReadyByGroup,

    isLogsOpen,
    onCloseLogs,
    onOpenLogs,

    isTranslateBookConfirmOpen,
    translateBookPagesCount,
    onConfirmTranslateBook,
    onCloseTranslateBookConfirm,
  } = props;

  useDismissable(Boolean(legacyTargetPages && legacyTargetPages.length > 0), onPostponeLegacyTarget);
  useDismissable(Boolean(reviewIssues), () => onCloseReviewIssues?.());
  useDismissable(
    Boolean(unconfirmedReviewPages && (unconfirmedReviewPages.length > 0 || pendingExportAction)),
    onCancelReview,
  );
  useDismissable(Boolean(isTranslateBookConfirmOpen), () => onCloseTranslateBookConfirm?.());

  return (
    <>
      {/* 1. Mask Editor */}
      {isMaskEditorOpen && currentCleaningResult && currentPageItem && (
        <MaskEditor
          sourceUrl={currentPageItem.url}
          cleanUrl={currentCleaningResult.cleanUrl}
          proposalMaskUrl={currentCleaningResult.reviewMaskUrl}
          maskUrl={currentCleaningResult.maskUrl}
          regions={currentCleaningResult.regions}
          focusRect={maskFocusRect}
          onClose={onCloseMaskEditor}
          onRetry={onRetryRegion}
          onResolveRegion={onResolveRegion}
          onRefreshProposal={onRefreshProposal}
        />
      )}

      {/* 2. Settings Modal */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={onCloseSettings}
        sourceLang={sourceLang}
        targetLang={targetLang}
        onTargetLangChange={onTargetLangChange}
        onSourceLangChange={onSourceLangChange}
        textStyle={textStyle}
        onTextStyleChange={onTextStyleChange}
        modelPreference={modelPreference}
        onModelPreferenceChange={onModelPreferenceChange}
        allowPreviewModels={allowPreviewModels}
        onAllowPreviewModelsChange={onAllowPreviewModelsChange}
        userApiKey={userApiKey}
        onUserApiKeyChange={onUserApiKeyChange}
        focusApiKey={focusApiKey}
        onValidateApiKey={onValidateApiKey}
        onApiKeyValidated={onApiKeyValidated}
        glossary={glossary}
        onGlossaryChange={onGlossaryChange}
        onAutoExtractGlossary={onAutoExtractGlossary}
        sfxMode={sfxMode}
        onSfxModeChange={onSfxModeChange}
        nsfwBypassMode={nsfwBypassMode}
        onNsfwBypassModeChange={onNsfwBypassModeChange}
        autoProceedOnReview={autoProceedOnReview}
        onAutoProceedOnReviewChange={onAutoProceedOnReviewChange}
        autoLearnGlossary={autoLearnGlossary}
        onAutoLearnGlossaryChange={onAutoLearnGlossaryChange}
        pronounMatrix={pronounMatrix}
        onPronounMatrixChange={onPronounMatrixChange}
        autoFitBubbleContour={autoFitBubbleContour}
        onAutoFitBubbleContourChange={onAutoFitBubbleContourChange}
        parallelPages={parallelPages}
        onParallelPagesChange={onParallelPagesChange}
        onOpenLogs={onOpenLogs}
      />

      {/* 3. Find & Replace Dialog */}
      <FindReplaceDialog
        isOpen={isFindReplaceOpen}
        onClose={onCloseFindReplace}
        onReplace={onReplaceText}
      />

      {/* 4. Keyboard Shortcuts Dialog */}
      <KeyboardShortcutsDialog
        isOpen={isShortcutsOpen}
        onClose={onCloseShortcuts}
      />

      {/* 5. Legacy Saved-Work Target Confirmation */}
      {legacyTargetPages && legacyTargetPages.length > 0 && (
        <LegacyTargetConfirmModal
          legacyTargetPages={legacyTargetPages}
          targetLang={targetLang}
          onPostponeLegacyTarget={onPostponeLegacyTarget}
          onConfirmLegacyTarget={onConfirmLegacyTarget}
        />
      )}

      {/* 6. Actionable Review List */}
      {reviewIssues && (
        <ActionableReviewListModal
          reviewIssues={reviewIssues}
          isRepairingBook={isRepairingBook}
          operationBusy={operationBusy}
          onCancelWholeBookRepair={onCancelWholeBookRepair}
          onApplyAllSuggestedReviews={onApplyAllSuggestedReviews}
          onRepairWholeBook={onRepairWholeBook}
          onConfirmLegacyTargetFromReview={onConfirmLegacyTargetFromReview}
          onNavigateToReviewIssuePage={onNavigateToReviewIssuePage}
          onConfirmPointReview={onConfirmPointReview}
          onCloseReviewIssues={onCloseReviewIssues}
        />
      )}

      {/* 7. Human Review Confirmation Gate Modal */}
      {unconfirmedReviewPages && (unconfirmedReviewPages.length > 0 || pendingExportAction) && (
        <WorkspaceExportReviewModal
          unconfirmedReviewPages={unconfirmedReviewPages}
          pendingExportAction={pendingExportAction}
          pages={pages}
          cleaningResultsByPage={cleaningResultsByPage}
          exportSnapshotPages={exportSnapshotPages}
          pendingReviewIndices={pendingReviewIndices}
          onApproveExportPageInPlace={onApproveExportPageInPlace}
          onSubstituteExportPageWithOriginal={onSubstituteExportPageWithOriginal}
          onExcludeExportPage={onExcludeExportPage}
          onNavigateToReviewPage={onNavigateToReviewPage}
          onCancelReview={onCancelReview}
          onProceedWithHold={onProceedWithHold}
          onApproveAllPagesInPlace={onApproveAllPagesInPlace}
          onProceedWithExport={onProceedWithExport}
        />
      )}

      {/* 8. Export Report Modal */}
      <ExportReportModal
        isOpen={isExportReportOpen}
        rows={exportReportRows}
        onClose={onCloseExportReport}
        onSelectFinding={onSelectReadabilityFinding}
        onSelectPage={onSelectReportPage}
        onContinueExport={hasPendingReadabilityExport ? onContinueExport : undefined}
        scanProgress={exportScanProgress}
        exportImageFormat={exportImageFormat}
        onExportImageFormatChange={onExportImageFormatChange}
      />

      {/* 9. Translation Diagnostic Modal */}
      <TranslationDiagnosticModal
        isOpen={isDiagnosticModalOpen}
        onClose={onCloseDiagnosticModal}
        failureGroups={failureGroups}
        onRetryFailureGroup={onRetryFailureGroup}
        onEnableNsfwBypassAndRetry={onEnableNsfwBypassAndRetry}
        onOpenSettingsApiKey={onOpenSettingsApiKey}
        onRecoverCleaner={onRecoverCleaner}
        cleanerRecoveryByGroup={cleanerRecoveryByGroup}
        apiKeyReadyByGroup={apiKeyReadyByGroup}
        onOpenLogs={onOpenLogs}
      />

      {/* 10. System Logs Modal */}
      <SystemLogsModal
        isOpen={Boolean(isLogsOpen)}
        onClose={onCloseLogs ?? (() => {})}
      />

      {/* 11. Translate Book Confirm Dialog */}
      {isTranslateBookConfirmOpen && (
        <TranslateBookConfirmModal
          translateBookPagesCount={translateBookPagesCount}
          onConfirmTranslateBook={onConfirmTranslateBook}
          onCloseTranslateBookConfirm={onCloseTranslateBookConfirm}
        />
      )}
    </>
  );
}
