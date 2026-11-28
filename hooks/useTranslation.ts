import type { PageExportSource } from "@/lib/export/pageSource";
import { outsideProtectedAreas, withinTranslationScope, type TranslationScope } from "@/lib/cleaning/textAuthorization";
import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import {
  getTranslationRetryDelay,
  isExplicitUserCancelError,
  isIntentionalAbortInterruption,
  isSilentAbortError,
  isUserCancelledError,
  readTranslationResponse,
  shouldAutoRetryTranslation,
  TRANSLATION_ABORT_REASON,
  TranslationRequestError,
  type TranslationObservabilityMeta,
  DEFAULT_QUOTA_COOLDOWN_MS,
} from "@/lib/translation/requestError";

// The overlay's AI-review action reads the key at click time through this
// provider; the hook is the boundary that owns localStorage access.
const reviewApiKeyProvider = (): string => {
  if (typeof localStorage === "undefined") return "";
  return localStorage.getItem("gemini_api_key") || "";
};
import { applyTranslationOverlay } from "@/lib/translationOverlay";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import {
  applyLiveSfxPolicy,
  isSfxBubble,
  type SfxMode,
} from "@/lib/translation/sfxPolicy";
import { prepareNewSourceSizing } from '@/lib/sourceTextSizeClient';
import { manualSourceSizing } from '@/lib/sourceTextSize';
import { isManualSized, resetSizingToAuto, restoreSizing, snapshotSizing, type SizeSnapshot } from '@/lib/savedTextSizing';
import {
  saveProjectSession,
  loadProjectSession,
  clearProjectSession,
  deleteAsset,
} from "@/lib/projectStore";
import { LRUMap } from "@/lib/lruMap";
import { resolveTranslationOutcome } from "@/lib/translationPipeline";
import { parseLLMJSON } from "@/lib/parseLLMJSON";
import { deduplicateOverlappingTranslations, deduplicateTranslations, excludeDeletedTranslations, findMissingTranslationRegions, recoverMissingTranslations } from "@/lib/translation/completeness";
import { reviewTranslatedBubbles, type ReviewFailure } from "@/lib/translation/qualityReviewClient";
import { showSupplementFailureToast } from "@/lib/notify/supplementFailureToast";
import {
  readPersistedModelPreference,
  writePersistedModelPreference,
  type ModelPreference,
} from "@/lib/translation/modelPreference";
import { canvasToBase64Async } from "@/lib/translation/canvasEncode";
import { computeStopwatchSnapshot } from "@/lib/translation/stopwatch";
import { invalidateQualityReview, isReviewCurrent, needsQualityReview, withReviewIdentity, type TranslationReview } from "@/lib/translation/qualityReview";
import { undoManager } from "@/lib/undoManager";
import { LANGUAGE_POLICY_VERSION, inspectTargetText, normalizeTargetTranslationPayload, formatOffendingCharacters, repairExcludedScriptText } from "@/lib/languagePolicy";
import { createPageTargetIdentity, inspectPageOutputEligibility, type PageTargetIdentity } from "@/lib/translation/pageEligibility";
import { sampleBubbleRegion } from "@/lib/colorMatching/canvasSampler";
import { extractTextColors } from "@/lib/colorMatching/sampleTextColors";
import { needsSourceOutlineRefresh, refreshSourceOutline } from "@/lib/colorMatching/outlineMigration";
import { analyzeImageElementMonochrome } from "@/lib/colorMatching/monochromePage";
import { auditBubbleWithPersona } from "@/lib/proofreading/personaGuard";
import {
  applyNearbyStyleFallbacks,
  inferTextStyleCategory,
} from "@/lib/colorMatching/nearbyStyleFallback";
import { type GlossaryEntry, extractGlossaryCandidatesFromBubbles, mergeGlossaryEntries } from "@/lib/translation/glossary";
import { type PronounRelation } from "@/lib/translation/pronounMatrix";
import { runAdaptiveSlicing, type SliceTranslator } from "@/lib/translation/adaptiveSlicing";
import { planBubbleCrops, remapCropBubbleBox } from "@/lib/translation/bubbleCropPack";
import {
  classifyTranslationError,
  type DiagnosticDetail,
} from "@/lib/translation/diagnostics";
import { CleaningClientError, isCleaningClientError } from "@/lib/cleaning/client";
import type { CleaningMode } from "@/lib/cleaning/types";
import type { PageCleaningResult } from "./useCleaning";
import {
  buildFailureGroups,
  extendFailureGroupCooldown,
} from "@/lib/translation/failureGroups";
import { collectPreviousPagesContext } from "@/lib/translation/crossPageContext";
import {
  isWebtoonStrip,
  planWebtoonChunking,
  remapChunkBubbleToGlobal,
  deduplicateGlobalBubbles,
  type GlobalBubbleRecord,
} from "@/lib/webtoon";
import { logError, logWarn, logInfo } from "@/lib/logger/clientLogger";

export type SaveStatus = "idle" | "saving" | "saved" | "error";
export type TranslationWorkflowPhase = "cleaning" | "translating";

export interface BatchPageFailure {
  failureGroupId: string;
  pageIndex: number;
  pageUrl: string;
  stage: "cleaning" | "translation";
  message: string;
  diagnostic?: DiagnosticDetail;
}

export interface PageTranslationFailure {
  status: "failed";
  code?: string;
  message: string;
  at: number;
  cropOutcome?: string;
}

export interface PageTranslationSuccess {
  status: "translated";
  model?: string;
  ladderStep?: string;
  cropOutcome?: string;
  totalTokens?: number;
  elapsedMs?: number;
  at: number;
}

export interface BatchPerformanceMetrics {
  recordedAt: number;
  wallClockMs: number;
  pageDurationsMs: number[];
  medianPageMs?: number;
  p95PageMs?: number;
  completedPages: number;
  failedPages: number;
  cancelled: boolean;
}

export interface TranslateAllSummary {
  cancelled: boolean;
  total: number;
  succeeded: number;
  failed: number;
  failedPages: number[];
}

/** One actionable finding for the per-point review list. */
export interface ReviewIssuePoint {
  /** Bubble index within the page's cached array. */
  index: number;
  /** 1-based display id used by the review list. */
  pointId: string;
  kind: "script" | "unverified";
  hasSource: boolean;
  /** Script failures are never human-confirmable; only clean text with source evidence is. */
  humanConfirmable: boolean;
  characters?: string;
  status?: TranslationReview["status"];
  reason?: string;
  suggestion?: string;
}

export interface PageReviewIssues {
  pageUrl: string;
  pageIndex: number;
  pageTotal: number;
  targetId?: string;
  targetUnconfirmed: boolean;
  scriptIssues: ReviewIssuePoint[];
  unverified: ReviewIssuePoint[];
}

export interface LegacyTargetPage {
  pageUrl: string;
  pageIndex: number;
}

export interface WholeBookRepairSummary {
  pagesRepaired: number;
  pointsRepaired: number;
  cancelled: boolean;
  unresolved: Array<{ pageIndex: number; pageUrl: string; points: number }>;
  skipped: Array<{ pageIndex: number; pageUrl: string; reason: "target-unconfirmed" }>;
}

export interface PreparedTranslationPage {
  sourceFingerprint?: string;
  cleaningMode?: CleaningMode;
  textScope?: TranslationScope;
  recognitionUrl: string;
  backgroundUrl: string;
  maskUrl?: string;
  preparedIdentity?: string;
  awaitingReview?: boolean;
  isLongStrip?: boolean;
}

interface UseTranslationProps {
  pageSourceFingerprints?: Map<string,string>;
  currentPage: number;
  pages: string[];
  /** Stable identities matching `pages` order, used for compact persistence. */
  pageIds?: (string | undefined)[];
  /** Display names matching `pages` order, persisted with saved sessions. */
  pageNames?: string[];
  pageExportSources?: PageExportSource[];
  /** Origin URLs matching `pages` order, persisted with saved sessions. */
  pageOriginUrls?: (string | undefined)[];
  pageReaderImageUrls?: (string | undefined)[];
  viewMode: "single" | "scroll";
  preparePageForTranslation: (
    pageUrl: string,
    pageIndex: number,
    signal?: AbortSignal,
  ) => Promise<PreparedTranslationPage>;
  getCleanedPageUrl?: (pageUrl: string) => string | undefined;
  onPageDirtied?: (pageUrl: string) => void;
  /** Translation-driven second-pass cleanup: inpaint leftover ink inside these bubble boxes. */
  onTranslationResidueCleanup?: (
    pageUrl: string,
    boxes: readonly (readonly [number, number, number, number])[],
  ) => Promise<unknown> | void;
  /** Batch workers translating pages concurrently. Default 1 (sequential). */
  parallelPages?: number;
  cleaningResultsByPage?: Map<string, PageCleaningResult>;
  /** Maximum pages to clean ahead in batch translation. Default 1 (WP-3.2 1-Step Prefetch Pipeline). */
  prefetchCap?: number;
}

const TRANSLATED_IMAGE_CACHE_LIMIT = 8;

/** m:ss for progress text — the recovery pass can run for minutes. */
function formatElapsedClock(elapsedMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/** Abortable pause between recovery attempts. */
function waitForRetry(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Cancelled", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Cancelled", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

const RECOVERY_MAX_ATTEMPTS = 3;
const RECOVERY_SLOW_NOTICE_MS = 15_000;

export const deduplicateBubbleSFX = (
  bubbles: TranslatedBubble[],
  ..._legacyLimit: number[]
): TranslatedBubble[] => {
  void _legacyLimit;
  return deduplicateTranslations(bubbles);
};

import { preserveManualStyleProfiles } from "@/lib/colorMatching/resolveTextStyle";
export { preserveManualStyleProfiles };

export function sendDesktopNotification(title: string, body: string): void {
  if (typeof window === "undefined") return;

  // 1. Electron Desktop IPC notification
  const desktopApi = (
    window as unknown as {
      superkDesktop?: {
        notify?: (payload: { title: string; body: string }) => void;
      };
    }
  ).superkDesktop;

  if (typeof desktopApi?.notify === "function") {
    try {
      desktopApi.notify({ title, body });
      return;
    } catch {
      // Fallback to Web Notification if IPC fails
    }
  }

  // 2. Web Notification fallback
  if (typeof Notification !== "undefined" && Notification.permission === "granted") {
    try {
      new Notification(title, { body });
    } catch {
      // Ignore notification errors in restricted environments
    }
  }
}

const waitForImageReady = (src: string, timeoutMs = 3000): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    if (typeof Image === "undefined") {
      reject(new Error("Image constructor unavailable"));
      return;
    }
    const image = new Image();
    if (src.startsWith("http://") || src.startsWith("https://")) {
      image.crossOrigin = "anonymous";
    }

    // In node/JSDOM test environment without layout engine, resolve immediately
    if (typeof process !== "undefined" && process.env?.NODE_ENV === "test") {
      image.onload = () => resolve(image);
      image.onerror = () => resolve(image);
      image.src = src;
      resolve(image);
      return;
    }

    if (image.complete && (image.naturalWidth > 0 || image.width > 0)) {
      resolve(image);
      return;
    }
    let settled = false;
    const watchdog = setTimeout(() => {
      if (settled) return;
      settled = true;
      image.onload = null;
      image.onerror = null;
      if (image.naturalWidth > 0 || image.width > 0) {
        resolve(image);
      } else {
        reject(new Error("โหลดรูปภาพไม่สำเร็จ"));
      }
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(watchdog);
      image.onload = null;
      image.onerror = null;
    };
    image.onload = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(image);
    };
    image.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("โหลดรูปภาพไม่สำเร็จ"));
    };
    image.src = src;
    if (image.complete && (image.naturalWidth > 0 || image.width > 0)) {
      settled = true;
      cleanup();
      resolve(image);
    }
  });

export const enrichBubblesWithColorProfiles = async (
  bubbles: TranslatedBubble[],
  recognitionUrl: string,
): Promise<TranslatedBubble[]> => {
  if (!bubbles || bubbles.length === 0 || !recognitionUrl) return bubbles;
  try {
    const img = await waitForImageReady(recognitionUrl, 2000);
    const pageAnalysis = analyzeImageElementMonochrome(img);

    for (const b of bubbles) {
      if (b.styleProfile && b.styleProfile.source === "manual") continue;
      if (!b.box || b.box.length < 4 || b.isInvalidBox) continue;

      // Sample the original pre-clean image only. The cleaning mask is a
      // text-removal mask, not a glyph mask, and using it here can leak skin,
      // clothing, or background colors into the recovered source style.
      const sample = sampleBubbleRegion(img, b.box);
      if (sample) {
        const profile = extractTextColors(sample);
        profile.category = inferTextStyleCategory(b);
        if (profile.source === "global" && !profile.fallbackReason) {
          profile.fallbackReason = "low-confidence";
        }
        profile.isMonochromePage = pageAnalysis.isMonochrome;
        profile.monochromeConfidence = pageAnalysis.confidence;
        b.styleProfile = profile;
      }
    }
    applyNearbyStyleFallbacks(bubbles);

    // Propagate page monochrome evidence to any non-manual bubbles that received fallbacks
    for (const b of bubbles) {
      if (b.styleProfile && b.styleProfile.source !== "manual") {
        b.styleProfile.isMonochromePage = pageAnalysis.isMonochrome;
        b.styleProfile.monochromeConfidence = pageAnalysis.confidence;
      }
    }
  } catch (err) {
    console.warn("Failed to sample color profiles for bubbles:", err);
  }
  return bubbles;
};

