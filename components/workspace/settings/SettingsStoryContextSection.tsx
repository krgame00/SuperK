"use client";

import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { BookOpen, Check, ChevronDown, ChevronUp, Loader2, Plus, Sparkles, Trash2, X } from "lucide-react";
import {
  clearStoryContextPages,
  loadStoryContextState,
  saveStoryContextState,
  shouldUseSequentialBatch,
  STORY_SUMMARY_MAX_CHARS,
  type StoryContextState,
  type StoryContextWindowSize,
} from "@/lib/storyContextStore";
import type { GlossaryEntry } from "@/lib/translation/glossary";
import type { ModelPreference } from "@/lib/translation/modelPreference";
import { mergePronounRelations, type PronounRelation } from "@/lib/translation/pronounMatrix";
import { formatApiErrorDetail, readSafeJsonBody } from "@/lib/http/extractErrorMessage";
import type {
  SuggestedGlossaryItem,
  SuggestedPronounItem,
} from "@/src/app/api/story-summary/route";

export interface SettingsStoryContextSectionProps {
  isOpen?: boolean;
  userApiKey?: string;
  modelPreference?: ModelPreference;
  targetLang?: string;
  glossary?: GlossaryEntry[];
  onGlossaryChange?: (glossary: GlossaryEntry[]) => void;
  pronounMatrix?: PronounRelation[];
  onPronounMatrixChange?: (matrix: PronounRelation[]) => void;
}

const WINDOW_OPTIONS: StoryContextWindowSize[] = [0, 1, 2, 3];

