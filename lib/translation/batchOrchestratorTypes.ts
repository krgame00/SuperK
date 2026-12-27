import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type {
  BatchPageFailure,
  BatchPerformanceMetrics,
  PreparedTranslationPage,
  TranslateAllSummary,
} from "@/lib/translation/types";
import type { GlossaryEntry } from "@/lib/translation/glossary";
import type { PronounRelation } from "@/lib/translation/pronounMatrix";
import type { TranslatedBubble } from "@/lib/overlay/overlayTypes";
import type { ModelPreference } from "@/lib/translation/modelPreference";

export interface BatchOrchestratorDeps {
  setTranslationResult: (message: string | null) => void;
  translationAbortRef: MutableRefObject<AbortController | null>;
  translationOperationLockRef: MutableRefObject<boolean>;
  translationStopwatchRef: MutableRefObject<{
    batchStartedAt: number;
    pageStartedAt: number;
    pageExcludedMs: number;
    pagePausedAt: number | null;
    lastPageDurationMs?: number;
  }>;
  cancelTranslateAllRef: MutableRefObject<boolean>;
  lastTranslateAllSummaryRef: MutableRefObject<TranslateAllSummary | null>;
  handleTranslateAllRef: MutableRefObject<(targetIndices?: number[], options?: { forceNsfw?: boolean }) => Promise<TranslateAllSummary | void>>;
  failureGroupSequenceRef: MutableRefObject<number>;
  isTranslatingAll: boolean;
  setIsTranslatingAll: (value: boolean) => void;
  setTranslateAllProgress: Dispatch<SetStateAction<{
    current: number;
    total: number;
    status: "cleaning" | "translating" | "waiting" | "cooldown";
    message: string;
    startTime: number;
    elapsedMs: number;
    pageElapsedMs: number;
    lastPageDurationMs?: number;
    secondaryMessage?: string;
  } | null>>;
  setBatchPerformanceMetrics: (value: BatchPerformanceMetrics | null) => void;
  batchFailures: BatchPageFailure[];
  setBatchFailures: Dispatch<SetStateAction<BatchPageFailure[]>>;
  quotaCooldownByGroup: Record<string, number>;
  setQuotaCooldownByGroup: Dispatch<SetStateAction<Record<string, number>>>;
  preparePageForTranslation: (pageUrl: string, pageIndex: number, signal?: AbortSignal) => Promise<PreparedTranslationPage>;
  performTranslation: (
    preparedPage: PreparedTranslationPage,
    pageUrl: string,
    pageIndex: number,
    forceNsfwBypass?: boolean,
    isAutoRetry?: boolean,
    signal?: AbortSignal,
    requestedTarget?: string,
    skipFullPagePrePass?: boolean,
  ) => Promise<boolean>;
  targetLangRef: MutableRefObject<string>;
  modelPreference: ModelPreference;
  nsfwBypassMode: boolean;
  isTranslating: boolean;
  clearVisibleTranslation: (pageUrl: string, pageIndex: number) => void;
  suppressedOverlayPagesRef: MutableRefObject<Set<string>>;
  pages: string[];
  activeBubbles: TranslatedBubble[];
  isTranslatingAllRef: MutableRefObject<boolean>;
  pagesRef: MutableRefObject<string[]>;
  userApiKey: string;
  allowPreviewModels: boolean;
  glossaryRef: MutableRefObject<GlossaryEntry[]>;
  pronounMatrixRef: MutableRefObject<PronounRelation[]>;
  sfxModeRef: MutableRefObject<"ignore" | "preserve" | "translate">;
  bubbleCacheRef: MutableRefObject<Map<string, TranslatedBubble[]>>;
  setActiveBubbles: Dispatch<SetStateAction<TranslatedBubble[]>>;
  markPageDirty: (pageUrl: string, evictRenderCache?: boolean) => void;
  undoManager: typeof import("@/lib/undoManager").undoManager;
  completedPagesRef: MutableRefObject<Set<string>>;
  inFlightConcurrentPagesRef: MutableRefObject<Set<number>>;
  prefetchCapRef: MutableRefObject<number | undefined>;
  batchParallelPagesRef: MutableRefObject<number>;
  parallelPages?: number;
  userApprovedReviewPagesRef: MutableRefObject<Set<string>>;
  autoProceedOnReview: boolean;
  setReviewFlaggedPages: Dispatch<SetStateAction<Set<string>>>;
}