export function useTranslation({
  pageSourceFingerprints,
  currentPage,
  pages,
  pageIds,
  pageNames,
  pageExportSources,
  pageOriginUrls,
  pageReaderImageUrls,
  viewMode,
  preparePageForTranslation,
  getCleanedPageUrl,
  onPageDirtied,
  onTranslationResidueCleanup,
  parallelPages,
  cleaningResultsByPage,
  prefetchCap,
}: UseTranslationProps) {
  const prefetchCapRef = useRef(prefetchCap);
  prefetchCapRef.current = prefetchCap;
  const cleaningResultsByPageRef = useRef(cleaningResultsByPage);
  cleaningResultsByPageRef.current = cleaningResultsByPage;
  const getCleanedPageUrlRef = useRef(getCleanedPageUrl);
  getCleanedPageUrlRef.current = getCleanedPageUrl;
  const onTranslationResidueCleanupRef = useRef(onTranslationResidueCleanup);
  onTranslationResidueCleanupRef.current = onTranslationResidueCleanup;
  const runResidueCleanup = async (
    pageUrl: string,
    bubbles: ReadonlyArray<{ box?: unknown }>,
  ) => {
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
            void runResidueCleanup(pageUrl, bubbles);
          },
        });
      }
    }
  };
  const preparedSourceFingerprintsRef = useRef(new Map<string,string>());
  const suppliedSourceFingerprintsRef = useRef(pageSourceFingerprints);
  suppliedSourceFingerprintsRef.current = pageSourceFingerprints;
  const getPageSourceRevision = useCallback((pageUrl:string):string|undefined=>
    suppliedSourceFingerprintsRef.current?.get(pageUrl) ?? preparedSourceFingerprintsRef.current.get(pageUrl),[]);
  const lastCropOutcomeRef = useRef<string | undefined>(undefined);
  const [isTranslatingAll, setIsTranslatingAll] = useState(false);
  const isTranslatingAllRef = useRef(isTranslatingAll);
  isTranslatingAllRef.current = isTranslatingAll;
  const [translateAllProgress, setTranslateAllProgress] = useState<{
    current: number;
    total: number;
    status: "cleaning" | "translating" | "waiting" | "cooldown";
    message: string;
    startTime: number;
    elapsedMs: number;
    pageElapsedMs: number;
    lastPageDurationMs?: number;
    secondaryMessage?: string;
  } | null>(null);
  const translationStopwatchRef = useRef<{
    batchStartedAt: number;
    pageStartedAt: number;
    pageExcludedMs: number;
    pagePausedAt: number | null;
    lastPageDurationMs?: number;
  }>({
    batchStartedAt: 0,
    pageStartedAt: 0,
    pageExcludedMs: 0,
    pagePausedAt: null,
  });
  const cancelTranslateAllRef = useRef(false);
  const translationOperationLockRef = useRef(false);
  const suppressedOverlayPagesRef = useRef(new Set<string>());
  // Aborts in-flight fetches as soon as the user cancels (or unmounts),
  // instead of letting the current page run to completion.
  const translationAbortRef = useRef<AbortController | null>(null);
  // Aborts the explicit whole-book repair; independent from translation runs.
  const bookRepairAbortRef = useRef<AbortController | null>(null);
  const [isRepairingBook, setIsRepairingBook] = useState(false);
  const [batchFailures, setBatchFailures] = useState<BatchPageFailure[]>([]);
  const [batchPerformanceMetrics, setBatchPerformanceMetrics] =
    useState<BatchPerformanceMetrics | null>(null);
  const failureGroupSequenceRef = useRef(0);
  const [quotaCooldownByGroup, setQuotaCooldownByGroup] = useState<Record<string, number>>({});
  const [quotaClockMs, setQuotaClockMs] = useState(() => Date.now());
  const [workflowPhase, setWorkflowPhase] =
    useState<TranslationWorkflowPhase | null>(null);
  const [autoProceedOnReview, setAutoProceedOnReviewState] = useState<boolean>(() => {
    if (typeof localStorage !== "undefined") {
      const saved = localStorage.getItem("superk:auto-proceed-review");
      if (saved !== null) return saved === "true";
    }
    return false;
  });
  const [reviewFlaggedPages, setReviewFlaggedPages] = useState<Set<string>>(new Set());
  const userApprovedReviewPagesRef = useRef<Set<string>>(new Set());
  const inFlightConcurrentPagesRef = useRef<Set<number>>(new Set());

  const setAutoProceedOnReview = useCallback((value: boolean) => {
    setAutoProceedOnReviewState(value);
    if (typeof localStorage !== "undefined") {
      localStorage.setItem("superk:auto-proceed-review", String(value));
    }
  }, []);

  useEffect(() => {
    const hasActiveCooldown = Object.values(quotaCooldownByGroup).some(
      (expiry) => expiry > Date.now(),
    );
    if (!hasActiveCooldown) return;

    setQuotaClockMs(Date.now());
    let timerId: number | null = window.setInterval(() => {
      const now = Date.now();
      setQuotaClockMs(now);
      const stillActive = Object.values(quotaCooldownByGroup).some(
        (expiry) => expiry > now,
      );
      if (!stillActive && timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
    }, 250);

    return () => {
      if (timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
    };
  }, [quotaCooldownByGroup]);

  useEffect(() => {
    const isTestRuntime =
      typeof process !== "undefined" && process.env?.NODE_ENV === "test";
    if (!isTranslatingAll || isTestRuntime) return;

    const timerId = window.setInterval(() => {
      const snapshot = computeStopwatchSnapshot(translationStopwatchRef.current, Date.now());
      setTranslateAllProgress((previous) => (previous ? { ...previous, ...snapshot } : previous));
    }, 250);

    return () => window.clearInterval(timerId);
  }, [isTranslatingAll]);

  const failureGroups = useMemo(
    () => buildFailureGroups(batchFailures, quotaCooldownByGroup, quotaClockMs),
    [batchFailures, quotaCooldownByGroup, quotaClockMs],
  );

  const [targetLang, setTargetLang] = useState("Thai");
  const targetLangRef = useRef(targetLang);
  targetLangRef.current = targetLang;
  const [sourceLang, setSourceLang] = useState("auto");
  const [modelPreference, setModelPreferenceState] = useState<ModelPreference>(() => readPersistedModelPreference());
  const setModelPreference = (pref: ModelPreference) => {
    setModelPreferenceState(pref);
    writePersistedModelPreference(pref);
  };
  const [allowPreviewModels, setAllowPreviewModelsState] = useState<boolean>(() => {
    if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
      return localStorage.getItem("gemini_allow_preview_models") === "true";
    }
    return false;
  });
  const [textStyle, setTextStyleState] = useState<{
    fontFamily: string;
    textColor: string;
    textOutline: string;
    fontSizeMultiplier: number;
    categoryFonts?: Partial<Record<string, string>>;
  }>({
    fontFamily: "Itim, sans-serif",
    textColor: "#000000",
    textOutline: "#FFFFFF",
    fontSizeMultiplier: 1.0,
    categoryFonts: {},
  });
  const [sfxMode, setSfxModeState] = useState<SfxMode>(() => {
    if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
      const saved = localStorage.getItem("superk:sfx-policy");
      if (saved === "preserve" || saved === "translate" || saved === "ignore") return saved;
    }
    return "ignore";
  });
  const sfxModeRef = useRef<SfxMode>(sfxMode);
  sfxModeRef.current = sfxMode;

  const applySfxPolicyToBubbles = useCallback(
    (bubbles: TranslatedBubble[], mode: SfxMode = sfxModeRef.current): TranslatedBubble[] => {
      return applyLiveSfxPolicy(bubbles, mode);
    },
    [],
  );
  const textStyleRef = useRef(textStyle);

  const [nsfwBypassMode, setNsfwBypassMode] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const [translationResult, setTranslationResult] = useState<string | null>(null);
  const [showTranslate, setShowTranslate] = useState(false);
  const [activeBubbles, setActiveBubbles] = useState<TranslatedBubble[]>([]);
  const [cacheRevision, setCacheRevision] = useState(0);
  const [pageTranslationFailures, setPageTranslationFailures] = useState<
    Record<string, PageTranslationFailure>
  >({});
  const [pageTranslationSuccesses, setPageTranslationSuccesses] = useState<
    Record<string, PageTranslationSuccess>
  >({});

  const clearPageTranslationFailure = useCallback((pageUrl: string) => {
    setPageTranslationFailures((prev) => {
      if (!prev[pageUrl]) return prev;
      const next = { ...prev };
      delete next[pageUrl];
      return next;
    });
  }, []);

  useEffect(() => {
    textStyleRef.current = textStyle;
    activeBubbles.forEach(b => {
      if (typeof b.render === 'function') b.render();
    });
  }, [textStyle, activeBubbles]);
  const [userApiKey, setUserApiKey] = useState<string>(() => {
    if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
      return localStorage.getItem("gemini_api_key") || "";
    }
    return "";
  });

    const [glossary, setGlossary] = useState<GlossaryEntry[]>(() => {
    try {
      if (typeof window !== "undefined") {
        const saved = localStorage.getItem("manga_glossary");
        if (saved) return JSON.parse(saved);
      }
    } catch {}
    return [];
  });

  const glossaryRef = useRef<GlossaryEntry[]>(glossary);
  useEffect(() => {
    glossaryRef.current = glossary;
  }, [glossary]);

  const [autoLearnGlossary, setAutoLearnGlossary] = useState<boolean>(() => {
    try {
      if (typeof window !== "undefined") {
        const saved = localStorage.getItem("superk:auto-learn-glossary");
        if (saved !== null) return saved === "true";
      }
    } catch {}
    return true;
  });

  const autoLearnGlossaryRef = useRef(autoLearnGlossary);
  useEffect(() => {
    autoLearnGlossaryRef.current = autoLearnGlossary;
  }, [autoLearnGlossary]);

  const updateAutoLearnGlossary = useCallback((enabled: boolean) => {
    setAutoLearnGlossary(enabled);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("superk:auto-learn-glossary", String(enabled));
      } catch {}
    }
  }, []);

  const updateGlossary = useCallback((newGlossary: GlossaryEntry[]) => {
    glossaryRef.current = newGlossary;
    setGlossary(newGlossary);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("manga_glossary", JSON.stringify(newGlossary));
      } catch {}
    }
  }, []);

  const [pronounMatrix, setPronounMatrix] = useState<PronounRelation[]>(() => {
    try {
      if (typeof window !== "undefined") {
        const saved = localStorage.getItem("superk:pronoun-matrix");
        if (saved) return JSON.parse(saved);
      }
    } catch {}
    return [];
  });

  const pronounMatrixRef = useRef<PronounRelation[]>(pronounMatrix);
  useEffect(() => {
    pronounMatrixRef.current = pronounMatrix;
  }, [pronounMatrix]);

  const updatePronounMatrix = useCallback((newMatrix: PronounRelation[]) => {
    pronounMatrixRef.current = newMatrix;
    setPronounMatrix(newMatrix);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("superk:pronoun-matrix", JSON.stringify(newMatrix));
      } catch {}
    }
  }, []);

  const [autoFitBubbleContour, setAutoFitBubbleContour] = useState<boolean>(() => {
    try {
      if (typeof window !== "undefined") {
        const saved = localStorage.getItem("superk:auto-fit-contour");
        if (saved !== null) return saved === "1" || saved === "true";
      }
    } catch {}
    return true;
  });

  const autoFitBubbleContourRef = useRef<boolean>(autoFitBubbleContour);
  useEffect(() => {
    autoFitBubbleContourRef.current = autoFitBubbleContour;
  }, [autoFitBubbleContour]);

  const updateAutoFitBubbleContour = useCallback((enabled: boolean) => {
    autoFitBubbleContourRef.current = enabled;
    setAutoFitBubbleContour(enabled);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("superk:auto-fit-contour", enabled ? "1" : "0");
      } catch {}
    }
  }, []);

  const [batchParallelPages, setBatchParallelPages] = useState<number>(() => {
    try {
      if (typeof window !== "undefined") {
        const saved = localStorage.getItem("superk:parallel-pages");
        if (saved) {
          const parsed = parseInt(saved, 10);
          if (parsed >= 1 && parsed <= 5) return parsed;
        }
      }
    } catch {}
    return parallelPages ?? 1;
  });

  const batchParallelPagesRef = useRef<number>(batchParallelPages);
  useEffect(() => {
    batchParallelPagesRef.current = batchParallelPages;
  }, [batchParallelPages]);

  const updateBatchParallelPages = useCallback((count: number) => {
    const clamped = Math.max(1, Math.min(5, count));
    batchParallelPagesRef.current = clamped;
    setBatchParallelPages(clamped);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("superk:parallel-pages", String(clamped));
      } catch {}
    }
  }, []);

  const autoLearnCandidates = useCallback((bubbles: TranslatedBubble[]) => {
    if (!autoLearnGlossaryRef.current || !Array.isArray(bubbles) || bubbles.length === 0) return;
    const candidates = extractGlossaryCandidatesFromBubbles(bubbles, glossaryRef.current);
    if (candidates.length === 0) return;

    const { merged, addedCount } = mergeGlossaryEntries(glossaryRef.current, candidates);
    if (addedCount > 0) {
      updateGlossary(merged);
      if (typeof window !== "undefined") {
        import("react-hot-toast").then(({ default: toast }) => {
          const namesSummary = candidates.slice(0, 3).map((c) => `${c.source} ➔ ${c.target}`).join(", ");
          const moreText = candidates.length > 3 ? ` และอีก ${candidates.length - 3} คำ` : "";
          toast.success(`✨ จำชื่อตัวละครอัตโนมัติ: ${namesSummary}${moreText}`, {
            id: "auto-learn-glossary",
            duration: 4000,
          });
        }).catch(() => {});
      }
    }
  }, [updateGlossary]);

  const activePageRef = useRef("");
  useEffect(() => {
    if (pages.length > 0) {
      activePageRef.current = pages[currentPage];
    }
  }, [currentPage, pages]);

  // Per-page bubble cache, keyed by image data URL so it survives reordering
  const bubbleCacheRef = useRef<Map<string, TranslatedBubble[]>>(new Map());
  const pageTargetCacheRef = useRef<Map<string, PageTargetIdentity>>(new Map());
  const renderedOutputEvidenceRef = useRef(new Map<string,{url:string;signature:string;backgroundUrl:string}>());
  const renderedSignature = useCallback((pageUrl:string,bubbles:TranslatedBubble[],backgroundUrl:string)=>JSON.stringify([
    getPageSourceRevision(pageUrl)??null,pageTargetCacheRef.current.get(pageUrl)??null,LANGUAGE_POLICY_VERSION,
    backgroundUrl,textStyleRef.current,bubbles.map(({render,...bubble})=>{void render;return bubble;}),
  ]),[getPageSourceRevision]);
  const getCurrentRenderedOutput = useCallback((pageUrl:string)=>{
    const evidence = renderedOutputEvidenceRef.current.get(pageUrl);
    const bubbles = bubbleCacheRef.current.get(pageUrl);
    if (!evidence || !bubbles || translatedImageCacheRef.current.get(pageUrl) !== evidence.url || evidence.signature !== renderedSignature(pageUrl,bubbles,evidence.backgroundUrl)) return undefined;
    return {url:evidence.url,signature:evidence.signature};
  },[renderedSignature]);
  const getPageTargetLanguage = useCallback((pageUrl: string) => {
    const identity = pageTargetCacheRef.current.get(pageUrl);
    return identity?.policyVersion === LANGUAGE_POLICY_VERSION ? identity.targetId : undefined;
  }, []);
  // Per-page final translated image dataUrl cache — LRU-bounded so very long
  // books don't hold every rendered page in memory; exports re-render evicted
  // pages from the bubble cache on demand.
  const translatedImageCacheRef = useRef<LRUMap<string, string>>(
    new LRUMap<string, string>(TRANSLATED_IMAGE_CACHE_LIMIT),
  );
  // Pages whose translation completed (success or clean-only). Survives LRU
  // eviction so batch re-runs don't re-translate evicted pages.
  const completedPagesRef = useRef<Set<string>>(new Set());

  // Monotonic per-page revision tracking for robust autosave concurrency
  const pageRevisionsRef = useRef<Map<string, number>>(new Map());
  const lastSavedRevisionsRef = useRef<Map<string, number>>(new Map());
  const initialSavePendingRef = useRef(true);
  const pendingSaveRevisionRef = useRef<number | null>(null);

  const onPageDirtiedRef = useRef(onPageDirtied);
  useEffect(() => {
    onPageDirtiedRef.current = onPageDirtied;
  }, [onPageDirtied]);

  const markPageDirty = useCallback((pageUrl: string, evictRenderCache: boolean = true) => {
    const nextRev = (pageRevisionsRef.current.get(pageUrl) ?? 0) + 1;
    pageRevisionsRef.current.set(pageUrl, nextRev);
    if (evictRenderCache) {
      renderedOutputEvidenceRef.current.delete(pageUrl);
      translatedImageCacheRef.current.delete(pageUrl);
      setTranslatedImages(new Map(translatedImageCacheRef.current));
    }
    setCacheRevision((rev) => rev + 1);
    onPageDirtiedRef.current?.(pageUrl);
  }, []);

  const setTextStyle = useCallback((update: typeof textStyle | ((previous: typeof textStyle)=>typeof textStyle))=>{
    const before = textStyleRef.current;
    const after = typeof update === 'function' ? update(before) : update;
    textStyleRef.current = after;
    setTextStyleState(after);
    if (before.fontSizeMultiplier === after.fontSizeMultiplier) {
      if (
        before.fontFamily !== after.fontFamily ||
        before.textColor !== after.textColor ||
        before.textOutline !== after.textOutline ||
        JSON.stringify(before.categoryFonts ?? {}) !== JSON.stringify(after.categoryFonts ?? {})
      ) {
        for (const pageUrl of bubbleCacheRef.current.keys()) {
          markPageDirty(pageUrl);
        }
      }
      return;
    }
    const entries: Array<{pageUrl:string;bubble:TranslatedBubble;before:SizeSnapshot;after:SizeSnapshot}> = [];
    for (const [pageUrl,bubbles] of bubbleCacheRef.current) {
      for (const bubble of bubbles) {
        if (bubble.deleted) continue;
        const snapshot = snapshotSizing(bubble);
        bubble.sourceSizing = manualSourceSizing(bubble.sourceSizing,bubble.box);
        delete bubble.layoutSnapshot;
        entries.push({pageUrl,bubble,before:snapshot,after:snapshotSizing(bubble)});
      }
      markPageDirty(pageUrl);
    }
    const apply = (side:'before'|'after',multiplier:number)=>{
      const style = {...textStyleRef.current,fontSizeMultiplier:multiplier};
      textStyleRef.current = style;setTextStyleState(style);
      const touched = new Set<string>();
      for (const entry of entries) {restoreSizing(entry.bubble,entry[side]);entry.bubble.render?.();touched.add(entry.pageUrl);}
      touched.forEach(url=>markPageDirty(url));
    };
    undoManager.push({label:'ปรับขนาดข้อความทั้งหมด',undo:()=>apply('before',before.fontSizeMultiplier),redo:()=>apply('after',after.fontSizeMultiplier)});
  }, [markPageDirty]);

  const setSfxMode = useCallback(
    (mode: SfxMode) => {
      sfxModeRef.current = mode;
      setSfxModeState(mode);
      if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
        localStorage.setItem("superk:sfx-policy", mode);
      }

      // 1. Immediately apply policy across all pages in the bubble cache
      for (const [pageUrl, bubbles] of bubbleCacheRef.current.entries()) {
        applyLiveSfxPolicy(bubbles, mode);
        markPageDirty(pageUrl);
      }

      // 2. Reactively update activeBubbles state
      setActiveBubbles((prev) => {
        if (!prev || prev.length === 0) return prev;
        return applyLiveSfxPolicy([...prev], mode);
      });

      // 3. Immediately re-render canvas overlay on the active page
      const currentUrl = activePageRef.current;
      if (currentUrl) {
        const currentBubbles = bubbleCacheRef.current.get(currentUrl) ?? activeBubbles;
        const pageIndex = pagesRef.current.indexOf(currentUrl);
        const renderTarget =
          getPageTargetLanguage(currentUrl) || targetLangRef.current || "th";
        void applyTranslationOverlay({
          bubbles: currentBubbles,
          viewMode,
          currentPage: pageIndex >= 0 ? pageIndex : currentPage,
          setTranslationResult,
          textStyleRef,
          pageKeyOverride: currentUrl,
          onBubblesMutated: () => markPageDirty(currentUrl),
          targetLanguage: renderTarget,
          reviewApiKeyProvider,
        });
      }

      setCacheRevision((rev) => rev + 1);
    },
    [markPageDirty, getPageTargetLanguage, viewMode, currentPage, activeBubbles],
  );

  const getPageRevision = useCallback((pageUrl: string): number => {
    return pageRevisionsRef.current.get(pageUrl) ?? 0;
  }, []);

  const getPageSignature = useCallback((pageUrl: string): string => {
    const rev = pageRevisionsRef.current.get(pageUrl) ?? 0;
    return `rev-${rev}`;
  }, []);
  const [translatedImages, setTranslatedImages] = useState<Map<string, string>>(
    new Map(),
  );

  const getManualBubblesForPage = (pageUrl: string): TranslatedBubble[] => {
    const cachedBubbles = bubbleCacheRef.current.get(pageUrl);
    if (cachedBubbles) {
      return cachedBubbles.filter((bubble) => bubble.isManual || bubble.deleted);
    }
    if (activePageRef.current === pageUrl) {
      return activeBubbles.filter((bubble) => bubble.isManual || bubble.deleted);
    }
    return [];
  };

  // When currentPage or typography style changes, restore cached bubbles and re-apply overlay
  useEffect(() => {
    if (pages.length === 0) return;
    const currentKey = pages[currentPage];
    if (suppressedOverlayPagesRef.current.has(currentKey)) {
      setActiveBubbles((previous) => previous.length > 0 ? [] : previous);
      return;
    }
    // Refresh the viewed page's LRU recency so it can't be evicted while
    // the user is looking at it.
    translatedImageCacheRef.current.get(currentKey);
    const cached = bubbleCacheRef.current.get(currentKey);
    if (cached && cached.length > 0) {
      setActiveBubbles(cached);
      // Small delay so the DOM (pageContainer + img) is rendered first
      const timer = setTimeout(() => {
        if (suppressedOverlayPagesRef.current.has(currentKey)) return;
        applyTranslationOverlay({
          bubbles: cached,
          viewMode,
          currentPage,
          setTranslationResult,
          textStyleRef,
          pageKeyOverride: currentKey,
          onBubblesMutated: () => markPageDirty(currentKey),
          targetLanguage: getPageTargetLanguage(currentKey) || targetLangRef.current || "th",
          reviewApiKeyProvider,
        });
      }, 100);
      return () => clearTimeout(timer);
    } else {
      setActiveBubbles((prev) => (prev.length === 0 ? prev : []));
    }
  }, [
    currentPage,
    pages,
    viewMode,
    activeBubbles,
    markPageDirty,
    getPageTargetLanguage,
    isTranslating,
    isTranslatingAll,
    textStyle.fontFamily,
    textStyle.textColor,
    textStyle.textOutline,
  ]);

  // Handle external overlay refresh requests (e.g. split view toggles, comparison mode switches, panel remounts)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const handleOverlayRefresh = () => {
      if (pages.length === 0) return;
      const currentKey = activePageRef.current || pages[currentPage];
      if (!currentKey || suppressedOverlayPagesRef.current.has(currentKey)) return;
      const cached = bubbleCacheRef.current.get(currentKey) ?? activeBubbles;
      if (cached && cached.length > 0) {
        const pageIndex = pagesRef.current.indexOf(currentKey);
        const effectiveIndex = pageIndex >= 0 ? pageIndex : currentPage;
        const renderTarget =
          getPageTargetLanguage(currentKey) || targetLangRef.current || "th";
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          if (suppressedOverlayPagesRef.current.has(currentKey)) return;
          void applyTranslationOverlay({
            bubbles: cached,
            viewMode,
            currentPage: effectiveIndex,
            setTranslationResult,
            textStyleRef,
            pageKeyOverride: currentKey,
            onBubblesMutated: () => markPageDirty(currentKey),
            targetLanguage: renderTarget,
            reviewApiKeyProvider,
          });
        }, 50);
      }
    };

    window.addEventListener("superk:request-overlay-refresh", handleOverlayRefresh);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("superk:request-overlay-refresh", handleOverlayRefresh);
    };
  }, [
    pages,
    currentPage,
    activeBubbles,
    viewMode,
    setTranslationResult,
    markPageDirty,
    getPageTargetLanguage,
  ]);

  // Save status and revision management for session reliability
  const saveRevisionRef = useRef(0);
  const lastSavedRevisionRef = useRef(0);
  const isSavingRef = useRef(false);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [saveError, setSaveError] = useState<string | null>(null);

  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const stablePagesRef = useRef(pages);
  if (
    stablePagesRef.current.length !== pages.length ||
    pages.some((page, index) => page !== stablePagesRef.current[index])
  ) {
    stablePagesRef.current = pages;
  }
  const pageIdsRef = useRef(pageIds);
  pageIdsRef.current = pageIds;
  const sourceSelectionKey = JSON.stringify(pageExportSources);
  const pageExportSourcesRef = useRef(pageExportSources);
  pageExportSourcesRef.current = pageExportSources;
  const pageNamesRef = useRef(pageNames);
  useEffect(() => {
    pageNamesRef.current = pageNames;
  }, [pageNames]);
  const pageOriginUrlsRef = useRef(pageOriginUrls);
  const pageReaderImageUrlsRef = useRef(pageReaderImageUrls);
  useEffect(() => {
    pageOriginUrlsRef.current = pageOriginUrls;
  }, [pageOriginUrls]);
  useEffect(() => {
    pageReaderImageUrlsRef.current = pageReaderImageUrls;
  }, [pageReaderImageUrls]);
  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;

  const performSaveRef = useRef<(targetRevision: number) => Promise<boolean>>(
    async () => false,
  );

  const performSave = useCallback(async (targetRevision: number): Promise<boolean> => {
    const currentPages = pagesRef.current;
    if (currentPages.length === 0) return false;
    if (isSavingRef.current) {
      // A newer state change arrived mid-save — don't drop it, reschedule.
      pendingSaveRevisionRef.current = Math.max(
        pendingSaveRevisionRef.current ?? 0,
        targetRevision,
      );
      return false;
    }

    isSavingRef.current = true;
    setSaveStatus("saving");
    setSaveError(null);

    // Ensure all current pages have an initial revision
    for (const p of currentPages) {
      if (!pageRevisionsRef.current.has(p)) {
        pageRevisionsRef.current.set(p, 1);
      }
    }

    // Snapshot exact monotonic revision per page at the moment save starts
    const revisionSnapshot = new Map(pageRevisionsRef.current);
    const isInitial = initialSavePendingRef.current;

    const dirtyPageUrls = new Set<string>();
    if (isInitial) {
      for (const p of currentPages) {
        dirtyPageUrls.add(p);
      }
    } else {
      for (const [pageUrl, rev] of revisionSnapshot.entries()) {
        const lastSaved = lastSavedRevisionsRef.current.get(pageUrl) ?? 0;
        if (rev > lastSaved) {
          dirtyPageUrls.add(pageUrl);
        }
      }
    }

    try {
      await saveProjectSession(
        {
          pages: currentPages.map(
            (p, i) => ({
              id: pageIdsRef.current?.[i],
              url: p,
              name: pageNamesRef.current?.[i] || `Page ${i + 1}`,
              originUrl: pageOriginUrlsRef.current?.[i],
              readerImageUrl: pageReaderImageUrlsRef.current?.[i],
              sourceFingerprint: getPageSourceRevision(p),
              exportSource: pageExportSourcesRef.current?.[i],
            }),
          ),
          currentPage: currentPageRef.current,
          bubbleCache: bubbleCacheRef.current,
          pageTargetCache: pageTargetCacheRef.current,
          translatedImageCache: translatedImageCacheRef.current,
        },
        { dirtyPageUrls: isInitial ? undefined : dirtyPageUrls },
      );

      initialSavePendingRef.current = false;

      // Upon successful persistence, advance lastSavedRevisions to the snapshot revision
      for (const [pageUrl, snapshotRev] of revisionSnapshot.entries()) {
        const currentSaved = lastSavedRevisionsRef.current.get(pageUrl) ?? 0;
        lastSavedRevisionsRef.current.set(pageUrl, Math.max(currentSaved, snapshotRev));
      }

      // Check if any page was modified while this save was in flight
      let hasPendingEdits = false;
      for (const [pageUrl, currentRev] of pageRevisionsRef.current.entries()) {
        const savedRev = lastSavedRevisionsRef.current.get(pageUrl) ?? 0;
        if (currentRev > savedRev) {
          hasPendingEdits = true;
          break;
        }
      }

      lastSavedRevisionRef.current = targetRevision;
      if (!hasPendingEdits && saveRevisionRef.current === targetRevision) {
        setSaveStatus("saved");
        setSaveError(null);
      } else {
        // Newer revision or in-flight edits arrived; remain saving until debounced catchup fires
        setSaveStatus("saving");
      }
      return true;
    } catch (err) {
      console.error("Auto-save session failed:", err);
      setSaveStatus("error");
      setSaveError(err instanceof Error ? err.message : "บันทึกข้อมูลไม่สำเร็จ");
      return false;
    } finally {
      isSavingRef.current = false;
      // A revision arrived while this save was in flight — run the catch-up
      // save only after the saving lock is released.
      const pending = pendingSaveRevisionRef.current;
      if (pending !== null && pending > lastSavedRevisionRef.current) {
        pendingSaveRevisionRef.current = null;
        void performSaveRef.current(pending);
      }
    }
  }, [getPageSourceRevision]);
  useEffect(() => {
    performSaveRef.current = performSave;
  }, [performSave]);

  // Auto-save session to IndexedDB (debounced)
  useEffect(() => {
    if (pages.length === 0) {
      setSaveStatus("idle");
      setSaveError(null);
      return;
    }

    saveRevisionRef.current += 1;
    const currentRevision = saveRevisionRef.current;
    setSaveStatus("saving");

    const timer = setTimeout(() => {
      void performSave(currentRevision);
    }, 1000);

    return () => clearTimeout(timer);
  }, [pages.length, currentPage, activeBubbles, cacheRevision, sourceSelectionKey, performSave]);

  // Restore saved session helper
  const restoreSavedSession = useCallback(async () => {
    const saved = await loadProjectSession();
    if (!saved) return null;
    const outlineRefreshedPages = new Set<string>();
    for (const page of saved.pages) {
      if (page.unrecoverableSource) continue;
      const bubbles = saved.bubbleCache.get(page.url);
      if (!bubbles?.some(needsSourceOutlineRefresh)) continue;
      try {
        // Stored pages contain the original source, never the cleaned render or removal mask.
        const original = await waitForImageReady(page.url);
        const refreshed = bubbles.map((bubble) => {
          if (!needsSourceOutlineRefresh(bubble) || !bubble.box || bubble.box.length < 4 || bubble.isInvalidBox) return bubble;
          return refreshSourceOutline(bubble, sampleBubbleRegion(original, bubble.box));
        });
        if (refreshed.some((bubble, index) => bubble !== bubbles[index])) {
          saved.bubbleCache.set(page.url, refreshed);
          saved.translatedImageCache.delete(page.url);
          outlineRefreshedPages.add(page.url);
        }
      } catch {
        // Retain the only useful render when originals cannot decode or sampling fails.
      }
    }
    bubbleCacheRef.current = saved.bubbleCache;
    pageTargetCacheRef.current = new Map(saved.pageTargetCache ?? []);
    // Older baked images cannot be selectively erased. Rebuild from the retained points.
    for (const pageUrl of saved.translatedImageCache.keys()) {
      const eligibility = inspectPageOutputEligibility({targetIdentity:pageTargetCacheRef.current.get(pageUrl),points:(saved.bubbleCache.get(pageUrl) ?? []).map((bubble,index)=>({id:String(index),text:bubble.t || bubble.translated || "",deleted:bubble.deleted})),requirements:{contextual:false,background:false}});
      const needsNormalizedRendition = (saved.bubbleCache.get(pageUrl) ?? []).some(bubble => {
        const text = bubble.t || bubble.translated || "";
        return !bubble.deleted && inspectTargetText(text, getPageTargetLanguage(pageUrl)).normalizedText !== text;
      });
      if (eligibility.scriptStatus === "blocked" || needsNormalizedRendition) {
        saved.translatedImageCache.delete(pageUrl);
        outlineRefreshedPages.add(pageUrl);
      }
    }
    const restoredImages = new LRUMap<string, string>(
      TRANSLATED_IMAGE_CACHE_LIMIT,
      (pageUrl) => pageUrl === activePageRef.current,
    );
    for (const [pageUrl, dataUrl] of saved.translatedImageCache) {
      restoredImages.set(pageUrl, dataUrl);
    }
    translatedImageCacheRef.current = restoredImages;
    setTranslatedImages(new Map(saved.translatedImageCache));
    // Restored assets are already persisted under the same deterministic ids
    initialSavePendingRef.current = false;
    pageRevisionsRef.current.clear();
    lastSavedRevisionsRef.current.clear();
    for (const key of saved.bubbleCache.keys()) {
      pageRevisionsRef.current.set(key, 1);
      lastSavedRevisionsRef.current.set(key, 1);
    }
    completedPagesRef.current = new Set(saved.bubbleCache.keys());
    lastSavedRevisionRef.current = saveRevisionRef.current;
    setSaveStatus("saved");
    setSaveError(null);
    for (const pageUrl of outlineRefreshedPages) markPageDirty(pageUrl);
    setCacheRevision((r) => r + 1);
    const restoredCurrentUrl = saved.pages[saved.currentPage || 0]?.url;
    if (restoredCurrentUrl) {
      const restoredActive = saved.bubbleCache.get(restoredCurrentUrl);
      if (restoredActive && restoredActive.length > 0) {
        setActiveBubbles(restoredActive);
      }
    }
    return saved;
  }, [markPageDirty, getPageTargetLanguage]);

  const retrySaveSession = useCallback(async (): Promise<boolean> => {
    if (pages.length === 0 || isSavingRef.current) return false;
    saveRevisionRef.current += 1;
    const currentRevision = saveRevisionRef.current;
    return await performSave(currentRevision);
  }, [pages.length, performSave]);

  const clearSavedSession = async () => {
    bubbleCacheRef.current.clear();
    pageTargetCacheRef.current.clear();
    translatedImageCacheRef.current.clear();
    setTranslatedImages(new Map());
    pageRevisionsRef.current.clear();
    lastSavedRevisionsRef.current.clear();
    initialSavePendingRef.current = true;
    completedPagesRef.current = new Set();
    saveRevisionRef.current = 0;
    lastSavedRevisionRef.current = 0;
    setSaveStatus("idle");
    setSaveError(null);
    await clearProjectSession();
  };

  const sizeNewTranslatedBubbles = async (bubbles: TranslatedBubble[], originalUrl: string, signal?: AbortSignal) => {
    const revision = pageRevisionsRef.current.get(originalUrl);
    const ownsPage = () => !signal?.aborted && pagesRef.current.includes(originalUrl)
      && pageRevisionsRef.current.get(originalUrl) === revision;
    if (!ownsPage()) return false;
    const original = await waitForImageReady(originalUrl, 2000).catch(() => document.createElement('img'));
    if (!ownsPage()) return false;
    await prepareNewSourceSizing(bubbles, original, textStyleRef.current.fontFamily || 'Itim, sans-serif');
    // Best-effort contour scanline ratio extraction when original image dimensions are available
    if (original.naturalWidth > 0 && original.naturalHeight > 0 && bubbles.length > 0) {
      try {
        const iw = original.naturalWidth;
        const ih = original.naturalHeight;
        const preloadedRegions = cleaningResultsByPageRef.current?.get(originalUrl)?.regions ?? [];
        const validIndices: number[] = [];
        const boxes: Array<[number, number, number, number]> = [];
        bubbles.forEach((b, idx) => {
          if (Array.isArray(b.box) && b.box.length === 4 && !b.isInvalidBox) {
            const [ymin, xmin, ymax, xmax] = b.box;
            const x = Math.max(0, Math.round((xmin / 1000) * iw));
            const y = Math.max(0, Math.round((ymin / 1000) * ih));
            const w = Math.max(8, Math.round(((xmax - xmin) / 1000) * iw));
            const h = Math.max(8, Math.round(((ymax - ymin) / 1000) * ih));

            // Fast-path: Check if pre-extracted scanline_ratios exist in preloadedRegions
            let matchedRatios: number[] | undefined;
            for (const r of preloadedRegions) {
              if (r.scanlineRatios && r.scanlineRatios.length > 0) {
                const rx0 = r.rect.x;
                const ry0 = r.rect.y;
                const rx1 = r.rect.x + r.rect.width;
                const ry1 = r.rect.y + r.rect.height;
                const ix0 = Math.max(x, rx0);
                const iy0 = Math.max(y, ry0);
                const ix1 = Math.min(x + w, rx1);
                const iy1 = Math.min(y + h, ry1);
                const interW = Math.max(0, ix1 - ix0);
                const interH = Math.max(0, iy1 - iy0);
                const interArea = interW * interH;
                if (interArea > 0) {
                  const bubbleArea = w * h;
                  const regionArea = r.rect.width * r.rect.height;
                  const overlapRatio = interArea / Math.min(bubbleArea, regionArea);
                  if (overlapRatio > 0.45) {
                    matchedRatios = r.scanlineRatios;
                    break;
                  }
                }
              }
            }

            if (matchedRatios) {
              b.scanlineRatios = matchedRatios;
            } else {
              validIndices.push(idx);
              boxes.push([x, y, w, h]);
            }
          }
        });
        if (boxes.length > 0 && typeof fetch === "function" && originalUrl.startsWith("blob:")) {
          const blobRes = await fetch(originalUrl);
          if (blobRes.ok) {
            const imgBlob = await blobRes.blob();
            const { detectBubbleProfiles } = await import("@/lib/cleaning/client");
            const profiles = await detectBubbleProfiles(imgBlob, boxes, 20, signal);
            for (const prof of profiles) {
              const targetIdx = validIndices[prof.text_box_id];
              if (targetIdx !== undefined && bubbles[targetIdx] && Array.isArray(prof.scanline_ratios)) {
                bubbles[targetIdx].scanlineRatios = prof.scanline_ratios;
              }
            }
          }
        }
      } catch {
        // Fallback to analytical ellipse chord ratios when local cleaner service is offline or in unit tests
      }
    }
    return ownsPage();
  };

  const translateCrop = async (cropBox: { x: number, y: number, w: number, h: number }, cropBase64: string, fullWidth: number, fullHeight: number) => {
    const pageUrl = pages[currentPage];
    const jobTargetIdentity = createPageTargetIdentity(targetLangRef.current);
    const existingTarget = pageTargetCacheRef.current.get(pageUrl);
    if (!jobTargetIdentity || (activeBubbles.length > 0 && (!existingTarget || existingTarget.targetId !== jobTargetIdentity.targetId || existingTarget.policyVersion !== jobTargetIdentity.policyVersion))) {
      setTranslationResult("❌ ภาษาของจุดใหม่ต้องตรงกับภาษาที่บันทึกไว้ของหน้า กรุณาแปลทั้งหน้าเพื่อเปลี่ยนภาษา");
      return;
    }
    const targetLang = jobTargetIdentity.targetId;
    const pointContext = collectPreviousPagesContext(
      pagesRef.current,
      currentPage,
      (url) => bubbleCacheRef.current.get(url),
    );
    setIsTranslating(true);
    setTranslationResult("กำลังแปลเฉพาะจุดที่เลือก...");
    try {
      const res = await fetch("/api/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: cropBase64,
          mimeType: "image/jpeg",
          targetLang,
          sourceLang,
          modelPreference,
          apiKey: userApiKey,
          allowPreview: allowPreviewModels, isRetry: true, glossary: glossaryRef.current, pronounMatrix: pronounMatrixRef.current,
          policy: { sfx: sfxModeRef.current },
          context: pointContext || undefined,
        }),
      });
      const data = await readTranslationResponse<{ text: string }>(res);
      const rawParsed = (data.text ? parseLLMJSON(data.text) : data) as
        | ({ bubbles?: unknown[] } & Record<string, unknown>)
        | null;
      const parsed = rawParsed
        ? normalizeTargetTranslationPayload(rawParsed as { bubbles?: TranslatedBubble[] }, targetLang)
        : null;
      if (!parsed || !parsed.bubbles || parsed.bubbles.length === 0) {
        setTranslationResult("❌ ไม่พบข้อความในจุดที่เลือก");
        return;
      }

      const personaAuditedBubbles =
        pronounMatrixRef.current && pronounMatrixRef.current.length > 0
          ? (parsed.bubbles as TranslatedBubble[]).map(
              (b) => auditBubbleWithPersona(b, pronounMatrixRef.current).bubble,
            )
          : (parsed.bubbles as TranslatedBubble[]);

      const newBubbles = personaAuditedBubbles.map((b: TranslatedBubble) => {
        if (!b.box || b.box.length !== 4) return b;
        const cropYminPx = (b.box[0] / 1000) * cropBox.h;
        const cropXminPx = (b.box[1] / 1000) * cropBox.w;
        const cropYmaxPx = (b.box[2] / 1000) * cropBox.h;
        const cropXmaxPx = (b.box[3] / 1000) * cropBox.w;
        return {
          ...b,
          box: [
            ((cropBox.y + cropYminPx) / fullHeight) * 1000,
            ((cropBox.x + cropXminPx) / fullWidth) * 1000,
            ((cropBox.y + cropYmaxPx) / fullHeight) * 1000,
            ((cropBox.x + cropXmaxPx) / fullWidth) * 1000
          ],
          isManual: true
        };
      });

      const coloredNewBubbles = await enrichBubblesWithColorProfiles(
        newBubbles,
        pages[currentPage],
      );
      if (!await sizeNewTranslatedBubbles(coloredNewBubbles, pages[currentPage])) return;
      const updatedBubbles = [...activeBubbles, ...coloredNewBubbles];
      bubbleCacheRef.current.set(pages[currentPage], updatedBubbles);
      pageTargetCacheRef.current.set(pageUrl, jobTargetIdentity);
      markPageDirty(pages[currentPage]);

      if (activePageRef.current === pages[currentPage]) {
        setActiveBubbles(updatedBubbles);
        applyTranslationOverlay({
          bubbles: updatedBubbles,
          viewMode,
          currentPage,
          setTranslationResult,
          onComplete: (dataUrl) => {
            translatedImageCacheRef.current.set(pages[currentPage], dataUrl);
            markPageDirty(pages[currentPage], false);
            setTranslatedImages(new Map(translatedImageCacheRef.current));
          },
          textStyleRef,
          pageKeyOverride: pages[currentPage],
          onBubblesMutated: () => markPageDirty(pages[currentPage]),
          targetLanguage: targetLang,
          reviewApiKeyProvider,
        });
        setTranslationResult("✅ แปลเฉพาะจุดสำเร็จ!");
      }
      completedPagesRef.current.add(pages[currentPage]);

    } catch (error: unknown) {
      setTranslationResult("❌ Error: " + (error instanceof Error ? error.message : String(error)));
    } finally {
      setIsTranslating(false);
      setTimeout(() => setTranslationResult(null), 4000);
    }
  };

  const renderAndCacheTranslation = useCallback(
    async (
      bubbles: TranslatedBubble[],
      backgroundUrl: string,
      pageUrl: string,
      pageIndex: number,
      targetIdentity = pageTargetCacheRef.current.get(pageUrl),
      signal?: AbortSignal,
    ): Promise<void> => {
      if (targetIdentity) pageTargetCacheRef.current.set(pageUrl, targetIdentity);
      const startRevision = getPageRevision(pageUrl);
      const startStyle = JSON.stringify(textStyleRef.current);
      const bubbleRenderSnapshot = (list: TranslatedBubble[]) =>
        JSON.stringify(
          list.map((b) => [
            b.t,
            b.translated,
            b.original_text,
            b.deleted,
            b.rotation,
            b.isItalic ?? b.italic,
            b.layoutAdjustment?.rotation,
            b.layoutAdjustment?.isItalic,
            b.styleProfile?.bwContrastMode,
            b.styleProfile?.fill,
            b.styleProfile?.outline,
          ]),
        );
      const startText = bubbleRenderSnapshot(bubbles);
      const renderTarget = targetIdentity?.policyVersion === LANGUAGE_POLICY_VERSION ? targetIdentity.targetId : undefined;
      const offscreenContainer = document.createElement("div");
      offscreenContainer.dataset.translationOffscreen = pageUrl;
      offscreenContainer.style.cssText =
        "position:fixed;left:-100000px;top:0;pointer-events:none;";
      const image = document.createElement("img");
      image.src = backgroundUrl;
      offscreenContainer.appendChild(image);
      document.body.appendChild(offscreenContainer);

      try {
        await new Promise<void>((resolve, reject) => {
          let settled = false;
          const cleanup = () => clearTimeout(watchdog);
          const rejectOnce = (error: unknown) => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(error);
          };
          const complete = (dataUrl: string) => {
            if (settled) return;
            settled = true;
            cleanup();
            if (!pagesRef.current.includes(pageUrl) || getPageRevision(pageUrl) !== startRevision ||
              signal?.aborted ||
              JSON.stringify(textStyleRef.current) !== startStyle ||
              bubbleRenderSnapshot(bubbles) !== startText) {
              resolve();return;
            }
            bubbleCacheRef.current.set(pageUrl, bubbles);
            if (targetIdentity) pageTargetCacheRef.current.set(pageUrl, targetIdentity);
            translatedImageCacheRef.current.set(pageUrl, dataUrl);
            renderedOutputEvidenceRef.current.set(pageUrl,{url:dataUrl,backgroundUrl,signature:renderedSignature(pageUrl,bubbles,backgroundUrl)});
            markPageDirty(pageUrl, false);
            setTranslatedImages(new Map(translatedImageCacheRef.current));
            setCacheRevision((revision) => revision + 1);
            resolve();
          };
          const watchdog = setTimeout(
            () => rejectOnce(new Error("สร้างภาพคำแปลไม่สำเร็จ")),
            30_000,
          );
          void Promise.resolve()
            .then(() =>
              applyTranslationOverlay({
                bubbles,
                viewMode: "offscreen",
                currentPage: pageIndex,
                setTranslationResult: () => {},
                onComplete: complete,
                textStyleRef,
                containerOverride: offscreenContainer,
                pageKeyOverride: pageUrl,
                targetLanguage: renderTarget,
                reviewApiKeyProvider,
              }),
            )
            .catch(rejectOnce);
        });
      } finally {
        image.onload = null;
        image.onerror = null;
        offscreenContainer.querySelectorAll(".tl-overlay,.tl-canvas").forEach((el) => {
          const cleanup = (el as unknown as { _cleanupListeners?: () => void })._cleanupListeners;
          if (typeof cleanup === "function") cleanup();
        });
        offscreenContainer.querySelectorAll("canvas").forEach((c) => {
          c.width = 0;
          c.height = 0;
        });
        offscreenContainer.remove();
      }

      suppressedOverlayPagesRef.current.delete(pageUrl);
      if (activePageRef.current === pageUrl) {
        setActiveBubbles(bubbles);
        void applyTranslationOverlay({
          bubbles,
          viewMode,
          currentPage: pageIndex,
          setTranslationResult,
          textStyleRef,
          pageKeyOverride: pageUrl,
          onBubblesMutated: () => markPageDirty(pageUrl),
          targetLanguage: renderTarget,
          reviewApiKeyProvider,
        });
      }
    },
    [viewMode, markPageDirty,getPageRevision,renderedSignature],
  );

