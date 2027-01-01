"use client";

import type { ReactElement } from "react";
import { Power, X } from "lucide-react";
import {
  SettingsLanguageCards,
  SettingsWhitelistAndSfxSection,
} from "./settings/SettingsLanguageAndRulesSection";
import {
  SettingsCategoryFontsCard,
  SettingsTypographySection,
} from "./settings/SettingsTypographySection";
import { SettingsGlossarySection } from "./settings/SettingsGlossarySection";
import { SettingsPronounMatrixSection } from "./settings/SettingsPronounMatrixSection";
import { SettingsStoryContextSection } from "./settings/SettingsStoryContextSection";
import { SettingsAiModelSection } from "./settings/SettingsAiModelSection";
import { SettingsSystemAndExportSection } from "./settings/SettingsSystemAndExportSection";
import { useSettingsForm } from "./settings/useSettingsForm";
import type { SettingsModalProps, WorkspaceTextStyle } from "./settings/types";

export type { SettingsModalProps, WorkspaceTextStyle };

export function SettingsModal({
  isOpen,
  onClose,
  sourceLang,
  onSourceLangChange,
  targetLang = "th",
  onTargetLangChange,
  textStyle,
  onTextStyleChange,
  modelPreference,
  onModelPreferenceChange,
  allowPreviewModels = false,
  onAllowPreviewModelsChange,
  userApiKey,
  onUserApiKeyChange,
  focusApiKey = false,
  onValidateApiKey,
  onApiKeyValidated,
  glossary = [],
  onGlossaryChange,
  autoLearnGlossary = true,
  onAutoLearnGlossaryChange,
  pronounMatrix = [],
  onPronounMatrixChange,
  autoFitBubbleContour = true,
  onAutoFitBubbleContourChange,
  parallelPages = 2,
  onParallelPagesChange,
  nsfwBypassMode = false,
  onNsfwBypassModeChange,
  autoProceedOnReview = true,
  onAutoProceedOnReviewChange,
  sfxMode = "ignore",
  onSfxModeChange,
  onAutoExtractGlossary,
  onOpenLogs,
}: SettingsModalProps): ReactElement | null {
  const {
    dialogRef,
    closeRef,
    apiKeyInputRef,
    customFonts,
    setCustomFonts,
    fontPickerOpen,
    setFontPickerOpen,
    fontSearch,
    setFontSearch,
    modelPickerOpen,
    setModelPickerOpen,
    modelSearch,
    setModelSearch,
    isShutdownComplete,
    handleCloseModelPicker,
    handleCloseFontPicker,
    handleShutdownComplete,
    handleKeyDown,
  } = useSettingsForm({ isOpen, focusApiKey, onClose });

  if (!isOpen) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-xs animate-in fade-in duration-200"
        onClick={onClose}
      />
      <div
        ref={dialogRef}
        id="settings-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        onKeyDown={handleKeyDown}
        className="fixed inset-x-4 top-16 z-[100] mx-auto max-h-[85dvh] w-auto max-w-lg overflow-y-auto overscroll-contain rounded-2xl border border-surface-hover bg-surface/95 p-4 shadow-2xl backdrop-blur-xl animate-in fade-in zoom-in-95 duration-200 sm:absolute sm:inset-auto sm:right-6 sm:top-14 sm:w-[30rem]"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 id="settings-title" className="text-base font-semibold text-foreground">
              ตั้งค่า
            </h2>
            <p className="mt-0.5 text-[11px] text-muted">
              ภาษา รูปแบบข้อความ AI และการจัดเก็บ
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            aria-label="ปิด Settings"
            onClick={onClose}
            className="rounded-md p-1 text-muted transition-colors duration-150 hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-3">
          <SettingsLanguageCards
            sourceLang={sourceLang}
            onSourceLangChange={onSourceLangChange}
            targetLang={targetLang}
            onTargetLangChange={onTargetLangChange}
          />

          <SettingsTypographySection
            isOpen={isOpen}
            textStyle={textStyle}
            onTextStyleChange={onTextStyleChange}
            autoFitBubbleContour={autoFitBubbleContour}
            onAutoFitBubbleContourChange={onAutoFitBubbleContourChange}
            customFonts={customFonts}
            onCustomFontsChange={setCustomFonts}
            fontPickerOpen={fontPickerOpen}
            setFontPickerOpen={setFontPickerOpen}
            fontSearch={fontSearch}
            setFontSearch={setFontSearch}
            onCloseModelPicker={handleCloseModelPicker}
          />

          <SettingsGlossarySection
            glossary={glossary}
            onGlossaryChange={onGlossaryChange}
            autoLearnGlossary={autoLearnGlossary}
            onAutoLearnGlossaryChange={onAutoLearnGlossaryChange}
            onAutoExtractGlossary={onAutoExtractGlossary}
          />

          <SettingsPronounMatrixSection
            pronounMatrix={pronounMatrix}
            onPronounMatrixChange={onPronounMatrixChange}
          />

          <SettingsStoryContextSection
            isOpen={isOpen}
            userApiKey={userApiKey}
            modelPreference={modelPreference}
            targetLang={targetLang}
            glossary={glossary}
            onGlossaryChange={onGlossaryChange}
            pronounMatrix={pronounMatrix}
            onPronounMatrixChange={onPronounMatrixChange}
          />

          <SettingsWhitelistAndSfxSection
            sfxMode={sfxMode}
            onSfxModeChange={onSfxModeChange}
          />

          <SettingsCategoryFontsCard
            textStyle={textStyle}
            onTextStyleChange={onTextStyleChange}
            customFonts={customFonts}
          />

          <SettingsAiModelSection
            isOpen={isOpen}
            focusApiKey={focusApiKey}
            modelPreference={modelPreference}
            onModelPreferenceChange={onModelPreferenceChange}
            allowPreviewModels={allowPreviewModels}
            onAllowPreviewModelsChange={onAllowPreviewModelsChange}
            userApiKey={userApiKey}
            onUserApiKeyChange={onUserApiKeyChange}
            apiKeyInputRef={apiKeyInputRef}
            onValidateApiKey={onValidateApiKey}
            onApiKeyValidated={onApiKeyValidated}
            modelPickerOpen={modelPickerOpen}
            setModelPickerOpen={setModelPickerOpen}
            modelSearch={modelSearch}
            setModelSearch={setModelSearch}
            onCloseFontPicker={handleCloseFontPicker}
          />

          <SettingsSystemAndExportSection
            isOpen={isOpen}
            onClose={onClose}
            autoProceedOnReview={autoProceedOnReview}
            onAutoProceedOnReviewChange={onAutoProceedOnReviewChange}
            nsfwBypassMode={nsfwBypassMode}
            onNsfwBypassModeChange={onNsfwBypassModeChange}
            parallelPages={parallelPages}
            onParallelPagesChange={onParallelPagesChange}
            onOpenLogs={onOpenLogs}
            onShutdownComplete={handleShutdownComplete}
          />
        </div>
      </div>

      {isShutdownComplete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="shutdown-complete-title"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-in fade-in duration-200"
        >
          <div className="max-w-md w-full rounded-2xl bg-surface border border-surface-hover p-6 text-center space-y-4 shadow-2xl">
            <div className="w-14 h-14 mx-auto rounded-full bg-red-500/15 text-red-400 flex items-center justify-center">
              <Power className="w-7 h-7" aria-hidden="true" />
            </div>
            <h3 id="shutdown-complete-title" className="text-lg font-bold text-foreground">ปิดระบบ SuperK เรียบร้อยแล้ว</h3>
            <p className="text-sm text-muted leading-relaxed">
              ระบบได้สั่งหยุดการทำงานของทั้ง Backend และ Frontend ในพื้นหลังเพื่อคืน RAM และ CPU ให้เครื่องเรียบร้อยแล้วครับ
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => window.close()}
                className="w-full py-2.5 px-4 rounded-xl bg-surface-hover hover:bg-surface-active text-foreground font-semibold text-sm transition-colors cursor-pointer border border-border"
              >
                ปิดแท็บนี้ (Close Tab)
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
