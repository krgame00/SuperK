// @vitest-environment node
import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { requireLocalRequest } from "@/lib/server/localRequest";
import { SECURITY_HEADERS } from "@/lib/server/securityHeaders";
import { GET as shutdownGet, POST as shutdownPost } from "@/src/app/api/system/shutdown/route";
import nextConfig from "@/next.config";

describe("security guard consistency and baseline HTTP headers", () => {
  it("requireLocalRequest allows extension origins by default but rejects them when disabled", () => {
    const req = new Request("http://127.0.0.1:3000/api/system/shutdown", {
      method: "POST",
      headers: {
        host: "127.0.0.1:3000",
        origin: "chrome-extension://abcdefghijklmnop",
      },
    });

    expect(requireLocalRequest(req)).toBeNull();
    const denied = requireLocalRequest(req, { allowExtensionOrigins: false });
    expect(denied?.status).toBe(403);
    expect(denied?.headers.get("cache-control")).toBe("no-store");
  });

  it("shutdown GET and POST reject foreign and chrome-extension origins with 403 and no-store", async () => {
    for (const origin of [
      "https://evil.example.com",
      "chrome-extension://abcdefghijklmnop",
    ]) {
      const getReq = new NextRequest("http://127.0.0.1:3000/api/system/shutdown", {
        method: "GET",
        headers: { host: "127.0.0.1:3000", origin },
      });
      const getRes = await shutdownGet(getReq);
      expect(getRes.status).toBe(403);
      expect(getRes.headers.get("cache-control")).toBe("no-store");
      expect((await getRes.json()).error).toContain("Forbidden");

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
    expect(headerMap.get("Content-Security-Policy")).toBe(
      "base-uri 'self'; frame-ancestors 'none'; object-src 'none'",
    );
    expect(headerMap.get("Strict-Transport-Security")).toBe(
      "max-age=63072000; includeSubDomains",
    );
  });
});
