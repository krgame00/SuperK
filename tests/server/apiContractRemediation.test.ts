// @vitest-environment node
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/src/proxy";
import {
  _resetSettingsForTest,
  updateSyncedExtensionSettings,
} from "@/lib/server/extensionSettingsStore";
import { resolveEffectiveTranslationContext } from "@/lib/server/geminiDispatch";
import { resolveDefaultCleanerUrl } from "@/lib/server/cleanerConfig";
import {
  extractResponseErrorMessage,
  formatApiErrorDetail,
} from "@/lib/http/extractErrorMessage";
import { inpaintCrop, CleaningClientError } from "@/lib/cleaning/client";
import {
  readTranslationResponse,
  TranslationRequestError,
} from "@/lib/translation/requestError";
import { sanitizeMangaTranslation } from "@/lib/translation/sanitizer";
import { POST as translatePost } from "@/src/app/api/translate/handler";
import { POST as modelsPost } from "@/src/app/api/translate/models/route";
import { POST as localModelsPost } from "@/src/app/api/translate/local-models/route";
import { POST as maskReviewPost } from "@/src/app/api/mask-review/route";
import { POST as storySummaryPost } from "@/src/app/api/story-summary/route";
import { GET as storageGet } from "@/src/app/api/system/storage/route";
import { GET as logsGet } from "@/src/app/api/system/logs/route";
import {
  _resetHandoffsForTest,
  POST as appendPost,
} from "@/src/app/api/extension/workspace/append/handler";
import {
  _resetPublishedForTest,
  GET as publishGet,
  POST as publishPost,
} from "@/src/app/api/extension/publish-back/handler";
import { getOrCreatePairingToken } from "@/lib/server/pairing";
import { writeServerLog, clearServerLogs } from "@/lib/logger/serverLogger";
import { createPageTargetIdentity } from "@/lib/translation/pageEligibility";
import { withReviewIdentity } from "@/lib/translation/qualityReview";
import { originalSourceFingerprint } from "@/lib/extension/sourceFingerprint";
import {
  TEST_CLEAN_DATA_URL,
  inspectedBackgroundEvidence,
} from "@/tests/helpers/extensionBackgroundEvidence";

const ONE_PIXEL_PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

