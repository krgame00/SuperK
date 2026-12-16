import type { MutableRefObject } from "react";
import type { WorkspaceModalsHostProps } from "@/components/workspace/WorkspaceModalsHost";
import { DIAGNOSTIC_TAXONOMY } from "@/lib/translation/diagnostics";
import { buildFailureGroups, type FailureGroupSource, type TranslationFailureGroup } from "@/lib/translation/failureGroups";
import type { PageTranslationFailure } from "@/lib/translation/types";
import type { WorkspaceExportPage } from "@/hooks/useExportOrchestrator";
import type {
  WorkspaceCleaningState,
  WorkspaceCoordinatorState,
  WorkspaceDocumentState,
  WorkspaceExportState,
  WorkspaceModalsState,
  WorkspaceTextActionsState,
  WorkspaceTranslationState,
} from "@/lib/workspace/buildWorkspaceLayoutProps";

export function resolveEffectiveFailureGroups(
  diagnosticFailureGroups: TranslationFailureGroup[] | undefined,
  pageTranslationFailures: Record<string, PageTranslationFailure> | undefined,
  pages: ReadonlyArray<{ url: string }>,
): TranslationFailureGroup[] {
  const baseGroups = diagnosticFailureGroups ?? [];
  if (baseGroups.length > 0) return baseGroups;
  const entries = Object.entries(pageTranslationFailures ?? {});
  if (entries.length === 0) return baseGroups;
  const sources: FailureGroupSource[] = [];
  for (const [pageUrl, failure] of entries) {
    const pageIndex = pages.findIndex((p) => p.url === pageUrl);
    if (pageIndex === -1) continue;
    const diagnostic =
      (failure.code &&
        DIAGNOSTIC_TAXONOMY[
          failure.code as keyof typeof DIAGNOSTIC_TAXONOMY
        ]) ||
      DIAGNOSTIC_TAXONOMY.UNKNOWN_ERROR;
    sources.push({
      failureGroupId: `single-page:${diagnostic.code}`,
      pageIndex,
      diagnostic,
      message: failure.message,
    });
  }
  return buildFailureGroups(sources);
}

export interface BuildWorkspaceModalsPropsInput {
  doc: WorkspaceDocumentState;
  modals: WorkspaceModalsState;
  cleaning: WorkspaceCleaningState;
  translation: WorkspaceTranslationState;
  exportOrch: WorkspaceExportState;
  textActions: WorkspaceTextActionsState;
  coordinator: WorkspaceCoordinatorState;
  operationBusy: boolean;
  effectiveFailureGroups: TranslationFailureGroup[];
  exportSnapshotRef: MutableRefObject<{ pages: WorkspaceExportPage[]; currentPage: number } | null>;
}

