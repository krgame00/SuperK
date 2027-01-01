"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
  type SetStateAction,
} from "react";
import {
  hydrateStoredCustomFonts,
  listCustomFonts,
  subscribeCustomFonts,
  type CustomUploadedFont,
} from "@/lib/customFonts";

export interface UseSettingsFormOptions {
  isOpen: boolean;
  focusApiKey: boolean;
  onClose: () => void;
}

export interface UseSettingsFormReturn {
  dialogRef: RefObject<HTMLDivElement | null>;
  closeRef: RefObject<HTMLButtonElement | null>;
  apiKeyInputRef: RefObject<HTMLInputElement | null>;
  customFonts: CustomUploadedFont[];
  setCustomFonts: Dispatch<SetStateAction<CustomUploadedFont[]>>;
  fontPickerOpen: boolean;
  setFontPickerOpen: Dispatch<SetStateAction<boolean>>;
  fontSearch: string;
  setFontSearch: Dispatch<SetStateAction<string>>;
  modelPickerOpen: boolean;
  setModelPickerOpen: Dispatch<SetStateAction<boolean>>;
  modelSearch: string;
  setModelSearch: Dispatch<SetStateAction<string>>;
  isShutdownComplete: boolean;
  handleCloseModelPicker: () => void;
  handleCloseFontPicker: () => void;
  handleShutdownComplete: () => void;
  handleKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
}

export function useSettingsForm({
  isOpen,
  focusApiKey,
  onClose,
}: UseSettingsFormOptions): UseSettingsFormReturn {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const apiKeyInputRef = useRef<HTMLInputElement>(null);
  const previousActiveElementRef = useRef<HTMLElement | null>(null);

  const [customFonts, setCustomFonts] = useState<CustomUploadedFont[]>([]);
  const [fontPickerOpen, setFontPickerOpen] = useState(false);
  const [fontSearch, setFontSearch] = useState("");
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [modelSearch, setModelSearch] = useState("");
  const [isShutdownComplete, setIsShutdownComplete] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const applyFonts = (fonts: CustomUploadedFont[]) => {
      if (cancelled) return;
      setCustomFonts((prev) =>
        prev.length === 0 && fonts.length === 0 ? prev : fonts,
      );
    };
    void hydrateStoredCustomFonts().then(applyFonts);
    const unsubscribe = subscribeCustomFonts(() => {
      void listCustomFonts().then(applyFonts);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (isOpen) {
      previousActiveElementRef.current = document.activeElement as HTMLElement | null;
      if (focusApiKey) {
        const focusFrame = window.requestAnimationFrame(() => {
          apiKeyInputRef.current?.focus();
          apiKeyInputRef.current?.select();
        });
        return () => window.cancelAnimationFrame(focusFrame);
      }

      closeRef.current?.focus();
      return;
    }

    if (previousActiveElementRef.current) {
      previousActiveElementRef.current.focus?.();
      previousActiveElementRef.current = null;
    }
  }, [isOpen, focusApiKey]);

  // Document-level Escape (checklist P1-4): the dialog's own onKeyDown only
  // fires for events that bubble through the dialog subtree, so Escape could
  // appear broken when focus sat in a picker or another nested control.
  // Layered order: close an open picker first, then the modal.
  useEffect(() => {
    if (!isOpen) return;
    const handleDocumentEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (fontPickerOpen) {
        setFontPickerOpen(false);
        setFontSearch("");
        return;
      }
      if (modelPickerOpen) {
        setModelPickerOpen(false);
        setModelSearch("");
        return;
      }
      onClose();
    };
    document.addEventListener("keydown", handleDocumentEscape);
    return () => document.removeEventListener("keydown", handleDocumentEscape);
  }, [isOpen, fontPickerOpen, modelPickerOpen, onClose]);

  const handleCloseModelPicker = useCallback(() => {
    setModelPickerOpen(false);
  }, []);

  const handleCloseFontPicker = useCallback(() => {
    setFontPickerOpen(false);
  }, []);

  const handleShutdownComplete = useCallback(() => {
    setIsShutdownComplete(true);
  }, []);

  const handleKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") return;

    const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    if (!focusable?.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }, []);

  return {
    dialogRef,
    closeRef,
    apiKeyInputRef,
    customFonts,
    setCustomFonts,
    fontPickerOpen,
    setFontPickerOpen,
    fontSearch,
    setFontSearch,
    modelPickerOpen,
    setModelPickerOpen,
    modelSearch,
    setModelSearch,
    isShutdownComplete,
    handleCloseModelPicker,
    handleCloseFontPicker,
    handleShutdownComplete,
    handleKeyDown,
  };
}
