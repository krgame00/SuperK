"use client";

import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import {
  Check,
  Crosshair,
  Eye,
  EyeOff,
  FileText,
  ListOrdered,
  Search,
  X,
} from "lucide-react";
import type { TranslatedBubble } from "@/lib/translationOverlay";

export interface TextBlocksPanelProps {
  activePageUrl: string | undefined;
  activePageIndex: number;
  bubbles: TranslatedBubble[];
  selectedBubbleId?: string | null;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onApplyUpdates: (updatesByPageUrl: Map<string, Map<number, string>>) => void;
  onOpenFullTranscript?: () => void;
  toolbarPosition: "top" | "bottom";
  isToolbarCollapsed: boolean;
  isThumbnailsCollapsed: boolean;
  isPageReviewRequired?: boolean;
  isFocusMode: boolean;
  mode?: "floating" | "docked";
}

interface IndexedBubbleItem {
  originalIndex: number;
  displayNumber: number;
  bubble: TranslatedBubble;
  originalText: string;
  translatedText: string;
  bubbleId?: string;
}

function getBubbleTranslatedText(bubble: TranslatedBubble): string {
  return String(bubble.t ?? bubble.translated ?? "");
}

function focusBubbleOnCanvas(displayIndex: number, bubbleId?: string): void {
  if (typeof document === "undefined") return;
  let targetEl: HTMLElement | null = null;
  if (bubbleId) {
    targetEl = document.querySelector<HTMLElement>(
      `.translation-bubble-wrapper[data-bubble-id="${CSS.escape(bubbleId)}"]`,
    );
  }
  if (!targetEl) {
    const all = document.querySelectorAll<HTMLElement>(".translation-bubble-wrapper");
    targetEl = all.item(displayIndex) ?? null;
  }
  if (!targetEl) return;

  if (targetEl.closest('[id^="spage-"]')) {
    targetEl.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
  }
  const frame =
    targetEl.querySelector<HTMLElement>(".bubble-text-selection") ?? targetEl;
  const prevOutline = frame.style.outline;
  const prevShadow = frame.style.boxShadow;
  frame.style.outline = "2.5px solid #e11d48";
  frame.style.boxShadow = "0 0 0 4px rgba(225, 29, 72, 0.28)";
  window.setTimeout(() => {
    frame.style.outline = prevOutline;
    frame.style.boxShadow = prevShadow;
  }, 1400);
}

