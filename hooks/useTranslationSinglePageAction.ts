"use client";

import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import {
  isExplicitUserCancelError,
  isSilentAbortError,
} from "@/lib/translation/requestError";
import { showSupplementFailureToast } from "@/lib/notify/supplementFailureToast";
import { logError } from "@/lib/logger/clientLogger";
import type {
  PreparedTranslationPage,
  TranslationWorkflowPhase,
} from "@/lib/translation/types";
import type { ModelPreference } from "@/lib/translation/modelPreference";

export type ResidueCleanupCallback = (
  pageUrl: string,
  boxes: readonly (readonly [number, number, number, number])[],
) => Promise<unknown> | void;

export async function runTranslationResidueCleanup(
  pageUrl: string,
  bubbles: ReadonlyArray<{ box?: unknown }>,
  onTranslationResidueCleanupRef: MutableRefObject<ResidueCleanupCallback | undefined>,
  isTranslatingAllRef: MutableRefObject<boolean>,
): Promise<void> {
  const cleanup = onTranslationResidueCleanupRef.current;
  if (!cleanup) return;
  const boxes = bubbles
    .map((b) =>
      Array.isArray(b?.box) && b.box.length === 4
        ? ([...b.box] as [number, number, number, number])
        : undefined,
    )
    .filter(
      (b): b is [number, number, number, number] =>
        b !== undefined && b.every((v) => Number.isFinite(v)),
    );
  if (boxes.length === 0) return;
  try {
    await cleanup(pageUrl, boxes);
  } catch (err) {
    console.warn("[Translation] residue cleanup failed:", err);
    // A skipped residue pass still leaves a usable page, but the user must
    // know the cleanup did not run and be able to retry it on demand.
    if (!isTranslatingAllRef.current) {
      void showSupplementFailureToast({
        id: "residue-cleanup",
        title: "ล้างเศษหมึกไม่สำเร็จ",
        detail: `${err instanceof Error ? err.message : "ไม่ทราบสาเหตุ"} · ภาพแปลยังใช้งานได้`,
        onRetry: () => {
          void runTranslationResidueCleanup(
            pageUrl,
            bubbles,
            onTranslationResidueCleanupRef,
            isTranslatingAllRef,
          );
        },
      });
    }
  }
}

export interface UseTranslationSinglePageActionOptions {
  pages: string[];
  currentPage: number;
  isTranslating: boolean;
  isTranslatingAll: boolean;
  modelPreference: ModelPreference;
  nsfwBypassMode: boolean;
  translationOperationLockRef: MutableRefObject<boolean>;
  translationAbortRef: MutableRefObject<AbortController | null>;
  targetLangRef: MutableRefObject<string>;
  suppressedOverlayPagesRef: MutableRefObject<Set<string>>;
  setIsTranslating: Dispatch<SetStateAction<boolean>>;
  setWorkflowPhase: Dispatch<SetStateAction<TranslationWorkflowPhase | null>>;
  setTranslationResult: Dispatch<SetStateAction<string | null>>;
  clearVisibleTranslation: (pageUrl: string, pageIndex: number) => void;
  preparePageForTranslation: (
    pageUrl: string,
    pageIndex: number,
    signal?: AbortSignal,
  ) => Promise<PreparedTranslationPage>;
  performTranslation: (
    preparedPage: PreparedTranslationPage,
    pageUrl: string,
    pageIndex: number,
    bypassMode?: boolean,
    silent?: boolean,
    signal?: AbortSignal,
    requestedTargetLang?: string,
  ) => Promise<boolean>;
}

export function useTranslationSinglePageAction({
  pages,
  currentPage,
  isTranslating,
  isTranslatingAll,
  modelPreference,
  nsfwBypassMode,
  translationOperationLockRef,
  translationAbortRef,
  targetLangRef,
  suppressedOverlayPagesRef,
  setIsTranslating,
  setWorkflowPhase,
  setTranslationResult,
  clearVisibleTranslation,
  preparePageForTranslation,
  performTranslation,
}: UseTranslationSinglePageActionOptions) {
  const handleTranslate = async (): Promise<boolean> => {
    if (
      translationOperationLockRef.current ||
      isTranslating ||
      isTranslatingAll ||
      pages.length === 0
    ) {
      return false;
    }
    translationOperationLockRef.current = true;
    const pageUrl = pages[currentPage];
    const requestedTarget = targetLangRef.current;
    translationAbortRef.current = new AbortController();
    const signal = translationAbortRef.current.signal;

    setIsTranslating(true);
    try {
      clearVisibleTranslation(pageUrl, currentPage);
      setWorkflowPhase("cleaning");
      setTranslationResult(
        `กำลังคลีนหน้า ${currentPage + 1}/${pages.length}`,
      );
      const preparedPage = await preparePageForTranslation(pageUrl, currentPage, signal);
      if (signal.aborted) throw signal.reason;
      setWorkflowPhase("translating");
      if (modelPreference.engine === "local") {
        setTranslationResult(
          `กำลังแปลหน้า ${currentPage + 1}/${pages.length} ด้วยโมเดลโลคอล ${modelPreference.model || "Ollama"} (อาจใช้เวลา 30-90 วินาที)...`,
        );
      } else {
        setTranslationResult(
          `กำลังแปลหน้า ${currentPage + 1}/${pages.length}`,
        );
      }
      return await performTranslation(
        preparedPage,
        pageUrl,
        currentPage,
        nsfwBypassMode,
        false,
        signal,
        requestedTarget,
      );
    } catch (error) {
      if (isExplicitUserCancelError(error, signal)) {
        setTranslationResult("ยกเลิกการแปลแล้ว");
        return false;
      }
      if (isSilentAbortError(error, signal)) {
        return false;
      }
      const message =
        error instanceof Error ? error.message : "ดำเนินการไม่สำเร็จ";
      logError(
        "translate",
        `แปลหน้า ${currentPage + 1}/${pages.length} ไม่สำเร็จ: ${message}`,
        error instanceof Error ? { message: error.message, stack: error.stack } : error,
        error instanceof Error ? error.stack : undefined,
      );
      setTranslationResult(`แปลไม่สำเร็จ: ${message}`);
      return false;
    } finally {
      suppressedOverlayPagesRef.current.delete(pageUrl);
      translationOperationLockRef.current = false;
      setWorkflowPhase(null);
      setIsTranslating(false);
      setTimeout(() => {
        setTranslationResult((prev) =>
          prev?.startsWith("แปลไม่สำเร็จ:") ? prev : null,
        );
      }, 4000);
      setTimeout(() => {
        setTranslationResult(null);
      }, 15000);
    }
  };

  return { handleTranslate };
}
