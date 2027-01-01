import type { LogCategory, LogEntry, LogLevel, LogSource } from "./types";
import { redactLogText, safeSerializeLogValue } from "./sanitize";
import { formatLocalLogTimestamp } from "./formatLogTime";

const STORAGE_KEY = "superk_system_logs";
const DEFAULT_MAX_ENTRIES = 500;
const PERSIST_DEBOUNCE_MS = 250;
const MAX_LOG_AGE_MS = 7 * 24 * 60 * 60 * 1000;

class ClientLogger {
  private entries: LogEntry[] = [];
  private maxEntries: number = DEFAULT_MAX_ENTRIES;
  private subscribers: Set<(entry: LogEntry) => void> = new Set();
  private isBrowser: boolean;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.isBrowser = typeof window !== "undefined";
    this.hydrateFromStorage();
    this.setupGlobalHandlers();
  }

  public setMaxEntries(max: number): void {
    this.maxEntries = Math.max(10, max);
    if (this.entries.length > this.maxEntries) {
      this.entries = this.entries.slice(this.entries.length - this.maxEntries);
    }
  }

  private pruneExpiredEntries(entries: LogEntry[], nowMs: number = Date.now()): LogEntry[] {
    const cutoff = nowMs - MAX_LOG_AGE_MS;
    return entries.filter((entry) => typeof entry?.timestamp !== "number" || entry.timestamp >= cutoff);
  }

  private hydrateFromStorage(): void {
    if (!this.isBrowser) return;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.entries = this.pruneExpiredEntries(parsed as LogEntry[]).slice(-this.maxEntries);
        }
      }
    } catch {
      // Storage unavailable or invalid JSON
    }
  }

  private flushToStorage(): void {
    if (this.persistTimer !== null) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    if (!this.isBrowser) return;
    try {
      // Keep only non-expired last 100 entries in localStorage to avoid quota limits
      this.entries = this.pruneExpiredEntries(this.entries);
      const toStore = this.entries.slice(-100);
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(toStore));
    } catch {
      // Ignore quota errors
    }
  }

  private schedulePersistToStorage(): void {
    if (!this.isBrowser) return;
    if (this.persistTimer !== null) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.flushToStorage();
    }, PERSIST_DEBOUNCE_MS);
  }

  private setupGlobalHandlers(): void {
    if (!this.isBrowser) return;

    window.addEventListener("error", (event) => {
      this.log({
        level: "error",
        category: "system",
        message: event.message || "Uncaught window error",
        details: {
          filename: event.filename,
          lineno: event.lineno,
          colno: event.colno,
        },
        stack: event.error?.stack,
        source: "client",
      });
    });

    window.addEventListener("unhandledrejection", (event) => {
      const reason = event.reason;
      const message =
        typeof reason === "string"
          ? reason
          : reason?.message || "Unhandled Promise Rejection";
      const stack = reason?.stack;
      this.log({
        level: "error",
        category: "system",
        message,
        details: reason && typeof reason === "object" ? safeSerializeLogValue(reason) : undefined,
        stack,
        source: "client",
      });
    });

    window.addEventListener("pagehide", () => {
      if (this.persistTimer !== null) {
        this.flushToStorage();
      }
    });

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden" && this.persistTimer !== null) {
          this.flushToStorage();
        }
      });
    }
  }

  public log(input: {
    level: LogLevel;
    category: LogCategory;
    message: string;
    details?: unknown;
    source?: LogSource;
    stack?: string;
  }): LogEntry {
    const now = Date.now();
    const entry: LogEntry = {
      id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: now,
      isoTime: new Date(now).toISOString(),
      level: input.level,
      category: input.category,
      message: redactLogText(input.message),
      details: input.details !== undefined ? safeSerializeLogValue(input.details) : undefined,
      source: input.source ?? "client",
      stack: input.stack ? redactLogText(input.stack) : undefined,
    };

    this.entries.push(entry);
    if (this.entries.length > this.maxEntries) {
      this.entries.shift();
    }

    this.schedulePersistToStorage();

    for (const listener of this.subscribers) {
      try {
        listener(entry);
      } catch {}
    }

    return entry;
  }

  public getEntries(): LogEntry[] {
    return [...this.entries];
  }

  public clear(): void {
    if (this.persistTimer !== null) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    this.entries = [];
    if (this.isBrowser) {
      try {
        window.localStorage.removeItem(STORAGE_KEY);
      } catch {}
    }
  }

  public subscribe(callback: (entry: LogEntry) => void): () => void {
    this.subscribers.add(callback);
    return () => {
      this.subscribers.delete(callback);
    };
  }

  public exportAsText(): string {
    return this.entries
      .map((e) => {
        const time = formatLocalLogTimestamp(e, { includeMs: true });
        const detailsStr = e.details ? `\nDetails: ${JSON.stringify(e.details, null, 2)}` : "";
        const stackStr = e.stack ? `\nStack: ${e.stack}` : "";
        return `[${time}] [${e.level.toUpperCase()}] [${e.category}] ${e.message}${detailsStr}${stackStr}`;
      })
      .join("\n\n");
  }

  public exportAsJson(): string {
    return JSON.stringify(this.entries, null, 2);
  }
}

export const clientLogger = new ClientLogger();

export const logError = (category: LogCategory, message: string, details?: unknown, stack?: string) =>
  clientLogger.log({ level: "error", category, message, details, stack, source: "client" });

export const logWarn = (category: LogCategory, message: string, details?: unknown) =>
  clientLogger.log({ level: "warn", category, message, details, source: "client" });

export const logInfo = (category: LogCategory, message: string, details?: unknown) =>
  clientLogger.log({ level: "info", category, message, details, source: "client" });

export const logDebug = (category: LogCategory, message: string, details?: unknown) =>
  clientLogger.log({ level: "debug", category, message, details, source: "client" });

export const getLogs = () => clientLogger.getEntries();
export const clearLogs = () => clientLogger.clear();
export const subscribeLogs = (fn: (entry: LogEntry) => void) => clientLogger.subscribe(fn);
export const exportLogsAsText = () => clientLogger.exportAsText();
export const exportLogsAsJson = () => clientLogger.exportAsJson();
