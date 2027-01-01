import { scopedStorageKey } from "./storage/activeProjectScope";

export type StoryContextWindowSize = 0 | 1 | 2 | 3;

export interface PageDialogueLine {
  speaker?: string;
  text: string;
  sourceText?: string;
}

export interface PageDialogueMemory {
  pageIndex: number;
  pageKey: string;
  lines: PageDialogueLine[];
  updatedAt: number;
}

export interface StoryContextState {
  enabled: boolean;
  storySummary: string;
  windowSize: StoryContextWindowSize;
  pages: Record<string, PageDialogueMemory>;
}

export interface BuildStoryContextPromptOptions {
  maxLines?: number;
  maxChars?: number;
}

export const STORY_CONTEXT_STORAGE_KEY = "superk:story-context";
export function getStoryContextStorageKey(projectId?: string): string {
  return scopedStorageKey(STORY_CONTEXT_STORAGE_KEY, projectId);
}
export const STORY_SUMMARY_MAX_CHARS = 600;
export const DEFAULT_STORY_WINDOW_SIZE: StoryContextWindowSize = 2;
export const DEFAULT_PROMPT_MAX_LINES = 24;
export const DEFAULT_PROMPT_MAX_CHARS = 2400;

function getSafeStorage(): Storage | null {
  try {
    if (typeof globalThis !== "undefined" && globalThis.localStorage) {
      return globalThis.localStorage;
    }
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function clampStorySummary(summary: string): string {
  const trimmed = summary.trim();
  if (trimmed.length <= STORY_SUMMARY_MAX_CHARS) {
    return trimmed;
  }
  return trimmed.slice(0, STORY_SUMMARY_MAX_CHARS).trimEnd();
}

export function clampWindowSize(value: unknown): StoryContextWindowSize {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_STORY_WINDOW_SIZE;
  }
  const rounded = Math.round(value);
  if (rounded <= 0) return 0;
  if (rounded === 1) return 1;
  if (rounded === 2) return 2;
  return 3;
}

function sanitizeDialogueLines(rawLines: unknown): PageDialogueLine[] {
  if (!Array.isArray(rawLines)) return [];
  const result: PageDialogueLine[] = [];
  for (const item of rawLines) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const text = typeof record.text === "string" ? record.text.trim() : "";
    if (!text) continue;
    const speaker =
      typeof record.speaker === "string" ? record.speaker.trim() : "";
    const sourceText =
      typeof record.sourceText === "string" ? record.sourceText.trim() : "";
    result.push({
      ...(speaker ? { speaker } : {}),
      text,
      ...(sourceText ? { sourceText } : {}),
    });
  }
  return result;
}

export function compactStoryPageKey(rawKey: string, pageIndex: number): string {
  const trimmed = rawKey.trim();
  if (!trimmed.startsWith("data:") || trimmed.length <= 256) return trimmed;
  let hash = 0x811c9dc5;
  for (let i = 0; i < trimmed.length; i++) {
    hash ^= trimmed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `data-page:${pageIndex}:${(hash >>> 0).toString(16)}`;
}

function sanitizePageMemory(
  key: string,
  raw: unknown,
): PageDialogueMemory | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const pageIndex =
    typeof record.pageIndex === "number" &&
    Number.isInteger(record.pageIndex) &&
    record.pageIndex >= 0
      ? record.pageIndex
      : null;
  if (pageIndex === null) return null;

  const rawPageKey =
    typeof record.pageKey === "string" && record.pageKey.trim()
      ? record.pageKey.trim()
      : key.trim();
  if (!rawPageKey) return null;
  const pageKey = compactStoryPageKey(rawPageKey, pageIndex);

  const updatedAt =
    typeof record.updatedAt === "number" && Number.isFinite(record.updatedAt)
      ? record.updatedAt
      : 0;

  return {
    pageIndex,
    pageKey,
    lines: sanitizeDialogueLines(record.lines),
    updatedAt,
  };
}

export function createDefaultStoryContextState(): StoryContextState {
  return {
    enabled: false,
    storySummary: "",
    windowSize: DEFAULT_STORY_WINDOW_SIZE,
    pages: {},
  };
}

