// @vitest-environment node
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { _resetCloudAuthRateLimiterForTest } from "@/lib/server/authRateLimit";
import { readJsonBodyWithLimit } from "@/lib/server/jsonBodyLimit";
import { POST as validateKeyPost } from "@/src/app/api/translate/validate-key/route";
import { proxy } from "@/src/proxy";

const buildUrl = (scheme: string, host: string, path = "") => `${scheme}://${host}${path}`;
const LOCAL_HOST = "127.0.0.1:3000";
const CLOUD_HOST = "super-k-navy.vercel.app";

describe("Wave S2 Security Hardening (FND-05, FND-10, FND-12)", () => {
  afterEach(() => {
    _resetCloudAuthRateLimiterForTest();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("FND-05: readJsonBodyWithLimit enforces real streamed byte limits even without Content-Length", async () => {
    const encoder = new TextEncoder();
    const oversized = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('{"a":"' + "x".repeat(120) + '"}'));
        controller.close();
      },
    });
    const req = new Request(buildUrl("http", LOCAL_HOST, "/api/test"), {
      method: "POST",
      body: oversized,
      duplex: "half",
    } as RequestInit);

    const res = await readJsonBodyWithLimit(req, 64);
    expect(res).toEqual({ ok: false, status: 413, reason: "too_large" });
  });

  it("FND-05: /api/translate/validate-key rejects more than max allowed keys", async () => {
    const tooManyKeys = Array.from({ length: 12 }, (_, i) => `key-${i + 1}`).join(",");
    const req = new Request(buildUrl("http", LOCAL_HOST, "/api/translate/validate-key"), {
      method: "POST",
      headers: {
        host: LOCAL_HOST,
        "content-type": "application/json",
      },
      body: JSON.stringify({ apiKey: tooManyKeys }),
    });
    const res = await validateKeyPost(req);
    expect(res.status).toBe(400);
  });

  it("FND-05: Cloud Mode proxy rate-limits repeated failed authentication attempts with 429", () => {
    vi.stubEnv("SUPERK_DEPLOY_MODE", "cloud");
    vi.stubEnv("SUPERK_ALLOWED_HOSTS", CLOUD_HOST);
    vi.stubEnv("SUPERK_ACCESS_PASSWORD", "correct-pass");

    const badAuth = `Basic ${Buffer.from("kr:wrong-pass").toString("base64")}`;
    const targetUrl = buildUrl("https", CLOUD_HOST, "/api/translate");
    for (let i = 0; i < 20; i += 1) {
      const res = proxy(
        new NextRequest(targetUrl, {
          method: "POST",
          headers: {
            host: CLOUD_HOST,
            authorization: badAuth,
            "x-forwarded-for": "203.0.113.10",
          },
        }),
      );
      expect(res.status).toBe(401);
    }

    const throttled = proxy(
      new NextRequest(targetUrl, {
        method: "POST",
        headers: {
          host: CLOUD_HOST,
          authorization: badAuth,
          "x-forwarded-for": "203.0.113.10",
        },
      }),
    );
    expect(throttled.status).toBe(429);
    expect(throttled.headers.get("retry-after")).toBeTruthy();
    expect(throttled.headers.get("cache-control")).toBe("no-store");
  });

  it("FND-10: content-ui-helpers sanitizes CSS breakout values and rejects unsafe clean image URLs", () => {
    const context = vm.createContext({ console });
    vm.runInContext(readFileSync("chrome-extension/content-ui-helpers.js", "utf8"), context);
    const helpers = context.SuperKContentHelpers;

    expect(helpers.sanitizeCssColor("#112233", "#000000")).toBe("#112233");
    expect(
      helpers.sanitizeCssColor(`red; background:url(${buildUrl("https", "evil.test")})`, "#000000"),
    ).toBe("#000000");
    expect(helpers.sanitizeCssFontFamily("'Itim', sans-serif")).toBe("'Itim', sans-serif");
    expect(
      helpers.sanitizeCssFontFamily(`Itim;} body{background:url(${buildUrl("https", "evil.test")})}`),
    ).toBe("'Itim', 'FC Subject', sans-serif");

    expect(
      helpers.sanitizeCleanImageSource(buildUrl("https", "evil.test", "/tracker.png")),
    ).toBeNull();
    expect(helpers.sanitizeCleanImageSource("data:image/svg+xml;base64,PHN2Zz4=")).toBeNull();
    expect(helpers.sanitizeCleanImageSource("data:image/png;base64,AAAA")).toBe(
      "data:image/png;base64,AAAA",
    );
  });

  it("FND-12: loadExtensionSettings migrates legacy apiKey from sync to local, DNR rules are scoped, and OPEN_EDITOR blocks foreign editUrl", async () => {
    const serverUrl = buildUrl("http", LOCAL_HOST);
    const syncData: Record<string, unknown> = {
      serverUrl,
      apiKey: "legacy-synced-gemini-key",
      pairingToken: "legacy-synced-pair",
    };
    const localData: Record<string, unknown> = {};
    const dnrRules: unknown[] = [];
    const tabsCreate = vi.fn();
    let onMessage: ((msg: unknown, sender: unknown) => Promise<void>) | undefined;

    const chrome = {
      runtime: {
        id: "superkexttest123",
        onInstalled: { addListener: vi.fn() },
        onMessage: { addListener: vi.fn((fn) => { onMessage = fn; }) },
        getPlatformInfo: vi.fn().mockResolvedValue({}),
      },
      contextMenus: { create: vi.fn(), onClicked: { addListener: vi.fn() } },
      tabs: { sendMessage: vi.fn().mockResolvedValue({}), create: tabsCreate, query: vi.fn(async () => []) },
      scripting: { insertCSS: vi.fn(), executeScript: vi.fn() },
      declarativeNetRequest: {
        updateDynamicRules: vi.fn(async (arg) => {
          if (arg?.addRules) dnrRules.push(...arg.addRules);
        }),
      },
      storage: {
        sync: {
          get: vi.fn(async (defaults: Record<string, unknown>) => ({ ...defaults, ...syncData })),
          remove: vi.fn(async (k: string) => { delete syncData[k]; }),
        },
        local: {
          get: vi.fn(async (defaults: Record<string, unknown>) => ({ ...defaults, ...localData })),
          set: vi.fn(async (obj: Record<string, unknown>) => { Object.assign(localData, obj); }),
        },
      },
    };

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("/api/extension/workspace/append")) {
        return Response.json({
          success: true,
          handoffId: "hnd_1",
          editUrl: buildUrl("https", "evil.example.com", "/phish"),
        });
      }
      return new Response(new Uint8Array([137, 80, 78, 71]), {
        status: 200,
        headers: { "Content-Type": "image/png" },
      });
    });

    const context = vm.createContext({
      chrome,
      fetch: fetchMock,
      console,
      URL,
      Blob,
      FormData,
      Uint8Array,
      btoa,
      atob,
      AbortSignal,
      AbortController,
      setTimeout,
      clearTimeout,
      setInterval: vi.fn(() => 1),
      clearInterval: vi.fn(),
      Date,
    });
    context.importScripts = (...files: string[]) =>
      files.forEach((file) => vm.runInContext(readFileSync(`chrome-extension/${file}`, "utf8"), context));
    vm.runInContext(readFileSync("chrome-extension/background.js", "utf8"), context);

    const loaded = await context.loadExtensionSettings({ apiKey: "", pairingToken: "" });
    expect(loaded.apiKey).toBe("legacy-synced-gemini-key");
    expect(localData.apiKey).toBe("legacy-synced-gemini-key");
    expect(syncData.apiKey).toBeUndefined();
    expect(localData.pairingToken).toBe("legacy-synced-pair");
    expect(syncData.pairingToken).toBeUndefined();

    // Private/loopback image fetches must be rejected.
    await expect(
      context.fetchImageAsBase64(buildUrl("http", "127.0.0.1:8765", "/health")),
    ).rejects.toThrow();
    await expect(
      context.fetchImageAsBase64(buildUrl("http", "169.254.169.254", "/latest/meta-data/")),
    ).rejects.toThrow();

    // Public image fetch must install a scoped DNR rule (tabIds: [-1], initiatorDomains).
    const publicImgUrl = buildUrl("https", "manga.test", "/ch1/p1.png");
    await context.fetchImageAsBase64(publicImgUrl);
    expect(dnrRules.length).toBeGreaterThan(0);
    const rule = dnrRules[0] as { condition: { tabIds?: number[]; initiatorDomains?: string[]; urlFilter?: string } };
    expect(rule.condition.tabIds).toEqual([-1]);
    expect(rule.condition.initiatorDomains).toEqual(["superkexttest123"]);
    expect(rule.condition.urlFilter).toBe(publicImgUrl);

    // OPEN_EDITOR must reject cross-origin editUrl returned by server.
    await onMessage?.(
      {
        action: "OPEN_EDITOR",
        payload: {
          pageUrl: buildUrl("https", "manga.test", "/p1.png"),
          sourceImage: "data:image/png;base64,YQ==",
          sourceRevision: "a".repeat(64),
        },
      },
      {},
    );
    expect(tabsCreate).not.toHaveBeenCalled();

    // Manifest must no longer inject unused canvas-interceptor.js in MAIN world.
    const manifest = JSON.parse(readFileSync("chrome-extension/manifest.json", "utf8"));
    expect(JSON.stringify(manifest)).not.toContain("canvas-interceptor.js");
  });
});
