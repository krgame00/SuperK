export interface TranslationStopwatchState {
  batchStartedAt: number;
  pageStartedAt: number;
  pagePausedAt: number | null;
  pageExcludedMs: number;
  lastPageDurationMs?: number;
}

export interface TranslationStopwatchSnapshot {
  elapsedMs: number;
  pageElapsedMs: number;
  lastPageDurationMs?: number;
}

export function computeStopwatchSnapshot(
  stopwatch: TranslationStopwatchState,
  nowMs: number,
): TranslationStopwatchSnapshot {
  const pageClockNow = stopwatch.pagePausedAt ?? nowMs;
  const pageElapsedMs =
    stopwatch.pageStartedAt > 0
      ? Math.max(0, pageClockNow - stopwatch.pageStartedAt - stopwatch.pageExcludedMs)
      : (stopwatch.lastPageDurationMs ?? 0);

  return {
    elapsedMs: Math.max(0, nowMs - stopwatch.batchStartedAt),
    pageElapsedMs,
    lastPageDurationMs: stopwatch.lastPageDurationMs,
  };
}
