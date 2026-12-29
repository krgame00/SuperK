import { describe, it, expect, vi, beforeEach } from "vitest";
import { AUTO_MODEL_PREFERENCE } from "@/lib/translation/modelPreference";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

// Mock hooks and heavy modules for WorkspacePage
vi.mock("@/hooks/useCleaning", () => ({
  useCleaning: () => ({
    cleanPage: vi.fn(),
    cleanCurrentPage: vi.fn(async () => {}),
    retryRegion: vi.fn(),
    currentResult: null,
    progress: null,
    error: null,
    resultsByPage: new Map(),
  }),
}));

vi.mock("@/hooks/useTranslation", () => ({
  useTranslation: () => ({
    targetLang: "Thai",
    setTargetLang: vi.fn(),
    sourceLang: "auto",
    setSourceLang: vi.fn(),
    modelPreference: AUTO_MODEL_PREFERENCE,
    setModelPreference: vi.fn(),
    textStyle: {
      fontFamily: "Itim, sans-serif",
      textColor: "#000000",
      textOutline: "#FFFFFF",
      fontSizeMultiplier: 1.0,
    },
    setTextStyle: vi.fn(),
    nsfwBypassMode: false,
    setNsfwBypassMode: vi.fn(),
    isTranslating: false,
    setIsTranslating: vi.fn(),
    translationResult: null,
    setTranslationResult: vi.fn(),
    showTranslate: false,
    setShowTranslate: vi.fn(),
    activeBubbles: [],
    setActiveBubbles: vi.fn(),
    userApiKey: "",
    setUserApiKey: vi.fn(),
    restoreSavedSession: vi.fn(async () => null),
    clearSavedSession: vi.fn(),
    saveStatus: "idle",
    saveError: null,
    retrySaveSession: vi.fn(),
    workflowPhase: null,
    batchFailures: [],
    retryFailedPages: vi.fn(),
    invalidatePageTranslation: vi.fn(),
    bubbleCacheRef: { current: new Map() },
    translatedImageCacheRef: { current: new Map() },
    pageTargetCacheRef: { current: new Map() },
  }),
}));

vi.mock("@/lib/translationOverlay", () => ({
  downloadTranslatedImage: vi.fn(),
  applyTranslationOverlay: vi.fn(),
}));

import { SettingsModal } from "@/components/workspace/SettingsModal";
import WorkspacePage from "@/src/app/page";

describe("SettingsModal Accessibility", () => {
  const defaultProps = {
    isOpen: true,
    onClose: vi.fn(),
    sourceLang: "auto",
    onSourceLangChange: vi.fn(),
    textStyle: {
      fontFamily: "Itim, sans-serif",
      fontSizeMultiplier: 1.0,
      textColor: "#000000",
      textOutline: "#ffffff",
    },
    onTextStyleChange: vi.fn(),
    modelPreference: AUTO_MODEL_PREFERENCE,
    onModelPreferenceChange: vi.fn(),
    userApiKey: "",
    onUserApiKeyChange: vi.fn(),
    glossary: [{ source: "Luffy", target: "ลูฟี่" }],
    onGlossaryChange: vi.fn(),
  };

  it("associates labels with their corresponding input and select controls via htmlFor and id", () => {
    render(<SettingsModal {...defaultProps} />);

    expect(screen.getByRole("heading", { name: "ตั้งค่า" })).toBeInTheDocument();
    expect(screen.getByLabelText("ตัวอย่างรูปแบบข้อความ")).toBeInTheDocument();

    // Source language select
    const sourceLangSelect = screen.getByLabelText(/Source Language/i);
    expect(sourceLangSelect).toBeInTheDocument();
    expect(sourceLangSelect.id).toBe("settings-source-lang");

    // Font family select
    const fontFamilySelect = screen.getByLabelText(/Font Family/i);
    expect(fontFamilySelect).toBeInTheDocument();
    expect(fontFamilySelect.id).toBe("settings-font-family");

    // Text color
    const textColorInput = screen.getByLabelText(/Text Color/i);
    expect(textColorInput).toBeInTheDocument();
    expect(textColorInput.id).toBe("settings-text-color");

    // Text outline
    const textOutlineInput = screen.getByLabelText(/Outline Color/i);
    expect(textOutlineInput).toBeInTheDocument();
    expect(textOutlineInput.id).toBe("settings-text-outline");

    // Font size multiplier
    const fontSizeInput = screen.getByLabelText(/Font Size Multiplier/i);
    expect(fontSizeInput).toBeInTheDocument();
    expect(fontSizeInput.id).toBe("settings-font-size");

    // Model preference
    const modelPicker = screen.getByRole("button", { name: /Model Preference/i });
    expect(modelPicker).toBeInTheDocument();
    expect(modelPicker.id).toBe("settings-model-preference");

    // API key
    const apiKeyInput = screen.getByLabelText(/Gemini API Key/i);
    expect(apiKeyInput).toBeInTheDocument();
    expect(apiKeyInput.id).toBe("settings-api-key");
  });

  it("previews color changes locally before committing them to the workspace", () => {
    const onTextStyleChange = vi.fn();
    render(<SettingsModal {...defaultProps} onTextStyleChange={onTextStyleChange} />);

    const colorInput = screen.getByLabelText(/Text Color/i);
    const preview = screen.getByLabelText("ตัวอย่างรูปแบบข้อความ");
    const previewText = preview.querySelector("span:last-child") as HTMLElement;

    fireEvent.change(colorInput, { target: { value: "#ff3366" } });

    expect(previewText).toHaveStyle({ color: "#ff3366" });
    expect(onTextStyleChange).not.toHaveBeenCalled();

    fireEvent.blur(colorInput);
    expect(onTextStyleChange).toHaveBeenCalledTimes(1);
  });

  it("restores focus to the trigger element when closed", () => {
    const trigger = document.createElement("button");
    trigger.setAttribute("id", "trigger-btn");
    document.body.appendChild(trigger);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    const onClose = vi.fn();
    const { rerender } = render(<SettingsModal {...defaultProps} onClose={onClose} />);

    // When modal opens, focus moves to close button
    const closeBtn = screen.getByLabelText("ปิด Settings");
    expect(document.activeElement).toBe(closeBtn);

    // When modal closes, focus returns to trigger
    rerender(<SettingsModal {...defaultProps} isOpen={false} onClose={onClose} />);
    expect(document.activeElement).toBe(trigger);

    document.body.removeChild(trigger);
  });

  it("focuses and selects the API key when opened from missing-key recovery", async () => {
    render(
      <SettingsModal
        {...defaultProps}
        userApiKey="AIzaSy-existing"
        focusApiKey={true}
        onValidateApiKey={vi.fn(async () => ({ ok: true }))}
      />,
    );

    const input = screen.getByLabelText(/Gemini API Key/i) as HTMLInputElement;
    await waitFor(() => expect(document.activeElement).toBe(input));
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(input.value.length);
  });

  it("keeps Settings open with an inline error when API key validation fails", async () => {
    const onValidated = vi.fn();
    render(
      <SettingsModal
        {...defaultProps}
        userApiKey="bad-key"
        focusApiKey={true}
        onValidateApiKey={vi.fn(async () => ({
          ok: false,
          message: "API Key ใช้งานไม่ได้",
        }))}
        onApiKeyValidated={onValidated}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /บันทึกและตรวจสอบ API Key/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("API Key ใช้งานไม่ได้");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(onValidated).not.toHaveBeenCalled();
  });

  it("marks API key recovery ready after validation without sending translation work", async () => {
    const onValidated = vi.fn();
    const onValidate = vi.fn(async () => ({ ok: true, message: "API Key พร้อมใช้งาน" }));
    render(
      <SettingsModal
        {...defaultProps}
        userApiKey="good-key"
        focusApiKey={true}
        onValidateApiKey={onValidate}
        onApiKeyValidated={onValidated}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /บันทึกและตรวจสอบ API Key/i }));
    expect(await screen.findByRole("status")).toHaveTextContent("API Key พร้อมใช้งาน");
    expect(onValidate).toHaveBeenCalledWith("good-key");
    expect(onValidated).toHaveBeenCalledTimes(1);
  });
});

