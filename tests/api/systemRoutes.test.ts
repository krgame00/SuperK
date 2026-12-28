// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GET as backupGet,
  POST as backupPost,
} from "@/src/app/api/system/project-backup/route";
import { GET as storageGet } from "@/src/app/api/system/storage/route";

describe("local system API routes (/api/system/project-backup, /api/system/storage)", () => {
  let tempRoot: string;

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "superk-sysroutes-"));
    vi.stubEnv("SUPERK_DEPLOY_MODE", "");
    vi.stubEnv("SUPERK_PROJECT_ROOT", tempRoot);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it("performs project backup roundtrip and rejects invalid filenames", async () => {
    const bundle = {
      format: "superk-project-v1",
      schemaVersion: 1,
      exportedAt: Date.now(),
      currentPage: 0,
      pages: [{ id: "p-1", name: "01.png", url: "data:image/png;base64,AA==" }],
      bubbleCache: [],
      pageTargetCache: [],
      translatedImageCache: [],
    };

    const postRes = await backupPost(
      new Request("http://127.0.0.1:3000/api/system/project-backup", {
        method: "POST",
        headers: {
          host: "127.0.0.1:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify(bundle),
      }),
    );
    expect(postRes.status).toBe(200);
    const saved = (await postRes.json()) as { ok: boolean; filename: string };
    expect(saved.ok).toBe(true);
    expect(saved.filename).toBeTruthy();

    const listRes = await backupGet(
      new Request("http://127.0.0.1:3000/api/system/project-backup", {
        method: "GET",
        headers: { host: "127.0.0.1:3000" },
      }),
    );
    expect(listRes.status).toBe(200);
    const listData = (await listRes.json()) as { snapshots: Array<{ filename: string }> };
    expect(listData.snapshots.some((s) => s.filename === saved.filename)).toBe(true);

    const latestRes = await backupGet(
      new Request("http://127.0.0.1:3000/api/system/project-backup?latest=1", {
        method: "GET",
        headers: { host: "127.0.0.1:3000" },
      }),
    );
    expect(latestRes.status).toBe(200);
    expect(latestRes.headers.get("x-superk-backup-file")).toBe(saved.filename);
    expect(JSON.parse(await latestRes.text()).pages).toHaveLength(1);

    const byFileRes = await backupGet(
      new Request(
        `http://127.0.0.1:3000/api/system/project-backup?file=${encodeURIComponent(saved.filename)}`,
        {
          method: "GET",
          headers: { host: "127.0.0.1:3000" },
        },
      ),
    );
    expect(byFileRes.status).toBe(200);

    const invalidRes = await backupGet(
      new Request("http://127.0.0.1:3000/api/system/project-backup?file=..%2Fsecret.json", {
        method: "GET",
        headers: { host: "127.0.0.1:3000" },
      }),
    );
    expect(invalidRes.status).toBe(400);

    const unsupportedSchemaRes = await backupPost(
      new Request("http://127.0.0.1:3000/api/system/project-backup", {
        method: "POST",
        headers: {
          host: "127.0.0.1:3000",
          "content-type": "application/json",
        },
        body: JSON.stringify({ ...bundle, schemaVersion: 3 }),
      }),
    );
    expect(unsupportedSchemaRes.status).toBe(400);
    expect((await unsupportedSchemaRes.json()).code).toBe("UNSUPPORTED_SCHEMA_VERSION");
  });

  it("reports storage metrics for reachable and unreachable OCR storage endpoints", async () => {
    vi.stubEnv("SUPERK_CLEANER_URL", "http://127.0.0.1:9999");
    const backupDir = path.join(tempRoot, "saved_projects");
    fs.mkdirSync(backupDir, { recursive: true });
    fs.writeFileSync(path.join(backupDir, "snap.json"), '{"ok":true}', "utf8");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          cache_dir: "temp-cache",
          retention_hours: 24,
          jobs: { count: 2, bytes: 1024, oldestMs: 100, newestMs: 200, largest: [] },
          models: [{ name: "aot", path: "models/aot.onnx", bytes: 512, present: true }],
          tempBytes: 64,
          desktopIniHits: [],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const okRes = await storageGet(
      new Request("http://127.0.0.1:3000/api/system/storage", {
        method: "GET",
        headers: { host: "127.0.0.1:3000" },
      }),
    );
    expect(okRes.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledWith(
      "http://127.0.0.1:9999/v1/system/storage",
      expect.anything(),
    );
    const okBody = (await okRes.json()) as {
      ocr: { reachable: boolean; jobs: { count: number } };
      repo: { savedProjects: { count: number } };
    };
    expect(okBody.ocr.reachable).toBe(true);
    expect(okBody.ocr.jobs.count).toBe(2);
    expect(okBody.repo.savedProjects.count).toBe(1);

    fetchSpy.mockRejectedValueOnce(new Error("ECONNREFUSED"));
    const downRes = await storageGet(
      new Request("http://127.0.0.1:3000/api/system/storage", {
        method: "GET",
        headers: { host: "127.0.0.1:3000" },
      }),
    );
    expect(downRes.status).toBe(200);
    const downBody = (await downRes.json()) as { ocr: { reachable: boolean } };
    expect(downBody.ocr.reachable).toBe(false);
  });
});
