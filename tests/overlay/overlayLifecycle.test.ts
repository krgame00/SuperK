import { describe, expect, it, vi } from "vitest";
import {
  runElementOverlayCleanup,
  setElementOverlayCleanup,
} from "@/lib/overlay/overlayLifecycle";

describe("overlayLifecycle element cleanup registry", () => {
  it("invokes registered cleanup once and ignores subsequent calls", () => {
    const el = document.createElement("div");
    const cleanup = vi.fn();

    setElementOverlayCleanup(el, cleanup);
    runElementOverlayCleanup(el);
    runElementOverlayCleanup(el);

    expect(cleanup).toHaveBeenCalledTimes(1);
  });
});
