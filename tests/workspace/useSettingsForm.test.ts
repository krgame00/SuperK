import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSettingsForm } from "@/components/workspace/settings/useSettingsForm";
import type { CustomUploadedFont } from "@/lib/customFonts";

const mockFonts: CustomUploadedFont[] = [
  {
    id: "font-1",
    familyName: "MyMangaFont",
    fileName: "my-manga.ttf",
    cssValue: '"MyMangaFont", sans-serif',
    mimeType: "font/ttf",
    byteLength: 1024,
    createdAt: 1700000000000,
  },
];

let subscribeListener: (() => void) | null = null;
const hydrateMock = vi.fn<() => Promise<CustomUploadedFont[]>>();
const listMock = vi.fn<() => Promise<CustomUploadedFont[]>>();

vi.mock("@/lib/customFonts", () => ({
  hydrateStoredCustomFonts: () => hydrateMock(),
  listCustomFonts: () => listMock(),
  subscribeCustomFonts: (listener: () => void) => {
    subscribeListener = listener;
    return () => {
      subscribeListener = null;
    };
  },
}));

describe("useSettingsForm", () => {
  beforeEach(() => {
    subscribeListener = null;
    hydrateMock.mockReset().mockResolvedValue(mockFonts);
    listMock.mockReset().mockResolvedValue([]);
  });

  it("hydrates customFonts on mount and refreshes on subscription events", async () => {
    const onClose = vi.fn();
    const { result } = renderHook(() =>
      useSettingsForm({ isOpen: true, focusApiKey: false, onClose }),
    );

    await waitFor(() => {
      expect(result.current.customFonts).toEqual(mockFonts);
    });

    const refreshed: CustomUploadedFont[] = [
      ...mockFonts,
      {
        id: "font-2",
        familyName: "ActionFont",
        fileName: "action.otf",
        cssValue: '"ActionFont", sans-serif',
        mimeType: "font/otf",
        byteLength: 2048,
        createdAt: 1700000001000,
      },
    ];
    listMock.mockResolvedValueOnce(refreshed);

    act(() => {
      subscribeListener?.();
    });

    await waitFor(() => {
      expect(result.current.customFonts).toEqual(refreshed);
    });
  });

  it("closes open pickers in layered order on Escape before closing the modal", () => {
    const onClose = vi.fn();
    const { result } = renderHook(() =>
      useSettingsForm({ isOpen: true, focusApiKey: false, onClose }),
    );

    act(() => {
      result.current.setFontPickerOpen(true);
      result.current.setFontSearch("itim");
      result.current.setModelPickerOpen(true);
      result.current.setModelSearch("flash");
    });

    // 1st Escape: closes font picker and clears fontSearch
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
    });
    expect(result.current.fontPickerOpen).toBe(false);
    expect(result.current.fontSearch).toBe("");
    expect(result.current.modelPickerOpen).toBe(true);
    expect(onClose).not.toHaveBeenCalled();

    // 2nd Escape: closes model picker and clears modelSearch
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
    });
    expect(result.current.modelPickerOpen).toBe(false);
    expect(result.current.modelSearch).toBe("");
    expect(onClose).not.toHaveBeenCalled();

    // 3rd Escape: closes modal
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("ignores Escape when modal is closed", () => {
    const onClose = vi.fn();
    renderHook(() =>
      useSettingsForm({ isOpen: false, focusApiKey: false, onClose }),
    );

    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("exposes picker close and shutdown completion callbacks", () => {
    const onClose = vi.fn();
    const { result } = renderHook(() =>
      useSettingsForm({ isOpen: true, focusApiKey: false, onClose }),
    );

    act(() => {
      result.current.setFontPickerOpen(true);
      result.current.setModelPickerOpen(true);
    });
    act(() => {
      result.current.handleCloseFontPicker();
      result.current.handleCloseModelPicker();
      result.current.handleShutdownComplete();
    });

    expect(result.current.fontPickerOpen).toBe(false);
    expect(result.current.modelPickerOpen).toBe(false);
    expect(result.current.isShutdownComplete).toBe(true);
  });
});
