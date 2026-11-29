import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { MaskEditor } from "@/components/cleaning/MaskEditor";
import * as maskEditsModule from "@/lib/cleaning/maskEdits";
import type { CleaningRegion } from "@/lib/cleaning/types";
import { undoManager } from "@/lib/undoManager";

const primaryRegion: CleaningRegion = {
  id: "region-1",
  rect: { x: 10, y: 10, width: 20, height: 12 },
  route: "flat",
  confidence: 0.9,
  status: "preserved",
  residualScore: 0,
  damageScore: 0,
  pageRole: "comic",
  textRole: "review",
  eligibilityConfidence: 0.7,
  automaticAction: "preserve",
  protectionReasons: ["low-confidence"],
};

const secondaryRegion: CleaningRegion = {
  ...primaryRegion,
  id: "region-2",
  rect: { x: 50, y: 40, width: 20, height: 12 },
};

const SEED_PIXELS: Array<[number, number]> = [
  [11, 11],
  [12, 11],
  [11, 12],
  [12, 12],
];

function pixelOffset(x: number, y: number, width = 100): number {
  return (y * width + x) * 4;
}

function countPaintedInRect(imageData: ImageData, rect: CleaningRegion["rect"]): number {
  let count = 0;
  for (let y = rect.y; y < rect.y + rect.height; y += 1) {
    for (let x = rect.x; x < rect.x + rect.width; x += 1) {
      if (imageData.data[pixelOffset(x, y, imageData.width) + 3] > 0) {
        count += 1;
      }
    }
  }
  return count;
}

function renderMaskEditor(props: Partial<React.ComponentProps<typeof MaskEditor>> = {}) {
  return render(
    <MaskEditor
      sourceUrl="blob:clean"
      maskUrl="blob:mask"
      regions={[primaryRegion]}
      onClose={vi.fn()}
      onRetry={vi.fn().mockResolvedValue(undefined)}
      {...props}
    />,
  );
}

