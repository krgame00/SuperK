import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SettingsShutdownCard } from "@/components/workspace/settings/SettingsShutdownCard";

describe("SettingsShutdownCard", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows an error and does not call onShutdownComplete when server returns HTTP 403", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({ error: "Forbidden" }, { status: 403 }),
    );
    const onShutdownComplete = vi.fn();

    render(
      <SettingsShutdownCard
        onClose={vi.fn()}
        onShutdownComplete={onShutdownComplete}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /ปิดระบบ SuperK ทั้งหมด/i }));
    fireEvent.click(screen.getByRole("button", { name: /ยืนยันปิดระบบ/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("โหมด Cloud");
    expect(onShutdownComplete).not.toHaveBeenCalled();
  });

  it("calls onShutdownComplete when server acknowledges shutdown with HTTP 200", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({ success: true }, { status: 200 }),
    );
    const onShutdownComplete = vi.fn();

    render(
      <SettingsShutdownCard
        onClose={vi.fn()}
        onShutdownComplete={onShutdownComplete}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /ปิดระบบ SuperK ทั้งหมด/i }));
    fireEvent.click(screen.getByRole("button", { name: /ยืนยันปิดระบบ/i }));

    await waitFor(() => {
      expect(onShutdownComplete).toHaveBeenCalledTimes(1);
    });
  });
});
