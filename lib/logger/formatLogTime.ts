export interface LogTimeInput {
  timestamp?: number;
  isoTime?: string;
}

export interface FormatLocalLogTimeOptions {
  includeMs?: boolean;
  includeOffset?: boolean;
}

function pad(value: number, width = 2): string {
  return String(value).padStart(width, "0");
}

/**
 * Resolves a valid Date from a log entry or raw time value.
 * Prefers valid `isoTime` over `timestamp` for objects so display matches stored ISO text.
 */
export function resolveLogDate(
  input: LogTimeInput | Date | number | string,
): Date | null {
  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? null : input;
  }
  if (typeof input === "number" || typeof input === "string") {
    const parsed = new Date(input);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (input && typeof input === "object") {
    if (typeof input.isoTime === "string" && input.isoTime.trim().length > 0) {
      const parsedIso = new Date(input.isoTime);
      if (!Number.isNaN(parsedIso.getTime())) {
        return parsedIso;
      }
    }
    if (typeof input.timestamp === "number" && Number.isFinite(input.timestamp)) {
      const parsedTs = new Date(input.timestamp);
      if (!Number.isNaN(parsedTs.getTime())) {
        return parsedTs;
      }
    }
  }
  return null;
}

export function formatLocalTimezoneOffset(date: Date): string {
  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const absMinutes = Math.abs(offsetMinutes);
  const hours = Math.floor(absMinutes / 60);
  const minutes = absMinutes % 60;
  return `${sign}${pad(hours)}:${pad(minutes)}`;
}

export function formatLocalLogTimestamp(
  input: LogTimeInput | Date | number | string,
  options: FormatLocalLogTimeOptions = {},
): string {
  const { includeMs = false, includeOffset = true } = options;
  const date = resolveLogDate(input);
  if (!date) {
    if (input && typeof input === "object" && "isoTime" in input && typeof input.isoTime === "string") {
      return input.isoTime;
    }
    return "";
  }

  const base =
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  const withMs = includeMs ? `${base}.${pad(date.getMilliseconds(), 3)}` : base;
  return includeOffset ? `${withMs} ${formatLocalTimezoneOffset(date)}` : withMs;
}

export function formatLocalLogFilenameStamp(date: Date = new Date()): string {
  const resolved = resolveLogDate(date) ?? new Date();
  return (
    `${resolved.getFullYear()}-${pad(resolved.getMonth() + 1)}-${pad(resolved.getDate())}-` +
    `${pad(resolved.getHours())}-${pad(resolved.getMinutes())}-${pad(resolved.getSeconds())}`
  );
}
