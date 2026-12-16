// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  constantTimeEqual,
  isCloudDeployMode,
  requireLocalRequest,
} from "@/lib/server/localRequest";
import { POST as shutdownPost } from "@/src/app/api/system/shutdown/route";
import { GET as backupGet } from "@/src/app/api/system/project-backup/route";
import { GET as cleanGet } from "@/src/app/api/clean/[...path]/handler";
import { middleware } from "@/src/middleware";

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
    const mwRes = middleware(pageReq);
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
});