describe("WorkspacePage Accessibility & P1 Controls", () => {
  beforeEach(() => {
    globalThis.HTMLCanvasElement.prototype.getContext = vi.fn(() => null);
    globalThis.URL.createObjectURL = vi.fn(() => "blob:mock");
    globalThis.URL.revokeObjectURL = vi.fn();
  });

  it("renders a focusable file input with accessible label in empty state", () => {
    render(<WorkspacePage />);

    // The file input should have id="file-upload-input" and be in the document
    const fileInput = document.getElementById("file-upload-input");
    expect(fileInput).toBeInTheDocument();
    expect(fileInput).toHaveAttribute("type", "file");
    expect(fileInput).toHaveAttribute("multiple");
    expect(fileInput).toHaveClass("sr-only"); // Visually hidden but accessible in focus tree

    // The label pointing to it should be present
    const label = screen.getByText(/เลือกไฟล์มังงะ/i);
    expect(label).toBeInTheDocument();
  });

  it("renders Settings button on header in empty state", () => {
    render(<WorkspacePage />);
    const settingsBtn = screen.getByRole("button", { name: /เปิดหน้าต่างตั้งค่า/i });
    expect(settingsBtn).toBeInTheDocument();

    const desktopHeader = document.querySelector<HTMLElement>("[data-workspace-header-desktop]");
    const mobileHeader = document.querySelector<HTMLElement>("[data-workspace-header-mobile]");
    expect(desktopHeader).toHaveClass("hidden", "lg:flex");
    expect(mobileHeader).toHaveClass("flex", "lg:hidden");
  });

  it("renders skip-to-main link targeting #workspace-main and keeps Settings heading at h2", () => {
    render(<WorkspacePage />);
    const skipLink = screen.getByRole("link", { name: "ข้ามไปยังพื้นที่ทำงาน" });
    expect(skipLink).toHaveAttribute("href", "#workspace-main");
    expect(document.getElementById("workspace-main")).toBeInTheDocument();

    const { unmount } = render(
      <SettingsModal
        isOpen={true}
        onClose={vi.fn()}
        sourceLang="auto"
        onSourceLangChange={vi.fn()}
        textStyle={{
          fontFamily: "Itim, sans-serif",
          fontSizeMultiplier: 1.0,
          textColor: "#000000",
          textOutline: "#ffffff",
        }}
        onTextStyleChange={vi.fn()}
        modelPreference={AUTO_MODEL_PREFERENCE}
        onModelPreferenceChange={vi.fn()}
        userApiKey=""
        onUserApiKeyChange={vi.fn()}
      />,
    );
    const settingsHeading = screen.getByRole("heading", { level: 2, name: "ตั้งค่า" });
    expect(settingsHeading.tagName).toBe("H2");
    unmount();
  });
});