describe("MaskEditor canvas characterization (pre-Phase 2 baseline)", () => {
  beforeEach(() => {
    undoManager.clear();

    class MockImage {
      naturalWidth = 100;
      naturalHeight = 80;
      width = 100;
      height = 80;
      onload: (() => void) | null = null;
      private _src = "";
      set src(value: string) {
        this._src = value;
        setTimeout(() => {
          this.onload?.();
        }, 0);
      }
      get src() {
        return this._src;
      }
    }
    vi.stubGlobal("Image", MockImage);

    const mockContext = {
      drawImage: vi.fn(),
      getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => {
        const width = w || 100;
        const height = h || 80;
        const data = new ImageData(new Uint8ClampedArray(width * height * 4), width, height);
        for (const [x, y] of SEED_PIXELS) {
          const idx = pixelOffset(x, y, width);
          data.data[idx] = 255;
          data.data[idx + 3] = 255;
        }
        return data;
      }),
      putImageData: vi.fn(),
      createImageData: vi.fn((w: number, h: number) => new ImageData(new Uint8ClampedArray(w * h * 4), w, h)),
    };

    HTMLCanvasElement.prototype.getContext = vi.fn(
      () => mockContext as unknown as CanvasRenderingContext2D,
    ) as unknown as typeof HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getBoundingClientRect = vi.fn(() => ({
      left: 0,
      top: 0,
      width: 100,
      height: 80,
      right: 100,
      bottom: 80,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }));
    HTMLCanvasElement.prototype.setPointerCapture = vi.fn();
  });

  async function waitForLoadedCanvas(): Promise<{
    canvas: HTMLCanvasElement;
    context: CanvasRenderingContext2D;
  }> {
    const canvas = (await screen.findByRole("application", {
      name: "พื้นที่แก้ Mask",
    })) as HTMLCanvasElement;
    const context = canvas.getContext("2d")!;
    await waitFor(() => {
      const latest = vi.mocked(context.putImageData).mock.calls.at(-1)?.[0];
      expect(latest?.data[pixelOffset(11, 11) + 3]).toBeGreaterThan(0);
    });
    return { canvas, context };
  }

  // ── Group 1: Stroke → mask state (paint / erase / restore + region clamping) ──
  describe("Group 1: Stroke to mask state & region clamping", () => {
    test("paint, erase, and restore pointer strokes mutate expected RGBA channels", async () => {
      renderMaskEditor();
      const { canvas, context } = await waitForLoadedCanvas();

      // 1. Paint at (22, 16) inside primaryRegion (x=10..30, y=10..22)
      fireEvent.pointerDown(canvas, { clientX: 22, clientY: 16, pointerId: 1, button: 0 });
      fireEvent.pointerMove(canvas, { clientX: 24, clientY: 16, pointerId: 1 });
      fireEvent.pointerUp(canvas, { pointerId: 1 });

      const afterPaint = vi.mocked(context.putImageData).mock.calls.at(-1)?.[0];
      expect(afterPaint).toBeDefined();
      const paintIdx = pixelOffset(22, 16);
      expect(afterPaint!.data[paintIdx]).toBe(255);
      expect(afterPaint!.data[paintIdx + 1]).toBe(70);
      expect(afterPaint!.data[paintIdx + 2]).toBe(90);
      expect(afterPaint!.data[paintIdx + 3]).toBe(255);

      // 2. Switch to erase ("ไม่ลบตรงนี้") and erase seeded pixel (11, 11)
      fireEvent.click(screen.getByRole("button", { name: "ไม่ลบตรงนี้" }));
      expect(screen.getByRole("status")).toHaveTextContent("โหมดลบ Mask");

      fireEvent.pointerDown(canvas, { clientX: 11, clientY: 11, pointerId: 2, button: 0 });
      fireEvent.pointerUp(canvas, { pointerId: 2 });

      const afterErase = vi.mocked(context.putImageData).mock.calls.at(-1)?.[0];
      const eraseIdx = pixelOffset(11, 11);
      expect(afterErase!.data[eraseIdx + 3]).toBe(0);
      expect(afterErase!.data[eraseIdx + 2]).toBe(1); // excluded pixel sentinel

      // 3. Switch to restore ("กู้เฉพาะส่วน") and stroke inside region at (16, 16)
      fireEvent.click(screen.getByRole("button", { name: "กู้เฉพาะส่วน" }));
      expect(screen.getByRole("status")).toHaveTextContent("โหมดกู้ภาพเดิม");

      fireEvent.pointerDown(canvas, { clientX: 16, clientY: 16, pointerId: 3, button: 0 });
      fireEvent.pointerUp(canvas, { pointerId: 3 });

      const afterRestore = vi.mocked(context.putImageData).mock.calls.at(-1)?.[0];
      const restoreIdx = pixelOffset(16, 16);
      expect(afterRestore!.data[restoreIdx]).toBe(45);
      expect(afterRestore!.data[restoreIdx + 1]).toBe(145);
      expect(afterRestore!.data[restoreIdx + 2]).toBe(255);
      expect(afterRestore!.data[restoreIdx + 3]).toBe(150);
    });

    test("submitting clips out-of-region paint strokes to the authorized region rect", async () => {
      let encodedMask: ImageData | undefined;
      HTMLCanvasElement.prototype.toBlob = vi.fn(function (
        this: HTMLCanvasElement,
        callback: BlobCallback,
      ) {
        const ctx = this.getContext("2d")!;
        encodedMask = vi.mocked(ctx.putImageData).mock.calls.at(-1)?.[0];
        callback(new Blob(["mask"], { type: "image/png" }));
      });
      const onRetry = vi.fn().mockResolvedValue(undefined);
      renderMaskEditor({ onRetry });
      const { canvas } = await waitForLoadedCanvas();

      // Paint well outside primaryRegion (x=10..30, y=10..22)
      fireEvent.pointerDown(canvas, { clientX: 80, clientY: 70, pointerId: 1, button: 0 });
      fireEvent.pointerUp(canvas, { pointerId: 1 });

      fireEvent.click(screen.getByRole("button", { name: "ใช้กับจุดนี้" }));

      await waitFor(() => {
        expect(onRetry).toHaveBeenCalledTimes(1);
      });
      expect(encodedMask).toBeDefined();
      // Outside-region pixel must remain 0 in encoded grayscale mask
      expect(encodedMask!.data[pixelOffset(80, 70)]).toBe(0);
      // Seeded inside-region pixel remains white (255)
      expect(encodedMask!.data[pixelOffset(11, 11)]).toBe(255);
    });
  });

  // ── Group 2: Undo / Redo wired to statusMessage & region guard ──
  describe("Group 2: Undo/Redo & statusMessage synchronization", () => {
    test("undo button and Ctrl+Y redo replay strokes and update statusMessage", async () => {
      renderMaskEditor();
      const { canvas, context } = await waitForLoadedCanvas();

      // Before stroke: (24, 16) is transparent
      const initial = vi.mocked(context.putImageData).mock.calls.at(-1)?.[0];
      expect(initial!.data[pixelOffset(24, 16) + 3]).toBe(0);

      // Stroke at (24, 16)
      fireEvent.pointerDown(canvas, { clientX: 24, clientY: 16, pointerId: 1, button: 0 });
      fireEvent.pointerUp(canvas, { pointerId: 1 });

      const painted = vi.mocked(context.putImageData).mock.calls.at(-1)?.[0];
      expect(painted!.data[pixelOffset(24, 16) + 3]).toBe(255);

      // Click Undo button
      fireEvent.click(screen.getByRole("button", { name: "Undo Mask" }));
      const undone = vi.mocked(context.putImageData).mock.calls.at(-1)?.[0];
      expect(undone!.data[pixelOffset(24, 16) + 3]).toBe(0);
      expect(screen.getByRole("status")).toHaveTextContent("เลิกทำแล้ว");

      // Redo via Ctrl+Y on dialog
      const dialog = screen.getByRole("dialog");
      fireEvent.keyDown(dialog, { key: "y", ctrlKey: true });
      const redone = vi.mocked(context.putImageData).mock.calls.at(-1)?.[0];
      expect(redone).toBeDefined();
      // Live stroke writes alpha=255 via applyEditorBrushInPlace, while undo/redo
      // replay uses applyEditorBrush -> applyBrush (PAINT_ALPHA = 150). Pin this
      // exact live/replay difference so Phase 2 stays strictly zero-behavior-change.
      expect(redone!.data[pixelOffset(24, 16) + 3]).toBe(150);
      expect(screen.getByRole("status")).toHaveTextContent("ทำซ้ำแล้ว");
    });

    test("Ctrl+Z does not replay a stroke from region-1 after switching to region-2", async () => {
      renderMaskEditor({ regions: [primaryRegion, secondaryRegion] });
      const { canvas, context } = await waitForLoadedCanvas();

      // Paint inside region-1
      fireEvent.pointerDown(canvas, { clientX: 24, clientY: 16, pointerId: 1, button: 0 });
      fireEvent.pointerUp(canvas, { pointerId: 1 });

      // Switch to region-2
      fireEvent.click(screen.getByRole("button", { name: "จุดถัดไป" }));
      await waitFor(() => {
        expect(screen.getByRole("combobox", { name: "จุดที่แก้ไข" })).toHaveValue("region-2");
      });

      const callsBeforeUndo = vi.mocked(context.putImageData).mock.calls.length;
      const dialog = screen.getByRole("dialog");
      fireEvent.keyDown(dialog, { key: "z", ctrlKey: true });

      // Guard must prevent replaying region-1's undo callback into region-2's canvas
      expect(vi.mocked(context.putImageData).mock.calls.length).toBe(callsBeforeUndo);
    });
  });

  // ── Group 3: Dilation (dilationRadius, dilateMask, reset contracts) ──
  describe("Group 3: Dilation rendering & reset contracts", () => {
    test("changing dilation expands mask pixels inside region rect and resets cleanly to 0px", async () => {
      const dilateSpy = vi.spyOn(maskEditsModule, "dilateMask");
      renderMaskEditor();
      const { context } = await waitForLoadedCanvas();

      const baseline = vi.mocked(context.putImageData).mock.calls.at(-1)?.[0];
      expect(baseline).toBeDefined();
      const baselineCount = countPaintedInRect(baseline!, primaryRegion.rect);

      const dilationSelect = screen.getByRole("combobox", { name: "ขยายขอบ Mask" });
      fireEvent.change(dilationSelect, { target: { value: "4" } });

      expect(dilateSpy).toHaveBeenCalledWith(expect.any(ImageData), 4, primaryRegion.rect);
      const dilated = vi.mocked(context.putImageData).mock.calls.at(-1)?.[0];
      expect(dilated).toBeDefined();
      expect(countPaintedInRect(dilated!, primaryRegion.rect)).toBeGreaterThan(baselineCount);
      expect(screen.getByRole("status")).toHaveTextContent("ขยายขอบ Mask +4px (Dilation)");

      fireEvent.change(dilationSelect, { target: { value: "0" } });
      const restored = vi.mocked(context.putImageData).mock.calls.at(-1)?.[0];
      expect(restored).toBeDefined();
      expect(countPaintedInRect(restored!, primaryRegion.rect)).toBe(baselineCount);
      expect(screen.getByRole("status")).toHaveTextContent("ขนาด Mask ปกติ");

      dilateSpy.mockRestore();
    });

    test("dilationRadius resets to 0 on region switch and after completing a brush stroke", async () => {
      renderMaskEditor({ regions: [primaryRegion, secondaryRegion] });
      const { canvas } = await waitForLoadedCanvas();

      const dilationSelect = screen.getByRole("combobox", { name: "ขยายขอบ Mask" });
      fireEvent.change(dilationSelect, { target: { value: "4" } });
      expect(dilationSelect).toHaveValue("4");

      // Switching region resets dilationRadius to 0
      fireEvent.click(screen.getByRole("button", { name: "จุดถัดไป" }));
      await waitFor(() => {
        expect(dilationSelect).toHaveValue("0");
      });

      // Completing a brush stroke snapshots base mask and resets dilationRadius to 0
      fireEvent.change(dilationSelect, { target: { value: "2" } });
      expect(dilationSelect).toHaveValue("2");

      fireEvent.pointerDown(canvas, { clientX: 55, clientY: 45, pointerId: 1, button: 0 });
      fireEvent.pointerUp(canvas, { pointerId: 1 });

      expect(dilationSelect).toHaveValue("0");
    });
  });

  // ── Group 4: Zoom / Pan (clamp 0.5–4.0, fit-zoom, resetZoom, Space+drag) ──
  describe("Group 4: Zoom/Pan clamping, fit-zoom, resetZoom, and Space+drag", () => {
    test("clamps zoom between 50% (0.5) and 400% (4.0) via buttons and wheel events", async () => {
      const { container } = renderMaskEditor();
      await waitForLoadedCanvas();

      const zoomInBtn = screen.getByRole("button", { name: "ซูมเข้า" });
      for (let i = 0; i < 15; i += 1) {
        fireEvent.click(zoomInBtn);
      }
      expect(screen.getByTitle("คลิกเพื่อรีเซ็ตขนาดภาพ")).toHaveTextContent("400%");

      const panWrapper = container.querySelector(
        '[style*="transform-origin: center center"]',
      ) as HTMLElement;
      expect(panWrapper).not.toBeNull();
      expect(panWrapper.style.transform).toContain("scale(4)");

      // Wheel down repeatedly to hit lower clamp 0.5 (50%)
      const workspace = panWrapper.parentElement!;
      for (let i = 0; i < 25; i += 1) {
        fireEvent.wheel(workspace, { deltaY: 120 });
      }
      expect(screen.getByTitle("คลิกเพื่อรีเซ็ตขนาดภาพ")).toHaveTextContent("50%");
      expect(panWrapper.style.transform).toContain("scale(0.5)");
    });

    test("fits selected region on image load and resets to 100% / (0px, 0px) via resetZoom", async () => {
      const { container } = renderMaskEditor();
      await waitForLoadedCanvas();

      const panWrapper = container.querySelector(
        '[style*="transform-origin: center center"]',
      ) as HTMLElement;
      const workspace = panWrapper.parentElement!;
      const img = container.querySelector("img")!;

      Object.defineProperty(workspace, "clientWidth", { value: 800, configurable: true });
      Object.defineProperty(workspace, "clientHeight", { value: 600, configurable: true });
      Object.defineProperty(img, "clientWidth", { value: 400, configurable: true });
      Object.defineProperty(img, "clientHeight", { value: 320, configurable: true });

      fireEvent.load(img);

      // Fit zoom should zoom in (> 100%) and translate toward primaryRegion center
      expect(screen.getByTitle("คลิกเพื่อรีเซ็ตขนาดภาพ")).not.toHaveTextContent("100%");
      expect(panWrapper.style.transform).not.toBe("scale(1) translate(0px, 0px)");

      // Click "พอดีหน้าจอ" (resetZoom)
      fireEvent.click(screen.getByRole("button", { name: "พอดีหน้าจอ" }));
      expect(screen.getByTitle("คลิกเพื่อรีเซ็ตขนาดภาพ")).toHaveTextContent("100%");
      expect(panWrapper.style.transform).toBe("scale(1) translate(0px, 0px)");
      expect(screen.getByRole("status")).toHaveTextContent("รีเซ็ตขนาดภาพพอดีหน้าจอ");
    });

    test("Space + pointer drag pans the canvas without painting mask pixels", async () => {
      const { container } = renderMaskEditor();
      const { canvas, context } = await waitForLoadedCanvas();

      const callsBeforePan = vi.mocked(context.putImageData).mock.calls.length;
      const panWrapper = container.querySelector(
        '[style*="transform-origin: center center"]',
      ) as HTMLElement;

      // Hold Space with target = canvas (bubbles to dialog keyDown)
      fireEvent.keyDown(canvas, { key: " " });
      fireEvent.pointerDown(canvas, { clientX: 10, clientY: 10, pointerId: 5, button: 0 });
      fireEvent.pointerMove(canvas, { clientX: 35, clientY: 25, pointerId: 5 });
      fireEvent.pointerUp(canvas, { pointerId: 5 });
      fireEvent.keyUp(canvas, { key: " " });

      expect(panWrapper.style.transform).toBe("scale(1) translate(25px, 15px)");
      // Panning must NOT draw onto the mask canvas
      expect(vi.mocked(context.putImageData).mock.calls.length).toBe(callsBeforePan);
    });
  });
});
