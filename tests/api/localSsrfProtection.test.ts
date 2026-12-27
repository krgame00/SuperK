// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import { probeLocalEngine } from "@/lib/server/localEngine";
import { requestOpenAICompatible } from "@/lib/server/openAiCompatibleRequest";
import { POST as storySummaryRoute } from "@/src/app/api/story-summary/route";
import { POST as localModelsRoute } from "@/src/app/api/translate/local-models/route";
import { POST as translateImageRoute } from "@/src/app/api/translate/route";
import { POST as translateTextRoute } from "@/src/app/api/translate-text/route";

const SENTINEL_KEY = "superk-ssrf-sentinel-key";
const buildUrl = (scheme: string, host: string, path = "/v1") => `${scheme}://${host}${path}`;
const LOCAL_BASE_URL = buildUrl("http", "127.0.0.1:11434");
const SSRF_METADATA_URL = buildUrl("http", "169.254.169.254", "/latest/meta-data/");
const LOCALHOST_API = (route: string) => buildUrl("http", "localhost", route);

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("redirect bypass protection", () => {
  it("passes redirect: 'error' in probeLocalEngine and rejects 302 redirect attempts", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(
      new TypeError("redirect mode is set to error"),
    );

    const result = await probeLocalEngine({
      baseUrl: LOCAL_BASE_URL,
      apiKey: SENTINEL_KEY,
      fetchImpl,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [, init] = fetchImpl.mock.calls[0];
    expect(init?.redirect).toBe("error");
    expect(result).toMatchObject({ ok: false, code: "LOCAL_UNREACHABLE" });
    if (!result.ok) {
      expect(result.error).not.toContain(SENTINEL_KEY);
    }
  });

  it("passes redirect: 'error' in requestOpenAICompatible", async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({ choices: [{ message: { content: "{}" } }] }, { status: 200 }),
    );

    await requestOpenAICompatible({
      baseUrl: LOCAL_BASE_URL,
      apiKey: SENTINEL_KEY,
      model: "qwen3-vl:8b",
      payload: { messages: [{ role: "user", content: "hi" }] },
      fetchImpl,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [, init] = fetchImpl.mock.calls[0];
    expect(init?.redirect).toBe("error");
  });
});

describe("pre-fetch SSRF blocking across all 4 local routes", () => {
  it("blocks /api/translate/local-models before fetch() and does not leak apiKey", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const res = await localModelsRoute(
      new Request(LOCALHOST_API("/api/translate/local-models"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ baseUrl: SSRF_METADATA_URL, apiKey: SENTINEL_KEY }),
      }),
    );

    expect(res.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
    const rawBody = await res.text();
    expect(rawBody).not.toContain(SENTINEL_KEY);
  });

  it("blocks /api/story-summary before fetch() and does not leak apiKey", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const res = await storySummaryRoute(
      new Request(LOCALHOST_API("/api/story-summary"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          lines: ["สวัสดีครับ"],
          targetLang: "Thai",
          apiKey: SENTINEL_KEY,
          modelPreference: {
            engine: "local",
            baseUrl: SSRF_METADATA_URL,
            model: "qwen3-vl:8b",
            apiKey: SENTINEL_KEY,
          },
        }),
      }),
    );

    expect(res.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
    const rawBody = await res.text();
    expect(rawBody).not.toContain(SENTINEL_KEY);
  });

  it("blocks /api/translate-text before fetch() and does not leak apiKey", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const res = await translateTextRoute(
      new Request(LOCALHOST_API("/api/translate-text"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          bubbles: [{ t: "hello", box: [0, 0, 100, 100] }],
          targetLang: "Thai",
          apiKey: SENTINEL_KEY,
          modelPreference: {
            engine: "local",
            baseUrl: SSRF_METADATA_URL,
            model: "qwen3-vl:8b",
            apiKey: SENTINEL_KEY,
          },
        }),
      }),
    );

    expect(res.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
    const rawBody = await res.text();
    expect(rawBody).not.toContain(SENTINEL_KEY);
  });

  it("blocks /api/translate before fetch() and does not leak apiKey", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const res = await translateImageRoute(
      new Request(LOCALHOST_API("/api/translate"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          imageBase64: "ZmFrZQ==",
          mimeType: "image/png",
          targetLang: "Thai",
          modelPreference: {
            engine: "local",
            baseUrl: SSRF_METADATA_URL,
            model: "qwen3-vl:8b",
            apiKey: SENTINEL_KEY,
          },
        }),
      }),
    );

    expect(res.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
    const rawBody = await res.text();
    expect(rawBody).not.toContain(SENTINEL_KEY);
  });
});

