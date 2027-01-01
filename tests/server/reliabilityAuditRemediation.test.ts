// @vitest-environment node
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeJitteredDelayMs } from "@/lib/server/geminiRetryPolicy";
import { GET as cleanGet } from "@/src/app/api/clean/[...path]/handler";
import { POST as translatePost } from "@/src/app/api/translate/handler";
import { GET as systemLogsGet } from "@/src/app/api/system/logs/route";
import { clearServerLogs, readRecentServerLogs } from "@/lib/logger/serverLogger";

describe("Reliability & Observability Audit Remediation (REL-F02..REL-F05)", () => {
  beforeEach(() => {
    clearServerLogs();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    clearServerLogs();
  });

  it("REL-F04: computeJitteredDelayMs bounds delays within ±25% using injectable RNG", () => {
    expect(computeJitteredDelayMs(1000, 0.25, () => 0)).toBe(750);
    expect(computeJitteredDelayMs(1000, 0.25, () => 0.5)).toBe(1000);
    expect(computeJitteredDelayMs(1000, 0.25, () => 1)).toBe(1250);
    expect(computeJitteredDelayMs(600, 0.25, () => 0)).toBe(450);
    expect(computeJitteredDelayMs(600, 0.25, () => 1)).toBe(750);
  });

  it("REL-F02: /api/clean proxy allows GET /v1/ready and forwards 503 readiness status", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json(
        {
          ready: false,
          sqlite_ok: true,
          queue_saturated: true,
          active_jobs: 64,
          max_queued_jobs: 64,
          gpu_suspended: false,
        },
        { status: 503, headers: { "retry-after": "5" } },
      ),
    );

    const res = await cleanGet(
      new Request("http://127.0.0.1:3000/api/clean/v1/ready", {
        method: "GET",
        headers: { host: "127.0.0.1:3000", "x-request-id": "ready-probe-1" },
      }),
      { params: Promise.resolve({ path: ["v1", "ready"] }) },
    );

    expect(res.status).toBe(503);
    expect(res.headers.get("x-request-id")).toBe("ready-probe-1");
    expect((await res.json()).queue_saturated).toBe(true);
  });

  it("REL-F03: /api/translate records x-request-id in writeServerLog details", async () => {
    vi.stubEnv("GEMINI_API_KEY", "AIzaSyTestFakeKey123456789012345678");
    vi.stubEnv("SUPERK_GEMINI_IMAGE_ROUTER", "fixed");
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json(
        {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      bubbles: [
                        {
                          original_text: "Hi",
                          t: "สวัสดี",
                          box: [10, 10, 50, 50],
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        },
        { status: 200 },
      ),
    );

    const res = await translatePost(
      new Request("http://127.0.0.1:3000/api/translate", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          host: "127.0.0.1:3000",
          "x-request-id": "rel-trace-xyz",
        },
        body: JSON.stringify({
          imageBase64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=",
          mimeType: "image/png",
          targetLang: "Thai",
        }),
      }),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("x-request-id")).toBe("rel-trace-xyz");

    const logs = readRecentServerLogs(20);
    const matched = logs.find(
      (entry) =>
        entry.category === "translate" &&
        typeof entry.details === "object" &&
        entry.details !== null &&
        (entry.details as { requestId?: string }).requestId === "rel-trace-xyz",
    );
    expect(matched).toBeDefined();
  });

  it("REL-F05: GET /api/system/logs exposes redacted ocrRecentErrors tail from .superk-runtime", async () => {
    const tmpRoot = await mkdtemp(path.join(os.tmpdir(), "superk-rel-logs-"));
    try {
      const runtimeDir = path.join(tmpRoot, ".superk-runtime");
      await mkdir(runtimeDir, { recursive: true });
      await writeFile(
        path.join(runtimeDir, "ocr-error-20270101-010000.log"),
        "INFO startup ok\nERROR failed with key AIzaSySecretLeak12345678901234567890\n",
        "utf8",
      );
      vi.stubEnv("SUPERK_PROJECT_ROOT", tmpRoot);
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        Response.json({ status: "ok" }, { status: 200 }),
      );

      const res = await systemLogsGet(
        new Request("http://127.0.0.1:3000/api/system/logs", {
          headers: { host: "127.0.0.1:3000" },
        }),
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.ocrHealthy).toBe(true);
      expect(Array.isArray(body.ocrRecentErrors)).toBe(true);
      expect(body.ocrRecentErrors).toHaveLength(2);
      expect(body.ocrRecentErrors[1]).toContain("[REDACTED_API_KEY]");
      expect(body.ocrRecentErrors[1]).not.toContain("AIzaSySecretLeak");
    } finally {
      await rm(tmpRoot, { recursive: true, force: true });
    }
  });
});