export function SettingsStoryContextSection({
  isOpen = true,
  userApiKey = "",
  modelPreference,
  targetLang = "Thai",
  glossary = [],
  onGlossaryChange,
  pronounMatrix = [],
  onPronounMatrixChange,
}: SettingsStoryContextSectionProps): ReactElement {
  const [expanded, setExpanded] = useState(false);
  const [state, setState] = useState<StoryContextState>(() => loadStoryContextState());
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [draftSummary, setDraftSummary] = useState<string | null>(null);
  const [draftGlossary, setDraftGlossary] = useState<SuggestedGlossaryItem[]>([]);
  const [draftPronouns, setDraftPronouns] = useState<SuggestedPronounItem[]>([]);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const summarizeAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      summarizeAbortRef.current?.abort();
      summarizeAbortRef.current = null;
    };
  }, []);

  const [prevIsOpen, setPrevIsOpen] = useState(isOpen);
  if (isOpen !== prevIsOpen) {
    setPrevIsOpen(isOpen);
    if (isOpen) {
      setState(loadStoryContextState());
    }
  }

  const { storedPagesCount, storedLinesCount, chronologicalLines } = useMemo(() => {
    const sortedPages = Object.values(state.pages)
      .filter((page) => page.lines.length > 0)
      .sort((a, b) => a.pageIndex - b.pageIndex);
    const lines: string[] = [];
    for (const page of sortedPages) {
      for (const line of page.lines) {
        const text = line.speaker ? `${line.speaker}: ${line.text}` : line.text;
        lines.push(line.sourceText ? `"${line.sourceText}" -> ${text}` : text);
      }
    }
    return {
      storedPagesCount: sortedPages.length,
      storedLinesCount: lines.length,
      chronologicalLines: lines,
    };
  }, [state.pages]);

  const commitState = (next: StoryContextState) => {
    const saved = saveStoryContextState(next);
    setState(saved);
  };

  const handleToggleEnabled = () => {
    commitState({ ...state, enabled: !state.enabled });
  };

  const handleWindowChange = (windowSize: StoryContextWindowSize) => {
    commitState({ ...state, windowSize });
  };

  const handleSummaryChange = (value: string) => {
    const capped = value.slice(0, STORY_SUMMARY_MAX_CHARS);
    setState((prev) => {
      const next = { ...prev, storySummary: capped };
      saveStoryContextState(next);
      return next;
    });
  };

  const handleClearPages = () => {
    const cleared = clearStoryContextPages(state);
    commitState(cleared);
    setSummaryError(null);
  };

  const handleAutoSummarize = async () => {
    if (chronologicalLines.length === 0 || isSummarizing) return;
    summarizeAbortRef.current?.abort();
    const controller = new AbortController();
    summarizeAbortRef.current = controller;
    const timer = setTimeout(() => controller.abort(), 50_000);
    setIsSummarizing(true);
    setSummaryError(null);
    try {
      const res = await fetch("/api/story-summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          lines: chronologicalLines,
          existingSummary: state.storySummary,
          targetLang,
          apiKey: userApiKey,
          modelPreference: modelPreference ?? "auto",
        }),
      });
      clearTimeout(timer);
      const { json, rawText } = await readSafeJsonBody(res);
      const data = (json && typeof json === "object" ? json : {}) as {
        summary?: string;
        suggestedGlossary?: SuggestedGlossaryItem[];
        suggestedPronouns?: SuggestedPronounItem[];
        error?: string;
      };
      if (!res.ok || !data.summary) {
        const detail = formatApiErrorDetail(json) ?? formatApiErrorDetail(rawText);
        throw new Error(detail || `สรุปเรื่องย่อไม่สำเร็จ (HTTP ${res.status})`);
      }
      setDraftSummary(data.summary.slice(0, STORY_SUMMARY_MAX_CHARS));
      const existingGlossaryKeys = new Set(glossary.map((g) => g.source.trim().toLowerCase()));
      setDraftGlossary(
        (data.suggestedGlossary ?? []).filter(
          (item) => item.source && item.target && !existingGlossaryKeys.has(item.source.trim().toLowerCase()),
        ),
      );
      const existingPronounKeys = new Set(
        pronounMatrix.map((p) => `${p.speaker.trim().toLowerCase()}->${p.listener.trim().toLowerCase()}`),
      );
      setDraftPronouns(
        (data.suggestedPronouns ?? []).filter(
          (item) =>
            item.speaker &&
            item.listener &&
            (item.firstPerson || item.secondPerson) &&
            !existingPronounKeys.has(`${item.speaker.trim().toLowerCase()}->${item.listener.trim().toLowerCase()}`),
        ),
      );
    } catch (err) {
      if (controller.signal.aborted) {
        setSummaryError("ยกเลิกหรือหมดเวลาการสรุปเรื่องย่อ (50 วินาที)");
        return;
      }
      setSummaryError(err instanceof Error ? err.message : "สรุปเรื่องย่อไม่สำเร็จ");
    } finally {
      clearTimeout(timer);
      if (summarizeAbortRef.current === controller) {
        summarizeAbortRef.current = null;
      }
      setIsSummarizing(false);
    }
  };

  const handleConfirmDraft = () => {
    if (draftSummary === null) return;
    commitState({
      ...state,
      enabled: true,
      storySummary: draftSummary.slice(0, STORY_SUMMARY_MAX_CHARS),
    });
    setDraftSummary(null);
    setDraftGlossary([]);
    setDraftPronouns([]);
  };

  const handleApproveGlossaryItem = (item: SuggestedGlossaryItem) => {
    if (onGlossaryChange) {
      const exists = glossary.some((g) => g.source.trim().toLowerCase() === item.source.trim().toLowerCase());
      if (!exists) {
        onGlossaryChange([...glossary, item]);
      }
    }
    setDraftGlossary((prev) =>
      prev.filter((g) => g.source.trim().toLowerCase() !== item.source.trim().toLowerCase()),
    );
  };

  const handleApprovePronounItem = (item: SuggestedPronounItem) => {
    if (onPronounMatrixChange) {
      onPronounMatrixChange(mergePronounRelations(pronounMatrix, [item]).merged);
    }
    const key = `${item.speaker.trim().toLowerCase()}->${item.listener.trim().toLowerCase()}`;
    setDraftPronouns((prev) =>
      prev.filter((p) => `${p.speaker.trim().toLowerCase()}->${p.listener.trim().toLowerCase()}` !== key),
    );
  };

  const handleApproveAllSuggestions = () => {
    if (onGlossaryChange && draftGlossary.length > 0) {
      const existing = new Set(glossary.map((g) => g.source.trim().toLowerCase()));
      const additions = draftGlossary.filter((g) => !existing.has(g.source.trim().toLowerCase()));
      if (additions.length > 0) {
        onGlossaryChange([...glossary, ...additions]);
      }
    }
    if (onPronounMatrixChange && draftPronouns.length > 0) {
      onPronounMatrixChange(mergePronounRelations(pronounMatrix, draftPronouns).merged);
    }
    setDraftGlossary([]);
    setDraftPronouns([]);
  };

  const hasSuggestions =
    (Boolean(onGlossaryChange) && draftGlossary.length > 0) ||
    (Boolean(onPronounMatrixChange) && draftPronouns.length > 0);

  const sequentialActive = shouldUseSequentialBatch(state);

  return (
    <div className="rounded-xl border border-border/70 bg-background/45 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="flex flex-1 items-center gap-1.5 text-left text-xs font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
        >
          <BookOpen className="h-4 w-4 shrink-0 text-primary" />
          <span>ความจำข้ามหน้า &amp; เรื่องย่อ (Story Context)</span>
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5 text-muted" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 text-muted" />
          )}
        </button>

        <div className="flex items-center gap-1.5">
          <span className="rounded-full border border-border/80 bg-surface/70 px-2 py-0.5 text-[10px] font-medium text-muted">
            {storedPagesCount} หน้า · {storedLinesCount} บรรทัด
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={state.enabled}
            aria-label="เปิดใช้งานความจำข้ามหน้าและเรื่องย่อ"
            onClick={handleToggleEnabled}
            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
              state.enabled
                ? "border-primary/40 bg-primary/15 text-primary-text"
                : "border-border bg-surface text-muted hover:text-foreground"
            }`}
          >
            {state.enabled ? "เปิดอยู่" : "ปิด"}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="mt-3 space-y-3 border-t border-border/50 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-medium text-foreground">
                หน้าต่างบทสนทนาย้อนหลัง (Window Size)
              </div>
              <div className="text-[10px] text-muted">
                {sequentialActive
                  ? "โหมดแปลทั้งตอนจะสลับเป็นทีละหน้า (sequential) เพื่อส่งบทสนทนาต่อเนื่อง"
                  : "คงโหมดแปลทั้งตอนแบบขนาน (parallel) ตามปกติ"}
              </div>
            </div>
            <div className="flex items-center gap-1" role="group" aria-label="เลือกจำนวนหน้าย้อนหลัง">
              {WINDOW_OPTIONS.map((size) => (
                <button
                  key={size}
                  type="button"
                  onClick={() => handleWindowChange(size)}
                  aria-pressed={state.windowSize === size}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    state.windowSize === size
                      ? "border-primary bg-primary/15 text-primary-text"
                      : "border-border/70 bg-surface/60 text-muted hover:text-foreground"
                  }`}
                >
                  {size === 0 ? "ปิด (0)" : `${size} หน้า`}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label
                htmlFor="story-context-summary-input"
                className="text-[11px] font-medium text-foreground"
              >
                เรื่องย่อ (Story Summary)
              </label>
              <span className="text-[10px] text-muted">
                {state.storySummary.length}/{STORY_SUMMARY_MAX_CHARS}
              </span>
            </div>
            <textarea
              id="story-context-summary-input"
              rows={3}
              maxLength={STORY_SUMMARY_MAX_CHARS}
              value={state.storySummary}
              onChange={(e) => handleSummaryChange(e.target.value)}
              placeholder="สรุปสั้นๆ เกี่ยวกับตัวละครหลัก ความสัมพันธ์ และเหตุการณ์ปัจจุบัน (ไม่เกิน 600 ตัวอักษร)..."
              className="w-full resize-y rounded-lg border border-border bg-surface/70 px-2.5 py-2 text-xs text-foreground placeholder:text-muted/70 focus:border-primary focus:outline-none"
            />
          </div>

          {draftSummary !== null && (
            <div className="rounded-lg border border-primary/40 bg-primary/5 p-2.5 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-semibold text-primary-text">
                <span>ร่างเรื่องย่อจาก AI (ตรวจแก้ก่อนบันทึก)</span>
                <span>
                  {draftSummary.length}/{STORY_SUMMARY_MAX_CHARS}
                </span>
              </div>
              <textarea
                aria-label="ร่างเรื่องย่อจาก AI"
                rows={3}
                maxLength={STORY_SUMMARY_MAX_CHARS}
                value={draftSummary}
                onChange={(e) => setDraftSummary(e.target.value.slice(0, STORY_SUMMARY_MAX_CHARS))}
                className="w-full resize-y rounded-md border border-primary/30 bg-background/80 px-2 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none"
              />
              {hasSuggestions && (
                <div className="space-y-2 rounded-md border border-border/60 bg-background/60 p-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold text-foreground">
                      ข้อเสนอชื่อตัวละคร &amp; สรรพนาม (กดเพื่อเพิ่ม)
                    </span>
                    <button
                      type="button"
                      onClick={handleApproveAllSuggestions}
                      className="rounded border border-primary/40 bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary-text hover:bg-primary/20"
                    >
                      เพิ่มทั้งหมด
                    </button>
                  </div>
                  {onGlossaryChange && draftGlossary.length > 0 && (
                    <div className="space-y-1">
                      {draftGlossary.map((item) => (
                        <div
                          key={`gloss-${item.source}`}
                          className="flex items-center justify-between gap-2 rounded border border-border/50 bg-surface/60 px-2 py-1 text-[10px]"
                        >
                          <span className="min-w-0 truncate text-foreground">
                            <strong>{item.source}</strong> → {item.target}
                            {item.note ? <span className="text-muted"> ({item.note})</span> : null}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleApproveGlossaryItem(item)}
                            className="inline-flex shrink-0 items-center gap-0.5 rounded bg-primary/15 px-1.5 py-0.5 font-medium text-primary-text hover:bg-primary/25"
                          >
                            <Plus className="h-3 w-3" />
                            เพิ่มคำศัพท์
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {onPronounMatrixChange && draftPronouns.length > 0 && (
                    <div className="space-y-1">
                      {draftPronouns.map((item) => (
                        <div
                          key={`pron-${item.speaker}-${item.listener}`}
                          className="flex items-center justify-between gap-2 rounded border border-border/50 bg-surface/60 px-2 py-1 text-[10px]"
                        >
                          <span className="min-w-0 truncate text-foreground">
                            <strong>{item.speaker}</strong> → {item.listener}: {item.firstPerson || "-"}/{item.secondPerson || "-"}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleApprovePronounItem(item)}
                            className="inline-flex shrink-0 items-center gap-0.5 rounded bg-primary/15 px-1.5 py-0.5 font-medium text-primary-text hover:bg-primary/25"
                          >
                            <Plus className="h-3 w-3" />
                            เพิ่มสรรพนาม
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setDraftSummary(null);
                    setDraftGlossary([]);
                    setDraftPronouns([]);
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-[11px] text-muted hover:text-foreground"
                >
                  <X className="h-3 w-3" />
                  ยกเลิก
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDraft}
                  className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-content hover:bg-primary-hover"
                >
                  <Check className="h-3 w-3" />
                  บันทึกเรื่องย่อนี้
                </button>
              </div>
            </div>
          )}

          {summaryError && (
            <div className="rounded-md border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-300">
              {summaryError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={handleAutoSummarize}
              disabled={isSummarizing || chronologicalLines.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1.5 text-[11px] font-medium text-primary-text transition-colors hover:bg-primary/20 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isSummarizing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>{isSummarizing ? "กำลังสรุปเรื่องย่อ..." : "สรุปเรื่องย่ออัตโนมัติ"}</span>
            </button>

            <button
              type="button"
              onClick={handleClearPages}
              disabled={storedPagesCount === 0}
              className="inline-flex items-center gap-1 rounded-lg border border-border/70 px-2.5 py-1.5 text-[11px] text-muted transition-colors hover:border-red-500/40 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>ล้างความจำรายหน้า</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
