// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  extractRateLimitClientKey,
  isCloudAuthRateLimited,
  recordCloudAuthFailure,
  _resetCloudAuthRateLimiterForTest,
} from "@/lib/server/authRateLimit";
import {
  InMemoryEphemeralStore,
  _resetServerEphemeralStoreForTest,
  setServerEphemeralStore,
} from "@/lib/server/ephemeralStore";
import { getOrCreatePairingToken } from "@/lib/server/pairing";
import { GET as cleanGet, POST as cleanPost } from "@/src/app/api/clean/[...path]/handler";
import {
  _getServerEpoch,
  _resetPublishedForTest,
  POST as publishBackPost,
} from "@/src/app/api/extension/publish-back/handler";
import { POST as settingsPost } from "@/src/app/api/extension/settings/handler";

describe("Backend Audit Remediation (BE-F02, BE-F03, BE-F06, BE-F08)", () => {
  afterEach(() => {
    _resetCloudAuthRateLimiterForTest();
    _resetPublishedForTest();
    _resetServerEphemeralStoreForTest();
    vi.restoreAllMocks();
  });

  it("BE-F02 & BE-F08: /api/clean proxy forwards x-request-id, Idempotency-Key, and aborts on client cancel", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const headers = new Headers(init?.headers as HeadersInit);
      expect(headers.get("x-request-id")).toBe("req-trace-99");
      expect(headers.get("idempotency-key")).toBe("idem-page-01");
      expect(init?.signal).toBeDefined();
      return new Response(JSON.stringify({ status: "ok" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    const okRes = await cleanPost(
      new Request("http://127.0.0.1:3000/api/clean/v1/jobs", {
        method: "POST",
        headers: {
          host: "127.0.0.1:3000",
          "x-request-id": "req-trace-99",
          "idempotency-key": "idem-page-01",
        },
        body: "payload",
      }),
      { params: Promise.resolve({ path: ["v1", "jobs"] }) },
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("x-request-id")).toBe("req-trace-99");
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const ac = new AbortController();
    ac.abort();
    const abortedRes = await cleanGet(
      new Request("http://127.0.0.1:3000/api/clean/v1/health", {
        method: "GET",
        headers: { host: "127.0.0.1:3000" },
        signal: ac.signal,
      }),
      { params: Promise.resolve({ path: ["v1", "health"] }) },
    );
    expect(abortedRes.status).toBe(499);
    expect(abortedRes.headers.get("x-request-id")).toBeTruthy();
  });

  it("BE-F03: authRateLimit prefers trusted proxy headers/rightmost hop and shares state via ServerEphemeralStore", () => {
    const reqSpoofed = new Request("https://app.example.com/api/translate", {
      headers: { "x-forwarded-for": "1.1.1.1, 198.51.100.77" },
    });
    expect(extractRateLimitClientKey(reqSpoofed)).toBe("198.51.100.77");

    const reqVercel = new Request("https://app.example.com/api/translate", {
      headers: {
        "x-forwarded-for": "1.1.1.1",
        "x-vercel-forwarded-for": "203.0.113.5",
      },
    });
    expect(extractRateLimitClientKey(reqVercel)).toBe("203.0.113.5");

    const shared = new InMemoryEphemeralStore();
    setServerEphemeralStore(shared);
    for (let i = 0; i < 3; i += 1) {
      recordCloudAuthFailure(reqVercel, { now: 10_000 + i });
    }
    expect(isCloudAuthRateLimited(reqVercel, { now: 10_005, maxFailures: 3 }).limited).toBe(true);
    expect(_getServerEpoch()).toMatch(/^epoch_/);
    // Verify publish-back epoch lives inside the shared ServerEphemeralStore
    expect(shared.get<string>("ext:pub:meta:epoch")).toBe(_getServerEpoch());
    expect(typeof publishBackPost).toBe("function");
  });

  it("BE-F06: /api/extension/settings blocks metadata SSRF URLs, oversized glossary, and oversized targetLang", async () => {
    const token = getOrCreatePairingToken();
    const baseHeaders = {
      host: "127.0.0.1:3000",
      origin: "http://127.0.0.1:3000",
      "content-type": "application/json",
      "x-superk-pairing-token": token,
    };

    const ssrfRes = await settingsPost(
      new NextRequest("http://127.0.0.1:3000/api/extension/settings", {
        method: "POST",
        headers: baseHeaders,
        body: JSON.stringify({ ocrServiceUrl: "http://169.254.169.254/latest" }),
      }),
    );
    expect(ssrfRes.status).toBe(400);

    const hugeGlossary = Array.from({ length: 300 }, (_, i) => ({
      source: `src-${i}`,
      target: `tgt-${i}`,
    }));
    const glossaryRes = await settingsPost(
      new NextRequest("http://127.0.0.1:3000/api/extension/settings", {
        method: "POST",
        headers: baseHeaders,
        body: JSON.stringify({ glossary: hugeGlossary }),
      }),
    );
    expect(glossaryRes.status).toBe(400);

    const longLangRes = await settingsPost(
      new NextRequest("http://127.0.0.1:3000/api/extension/settings", {
        method: "POST",
        headers: baseHeaders,
        body: JSON.stringify({ targetLang: "x".repeat(120) }),
      }),
    );
    expect(longLangRes.status).toBe(400);
  });
});
