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
import { GET as logsGet, POST as logsPost, DELETE as logsDelete } from "@/src/app/api/system/logs/route";
import { GET as storageGet } from "@/src/app/api/system/storage/route";
import { GET as extensionSettingsGet } from "@/src/app/api/extension/settings/handler";
import { GET as extensionPairGet } from "@/src/app/api/extension/pair/route";
import { getOrCreatePairingToken } from "@/lib/server/pairing";
import { GET as cleanGet } from "@/src/app/api/clean/[...path]/handler";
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
    expect((await logsPost(new Request("https://super-k-navy.vercel.app/api/system/logs", { method: "POST", headers, body: "{}" }))).status).toBe(403);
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
});
