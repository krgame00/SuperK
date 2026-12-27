"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { computeStopwatchSnapshot } from "@/lib/translation/stopwatch";
import { buildFailureGroups } from "@/lib/translation/failureGroups";
import { useWorkspaceSetting } from "@/lib/state/workspaceSettingsStore";
import type {
  BatchPageFailure,
  BatchPerformanceMetrics,
  TranslateAllSummary,
  TranslationWorkflowPhase,
} from "@/lib/translation/types";

export interface TranslateAllProgressState {
  current: number;
  total: number;
  status: "cleaning" | "translating" | "waiting" | "cooldown";
  message: string;
  startTime: number;
  elapsedMs: number;
  pageElapsedMs: number;
  lastPageDurationMs?: number;
  secondaryMessage?: string;
}

export interface TranslationStopwatchState {
  batchStartedAt: number;
  pageStartedAt: number;
  pageExcludedMs: number;
  pagePausedAt: number | null;
  lastPageDurationMs?: number;
}

export function useTranslationBatchRuntime() {
  const [isTranslatingAll, setIsTranslatingAll] = useState(false);
  const isTranslatingAllRef = useRef(isTranslatingAll);
  useEffect(() => {
    isTranslatingAllRef.current = isTranslatingAll;
  }, [isTranslatingAll]);
  const [translateAllProgress, setTranslateAllProgress] =
    useState<TranslateAllProgressState | null>(null);
  const translationStopwatchRef = useRef<TranslationStopwatchState>({
    batchStartedAt: 0,
    pageStartedAt: 0,
    pageExcludedMs: 0,
    pagePausedAt: null,
  });
  const cancelTranslateAllRef = useRef(false);
  const [batchFailures, setBatchFailures] = useState<BatchPageFailure[]>([]);
  const [batchPerformanceMetrics, setBatchPerformanceMetrics] =
    useState<BatchPerformanceMetrics | null>(null);
  const failureGroupSequenceRef = useRef(0);
  const [quotaCooldownByGroup, setQuotaCooldownByGroup] = useState<Record<string, number>>({});
  const [quotaClockMs, setQuotaClockMs] = useState(() => Date.now());
  const [workflowPhase, setWorkflowPhase] =
    useState<TranslationWorkflowPhase | null>(null);
  const [autoProceedOnReview, setAutoProceedOnReview] = useWorkspaceSetting("autoProceedReview");
  const [reviewFlaggedPages, setReviewFlaggedPages] = useState<Set<string>>(new Set());
  const userApprovedReviewPagesRef = useRef<Set<string>>(new Set());
  const inFlightConcurrentPagesRef = useRef<Set<number>>(new Set());
  const lastTranslateAllSummaryRef = useRef<TranslateAllSummary | null>(null);
  // Holds the always-current batch runner for the retry callbacks.
  const handleTranslateAllRef = useRef<
    (targetIndices?: number[], options?: { forceNsfw?: boolean }) => Promise<TranslateAllSummary | void>
  >(async () => {});

  useEffect(() => {
    const hasActiveCooldown = Object.values(quotaCooldownByGroup).some(
      (expiry) => expiry > Date.now(),
    );
    if (!hasActiveCooldown) return;

    let timerId: number | null = null;
    const tick = () => {
      const now = Date.now();
      setQuotaClockMs(now);
      const stillActive = Object.values(quotaCooldownByGroup).some(
        (expiry) => expiry > now,
      );
      if (!stillActive && timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
    };
    const immediateId = window.setTimeout(tick, 0);
    timerId = window.setInterval(tick, 250);

    return () => {
      window.clearTimeout(immediateId);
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

  return {
    isTranslatingAll,
    setIsTranslatingAll,
    isTranslatingAllRef,
    translateAllProgress,
    setTranslateAllProgress,
    translationStopwatchRef,
    cancelTranslateAllRef,
    batchFailures,
    setBatchFailures,
    batchPerformanceMetrics,
    setBatchPerformanceMetrics,
    failureGroupSequenceRef,
    quotaCooldownByGroup,
    setQuotaCooldownByGroup,
    workflowPhase,
    setWorkflowPhase,
    autoProceedOnReview,
    setAutoProceedOnReview,
    reviewFlaggedPages,
    setReviewFlaggedPages,
    userApprovedReviewPagesRef,
    inFlightConcurrentPagesRef,
    lastTranslateAllSummaryRef,
    handleTranslateAllRef,
    failureGroups,
  };
}
