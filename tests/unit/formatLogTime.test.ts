import { describe, it, expect } from "vitest";
import {
  formatLocalLogFilenameStamp,
  formatLocalLogTimestamp,
  formatLocalTimezoneOffset,
} from "@/lib/logger/formatLogTime";

function expectedLocalBase(date: Date, includeMs = false): string {
  const pad = (v: number, w = 2) => String(v).padStart(w, "0");
  const base =
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  return includeMs ? `${base}.${pad(date.getMilliseconds(), 3)}` : base;
}

describe("formatLogTime", () => {
  it("formats UTC isoTime as local wall-clock time with timezone offset", () => {
    const isoTime = "2026-12-26T17:32:22.456Z";
    const date = new Date(isoTime);
    const expectedOffset = formatLocalTimezoneOffset(date);

    expect(formatLocalLogTimestamp({ isoTime, timestamp: 1600000000000 })).toBe(
      `${expectedLocalBase(date)} ${expectedOffset}`,
    );
    expect(
      formatLocalLogTimestamp({ isoTime, timestamp: 1600000000000 }, { includeMs: true }),
    ).toBe(`${expectedLocalBase(date, true)} ${expectedOffset}`);
    expect(
      formatLocalLogTimestamp({ isoTime }, { includeOffset: false }),
    ).toBe(expectedLocalBase(date));
  });

  it("falls back to numeric timestamp when isoTime is missing or invalid", () => {
    const ts = Date.UTC(2026, 11, 26, 10, 15, 30, 789);
    const date = new Date(ts);
    const expectedOffset = formatLocalTimezoneOffset(date);

    expect(formatLocalLogTimestamp({ timestamp: ts })).toBe(
      `${expectedLocalBase(date)} ${expectedOffset}`,
    );
    expect(formatLocalLogTimestamp({ isoTime: "not-a-date", timestamp: ts })).toBe(
      `${expectedLocalBase(date)} ${expectedOffset}`,
    );
  });

  it("returns raw isoTime or empty string on completely invalid input", () => {
    expect(formatLocalLogTimestamp({ isoTime: "bad-iso" })).toBe("bad-iso");
    expect(formatLocalLogTimestamp("not-a-date")).toBe("");
    expect(formatLocalLogTimestamp({})).toBe("");
  });

  it("formats local filename stamp without colons or spaces", () => {
    const date = new Date(2026, 11, 27, 0, 32, 22);
    expect(formatLocalLogFilenameStamp(date)).toBe("2026-12-27-00-32-22");
  });
});