describe("API Contract Remediation (F-API-01..F-API-11)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    _resetSettingsForTest();
    _resetHandoffsForTest();
    _resetPublishedForTest();
    clearServerLogs();
  });

  it("F-API-01/05: returns JSON error envelope for /api/* in proxy and sends cloudAccessToken from extension", async () => {
    vi.stubEnv("SUPERK_DEPLOY_MODE", "cloud");
    vi.stubEnv("SUPERK_ALLOWED_HOSTS", "super-k.example.com");
    vi.stubEnv("SUPERK_ACCESS_PASSWORD", "top-secret-cloud");

    const unauthApi = proxy(
      new NextRequest("https://super-k.example.com/api/translate", {
        method: "POST",
        headers: { host: "super-k.example.com" },
      }),
    );
    expect(unauthApi.status).toBe(401);
    expect(unauthApi.headers.get("content-type")).toContain("application/json");
    const errJson = (await unauthApi.json()) as { error: string; detail: string; code: string };
    expect(errJson.code).toBe("UNAUTHORIZED");
    expect(errJson.error).toBe(errJson.detail);

    // Chrome Extension SuperKServer attaches x-superk-access-token and fails fast on initial failed job.
    const calls: Array<{ url: string; headers?: Record<string, string> }> = [];
    const fetchMock = vi.fn(async (url: string, init?: { headers?: Record<string, string> }) => {
      calls.push({ url, headers: init?.headers });
      if (url.endsWith("/api/clean/v1/jobs")) {
        return Response.json({ job_id: "j-fail-0", status: "failed", error: "Immediate failure" });
      }
      return Response.json({ ok: true });
    });
    const ctx = vm.createContext({
      fetch: fetchMock,
      console,
      URL,
      FormData,
      Blob,
      Uint8Array,
      btoa,
      atob,
      setTimeout,
      clearTimeout,
      AbortSignal,
      Date,
    });
    vm.runInContext(readFileSync("chrome-extension/server.js", "utf8"), ctx);

    await ctx.SuperKServer.fetchSettings(
      "https://super-k.example.com/",
      "pair-1",
      "top-secret-cloud",
    );
    expect(calls[0]?.headers?.["x-superk-access-token"]).toBe("top-secret-cloud");
    expect(calls[0]?.headers?.["Authorization"]).toBe("Bearer pair-1");

    await expect(
      ctx.SuperKServer.inpaintImage(
        { base64: ONE_PIXEL_PNG_B64, mimeType: "image/png" },
        {
          serverUrl: "https://super-k.example.com",
          pairingToken: "pair-1",
          cloudAccessToken: "top-secret-cloud",
        },
      ),
    ).rejects.toThrow("Immediate failure");
    // Must not call /result when initial POST already returned status=failed
    expect(calls.some((c) => c.url.includes("/result"))).toBe(false);
  });

  it("F-API-02: geminiOnly ignores synced local modelPreference when omitted, while explicit local still rejects", async () => {
    updateSyncedExtensionSettings((cur) => ({
      ...cur,
      modelPreference: "local",
    }));

    const resolved = resolveEffectiveTranslationContext({ geminiOnly: true });
    expect(resolved.effectiveModelPreference).toBe("auto");

    const explicitRes = await maskReviewPost(
      new Request("http://127.0.0.1:3000/api/mask-review", {
        method: "POST",
        headers: { host: "127.0.0.1:3000", "content-type": "application/json" },
        body: JSON.stringify({
          imageBase64: ONE_PIXEL_PNG_B64,
          mimeType: "image/png",
          modelPreference: {
            engine: "local",
            baseUrl: "http://127.0.0.1:11434/v1",
            model: "qwen2.5vl",
          },
        }),
      }),
    );
    expect(explicitRes.status).toBe(400);
    expect((await explicitRes.json()).code).toBe("UNSUPPORTED_ENGINE");

    // Omitting modelPreference must succeed via Gemini auto even when synced settings use local
    vi.stubEnv("GEMINI_API_KEY", "AIzaSyTestMaskReviewKey1234567890");
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              finishReason: "STOP",
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      verdict: "good",
                      summary: "Mask ครอบคลุมครบถ้วน",
                      addBoxes: [],
                      protectBoxes: [],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const omittedRes = await maskReviewPost(
      new Request("http://127.0.0.1:3000/api/mask-review", {
        method: "POST",
        headers: { host: "127.0.0.1:3000", "content-type": "application/json" },
        body: JSON.stringify({
          imageBase64: ONE_PIXEL_PNG_B64,
          mimeType: "image/png",
        }),
      }),
    );
    expect(omittedRes.status).toBe(200);
    const omittedBody = (await omittedRes.json()) as { verdict?: string; summary?: string };
    expect(omittedBody.verdict).toBe("good");
  });

  it("F-API-03/09: resolves cleaner env consistently, forwards cleaner secret in /api/system/storage, and honors logs ?limit", async () => {
    vi.stubEnv("SUPERK_CLEANER_URL", "");
    vi.stubEnv("OCR_SERVICE_URL", "http://127.0.0.1:9876/");
    vi.stubEnv("SUPERK_CLEANER_SECRET", "cleaner-secret-xyz");
    expect(resolveDefaultCleanerUrl()).toBe("http://127.0.0.1:9876");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ status: "ok" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    await storageGet(
      new Request("http://127.0.0.1:3000/api/system/storage", {
        headers: { host: "127.0.0.1:3000" },
      }),
    );
    expect(fetchSpy).toHaveBeenCalledWith(
      "http://127.0.0.1:9876/v1/system/storage",
      expect.objectContaining({
        headers: expect.objectContaining({
          "x-superk-cleaner-secret": "cleaner-secret-xyz",
        }),
      }),
    );

    for (let i = 0; i < 6; i += 1) {
      writeServerLog({ level: "info", category: "system", message: `msg-${i}` });
    }
    const logsRes = await logsGet(
      new Request("http://127.0.0.1:3000/api/system/logs?limit=2", {
        headers: { host: "127.0.0.1:3000" },
      }),
    );
    expect(logsRes.status).toBe(200);
    const logsJson = (await logsRes.json()) as { entries: unknown[] };
    expect(logsJson.entries).toHaveLength(2);
  });

  it("F-API-05: formats FastAPI 422 array errors cleanly and parses plain-text errors without SyntaxError", async () => {
    const formatted = formatApiErrorDetail({
      detail: [{ loc: ["body", "cleaner"], msg: "Unknown cleaner" }],
    });
    expect(formatted).toBe("body.cleaner: Unknown cleaner");

    const plainResp = new Response("Authentication required", {
      status: 401,
      headers: { "content-type": "text/plain" },
    });
    expect(await extractResponseErrorMessage(plainResp, "fallback")).toBe("Authentication required");

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ detail: [{ loc: ["body", "mask"], msg: "field required" }] }),
        { status: 422, headers: { "content-type": "application/json" } },
      ),
    );
    await expect(
      inpaintCrop(new Blob(["a"], { type: "image/png" }), new Blob(["b"], { type: "image/png" })),
    ).rejects.toMatchObject({
      name: "CleaningClientError",
      status: 422,
      message: "body.mask: field required",
    } satisfies Partial<CleaningClientError>);

    await expect(
      readTranslationResponse(
        new Response("Unauthorized plain", {
          status: 401,
          headers: { "content-type": "text/plain" },
        }),
      ),
    ).rejects.toMatchObject({
      name: "TranslationRequestError",
      status: 401,
      message: "Unauthorized plain",
    } satisfies Partial<TranslationRequestError>);
  });

  it("F-API-05: story-summary returns 400 SAFETY_BLOCKED when Gemini blocks output", async () => {
    vi.stubEnv("GEMINI_API_KEY", "AIzaSyTestStorySummaryKey1234567890");
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          promptFeedback: { blockReason: "SAFETY" },
          candidates: [],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const res = await storySummaryPost(
      new Request("http://127.0.0.1:3000/api/story-summary", {
        method: "POST",
        headers: { host: "127.0.0.1:3000", "content-type": "application/json" },
        body: JSON.stringify({ lines: ["สวัสดี"], targetLang: "Thai" }),
      }),
    );
    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string; blockReason: string };
    expect(body.code).toBe("SAFETY_BLOCKED");
    expect(body.blockReason).toBe("SAFETY");
  });

  it("F-API-08: enforces 400 on non-string imageBase64, null models body, invalid workspace append pageUrl, and widens CJK sanitizer", async () => {
    const nonStrTranslate = await translatePost(
      new Request("http://127.0.0.1:3000/api/translate", {
        method: "POST",
        headers: { host: "127.0.0.1:3000", "content-type": "application/json" },
        body: JSON.stringify({ imageBase64: 12345, mimeType: "image/png" }),
      }),
    );
    expect(nonStrTranslate.status).toBe(400);

    const nullModels = await modelsPost(
      new Request("http://127.0.0.1:3000/api/translate/models", {
        method: "POST",
        headers: { host: "127.0.0.1:3000", "content-type": "application/json" },
        body: "null",
      }),
    );
    expect(nullModels.status).toBe(400);

    const badLocalModels = await localModelsPost(
      new Request("http://127.0.0.1:3000/api/translate/local-models", {
        method: "POST",
        headers: { host: "127.0.0.1:3000", "content-type": "application/json" },
        body: JSON.stringify({ baseUrl: 123 }),
      }),
    );
    expect(badLocalModels.status).toBe(400);

    const token = getOrCreatePairingToken();
    for (const badUrl of ["", "   ", "data:image/png;base64,AA=="]) {
      const appendRes = await appendPost(
        new NextRequest("http://127.0.0.1:3000/api/extension/workspace/append", {
          method: "POST",
          headers: {
            host: "127.0.0.1:3000",
            "content-type": "application/json",
            authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ pageUrl: badUrl }),
        }),
      );
      expect(appendRes.status).toBe(400);
    }

    // CJK Extension-A (\u3400) & Compatibility Ideograph (\uF900) stripped for Thai target
    const sanitized = sanitizeMangaTranslation("\u3400\uF900 สวัสดีครับ", "Thai");
    expect(sanitized.hasStrippedSourceEcho).toBe(true);
    expect(sanitized.cleanedText).toBe("สวัสดีครับ");
  });

  it("F-API-09: updating an existing key at publish-back cap 50 does not evict oldest entry p-0", async () => {
    const token = getOrCreatePairingToken();
    const sourceRevision = await originalSourceFingerprint(ONE_PIXEL_PNG_B64);
    const targetIdentity = createPageTargetIdentity("Thai")!;
    const bg = inspectedBackgroundEvidence(sourceRevision);
    const makePayload = (pageUrl: string) => ({
      pageUrl,
      targetIdentity,
      sourceRevision,
      cleanUrl: TEST_CLEAN_DATA_URL,
      ...bg,
      bubbles: [
        {
          t: "สวัสดี",
          original_text: "Hello",
          box: [0, 0, 100, 100],
          translationReview: withReviewIdentity(
            { status: "ok", sourceText: "Hello", reviewedText: "สวัสดี" },
            targetIdentity.targetId,
            sourceRevision,
          ),
        },
      ],
    });

    for (let i = 0; i < 50; i += 1) {
      const res = await publishPost(
        new NextRequest("http://127.0.0.1:3000/api/extension/publish-back", {
          method: "POST",
          headers: {
            host: "127.0.0.1:3000",
            "content-type": "application/json",
            authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(makePayload(`https://manga.test/p-${i}.png`)),
        }),
      );
      expect(res.status).toBe(200);
    }

    // Re-publish existing p-49 at capacity 50
    const updateRes = await publishPost(
      new NextRequest("http://127.0.0.1:3000/api/extension/publish-back", {
        method: "POST",
        headers: {
          host: "127.0.0.1:3000",
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(makePayload("https://manga.test/p-49.png")),
      }),
    );
    expect(updateRes.status).toBe(200);

    // p-0 must STILL be present!
    const checkP0 = await publishGet(
      new NextRequest(
        "http://127.0.0.1:3000/api/extension/publish-back?pageUrl=https%3A%2F%2Fmanga.test%2Fp-0.png",
        {
          method: "GET",
          headers: {
            host: "127.0.0.1:3000",
            authorization: `Bearer ${token}`,
          },
        },
      ),
    );
    expect(checkP0.status).toBe(200);
  });
});
