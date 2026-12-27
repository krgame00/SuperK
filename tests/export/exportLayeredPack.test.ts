import { beforeEach, describe, expect, it, vi } from "vitest";

const saveBlobMock = vi.fn();
const exportImageBlobMock = vi.fn();

vi.mock("@/lib/export/saveLocation", () => ({
  saveBlob: (...args: unknown[]) => saveBlobMock(...args),
}));

vi.mock("@/lib/export/pageSource", () => ({
  exportImageBlob: (...args: unknown[]) => exportImageBlobMock(...args),
  convertExportBlobToFormat: vi.fn(),
  exportImageFilename: vi.fn((i: number) => `page_${i + 1}.png`),
  resolvePageExportUrl: vi.fn((p: { url: string }) => p.url),
}));

import { exportLayeredPack } from "@/lib/export/exportStrategies";

describe("exportLayeredPack stale-output guard", () => {
  beforeEach(() => {
    saveBlobMock.mockReset();
    exportImageBlobMock.mockReset();
    exportImageBlobMock.mockResolvedValue(new Blob(["img"], { type: "image/png" }));
  });

  it("aborts before calling saveBlob when assertCurrentOutput throws after zip generation", async () => {
    let calls = 0;
    const assertCurrentOutput = vi.fn(() => {
      calls += 1;
      if (calls >= 2) {
        throw new Error("STALE_EXPORT_OUTPUT");
      }
    });

    await exportLayeredPack({
      activePages: [{ url: "blob:p1", name: "page1.png" }],
      destDir: null,
      excludedNote: "",
      exportableTotal: 1,
      failedExportPages: [],
      exportErrors: [],
      assertCurrentOutput,
      reportRenderFailures: vi.fn(),
      cleaningResultsByPage: new Map(),
      getPageBubbles: () => [],
      setTranslationResult: vi.fn(),
      setExportRenderProgress: vi.fn(),
    });

    expect(assertCurrentOutput).toHaveBeenCalledTimes(2);
    expect(saveBlobMock).not.toHaveBeenCalled();
  });

  it("aborts before zipping when assertCurrentOutput throws during page fetch loop", async () => {
    const assertCurrentOutput = vi.fn(() => {
      throw new Error("STALE_EXPORT_OUTPUT");
    });

    await exportLayeredPack({
      activePages: [{ url: "blob:p1", name: "page1.png" }],
      destDir: null,
      excludedNote: "",
      exportableTotal: 1,
      failedExportPages: [],
      exportErrors: [],
      assertCurrentOutput,
      reportRenderFailures: vi.fn(),
      cleaningResultsByPage: new Map(),
      getPageBubbles: () => [],
      setTranslationResult: vi.fn(),
      setExportRenderProgress: vi.fn(),
    });

    expect(assertCurrentOutput).toHaveBeenCalledTimes(1);
    expect(saveBlobMock).not.toHaveBeenCalled();
  });
});
