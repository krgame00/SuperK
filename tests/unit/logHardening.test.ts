import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clearLogs, logInfo } from "@/lib/logger/clientLogger";
import { redactLogText, safeSerializeLogValue } from "@/lib/logger/sanitize";
import {
  clearServerLogs,
  readRecentServerLogs,
  writeServerLog,
} from "@/lib/logger/serverLogger";
import { DELETE, GET } from "@/src/app/api/system/logs/route";

const mockStorage = (() => {
  const values = new Map<string, string>();
  const setItem = vi.fn((key: string, value: string) => {
    values.set(key, String(value));
  });
  return {
    setItemSpy: setItem,
    storage: {
      get length() {
        return values.size;
      },
      clear: () => values.clear(),
      getItem: (key: string) => values.get(key) ?? null,
      key: (index: number) => [...values.keys()][index] ?? null,
      removeItem: (key: string) => {
        values.delete(key);
      },
      setItem,
    } satisfies Storage,
  };
})();

describe("log hardening (redaction, safe serialization, debounce, local guard)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockStorage.storage.clear();
    mockStorage.setItemSpy.mockClear();
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: mockStorage.storage,
    });
    if (typeof window !== "undefined") {
      Object.defineProperty(window, "localStorage", {
        configurable: true,
        value: mockStorage.storage,
      });
    }
    clearLogs();
    clearServerLogs();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("redacts secrets, truncates base64/data URLs, and handles circular/BigInt values", () => {
    const circular: Record<string, unknown> = {
      apiKey: "AIzaSySecretKey123456789012345",
      authorization: "Bearer super-secret-token-value",
      imageBase64: "A".repeat(500),
      big: BigInt("9007199254740993"),
    };
    circular.self = circular;

    const sanitized = safeSerializeLogValue(circular) as Record<string, unknown>;
    expect(sanitized.apiKey).toBe("[REDACTED]");
    expect(sanitized.authorization).toBe("[REDACTED]");
    expect(String(sanitized.imageBase64)).toContain("[Truncated imageBase64");
    expect(sanitized.big).toBe("9007199254740993");
    expect(sanitized.self).toBe("[Circular]");

    expect(redactLogText("Failed with AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz")).toContain(
      "[REDACTED_API_KEY]",
    );
  });

  it("writes circular/secret server logs safely and tail-reads the latest N entries", () => {
    const circ: Record<string, unknown> = { token: "top-secret", big: BigInt(42) };
    circ.loop = circ;

    writeServerLog({
      level: "warn",
      category: "translate",
      message: "Key AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz failed",
      details: circ,
    });
    for (let i = 0; i < 5; i += 1) {
      writeServerLog({ level: "info", category: "system", message: `msg-${i}` });
    }

    const latest3 = readRecentServerLogs(3);
    expect(latest3.map((e) => e.message)).toEqual(["msg-2", "msg-3", "msg-4"]);

    const all = readRecentServerLogs(10);
    expect(all[0].message).toContain("[REDACTED_API_KEY]");
    expect((all[0].details as Record<string, unknown>).token).toBe("[REDACTED]");
    expect((all[0].details as Record<string, unknown>).loop).toBe("[Circular]");
  });

  it("debounces clientLogger localStorage writes across burst log calls", () => {
    for (let i = 0; i < 10; i += 1) {
      logInfo("translate", `burst-${i}`);
    }
    expect(mockStorage.setItemSpy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(300);
    expect(mockStorage.setItemSpy).toHaveBeenCalledTimes(1);
  });

  it("enforces requireLocalRequest on /api/system/logs", async () => {
    const foreignGet = new Request("http://localhost:3000/api/system/logs", {
      method: "GET",
      headers: { origin: "https://evil.example" },
    });
    expect((await GET(foreignGet)).status).toBe(403);

    const foreignDelete = new Request("http://localhost:3000/api/system/logs", {
      method: "DELETE",
      headers: { origin: "https://evil.example" },
    });
    expect((await DELETE(foreignDelete)).status).toBe(403);
  });

  it("redacts Basic auth, OpenAI-style sk- keys, and x-superk secret headers (FND-06)", () => {
    expect(redactLogText("Auth Basic dXNlcjpwYXNzMTIz failed")).toBe(
      "Auth Basic [REDACTED] failed",
    );
    expect(redactLogText("OpenAI key sk-1234567890abcdefghijkl failed")).toBe(
      "OpenAI key [REDACTED_API_KEY] failed",
    );
    const headerRedacted = safeSerializeLogValue({
      "x-superk-cleaner-secret": "sec-1",
      "x-superk-access-token": "acc-1",
      "x-superk-pairing-token": "pair-1",
    }) as Record<string, unknown>;
    expect(headerRedacted["x-superk-cleaner-secret"]).toBe("[REDACTED]");
    expect(headerRedacted["x-superk-access-token"]).toBe("[REDACTED]");
    expect(headerRedacted["x-superk-pairing-token"]).toBe("[REDACTED]");
  });
});
