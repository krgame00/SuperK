"use client";

import type { ReactElement } from "react";
import { Eye, EyeOff } from "lucide-react";
import type { WorkspaceCanvasHostProps } from "../WorkspaceCanvasHost";

export type CanvasFocusAndStatusBarProps = Pick<
  WorkspaceCanvasHostProps,
  | "isFocusMode"
  | "isFocusToolbarVisible"
  | "onToggleFocusToolbar"
  | "onExitFocusMode"
  | "isThumbnailsCollapsed"
  | "workflowMessage"
  | "translationResult"
  | "onDismissTranslationResult"
  | "isTranslating"
  | "onCancelTranslation"
  | "modelPreference"
  | "onSwitchToAutoModel"
  | "toolbarPosition"
>;

export function CanvasFocusAndStatusBar({
  isFocusMode,
  isFocusToolbarVisible,
  onToggleFocusToolbar,
  onExitFocusMode,
  isThumbnailsCollapsed,
  workflowMessage,
  translationResult,
  onDismissTranslationResult,
  isTranslating,
  onCancelTranslation,
  modelPreference,
  onSwitchToAutoModel,
  toolbarPosition,
}: CanvasFocusAndStatusBarProps): ReactElement {
  return (
    <>
      {isFocusMode && (
        <div className="fixed top-3 right-3 z-40 flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleFocusToolbar}
            aria-label={
              isFocusToolbarVisible
                ? "ซ่อนแถบเครื่องมือคลีน (Ctrl+B)"
                : "แสดงแถบเครื่องมือคลีน (Ctrl+B)"
            }
            className="bg-surface/90 hover:bg-surface text-foreground/80 hover:text-foreground text-xs px-3 py-1.5 rounded-full border border-border/80 shadow-lg backdrop-blur-md transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer"
            title={isFocusToolbarVisible ? "ซ่อนแถบบน (Ctrl+B)" : "แสดงแถบบน (Ctrl+B)"}
          >
            {isFocusToolbarVisible ? (
              <EyeOff className="w-3.5 h-3.5 text-primary" />
            ) : (
              <Eye className="w-3.5 h-3.5 text-muted" />
            )}
            <span>{isFocusToolbarVisible ? "ซ่อนแถบบน" : "แสดงแถบบน"}</span>
            <kbd className="px-1.5 py-0.5 text-[10px] font-semibold bg-background/80 rounded border border-border/60 text-muted">
              B
            </kbd>
          </button>
          <button
            type="button"
            onClick={onExitFocusMode}
            aria-label="ออกจากโหมดโฟกัส (Esc หรือ F)"
            className="bg-surface/90 hover:bg-surface text-foreground/80 hover:text-foreground text-xs px-3 py-1.5 rounded-full border border-border/80 shadow-lg backdrop-blur-md transition-all active:scale-95 flex items-center gap-1.5 cursor-pointer"
            title="Exit Focus Mode (Esc / F)"
          >
            <span>ออกจากโหมดโฟกัส</span>
            <kbd className="px-1.5 py-0.5 text-[10px] font-semibold bg-background/80 rounded border border-border/60 text-muted">
              Esc
            </kbd>
          </button>
        </div>
      )}

      {workflowMessage && (!isFocusMode || !isFocusToolbarVisible) && (
        <div
          onClick={() => {
            if (translationResult) {
              onDismissTranslationResult();
            }
          }}
          role="status"
          aria-live="polite"
          className={`fixed left-1/2 -translate-x-1/2 z-40 bg-surface/90 backdrop-blur-md border border-primary/30 text-foreground px-4 py-1.5 rounded-full text-xs font-semibold shadow-lg animate-in fade-in duration-300 flex items-center gap-2 max-w-[90vw] truncate transition-all cursor-pointer hover:bg-surface select-none ${
            isFocusMode
              ? "bottom-5 sm:bottom-6 slide-in-from-bottom-2"
              : toolbarPosition === "top"
                ? isThumbnailsCollapsed
                  ? "bottom-12 sm:bottom-12 slide-in-from-bottom-2"
                  : "bottom-32 sm:bottom-34 slide-in-from-bottom-2"
                : "top-16 sm:top-18 slide-in-from-top-2"
          }`}
          title="คลิกเพื่อปิดการแจ้งเตือน"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse shrink-0" />
          <span className="truncate">{workflowMessage}</span>
          {modelPreference.engine !== "auto" &&
            translationResult?.startsWith("แปลไม่สำเร็จ") && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onSwitchToAutoModel();
                }}
                className="shrink-0 rounded border border-primary/40 px-2 py-0.5 text-primary hover:bg-primary/10"
              >
                เปลี่ยนเป็น Auto
              </button>
            )}
          {isTranslating && onCancelTranslation && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onCancelTranslation();
              }}
              className="shrink-0 rounded border border-red-400/50 px-2 py-0.5 font-semibold text-red-400 hover:bg-red-400/10"
              title="ยกเลิกงานที่กำลังทำ (ตรวจคำแปล/เติมคำแปล)"
            >
              ยกเลิก
            </button>
          )}
          {translationResult && (
            <span className="ml-1 text-muted hover:text-foreground text-xs leading-none">
              &times;
            </span>
          )}
        </div>
      )}
    </>
  );
}
