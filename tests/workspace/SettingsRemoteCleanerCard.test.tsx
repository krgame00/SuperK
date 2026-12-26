// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SettingsRemoteCleanerCard } from "@/components/workspace/settings/SettingsRemoteCleanerCard";
import {
  SUPERK_REMOTE_CLEANER_FALLBACK_KEY,
  SUPERK_REMOTE_CLEANER_SECRET_KEY,
  SUPERK_REMOTE_CLEANER_URL_KEY,
  clearRemoteCleanerConfig,
  saveRemoteCleanerConfig,
} from "@/lib/cleaning/cleanerEndpoint";
import { createCleaningJob } from "@/lib/cleaning/client";

describe("SettingsRemoteCleanerCard & Remote/Colab cleaner endpoint", () => {
  beforeEach(() => {
    clearRemoteCleanerConfig();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    clearRemoteCleanerConfig();
    vi.restoreAllMocks();
  });

  it("saves Colab URL + Secret, tests /api/clean/v1/models/status, and forwards headers on cleaning jobs", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({
        loaded: false,
        idle_timeout_seconds: 0,
        gpu_available: true,
        torch_cuda: true,
        ort_providers: ["CUDAExecutionProvider", "CPUExecutionProvider"],
      }),
    );

    render(<SettingsRemoteCleanerCard isOpen={true} />);

    const urlInput = screen.getByLabelText("Remote / Colab Cleaner URL");
    const secretInput = screen.getByLabelText("Cleaner Secret (รหัสลับ)");
    fireEvent.change(urlInput, { target: { value: "https://colab-gpu.trycloudflare.com/" } });
    fireEvent.change(secretInput, { target: { value: "my-colab-secret" } });
    fireEvent.click(screen.getByRole("button", { name: "บันทึกและทดสอบการเชื่อมต่อ" }));

    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toContain("GPU (CUDA)");
    });

    expect(localStorage.getItem(SUPERK_REMOTE_CLEANER_URL_KEY)).toBe(
      "https://colab-gpu.trycloudflare.com",
    );
    expect(localStorage.getItem(SUPERK_REMOTE_CLEANER_SECRET_KEY)).toBe("my-colab-secret");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const probeHeaders = fetchMock.mock.calls[0][1]?.headers as Headers;
    expect(probeHeaders.get("x-superk-cleaner-url")).toBe(
      "https://colab-gpu.trycloudflare.com",
    );
    expect(probeHeaders.get("x-superk-cleaner-secret")).toBe("my-colab-secret");

    // Subsequent createCleaningJob automatically inherits saved headers
    fetchMock.mockResolvedValueOnce(
      Response.json({ job_id: "job-colab", status: "queued", stage: "queued" }, { status: 202 }),
    );
    await createCleaningJob(new Blob(["png"], { type: "image/png" }));
    const jobHeaders = fetchMock.mock.calls[1][1]?.headers as Headers;
    expect(jobHeaders.get("x-superk-cleaner-url")).toBe(
      "https://colab-gpu.trycloudflare.com",
    );
    expect(jobHeaders.get("x-superk-cleaner-secret")).toBe("my-colab-secret");
    expect(jobHeaders.get("x-superk-cleaner-fallback")).toBeNull();
  });

  it("defers URL error until blur/submit, toggles secret visibility, surfaces 401, and resets cleanly", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({ detail: "Unauthorized" }, { status: 401 }),
    );

    render(<SettingsRemoteCleanerCard isOpen={true} />);

    const urlInput = screen.getByLabelText("Remote / Colab Cleaner URL");
    const secretInput = screen.getByLabelText("Cleaner Secret (รหัสลับ)") as HTMLInputElement;

    // Typing partial invalid URL must not show premature error before blur
    fireEvent.change(urlInput, { target: { value: "not-a-url" } });
    expect(urlInput.getAttribute("aria-invalid")).toBe("false");

    // Blurring flags the field as invalid
    fireEvent.blur(urlInput);
    expect(urlInput.getAttribute("aria-invalid")).toBe("true");
    expect(fetchMock).not.toHaveBeenCalled();

    // Toggle secret visibility
    const toggleBtn = screen.getByRole("button", { name: "แสดง Cleaner Secret" });
    expect(toggleBtn.getAttribute("aria-pressed")).toBe("false");
    expect(secretInput.type).toBe("password");
    fireEvent.click(toggleBtn);
    expect(secretInput.type).toBe("text");
    expect(
      screen.getByRole("button", { name: "ซ่อน Cleaner Secret" }).getAttribute("aria-pressed"),
    ).toBe("true");

    // Fix URL -> error clears, submit -> 401 error message shown
    fireEvent.change(urlInput, { target: { value: "https://colab-gpu.trycloudflare.com" } });
    expect(urlInput.getAttribute("aria-invalid")).toBe("false");
    fireEvent.change(secretInput, { target: { value: "wrong-secret" } });
    fireEvent.click(screen.getByRole("button", { name: "บันทึกและทดสอบการเชื่อมต่อ" }));

    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toContain("HTTP 401");
    });

    // Reset clears localStorage and probes default server
    fetchMock.mockResolvedValueOnce(
      Response.json({ loaded: false, gpu_available: false, torch_cuda: false }),
    );
    fireEvent.click(screen.getByRole("button", { name: "ใช้ค่าเริ่มต้น" }));
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toContain("เซิร์ฟเวอร์เริ่มต้น");
    });
    expect(localStorage.getItem(SUPERK_REMOTE_CLEANER_URL_KEY)).toBeNull();
    expect(localStorage.getItem(SUPERK_REMOTE_CLEANER_SECRET_KEY)).toBeNull();
  });

  it("auto-probes saved remote URL on open, preserves draft while toggling Auto-Fallback, and sends fallback header on jobs", async () => {
    saveRemoteCleanerConfig({
      url: "https://fixed-colab.ngrok-free.app",
      secret: "fixed-secret",
      autoFallback: false,
    });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("Tunnel offline", { status: 530 }),
    );

    render(<SettingsRemoteCleanerCard isOpen={true} />);

    // Auto-probes saved URL immediately and reports HTTP 530 Thai message
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toContain("HTTP 530");
    });
    const probeHeaders = fetchMock.mock.calls[0][1]?.headers as Headers;
    expect(probeHeaders.get("x-superk-cleaner-fallback")).toBeNull();

    // Edit draft URL and toggle Auto-Fallback -> draft URL must NOT be wiped
    const urlInput = screen.getByLabelText("Remote / Colab Cleaner URL") as HTMLInputElement;
    fireEvent.change(urlInput, { target: { value: "https://draft-edit.ngrok-free.app" } });
    const fallbackCheckbox = screen.getByLabelText(/สลับกลับเซิร์ฟเวอร์หลักอัตโนมัติ/i) as HTMLInputElement;
    expect(fallbackCheckbox.checked).toBe(false);
    fireEvent.click(fallbackCheckbox);
    expect(fallbackCheckbox.checked).toBe(true);
    expect(localStorage.getItem(SUPERK_REMOTE_CLEANER_FALLBACK_KEY)).toBe("1");
    expect(urlInput.value).toBe("https://draft-edit.ngrok-free.app");

    // Subsequent job sends x-superk-cleaner-fallback: 1
    fetchMock.mockResolvedValueOnce(
      Response.json({ job_id: "job-fb", status: "queued", stage: "queued" }, { status: 202 }),
    );
    await createCleaningJob(new Blob(["png"], { type: "image/png" }));
    const jobHeaders = fetchMock.mock.calls[1][1]?.headers as Headers;
    expect(jobHeaders.get("x-superk-cleaner-fallback")).toBe("1");

    // External update (e.g. Magic Connect) updates fields live
    act(() => {
      saveRemoteCleanerConfig({
        url: "https://magic-updated.trycloudflare.com",
        secret: "magic-secret",
      });
    });
    await waitFor(() => {
      expect(urlInput.value).toBe("https://magic-updated.trycloudflare.com");
    });
  });
});