describe("secret redaction on upstream 401 and transport errors", () => {
  it("redacts apiKey across /api/story-summary, /api/translate-text, and /api/translate on 401", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json(
        { error: { message: `Invalid token ${SENTINEL_KEY} for upstream` } },
        { status: 401 },
      ),
    );

    const summaryRes = await storySummaryRoute(
      new Request(LOCALHOST_API("/api/story-summary"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          lines: ["ทดสอบ"],
          targetLang: "Thai",
          modelPreference: {
            engine: "local",
            baseUrl: LOCAL_BASE_URL,
            model: "qwen3-vl:8b",
            apiKey: SENTINEL_KEY,
          },
        }),
      }),
    );
    expect(summaryRes.status).toBe(401);
    const summaryText = await summaryRes.text();
    expect(summaryText).not.toContain(SENTINEL_KEY);
    expect(summaryText).toContain("[REDACTED]");

    const textRes = await translateTextRoute(
      new Request(LOCALHOST_API("/api/translate-text"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          bubbles: [{ t: "hello", box: [0, 0, 100, 100] }],
          targetLang: "Thai",
          modelPreference: {
            engine: "local",
            baseUrl: LOCAL_BASE_URL,
            model: "qwen3-vl:8b",
            apiKey: SENTINEL_KEY,
          },
        }),
      }),
    );
    expect(textRes.status).toBe(401);
    const textBody = await textRes.text();
    expect(textBody).not.toContain(SENTINEL_KEY);
    expect(textBody).toContain("[REDACTED]");

    const imgRes = await translateImageRoute(
      new Request(LOCALHOST_API("/api/translate"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          imageBase64: "ZmFrZQ==",
          mimeType: "image/png",
          targetLang: "Thai",
          modelPreference: {
            engine: "local",
            baseUrl: LOCAL_BASE_URL,
            model: "qwen3-vl:8b",
            apiKey: SENTINEL_KEY,
          },
        }),
      }),
    );
    expect(imgRes.status).toBe(401);
    const imgBody = await imgRes.text();
    expect(imgBody).not.toContain(SENTINEL_KEY);
    expect(imgBody).toContain("[REDACTED]");
  });

  it("redacts apiKey when fetch throws a transport error mentioning the key", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(
      new Error(`connect ECONNREFUSED with Bearer ${SENTINEL_KEY}`),
    );

    const res = await translateTextRoute(
      new Request(LOCALHOST_API("/api/translate-text"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          bubbles: [{ t: "hello", box: [0, 0, 100, 100] }],
          targetLang: "Thai",
          modelPreference: {
            engine: "local",
            baseUrl: LOCAL_BASE_URL,
            model: "qwen3-vl:8b",
            apiKey: SENTINEL_KEY,
          },
        }),
      }),
    );

    expect(res.status).toBe(502);
    const bodyText = await res.text();
    expect(bodyText).not.toContain(SENTINEL_KEY);
    expect(bodyText).toContain("[REDACTED]");
  });

  it("does not forward top-level Gemini apiKey to local endpoints when modelPreference.apiKey is empty", async () => {
    const seenAuthHeaders: Array<string | null> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      seenAuthHeaders.push(new Headers(init?.headers).get("authorization"));
      return Response.json({ choices: [{ message: { content: '{"bubbles":[],"summary":"ok"}' } }] });
    });

    await translateTextRoute(
      new Request(LOCALHOST_API("/api/translate-text"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          bubbles: [{ t: "hello", box: [0, 0, 100, 100] }],
          targetLang: "Thai",
          apiKey: SENTINEL_KEY,
          modelPreference: {
            engine: "local",
            baseUrl: LOCAL_BASE_URL,
            model: "qwen3-vl:8b",
          },
        }),
      }),
    );

    await storySummaryRoute(
      new Request(LOCALHOST_API("/api/story-summary"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          lines: ["สวัสดี"],
          targetLang: "Thai",
          apiKey: SENTINEL_KEY,
          modelPreference: {
            engine: "local",
            baseUrl: LOCAL_BASE_URL,
            model: "qwen3-vl:8b",
          },
        }),
      }),
    );

    expect(seenAuthHeaders).toHaveLength(2);
    for (const authHeader of seenAuthHeaders) {
      expect(authHeader ?? "").not.toContain(SENTINEL_KEY);
    }
  });
});
