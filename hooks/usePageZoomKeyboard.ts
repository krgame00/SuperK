"use client";

import { useEffect, type Dispatch, type SetStateAction } from "react";

export interface UsePageZoomKeyboardOptions {
  viewLayout: "single" | "scroll";
  setIsSpacePressed: Dispatch<SetStateAction<boolean>>;
  zoomIn: () => void;
  zoomOut: () => void;
  resetToFit: () => void;
  zoomTo: (targetScale: number) => void;
}

export function usePageZoomKeyboard({
  viewLayout,
  setIsSpacePressed,
  zoomIn,
  zoomOut,
  resetToFit,
  zoomTo,
}: UsePageZoomKeyboardOptions): void {
  // Spacebar key listener for universal Hand Tool pan activation
  useEffect(() => {
    if (viewLayout !== "single") {
      setIsSpacePressed(false);
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space" || e.key === " ") {
        const activeEl = typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
        const target = e.target as HTMLElement | null;

        const isInteractive = (el: HTMLElement | null) =>
          Boolean(
            el &&
              (el.tagName === "INPUT" ||
                el.tagName === "TEXTAREA" ||
                el.tagName === "SELECT" ||
                el.isContentEditable ||
                (typeof el.closest === "function" &&
                  Boolean(el.closest('button, a, [role="button"], [role="dialog"]')))),
          );

        if (isInteractive(target) || isInteractive(activeEl)) {
          return;
        }

        setIsSpacePressed(true);
        e.preventDefault();
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space" || e.key === " ") {
        setIsSpacePressed(false);
      }
    };

    const handleBlur = () => {
      setIsSpacePressed(false);
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleBlur);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleBlur);
    };
  }, [viewLayout, setIsSpacePressed]);

  // Global Keyboard shortcuts (+, -, 0, 1)
  useEffect(() => {
    if (viewLayout !== "single") return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
      const target = e.target as HTMLElement | null;

      const isInput = (el: HTMLElement | null) =>
        el &&
        (el.tagName === "INPUT" ||
          el.tagName === "TEXTAREA" ||
          el.tagName === "SELECT" ||
          el.isContentEditable);

      if (isInput(target) || isInput(activeEl)) {
        return;
      }

      if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        zoomIn();
      } else if (e.key === "-" || e.key === "_") {
        e.preventDefault();
        zoomOut();
      } else if (e.key === "0") {
        e.preventDefault();
        resetToFit();
      } else if (e.key === "1") {
        e.preventDefault();
        zoomTo(1.0);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [viewLayout, zoomIn, zoomOut, resetToFit, zoomTo]);
}