export function buildWorkspaceModalsProps({
  doc,
  modals,
  cleaning,
  translation,
  exportOrch,
  textActions,
  coordinator,
  operationBusy,
  effectiveFailureGroups,
  exportSnapshotRef,
}: BuildWorkspaceModalsPropsInput): WorkspaceModalsHostProps {
  return {
    isMaskEditorOpen: modals.isMaskEditorOpen,
    currentCleaningResult: cleaning.currentCleaningResult,
    currentPageItem: doc.pages[doc.currentPage],
    maskFocusRect: modals.maskFocusRect,
    onCloseMaskEditor: modals.closeMaskEditor,
    onRetryRegion: cleaning.handleRetryRegion,
    onResolveRegion: cleaning.resolveMaskRegion,
    onRefreshProposal: cleaning.refreshMaskProposal,

    isSettingsOpen: modals.isSettingsOpen,
    onCloseSettings: modals.closeSettings,
    sourceLang: translation.sourceLang,
    targetLang: translation.targetLang,
    onTargetLangChange: translation.setTargetLang,
    onSourceLangChange: translation.setSourceLang,
    textStyle: translation.textStyle,
    onTextStyleChange: translation.setTextStyle,
    modelPreference: translation.modelPreference,
    onModelPreferenceChange: translation.setModelPreference,
    allowPreviewModels: translation.allowPreviewModels,
    onAllowPreviewModelsChange: translation.setAllowPreviewModels,
    userApiKey: translation.userApiKey,
    onUserApiKeyChange: translation.setUserApiKey,
    focusApiKey: modals.settingsFocusTarget === "apiKey",
    onValidateApiKey: modals.validateRecoveryApiKey,
    onApiKeyValidated: modals.handleApiKeyValidated,
    glossary: translation.glossary,
    onGlossaryChange: translation.setGlossary,
    onAutoExtractGlossary: () => void textActions.handleAutoExtractGlossary(),
    sfxMode: translation.sfxMode,
    onSfxModeChange: translation.setSfxMode,
    nsfwBypassMode: translation.nsfwBypassMode,
    onNsfwBypassModeChange: translation.setNsfwBypassMode,
    autoProceedOnReview: translation.autoProceedOnReview,
    onAutoProceedOnReviewChange: translation.setAutoProceedOnReview,
    autoLearnGlossary: translation.autoLearnGlossary,
    onAutoLearnGlossaryChange: translation.setAutoLearnGlossary,
    pronounMatrix: translation.pronounMatrix,
    onPronounMatrixChange: translation.setPronounMatrix,
    autoFitBubbleContour: translation.autoFitBubbleContour,
    onAutoFitBubbleContourChange: translation.setAutoFitBubbleContour,
    parallelPages: translation.parallelPages,
    onParallelPagesChange: translation.setParallelPages,

    isFindReplaceOpen: modals.isFindReplaceOpen,
    onCloseFindReplace: modals.closeFindReplace,
    onReplaceText: textActions.handleFindReplace,

    isShortcutsOpen: modals.isShortcutsOpen,
    onCloseShortcuts: modals.closeShortcuts,

    legacyTargetPages: coordinator.legacyTargetPages,
    onPostponeLegacyTarget: coordinator.handlePostponeLegacyTarget,
    onConfirmLegacyTarget: coordinator.handleConfirmLegacyTarget,

    reviewIssues: coordinator.reviewIssues,
    isRepairingBook: translation.isRepairingBook,
    operationBusy,
    onCancelWholeBookRepair: translation.cancelWholeBookRepair,
    onApplyAllSuggestedReviews: coordinator.handleApplyAllSuggestedReviews,
    onRepairWholeBook: () => void coordinator.handleRepairWholeBook(),
    onConfirmLegacyTargetFromReview: coordinator.handleConfirmLegacyTargetFromReview,
    onNavigateToReviewIssuePage: coordinator.handleNavigateToReviewIssuePage,
    onConfirmPointReview: coordinator.handleConfirmPointReview,
    onCloseReviewIssues: coordinator.handleCloseReviewIssues,

    unconfirmedReviewPages: exportOrch.unconfirmedReviewPages,
    pendingExportAction: exportOrch.pendingExportAction,
    pages: doc.pages,
    cleaningResultsByPage: cleaning.cleaningResultsByPage,
    exportSnapshotPages: exportSnapshotRef.current?.pages,
    pendingReviewIndices: exportOrch.pendingReviewIndicesRef.current,
    onApproveExportPageInPlace: exportOrch.approveExportPageInPlace,
    onSubstituteExportPageWithOriginal: exportOrch.substituteExportPageWithOriginal,
    onExcludeExportPage: exportOrch.excludeExportPage,
    onNavigateToReviewPage: exportOrch.handleNavigateToReviewPage,
    onCancelReview: exportOrch.handleCancelReview,
    onProceedWithHold: exportOrch.handleProceedWithHold,
    onApproveAllPagesInPlace: exportOrch.approveAllExportPagesInPlace,
    onProceedWithExport: exportOrch.handleProceedWithExport,

    isExportReportOpen: exportOrch.isExportReportOpen,
    exportReportRows: exportOrch.exportReportRows,
    isZipping: exportOrch.isZipping,
    onCloseExportReport: exportOrch.handleCloseExportReport,
    onSelectReadabilityFinding: exportOrch.selectReadabilityFinding,
    onSelectReportPage: exportOrch.handleSelectReportPage,
    onContinueExport: exportOrch.pendingReadabilityExport
      ? exportOrch.continueReadabilityExport
      : undefined,
    hasPendingReadabilityExport: Boolean(exportOrch.pendingReadabilityExport),
    exportScanProgress: exportOrch.exportScanProgress,
    exportImageFormat: exportOrch.exportImageFormat,
    onExportImageFormatChange: exportOrch.setExportImageFormat,

    isDiagnosticModalOpen: modals.isDiagnosticModalOpen,
    onCloseDiagnosticModal: modals.closeDiagnostics,
    failureGroups: effectiveFailureGroups,
    onRetryFailureGroup: (failureGroupId) =>
      failureGroupId.startsWith("single-page:")
        ? translation.handleTranslate().then(() => undefined)
        : translation.retryFailureGroup(failureGroupId),
    onEnableNsfwBypassAndRetry: (failureGroupId) => {
      translation.setNsfwBypassMode(true);
      return failureGroupId.startsWith("single-page:")
        ? translation.handleTranslate().then(() => undefined)
        : translation.retryFailureGroup(failureGroupId, { forceNsfw: true });
    },
    onOpenSettingsApiKey: modals.openSettingsApiKey,
    onRecoverCleaner: modals.handleRecoverCleaner,
    cleanerRecoveryByGroup: modals.cleanerRecoveryByGroup,
    apiKeyReadyByGroup: modals.apiKeyReadyByGroup,
    isLogsOpen: modals.isLogsOpen,
    onCloseLogs: modals.closeLogs,
    onOpenLogs: modals.openLogs,
    isTranslateBookConfirmOpen: coordinator.isTranslateBookConfirmOpen,
    translateBookPagesCount: doc.pages.length,
    onConfirmTranslateBook: () => void coordinator.confirmTranslateBook(),
    onCloseTranslateBookConfirm: coordinator.closeTranslateBookConfirm,
  };
}
