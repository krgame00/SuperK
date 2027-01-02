"use client";

import type { ReactElement, ReactNode } from "react";
import {
  AlertCircle,
  ListOrdered,
  PanelRightClose,
  PanelRightOpen,
  SlidersHorizontal,
} from "lucide-react";

export type RightStudioTab = "text" | "inspector" | "remnants";

export interface RightStudioPaneProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  activeTab: RightStudioTab;
  onTabChange: (tab: RightStudioTab) => void;
  textCount: number;
  hasSelection: boolean;
  openRemnantCount: number;
  textContent: ReactNode;
  inspectorContent: ReactNode;
  remnantsContent: ReactNode;
  isFocusMode: boolean;
}

export function RightStudioPane({
  isOpen,
  onOpenChange,
  activeTab,
  onTabChange,
  textCount,
  hasSelection,
  openRemnantCount,
  textContent,
  inspectorContent,
  remnantsContent,
  isFocusMode,
}: RightStudioPaneProps): ReactElement | null {
  if (isFocusMode) return null;

  const openTab = (tab: RightStudioTab) => {
    onTabChange(tab);
    onOpenChange(true);
  };

  if (!isOpen) {
    return (
      <aside
        data-inspector-panel="true"
        data-testid="right-studio-rail"
        aria-label="แถบเครื่องมือฝั่งขวาแบบย่อ"
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className="hidden lg:flex w-12 shrink-0 flex-col items-center gap-2 border-l border-border/80 bg-surface/90 py-2.5 select-none z-30"
      >
        <button
          type="button"
          onClick={() => onOpenChange(true)}
          title="ขยายแผงฝั่งขวา"
          aria-label="ขยายแผงฝั่งขวา"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-surface-hover hover:text-foreground transition-colors cursor-pointer"
        >
          <PanelRightOpen className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="h-px w-6 bg-border/70" aria-hidden="true" />

        <button
          type="button"
          onClick={() => openTab("text")}
          title={`รายการข้อความ (${textCount})`}
          aria-label={`เปิดแท็บข้อความ (${textCount})`}
          className={`relative inline-flex h-9 w-9 items-center justify-center rounded-xl transition-colors cursor-pointer ${
            activeTab === "text"
              ? "bg-primary/15 text-primary-text border border-primary/30"
              : "text-muted hover:bg-surface-hover hover:text-foreground"
          }`}
        >
          <ListOrdered className="h-4 w-4" aria-hidden="true" />
          {textCount > 0 && (
            <span className="absolute -top-1 -right-1 inline-flex min-w-4 h-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-content">
              {textCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => openTab("inspector")}
          title="คุณสมบัติข้อความและรูปภาพ"
          aria-label="เปิดแท็บคุณสมบัติ"
          className={`relative inline-flex h-9 w-9 items-center justify-center rounded-xl transition-colors cursor-pointer ${
            activeTab === "inspector"
              ? "bg-primary/15 text-primary-text border border-primary/30"
              : "text-muted hover:bg-surface-hover hover:text-foreground"
          }`}
        >
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          {hasSelection && (
            <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-primary" />
          )}
        </button>

        <button
          type="button"
          onClick={() => openTab("remnants")}
          title={`จุดสงสัย (${openRemnantCount})`}
          aria-label={`เปิดแท็บจุดสงสัย (${openRemnantCount})`}
          className={`relative inline-flex h-9 w-9 items-center justify-center rounded-xl transition-colors cursor-pointer ${
            activeTab === "remnants"
              ? "bg-primary/15 text-primary-text border border-primary/30"
              : "text-muted hover:bg-surface-hover hover:text-foreground"
          }`}
        >
          <AlertCircle className="h-4 w-4" aria-hidden="true" />
          {openRemnantCount > 0 && (
            <span className="absolute -top-1 -right-1 inline-flex min-w-4 h-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-black">
              {openRemnantCount}
            </span>
          )}
        </button>
      </aside>
    );
  }

  return (
    <aside
      data-inspector-panel="true"
      data-testid="right-studio-pane"
      aria-label="แผงสตูดิโอฝั่งขวา"
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="hidden lg:flex w-[348px] shrink-0 flex-col h-full min-h-0 border-l border-border/80 bg-surface/95 z-30 overflow-hidden"
    >
      {/* Unified 3-Tab Header */}
      <div className="flex items-center justify-between gap-1 border-b border-border/80 bg-background/70 px-2 py-1.5 shrink-0 select-none">
        <div
          className="flex flex-1 items-center gap-0.5 rounded-lg bg-surface p-0.5 border border-border/70"
          role="tablist"
          aria-label="เลือกแท็บแผงขวา"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "text"}
            onClick={() => onTabChange("text")}
            className={`flex-1 inline-flex h-7 items-center justify-center gap-1 rounded-md px-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === "text"
                ? "bg-primary text-primary-content shadow-xs"
                : "text-muted hover:text-foreground hover:bg-surface-hover/80"
            }`}
          >
            <ListOrdered className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>ข้อความ</span>
            {textCount > 0 && (
              <span
                className={`inline-flex min-w-4 h-4 items-center justify-center rounded-full px-1 text-[10px] font-bold ${
                  activeTab === "text"
                    ? "bg-white/20 text-white"
                    : "bg-primary/15 text-primary-text"
                }`}
              >
                {textCount}
              </span>
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "inspector"}
            onClick={() => onTabChange("inspector")}
            className={`flex-1 inline-flex h-7 items-center justify-center gap-1 rounded-md px-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === "inspector"
                ? "bg-primary text-primary-content shadow-xs"
                : "text-muted hover:text-foreground hover:bg-surface-hover/80"
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>คุณสมบัติ</span>
            {hasSelection && activeTab !== "inspector" && (
              <span className="h-1.5 w-1.5 rounded-full bg-primary shrink-0" />
            )}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "remnants"}
            onClick={() => onTabChange("remnants")}
            className={`flex-1 inline-flex h-7 items-center justify-center gap-1 rounded-md px-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === "remnants"
                ? "bg-primary text-primary-content shadow-xs"
                : "text-muted hover:text-foreground hover:bg-surface-hover/80"
            }`}
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>จุดสงสัย</span>
            {openRemnantCount > 0 && (
              <span
                className={`inline-flex min-w-4 h-4 items-center justify-center rounded-full px-1 text-[10px] font-bold ${
                  activeTab === "remnants"
                    ? "bg-white/20 text-white"
                    : "bg-amber-500/20 text-amber-400"
                }`}
              >
                {openRemnantCount}
              </span>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={() => onOpenChange(false)}
          title="ย่อแผงฝั่งขวา"
          aria-label="ย่อแผงฝั่งขวา"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-surface-hover hover:text-foreground transition-colors cursor-pointer"
        >
          <PanelRightClose className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {/* Active Tab Content */}
      <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
        {activeTab === "text" && textContent}
        {activeTab === "inspector" && inspectorContent}
        {activeTab === "remnants" && remnantsContent}
      </div>
    </aside>
  );
}
