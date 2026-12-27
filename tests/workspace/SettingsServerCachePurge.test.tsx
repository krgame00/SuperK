import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import toast from "react-hot-toast";

vi.mock("react-hot-toast", () => {
  const fn = Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
  });
  return { default: fn };
});

import { SettingsSystemAndExportSection } from "@/components/workspace/settings/SettingsSystemAndExportSection";

describe("SettingsSystemAndExportSection server cache purge", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("calls /v1/jobs/purge and then /v1/jobs/flush-memory and reports released model memory", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/v1/jobs/purge")) {
        return Response.json({ deleted: 3 }, { status: 200 });
      }
      if (url.includes("/v1/jobs/flush-memory")) {
        return Response.json({ status: "ok" }, { status: 200 });
      }
      return Response.json({ pairingToken: "tok" }, { status: 200 });
    });

    render(
      <SettingsSystemAndExportSection
        isOpen={true}
        onClose={vi.fn()}
        autoProceedOnReview={false}
        nsfwBypassMode={false}
        parallelPages={1}
        onShutdownComplete={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "ล้างภาพค้างบนเซิร์ฟเวอร์คลีน" }));

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith(
        "ล้างภาพค้างบนเซิร์ฟเวอร์แล้ว 3 งาน และคืนหน่วยความจำโมเดลแล้ว",
      );
    });

    const calledUrls = fetchMock.mock.calls.map(([input]) =>
      typeof input === "string" ? input : input.toString(),
    );
    const purgeIdx = calledUrls.findIndex((url) => url.endsWith("/api/clean/v1/jobs/purge"));
    const flushIdx = calledUrls.findIndex((url) => url.endsWith("/api/clean/v1/jobs/flush-memory"));
    expect(purgeIdx).toBeGreaterThanOrEqual(0);
    expect(flushIdx).toBeGreaterThan(purgeIdx);
  });
});