export function TextBlocksPanel({
  activePageUrl,
  activePageIndex,
  bubbles,
  selectedBubbleId,
  isOpen,
  onOpenChange,
  onApplyUpdates,
  onOpenFullTranscript,
  toolbarPosition,
  isToolbarCollapsed,
  isThumbnailsCollapsed,
  isPageReviewRequired = false,
  isFocusMode,
  mode = "floating",
}: TextBlocksPanelProps): ReactElement | null {
  const [searchQuery, setSearchQuery] = useState("");
  const [showOriginal, setShowOriginal] = useState(true);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const items = useMemo<IndexedBubbleItem[]>(() => {
    const list: IndexedBubbleItem[] = [];
    bubbles.forEach((bubble, originalIndex) => {
      if (bubble.deleted) return;
      const candidateId =
        typeof (bubble as { id?: unknown }).id === "string"
          ? ((bubble as { id?: string }).id ?? undefined)
          : undefined;
      list.push({
        originalIndex,
        displayNumber: list.length + 1,
        bubble,
        originalText: String(bubble.original_text ?? "").trim(),
        translatedText: getBubbleTranslatedText(bubble),
        bubbleId: candidateId,
      });
    });
    return list;
  }, [bubbles]);

  // Reset local drafts when switching pages
  const [prevActivePageUrl, setPrevActivePageUrl] = useState(activePageUrl);
  if (activePageUrl !== prevActivePageUrl) {
    setPrevActivePageUrl(activePageUrl);
    setDrafts({});
    setActiveIndex(null);
    setSearchQuery("");
  }

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    };
  }, []);

  const isDocked = mode === "docked";
  if (isFocusMode || !activePageUrl) {
    return null;
  }
  if (items.length === 0) {
    if (!isDocked) return null;
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-10 px-4 text-center text-xs text-muted">
        <ListOrdered className="h-6 w-6 text-muted/70" aria-hidden="true" />
        <p className="font-medium text-foreground">ยังไม่มีข้อความแปลในหน้านี้</p>
        <p className="text-xs leading-relaxed">กดแปลหน้านี้หรือเพิ่มกล่องข้อความ เพื่อไล่ตรวจแก้คำแปลทั้งหมดที่นี่</p>
      </div>
    );
  }

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredItems = normalizedQuery
    ? items.filter((item) => {
        const currentText = drafts[item.originalIndex] ?? item.translatedText;
        return (
          item.originalText.toLowerCase().includes(normalizedQuery) ||
          currentText.toLowerCase().includes(normalizedQuery) ||
          `#${item.displayNumber}`.includes(normalizedQuery)
        );
      })
    : items;

  const dirtyEntries = items.filter((item) => {
    const draft = drafts[item.originalIndex];
    return draft !== undefined && draft !== item.translatedText;
  });

  const commitEntries = (entries: Array<{ originalIndex: number; text: string }>) => {
    if (!activePageUrl || entries.length === 0) return;
    const pageMap = new Map<number, string>();
    for (const entry of entries) {
      pageMap.set(entry.originalIndex, entry.text);
    }
    const updates = new Map<string, Map<number, string>>();
    updates.set(activePageUrl, pageMap);
    onApplyUpdates(updates);

    setDrafts((prev) => {
      const next = { ...prev };
      for (const entry of entries) {
        delete next[entry.originalIndex];
      }
      return next;
    });
    setJustSaved(true);
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    savedTimerRef.current = setTimeout(() => setJustSaved(false), 1400);
  };

  const commitSingle = (item: IndexedBubbleItem) => {
    const draft = drafts[item.originalIndex];
    if (draft === undefined || draft === item.translatedText) return;
    commitEntries([{ originalIndex: item.originalIndex, text: draft }]);
  };

  const commitAllDirty = () => {
    if (dirtyEntries.length === 0) return;
    commitEntries(
      dirtyEntries.map((item) => ({
        originalIndex: item.originalIndex,
        text: drafts[item.originalIndex] ?? item.translatedText,
      })),
    );
  };

  if (!isDocked && !isOpen) {
    return (
      <button
        type="button"
        data-inspector-panel="true"
        data-testid="open-text-blocks-panel-btn"
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onOpenChange(true);
        }}
        title="เปิดรายการข้อความทั้งหมดในหน้านี้เพื่อไล่ตรวจแก้คำแปล"
        aria-label={`เปิดรายการข้อความ (${items.length} กล่อง)`}
        className={`fixed right-3 sm:right-4 z-[56] hidden sm:inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-surface/95 px-3 py-1.5 text-xs font-semibold text-foreground shadow-xl backdrop-blur-md transition-all hover:border-primary/60 hover:bg-surface-hover active:scale-95 cursor-pointer ${
          toolbarPosition === "bottom" || isToolbarCollapsed
            ? "top-28"
            : isPageReviewRequired
              ? "top-[220px]"
              : "top-[176px]"
        }`}
      >
        <ListOrdered className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
        <span>ข้อความ</span>
        <span className="inline-flex min-w-5 h-5 items-center justify-center rounded-full bg-primary/15 px-1.5 text-[11px] font-bold text-primary-text">
          {items.length}
        </span>
      </button>
    );
  }

  return (
    <aside
      data-inspector-panel="true"
      data-testid="text-blocks-panel"
      aria-label="รายการข้อความในหน้านี้"
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className={
        isDocked
          ? "flex h-full min-h-0 w-full flex-col overflow-hidden"
          : `fixed inset-x-2 ${
              isThumbnailsCollapsed ? "bottom-12" : "bottom-32"
            } sm:inset-x-auto sm:right-3 z-[58] flex flex-col w-auto sm:w-[350px] rounded-2xl border border-border/80 bg-surface/95 shadow-2xl backdrop-blur-md overflow-hidden ${
              toolbarPosition === "top" && !isToolbarCollapsed
                ? "sm:top-28 sm:bottom-auto sm:max-h-[calc(100dvh-16rem)]"
                : "sm:top-16 sm:bottom-auto sm:max-h-[calc(100dvh-13rem)]"
            }`
      }
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border/80 bg-background/70 px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <ListOrdered className="h-4 w-4 text-primary shrink-0" aria-hidden="true" />
          <h2 className="text-xs font-semibold text-foreground truncate">
            รายการข้อความ · หน้า {activePageIndex + 1}
          </h2>
          <span className="inline-flex h-5 items-center rounded-full bg-primary/15 px-2 text-[11px] font-bold text-primary-text shrink-0">
            {items.length}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setShowOriginal((prev) => !prev)}
            title={showOriginal ? "ซ่อนข้อความต้นฉบับ" : "แสดงข้อความต้นฉบับ"}
            aria-label={showOriginal ? "ซ่อนข้อความต้นฉบับ" : "แสดงข้อความต้นฉบับ"}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-muted hover:bg-surface-hover hover:text-foreground transition-colors cursor-pointer"
          >
            {showOriginal ? (
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
          {onOpenFullTranscript && (
            <button
              type="button"
              onClick={onOpenFullTranscript}
              title="เปิดสคริปต์ทั้งตอน (Transcript)"
              aria-label="เปิดสคริปต์ทั้งตอน"
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-border/80 bg-surface px-2 text-[11px] font-medium text-muted hover:bg-surface-hover hover:text-foreground transition-colors cursor-pointer"
            >
              <FileText className="h-3 w-3" aria-hidden="true" />
              <span>ทั้งตอน</span>
            </button>
          )}
          {!isDocked && (
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              title="ปิดรายการข้อความ"
              aria-label="ปิดรายการข้อความ"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-muted hover:bg-surface-hover hover:text-foreground transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Search */}
      <div className="border-b border-border/60 px-3 py-2 bg-background/40">
        <div className="relative flex items-center">
          <Search
            className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ค้นหาคำแปล ต้นฉบับ หรือ #เลข..."
            aria-label="ค้นหาข้อความในหน้านี้"
            className="w-full rounded-lg border border-border/80 bg-background/90 py-1.5 pl-8 pr-3 text-xs text-foreground placeholder:text-muted focus:border-primary/60 focus:outline-none focus:ring-2 focus:ring-primary/25"
          />
        </div>
      </div>

      {/* Numbered Bubble List */}
      <div className={`flex-1 min-h-0 overflow-y-auto overscroll-contain p-2.5 space-y-2 ${isDocked ? "" : "max-h-[45dvh] sm:max-h-[58dvh]"}`}>
        {filteredItems.length === 0 ? (
          <p className="py-8 text-center text-xs text-muted">
            ไม่พบข้อความที่ตรงกับ &ldquo;{searchQuery}&rdquo;
          </p>
        ) : (
          filteredItems.map((item, visibleIdx) => {
            const draftValue = drafts[item.originalIndex] ?? item.translatedText;
            const isDirty =
              drafts[item.originalIndex] !== undefined &&
              drafts[item.originalIndex] !== item.translatedText;
            const isActive =
              activeIndex === item.originalIndex ||
              (Boolean(selectedBubbleId) && item.bubbleId === selectedBubbleId);

            return (
              <div
                key={`${activePageUrl}-${item.originalIndex}`}
                data-testid={`text-block-card-${item.displayNumber}`}
                className={`rounded-xl border p-2.5 transition-colors ${
                  isActive
                    ? "border-primary/70 bg-primary/5"
                    : "border-border/70 bg-background/60 hover:border-border"
                }`}
              >
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`inline-flex h-5 min-w-6 items-center justify-center rounded-md px-1.5 text-[11px] font-bold ${
                        isActive
                          ? "bg-primary text-primary-content"
                          : "bg-surface-hover text-foreground"
                      }`}
                    >
                      #{item.displayNumber}
                    </span>
                    {item.bubble.speaker && (
                      <span className="truncate text-[11px] text-muted">
                        {item.bubble.speaker}
                      </span>
                    )}
                    {isDirty && (
                      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-400">
                        ยังไม่บันทึก
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveIndex(item.originalIndex);
                      focusBubbleOnCanvas(visibleIdx, item.bubbleId);
                    }}
                    title={`ชี้ตำแหน่งกล่อง #${item.displayNumber} บนภาพ`}
                    aria-label={`ชี้ตำแหน่งกล่อง #${item.displayNumber} บนภาพ`}
                    className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] text-muted hover:bg-surface-hover hover:text-primary-text transition-colors cursor-pointer shrink-0"
                  >
                    <Crosshair className="h-3 w-3" aria-hidden="true" />
                    <span>ดูบนภาพ</span>
                  </button>
                </div>

                {showOriginal && item.originalText && (
                  <p className="mb-1.5 rounded-lg bg-surface/80 px-2 py-1 text-[11px] leading-snug text-muted select-text break-words">
                    {item.originalText}
                  </p>
                )}

                <textarea
                  rows={Math.min(4, Math.max(2, Math.ceil(draftValue.length / 32)))}
                  value={draftValue}
                  aria-label={`คำแปลกล่องที่ ${item.displayNumber}`}
                  onFocus={() => setActiveIndex(item.originalIndex)}
                  onChange={(e) => {
                    const value = e.target.value;
                    setDrafts((prev) => ({
                      ...prev,
                      [item.originalIndex]: value,
                    }));
                  }}
                  onBlur={() => commitSingle(item)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                      e.preventDefault();
                      commitSingle(item);
                    }
                  }}
                  className="w-full resize-y rounded-lg border border-border/80 bg-background px-2.5 py-1.5 text-xs leading-relaxed text-foreground focus:border-primary/70 focus:outline-none focus:ring-2 focus:ring-primary/25"
                />
              </div>
            );
          })
        )}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between gap-2 border-t border-border/80 bg-background/70 px-3 py-2 text-[11px]">
        <span className="text-muted truncate">
          {justSaved
            ? "บันทึกคำแปลแล้ว ✓"
            : "Tab ข้ามกล่อง · Ctrl+Enter บันทึก"}
        </span>
        <button
          type="button"
          onClick={commitAllDirty}
          disabled={dirtyEntries.length === 0}
          className="inline-flex h-7 items-center gap-1 rounded-lg bg-primary px-2.5 text-xs font-semibold text-primary-content transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer shrink-0"
        >
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            บันทึก{dirtyEntries.length > 0 ? ` (${dirtyEntries.length})` : ""}
          </span>
        </button>
      </div>
    </aside>
  );
}
