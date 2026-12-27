import fs from "fs";
import os from "os";
import path from "path";
import type { LogCategory, LogEntry, LogLevel, LogSource } from "./types";
import { redactLogText, safeSerializeLogValue } from "./sanitize";

const LOGS_DIR = process.env.VITEST_WORKER_ID
  ? path.join(os.tmpdir(), "superk-vitest-logs")
  : path.resolve(process.cwd(), "logs");
const LOG_FILE = path.join(
  LOGS_DIR,
  process.env.VITEST_WORKER_ID
    ? `server.test-${process.env.VITEST_WORKER_ID}.log`
    : "server.log",
);
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
const INITIAL_TAIL_BYTES = 512 * 1024; // 512 KB tail window

export function getLogFilePath(): string {
  return LOG_FILE;
}

function ensureLogsDir(): void {
  try {
    if (!fs.existsSync(LOGS_DIR)) {
      fs.mkdirSync(LOGS_DIR, { recursive: true });
    }
  } catch (err) {
    console.error("[serverLogger] Failed to create logs directory:", err);
  }
}

function rotateIfNeeded(): void {
  try {
    if (fs.existsSync(LOG_FILE)) {
      const stats = fs.statSync(LOG_FILE);
      if (stats.size >= MAX_FILE_SIZE) {
        const backupFile = path.join(LOGS_DIR, "server.log.1");
        if (fs.existsSync(backupFile)) {
          fs.unlinkSync(backupFile);
        }
        fs.renameSync(LOG_FILE, backupFile);
      }
    }
  } catch (err) {
    console.error("[serverLogger] Failed to rotate log file:", err);
  }
}

export function writeServerLog(input: {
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
    source: input.source ?? "server",
    stack: input.stack ? redactLogText(input.stack) : undefined,
  };

  try {
    ensureLogsDir();
    rotateIfNeeded();
    const line = JSON.stringify(entry) + "\n";
    fs.appendFileSync(LOG_FILE, line, "utf8");
  } catch (err) {
    console.error("[serverLogger] Failed to append server log:", err);
  }

  return entry;
}

function readTailLines(filePath: string, limit: number): string[] {
  const fd = fs.openSync(filePath, "r");
  try {
    const fileSize = fs.fstatSync(fd).size;
    if (fileSize === 0) return [];

    let chunkSize = Math.min(fileSize, INITIAL_TAIL_BYTES);
    while (true) {
      const start = Math.max(0, fileSize - chunkSize);
      const length = fileSize - start;
      const buffer = Buffer.allocUnsafe(length);
      fs.readSync(fd, buffer, 0, length, start);
      const text = buffer.toString("utf8");
      const rawLines = text.split("\n");
      // If we started mid-file, discard the potentially partial first line.
      const lines = (start > 0 ? rawLines.slice(1) : rawLines).filter((line) => line.trim().length > 0);
      if (lines.length >= limit || start === 0) {
        return lines.slice(-limit);
      }
      chunkSize = Math.min(fileSize, chunkSize * 2);
    }
  } finally {
    fs.closeSync(fd);
  }
}

export function readRecentServerLogs(limit = 200): LogEntry[] {
  try {
    if (!fs.existsSync(LOG_FILE)) {
      return [];
    }
    const targetLines = readTailLines(LOG_FILE, Math.max(1, Math.trunc(limit)));
    const entries: LogEntry[] = [];

    for (const line of targetLines) {
      try {
        const parsed = JSON.parse(line) as LogEntry;
        entries.push(parsed);
      } catch {
        // Skip malformed lines
      }
    }
    return entries;
  } catch (err) {
    console.error("[serverLogger] Failed to read server logs:", err);
    return [];
  }
}

export function clearServerLogs(): void {
  try {
    if (fs.existsSync(LOG_FILE)) {
      fs.unlinkSync(LOG_FILE);
    }
    const backupFile = path.join(LOGS_DIR, "server.log.1");
    if (fs.existsSync(backupFile)) {
      fs.unlinkSync(backupFile);
    }
  } catch (err) {
    console.error("[serverLogger] Failed to clear server logs:", err);
  }
}
