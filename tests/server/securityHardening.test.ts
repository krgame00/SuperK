// @vitest-environment node
import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { requireLocalRequest } from "@/lib/server/localRequest";
import { getOrCreatePairingToken } from "@/lib/server/pairing";
import { SECURITY_HEADERS } from "@/lib/server/securityHeaders";
import { POST as shutdownPost } from "@/src/app/api/system/shutdown/route";
import nextConfig from "@/next.config";

describe("security guard consistency and baseline HTTP headers", () => {
  it("requireLocalRequest requires pairing token for extension origins and rejects them when disabled", () => {
    const token = getOrCreatePairingToken();
    const unpairedReq = new Request("http://127.0.0.1:3000/api/translate", {
      method: "POST",
      headers: {
        host: "127.0.0.1:3000",
        origin: "chrome-extension://abcdefghijklmnop",
      },
    });
    const unpairedRes = requireLocalRequest(unpairedReq);
    expect(unpairedRes?.status).toBe(401);
    expect(unpairedRes?.headers.get("cache-control")).toBe("no-store");

    const pairedReq = new Request("http://127.0.0.1:3000/api/system/shutdown", {
      method: "POST",
      headers: {
        host: "127.0.0.1:3000",
        origin: "chrome-extension://abcdefghijklmnop",
        "x-superk-pairing-token": token,
      },
    });

    expect(requireLocalRequest(pairedReq)).toBeNull();
    const denied = requireLocalRequest(pairedReq, { allowExtensionOrigins: false });
    expect(denied?.status).toBe(403);
    expect(denied?.headers.get("cache-control")).toBe("no-store");
  });

  it("shutdown POST rejects foreign and chrome-extension origins with 403 and no-store", async () => {
    for (const origin of [
      "https://evil.example.com",
      "chrome-extension://abcdefghijklmnop",
    ]) {
      const postReq = new NextRequest("http://127.0.0.1:3000/api/system/shutdown", {
        method: "POST",
        headers: { host: "127.0.0.1:3000", origin },
      });
      const postRes = await shutdownPost(postReq);
      expect(postRes.status).toBe(403);
      expect(postRes.headers.get("cache-control")).toBe("no-store");
      expect((await postRes.json()).error).toContain("Forbidden");
    }
  });

  it("next.config.ts applies all baseline security headers to all routes", async () => {
    expect(typeof nextConfig.headers).toBe("function");
    const rules = await nextConfig.headers!();
    const catchAll = rules.find((rule) => rule.source === "/:path*");
    expect(catchAll).toBeDefined();
    expect(catchAll?.headers).toEqual(SECURITY_HEADERS);

    const headerMap = new Map(catchAll!.headers.map((h) => [h.key, h.value]));
    expect(headerMap.get("X-Content-Type-Options")).toBe("nosniff");
    expect(headerMap.get("X-Frame-Options")).toBe("DENY");
    expect(headerMap.get("Referrer-Policy")).toBe("same-origin");
    expect(headerMap.get("Permissions-Policy")).toBe("camera=(), microphone=(), geolocation=()");
    const csp = headerMap.get("Content-Security-Policy") ?? "";
    expect(csp).toBe(
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data: blob:; connect-src 'self' blob: data: ipc: http://ipc.localhost; worker-src 'self' blob:; base-uri 'self'; frame-ancestors 'none'; object-src 'none'",
    );
    const connectSrc = csp
      .split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith("connect-src "));
    expect(connectSrc).toBe("connect-src 'self' blob: data: ipc: http://ipc.localhost");
    const connectTokens = (connectSrc ?? "").split(/\s+/).slice(1);
    expect(connectTokens).toEqual([
      "'self'",
      "blob:",
      "data:",
      "ipc:",
      "http://ipc.localhost",
    ]);
    expect(connectSrc).not.toContain("*");
    expect(headerMap.get("Strict-Transport-Security")).toBe(
      "max-age=63072000; includeSubDomains",
    );

    const apiRule = rules.find((rule) => rule.source === "/api/:path*");
    expect(apiRule?.headers).toContainEqual({
      key: "Cache-Control",
      value: "no-store",
    });
  });

  it("FND-09: enforces textStyle allowlist, ocrServiceUrl validation, raster MIME allowlist, and non-root Dockerfile", async () => {
    const { readFileSync } = await import("node:fs");
    const { POST: settingsPost } = await import("@/src/app/api/extension/settings/handler");
    const { POST: translatePost } = await import("@/src/app/api/translate/handler");
    const { POST: maskReviewPost } = await import("@/src/app/api/mask-review/route");

    const token = getOrCreatePairingToken();

    // 1. Unknown properties in textStyle must be stripped by allowlist
    const styleRes = await settingsPost(
      new NextRequest("http://127.0.0.1:3000/api/extension/settings", {
        method: "POST",
        headers: {
          host: "127.0.0.1:3000",
          origin: "http://127.0.0.1:3000",
          "content-type": "application/json",
          "x-superk-pairing-token": token,
        },
        body: JSON.stringify({
          textStyle: {
            fontFamily: "Kanit, sans-serif",
            fontSizeMultiplier: 1.2,
            evilProp: "should-be-dropped",
          },
        }),
      }),
    );
    expect(styleRes.status).toBe(200);
    const styleJson = (await styleRes.json()) as { settings: { textStyle: Record<string, unknown> } };
    expect(styleJson.settings.textStyle.fontFamily).toBe("Kanit, sans-serif");
    expect(styleJson.settings.textStyle).not.toHaveProperty("evilProp");

    // 2. Invalid ocrServiceUrl must be rejected with 400
    const badUrlRes = await settingsPost(
      new NextRequest("http://127.0.0.1:3000/api/extension/settings", {
        method: "POST",
        headers: {
          host: "127.0.0.1:3000",
          origin: "http://127.0.0.1:3000",
          "content-type": "application/json",
          "x-superk-pairing-token": token,
        },
        body: JSON.stringify({ ocrServiceUrl: "file:///etc/passwd" }),
      }),
    );
    expect(badUrlRes.status).toBe(400);

    // 3. SVG MIME types must be rejected with 415 on /api/translate and /api/mask-review
    const svgTranslate = await translatePost(
      new Request("http://127.0.0.1:3000/api/translate", {
        method: "POST",
        headers: { host: "127.0.0.1:3000", "content-type": "application/json" },
        body: JSON.stringify({
          imageBase64: "PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPjwvc3ZnPg==",
          mimeType: "image/svg+xml",
        }),
      }),
    );
    expect(svgTranslate.status).toBe(415);

    const svgMaskReview = await maskReviewPost(
      new Request("http://127.0.0.1:3000/api/mask-review", {
        method: "POST",
        headers: { host: "127.0.0.1:3000", "content-type": "application/json" },
        body: JSON.stringify({
          imageBase64: "PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPjwvc3ZnPg==",
          mimeType: "image/svg+xml",
        }),
      }),
    );
    expect(svgMaskReview.status).toBe(415);

    // 4. Dockerfile must switch to non-root USER node
    const dockerfile = readFileSync("Dockerfile", "utf8");
    expect(dockerfile).toMatch(/^USER\s+node$/m);
  });
});