export function sanitizeStoryContextState(raw: unknown): StoryContextState {
  const fallback = createDefaultStoryContextState();
  if (!raw || typeof raw !== "object") return fallback;
  const record = raw as Record<string, unknown>;
  const pages: Record<string, PageDialogueMemory> = {};
  if (record.pages && typeof record.pages === "object") {
    for (const [key, value] of Object.entries(
      record.pages as Record<string, unknown>,
    )) {
      const sanitized = sanitizePageMemory(key, value);
      if (sanitized) {
        pages[sanitized.pageKey] = sanitized;
      }
    }
  }
  return {
    enabled: typeof record.enabled === "boolean" ? record.enabled : fallback.enabled,
    storySummary:
      typeof record.storySummary === "string"
        ? clampStorySummary(record.storySummary)
        : fallback.storySummary,
    windowSize: clampWindowSize(record.windowSize),
    pages,
  };
}

export function loadStoryContextState(projectId?: string): StoryContextState {
  const storage = getSafeStorage();
  if (!storage) return createDefaultStoryContextState();
  try {
    const raw = storage.getItem(getStoryContextStorageKey(projectId));
    if (!raw) return createDefaultStoryContextState();
    return sanitizeStoryContextState(JSON.parse(raw));
  } catch {
    return createDefaultStoryContextState();
  }
}

export function saveStoryContextState(
  state: StoryContextState,
  projectId?: string,
): StoryContextState {
  const sanitized = sanitizeStoryContextState(state);
  const storage = getSafeStorage();
  if (storage) {
    try {
      storage.setItem(getStoryContextStorageKey(projectId), JSON.stringify(sanitized));
    } catch {
      // Ignore storage quota or private-mode errors gracefully.
    }
  }
  return sanitized;
}

export function clearStoryContextStorage(projectId?: string): void {
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    storage.removeItem(getStoryContextStorageKey(projectId));
  } catch {
    // Ignore storage removal errors.
  }
}

export function updateStoryContextSettings(
  patch: Partial<Pick<StoryContextState, "enabled" | "storySummary" | "windowSize">>,
  projectId?: string,
): StoryContextState {
  const current = loadStoryContextState(projectId);
  return saveStoryContextState({
    ...current,
    ...patch,
    storySummary:
      patch.storySummary !== undefined
        ? clampStorySummary(patch.storySummary)
        : current.storySummary,
    windowSize:
      patch.windowSize !== undefined
        ? clampWindowSize(patch.windowSize)
        : current.windowSize,
  }, projectId);
}

export function upsertPageMemory(
  state: StoryContextState,
  entry: Omit<PageDialogueMemory, "updatedAt"> & { updatedAt?: number },
): StoryContextState {
  const rawPageKey = entry.pageKey.trim();
  if (!rawPageKey || !Number.isInteger(entry.pageIndex) || entry.pageIndex < 0) {
    return state;
  }
  const pageKey = compactStoryPageKey(rawPageKey, entry.pageIndex);
  const sanitizedLines = sanitizeDialogueLines(entry.lines);
  const nextPage: PageDialogueMemory = {
    pageIndex: entry.pageIndex,
    pageKey,
    lines: sanitizedLines,
    updatedAt:
      typeof entry.updatedAt === "number" && Number.isFinite(entry.updatedAt)
        ? entry.updatedAt
        : Date.now(),
  };
  return {
    ...state,
    pages: {
      ...state.pages,
      [pageKey]: nextPage,
    },
  };
}

export function upsertStoredPageMemory(
  entry: Omit<PageDialogueMemory, "updatedAt"> & { updatedAt?: number },
  projectId?: string,
): StoryContextState {
  const current = loadStoryContextState(projectId);
  const next = upsertPageMemory(current, entry);
  return saveStoryContextState(next, projectId);
}

export function removePageMemory(
  state: StoryContextState,
  pageKey: string,
): StoryContextState {
  if (!(pageKey in state.pages)) return state;
  const nextPages = { ...state.pages };
  delete nextPages[pageKey];
  return {
    ...state,
    pages: nextPages,
  };
}

