"use client";

import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import { Power, X } from "lucide-react";
import {
  hydrateStoredCustomFonts,
  listCustomFonts,
  subscribeCustomFonts,
  type CustomUploadedFont,
} from "@/lib/customFonts";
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
import { SettingsAiModelSection } from "./settings/SettingsAiModelSection";
import { SettingsSystemAndExportSection } from "./settings/SettingsSystemAndExportSection";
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
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const apiKeyInputRef = useRef<HTMLInputElement>(null);
  const previousActiveElementRef = useRef<HTMLElement | null>(null);

  const [customFonts, setCustomFonts] = useState<CustomUploadedFont[]>([]);
  const [fontPickerOpen, setFontPickerOpen] = useState(false);
  const [fontSearch, setFontSearch] = useState("");
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [modelSearch, setModelSearch] = useState("");
  const [isShutdownComplete, setIsShutdownComplete] = useState(false);

  useEffect(() => {
    void hydrateStoredCustomFonts().then((fonts) => {
      setCustomFonts(fonts);
    });
    return subscribeCustomFonts(() => {
      void listCustomFonts().then((fonts) => {
        setCustomFonts(fonts);
      });
    });
  }, []);

  useEffect(() => {
    if (isOpen) {
      previousActiveElementRef.current = document.activeElement as HTMLElement | null;
      if (focusApiKey) {
        const focusFrame = window.requestAnimationFrame(() => {
          apiKeyInputRef.current?.focus();
          apiKeyInputRef.current?.select();
        });
        return () => window.cancelAnimationFrame(focusFrame);
      }

      closeRef.current?.focus();
      return;
    }

    if (previousActiveElementRef.current) {
      previousActiveElementRef.current.focus?.();
      previousActiveElementRef.current = null;
    }
  }, [isOpen, focusApiKey]);

  // Document-level Escape (checklist P1-4): the dialog's own onKeyDown only
  // fires for events that bubble through the dialog subtree, so Escape could
  // appear broken when focus sat in a picker or another nested control.
  // Layered order: close an open picker first, then the modal.
  useEffect(() => {
    if (!isOpen) return;
    const handleDocumentEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (fontPickerOpen) {
        setFontPickerOpen(false);
        setFontSearch("");
        return;
      }
      if (modelPickerOpen) {
        setModelPickerOpen(false);
        setModelSearch("");
        return;
      }
      onClose();
    };
    document.addEventListener("keydown", handleDocumentEscape);
    return () => document.removeEventListener("keydown", handleDocumentEscape);
  }, [isOpen, fontPickerOpen, modelPickerOpen, onClose]);

  const handleCloseModelPicker = useCallback(() => {
    setModelPickerOpen(false);
  }, []);

  const handleCloseFontPicker = useCallback(() => {
    setFontPickerOpen(false);
  }, []);

  const handleShutdownComplete = useCallback(() => {
    setIsShutdownComplete(true);
  }, []);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") return;

    const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    if (!focusable?.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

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
        className="fixed inset-x-4 top-16 z-[100] mx-auto max-h-[85vh] w-auto max-w-lg overflow-y-auto rounded-2xl border border-surface-hover bg-surface/95 p-4 shadow-2xl backdrop-blur-xl animate-in fade-in zoom-in-95 duration-200 sm:absolute sm:inset-auto sm:right-6 sm:top-14 sm:w-[30rem]"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h3 id="settings-title" className="text-base font-semibold text-foreground">
              ตั้งค่า
            </h3>
            <p className="mt-0.5 text-[11px] text-muted">
              ภาษา รูปแบบข้อความ AI และการจัดเก็บ
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            aria-label="ปิด Settings"
            onClick={onClose}
            className="rounded-md p-1 text-muted hover:bg-surface hover:text-foreground"
          >
            <X className="w-4 h-4" />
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
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-in fade-in duration-200">
          <div className="max-w-md w-full rounded-2xl bg-surface border border-surface-hover p-6 text-center space-y-4 shadow-2xl">
            <div className="w-14 h-14 mx-auto rounded-full bg-red-500/15 text-red-400 flex items-center justify-center">
              <Power className="w-7 h-7" />
            </div>
            <h3 className="text-lg font-bold text-foreground">ปิดระบบ SuperK เรียบร้อยแล้ว</h3>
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
