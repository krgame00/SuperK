import {
  Columns,
  GalleryVertical,
  RectangleHorizontal,
} from "lucide-react";
import { SavedTextSizeControls } from "@/components/workspace/SavedTextSizeControls";
import {
  WORKSPACE_LAYER_LABELS,
  type WorkspaceLayer,
} from "@/lib/workspace/layerLabels";
import type { WorkspaceHeaderHostProps } from "./types";

type DesktopUtilitiesGroupProps = Pick<
  WorkspaceHeaderHostProps,
  | "pages"
  | "currentPageUrl"
  | "textSizePoints"
  | "operationBusy"
  | "currentCleaningResult"
  | "workspaceLayer"
  | "hasCurrentTranslation"
  | "viewLayout"
  | "isSplitView"
  | "onToggleOriginalTranslated"
  | "onLayerChange"
  | "onToggleViewLayout"
  | "onToggleSplitView"
  | "onResizeSavedText"
>;

const HEADER_LAYERS: WorkspaceLayer[] = ["original", "clean", "translated", "mask"];

export function DesktopUtilitiesGroup({
  pages,
  currentPageUrl,
  textSizePoints,
  operationBusy,
  currentCleaningResult,
  workspaceLayer,
  hasCurrentTranslation,
  viewLayout,
  isSplitView,
  onToggleOriginalTranslated,
  onLayerChange,
  onToggleViewLayout,
  onToggleSplitView,
  onResizeSavedText,
}: DesktopUtilitiesGroupProps) {
  const handleSelectLayer = (nextLayer: WorkspaceLayer) => {
    if (onLayerChange) {
      onLayerChange(nextLayer);
      return;
    }
    if (
      (nextLayer === "original" && workspaceLayer !== "original") ||
      (nextLayer !== "original" && workspaceLayer === "original")
    ) {
      onToggleOriginalTranslated();
    }
  };

  return (
    <div
      className="flex items-center gap-2"
      role="group"
      aria-label="มุมมองและเลเยอร์"
    >
      {/* Layer Switcher (single source of truth on desktop) */}
      <div
        className="inline-flex items-center gap-0.5 rounded-lg bg-surface p-0.5 border border-border shrink-0"
        role="radiogroup"
        aria-label="เลือกเลเยอร์ภาพ"
      >
        {HEADER_LAYERS.map((item) => {
          const meta = WORKSPACE_LAYER_LABELS[item];
          const isSelected = workspaceLayer === item;
          const isDisabled =
            ((item === "clean" || item === "mask") && !currentCleaningResult) ||
            (item === "translated" && !hasCurrentTranslation);
          const disabledReason =
            item === "translated" && !hasCurrentTranslation
              ? "ยังไม่มีคำแปลสำหรับหน้านี้"
              : (item === "clean" || item === "mask") && !currentCleaningResult
                ? "ยังไม่มีภาพคลีนสำหรับหน้านี้"
                : meta.title;

          return (
            <button
              key={item}
              type="button"
              role="radio"
              aria-checked={isSelected}
              aria-label={meta.label}
              title={disabledReason}
              disabled={isDisabled}
              onClick={() => handleSelectLayer(item)}
              className={`h-6.5 rounded-md px-2.5 text-xs font-medium transition-colors duration-150 cursor-pointer select-none whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-35 ${
                isSelected
                  ? "bg-surface-hover text-foreground font-semibold shadow-[inset_0_-2px_0_var(--primary)]"
                  : "text-muted hover:text-foreground hover:bg-surface-hover/60"
              }`}
            >
              {meta.shortLabel}
            </button>
          );
        })}
      </div>

      {/* Layout + Split View Segmented Group */}
      <div
        className="inline-flex items-center gap-0.5 rounded-lg bg-surface p-0.5 border border-border shrink-0"
        role="group"
        aria-label="โหมดการแสดงผล"
      >
        <button
          type="button"
          onClick={() => {
            if (viewLayout !== "single") onToggleViewLayout();
          }}
          disabled={pages.length === 0}
          aria-pressed={viewLayout === "single"}
          aria-label="โหมดทีละหน้า"
          title="โหมดทีละหน้า"
          className={`h-6.5 w-7 rounded-md flex items-center justify-center transition-colors duration-150 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
            viewLayout === "single"
              ? "bg-surface-hover text-foreground shadow-[inset_0_-2px_0_var(--primary)]"
              : "text-muted hover:text-foreground hover:bg-surface-hover/60"
          }`}
        >
          <RectangleHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => {
            if (viewLayout !== "scroll") onToggleViewLayout();
          }}
          disabled={pages.length === 0}
          aria-pressed={viewLayout === "scroll"}
          aria-label="โหมดเลื่อนอ่าน"
          title="โหมดเลื่อนอ่าน"
          className={`h-6.5 w-7 rounded-md flex items-center justify-center transition-colors duration-150 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
            viewLayout === "scroll"
              ? "bg-surface-hover text-foreground shadow-[inset_0_-2px_0_var(--primary)]"
              : "text-muted hover:text-foreground hover:bg-surface-hover/60"
          }`}
        >
          <GalleryVertical className="w-3.5 h-3.5" aria-hidden="true" />
        </button>

        {onToggleSplitView && (
          <>
            <div className="h-4 w-px bg-border mx-0.5" aria-hidden="true" />
            <button
              type="button"
              onClick={onToggleSplitView}
              disabled={pages.length === 0}
              aria-pressed={isSplitView}
              aria-label={
                isSplitView
                  ? "ปิดโหมดเปรียบเทียบสองฝั่ง (Split View)"
                  : "เปิดโหมดเปรียบเทียบสองฝั่ง (Split View)"
              }
              title={
                isSplitView
                  ? "ปิดโหมดเทียบสองฝั่ง (Split View)"
                  : "โหมดเทียบสองฝั่ง (Split View)"
              }
              className={`h-6.5 w-7 rounded-md flex items-center justify-center transition-colors duration-150 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                isSplitView
                  ? "bg-surface-hover text-foreground shadow-[inset_0_-2px_0_var(--primary)]"
                  : "text-muted hover:text-foreground hover:bg-surface-hover/60"
              }`}
            >
              <Columns className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </>
        )}
      </div>

      {/* Saved Text Size Controls */}
      <SavedTextSizeControls
        key={currentPageUrl}
        pageUrl={currentPageUrl}
        points={textSizePoints}
        busy={operationBusy}
        onResize={onResizeSavedText}
      />
    </div>
  );
}
