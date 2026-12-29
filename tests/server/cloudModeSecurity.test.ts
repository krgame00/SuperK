// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  constantTimeEqual,
  isCloudDeployMode,
  requireLocalRequest,
} from "@/lib/server/localRequest";
import { POST as shutdownPost } from "@/src/app/api/system/shutdown/route";
import { GET as backupGet, POST as backupPost, MAX_PROJECT_BACKUP_BODY_BYTES } from "@/src/app/api/system/project-backup/route";
import { GET as logsGet, DELETE as logsDelete } from "@/src/app/api/system/logs/route";
import { GET as storageGet } from "@/src/app/api/system/storage/route";
import {
  GET as extensionSettingsGet,
  OPTIONS as extensionSettingsOptions,
} from "@/src/app/api/extension/settings/handler";
import { OPTIONS as extensionPublishBackOptions } from "@/src/app/api/extension/publish-back/handler";
import { OPTIONS as extensionWorkspaceAppendOptions } from "@/src/app/api/extension/workspace/append/handler";
import { GET as extensionPairGet } from "@/src/app/api/extension/pair/route";
import { getOrCreatePairingToken } from "@/lib/server/pairing";
import {
  GET as cleanGet,
  OPTIONS as cleanOptions,
  POST as cleanPost,
} from "@/src/app/api/clean/[...path]/handler";
import { OPTIONS as translateOptions } from "@/src/app/api/translate/handler";
import { OPTIONS as translationReviewOptions } from "@/src/app/api/translation-review/route";
import { isExtensionOriginAllowed } from "@/lib/server/extensionOrigin";
import { createPinnedLookup, getPinnedDispatcher } from "@/lib/server/pinnedFetch";
import { config as proxyConfig, proxy } from "@/src/proxy";

function basicAuth(password: string): string {
  return `Basic ${Buffer.from(`kr:${password}`).toString("base64")}`;
}

