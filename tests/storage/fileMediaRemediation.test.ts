import { afterEach, describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import { PageBlobStoreClass } from "@/lib/lifecycle/pageBlobStore";
import {
  createCleaningJob,
  deleteCleaningJob,
  deleteCleaningProject,
} from "@/lib/cleaning/client";
import { exportImageFilename } from "@/lib/export/pageSource";
import { exportLayeredPack } from "@/lib/export/exportStrategies";
import {
  importWorkspaceFiles,
  MAX_ARCHIVE_IMAGE_ENTRIES,
} from "@/lib/workspace/workspaceFileImport";
import { setActiveProjectId } from "@/lib/storage/activeProjectScope";
import { GET as cleanGet } from "@/src/app/api/clean/[...path]/handler";

describe("File & Media Audit Remediation (FM-F01, FM-F03, FM-F04, FM-F06)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("FM-F03: PageBlobStore.set revokes previous ObjectURL and issues a fresh URL after replacement", () => {
    let seq = 0;
    const revoked: string[] = [];
    vi.spyOn(URL, "createObjectURL").mockImplementation(
      (b) => `blob:test/${++seq}:${(b as Blob).size}`,
    );
    vi.spyOn(URL, "revokeObjectURL").mockImplementation((u) => {
      revoked.push(u);
    });

    const store = new PageBlobStoreClass();
    store.set("pg-1", new Blob([new Uint8Array(64)], { type: "image/png" }), "image/png");
    const url1 = store.getOrCreateObjectUrl("pg-1");

    store.set("pg-1", new Blob([new Uint8Array(128)], { type: "image/jpeg" }), "image/jpeg");
    const url2 = store.getOrCreateObjectUrl("pg-1");

    expect(url1).toBe("blob:test/1:64");
    expect(url2).toBe("blob:test/2:128");
    expect(url2).not.toBe(url1);
    expect(revoked).toContain(url1);
  });

  it("FM-F01: createCleaningJob sends deterministic Idempotency-Key header for identical file/mode/project", async () => {
    setActiveProjectId("proj-idem-1");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({ job_id: "job-1", status: "queued", stage: "queued" }, { status: 202 }),
    );
    const blob = new Blob(["same-image-bytes"], { type: "image/png" });
    await createCleaningJob(blob, undefined, "safe");
    await createCleaningJob(blob, undefined, "safe");

    const key1 = new Headers(fetchSpy.mock.calls[0]?.[1]?.headers).get("Idempotency-Key");
    const key2 = new Headers(fetchSpy.mock.calls[1]?.[1]?.headers).get("Idempotency-Key");
    expect(key1).toBeTruthy();
    expect(key1).toBe(key2);
    expect(key1).toContain("proj-idem-1");
  });

  it("FM-F01: importWorkspaceFiles rejects SVG & unknown types, accepts empty-MIME .webp, extracts .avif from ZIP, and enforces ZIP cap", async () => {
    vi.spyOn(URL, "createObjectURL").mockImplementation(() => "blob:mock/img");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    const svgFile = new File(["<svg></svg>"], "bad.svg", { type: "image/svg+xml" });
    const txtFile = new File(["hello"], "notes.txt", { type: "text/plain" });
    const emptyMimeWebp = new File([new Uint8Array([1, 2, 3])], "scan01.webp", { type: "" });

    const zip = new JSZip();
    zip.file("01_scan.avif", new Uint8Array([4, 5, 6]));
    const zipBytes = await zip.generateAsync({ type: "uint8array" });
    const zipFile = new File([zipBytes as BlobPart], "ch01.cbz", { type: "application/zip" });

    const res = await importWorkspaceFiles({
      files: [svgFile, txtFile, emptyMimeWebp, zipFile],
      onStatusMessage: vi.fn(),
      onProjectRestored: vi.fn(),
    });

    expect(res.failureCount).toBe(2); // SVG + txt
    expect(res.newPages.map((p) => p.name)).toEqual(["01_scan.avif", "scan01.webp"]);

    // ZIP exceeding MAX_ARCHIVE_IMAGE_ENTRIES must be rejected cleanly
    const hugeZip = new JSZip();
    for (let i = 0; i <= MAX_ARCHIVE_IMAGE_ENTRIES; i++) {
      hugeZip.file(`p_${i}.png`, new Uint8Array([1]));
    }
    const hugeZipBytes = await hugeZip.generateAsync({ type: "uint8array" });
    const hugeZipFile = new File([hugeZipBytes as BlobPart], "bomb.zip", {
      type: "application/zip",
    });
    const bombRes = await importWorkspaceFiles({
      files: [hugeZipFile],
      onStatusMessage: vi.fn(),
      onProjectRestored: vi.fn(),
    });
    expect(bombRes.newPages).toHaveLength(0);
    expect(bombRes.failureCount).toBe(1);
  });

  it("FM-F04: deleteCleaningProject and deleteCleaningJob issue DELETE requests to cleaner proxy", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(Response.json({ deleted_jobs: 2 }, { status: 200 }));

    expect(await deleteCleaningProject("proj-clean-99")).toBe(true);
    expect(fetchSpy.mock.calls[0]?.[0]).toBe("/api/clean/v1/projects/proj-clean-99");
    expect(fetchSpy.mock.calls[0]?.[1]?.method).toBe("DELETE");

    expect(await deleteCleaningJob("a".repeat(32))).toBe(true);
    expect(fetchSpy.mock.calls[1]?.[0]).toBe(`/api/clean/v1/jobs/${"a".repeat(32)}`);
    expect(fetchSpy.mock.calls[1]?.[1]?.method).toBe("DELETE");
  });

  it("FM-F06: /api/clean proxy forwards Range/If-None-Match on GET, exportImageFilename rejects SVG, and exportLayeredPack preserves JPEG ext", async () => {
    expect(() => exportImageFilename("vector.svg", 0, "image/svg+xml")).toThrow(/ไม่รองรับชนิดภาพ/);

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const headers = new Headers(init?.headers as HeadersInit);
      expect(headers.get("range")).toBe("bytes=0-15");
      expect(headers.get("if-none-match")).toBe('"etag-1"');
      return new Response(new Uint8Array(16), {
        status: 206,
        headers: {
          "content-type": "image/png",
          "content-range": "bytes 0-15/100",
          "accept-ranges": "bytes",
        },
      });
    });

    const proxyRes = await cleanGet(
      new Request(`http://127.0.0.1:3000/api/clean/v1/jobs/${"b".repeat(32)}/assets/clean.png`, {
        method: "GET",
        headers: {
          host: "127.0.0.1:3000",
          range: "bytes=0-15",
          "if-none-match": '"etag-1"',
        },
      }),
      { params: Promise.resolve({ path: ["v1", "jobs", "b".repeat(32), "assets", "clean.png"] }) },
    );
    expect(proxyRes.status).toBe(206);
    expect(proxyRes.headers.get("content-range")).toBe("bytes 0-15/100");
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Verify exportLayeredPack writes JPEG original as .jpg and references .jpg in Photoshop script
    fetchSpy.mockRestore();
    const saveLocation = await import("@/lib/export/saveLocation");
    const savedBlobs: Array<{ blob: Blob; name: string }> = [];
    vi.spyOn(saveLocation, "saveBlob").mockImplementation(async (blob, name) => {
      savedBlobs.push({ blob, name });
      return name;
    });

    await exportLayeredPack({
      activePages: [
        { url: "data:image/jpeg;base64,/9j/4AAQSkZJRg==", name: "ch01_01.jpg" },
      ],
      destDir: null,
      excludedNote: "",
      exportableTotal: 1,
      failedExportPages: [],
      exportErrors: [],
      assertCurrentOutput: vi.fn(),
      reportRenderFailures: vi.fn(),
      cleaningResultsByPage: new Map(),
      getPageBubbles: () => [],
      setTranslationResult: vi.fn(),
      setExportRenderProgress: vi.fn(),
    });

    expect(savedBlobs).toHaveLength(1);
    const ab = await savedBlobs[0].blob.arrayBuffer();
    const pack = await JSZip.loadAsync(ab);
    expect(pack.file("Page_001/page_001_original.jpg")).not.toBeNull();
    expect(pack.file("Page_001/page_001_original.png")).toBeNull();
    const jsx = await pack.file("Page_001/build_layered_page_001.jsx")!.async("string");
    expect(jsx).toContain("page_001_original.jpg");
  });
});
