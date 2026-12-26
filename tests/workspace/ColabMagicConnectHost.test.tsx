// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import toast from "react-hot-toast";
import { ColabMagicConnectHost } from "@/components/workspace/ColabMagicConnectHost";
import {
  SUPERK_REMOTE_CLEANER_SECRET_KEY,
  SUPERK_REMOTE_CLEANER_URL_KEY,
  clearRemoteCleanerConfig,
  encodeCleanerMagicConnectHash,
  parseCleanerMagicConnectHash,
  saveRemoteCleanerConfig,
} from "@/lib/cleaning/cleanerEndpoint";

vi.mock("react-hot-toast", () => {
  const fn = Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
  });
  return { default: fn };
});

describe("ColabMagicConnectHost & Magic Connect Hash codec", () => {
  beforeEach(() => {
    clearRemoteCleanerConfig();
    window.history.replaceState(null, "", "/");
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    clearRemoteCleanerConfig();
    window.history.replaceState(null, "", "/");
    vi.restoreAllMocks();
  });

  it("round-trips #superk-cleaner=<base64url> payloads and rejects malformed hashes", () => {
    const hash = encodeCleanerMagicConnectHash({
      url: "https://colab-t4.trycloudflare.com/",
      secret: "secret_token-123",
    });
    expect(hash.startsWith("#superk-cleaner=")).toBe(true);
    expect(parseCleanerMagicConnectHash(hash)).toEqual({
      url: "https://colab-t4.trycloudflare.com",
      secret: "secret_token-123",
    });

    // Rejects invalid prefix, non-JSON, unsupported version, or embedded credentials
    expect(parseCleanerMagicConnectHash("")).toBeNull();
    expect(parseCleanerMagicConnectHash("#other=abc")).toBeNull();
    expect(parseCleanerMagicConnectHash("#superk-cleaner=!!!invalid!!!")).toBeNull();
    const badUrlPayload = Buffer.from(
      JSON.stringify({ v: 1, u: "javascript:alert(1)", s: "x" }),
      "utf8",
    )
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    expect(parseCleanerMagicConnectHash(`#superk-cleaner=${badUrlPayload}`)).toBeNull();
  });

  it("strips hash immediately, displays confirmation dialog, and connects + probes on confirm", async () => {
    const hash = encodeCleanerMagicConnectHash({
      url: "https://t4-magic.trycloudflare.com",
      secret: "colab-magic-secret",
    });
    window.history.replaceState(null, "", `/${hash}`);

    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({
        loaded: true,
        gpu_available: true,
        torch_cuda: true,
        ort_providers: ["CUDAExecutionProvider"],
      }),
    );

    render(<ColabMagicConnectHost />);

    // Hash must be stripped immediately from URL bar before confirmation
    expect(window.location.hash).toBe("");
    expect(screen.getByText("เชื่อมต่อ Google Colab GPU Cleaner")).toBeTruthy();
    expect(screen.getByText("https://t4-magic.trycloudflare.com")).toBeTruthy();
    expect(screen.getByText(/แนบ Cleaner Secret มาด้วยแล้ว/)).toBeTruthy();
    expect(localStorage.getItem(SUPERK_REMOTE_CLEANER_URL_KEY)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "เชื่อมต่อและทดสอบเลย" }));

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith(
        expect.stringContaining("GPU (CUDA)"),
        expect.any(Object),
      );
    });

    expect(localStorage.getItem(SUPERK_REMOTE_CLEANER_URL_KEY)).toBe(
      "https://t4-magic.trycloudflare.com",
    );
    expect(localStorage.getItem(SUPERK_REMOTE_CLEANER_SECRET_KEY)).toBe("colab-magic-secret");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("เชื่อมต่อ Google Colab GPU Cleaner")).toBeNull();
  });

  it("leaves localStorage untouched when user cancels Magic Connect dialog", () => {
    const hash = encodeCleanerMagicConnectHash({
      url: "https://untrusted.trycloudflare.com",
      secret: "secret",
    });
    window.history.replaceState(null, "", `/${hash}`);
    const fetchMock = vi.spyOn(globalThis, "fetch");

    render(<ColabMagicConnectHost />);

    expect(window.location.hash).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));

    expect(screen.queryByText("เชื่อมต่อ Google Colab GPU Cleaner")).toBeNull();
    expect(localStorage.getItem(SUPERK_REMOTE_CLEANER_URL_KEY)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not probe on startup when no remote URL is saved, and probes once when saved", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const { unmount } = render(<ColabMagicConnectHost />);
    expect(fetchMock).not.toHaveBeenCalled();
    unmount();

    saveRemoteCleanerConfig({
      url: "https://saved-static.ngrok-free.app",
      secret: "saved-secret",
      autoFallback: true,
    });
    fetchMock.mockResolvedValueOnce(new Response("Offline", { status: 530 }));

    render(<ColabMagicConnectHost />);

    await waitFor(() => {
      expect(toast).toHaveBeenCalledWith(
        expect.stringContaining("สลับกลับเซิร์ฟเวอร์หลักอัตโนมัติ"),
        expect.objectContaining({ id: "superk-remote-cleaner-startup" }),
      );
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