describe("personal cloud deploy mode (Vercel + Modal)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("constantTimeEqual compares strings accurately", () => {
    expect(constantTimeEqual("secret-123", "secret-123")).toBe(true);
    expect(constantTimeEqual("secret-123", "secret-124")).toBe(false);
    expect(constantTimeEqual("short", "longer-value")).toBe(false);
  });

  it("allows configured cloud host only with valid personal access password", () => {
    vi.stubEnv("SUPERK_DEPLOY_MODE", "cloud");
    vi.stubEnv("SUPERK_ALLOWED_HOSTS", "super-k-navy.vercel.app");
    vi.stubEnv("SUPERK_ACCESS_PASSWORD", "my-personal-pass");
    expect(isCloudDeployMode()).toBe(true);

    const noAuthReq = new Request("https://super-k-navy.vercel.app/api/translate", {
      method: "POST",
      headers: {
        host: "super-k-navy.vercel.app",
        origin: "https://super-k-navy.vercel.app",
      },
    });
    expect(requireLocalRequest(noAuthReq)?.status).toBe(401);

    const wrongPassReq = new Request("https://super-k-navy.vercel.app/api/translate", {
      method: "POST",
      headers: {
        host: "super-k-navy.vercel.app",
        origin: "https://super-k-navy.vercel.app",
        authorization: basicAuth("wrong-pass"),
      },
    });
    expect(requireLocalRequest(wrongPassReq)?.status).toBe(401);

    const validBasicReq = new Request("https://super-k-navy.vercel.app/api/translate", {
      method: "POST",
      headers: {
        host: "super-k-navy.vercel.app",
        origin: "https://super-k-navy.vercel.app",
        authorization: basicAuth("my-personal-pass"),
      },
    });
    expect(requireLocalRequest(validBasicReq)).toBeNull();

    const foreignHostReq = new Request("https://evil.example.com/api/translate", {
      method: "POST",
      headers: {
        host: "evil.example.com",
        origin: "https://evil.example.com",
        authorization: basicAuth("my-personal-pass"),
      },
    });
    expect(requireLocalRequest(foreignHostReq)?.status).toBe(403);
  });

  it("fails closed in cloud mode when SUPERK_ACCESS_PASSWORD is missing or empty", () => {
    vi.stubEnv("SUPERK_DEPLOY_MODE", "cloud");
    vi.stubEnv("SUPERK_ALLOWED_HOSTS", "super-k-navy.vercel.app");
    vi.stubEnv("SUPERK_ACCESS_PASSWORD", "");

    const apiReq = new Request("https://super-k-navy.vercel.app/api/translate", {
      method: "POST",
      headers: {
        host: "super-k-navy.vercel.app",
        origin: "https://super-k-navy.vercel.app",
      },
    });
    expect(requireLocalRequest(apiReq)?.status).toBe(401);

    const pageReq = new NextRequest("https://super-k-navy.vercel.app/", {
      method: "GET",
      headers: { host: "super-k-navy.vercel.app" },
    });
    const mwRes = proxy(pageReq);
    expect(mwRes.status).toBe(503);
    expect(mwRes.headers.get("cache-control")).toBe("no-store");
  });

  it("disables local-only shutdown and disk backup endpoints in cloud mode", async () => {
    vi.stubEnv("SUPERK_DEPLOY_MODE", "cloud");
    vi.stubEnv("SUPERK_ALLOWED_HOSTS", "super-k-navy.vercel.app");
    vi.stubEnv("SUPERK_ACCESS_PASSWORD", "my-personal-pass");

    const shutdownRes = await shutdownPost(
      new NextRequest("https://super-k-navy.vercel.app/api/system/shutdown", {
        method: "POST",
        headers: {
          host: "super-k-navy.vercel.app",
          origin: "https://super-k-navy.vercel.app",
          authorization: basicAuth("my-personal-pass"),
        },
      }),
    );
    expect(shutdownRes.status).toBe(403);

    const backupRes = await backupGet(
      new Request("https://super-k-navy.vercel.app/api/system/project-backup", {
        method: "GET",
        headers: {
          host: "super-k-navy.vercel.app",
          authorization: basicAuth("my-personal-pass"),
        },
      }),
    );
    expect(backupRes.status).toBe(403);
  });

  it("forwards x-superk-cleaner-secret header to upstream ocr-service", async () => {
    vi.stubEnv("SUPERK_CLEANER_URL", "https://example--superk-ocr.modal.run");
    vi.stubEnv("SUPERK_CLEANER_SECRET", "shared-cleaner-token");

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));

    const req = new Request("http://127.0.0.1:3000/api/clean/v1/models/status", {
      method: "GET",
      headers: { host: "127.0.0.1:3000" },
    });
    const res = await cleanGet(req, { params: Promise.resolve({ path: ["v1", "models", "status"] }) });
    expect(res.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const forwardedHeaders = fetchSpy.mock.calls[0][1]?.headers as Headers;
    expect(forwardedHeaders.get("x-superk-cleaner-secret")).toBe("shared-cleaner-token");
  });

  it("gates unallowlisted static images behind proxy matcher while keeping icons and manifest accessible", () => {
    const rawMatcher = proxyConfig.matcher[0];
    // Next.js compiles matcher strings as anchored regular expressions against pathname.
    const matcherRe = new RegExp(`^${rawMatcher}$`);
    expect(matcherRe.test("/translated_finish_firefly/1.webp")).toBe(true);
    expect(matcherRe.test("/demo/page.png")).toBe(true);
    expect(matcherRe.test("/comparison/clean_page_38.jpg")).toBe(true);
    expect(matcherRe.test("/favicon.ico")).toBe(false);
    expect(matcherRe.test("/icon-512.png")).toBe(false);
    expect(matcherRe.test("/manifest.webmanifest")).toBe(false);
  });

  it("blocks /api/system/logs and /api/system/storage in cloud mode and rejects oversized project backups", async () => {
    vi.stubEnv("SUPERK_DEPLOY_MODE", "cloud");
    vi.stubEnv("SUPERK_ALLOWED_HOSTS", "super-k-navy.vercel.app");
    vi.stubEnv("SUPERK_ACCESS_PASSWORD", "my-personal-pass");
    const headers = {
      host: "super-k-navy.vercel.app",
      origin: "https://super-k-navy.vercel.app",
      authorization: basicAuth("my-personal-pass"),
    };

    expect((await logsGet(new Request("https://super-k-navy.vercel.app/api/system/logs", { headers }))).status).toBe(403);
    expect((await logsDelete(new Request("https://super-k-navy.vercel.app/api/system/logs", { method: "DELETE", headers }))).status).toBe(403);
    expect((await storageGet(new Request("https://super-k-navy.vercel.app/api/system/storage", { headers }))).status).toBe(403);

    vi.stubEnv("SUPERK_DEPLOY_MODE", "");
    const tooLargeRes = await backupPost(
      new Request("http://127.0.0.1:3000/api/system/project-backup", {
        method: "POST",
        headers: {
          host: "127.0.0.1:3000",
          "content-type": "application/json",
          "content-length": String(MAX_PROJECT_BACKUP_BODY_BYTES + 1),
        },
        body: "{}",
      }),
    );
    expect(tooLargeRes.status).toBe(413);
  });

  it("rejects pairing token passed via query string on /api/extension/settings", async () => {
    const token = getOrCreatePairingToken();
    const res = await extensionSettingsGet(
      new NextRequest(`http://127.0.0.1:3000/api/extension/settings?token=${encodeURIComponent(token)}`, {
        method: "GET",
        headers: { host: "127.0.0.1:3000" },
      }),
    );
    expect(res.status).toBe(401);
  });

  it("enforces SUPERK_ALLOWED_EXTENSION_IDS and handles IPv6 loopback on /api/extension/pair", async () => {
    vi.stubEnv("SUPERK_ALLOWED_EXTENSION_IDS", "allowedextensionid");
    const token = getOrCreatePairingToken();

    const blockedRes = await extensionSettingsGet(
      new NextRequest("http://127.0.0.1:3000/api/extension/settings", {
        method: "GET",
        headers: {
          host: "127.0.0.1:3000",
          origin: "chrome-extension://unlistedextensionid",
          Authorization: `Bearer ${token}`,
        },
      }),
    );
    expect(blockedRes.status).toBe(403);

    const allowedRes = await extensionSettingsGet(
      new NextRequest("http://127.0.0.1:3000/api/extension/settings", {
        method: "GET",
        headers: {
          host: "127.0.0.1:3000",
          origin: "chrome-extension://allowedextensionid",
          Authorization: `Bearer ${token}`,
        },
      }),
    );
    expect(allowedRes.status).toBe(200);
    expect(allowedRes.headers.get("access-control-allow-origin")).toBe(
      "chrome-extension://allowedextensionid",
    );

    const noOriginRes = await extensionSettingsGet(
      new NextRequest("http://127.0.0.1:3000/api/extension/settings", {
        method: "GET",
        headers: {
          host: "127.0.0.1:3000",
          Authorization: `Bearer ${token}`,
        },
      }),
    );
    expect(noOriginRes.status).toBe(200);
    expect(noOriginRes.headers.get("access-control-allow-origin")).toBeNull();

    const ipv6PairRes = await extensionPairGet(
      new NextRequest("http://[::1]:3000/api/extension/pair", {
        method: "GET",
        headers: {
          host: "[::1]:3000",
        },
      }),
    );
    expect(ipv6PairRes.status).toBe(200);
    expect((await ipv6PairRes.json()).pairingToken).toBe(token);
  });

  it("allows CORS OPTIONS preflight only for allowlisted extension routes and origins in cloud mode", async () => {
    vi.stubEnv("SUPERK_DEPLOY_MODE", "cloud");
    vi.stubEnv("SUPERK_ALLOWED_HOSTS", "super-k-navy.vercel.app");
    vi.stubEnv("SUPERK_ACCESS_PASSWORD", "my-personal-pass");
    vi.stubEnv("SUPERK_ALLOWED_EXTENSION_IDS", "allowedextensionid");

    const preflightCases: Array<[string, (req: NextRequest) => Promise<Response> | Response]> = [
      ["/api/extension/settings", extensionSettingsOptions],
      ["/api/extension/settings/", extensionSettingsOptions],
      ["/api/extension/publish-back", extensionPublishBackOptions],
      ["/api/extension/workspace/append", extensionWorkspaceAppendOptions],
      ["/api/translate", translateOptions],
      ["/api/translation-review", translationReviewOptions],
      ["/api/clean/v1/jobs", cleanOptions],
      ["/api/clean/v1/jobs/job-123/result", cleanOptions],
    ];

    for (const [pathname, optionsHandler] of preflightCases) {
      const req = new NextRequest(`https://super-k-navy.vercel.app${pathname}`, {
        method: "OPTIONS",
        headers: {
          host: "super-k-navy.vercel.app",
          origin: "chrome-extension://allowedextensionid",
          "access-control-request-method": "POST",
        },
      });
      const proxyRes = proxy(req);
      expect(proxyRes.status).toBe(200);
      expect(proxyRes.headers.get("x-middleware-next")).toBe("1");
      expect(proxyRes.headers.get("www-authenticate")).toBeNull();

      const routeRes = await optionsHandler(req);
      expect(routeRes.status).toBe(204);
      expect(routeRes.headers.get("access-control-allow-origin")).toBe(
        "chrome-extension://allowedextensionid",
      );
      expect(routeRes.headers.get("vary")).toBe("Origin");
      const allowedHeaders = routeRes.headers.get("access-control-allow-headers") ?? "";
      expect(allowedHeaders).toContain("Authorization");
      expect(allowedHeaders).toContain("x-superk-access-token");
    }
  });

  it("blocks invalid preflights, non-OPTIONS extension calls, and unconfigured cloud mode", () => {
    vi.stubEnv("SUPERK_DEPLOY_MODE", "cloud");
    vi.stubEnv("SUPERK_ALLOWED_HOSTS", "super-k-navy.vercel.app");
    vi.stubEnv("SUPERK_ACCESS_PASSWORD", "my-personal-pass");
    vi.stubEnv("SUPERK_ALLOWED_EXTENSION_IDS", "allowedextensionid");

    const blockedRequests = [
      new NextRequest("https://super-k-navy.vercel.app/api/extension/settings", {
        method: "OPTIONS",
        headers: {
          host: "super-k-navy.vercel.app",
          origin: "chrome-extension://unlistedextensionid",
          "access-control-request-method": "GET",
        },
      }),
      new NextRequest("https://super-k-navy.vercel.app/api/extension/settings", {
        method: "OPTIONS",
        headers: {
          host: "super-k-navy.vercel.app",
          origin: "https://evil.example.com",
          "access-control-request-method": "GET",
        },
      }),
      new NextRequest("https://super-k-navy.vercel.app/api/extension/settings", {
        method: "OPTIONS",
        headers: {
          host: "super-k-navy.vercel.app",
          "access-control-request-method": "GET",
        },
      }),
      new NextRequest("https://super-k-navy.vercel.app/api/extension/settings", {
        method: "OPTIONS",
        headers: {
          host: "super-k-navy.vercel.app",
          origin: "chrome-extension://allowedextensionid",
        },
      }),
      new NextRequest("https://super-k-navy.vercel.app/api/extension/pair", {
        method: "OPTIONS",
        headers: {
          host: "super-k-navy.vercel.app",
          origin: "chrome-extension://allowedextensionid",
          "access-control-request-method": "GET",
        },
      }),
      new NextRequest("https://super-k-navy.vercel.app/api/mask-review", {
        method: "OPTIONS",
        headers: {
          host: "super-k-navy.vercel.app",
          origin: "chrome-extension://allowedextensionid",
          "access-control-request-method": "POST",
        },
      }),
      new NextRequest("https://super-k-navy.vercel.app/api/system/logs", {
        method: "OPTIONS",
        headers: {
          host: "super-k-navy.vercel.app",
          origin: "chrome-extension://allowedextensionid",
          "access-control-request-method": "GET",
        },
      }),
      new NextRequest("https://super-k-navy.vercel.app/api/extension/settings", {
        method: "GET",
        headers: {
          host: "super-k-navy.vercel.app",
          origin: "chrome-extension://allowedextensionid",
        },
      }),
      new NextRequest("https://super-k-navy.vercel.app/api/extension/publish-back", {
        method: "POST",
        headers: {
          host: "super-k-navy.vercel.app",
          origin: "chrome-extension://allowedextensionid",
        },
      }),
      new NextRequest("https://super-k-navy.vercel.app/api/extension/workspace/append", {
        method: "POST",
        headers: {
          host: "super-k-navy.vercel.app",
          origin: "chrome-extension://allowedextensionid",
        },
      }),
    ];

    for (const req of blockedRequests) {
      const res = proxy(req);
      expect(res.status).toBe(401);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("www-authenticate")).toContain("Basic");
      expect(res.headers.get("content-type")).toContain("application/json");
    }

    const tokenAuthReq = new NextRequest(
      "https://super-k-navy.vercel.app/api/extension/settings",
      {
        method: "GET",
        headers: {
          host: "super-k-navy.vercel.app",
          origin: "chrome-extension://allowedextensionid",
          "x-superk-access-token": "my-personal-pass",
        },
      },
    );
    const tokenRes = proxy(tokenAuthReq);
    expect(tokenRes.status).toBe(200);
    expect(tokenRes.headers.get("x-middleware-next")).toBe("1");

    vi.stubEnv("SUPERK_ACCESS_PASSWORD", "");
    const unconfiguredPreflight = new NextRequest(
      "https://super-k-navy.vercel.app/api/extension/settings",
      {
        method: "OPTIONS",
        headers: {
          host: "super-k-navy.vercel.app",
          origin: "chrome-extension://allowedextensionid",
          "access-control-request-method": "GET",
        },
      },
    );
    const unconfiguredRes = proxy(unconfiguredPreflight);
    expect(unconfiguredRes.status).toBe(503);
    expect(unconfiguredRes.headers.get("cache-control")).toBe("no-store");
  });

  it("rejects user-supplied loopback x-superk-cleaner-url override in cloud mode", async () => {
    vi.stubEnv("SUPERK_DEPLOY_MODE", "cloud");
    vi.stubEnv("SUPERK_ALLOWED_HOSTS", "super-k-navy.vercel.app");
    vi.stubEnv("SUPERK_ACCESS_PASSWORD", "my-personal-pass");
    vi.stubEnv("SUPERK_CLEANER_URL", "https://example--superk-ocr.modal.run");

    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const req = new Request(
      "https://super-k-navy.vercel.app/api/clean/v1/models/status",
      {
        method: "GET",
        headers: {
          host: "super-k-navy.vercel.app",
          authorization: basicAuth("my-personal-pass"),
          "x-superk-cleaner-url": "http://127.0.0.1:8765",
        },
      },
    );
    const res = await cleanGet(req, {
      params: Promise.resolve({ path: ["v1", "models", "status"] }),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("CLOUD_MODE_DISABLED");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("FND-02: blocks loopback and unlisted extension origins in cloud mode and secures /api/extension/pair", async () => {
    vi.stubEnv("SUPERK_DEPLOY_MODE", "cloud");
    vi.stubEnv("SUPERK_ALLOWED_HOSTS", "super-k-navy.vercel.app");
    vi.stubEnv("SUPERK_ACCESS_PASSWORD", "my-personal-pass");
    vi.stubEnv("SUPERK_ALLOWED_EXTENSION_IDS", "");

    expect(isExtensionOriginAllowed("http://localhost:3000")).toBe(false);
    expect(isExtensionOriginAllowed("http://127.0.0.1:3000")).toBe(false);
    expect(isExtensionOriginAllowed("chrome-extension://wildcardid")).toBe(false);

    const loopbackPreflight = proxy(
      new NextRequest("https://super-k-navy.vercel.app/api/extension/settings", {
        method: "OPTIONS",
        headers: {
          host: "super-k-navy.vercel.app",
          origin: "http://localhost:3000",
          "access-control-request-method": "POST",
        },
      }),
    );
    expect(loopbackPreflight.status).toBe(401);

    const loopbackApiReq = new Request("https://super-k-navy.vercel.app/api/translate", {
      method: "POST",
      headers: {
        host: "super-k-navy.vercel.app",
        origin: "http://localhost:3000",
        authorization: basicAuth("my-personal-pass"),
      },
    });
    expect(requireLocalRequest(loopbackApiReq)?.status).toBe(403);

    const unauthPairRes = await extensionPairGet(
      new NextRequest("https://super-k-navy.vercel.app/api/extension/pair", {
        method: "GET",
        headers: {
          host: "super-k-navy.vercel.app",
          origin: "https://super-k-navy.vercel.app",
        },
      }),
    );
    expect(unauthPairRes.status).toBe(401);
    expect(unauthPairRes.headers.get("cache-control")).toBe("no-store");

    const authPairRes = await extensionPairGet(
      new NextRequest("https://super-k-navy.vercel.app/api/extension/pair", {
        method: "GET",
        headers: {
          host: "super-k-navy.vercel.app",
          origin: "https://super-k-navy.vercel.app",
          authorization: basicAuth("my-personal-pass"),
        },
      }),
    );
    expect(authPairRes.status).toBe(200);
    expect(authPairRes.headers.get("cache-control")).toBe("no-store");

    const crossSitePairRes = await extensionPairGet(
      new NextRequest("https://super-k-navy.vercel.app/api/extension/pair", {
        method: "GET",
        headers: {
          host: "super-k-navy.vercel.app",
          "sec-fetch-site": "cross-site",
          authorization: basicAuth("my-personal-pass"),
        },
      }),
    );
    expect(crossSitePairRes.status).toBe(403);
    expect(crossSitePairRes.headers.get("cache-control")).toBe("no-store");
  });

  it("FND-03: blocks admin cleaner proxy routes in cloud mode and pins validated DNS IPs", async () => {
    vi.stubEnv("SUPERK_DEPLOY_MODE", "cloud");
    vi.stubEnv("SUPERK_ALLOWED_HOSTS", "super-k-navy.vercel.app");
    vi.stubEnv("SUPERK_ACCESS_PASSWORD", "my-personal-pass");

    const headers = {
      host: "super-k-navy.vercel.app",
      authorization: basicAuth("my-personal-pass"),
    };
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const storageRes = await cleanGet(
      new Request("https://super-k-navy.vercel.app/api/clean/v1/system/storage", {
        method: "GET",
        headers,
      }),
      { params: Promise.resolve({ path: ["v1", "system", "storage"] }) },
    );
    expect(storageRes.status).toBe(403);

    const purgeRes = await cleanPost(
      new Request("https://super-k-navy.vercel.app/api/clean/v1/jobs/purge?days=30", {
        method: "POST",
        headers,
      }),
      { params: Promise.resolve({ path: ["v1", "jobs", "purge"] }) },
    );
    expect(purgeRes.status).toBe(403);

    const unloadRes = await cleanPost(
      new Request("https://super-k-navy.vercel.app/api/clean/v1/models/unload", {
        method: "POST",
        headers,
      }),
      { params: Promise.resolve({ path: ["v1", "models", "unload"] }) },
    );
    expect(unloadRes.status).toBe(403);

    const unknownRes = await cleanGet(
      new Request("https://super-k-navy.vercel.app/api/clean/v1/internal/debug", {
        method: "GET",
        headers,
      }),
      { params: Promise.resolve({ path: ["v1", "internal", "debug"] }) },
    );
    expect(unknownRes.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();

    // Verify pinned DNS lookup returns only pre-validated IPs and rejects host mismatches.
    const lookup = createPinnedLookup("manga-gpu.trycloudflare.com", ["104.21.10.20"]);
    await new Promise<void>((resolve, reject) => {
      lookup("manga-gpu.trycloudflare.com", {}, (err, addr, family) => {
        if (err) return reject(err);
        expect(addr).toBe("104.21.10.20");
        expect(family).toBe(4);
        resolve();
      });
    });
    await new Promise<void>((resolve) => {
      lookup("rebound.evil.example", {}, (err) => {
        expect(err?.code).toBe("ERR_PINNED_HOST_MISMATCH");
        resolve();
      });
    });
    expect(getPinnedDispatcher("manga-gpu.trycloudflare.com", ["104.21.10.20"])).toBeDefined();
  });

  it("exempts /robots.txt from cloud auth proxy matcher while protecting / and /api/*", () => {
    const matcherPattern = proxyConfig.matcher[0];
    const re = new RegExp(`^${matcherPattern}$`);
    expect(re.test("/robots.txt")).toBe(false);
    expect(re.test("/manifest.webmanifest")).toBe(false);
    expect(re.test("/")).toBe(true);
    expect(re.test("/api/translate")).toBe(true);
  });
});
