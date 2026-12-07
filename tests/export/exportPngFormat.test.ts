import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { downloadTranslatedImage } from "@/lib/overlay/exportTranslatedImage";

describe("downloadTranslatedImage export format parity", () => {
  let container: HTMLDivElement;
  let toDataURLSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    container = document.createElement("div");
    const img = document.createElement("img");
    Object.defineProperty(img, "naturalWidth", { value: 400 });
    Object.defineProperty(img, "naturalHeight", { value: 600 });
    container.appendChild(img);

    toDataURLSpy = vi.fn((mime?: string) =>
      mime === "image/png" ? "data:image/png;base64,PNGDATA" : "data:image/jpeg;base64,JPGDATA",
    );

    vi.spyOn(document, "createElement").mockImplementation(((tagName: string) => {
      if (tagName === "canvas") {
        return {
          width: 0,
          height: 0,
          getContext: () => ({ drawImage: vi.fn() }),
          toDataURL: toDataURLSpy,
        } as unknown as HTMLCanvasElement;
      }
      return document.createElementNS("http://www.w3.org/1999/xhtml", tagName);
    }) as typeof document.createElement);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("defaults to image/jpeg 0.9 to preserve mobile RAM for jpg/auto exports", () => {
    const out = downloadTranslatedImage("offscreen", -1, "page.jpg", true, container);
    expect(out).toBe("data:image/jpeg;base64,JPGDATA");
    expect(toDataURLSpy).toHaveBeenCalledWith("image/jpeg", 0.9);
  });

  it("encodes lossless image/png without JPEG pre-compression when png is explicitly requested", () => {
    const out = downloadTranslatedImage("offscreen", -1, "page.png", true, container, "image/png");
    expect(out).toBe("data:image/png;base64,PNGDATA");
    expect(toDataURLSpy).toHaveBeenCalledWith("image/png");
  });
});