export function clearStoryContextPages(
  state: StoryContextState,
): StoryContextState {
  return {
    ...state,
    pages: {},
  };
}

/**
 * Removes deleted pages from story memory and re-indexes remaining entries to
 * match the current workspace page order (ML-F07).
 */
export function reconcileStoryContextPages(
  state: StoryContextState,
  orderedPageUrls: readonly string[],
): StoryContextState {
  const indexByKey = new Map<string, { pageIndex: number; pageKey: string }>();
  for (let i = 0; i < orderedPageUrls.length; i++) {
    const raw = orderedPageUrls[i]?.trim();
    if (!raw) continue;
    const key = compactStoryPageKey(raw, i);
    indexByKey.set(raw, { pageIndex: i, pageKey: key });
    indexByKey.set(key, { pageIndex: i, pageKey: key });
  }
  const nextPages: Record<string, PageDialogueMemory> = {};
  for (const [storedKey, entry] of Object.entries(state.pages)) {
    const match = indexByKey.get(storedKey) ?? indexByKey.get(entry.pageKey);
    if (!match) continue;
    nextPages[match.pageKey] = {
      ...entry,
      pageIndex: match.pageIndex,
      pageKey: match.pageKey,
    };
  }
  return {
    ...state,
    pages: nextPages,
  };
}

export function shouldUseSequentialBatch(
  state: Pick<StoryContextState, "enabled" | "windowSize">,
): boolean {
  return Boolean(state.enabled && state.windowSize > 0);
}

export function selectPreviousPageMemories(
  state: StoryContextState,
  currentPageIndex: number,
): PageDialogueMemory[] {
  if (!state.enabled || state.windowSize <= 0 || currentPageIndex <= 0) {
    return [];
  }
  const minPageIndex = Math.max(0, currentPageIndex - state.windowSize);
  return Object.values(state.pages)
    .filter(
      (page) =>
        page.pageIndex >= minPageIndex &&
        page.pageIndex < currentPageIndex &&
        page.lines.length > 0,
    )
    .sort((a, b) =>
      a.pageIndex !== b.pageIndex
        ? a.pageIndex - b.pageIndex
        : a.pageKey.localeCompare(b.pageKey),
    );
}

function formatDialogueLine(line: PageDialogueLine): string {
  const text = line.text.trim();
  const speaker = line.speaker?.trim();
  return speaker ? `- ${speaker}: ${text}` : `- ${text}`;
}

interface IndexedPromptLine {
  pageIndex: number;
  formatted: string;
}

function formatPreviousPagesSection(
  pages: PageDialogueMemory[],
  maxLines: number,
  maxChars: number,
): string {
  if (pages.length === 0 || maxLines <= 0 || maxChars <= 0) {
    return "";
  }

  const flattened: IndexedPromptLine[] = [];
  for (const page of pages) {
    for (const line of page.lines) {
      const formatted = formatDialogueLine(line);
      if (formatted) {
        flattened.push({ pageIndex: page.pageIndex, formatted });
      }
    }
  }
  if (flattened.length === 0) return "";

  // Drop oldest lines first so the trailing lines of page N-1 are always preserved.
  const lineCapped =
    flattened.length > maxLines
      ? flattened.slice(flattened.length - maxLines)
      : flattened;

  const keptReversed: IndexedPromptLine[] = [];
  let charBudgetUsed = 0;
  let lastPageIndex: number | null = null;

  for (let i = lineCapped.length - 1; i >= 0; i--) {
    const item = lineCapped[i];
    const headerOverhead =
      item.pageIndex !== lastPageIndex
        ? `[Page ${item.pageIndex + 1}]\n`.length
        : 0;
    const lineCost = item.formatted.length + 1 + headerOverhead;

    if (charBudgetUsed + lineCost > maxChars) {
      if (keptReversed.length === 0) {
        const header = `[Page ${item.pageIndex + 1}]\n`;
        const available = Math.max(0, maxChars - header.length);
        if (available > 0) {
          keptReversed.push({
            pageIndex: item.pageIndex,
            formatted: item.formatted.slice(0, available).trimEnd(),
          });
        }
      }
      break;
    }

    keptReversed.push(item);
    charBudgetUsed += lineCost;
    lastPageIndex = item.pageIndex;
  }

  if (keptReversed.length === 0) return "";
  keptReversed.reverse();

  const outputLines: string[] = [];
  let activePageIndex: number | null = null;
  for (const item of keptReversed) {
    if (item.pageIndex !== activePageIndex) {
      outputLines.push(`[Page ${item.pageIndex + 1}]`);
      activePageIndex = item.pageIndex;
    }
    outputLines.push(item.formatted);
  }
  return outputLines.join("\n");
}

