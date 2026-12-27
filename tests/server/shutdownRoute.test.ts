// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/src/app/api/system/shutdown/route";

describe("System Shutdown API Route", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("POST rejects requests from external non-loopback hosts", async () => {
    const req = new NextRequest("http://192.168.1.100:3000/api/system/shutdown", {
      method: "POST",
      headers: { host: "192.168.1.100:3000" },
    });
    const res = await POST(req);
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toContain("Forbidden");
  });

  it("POST rejects loopback shutdown request without x-superk-shutdown header (FND-09)", async () => {
    const req = new NextRequest("http://127.0.0.1:3000/api/system/shutdown", {
      method: "POST",
      headers: {
        host: "127.0.0.1:3000",
        origin: "http://127.0.0.1:3000",
      },
    });
    const res = await POST(req);
    expect(res.status).toBe(403);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("POST accepts shutdown request from loopback with confirmation header and responds with success message", async () => {
    const req = new NextRequest("http://127.0.0.1:3000/api/system/shutdown", {
      method: "POST",
      headers: {
        host: "127.0.0.1:3000",
        origin: "http://127.0.0.1:3000",
        "x-superk-shutdown": "1",
      },
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.message).toContain("กำลังปิดระบบ");
  });
});
