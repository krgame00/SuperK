import "fake-indexeddb/auto";

import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { closeDB, loadAsset, openDB, saveAsset } from "@/lib/storage/projectStoreDb";
import { POST } from "@/src/app/api/clean/[...path]/handler";

describe("Performance audit remediation guards (PERF-01, PERF-05, PERF-06)", () => {
  afterEach(() => {
    closeDB();
    vi.restoreAllMocks();
  });

  it("PERF-01: keeps jszip and jspdf out of static top-level imports", () => {
    const exportStrategiesSrc = fs.readFileSync(
      path.resolve(process.cwd(), "lib/export/exportStrategies.ts"),
      "utf8",
    );
    const fileImportSrc = fs.readFileSync(
      path.resolve(process.cwd(), "lib/workspace/workspaceFileImport.ts"),
      "utf8",
    );
    expect(exportStrategiesSrc).not.toMatch(/^import\s+.*from\s+["']jszip["']/m);
    expect(exportStrategiesSrc).not.toMatch(/^import\s+.*from\s+["']jspdf["']/m);
    expect(fileImportSrc).not.toMatch(/^import\s+.*from\s+["']jszip["']/m);
  });

  it("PERF-06: reuses singleton IDBDatabase connection across asset operations", async () => {
    const openSpy = vi.spyOn(window.indexedDB, "open");
    const db1 = await openDB();
    const db2 = await openDB();
    expect(db1).toBe(db2);
    expect(openSpy).toHaveBeenCalledTimes(1);

    const payload = new Blob([new Uint8Array([1, 2, 3, 4])], { type: "image/png" });
    await saveAsset("perf-test-asset", payload);
    const loaded = await loadAsset("perf-test-asset");
    expect(loaded).not.toBeNull();
    expect(openSpy).toHaveBeenCalledTimes(1);

    closeDB();
    const db3 = await openDB();
    expect(db3).not.toBe(db1);
    expect(openSpy).toHaveBeenCalledTimes(2);
  });

  it("PERF-05: streams POST body with duplex=half when content-length is valid and fallback is disabled", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ job_id: "job-1" }), {
        status: 202,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const bytes = new Uint8Array([10, 20, 30, 40]);
    const req = new Request("http://127.0.0.1:3000/api/clean/v1/jobs", {
      method: "POST",
      headers: {
        "content-type": "application/octet-stream",
        "content-length": String(bytes.byteLength),
      },
      body: bytes,
    });
    const arrayBufferSpy = vi.spyOn(req, "arrayBuffer");

    const res = await POST(req, { params: Promise.resolve({ path: ["v1", "jobs"] }) });
    expect(res.status).toBe(202);
    expect(arrayBufferSpy).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit & { duplex?: string }];
    expect(init.duplex).toBe("half");
    expect(init.body).toBe(req.body);
  });
});