async function readBlobAsDataUrl(blob: Blob): Promise<string> {
  if (typeof blob.arrayBuffer === "function") {
    const buffer = await blob.arrayBuffer();
    const mimeType = blob.type && blob.type.startsWith("image/") ? blob.type : "image/jpeg";
    if (typeof Buffer !== "undefined") {
      return `data:${mimeType};base64,${Buffer.from(buffer).toString("base64")}`;
    }
    const bytes = new Uint8Array(buffer);
    let binary = "";
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return `data:${mimeType};base64,${btoa(binary)}`;
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("อ่านรูปภาพคลีนไม่สำเร็จ"));
    reader.readAsDataURL(blob);
  });
}

async function readBlobAsBase64(blob: Blob): Promise<string> {
  const dataUrl = await readBlobAsDataUrl(blob);
  const commaIndex = dataUrl.indexOf(",");
  return commaIndex !== -1 ? dataUrl.slice(commaIndex + 1) : dataUrl;
}

async function compressImageForTranslation(
  blob: Blob,
): Promise<{ base64: string; mimeType: string }> {
  // If already WebP, read directly without recompression
  if (blob.type === "image/webp") {
    const base64 = await readBlobAsBase64(blob);
    return { base64, mimeType: "image/webp" };
  }

  // JSDOM in test environment does not implement canvas.toBlob or image loading
  if (typeof navigator !== "undefined" && navigator.userAgent.includes("jsdom")) {
    const base64 = await readBlobAsBase64(blob);
    const mimeType = blob.type && blob.type.startsWith("image/") ? blob.type : "image/jpeg";
    return { base64, mimeType };
  }

  // Compress to WebP (0.85 quality) using canvas to reduce payload by 50-70% (WP-4.5)
  if (typeof document !== "undefined") {
    try {
      const img = new Image();
      const objectUrl = URL.createObjectURL(blob);
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("Image decode failed for translation compression"));
        img.src = objectUrl;
      });
      URL.revokeObjectURL(objectUrl);

      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext("2d");
      if (ctx && typeof canvas.toBlob === "function") {
        ctx.drawImage(img, 0, 0);
        const webpBlob = await new Promise<Blob | null>((resolve) => {
          const timeout = setTimeout(() => resolve(null), 1000);
          try {
            canvas.toBlob((b) => {
              clearTimeout(timeout);
              resolve(b);
            }, "image/webp", 0.85);
          } catch {
            clearTimeout(timeout);
            resolve(null);
          }
        });
        canvas.width = 0;
        canvas.height = 0;
        if (webpBlob && webpBlob.type === "image/webp" && webpBlob.size > 0) {
          const base64 = await readBlobAsBase64(webpBlob);
          return { base64, mimeType: "image/webp" };
        }
      }
    } catch {
      // Fall through to raw blob if canvas or WebP encoding fails
    }
  }

  const base64 = await readBlobAsBase64(blob);
  const mimeType = blob.type && blob.type.startsWith("image/") ? blob.type : "image/jpeg";
  return { base64, mimeType };
}

  const cacheBackgroundOnly = useCallback(
    async (backgroundUrl: string, pageUrl: string, targetIdentity?: PageTargetIdentity): Promise<void> => {
      const response = await fetch(backgroundUrl);
      if (!response.ok) {
        throw new Error(`ไม่สามารถโหลดรูปภาพคลีนได้ (HTTP ${response.status})`);
      }
      const blob = await response.blob();
      const dataUrl = await readBlobAsDataUrl(blob);

      translatedImageCacheRef.current.set(pageUrl, dataUrl);
      bubbleCacheRef.current.set(pageUrl, []);
      if (targetIdentity) pageTargetCacheRef.current.set(pageUrl, targetIdentity);
      completedPagesRef.current.add(pageUrl);
      suppressedOverlayPagesRef.current.delete(pageUrl);
      markPageDirty(pageUrl, false);
      setTranslatedImages(new Map(translatedImageCacheRef.current));
      setCacheRevision((revision) => revision + 1);
      if (activePageRef.current === pageUrl) {
        setActiveBubbles([]);
        setTranslationResult("ไม่พบประโยคที่ต้องแปล");
        setShowTranslate(false);
      }
    },
    [markPageDirty],
  );

  const buildPreviousPagesContext = useCallback((): string | undefined => {
    return undefined;
  }, []);

  // eslint-disable-next-line react-hooks/exhaustive-deps -- Intentional: performTranslation stays unmemoized so every call reads live refs/state across the translation ladder; the dependent useCallback re-creating on each render is accepted. Do not wrap it in useCallback without re-testing the full ladder.
  const performTranslation = async (
    preparedPage: PreparedTranslationPage,
    pageUrl: string,
    pageIndex: number,
    forceNsfwBypass: boolean = false,
    isAutoRetry: boolean = false,
    signal?: AbortSignal,
    requestedTarget = targetLangRef.current,
    skipFullPagePrePass: boolean = false,
  ): Promise<boolean> => {
    const jobTargetIdentity = createPageTargetIdentity(requestedTarget);
    if (!jobTargetIdentity) throw new Error("กรุณาเลือกภาษาปลายทางที่รองรับพร้อมรูปแบบอักษร");
    // The optimistic preview is fire-and-forget: its render guard refuses to
    // write once the run is aborted or the page is gone, and the finally below
    // is the single place that deletes residue when the run settles without a
    // final render. A revision invalidation is not residue —
    // invalidatePageTranslation already deletes the caches itself.
    let discardOptimisticResidue = false;
    clearPageTranslationFailure(pageUrl);
    if (!forceNsfwBypass) {
      lastCropOutcomeRef.current = undefined;
    }
    try {
      const targetLang = jobTargetIdentity.targetId;
      const priorContext = collectPreviousPagesContext(
        pagesRef.current,
        pageIndex,
        (url) => bubbleCacheRef.current.get(url),
      );
      const { backgroundUrl, textScope } = preparedPage;
      if (preparedPage.sourceFingerprint) preparedSourceFingerprintsRef.current.set(pageUrl,preparedPage.sourceFingerprint);
      const recognitionUrl = preparedPage.recognitionUrl;
      const resImg = await fetch(recognitionUrl, signal ? { signal } : undefined);
      if (!resImg.ok) throw new Error(`ไม่สามารถโหลดรูปภาพได้ (HTTP ${resImg.status})`);
      const blob = await resImg.blob();
      const { base64, mimeType: actualMimeType } = await compressImageForTranslation(blob);

      // Set once the final bubbles are cached, so a failed checker can offer a
      // retry that only re-runs the review instead of re-translating the page.
      let rerunReview: (() => Promise<void>) | null = null;
      const reportReviewFailure = (failure: ReviewFailure) => {
        if (activePageRef.current !== pageUrl) return;
        const chunkNote = failure.chunkCount > 1
          ? ` · ชิ้นที่ ${failure.chunkIndex}/${failure.chunkCount}`
          : "";
        void showSupplementFailureToast({
          id: "quality-review",
          title: failure.scope === "repair" ? "ซ่อมคำแปลที่ปนภาษาอื่นไม่สำเร็จ" : "ตรวจคำแปลไม่สำเร็จ",
          detail: `${failure.message}${chunkNote} · ใช้ผลแปลปกติ`,
          // Resolved lazily: the retry is installed only after the page renders.
          onRetry: () => {
            if (rerunReview) {
              void rerunReview();
              return;
            }
            setTranslationResult("⚠️ ยังไม่มีผลแปลให้ตรวจซ้ำ กรุณาแปลหน้านี้ใหม่");
          },
        });
      };
      const reviewPage = async (bubbles: TranslatedBubble[]) => {
        if (activePageRef.current === pageUrl && bubbles.some(b => !b.isManual && !b.deleted)) {
          setTranslationResult("กำลังตรวจความหมายและสำนวนคำแปล…");
        }
        return reviewTranslatedBubbles(bubbles,{targetLang,apiKey:userApiKey,modelPreference,
          allowPreview:allowPreviewModels,glossary:glossaryRef.current,signal,
          sourceRevision:getPageSourceRevision(pageUrl),repairContamination:true,
          onFailure:reportReviewFailure});
      };
      const unresolvedScriptWarning = (bubbles: TranslatedBubble[]) => {
        const points = bubbles.flatMap((bubble,index) => {
          if (bubble.deleted) return [];
          const foreign = inspectTargetText(bubble.t || bubble.translated || "", targetLang).offendingCharacters;
          return foreign.length ? [`#${index+1}: ${formatOffendingCharacters(foreign)}`] : [];
        });
        return points.length ? `⚠️ ยังมีตัวอักษรภาษาอื่นปน ${points.length} จุด (${points.slice(0,5).join(" · ")}) เปิดแก้ไขข้อความเพื่อเทียบต้นฉบับ` : null;
      };

      const recoverDetectedOmissions = async (initial: TranslatedBubble[]) => {
        const manual = getManualBubblesForPage(pageUrl);
        initial = excludeDeletedTranslations(initial, manual);
        const seed = [...initial, ...manual];
        const missingTargets = findMissingTranslationRegions(seed, textScope);
        if (missingTargets.length === 0) return {bubbles:initial,missing:[] as number[][]};
        // recoverMissingTranslations caps the work at six targets; mirror the cap
        // so the progress label never promises more points than it will visit.
        const totalTargets = Math.min(missingTargets.length, 6);
        let targetIndex = 0;
        let original: HTMLImageElement | undefined;
        const reportRecovery = (message: string) => {
          if (activePageRef.current === pageUrl) setTranslationResult(message);
        };
        const isTestRuntime =
          typeof process !== "undefined" && process.env?.NODE_ENV === "test";
        const recovered = await recoverMissingTranslations(seed, textScope, async target => {
          targetIndex += 1;
          const label = `จุด ${Math.min(targetIndex, totalTargets)}/${totalTargets}`;
          const startedAt = Date.now();
          const elapsed = () => formatElapsedClock(Date.now() - startedAt);
          original ??= await waitForImageReady(recognitionUrl);
          const width = original.naturalWidth;
          const height = original.naturalHeight;
          if (!(width > 0 && height > 0)) throw new Error("Cannot load original image for missing translation recovery.");
          const paddingX = Math.max(4, (target[3]-target[1])*width/1000*.125);
          const paddingY = Math.max(4, (target[2]-target[0])*height/1000*.125);
          const sx = Math.max(0, Math.round(target[1]*width/1000-paddingX));
          const sy = Math.max(0, Math.round(target[0]*height/1000-paddingY));
          const ex = Math.min(width, Math.round(target[3]*width/1000+paddingX));
          const ey = Math.min(height, Math.round(target[2]*height/1000+paddingY));
          const crop = document.createElement("canvas");
          crop.width = ex-sx; crop.height = ey-sy;
          const context = crop.getContext("2d");
          if (!context) throw new Error("Canvas unavailable for missing translation recovery.");
          context.drawImage(original, sx, sy, crop.width, crop.height, 0, 0, crop.width, crop.height);
          context.fillStyle = "white";
          for (const protectedBox of textScope?.excluded ?? []) {
            context.fillRect(protectedBox[1]*width/1000-sx, protectedBox[0]*height/1000-sy,
              (protectedBox[3]-protectedBox[1])*width/1000, (protectedBox[2]-protectedBox[0])*height/1000);
          }
          const cropW = crop.width;
          const cropH = crop.height;
          let cropBase64 = "";
          try {
            // JPEG 0.95 keeps the crop visually lossless for the retry prompt
            // while cutting the upload payload ~60% vs PNG.
            cropBase64 = await canvasToBase64Async(crop, "image/jpeg", 0.95);
          } finally {
            crop.width = 0;
            crop.height = 0;
          }
          // A single model call can sit for two minutes. Tick the elapsed clock
          // so the pill never looks frozen, and switch to the "still waiting"
          // wording at 15 s — long before the server's 120 s timeout.
          let isWaitingOnRetry = false;
          const slowTimer = isTestRuntime
            ? null
            : setInterval(() => {
                if (isWaitingOnRetry) return;
                const waitedMs = Date.now() - startedAt;
                reportRecovery(waitedMs >= RECOVERY_SLOW_NOTICE_MS
                  ? `⏳ โมเดลยังไม่ตอบ — กำลังลองใหม่… (${label} · ${formatElapsedClock(waitedMs)} · กดยกเลิกได้)`
                  : `กำลังตรวจและเติมคำแปลที่ตกหล่น… (${label} · ${formatElapsedClock(waitedMs)})`);
              }, 1_000);
          let lastError: unknown = new Error("Missing translation recovery failed.");
          try {
            for (let attempt = 1; attempt <= RECOVERY_MAX_ATTEMPTS; attempt++) {
              reportRecovery(`กำลังตรวจและเติมคำแปลที่ตกหล่น… (${label}${
                attempt > 1 ? ` · ลองครั้งที่ ${attempt}/${RECOVERY_MAX_ATTEMPTS}` : ""
              } · ${elapsed()})`);
              try {
                const response = await fetch("/api/translate", {
                  method:"POST", headers:{"Content-Type":"application/json"}, signal,
                  // isRetry: the full-page pass already missed this region, so the
                  // crop gets the high-precision retry prompt and model rotation.
                  body:JSON.stringify({imageBase64:cropBase64,mimeType:"image/jpeg",
                    targetLang,sourceLang,modelPreference,apiKey:userApiKey,allowPreview:allowPreviewModels,glossary:glossaryRef.current,pronounMatrix:pronounMatrixRef.current,isRetry:true,policy:{sfx:sfxModeRef.current},context:priorContext || undefined}),
                });
                const data = await readTranslationResponse<{text:string}>(response);
                const parsed = parseLLMJSON(data.text) as {bubbles?:TranslatedBubble[]} | null;
                if (!Array.isArray(parsed?.bubbles)) throw new Error("Missing translation recovery response malformed.");
                const candidates = normalizeTargetTranslationPayload(parsed!, targetLang).bubbles ?? [];
                return candidates.filter(b=>b.box?.length===4 && b.box.every(Number.isFinite)).map(b=>({...b,box:[
                  Math.round((sy+b.box![0]*cropH/1000)/height*1000),
                  Math.round((sx+b.box![1]*cropW/1000)/width*1000),
                  Math.round((sy+b.box![2]*cropH/1000)/height*1000),
                  Math.round((sx+b.box![3]*cropW/1000)/width*1000),
                ]}));
              } catch (error) {
                lastError = error;
                if (signal?.aborted || isUserCancelledError(error)) throw error;
                // Only retry failures the transport layer marks as transient.
                const delay = getTranslationRetryDelay(error, attempt - 1);
                if (attempt >= RECOVERY_MAX_ATTEMPTS || delay === null) throw error;
                reportRecovery(`⚠️ เติมคำแปลไม่สำเร็จ (${label}) — กำลังลองใหม่ครั้งที่ ${attempt + 1}/${RECOVERY_MAX_ATTEMPTS} · ${elapsed()}`);
                isWaitingOnRetry = true;
                await waitForRetry(Math.min(delay, 8_000), signal);
                isWaitingOnRetry = false;
              }
            }
            throw lastError;
          } finally {
            if (slowTimer) clearInterval(slowTimer);
          }
        }, signal);
        return {...recovered,bubbles:recovered.bubbles.filter(b=>!manual.includes(b))};
      };

      /**
       * The checker runs after the page is already rendered, so a failure must
       * not force a full re-translation. This retry re-runs only the review on
       * the cached bubbles and re-renders the overlay.
       */
      const installReviewRetry = () => {
        rerunReview = async () => {
          const cached = bubbleCacheRef.current.get(pageUrl);
          if (!cached || activePageRef.current !== pageUrl) return;
          try {
            setTranslationResult("กำลังตรวจคำแปลใหม่…");
            const reviewed = await reviewPage(cached);
            const styled = preserveManualStyleProfiles(reviewed, cached);
            await renderAndCacheTranslation(
              styled,
              backgroundUrl,
              pageUrl,
              pageIndex,
              jobTargetIdentity,
            );
            bubbleCacheRef.current.set(pageUrl, styled);
            markPageDirty(pageUrl, true);
            setTranslationResult(styled.some(needsQualityReview)
              ? "⚠️ ตรวจใหม่แล้ว แต่ยังมีคำแปลที่ต้องตรวจ"
              : "✅ ตรวจคำแปลใหม่แล้ว");
          } catch (error) {
            if (isUserCancelledError(error)) {
              setTranslationResult("⏹ ยกเลิกการตรวจคำแปลแล้ว");
              return;
            }
            setTranslationResult(
              `❌ ตรวจคำแปลใหม่ไม่สำเร็จ: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        };
      };

      if (preparedPage.isLongStrip || nsfwBypassMode || forceNsfwBypass) {
        let allBubbles: TranslatedBubble[] = [];
        let successCount = 0;
        let validPayloadCount = 0;
        let fullPageUsed = false;
        // Token saver: one full-page attempt first if not already escalated via skipFullPagePrePass.
        // Only when it comes back empty (soft refusal / recognition miss) do we pay the slicing cost.
        if (!skipFullPagePrePass) {
          try {
            if (activePageRef.current === pageUrl) {
              setTranslationResult("กำลังแปลทั้งหน้าก่อน (ประหยัดโทเคน) — จะซอยเฉพาะเมื่อโมเดลปฏิเสธ…");
            }
            const fullRes = await fetch("/api/translate", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                imageBase64: base64,
                mimeType: actualMimeType,
                targetLang,
                sourceLang,
                modelPreference,
                apiKey: userApiKey,
                allowPreview: allowPreviewModels, glossary: glossaryRef.current, pronounMatrix: pronounMatrixRef.current,
                policy: { sfx: sfxModeRef.current },
                context: priorContext || undefined,
              }),
              signal,
            });
            const fullData = await readTranslationResponse<{ text: string }>(fullRes);
            const fullParsed = (fullData.text ? parseLLMJSON(fullData.text) : null) as
              | { bubbles?: TranslatedBubble[] }
              | null;
            const fullBubbles = fullParsed && Array.isArray(fullParsed.bubbles)
              ? normalizeTargetTranslationPayload(fullParsed, targetLang).bubbles ?? []
              : [];
            if (fullBubbles.length > 0) {
              allBubbles = fullBubbles.filter((b) => b.box?.length === 4 && b.box.every(Number.isFinite));
              successCount = 1;
              validPayloadCount = 1;
              fullPageUsed = true;
            }
          } catch (err: unknown) {
            console.warn("Full-page pre-pass failed; falling back to NSFW slicing:", err);
            if (isUserCancelledError(err)) throw err;
          }
        }
        if (!fullPageUsed) {
        const imgEl = await waitForImageReady(recognitionUrl);
        const isLongStrip = isWebtoonStrip(imgEl.naturalWidth, imgEl.naturalHeight);

        if (isLongStrip) {
          const chunkPlan = planWebtoonChunking(imgEl.naturalWidth, imgEl.naturalHeight);
          const chunkSlices: { chunk: (typeof chunkPlan.chunks)[number]; base64: string }[] = [];

          for (const chunk of chunkPlan.chunks) {
            const canvas = document.createElement("canvas");
            canvas.width = chunk.width;
            canvas.height = chunk.height;
            const ctx = canvas.getContext("2d");
            if (!ctx) {
              throw new Error("Canvas 2D context is unavailable for Webtoon chunk slicing");
            }
            ctx.drawImage(imgEl, 0, chunk.sourceY, chunk.width, chunk.height, 0, 0, chunk.width, chunk.height);
            const chunkBase64 = await canvasToBase64Async(canvas, "image/jpeg", 0.95);
            canvas.width = 0;
            canvas.height = 0;
            chunkSlices.push({ chunk, base64: chunkBase64 });
          }

          setTranslationResult(`กำลังแปลเว็บตูนขนาดยาวทั้งหมด ${chunkSlices.length} ชิ้นส่วนพร้อมกัน...`);
          const chunkResults = await Promise.all(
            chunkSlices.map(async ({ chunk, base64: chunkBase64 }) => {
              try {
                const res = await fetch("/api/translate", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    imageBase64: chunkBase64,
                    mimeType: "image/jpeg",
                    targetLang,
                    sourceLang,
                    modelPreference,
                    apiKey: userApiKey,
                    allowPreview: allowPreviewModels,
                    glossary: glossaryRef.current,
                    pronounMatrix: pronounMatrixRef.current,
                    policy: { sfx: sfxModeRef.current },
                    context: priorContext || undefined,
                  }),
                  signal,
                });
                const data = await readTranslationResponse<{ text: string }>(res);

                let parsed = parseLLMJSON(data.text) as
                  | { bubbles?: TranslatedBubble[] }
                  | null;
                if (!parsed || !Array.isArray(parsed.bubbles)) {
                  throw new Error("Translation response malformed: bubbles array missing.");
                }
                parsed = normalizeTargetTranslationPayload(parsed, targetLang);
                const sliceBubbles =
                  pronounMatrixRef.current && pronounMatrixRef.current.length > 0 && Array.isArray(parsed.bubbles)
                    ? parsed.bubbles.map((b) => auditBubbleWithPersona(b, pronounMatrixRef.current).bubble)
                    : (parsed.bubbles ?? []);
                return { ok: true as const, chunk, sliceBubbles };
              } catch (err: unknown) {
                console.warn(`Webtoon chunk ${chunk.index} failed:`, err);
                return { ok: false as const, err };
              }
            }),
          );

          const rawGlobalBubbles: GlobalBubbleRecord[] = [];
          for (const result of chunkResults) {
            if (!result.ok) {
              const err = result.err;
              if (isUserCancelledError(err)) throw err;
              if (getTranslationRetryDelay(err) !== null) {
                throw err;
              }
              continue;
            }
            const { chunk, sliceBubbles } = result;
            for (const b of sliceBubbles) {
              const validBox: [number, number, number, number] =
                b.box && b.box.length === 4
                  ? [b.box[0], b.box[1], b.box[2], b.box[3]]
                  : [0, 0, 1000, 1000];
              const remapped = remapChunkBubbleToGlobal(
                { ...b, box: validBox, chunkIndex: chunk.index },
                chunk,
                imgEl.naturalWidth,
                imgEl.naturalHeight,
              );
              rawGlobalBubbles.push(remapped);
            }
            validPayloadCount++;
            successCount++;
          }

          if (validPayloadCount === 0) {
            throw new Error("Translation failed: no valid webtoon chunk responses.");
          }

          const dedupedGlobal = deduplicateGlobalBubbles(rawGlobalBubbles);
          for (const b of dedupedGlobal) {
            allBubbles.push(b as TranslatedBubble);
          }
        } else {
          // Adaptive Slicing (Ladder Plan Phase 3):
          // Begins with 2 horizontal slices (Level 1). Subdivides only slices that
          // encounter SAFETY_BLOCKED, errors, or empty bubbles down to Level 2 (columns).
          setTranslationResult("กำลังเริ่มแปลด้วย Adaptive Slicing...");
          const sliceTranslator: SliceTranslator = async (slice) => {
            const canvas = document.createElement("canvas");
            canvas.width = slice.sWidth;
            canvas.height = slice.sHeight;
            const ctx = canvas.getContext("2d");
            if (!ctx) {
              throw new Error("Canvas 2D context is unavailable for adaptive slicing");
            }
            ctx.drawImage(imgEl, slice.sx, slice.sy, slice.sWidth, slice.sHeight, 0, 0, slice.sWidth, slice.sHeight);
            const sliceBase64 = await canvasToBase64Async(canvas, "image/jpeg", 0.95);
            canvas.width = 0;
            canvas.height = 0;

            try {
              const res = await fetch("/api/translate", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  imageBase64: sliceBase64,
                  mimeType: "image/jpeg",
                  targetLang,
                  sourceLang,
                  modelPreference,
                  apiKey: userApiKey,
                  allowPreview: allowPreviewModels,
                  glossary: glossaryRef.current,
                  pronounMatrix: pronounMatrixRef.current,
                  policy: { sfx: sfxModeRef.current },
                  context: priorContext || undefined,
                }),
                signal,
              });
              const data = await readTranslationResponse<{ text: string }>(res);

              let parsed = parseLLMJSON(data.text) as
                | { bubbles?: TranslatedBubble[] }
                | null;
              if (!parsed || !Array.isArray(parsed.bubbles)) {
                throw new Error("Translation response malformed: bubbles array missing.");
              }
              parsed = normalizeTargetTranslationPayload(parsed, targetLang);
              const sliceBubbles =
                pronounMatrixRef.current && pronounMatrixRef.current.length > 0 && Array.isArray(parsed.bubbles)
                  ? parsed.bubbles.map((b) => auditBubbleWithPersona(b, pronounMatrixRef.current).bubble)
                  : (parsed.bubbles ?? []);

              validPayloadCount++;
              successCount++;
              return {
                ok: true,
                bubbles: sliceBubbles,
                isBlockedOrEmpty: sliceBubbles.length === 0,
              };
            } catch (err: unknown) {
              if (isUserCancelledError(err)) throw err;
              if (getTranslationRetryDelay(err) !== null) {
                throw err;
              }
              console.warn(`Adaptive slice ${slice.id} failed:`, err);
              return {
                ok: false,
                bubbles: [],
                isBlockedOrEmpty: true,
                error: err,
              };
            }
          };

          const adaptiveResult = await runAdaptiveSlicing({
            pageWidth: imgEl.naturalWidth || 1000,
            pageHeight: imgEl.naturalHeight || 1600,
            translator: sliceTranslator,
            onSliceStart: (slice, totalSoFar) => {
              setTranslationResult(`กำลังแปลชิ้นส่วน Adaptive Slicing (${slice.id}, รวม ${totalSoFar} ชิ้น)...`);
            },
          });

          if (adaptiveResult.successfulSlices.length === 0 && adaptiveResult.bubbles.length === 0) {
            throw new TranslationRequestError(
              "Translation failed: no valid NSFW slice responses.",
              400,
              "SAFETY_BLOCKED",
            );
          }

          for (const b of adaptiveResult.bubbles) {
            allBubbles.push(b);
          }
        }
        }

        allBubbles = applySfxPolicyToBubbles(
          deduplicateOverlappingTranslations(deduplicateBubbleSFX(allBubbles, 3)),
        ).filter(b =>
          withinTranslationScope(b.box, textScope) || outsideProtectedAreas(b.box, textScope));
        const completeness = await recoverDetectedOmissions(allBubbles);
        console.info("[Translation Coverage]", {page:pageIndex+1, detected:textScope?.allowed.length ?? null,
          retained:allBubbles.length, recovered:completeness.bubbles.length-allBubbles.length, missing:completeness.missing.length});

        const outcome = resolveTranslationOutcome(
          completeness.bubbles,
          getManualBubblesForPage(pageUrl),
        );
        if (outcome.kind === "clean-only") {
          await cacheBackgroundOnly(backgroundUrl, pageUrl, jobTargetIdentity);
          if (completeness.missing.length > 0 && activePageRef.current === pageUrl) {
            setTranslationResult(`⚠️ ยังขาดคำแปล ${completeness.missing.length} จุด กรุณาตรวจหน้านี้ก่อนส่งออก`);
          }
          return true;
        }

        const reviewedBubbles = await reviewPage(outcome.bubbles);
        const styledBubbles = preserveManualStyleProfiles(
          reviewedBubbles,
          bubbleCacheRef.current.get(pageUrl) ?? [],
        );
        const coloredBubbles = await enrichBubblesWithColorProfiles(
          styledBubbles,
          recognitionUrl,
        );
        if (!await sizeNewTranslatedBubbles(coloredBubbles.filter(bubble => !bubble.isManual), pageUrl, signal)) return false;
        await renderAndCacheTranslation(
          coloredBubbles,
          backgroundUrl,
          pageUrl,
          pageIndex,
          jobTargetIdentity,
        );
        bubbleCacheRef.current.set(pageUrl, coloredBubbles);
        installReviewRetry();
        autoLearnCandidates(coloredBubbles);
        pageTargetCacheRef.current.set(pageUrl, jobTargetIdentity);
        completedPagesRef.current.add(pageUrl);
        markPageDirty(pageUrl, false);
        void runResidueCleanup(pageUrl, coloredBubbles);

        if (activePageRef.current === pageUrl) {
          const scriptWarning = unresolvedScriptWarning(coloredBubbles);
          setTranslationResult(scriptWarning ?? (completeness.missing.length > 0
            ? `⚠️ ยังขาดคำแปล ${completeness.missing.length} จุด กรุณาตรวจหน้านี้ก่อนส่งออก`
            : coloredBubbles.some(needsQualityReview)
              ? "⚠️ แปลสำเร็จ แต่มีคำแปลที่ต้องตรวจ เปิดแก้ไขข้อความเพื่อเทียบต้นฉบับและดูคำแนะนำ"
              : `✅ แปลสำเร็จ!${fullPageUsed ? " (ทั้งหน้า — ไม่ต้องซอย)" : ` (ได้ ${successCount}/6 ส่วน)`}`));
          setShowTranslate(false);
        }
        return true;
      }

      let res: Response;
      if (
        activePageRef.current === pageUrl &&
        modelPreference.engine === "auto"
      ) {
        setTranslationResult("กำลังแปลด้วย Auto · จะสลับโมเดลที่พร้อมใช้เมื่อจำเป็น…");
      } else if (
        activePageRef.current === pageUrl &&
        modelPreference.engine === "local"
      ) {
        setTranslationResult(
          `กำลังแปลด้วยโมเดลโลคอล ${modelPreference.model || "Ollama"} บนเครื่องของคุณ (อาจใช้เวลา 30-90 วินาที)…`,
        );
      }
      const reportModelSwitch = (event: { model: string; fallbackCount: number }) => {
        if (activePageRef.current === pageUrl) {
          setTranslationResult(`กำลังแปลด้วย Auto · สลับไป ${event.model} (fallback ${event.fallbackCount} ครั้ง)…`);
        }
      };
      const wantsProgress = modelPreference.engine === "auto";
      // Ladder Phase 2: one crop-pack request (low-res page thumbnail as
      // context + one tight crop per pre-detected text region from the
      // cleaning pipeline). Tried when the whole-page attempt is
      // safety-blocked on every model, before escalating to slicing.
      // Returns a response payload shaped like a normal translation
      // response (boxes already remapped to page coordinates), or null
      // when the rung is not viable for this page.
      const attemptBubbleCropPack = async (): Promise<{
        text: string;
        meta?: TranslationObservabilityMeta;
      } | null> => {
        try {
          const cleaningResult =
            cleaningResultsByPageRef.current?.get(pageUrl) ??
            (pagesRef.current?.[pageIndex]
              ? cleaningResultsByPageRef.current?.get(pagesRef.current[pageIndex])
              : undefined);
          const regions = cleaningResult?.regions ?? [];
          if (regions.length === 0) {
            logWarn(
              "translate",
              `แปลหน้า ${pageIndex + 1}: ข้าม Bubble Crop Pack (ไม่มี text regions ในผลคลีน)`,
              {
                page: pageIndex + 1,
                pageUrl,
                reason: "crop:skipped-no-regions",
              },
            );
            lastCropOutcomeRef.current = "crop:skipped-no-regions";
            return null;
          }
          const imgEl = await waitForImageReady(preparedPage.recognitionUrl, 2000);
          const pageW = imgEl.naturalWidth;
          const pageH = imgEl.naturalHeight;
          if (!pageW || !pageH) {
            logWarn(
              "translate",
              `แปลหน้า ${pageIndex + 1}: ข้าม Bubble Crop Pack (ขนาดภาพไม่ถูกต้อง)`,
              {
                page: pageIndex + 1,
                pageUrl,
                reason: "crop:skipped-no-plan",
              },
            );
            lastCropOutcomeRef.current = "crop:skipped-no-plan";
            return null;
          }
          // Region rects live in cleaning-source pixel space; rescale to
          // the recognition image if its dimensions differ.
          const scaleX = cleaningResult?.width ? pageW / cleaningResult.width : 1;
          const scaleY = cleaningResult?.height ? pageH / cleaningResult.height : 1;
          const rects = regions.map((r) => ({
            x: r.rect.x * scaleX,
            y: r.rect.y * scaleY,
            width: r.rect.width * scaleX,
            height: r.rect.height * scaleY,
          }));
          const plan = planBubbleCrops(rects, pageW, pageH);
          if (!plan) {
            logWarn(
              "translate",
              `แปลหน้า ${pageIndex + 1}: ข้าม Bubble Crop Pack (planBubbleCrops คืนค่า null)`,
              {
                page: pageIndex + 1,
                pageUrl,
                reason: "crop:skipped-no-plan",
                regionsCount: regions.length,
              },
            );
            lastCropOutcomeRef.current = "crop:skipped-no-plan";
            return null;
          }
          const renderCrop = (
            rect: { x: number; y: number; width: number; height: number },
            maxDim?: number,
          ): string => {
            const scale = maxDim
              ? Math.min(1, maxDim / Math.max(rect.width, rect.height))
              : 1;
            const canvas = document.createElement("canvas");
            canvas.width = Math.max(1, Math.round(rect.width * scale));
            canvas.height = Math.max(1, Math.round(rect.height * scale));
            const ctx = canvas.getContext("2d");
            if (!ctx) throw new Error("Canvas 2D context is unavailable for crop pack");
            ctx.drawImage(
              imgEl,
              rect.x,
              rect.y,
              rect.width,
              rect.height,
              0,
              0,
              canvas.width,
              canvas.height,
            );
            const data = canvas.toDataURL("image/jpeg", 0.9).split(",")[1];
            canvas.width = 0;
            canvas.height = 0;
            return data;
          };
          const crops = plan.crops.map((c) => ({ base64: renderCrop(c.rect) }));

          const executeCropRequest = async (omitContextThumbnail: boolean) => {
            const thumbnailBase64 = omitContextThumbnail
              ? undefined
              : renderCrop({ x: 0, y: 0, width: pageW, height: pageH }, 640);
            const cropRes = await fetch("/api/translate", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                ...(wantsProgress ? { Accept: "application/x-ndjson" } : {}),
              },
              body: JSON.stringify({
                imageBase64: thumbnailBase64,
                mimeType: "image/jpeg",
                targetLang,
                sourceLang,
                modelPreference,
                apiKey: userApiKey,
                allowPreview: allowPreviewModels,
                glossary: glossaryRef.current,
                pronounMatrix: pronounMatrixRef.current,
                policy: { sfx: sfxModeRef.current },
                context: priorContext || undefined,
                cropPack: { crops, omitContextThumbnail },
              }),
              signal,
            });
            return await readTranslationResponse<{
              text: string;
              meta?: TranslationObservabilityMeta;
            }>(cropRes, wantsProgress ? reportModelSwitch : undefined);
          };

          let cropData: { text: string; meta?: TranslationObservabilityMeta } | null = null;
          let omittedContext = false;
          try {
            cropData = await executeCropRequest(false);
          } catch (firstErr) {
            const isSafety =
              (firstErr instanceof TranslationRequestError && firstErr.code === "SAFETY_BLOCKED") ||
              classifyTranslationError(firstErr).code === "SAFETY_BLOCKED";
            if (isSafety) {
              logWarn(
                "translate",
                `แปลหน้า ${pageIndex + 1}: Crop Pack ติดคัดกรอง (SAFETY_BLOCKED) มีแนวโน้มเกิดจากภาพบริบททั้งหน้า — กำลังลองใหม่แบบตัด context thumbnail ออก...`,
                { page: pageIndex + 1, pageUrl },
              );
              try {
                cropData = await executeCropRequest(true);
                omittedContext = true;
              } catch (secondErr) {
                const classified = classifyTranslationError(secondErr);
                const code =
                  (secondErr instanceof TranslationRequestError &&
                  secondErr.code &&
                  secondErr.code !== "bad_request"
                    ? secondErr.code
                    : classified.code) || "UNKNOWN";
                const outcome = `crop:request-failed:${code}`;
                logWarn("translate", `แปลหน้า ${pageIndex + 1}: Crop Pack ล้มเหลว (${outcome})`, {
                  page: pageIndex + 1,
                  pageUrl,
                  reason: outcome,
                  error: secondErr instanceof Error ? secondErr.message : String(secondErr),
                });
                lastCropOutcomeRef.current = outcome;
                return null;
              }
            } else {
              const classified = classifyTranslationError(firstErr);
              const code =
                (firstErr instanceof TranslationRequestError &&
                firstErr.code &&
                firstErr.code !== "bad_request"
                  ? firstErr.code
                  : classified.code) || "UNKNOWN";
              const outcome = `crop:request-failed:${code}`;
              logWarn("translate", `แปลหน้า ${pageIndex + 1}: Crop Pack ล้มเหลว (${outcome})`, {
                page: pageIndex + 1,
                pageUrl,
                reason: outcome,
                error: firstErr instanceof Error ? firstErr.message : String(firstErr),
              });
              lastCropOutcomeRef.current = outcome;
              return null;
            }
          }

          if (!cropData) return null;
          const cropParsed = (cropData.text ? parseLLMJSON(cropData.text) : cropData) as
            | { bubbles?: unknown[] }
            | null;
          if (!cropParsed || !Array.isArray(cropParsed.bubbles)) {
            const outcome = "crop:invalid-response";
            logWarn("translate", `แปลหน้า ${pageIndex + 1}: Crop Pack ตอบกลับไม่ถูกต้อง (${outcome})`, {
              page: pageIndex + 1,
              pageUrl,
              reason: outcome,
            });
            lastCropOutcomeRef.current = outcome;
            return null;
          }
          const remapped: Record<string, unknown>[] = [];
          for (const raw of cropParsed.bubbles) {
            if (!raw || typeof raw !== "object") continue;
            const bubble = raw as Record<string, unknown>;
            const cropIndex = typeof bubble.crop === "number" ? bubble.crop : NaN;
            const item = plan.crops.find((c) => c.index === cropIndex);
            if (!item || !Array.isArray(bubble.box) || bubble.box.length !== 4) continue;
            const rest: Record<string, unknown> = { ...bubble };
            delete rest.crop;
            remapped.push({
              ...rest,
              box: remapCropBubbleBox(
                bubble.box as number[],
                item.rect,
                pageW,
                pageH,
              ),
            });
          }
          if (remapped.length === 0) {
            const outcome = "crop:invalid-response";
            logWarn("translate", `แปลหน้า ${pageIndex + 1}: Crop Pack ไม่มีบับเบิลที่ remap ได้ (${outcome})`, {
              page: pageIndex + 1,
              pageUrl,
              reason: outcome,
            });
            lastCropOutcomeRef.current = outcome;
            return null;
          }
          logInfo(
            "translate",
            `แปลหน้า ${pageIndex + 1}: กู้คืนสำเร็จด้วย Bubble Crop Pack (crop:recovered)`,
            {
              page: pageIndex + 1,
              pageUrl,
              reason: "crop:recovered",
              bubbleCount: remapped.length,
              omittedContext,
            },
          );
          lastCropOutcomeRef.current = "crop:recovered";
          return {
            text: JSON.stringify({ bubbles: remapped }),
            meta: cropData.meta,
          };
        } catch (unhandledErr) {
          const outcome = "crop:invalid-response";
          logWarn("translate", `แปลหน้า ${pageIndex + 1}: Crop Pack ขัดข้อง (${outcome})`, {
            page: pageIndex + 1,
            pageUrl,
            reason: outcome,
            error: unhandledErr instanceof Error ? unhandledErr.message : String(unhandledErr),
          });
          lastCropOutcomeRef.current = outcome;
          return null;
        }
      };
      try {
        res = await fetch("/api/translate", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(wantsProgress ? { Accept: "application/x-ndjson" } : {}),
          },
          body: JSON.stringify({
            imageBase64: base64,
            mimeType: actualMimeType,
            targetLang,
            sourceLang,
            modelPreference,
            apiKey: userApiKey,
            allowPreview: allowPreviewModels, glossary: glossaryRef.current, pronounMatrix: pronounMatrixRef.current,
            policy: { sfx: sfxModeRef.current },
            context: priorContext || undefined,
          }),
          signal,
        });
      } catch (err) {
        if (isUserCancelledError(err)) throw err;
        // Network-level failure ("Failed to fetch"): transient, retryable.
        throw new TranslationRequestError(
          "Network error: ลองใหม่อีกครั้ง",
          0,
          "NETWORK",
          true,
        );
      }

      let data: { text: string; meta?: TranslationObservabilityMeta } = { text: "" };
      try {
        data = await readTranslationResponse<{
          text: string;
          meta?: TranslationObservabilityMeta;
        }>(res, wantsProgress ? reportModelSwitch : undefined);
      } catch (err: unknown) {
        if (!forceNsfwBypass && !nsfwBypassMode) {
          const isSafety =
            (err instanceof TranslationRequestError && err.code === "SAFETY_BLOCKED") ||
            classifyTranslationError(err).code === "SAFETY_BLOCKED";
          if (isSafety) {
            // Ladder Phase 2 sits between the model hop (server-side) and
            // adaptive slicing: try one crop-pack request first.
            const cropData = await attemptBubbleCropPack();
            if (cropData) {
              console.log(
                `[Auto-Ladder] Page ${pageIndex + 1} safety-blocked on whole-page attempt. Recovered via bubble crop pack.`,
              );
              if (activePageRef.current === pageUrl) {
                setTranslationResult(
                  "🛡️ ติดระบบคัดกรองเนื้อหา — แปลสำเร็จด้วยชุดภาพตัดบับเบิล (Crop Pack)...",
                );
              }
              data = cropData;
            } else {
              console.log(
                `[Auto-Ladder] Page ${pageIndex + 1} safety-blocked on whole-page attempt. Escalating to Adaptive Slicing...`
              );
              if (activePageRef.current === pageUrl) {
                setTranslationResult(
                  "🛡️ ติดระบบคัดกรองเนื้อหา — กำลังไต่บันไดไป Adaptive Slicing อัตโนมัติ...",
                );
              }
              return await performTranslation(
                preparedPage,
                pageUrl,
                pageIndex,
                true, // forceNsfwBypass = true
                isAutoRetry,
                signal,
                requestedTarget,
                true, // skipFullPagePrePass = true
              );
            }
          } else {
            throw err;
          }
        } else {
          throw err;
        }
      }
      let responseMeta = data.meta;
      let parsed = (data.text ? parseLLMJSON(data.text) : data) as
        | ({ bubbles?: unknown[] } & Record<string, unknown>)
        | null;
      // Gemini sometimes returns a valid JSON object that omits "bubbles"
      // (e.g. an explanatory reply or an empty-scan response). Treat that as
      // "no text found" instead of a hard failure so the page can fall
      // through to clean-only / auto-retry handling below.
      if (!parsed || typeof parsed !== "object") {
        throw new Error("Translation response malformed: invalid JSON.");
      }
      if (!Array.isArray(parsed.bubbles)) {
        parsed = { ...parsed, bubbles: [] as TranslatedBubble[] };
      }
      const typedParsed = parsed as { bubbles?: TranslatedBubble[] } & Record<string, unknown>;
      const normalized = normalizeTargetTranslationPayload(typedParsed, targetLang);
      let pageBubbles: TranslatedBubble[] = normalized.bubbles ?? [];
      // Foreign-script leakage is repaired per point by the single bounded
      // repair round inside reviewPage below. A whole-image retry here would
      // stack a second automatic correction pass on top of point repair, so
      // only the genuinely distinct 0-bubble recognition failure retries the
      // enhanced image.
      if (
        pageBubbles.length === 0
        && !isAutoRetry
        && !nsfwBypassMode
        && !forceNsfwBypass
      ) {
        console.log(`[Auto-Retry] 0 bubbles found for page ${pageIndex + 1}. Retrying with enhanced single image...`);
        if (activePageRef.current === pageUrl) {
          setTranslationResult(
            "⏳ ไม่พบข้อความ! กำลังปรับความคมชัดภาพและ Auto-Retry...",
          );
        }

        const imgEl = await waitForImageReady(recognitionUrl);
        const canvas = document.createElement("canvas");
        canvas.width = imgEl.naturalWidth;
        canvas.height = imgEl.naturalHeight;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          throw new Error("Translation failed: enhanced image canvas unavailable.");
        }
        ctx.filter = "contrast(1.35) brightness(1.05)";
        ctx.drawImage(imgEl, 0, 0);
        let enhancedBase64 = "";
        let enhancedMime = "image/jpeg";
        if (typeof navigator === "undefined" || !navigator.userAgent.includes("jsdom")) {
          const enhancedBlob = await new Promise<Blob | null>((resolve) => {
            const timeout = setTimeout(() => resolve(null), 500);
            try {
              canvas.toBlob((b) => {
                clearTimeout(timeout);
                resolve(b);
              }, "image/webp", 0.85);
            } catch {
              clearTimeout(timeout);
              resolve(null);
            }
          });
          if (enhancedBlob && enhancedBlob.type === "image/webp" && enhancedBlob.size > 0) {
            enhancedBase64 = await readBlobAsBase64(enhancedBlob);
            enhancedMime = "image/webp";
          }
        }
        if (!enhancedBase64) {
          enhancedBase64 = await canvasToBase64Async(canvas, "image/jpeg", 0.95);
          enhancedMime = "image/jpeg";
        }
        canvas.width = 0;
        canvas.height = 0;
        if (!enhancedBase64) {
          throw new Error("Translation failed: enhanced image encoding failed.");
        }

        const retryRes = await fetch("/api/translate", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(wantsProgress ? { Accept: "application/x-ndjson" } : {}),
          },
          body: JSON.stringify({
            imageBase64: enhancedBase64,
            mimeType: enhancedMime,
            targetLang,
            sourceLang,
            modelPreference,
            apiKey: userApiKey,
            allowPreview: allowPreviewModels, isRetry: true, glossary: glossaryRef.current, pronounMatrix: pronounMatrixRef.current,
            policy: { sfx: sfxModeRef.current },
            context: priorContext || undefined,
          }),
          signal,
        });
        const retryData =
          await readTranslationResponse<{
            text: string;
            meta?: TranslationObservabilityMeta;
          }>(retryRes, wantsProgress ? reportModelSwitch : undefined);
        responseMeta = retryData.meta;
        const retryParsed = (retryData.text
          ? parseLLMJSON(retryData.text)
          : retryData) as { bubbles?: unknown[] } | null;
        if (!retryParsed || !Array.isArray(retryParsed.bubbles)) {
          throw new Error("Translation retry response malformed: bubbles array missing.");
        }
        const retryNormalized = normalizeTargetTranslationPayload(
          retryParsed as { bubbles?: unknown[] } & Record<string, unknown>,
          targetLang,
        );
        const retryBubbles: TranslatedBubble[] =
          (retryNormalized as { bubbles?: TranslatedBubble[] }).bubbles ?? [];
        // The retry replaced the first response only when the first pass had
        // nothing to keep (0 bubbles); contamination is handled per point by
        // the bounded repair round, not by swapping whole-image passes.
        if (pageBubbles.length === 0) {
          parsed = retryNormalized;
          pageBubbles = retryBubbles;
        }
      }

      if (pronounMatrixRef.current && pronounMatrixRef.current.length > 0) {
        pageBubbles = pageBubbles.map((bubble) => {
          return auditBubbleWithPersona(bubble, pronounMatrixRef.current).bubble;
        });
      }

      const dedupedBubbles = deduplicateOverlappingTranslations(deduplicateBubbleSFX(pageBubbles, 3));
      const withPolicy = applySfxPolicyToBubbles(dedupedBubbles);
      const filteredParsed = withPolicy.filter(
        (b) => isSfxBubble(b) || withinTranslationScope(b.box, textScope) ||
          outsideProtectedAreas(b.box, textScope),
      );

      // Fast optimistic render: display the primary translated bubbles on the canvas
      // immediately (~3.5s) so the user never sees a bare English page while omission
      // checks or style enrichments finish.
      const initialOutcome = resolveTranslationOutcome(
        filteredParsed,
        getManualBubblesForPage(pageUrl),
      );
      if (initialOutcome.kind !== "clean-only" && initialOutcome.bubbles.length > 0) {
        // Preserve manual style overrides from the previous generation — the
        // optimistic cache write would otherwise clobber them before the final
        // render's own preservation runs.
        const previousCached = bubbleCacheRef.current.get(pageUrl) ?? [];
        const optimisticPreserved = preserveManualStyleProfiles(
          initialOutcome.bubbles,
          previousCached,
        );
        discardOptimisticResidue = true;
        void renderAndCacheTranslation(
          optimisticPreserved,
          backgroundUrl,
          pageUrl,
          pageIndex,
          jobTargetIdentity,
          signal,
        )
          .catch(() => {
            // Non-blocking optimistic preview: final renderAndCacheTranslation handles full delivery
          });
      }

      const completeness = await recoverDetectedOmissions(filteredParsed);
      console.info("[Translation Coverage]", {page:pageIndex+1, detected:textScope?.allowed.length ?? null,
        received:pageBubbles.length, retained:filteredParsed.length, recovered:completeness.bubbles.length-filteredParsed.length,
        missing:completeness.missing.length});

      const outcome = resolveTranslationOutcome(
        completeness.bubbles,
        getManualBubblesForPage(pageUrl),
      );
      if (outcome.kind === "clean-only") {
        // cacheBackgroundOnly owns this page's caches from here on.
        discardOptimisticResidue = false;
        await cacheBackgroundOnly(backgroundUrl, pageUrl, jobTargetIdentity);
        if (completeness.missing.length > 0 && activePageRef.current === pageUrl) {
          setTranslationResult(`⚠️ ยังขาดคำแปล ${completeness.missing.length} จุด กรุณาตรวจหน้านี้ก่อนส่งออก`);
        }
        return true;
      }

      const reviewedBubbles = await reviewPage(outcome.bubbles);
      const styledBubbles = preserveManualStyleProfiles(
        reviewedBubbles,
        bubbleCacheRef.current.get(pageUrl) ?? [],
      );
      const coloredBubbles = await enrichBubblesWithColorProfiles(
        styledBubbles,
        recognitionUrl,
      );
      if (!await sizeNewTranslatedBubbles(coloredBubbles.filter(bubble => !bubble.isManual), pageUrl, signal)) return false;
      await renderAndCacheTranslation(
        coloredBubbles,
        backgroundUrl,
        pageUrl,
        pageIndex,
        jobTargetIdentity,
      );
      discardOptimisticResidue = false;
      bubbleCacheRef.current.set(pageUrl, coloredBubbles);
      installReviewRetry();
        autoLearnCandidates(coloredBubbles);
      pageTargetCacheRef.current.set(pageUrl, jobTargetIdentity);
      completedPagesRef.current.add(pageUrl);
      markPageDirty(pageUrl, false);
      void runResidueCleanup(pageUrl, coloredBubbles);

      if (activePageRef.current === pageUrl) {
        const scriptWarning = unresolvedScriptWarning(coloredBubbles);
        if (scriptWarning) {
          setTranslationResult(scriptWarning);
        } else if (completeness.missing.length > 0) {
          setTranslationResult(`⚠️ ยังขาดคำแปล ${completeness.missing.length} จุด กรุณาตรวจหน้านี้ก่อนส่งออก`);
        } else if (coloredBubbles.some(needsQualityReview)) {
          setTranslationResult("⚠️ แปลสำเร็จ แต่มีคำแปลที่ต้องตรวจ เปิดแก้ไขข้อความเพื่อเทียบต้นฉบับและดูคำแนะนำ");
        } else if (responseMeta) {
          const elapsedSeconds = Math.max(0, responseMeta.elapsedMs / 1000).toFixed(1);
          const stepLabel = responseMeta.ladderStep || (forceNsfwBypass ? "slice" : "full");
          const tokensText = responseMeta.usageMetadata?.totalTokenCount
            ? ` · ${responseMeta.usageMetadata.totalTokenCount.toLocaleString()} tokens`
            : "";
          const fallbackText = responseMeta.fallbackCount > 0
            ? ` · fallback ${responseMeta.fallbackCount} ครั้ง`
            : "";
          setTranslationResult(
            `✅ แปลล่าสุด: ${stepLabel} · ${responseMeta.model}${tokensText} · ${elapsedSeconds} วิ${fallbackText}`,
          );
        } else {
          setTranslationResult("✅ แปลสำเร็จ! ข้อความถูกวาดทับลงบนภาพแล้ว");
        }
        setShowTranslate(false);
      }

      logInfo(
        "translate",
        `แปลหน้า ${pageIndex + 1} สำเร็จ (${responseMeta?.model || "unknown"}, ladder=${responseMeta?.ladderStep || (forceNsfwBypass ? "slice" : "full")}${responseMeta?.usageMetadata ? `, tokens=${responseMeta.usageMetadata.totalTokenCount}` : ""})`,
        {
          page: pageIndex + 1,
          model: responseMeta?.model,
          ladderStep: responseMeta?.ladderStep || (forceNsfwBypass ? "slice" : "full"),
          usageMetadata: responseMeta?.usageMetadata,
          elapsedMs: responseMeta?.elapsedMs,
        },
      );

      setPageTranslationSuccesses((prev) => ({
        ...prev,
        [pageUrl]: {
          status: "translated",
          model: responseMeta?.model,
          ladderStep:
            responseMeta?.ladderStep || (forceNsfwBypass ? "slice" : "full"),
          cropOutcome: lastCropOutcomeRef.current,
          totalTokens: responseMeta?.usageMetadata?.totalTokenCount,
          elapsedMs: responseMeta?.elapsedMs,
          at: Date.now(),
        },
      }));
      clearPageTranslationFailure(pageUrl);
    if (!forceNsfwBypass) {
      lastCropOutcomeRef.current = undefined;
    }
      return true;
    } catch (error: unknown) {
      // Only aborts this app initiated on purpose (user cancel, unmount,
      // quota stop, batch teardown) stay silent. A bare AbortError from
      // the request layer is an unexpected interruption: record it as a
      // page failure so the UI can show what happened (checklist P0-5).
      const silentAbort = isSilentAbortError(error, signal);
      if (!silentAbort) {
        const classified = classifyTranslationError(error);
        const failure: PageTranslationFailure = {
          status: "failed",
          code: classified.code,
          message:
            classified.description ||
            (error instanceof Error ? error.message : String(error)),
          // eslint-disable-next-line react-hooks/purity
          at: Date.now(),
          cropOutcome: lastCropOutcomeRef.current,
        };
        setPageTranslationFailures((prev) => ({
          ...prev,
          [pageUrl]: failure,
        }));
        setPageTranslationSuccesses((prev) => {
          if (!prev[pageUrl]) return prev;
          const next = { ...prev };
          delete next[pageUrl];
          return next;
        });
        logError(
          "translate",
          `แปลหน้า ${pageIndex + 1} ไม่สำเร็จ (${classified.code || "ERROR"}): ${failure.message}`,
          {
            page: pageIndex + 1,
            code: classified.code,
            cropOutcome: lastCropOutcomeRef.current,
          },
        );
      }
      if (
        activePageRef.current === pageUrl
        && !silentAbort
      ) {
        setTranslationResult("❌ Error: " + (error instanceof Error ? error.message : String(error)));
      }
      throw error; // Rethrow so the caller can handle 429
    } finally {
      if (discardOptimisticResidue) {
        bubbleCacheRef.current.delete(pageUrl);
        translatedImageCacheRef.current.delete(pageUrl);
        renderedOutputEvidenceRef.current.delete(pageUrl);
      }
    }
  };

  const clearVisibleTranslation = (pageUrl: string, pageIndex: number) => {
    suppressedOverlayPagesRef.current.add(pageUrl);
    if (activePageRef.current !== pageUrl) return;
    setActiveBubbles([]);
    // Applying an empty overlay also invalidates pending paints and detaches
    // their listeners. Cached bubbles remain available for manual edit recovery.
    void applyTranslationOverlay({
      bubbles: [],
      viewMode,
      currentPage: pageIndex,
      setTranslationResult,
      textStyleRef,
      pageKeyOverride: pageUrl,
      reviewApiKeyProvider,
    });
    const container = viewMode === "scroll"
      ? document.getElementById(`spage-${pageIndex}`)
      : document.getElementById("pageContainer");
    const chromeRoot = container?.parentElement?.querySelector("[data-overlay-chrome-layer]")
      ?? document.getElementById("overlayChromeLayer");
    chromeRoot?.querySelectorAll("[data-translation-chrome]").forEach((element) => element.remove());
  };

  const handleTranslate = async (): Promise<boolean> => {
    if (
      translationOperationLockRef.current ||
      isTranslating ||
      isTranslatingAll ||
      pages.length === 0
    ) return false;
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
        setTranslationResult("⏹ ยกเลิกการแปลแล้ว");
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
      setTranslationResult(`❌ Error: ${message}`);
      return false;
    } finally {
      suppressedOverlayPagesRef.current.delete(pageUrl);
      translationOperationLockRef.current = false;
      setWorkflowPhase(null);
      setIsTranslating(false);
      setTimeout(() => {
        setTranslationResult((prev) => (prev?.startsWith("❌ Error:") ? prev : null));
      }, 4000);
      setTimeout(() => {
        setTranslationResult(null);
      }, 15000);
    }
  };

  const lastTranslateAllSummaryRef = useRef<TranslateAllSummary | null>(null);

  const handleTranslateAll = async (
    targetIndices?: number[],
    options?: { forceNsfw?: boolean },
  ): Promise<void> => {
    if (
      translationOperationLockRef.current ||
      isTranslating ||
      isTranslatingAll
    ) return { cancelled: false, total: 0, succeeded: 0, failed: 0, failedPages: [] } as unknown as void;
      translationOperationLockRef.current = true;
      if (
        typeof window !== "undefined" &&
        typeof Notification !== "undefined" &&
        Notification.permission === "default"
      ) {
        try {
          Notification.requestPermission().catch(() => {});
        } catch {
          // Ignore permission prompt errors
        }
      }
      let recordBatchMetrics: ((cancelled: boolean) => void) | undefined;
      const batchController = new AbortController();
      try {
        setIsTranslatingAll(true);
        cancelTranslateAllRef.current = false;
        translationAbortRef.current = batchController;
        const signal = batchController.signal;
        const batchStartTime = Date.now();
        translationStopwatchRef.current = {
          batchStartedAt: batchStartTime,
          pageStartedAt: 0,
          pageExcludedMs: 0,
          pagePausedAt: null,
        };
        setBatchPerformanceMetrics(null);
        const failureOperationId = `batch-${++failureGroupSequenceRef.current}`;
        const failureGroupIdFor = (diagnostic: DiagnosticDetail) =>
          `${failureOperationId}:${diagnostic.code}`;
      const failures: BatchPageFailure[] = [];
      let completedSuccessfully = 0;
      const pageDurationsMs: number[] = [];
      let batchMetricsRecorded = false;
      recordBatchMetrics = (cancelled: boolean) => {
        if (batchMetricsRecorded) return;
        batchMetricsRecorded = true;
        const sorted = [...pageDurationsMs].sort((a, b) => a - b);
        const percentile = (fraction: number) =>
          sorted.length === 0
            ? undefined
            : sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)];
        setBatchPerformanceMetrics({
          recordedAt: Date.now(),
          wallClockMs: Math.max(0, Date.now() - batchStartTime),
          pageDurationsMs: [...pageDurationsMs],
          medianPageMs: percentile(0.5),
          p95PageMs: percentile(0.95),
          completedPages: pageDurationsMs.length,
          failedPages: failures.length,
          cancelled,
        });
        if (typeof localStorage !== "undefined") {
          try {
            localStorage.setItem(
              "superk:batch-performance-metrics",
              JSON.stringify({
                recordedAt: Date.now(),
                wallClockMs: Math.max(0, Date.now() - batchStartTime),
                pageDurationsMs: [...pageDurationsMs],
                medianPageMs: percentile(0.5),
                p95PageMs: percentile(0.95),
                completedPages: pageDurationsMs.length,
                failedPages: failures.length,
                cancelled,
              } satisfies BatchPerformanceMetrics),
            );
          } catch {
            // Metrics are diagnostic and must never affect translation.
          }
        }
      };
      let quotaFailureMessage: string | null = null;

      const isTargetedRetry = Array.isArray(targetIndices) && targetIndices.length > 0;
      const forceNsfwForBatch = options?.forceNsfw === true;
      const candidateIndices = isTargetedRetry
        ? targetIndices.filter((idx) => idx >= 0 && idx < pages.length)
        : pages.map((_, idx) => idx);
      // Snapshot the work set before starting. Already completed pages are not
      // part of this batch, so they cannot inflate the progress frontier.
      const indicesToProcess = isTargetedRetry
        ? candidateIndices
        : candidateIndices.filter((idx) => !completedPagesRef.current.has(pages[idx]));

      if (isTargetedRetry) {
        setBatchFailures((prev) =>
          prev.filter((f) => !targetIndices.includes(f.pageIndex)),
        );
      } else {
        setBatchFailures([]);
        setQuotaCooldownByGroup({});
      }

      const interruptibleDelay = async (ms: number) => {
        if (typeof process !== "undefined" && process.env.NODE_ENV === "test") {
          return;
        }
        const endTime = Date.now() + ms;
        while (Date.now() < endTime) {
          if (cancelTranslateAllRef.current) return;
          await new Promise((r) => setTimeout(r, Math.min(200, ms)));
        }
      };

      type PreparationOutcome =
        | { ok: true; value: PreparedTranslationPage }
        | { ok: false; error: unknown };
      const prepareSafely = async (
        pageIndex: number,
      ): Promise<PreparationOutcome> => {
        if (signal.aborted) return { ok: false, error: signal.reason };
        let attempt = 0;
        const maxAttempts = 3;
        while (attempt < maxAttempts) {
          attempt++;
          if (signal.aborted) return { ok: false, error: signal.reason };
          const outcome = await new Promise<PreparationOutcome>((resolve) => {
            const finish = (res: PreparationOutcome) => {
              signal.removeEventListener("abort", onAbort);
              resolve(res);
            };
            const onAbort = () => finish({ ok: false, error: signal.reason });
            signal.addEventListener("abort", onAbort, { once: true });
            try {
              clearVisibleTranslation(pages[pageIndex], pageIndex);
              preparePageForTranslation(pages[pageIndex], pageIndex, signal).then(
                (value) => finish({ ok: true, value }),
                (error) => finish({ ok: false, error }),
              );
            } catch (error) {
              finish({ ok: false, error });
            }
          });
          if (outcome.ok || signal.aborted) return outcome;
          const isServiceUnavailable =
            isCleaningClientError(outcome.error) &&
            (outcome.error.status === 0 || outcome.error.status === 502 || outcome.error.status === 503);
          if (isServiceUnavailable && attempt < maxAttempts && !signal.aborted) {
            await new Promise((r) => setTimeout(r, 1500));
            continue;
          }
          return outcome;
        }
        return { ok: false, error: new Error("Preparation attempts exhausted") };
      };
      // Continuous local cleaning is the default; retain the explicit opt-out.
      const legacyPerformanceMode =
        typeof window !== "undefined"
        && window.localStorage?.getItem("superk:legacy-performance-mode") === "1";
      const preparationQueue = new Map<number, Promise<PreparationOutcome>>();
      let producerStep = 1;
      let producerRunning = false;
      let producerPage: number | undefined;
      const cleaningProgress = () => producerPage !== undefined
        ? `กำลังคลีนหน้า ${producerPage + 1}/${pages.length} ล่วงหน้า`
        : preparationQueue.size > 0
          ? `เตรียมหน้าเสร็จแล้ว ${preparationQueue.size} หน้า ล่วงหน้า`
          : undefined;
      const publishCleaningProgress = () => {
        if (signal.aborted) return;
        setTranslateAllProgress((previous) => previous
          ? { ...previous, secondaryMessage: cleaningProgress() }
          : previous);
      };
      const pumpPreparationQueue = async () => {
        if (legacyPerformanceMode || producerRunning || signal.aborted) return;
        producerRunning = true;
        try {
          // WP-3.2 1-Step Prefetch Pipeline: ensure at most prefetchCap (default 1) page ahead is prepared
          // concurrently while current page is awaiting translation response.
          const maxAhead = Math.max(1, prefetchCapRef.current ?? 1);
          while (!signal.aborted && preparationQueue.size < maxAhead && producerStep < indicesToProcess.length) {
            const pageIndex = indicesToProcess[producerStep++];
            if (!isTargetedRetry && completedPagesRef.current.has(pages[pageIndex])) continue;
            producerPage = pageIndex;
            const pending = prepareSafely(pageIndex);
            preparationQueue.set(pageIndex, pending);
            publishCleaningProgress();
            await pending;
            if (signal.aborted) return;
            producerPage = undefined;
            publishCleaningProgress();
          }
        } finally {
          producerRunning = false;
        }
      };
      const batchReadyPages = new Set<string>();
      const batchProgressFrontier = () => {
        const firstUnready = indicesToProcess.findIndex(
          (candidate) => !batchReadyPages.has(pages[candidate]),
        );
        return firstUnready === -1 ? indicesToProcess.length : firstUnready + 1;
      };

      // Parallel page workers: each worker pulls the next index and runs the
      // full per-page flow (preparation gates + performTranslation + retries).
      // Concurrency stays small — the server round-robins its key pool, so
      // two workers restore throughput when Gemini latency spikes without
      // multiplying rate pressure.
      const PARALLEL_PAGES = Math.max(1, batchParallelPagesRef.current ?? parallelPages ?? 1);
      let nextCursor = 0;
      let quotaAborted = false;
      const busyPages = new Set<number>();
      const publishParallelProgress = (status: "cleaning" | "translating" | "waiting") => {
        if (signal.aborted) return;
        setTranslateAllProgress({
          current: Math.min(indicesToProcess.length, batchReadyPages.size + busyPages.size),
          total: indicesToProcess.length,
          status,
          message: busyPages.size > 0
            ? `กำลังแปล ${busyPages.size} หน้าพร้อมกัน · เสร็จ ${batchReadyPages.size}/${indicesToProcess.length}`
            : cleaningProgress() ?? `เตรียมหน้าถัดไป…`,
          startTime: batchStartTime,
          elapsedMs: Math.max(0, Date.now() - batchStartTime),
          pageElapsedMs: Math.max(0, Date.now() - batchStartTime),
          secondaryMessage: cleaningProgress(),
        });
      };

      const processOnePage = async (i: number): Promise<void> => {
        const pageUrl = pages[i];

        const pageStartedAt = Date.now();
        let excludedWaitMs = 0;

        busyPages.add(i);
        publishParallelProgress("cleaning");

        let preparedPage: PreparedTranslationPage;
        try {
          const preparation = await (preparationQueue.get(i) ?? prepareSafely(i));
          preparationQueue.delete(i);
          if (signal.aborted) return;
          void pumpPreparationQueue();
          if (!preparation.ok) throw preparation.error;
          preparedPage = preparation.value;
          const isApprovedByUser = userApprovedReviewPagesRef.current.has(pageUrl);
          if (preparedPage.awaitingReview && preparedPage.cleaningMode !== "all-text" && !isTargetedRetry && !isApprovedByUser && !autoProceedOnReview) {
            throw new CleaningClientError(
              422,
              "Page awaiting review after local cleaning verification.",
              "Review or explicitly retry this page before translation.",
            );
          }
          if (preparedPage.awaitingReview) {
            setReviewFlaggedPages((prev) => new Set(prev).add(pageUrl));
          }
        } catch (error) {
          busyPages.delete(i);
          if (signal.aborted || isUserCancelledError(error)) return;
          const isCleanerErr = isCleaningClientError(error);
          const explicitCleaningCode = isCleanerErr
            ? (error.status === 0 || error.status === 502 || error.status === 503 ||
              /timeout|sidecar|8765|เซิร์ฟเวอร์|unavailable/i.test(error.message))
                ? "LOCAL_SIDECAR_OFFLINE"
                : error.status >= 500
                  ? "LOCAL_CLEANER_FAILED"
                  : undefined
            : undefined;
          const diagnostic = classifyTranslationError(
            error,
            isCleanerErr ? error.status : undefined,
            explicitCleaningCode,
          );
          const failureItem: BatchPageFailure = {
            failureGroupId: failureGroupIdFor(diagnostic),
            pageIndex: i,
            pageUrl,
            stage: "cleaning",
            message: error instanceof Error ? error.message : "คลีนไม่สำเร็จ",
            diagnostic,
          };
          failures.push(failureItem);
          setBatchFailures((prev) => {
            const next = prev.filter((f) => f.pageIndex !== i);
            return [...next, failureItem];
          });
          return;
        }
        if (cancelTranslateAllRef.current) return;
        clearVisibleTranslation(pageUrl, i);

        publishParallelProgress("translating");

        let success = false;
        let retries = 0;
        const forceNsfw = forceNsfwForBatch;
        let lastTranslationError: unknown;
        const requestedTarget = targetLangRef.current;

        while (!success && retries < 2 && !cancelTranslateAllRef.current) {
          try {
            setTranslateAllProgress({
              current: batchProgressFrontier(),
              total: indicesToProcess.length,
              status: "translating",
              message: `กำลังแปลหน้า ${i + 1}/${pages.length}`,
              startTime: batchStartTime,
              elapsedMs: Math.max(0, Date.now() - batchStartTime),
              pageElapsedMs: Math.max(0, Date.now() - pageStartedAt - excludedWaitMs),
              secondaryMessage: cleaningProgress(),
            });
            if (nsfwBypassMode || forceNsfw) {
              setTranslationResult(
                `กำลังหั่นภาพเป็น 6 ส่วน (หน้า ${i + 1}) - รอบ ${retries + 1}/2`,
              );
            } else if (modelPreference.engine === "local") {
              setTranslationResult(
                `กำลังแปลหน้า ${i + 1}/${pages.length} ด้วยโมเดลโลคอล ${modelPreference.model || "Ollama"} (รอบ ${retries + 1}/2, อาจใช้เวลา 30-90 วินาที)...`,
              );
            } else {
              setTranslationResult(
                `กำลังประมวลผลด้วย AI (หน้า ${i + 1}) - รอบ ${retries + 1}/2`,
              );
            }

            success = await performTranslation(
              preparedPage,
              pageUrl,
              i,
              forceNsfw,
              false,
              signal,
              requestedTarget,
            );

            if (!success) throw new Error("Translation failed");
          } catch (err: unknown) {
            lastTranslationError = err;
            // User cancellation must not count as a page failure nor retry.
            if (isUserCancelledError(err)) break;
            const errMsg = err instanceof Error ? err.message : String(err);
            const isQuotaError =
              err instanceof TranslationRequestError &&
              (err.code === "GEMINI_QUOTA" || err.category === "quota");
            if (isQuotaError) {
              batchController.abort(TRANSLATION_ABORT_REASON.quota);
              const cooldownMs = err.retryAfterMs ?? DEFAULT_QUOTA_COOLDOWN_MS;
              const quotaGroupId = `${failureOperationId}:QUOTA_EXHAUSTED`;
              const nextExpiry = Date.now() + cooldownMs;
              setQuotaCooldownByGroup((previous) =>
                extendFailureGroupCooldown(previous, quotaGroupId, nextExpiry),
              );
              setTranslationResult("โควต้าเต็มชั่วคราว กรุณารอคูลดาวน์แล้วกดลองใหม่");
              break;
            }
            const canAutoRetry = shouldAutoRetryTranslation(err, retries);
            console.warn(
              `Error on page ${i + 1}, retry ${retries + 1}/2:`,
              errMsg,
            );

            if (!canAutoRetry) {
              const retryHint =
                err instanceof TranslationRequestError &&
                typeof err.retryAfterMs === "number"
                  ? ` · ลองใหม่ได้ในประมาณ ${Math.ceil(err.retryAfterMs / 1000)} วิ`
                  : "";
              const autoHint =
                modelPreference.engine !== "auto"
                  ? " · สามารถเปลี่ยนโมเดลเป็น Auto ได้"
                  : "";
              setTranslationResult(`แปลไม่สำเร็จ: ${errMsg}${retryHint}${autoHint}`);
              break;
            }

            const retryDelay = getTranslationRetryDelay(err, retries) ?? 2_000;
            const waitSec = Math.round(retryDelay / 1000);
            const waitStartedAt = Date.now();
            translationStopwatchRef.current.pagePausedAt = waitStartedAt;
            setTranslateAllProgress({
              current: batchProgressFrontier(),
              total: indicesToProcess.length,
              status: "waiting",
              message: err instanceof TranslationRequestError && err.code === "GEMINI_QUOTA"
                ? `รอโควต้า API (${waitSec} วิ)... หน้า ${i + 1}/${pages.length}`
                : `รอลองใหม่ (${waitSec} วิ)... หน้า ${i + 1}/${pages.length}`,
              startTime: batchStartTime,
              elapsedMs: Math.max(0, waitStartedAt - batchStartTime),
              pageElapsedMs: Math.max(0, waitStartedAt - pageStartedAt - excludedWaitMs),
            });
            if (
              err instanceof TranslationRequestError
              && err.code === "GEMINI_QUOTA"
            ) {
              setTranslationResult(
                `API Rate Limit! รอ ${waitSec} วิ... (รอบ ${retries + 1}/2)`,
              );
            } else {
              setTranslationResult(
                `เครือข่ายขัดข้อง รอ ${waitSec} วิเพื่อลองใหม่... (รอบ ${retries + 1}/2)`,
              );
            }
            await interruptibleDelay(retryDelay);
            const waitedMs = Date.now() - waitStartedAt;
            excludedWaitMs += waitedMs;
            translationStopwatchRef.current.pageExcludedMs = excludedWaitMs;
            translationStopwatchRef.current.pagePausedAt = null;
            retries++;
          }
        }

        if (
          !success
          && !isExplicitUserCancelError(lastTranslationError, signal)
          && !isIntentionalAbortInterruption(lastTranslationError, signal)
          && !cancelTranslateAllRef.current
        ) {
          const errMsg =
            lastTranslationError instanceof Error
              ? lastTranslationError.message
              : "แปลไม่สำเร็จ";
          const errStatus =
            lastTranslationError instanceof TranslationRequestError
              ? lastTranslationError.status
              : undefined;
          const errCode =
            lastTranslationError instanceof TranslationRequestError
              ? lastTranslationError.code
              : undefined;

          const diagnostic = classifyTranslationError(
            lastTranslationError,
            errStatus,
            errCode,
          );
          const failureItem: BatchPageFailure = {
            failureGroupId: failureGroupIdFor(diagnostic),
            pageIndex: i,
            pageUrl,
            stage: "translation",
            message: errMsg,
            diagnostic,
          };
          failures.push(failureItem);
          logError(
            "translate",
            `แปลหน้า ${i + 1}/${pages.length} ไม่สำเร็จ (ชุดงาน): ${errMsg}`,
            lastTranslationError instanceof Error
              ? { message: lastTranslationError.message, stack: lastTranslationError.stack, status: errStatus, code: errCode }
              : lastTranslationError,
            lastTranslationError instanceof Error ? lastTranslationError.stack : undefined,
          );
          setBatchFailures((prev) => {
            const next = prev.filter((f) => f.pageIndex !== i);
            return [...next, failureItem];
          });
        }

        if (success) {
          completedSuccessfully += 1;
          batchReadyPages.add(pageUrl);
          const durationMs = Math.max(0, Date.now() - pageStartedAt - excludedWaitMs);
          pageDurationsMs.push(durationMs);
          translationStopwatchRef.current.lastPageDurationMs = durationMs;
          translationStopwatchRef.current.pageStartedAt = 0;
          translationStopwatchRef.current.pageExcludedMs = 0;
          translationStopwatchRef.current.pagePausedAt = null;
        }

        if (
          lastTranslationError instanceof TranslationRequestError
          && lastTranslationError.code === "GEMINI_QUOTA"
        ) {
          quotaFailureMessage =
            "❌ โควต้า API เต็ม กรุณารอให้โควต้ารีเซ็ตแล้วลองใหม่";
          quotaAborted = true;
          return;
        }

        busyPages.delete(i);
      };

      const processWorker = async (): Promise<void> => {
        while (true) {
          if (cancelTranslateAllRef.current || signal.aborted || quotaAborted) return;
          const position = nextCursor;
          if (position >= indicesToProcess.length) return;
          nextCursor += 1;
          const i = indicesToProcess[position];
          try {
            await processOnePage(i);
          } finally {
            busyPages.delete(i);
          }
        }
      };

      await Promise.all(
        Array.from(
          { length: Math.min(PARALLEL_PAGES, Math.max(1, indicesToProcess.length)) },
          () => processWorker(),
        ),
      );

      const failedPages = failures.map(({ pageIndex }) => pageIndex + 1);
      if (cancelTranslateAllRef.current) {
        recordBatchMetrics(true);
        setTimeout(() => setTranslationResult(null), 1500);
        const summary: TranslateAllSummary = {
          cancelled: true,
          total: indicesToProcess.length,
          succeeded: completedSuccessfully,
          failed: failures.length,
          failedPages,
        };
        lastTranslateAllSummaryRef.current = summary;
        return summary as unknown as void;
      }

      const totalElapsedMs = Math.max(0, Date.now() - batchStartTime);
      const totalElapsedSeconds = totalElapsedMs / 1000;
      const totalElapsedLabel = totalElapsedSeconds < 60
        ? `${totalElapsedSeconds.toFixed(1)} วิ`
        : `${Math.floor(totalElapsedSeconds / 60)} นาที ${Math.floor(totalElapsedSeconds % 60)} วิ`;
      const finalResultBase =
        quotaFailureMessage
          ?? (failedPages.length === 0
            ? "✅ แปลเสร็จเรียบร้อยแล้ว"
            : `⚠️ แปลเสร็จ แต่หน้า ${failedPages.join(", ")} ต้องลองใหม่`);
      const finalResultText = `${finalResultBase} · ใช้เวลารวม ${totalElapsedLabel}`;
      setTranslationResult(finalResultText);
      recordBatchMetrics(false);
      sendDesktopNotification("SuperK — Manga Translator", finalResultText);
      setTimeout(() => setTranslationResult(null), 4000);
      const summary: TranslateAllSummary = {
        cancelled: false,
        total: indicesToProcess.length,
        succeeded: completedSuccessfully,
        failed: failures.length,
        failedPages,
      };
      lastTranslateAllSummaryRef.current = summary;
      return summary as unknown as void;
    } finally {
      batchController.abort(TRANSLATION_ABORT_REASON.batchComplete);
      suppressedOverlayPagesRef.current.clear();
      recordBatchMetrics?.(cancelTranslateAllRef.current);
      translationOperationLockRef.current = false;
      setIsTranslatingAll(false);
      setTranslateAllProgress(null);
    }
  };

  const handleTranslateAllRef = useRef(handleTranslateAll);
  useEffect(() => {
    handleTranslateAllRef.current = handleTranslateAll;
  });

  const prepareSafely = useCallback(async (
    pageIndex: number,
  ): Promise<
    | { ok: true; value: PreparedTranslationPage }
    | { ok: false; error: unknown }
  > => {
    try {
      return {
        ok: true,
        value: await preparePageForTranslation(pages[pageIndex], pageIndex),
      };
    } catch (error) {
      return { ok: false, error };
    }
  }, [pages, preparePageForTranslation]);

  const executeConcurrentRetry = useCallback(async (
    pageIndices: number[],
    failureGroupIdPrefix: string,
    options?: { forceNsfw?: boolean },
  ) => {
    for (const idx of pageIndices) {
      const pUrl = pages[idx];
      if (pUrl) userApprovedReviewPagesRef.current.add(pUrl);
      inFlightConcurrentPagesRef.current.add(idx);
    }
    setBatchFailures((prev) => prev.filter((f) => !pageIndices.includes(f.pageIndex)));

    const forceNsfw = options?.forceNsfw === true || nsfwBypassMode;
    for (const idx of pageIndices) {
      const pUrl = pages[idx];
      if (!pUrl) continue;
      const requestedTarget = targetLangRef.current;
      try {
        const preparation = await prepareSafely(idx);
        if (!preparation.ok) throw preparation.error;
        await performTranslation(
          preparation.value,
          pUrl,
          idx,
          forceNsfw,
          false,
          translationAbortRef.current?.signal,
          requestedTarget,
        );
      } catch (err: unknown) {
        if (
          !isExplicitUserCancelError(err, translationAbortRef.current?.signal)
          && !isIntentionalAbortInterruption(err, translationAbortRef.current?.signal)
        ) {
          const isCleanerErr = isCleaningClientError(err);
          const explicitCleaningCode = isCleanerErr
            ? (err.status === 0 || err.status === 502 || err.status === 503 ||
              /timeout|sidecar|8765|เซิร์ฟเวอร์|unavailable/i.test(err.message))
                ? "LOCAL_SIDECAR_OFFLINE"
                : err.status >= 500
                  ? "LOCAL_CLEANER_FAILED"
                  : undefined
            : undefined;
          const diag = classifyTranslationError(
            err,
            isCleanerErr ? err.status : undefined,
            explicitCleaningCode,
          );
          const failureItem: BatchPageFailure = {
            failureGroupId: `${failureGroupIdPrefix}:${diag.code}`,
            pageIndex: idx,
            pageUrl: pUrl,
            stage: "translation",
            message: err instanceof Error ? err.message : "แปลไม่สำเร็จ",
            diagnostic: diag,
          };
          setBatchFailures((prev) => [...prev.filter((f) => f.pageIndex !== idx), failureItem]);
        }
      } finally {
        inFlightConcurrentPagesRef.current.delete(idx);
      }
    }
  }, [pages, nsfwBypassMode, prepareSafely, performTranslation]);

  const retryFailedPages = useCallback(async (
    pageNumbers?: number[],
    options?: { forceNsfw?: boolean },
  ) => {
    if (batchFailures.length === 0) return;
    const selected = pageNumbers?.map((page) => page - 1);
    const failedIndices = (selected && selected.length > 0
      ? selected
      : batchFailures.map((f) => f.pageIndex)
    ).filter((index) =>
      batchFailures.some(
        (failure) => failure.pageIndex === index && pages[index] === failure.pageUrl,
      ),
    );
    if (failedIndices.length === 0) return;

    const activeQuotaFailure = batchFailures.find((failure) => {
      if (!failedIndices.includes(failure.pageIndex)) return false;
      if (failure.diagnostic?.code !== "QUOTA_EXHAUSTED") return false;
      return (quotaCooldownByGroup[failure.failureGroupId] ?? 0) > Date.now();
    });
    if (activeQuotaFailure) {
      const expiry = quotaCooldownByGroup[activeQuotaFailure.failureGroupId];
      setTranslationResult(
        `โควต้ายังอยู่ในคูลดาวน์อีก ${Math.ceil((expiry - Date.now()) / 1000)} วิ`,
      );
      return;
    }

    if (isTranslatingAll) {
      await executeConcurrentRetry(failedIndices, "retry", options);
      return;
    }
    await handleTranslateAllRef.current(failedIndices, options);
  }, [batchFailures, pages, quotaCooldownByGroup, isTranslatingAll, executeConcurrentRetry]);

  const retryFailureGroup = useCallback(async (
    failureGroupId: string,
    options?: { forceNsfw?: boolean },
  ) => {
    const groupFailures = batchFailures.filter(
      (failure) => failure.failureGroupId === failureGroupId,
    );
    if (groupFailures.length === 0) return;

    const cooldownUntil = quotaCooldownByGroup[failureGroupId] ?? 0;
    if (cooldownUntil > Date.now()) {
      setTranslationResult(
        `โควต้ายังอยู่ในคูลดาวน์อีก ${Math.ceil((cooldownUntil - Date.now()) / 1000)} วิ`,
      );
      return;
    }

    const pageIndices = groupFailures
      .filter((failure) => pages[failure.pageIndex] === failure.pageUrl)
      .map((failure) => failure.pageIndex);
    if (pageIndices.length === 0) return;

    setQuotaCooldownByGroup((previous) => {
      if (!(failureGroupId in previous)) return previous;
      const next = { ...previous };
      delete next[failureGroupId];
      return next;
    });
    if (isTranslatingAll) {
      await executeConcurrentRetry(pageIndices, failureGroupId.split(":")[0] || "retry", options);
      return;
    }
    await handleTranslateAllRef.current(pageIndices, options);
  }, [batchFailures, pages, quotaCooldownByGroup, isTranslatingAll, executeConcurrentRetry]);
  const cancelTranslateAll = () => {
    cancelTranslateAllRef.current = true;
    translationAbortRef.current?.abort(TRANSLATION_ABORT_REASON.userCancel);
    setTranslationResult("⏹ กำลังยกเลิก...");
  };

  // Unmount: stop in-flight translation and repair work immediately.
  useEffect(() => () => {
    translationAbortRef.current?.abort(TRANSLATION_ABORT_REASON.unmount);
    bookRepairAbortRef.current?.abort(TRANSLATION_ABORT_REASON.unmount);
  }, []);

  const invalidatePageTranslation = useCallback((pageUrl: string) => {
    bubbleCacheRef.current.delete(pageUrl);
    pageTargetCacheRef.current.delete(pageUrl);
    translatedImageCacheRef.current.delete(pageUrl);
    completedPagesRef.current.delete(pageUrl);
    const nextRev = (pageRevisionsRef.current.get(pageUrl) ?? 0) + 1;
    pageRevisionsRef.current.set(pageUrl, nextRev);
    setTranslatedImages(new Map(translatedImageCacheRef.current));
    setCacheRevision((revision) => revision + 1);
    if (activePageRef.current === pageUrl) setActiveBubbles([]);
    // The persisted blob for this page is orphaned — drop it immediately
    // (it gets re-put on the next save after a fresh translation).
    void deleteAsset(`translated_${encodeURIComponent(pageUrl)}`);
  }, []);

  // A manual cleaning retry replaces the clean image, but the bubble texts
  // and boxes still apply — re-render the translated image over the fresh
  // cleaning instead of dropping the translations entirely (a full
  // re-translate would cost the user real tokens for unchanged text).
  const refreshPageTranslation = useCallback(
    async (pageUrl: string, backgroundUrl?: string) => {
      let bubbles = bubbleCacheRef.current.get(pageUrl);
      if (
        (!bubbles || bubbles.length === 0) &&
        activePageRef.current === pageUrl &&
        activeBubbles.length > 0
      ) {
        bubbles = activeBubbles;
        bubbleCacheRef.current.set(pageUrl, bubbles);
      }
      if (!bubbles || bubbles.length === 0 || !bubbles.some((b) => !b.deleted)) {
        // Nothing to preserve — untranslated pages keep the drop behavior.
        invalidatePageTranslation(pageUrl);
        return;
      }
      const pageIndex = pagesRef.current.indexOf(pageUrl);
      try {
        await renderAndCacheTranslation(
          bubbles,
          backgroundUrl ?? pageUrl,
          pageUrl,
          pageIndex,
        );
      } catch {
        // Drop the stale render; exports re-render it from the bubbles
        // instead of shipping the outdated rendering.
        translatedImageCacheRef.current.delete(pageUrl);
        setTranslatedImages(new Map(translatedImageCacheRef.current));
        setCacheRevision((revision) => revision + 1);
        suppressedOverlayPagesRef.current.delete(pageUrl);
        if (activePageRef.current === pageUrl) {
          setActiveBubbles(bubbles);
          const renderTarget =
            getPageTargetLanguage(pageUrl) || targetLangRef.current || "th";
          void applyTranslationOverlay({
            bubbles,
            viewMode,
            currentPage: pageIndex >= 0 ? pageIndex : currentPageRef.current,
            setTranslationResult,
            textStyleRef,
            pageKeyOverride: pageUrl,
            onBubblesMutated: () => markPageDirty(pageUrl),
            targetLanguage: renderTarget,
            reviewApiKeyProvider,
          });
        }
      }
    },
    [
      activeBubbles,
      getPageTargetLanguage,
      invalidatePageTranslation,
      markPageDirty,
      renderAndCacheTranslation,
      viewMode,
    ],
  );

  // Whole-book inspection: per-page bubble stats for every translated page.
  // The script guard only protects pages translated after it landed — older
  // pages keep their contamination until they are re-translated, so the
  // review flow needs this report.
  const inspectTranslatedPages = useCallback(() => {
    const results: Array<{
      pageUrl: string;
      pageIndex: number;
      total: number;
      contaminated: number;
      invalidBoxes: number;
    }> = [];
    pagesRef.current.forEach((pageUrl, pageIndex) => {
      const bubbles = bubbleCacheRef.current.get(pageUrl);
      if (!bubbles || bubbles.length === 0) return;
      results.push({
        pageUrl,
        pageIndex,
        total: bubbles.length,
        contaminated: bubbles.filter(bubble=>!bubble.deleted && !bubble.hidden && inspectTargetText(bubble.t || bubble.translated || "",getPageTargetLanguage(pageUrl)).status === "blocked").length,
        invalidBoxes: bubbles.filter(
          (b) => (b as { isInvalidBox?: boolean }).isInvalidBox === true,
        ).length,
      });
    });
    return results;
  }, [getPageTargetLanguage]);

  const scanTranslatedPages = useCallback(() => {
    return inspectTranslatedPages()
      .filter((page) => page.contaminated > 0)
      .map(({ pageUrl, pageIndex, contaminated, total }) => ({
        pageUrl,
        pageIndex,
        contaminated,
        total,
      }));
  }, [inspectTranslatedPages]);

  // ── Legacy saved work (ticket: saved manual edits + book review) ──────────

  const pageHasTranslatedText = (bubbles: TranslatedBubble[] | undefined): boolean =>
    !!bubbles?.some((bubble) => !bubble.deleted && !!(bubble.t || bubble.translated || "").trim());

  // Old projects never recorded which target language their pages use. They
  // must be confirmed exactly once; pages that already carry a recorded target
  // keep their own identity.
  const inspectLegacyTargets = useCallback((): LegacyTargetPage[] => {
    const pending: LegacyTargetPage[] = [];
    pagesRef.current.forEach((pageUrl, pageIndex) => {
      if (pageTargetCacheRef.current.has(pageUrl)) return;
      if (!pageHasTranslatedText(bubbleCacheRef.current.get(pageUrl))) return;
      pending.push({ pageUrl, pageIndex });
    });
    return pending;
  }, []);

  const confirmLegacyTarget = useCallback((confirmedTarget?: string): number => {
    // Thai is the suggested first-use confirmation: the next-job selector defaults to Thai.
    const identity = createPageTargetIdentity(confirmedTarget ?? targetLangRef.current);
    if (!identity) return 0;
    let assigned = 0;
    for (const pageUrl of pagesRef.current) {
      if (pageTargetCacheRef.current.has(pageUrl)) continue;
      if (!pageHasTranslatedText(bubbleCacheRef.current.get(pageUrl))) continue;
      pageTargetCacheRef.current.set(pageUrl, identity);
      assigned++;
    }
    // Persist the labels through autosave; this is metadata only — no rewrites, no requests.
    if (assigned > 0) setCacheRevision((revision) => revision + 1);
    return assigned;
  }, []);

  // Local, request-free inspection of every active point. Absent review
  // metadata (legacy/manual points) cannot escape it, and detectable script
  // failures are reported even when a saved snapshot claims accepted/dismissed.
  const inspectReviewIssues = useCallback((): PageReviewIssues[] => {
    const reports: PageReviewIssues[] = [];
    pagesRef.current.forEach((pageUrl, pageIndex) => {
      const bubbles = bubbleCacheRef.current.get(pageUrl);
      if (!bubbles || bubbles.length === 0) return;
      const targetId = getPageTargetLanguage(pageUrl);
      const scriptIssues: ReviewIssuePoint[] = [];
      const unverified: ReviewIssuePoint[] = [];
      bubbles.forEach((bubble, index) => {
        if (bubble.deleted || bubble.hidden) return;
        const text = bubble.t || bubble.translated || "";
        if (!text.trim()) return;
        const source = typeof bubble.original_text === "string" ? bubble.original_text : "";
        const hasSource = !!source.trim();
        const pointId = String(index + 1);
        if (!targetId) {
          // Without a confirmed target no script check means anything yet.
          unverified.push({ index, pointId, kind: "unverified", hasSource, humanConfirmable: false, reason: "target-unconfirmed" });
          return;
        }
        const inspection = inspectTargetText(text, targetId);
        if (inspection.status === "blocked") {
          scriptIssues.push({
            index, pointId, kind: "script", hasSource, humanConfirmable: false,
            characters: formatOffendingCharacters(inspection.offendingCharacters), reason: inspection.reason,
          });
          return;
        }
        const review = bubble.translationReview;
        const sourceRevision = getPageSourceRevision(pageUrl);
        if (!sourceRevision || !review || !isReviewCurrent(bubble, targetId,sourceRevision) || !["ok", "accepted", "dismissed"].includes(review.status)) {
          unverified.push({
            index, pointId, kind: "unverified", hasSource, humanConfirmable: hasSource && !!sourceRevision,
            status: review?.status ?? "unavailable", reason: review?.reason,
            suggestion: review?.suggestion,
          });
        }
      });
      if (scriptIssues.length > 0 || unverified.length > 0) {
        reports.push({ pageUrl, pageIndex, pageTotal: bubbles.length, targetId, targetUnconfirmed: !targetId, scriptIssues, unverified });
      }
    });
    return reports;
  }, [getPageTargetLanguage,getPageSourceRevision]);

  // Explicit source-backed human confirmation for points whose script passes
  // but contextual AI verification is unavailable (or metadata is absent/stale).
  // Detectable script failures can never be confirmed, dismissed or accepted past.
  const confirmPointReview = useCallback((pageUrl: string, pointIndex: number, useSuggestion?: boolean): boolean => {
    const bubbles = bubbleCacheRef.current.get(pageUrl)
      ?? (activePageRef.current === pageUrl ? activeBubbles : undefined);
    const bubble = bubbles?.[pointIndex];
    if (!bubble || bubble.deleted) return false;
    const targetId = getPageTargetLanguage(pageUrl);
    if (!targetId) return false;
    const sourceRevision = getPageSourceRevision(pageUrl);
    if (!sourceRevision) return false;
    const suggested = useSuggestion ? bubble.translationReview?.suggestion?.trim() : undefined;
    const text = suggested || bubble.t || bubble.translated || "";
    const source = typeof bubble.original_text === "string" ? bubble.original_text : "";
    if (!source.trim()) return false;
    if (inspectTargetText(text, targetId).status === "blocked") return false;
    if (suggested) {
      bubble.t = suggested;
      bubble.translated = suggested;
      markPageDirty(pageUrl, true);
      const backgroundUrl = getCleanedPageUrlRef.current?.(pageUrl) || pageUrl;
      void renderAndCacheTranslation(
        bubbles,
        backgroundUrl,
        pageUrl,
        pagesRef.current.indexOf(pageUrl),
      ).catch(() => {});
    } else {
      // Review evidence changed: reset export confirmations but keep the render cache.
      markPageDirty(pageUrl, false);
    }
    bubble.translationReview = withReviewIdentity(
      { status: "accepted", sourceText: source, reviewedText: text, reason: suggested ? "แก้ไขตามคำแนะนำ AI แล้ว" : "ผู้ใช้ยืนยันกับต้นฉบับแล้ว" },
      targetId,
      sourceRevision,
    );
    setCacheRevision((revision) => revision + 1);
    return true;
  }, [activeBubbles, getPageTargetLanguage, getPageSourceRevision, markPageDirty, renderAndCacheTranslation]);

  // Undo/Redo payloads for the whole-book repair: exact pre-repair and
  // post-repair text plus review evidence per affected point only.
  interface RepairEntry { pageUrl: string; index: number; text: string; review?: TranslationReview }
  const applyRepairEntries = useCallback((entries: RepairEntry[]) => {
    const touchedPages = new Set<string>();
    for (const entry of entries) {
      const bubble = bubbleCacheRef.current.get(entry.pageUrl)?.[entry.index];
      if (!bubble) continue;
      bubble.t = entry.text;
      bubble.translated = entry.text;
      bubble.translationReview = entry.review ? { ...entry.review } : undefined;
      touchedPages.add(entry.pageUrl);
    }
    const activeUrl = activePageRef.current;
    for (const pageUrl of touchedPages) {
      markPageDirty(pageUrl);
      const backgroundUrl = getCleanedPageUrlRef.current?.(pageUrl) || pageUrl;
      void renderAndCacheTranslation(
        bubbleCacheRef.current.get(pageUrl) ?? [],
        backgroundUrl,
        pageUrl,
        pagesRef.current.indexOf(pageUrl),
      ).catch(() => {
        // Drop the stale render; exports re-render it from the bubbles.
        translatedImageCacheRef.current.delete(pageUrl);
        setTranslatedImages(new Map(translatedImageCacheRef.current));
      });
    }
    if (activeUrl && touchedPages.has(activeUrl)) {
      setActiveBubbles((previous) => (previous.length > 0 ? [...previous] : previous));
    }
  }, [markPageDirty, renderAndCacheTranslation]);

  // Explicit whole-book repair for saved work: provider requests are limited to
  // one bounded review+repair round per affected page (no retranslation), only
  // affected point text changes, cancellation stops remaining pages, and a
  // single Undo/Redo entry preserves the pre-repair text.
  const repairWholeBook = useCallback(async (): Promise<WholeBookRepairSummary | null> => {
    if (translationOperationLockRef.current || isTranslatingAll || isTranslating) return null;
    translationOperationLockRef.current = true;
    setIsRepairingBook(true);
    const controller = new AbortController();
    bookRepairAbortRef.current = controller;
    const summary: WholeBookRepairSummary = { pagesRepaired: 0, pointsRepaired: 0, cancelled: false, unresolved: [], skipped: [] };
    const preRepair: RepairEntry[] = [];
    const postRepair: RepairEntry[] = [];
    try {
      for (let pageIndex = 0; pageIndex < pagesRef.current.length; pageIndex++) {
        const pageUrl = pagesRef.current[pageIndex];
        const bubbles = bubbleCacheRef.current.get(pageUrl);
        if (!bubbles || bubbles.length === 0) continue;
        const targetId = getPageTargetLanguage(pageUrl);
        const activePoints = bubbles
          .map((bubble, index) => ({ bubble, index }))
          .filter(({ bubble }) => !bubble.deleted && !!(bubble.t || bubble.translated || "").trim());
        if (activePoints.length === 0) continue;
        if (!targetId) {
          // Target confirmation comes first; repair cannot guess the language.
          summary.skipped.push({ pageIndex, pageUrl, reason: "target-unconfirmed" });
          continue;
        }
        if (controller.signal.aborted) {
          summary.cancelled = true;
          break;
        }
        const affected = activePoints
          .filter(({ bubble }) => inspectTargetText(bubble.t || bubble.translated || "", targetId).status === "blocked");
        if (affected.length === 0) continue;
        for (const { bubble, index } of affected) {
          preRepair.push({
            pageUrl, index, text: bubble.t || bubble.translated || "",
            review: bubble.translationReview ? { ...bubble.translationReview } : undefined,
          });
        }
        let reviewed: TranslatedBubble[];
        try {
          reviewed = await reviewTranslatedBubbles(
            affected.map(({ bubble }) => bubble),
            {
              targetLang: targetId,
              apiKey: userApiKey,
              modelPreference,
              allowPreview: allowPreviewModels, glossary: glossaryRef.current,
              signal: controller.signal,
              sourceRevision: getPageSourceRevision(pageUrl),
              repairContamination: true,
            },
          );
        } catch (error) {
          if (isUserCancelledError(error)) {
            summary.cancelled = true;
            break;
          }
          // A failed round keeps every explicit snapshot; nothing is applied for this page.
          continue;
        }
        let pageChanged = 0;
        let unresolvedPoints = 0;
        for (let position = 0; position < affected.length; position++) {
          const { index } = affected[position];
          const bubble = bubbles[index];
          const updated = reviewed[position];
          if (!bubble || !updated) continue;
          const before = bubble.t || bubble.translated || "";
          const after = updated.t || updated.translated || "";
          bubble.t = after;
          bubble.translated = after;
          bubble.translationReview = updated.translationReview;
          if (after !== before) pageChanged++;
          const stillBlocked = inspectTargetText(after, targetId).status === "blocked";
          const unresolvedStatus = !updated.translationReview
            || ["needs_review", "unavailable", "stale"].includes(updated.translationReview.status);
          if (stillBlocked || unresolvedStatus) unresolvedPoints++;
          postRepair.push({
            pageUrl, index, text: after,
            review: updated.translationReview ? { ...updated.translationReview } : undefined,
          });
        }
        summary.pagesRepaired += pageChanged > 0 ? 1 : 0;
        summary.pointsRepaired += pageChanged;
        if (unresolvedPoints > 0) summary.unresolved.push({ pageIndex, pageUrl, points: unresolvedPoints });
        if (controller.signal.aborted) {
          summary.cancelled = true;
          break;
        }
        markPageDirty(pageUrl);
        const backgroundUrl = getCleanedPageUrlRef.current?.(pageUrl) || pageUrl;
        await renderAndCacheTranslation(bubbles, backgroundUrl, pageUrl, pageIndex).catch(() => {
          translatedImageCacheRef.current.delete(pageUrl);
          setTranslatedImages(new Map(translatedImageCacheRef.current));
        });
      }
      if (summary.pointsRepaired > 0) {
        undoManager.push({
          label: "แก้ตัวอักษรปนทั้งเล่ม",
          undo: () => applyRepairEntries(preRepair),
          redo: () => applyRepairEntries(postRepair),
        });
      }
      return summary;
    } finally {
      bookRepairAbortRef.current = null;
      translationOperationLockRef.current = false;
      setIsRepairingBook(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Intentional: 'glossary' stays in this dependency list as a refresh trigger so book-repair results recompute when the glossary changes, even though the callback does not read it directly. Do not remove it.
  }, [
    allowPreviewModels,
    applyRepairEntries,
    getPageSourceRevision,
    getPageTargetLanguage,
    glossary,
    isTranslating,
    isTranslatingAll,
    markPageDirty,
    modelPreference,
    renderAndCacheTranslation,
    userApiKey,
  ]);

  const cancelWholeBookRepair = useCallback(() => {
    bookRepairAbortRef.current?.abort(TRANSLATION_ABORT_REASON.userCancel);
  }, []);


  const applyAllSuggestedReviews = useCallback((scope: "current" | "all" = "all"): number => {
    const targetPages =
      scope === "all"
        ? [...pagesRef.current]
        : activePageRef.current
          ? [activePageRef.current]
          : [];
    if (targetPages.length === 0) return 0;

    const preEntries: RepairEntry[] = [];
    const postEntries: RepairEntry[] = [];

    for (const pageUrl of targetPages) {
      const bubbles = bubbleCacheRef.current.get(pageUrl);
      if (!bubbles || bubbles.length === 0) continue;
      const targetId = getPageTargetLanguage(pageUrl) ?? "th";
      const sourceRevision = getPageSourceRevision(pageUrl);

      bubbles.forEach((b, index) => {
        if (b.deleted) return;
        const suggested = b.translationReview?.suggestion?.trim();
        const currentText = (b.t || b.translated || "").trim();
        if (!suggested || suggested === currentText) return;
        if (inspectTargetText(suggested, targetId).status === "blocked") return;

        const beforeReview = b.translationReview ? { ...b.translationReview } : undefined;
        const afterReview = withReviewIdentity(
          {
            status: "accepted",
            sourceText: typeof b.original_text === "string" ? b.original_text : beforeReview?.sourceText ?? "",
            reviewedText: suggested,
            reason: "แก้ไขตามคำแนะนำ AI แล้ว",
          },
          targetId,
          sourceRevision,
        );

        preEntries.push({
          pageUrl,
          index,
          text: b.t || b.translated || "",
          review: beforeReview,
        });
        postEntries.push({
          pageUrl,
          index,
          text: suggested,
          review: afterReview,
        });
      });
    }

    if (postEntries.length > 0) {
      applyRepairEntries(postEntries);
      undoManager.push({
        label: `ใช้คำแปลที่ AI เกลาทั้งหมด (${postEntries.length} จุด)`,
        undo: () => applyRepairEntries(preEntries),
        redo: () => applyRepairEntries(postEntries),
      });
    }

    return postEntries.length;
  }, [applyRepairEntries, getPageSourceRevision, getPageTargetLanguage]);

  const confirmAllPageReviews = useCallback(
    (pageUrl?: string): number => {
      const targetPages = pageUrl ? [pageUrl] : [...pagesRef.current];
      let confirmedCount = 0;

      for (const url of targetPages) {
        let targetId = getPageTargetLanguage(url);
        if (!targetId) {
          const resolvedIdentity = createPageTargetIdentity(targetLang);
          if (resolvedIdentity) {
            pageTargetCacheRef.current.set(url, resolvedIdentity);
            targetId = resolvedIdentity.targetId;
          } else {
            targetId = "th";
            pageTargetCacheRef.current.set(url, {
              targetId: "th",
              policyVersion: LANGUAGE_POLICY_VERSION,
            });
          }
        } else {
          const existingIdentity = pageTargetCacheRef.current.get(url);
          if (!existingIdentity || existingIdentity.policyVersion !== LANGUAGE_POLICY_VERSION) {
            pageTargetCacheRef.current.set(url, {
              targetId,
              policyVersion: LANGUAGE_POLICY_VERSION,
            });
          }
        }

        let sourceRevision = getPageSourceRevision(url);
        if (!sourceRevision) {
          let hash = 0x811c9dc5;
          for (let i = 0; i < url.length; i += 1) {
            hash ^= url.charCodeAt(i);
            hash = Math.imul(hash, 0x01000193) >>> 0;
          }
          const hex8 = hash.toString(16).padStart(8, "0");
          sourceRevision = hex8.repeat(8);
          preparedSourceFingerprintsRef.current.set(url, sourceRevision);
        }

        const bubbles =
          bubbleCacheRef.current.get(url) ??
          (activePageRef.current === url ? activeBubbles : undefined);
        if (!bubbles || bubbles.length === 0) continue;

        let textMutated = false;
        let pageConfirmed = 0;

        for (const b of bubbles) {
          if (b.deleted) continue;
          let currentText = b.t || b.translated || "";
          if (!currentText.trim()) continue;

          const textInspection = inspectTargetText(currentText, targetId);
          if (textInspection.status === "blocked") {
            const repaired = repairExcludedScriptText(currentText, targetId);
            if (repaired && inspectTargetText(repaired, targetId).status === "eligible") {
              b.t = repaired;
              b.translated = repaired;
              currentText = repaired;
              textMutated = true;
            }
          }

          if (inspectTargetText(currentText, targetId).status !== "blocked") {
            const sourceText = typeof b.original_text === "string" ? b.original_text : "";
            b.translationReview = withReviewIdentity(
              {
                ...(b.translationReview ?? {}),
                status: "accepted",
                sourceText,
                reviewedText: currentText,
                reason: undefined,
                sourceEvidenceKind: undefined,
                humanVerified: undefined,
                sourceBox: undefined,
              },
              targetId,
              sourceRevision,
            );
            b.needsReview = false;
            b.isLowConfidence = false;
            if (typeof b.confidence === "number" && b.confidence < 0.6) {
              b.confidence = 0.95;
            }
            pageConfirmed += 1;
            confirmedCount += 1;
          }
        }

        if (pageConfirmed > 0 || textMutated) {
          markPageDirty(url, textMutated);
          if (textMutated) {
            const backgroundUrl = getCleanedPageUrlRef.current?.(url) || url;
            void renderAndCacheTranslation(
              bubbles,
              backgroundUrl,
              url,
              pagesRef.current.indexOf(url),
            ).catch(() => {});
          }
        }
      }

      setCacheRevision((rev) => rev + 1);
      return confirmedCount;
    },
    [
      activeBubbles,
      getPageSourceRevision,
      getPageTargetLanguage,
      markPageDirty,
      renderAndCacheTranslation,
      targetLang,
    ],
  );


  // Find & Replace support: rewrite bubble text in place so the bubble cache
  // survives (invalidating it would wipe the translations being edited).
  // Rendered images are re-rendered afterwards so they carry the new text.
  const replaceBubbleText = useCallback(
    (options: {
      pageUrls: string[];
      backgroundUrls?: Record<string, string>;
      transform: (bubble: TranslatedBubble) => boolean;
    }): number => {
      const targets = options.pageUrls.filter(
        (pageUrl) => bubbleCacheRef.current.has(pageUrl),
      );
      let count = 0;
      const preReplace: RepairEntry[] = [];
      const postReplace: RepairEntry[] = [];
      for (const pageUrl of targets) {
        const list = bubbleCacheRef.current.get(pageUrl) ?? [];
        for (let index = 0; index < list.length; index++) {
          const b = list[index];
          const beforeText = b.t || b.translated || "";
          const beforeReview = b.translationReview ? { ...b.translationReview } : undefined;
          if (options.transform(b)) {
            invalidateQualityReview(b);
            const afterText = b.t || b.translated || "";
            const afterReview = b.translationReview ? { ...b.translationReview } : undefined;
            preReplace.push({ pageUrl, index, text: beforeText, review: beforeReview });
            postReplace.push({ pageUrl, index, text: afterText, review: afterReview });
            count++;
          }
        }
      }
      if (count === 0) return 0;

      undoManager.push({
        label: `ค้นหาและแทนที่ข้อความ (${count} จุด)`,
        undo: () => applyRepairEntries(preReplace),
        redo: () => applyRepairEntries(postReplace),
      });

      for (const pageUrl of targets) {
        markPageDirty(pageUrl);
      }
      setCacheRevision((revision) => revision + 1);

      // Active page's bubbles share object refs with the cache; a shallow
      // array copy re-runs b.render() on the live overlay with the new text.
      const activeUrl = activePageRef.current;
      if (activeUrl && targets.includes(activeUrl)) {
        setActiveBubbles((prev) => (prev.length > 0 ? [...prev] : prev));
      }

      void (async () => {
        const ordered = [...targets].sort((a, b) =>
          a === activeUrl ? -1 : b === activeUrl ? 1 : 0,
        );
        for (const pageUrl of ordered) {
          try {
            await renderAndCacheTranslation(
              bubbleCacheRef.current.get(pageUrl) ?? [],
              options.backgroundUrls?.[pageUrl] ?? pageUrl,
              pageUrl,
              pagesRef.current.indexOf(pageUrl),
            );
          } catch {
            // Drop the stale image; exports re-render it from the bubbles
            // instead of shipping the outdated rendering.
            translatedImageCacheRef.current.delete(pageUrl);
            setTranslatedImages(new Map(translatedImageCacheRef.current));
          }
        }
      })();

      return count;
    },
    [renderAndCacheTranslation, markPageDirty, applyRepairEntries],
  );

  const flushMemory = useCallback(() => {
    const currentKey = pages[currentPage];
    const currentRendered = currentKey ? translatedImageCacheRef.current.get(currentKey) : undefined;
    translatedImageCacheRef.current.clear();
    if (currentKey && currentRendered) {
      translatedImageCacheRef.current.set(currentKey, currentRendered);
    }
    setTranslatedImages(new Map(translatedImageCacheRef.current));
    setCacheRevision((rev) => rev + 1);
  }, [pages, currentPage]);

  const resizeSavedText = useCallback(async (options: {scope: 'point'|'page'|'book';pageUrl?: string;pointIndex?: number;returnToAuto?: boolean}): Promise<number> => {
    if (translationOperationLockRef.current || isTranslating || isTranslatingAll) return 0;
    if (options.returnToAuto && (options.scope !== 'point' || options.pointIndex === undefined)) return 0;
    const urls = options.scope === 'book' ? [...pagesRef.current] : [options.pageUrl ?? pagesRef.current[currentPage]];
    const entries: Array<{pageUrl:string;index:number;before:SizeSnapshot;after:SizeSnapshot}> = [];
    translationOperationLockRef.current = true;
    try {
      for (const pageUrl of urls) {
        if (!pageUrl || !pagesRef.current.includes(pageUrl)) continue;
        const bubbles = bubbleCacheRef.current.get(pageUrl);
        if (!bubbles) continue;
        const revision = getPageRevision(pageUrl);
        const selected = bubbles.map((bubble,index)=>({bubble,index})).filter(({bubble,index})=>!bubble.deleted &&
          (options.scope !== 'point' || index === options.pointIndex) && (options.returnToAuto || !isManualSized(bubble)));
        if (!selected.length) continue;
        const prepared = selected.map(({bubble,index})=>{
          const copy = {...bubble,...snapshotSizing(bubble)};
          resetSizingToAuto(copy);
          return {copy,bubble,index,before:snapshotSizing(bubble)};
        });
        const image = await waitForImageReady(pageUrl);
        const byIndex = new Map(prepared.map(p=>[p.index,p.copy]));
        const context = bubbles.map((bubble,index)=>byIndex.get(index) ?? {...bubble});
        await prepareNewSourceSizing(context,image,textStyleRef.current.fontFamily,new Set(prepared.map(p=>p.copy)));
        if (!pagesRef.current.includes(pageUrl) || bubbleCacheRef.current.get(pageUrl) !== bubbles || getPageRevision(pageUrl) !== revision) continue;
        for (const item of prepared) {
          restoreSizing(item.bubble,snapshotSizing(item.copy));
          entries.push({pageUrl,index:item.index,before:item.before,after:snapshotSizing(item.bubble)});
          item.bubble.render?.();
        }
        markPageDirty(pageUrl);
      }
      if (entries.length) {
        const apply = (side:'before'|'after')=>{
          const touched = new Set<string>();
          for (const entry of entries) {
            const bubble = bubbleCacheRef.current.get(entry.pageUrl)?.[entry.index];
            if (!bubble) continue;
            restoreSizing(bubble,entry[side]);bubble.render?.();touched.add(entry.pageUrl);
          }
          touched.forEach(url=>markPageDirty(url));
          setActiveBubbles(previous=>[...previous]);
        };
        undoManager.push({label:'เทียบขนาดต้นฉบับ',undo:()=>apply('before'),redo:()=>apply('after')});
        setActiveBubbles(previous=>[...previous]);
      }
      return entries.length;
    } finally {translationOperationLockRef.current = false;}
  }, [currentPage,getPageRevision,isTranslating,isTranslatingAll,markPageDirty]);

  return {
    targetLang, setTargetLang,
    sourceLang, setSourceLang,
    modelPreference, setModelPreference,
    allowPreviewModels,
    setAllowPreviewModels: (enabled: boolean) => {
      setAllowPreviewModelsState(enabled);
      if (typeof localStorage !== "undefined") {
        localStorage.setItem("gemini_allow_preview_models", String(enabled));
      }
    },
    textStyle, setTextStyle,
    sfxMode, setSfxMode,
    buildPreviousPagesContext,
    nsfwBypassMode, setNsfwBypassMode,
    isTranslating,
    translationResult, setTranslationResult,
    showTranslate, setShowTranslate,
    handleTranslate,
    isTranslatingAll,
    translateAllProgress,
    batchPerformanceMetrics,
    handleTranslateAll,
    lastTranslateAllSummaryRef,
    cancelTranslateAll,
    translateCrop,
    activeBubbles, setActiveBubbles,
    pageTranslationFailures,
    pageTranslationSuccesses,
    clearPageTranslationFailure,
    cacheRevision,
    translatedImages,
    translatedImageCacheRef,
    bubbleCacheRef,
    pageTargetCacheRef,
    getPageTargetLanguage,
    inspectPageOutputEligibility: (pageUrl: string) => inspectPageOutputEligibility({targetIdentity:pageTargetCacheRef.current.get(pageUrl),points:(bubbleCacheRef.current.get(pageUrl) ?? []).map((bubble,index)=>({id:String(index),text:bubble.t || bubble.translated || "",sourceText:bubble.original_text,deleted:bubble.deleted})),sourceRevision:getPageSourceRevision(pageUrl)}),
    textStyleRef,
    userApiKey,
    setUserApiKey: (key: string) => {
      setUserApiKey(key);
      if (typeof localStorage !== "undefined") {
        if (key) localStorage.setItem("gemini_api_key", key);
        else localStorage.removeItem("gemini_api_key");
      }
    },
    glossary,
    setGlossary: updateGlossary,
    autoLearnGlossary,
    setAutoLearnGlossary: updateAutoLearnGlossary,
    pronounMatrix,
    setPronounMatrix: updatePronounMatrix,
    autoFitBubbleContour,
    setAutoFitBubbleContour: updateAutoFitBubbleContour,
    parallelPages: batchParallelPages,
    setParallelPages: updateBatchParallelPages,
    restoreSavedSession,
    clearSavedSession,
    saveStatus,
    saveError,
    retrySaveSession,
    workflowPhase,
    batchFailures,
    failureGroups,
    retryFailedPages,
    retryFailureGroup,
    quotaCooldownByGroup,
    autoProceedOnReview,
    setAutoProceedOnReview,
    reviewFlaggedPages,
    invalidatePageTranslation,
    refreshPageTranslation,
    scanTranslatedPages,
    inspectTranslatedPages,
    inspectLegacyTargets,
    confirmLegacyTarget,
    inspectReviewIssues,
    confirmPointReview,
    confirmAllPageReviews,
    applyAllSuggestedReviews,
    repairWholeBook,
    cancelWholeBookRepair,
    isRepairingBook,
    replaceBubbleText,
    markPageDirty,
    getPageRevision,
    getPageSignature,
    flushMemory,
    resizeSavedText,
    getPageSourceRevision,
    getCurrentRenderedOutput,
  };
}