export function buildStoryContextPrompt(
  state: StoryContextState,
  currentPageIndex: number,
  options?: BuildStoryContextPromptOptions,
): string {
  if (!state.enabled) return "";

  const summary = clampStorySummary(state.storySummary);
  const maxLines = Math.max(
    0,
    Math.floor(options?.maxLines ?? DEFAULT_PROMPT_MAX_LINES),
  );
  const maxChars = Math.max(
    0,
    Math.floor(options?.maxChars ?? DEFAULT_PROMPT_MAX_CHARS),
  );

  const previousPages = selectPreviousPageMemories(state, currentPageIndex);
  const previousDialogueBlock = formatPreviousPagesSection(
    previousPages,
    maxLines,
    maxChars,
  );

  if (!summary && !previousDialogueBlock) {
    return "";
  }

  const sections: string[] = [
    "[STORY CONTEXT — Priority: Glossary & Pronoun Matrix > Previous Pages Dialogue > Story Summary]",
  ];
  if (summary) {
    sections.push(`Story Summary:\n${summary}`);
  }
  if (previousDialogueBlock) {
    sections.push(`Previous Pages Dialogue:\n${previousDialogueBlock}`);
  }
  return sections.join("\n\n");
}

export interface BubbleDialogueSource {
  t?: string;
  translated?: string;
  original_text?: string;
  deleted?: boolean;
  hidden?: boolean;
  speaker?: string;
}

export function extractPageDialogueLinesFromBubbles(
  bubbles: ReadonlyArray<BubbleDialogueSource>,
): PageDialogueLine[] {
  const lines: PageDialogueLine[] = [];
  for (const bubble of bubbles) {
    if (bubble.deleted || bubble.hidden) continue;
    const text = (bubble.t || bubble.translated || "").trim();
    if (!text) continue;
    const speaker = typeof bubble.speaker === "string" ? bubble.speaker.trim() : "";
    const sourceText =
      typeof bubble.original_text === "string" ? bubble.original_text.trim() : "";
    lines.push({
      ...(speaker ? { speaker } : {}),
      text,
      ...(sourceText ? { sourceText } : {}),
    });
  }
  return lines;
}

export function syncPageMemoryFromBubbles(
  pageIndex: number,
  pageKey: string,
  bubbles: ReadonlyArray<BubbleDialogueSource>,
  projectId?: string,
): StoryContextState | null {
  const normalizedKey = pageKey.trim();
  if (!normalizedKey || !Number.isInteger(pageIndex) || pageIndex < 0) {
    return null;
  }
  const lines = extractPageDialogueLinesFromBubbles(bubbles);
  return upsertStoredPageMemory({
    pageIndex,
    pageKey: normalizedKey,
    lines,
  }, projectId);
}

export function composeTranslationContext(
  baseContext: string,
  currentPageIndex: number,
  options?: BuildStoryContextPromptOptions,
  projectId?: string,
): string {
  const state = loadStoryContextState(projectId);
  if (!state.enabled) {
    return baseContext;
  }
  const storyPrompt = buildStoryContextPrompt(state, currentPageIndex, options);
  if (storyPrompt) {
    return storyPrompt;
  }
  if (state.windowSize === 0) {
    return "";
  }
  return baseContext;
}
