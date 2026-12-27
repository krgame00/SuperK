"use client";

import type { Dispatch, ReactElement, SetStateAction } from "react";
import { SlidersHorizontal } from "lucide-react";
import { WarpPanel } from "@/components/editing/WarpPanel";
import { ImageLayerPanel } from "@/components/editing/ImageLayerPanel";
import { TextPropertiesPanel } from "@/components/editing/TextPropertiesPanel";
import { ColorMatchStatus } from "@/components/colorMatching/ColorMatchStatus";
import type { ImageLayer, TextLayer, WarpEffect } from "@/lib/editing/commands";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import { undoManager } from "@/lib/undoManager";
import { normalizePageKey } from "@/lib/editing/imageLayerStore";
import type { WorkspaceExportPage } from "@/hooks/useExportOrchestrator";
import type { WorkspaceCanvasHostProps } from "./types";

export interface SelectedBubbleBridge {
  bubble: TranslatedBubble;
  bubbleId: string;
  getFontSize: () => number;
  getGeometry?: () => { x: number; y: number; width: number; height: number };
  applyUpdates: (updates: Record<string, unknown>) => void;
  deleteBubble: () => void;
  reanalyzeColor: () => void;
}

export type CanvasStudioInspectorDrawerProps = Pick<
  WorkspaceCanvasHostProps,
  | "isFocusMode"
  | "isThumbnailsCollapsed"
  | "toolbarPosition"
  | "isToolbarCollapsed"
  | "onBatchApplyTypography"
> & {
  activePage: WorkspaceExportPage | undefined;
  activePageUrlKey: string;
  selectedBubbleBridge: SelectedBubbleBridge | null;
  setSelectedBubbleBridge: Dispatch<SetStateAction<SelectedBubbleBridge | null>>;
  selectedImageLayer: ImageLayer | null;
  setSelectedImageLayerId: Dispatch<SetStateAction<string | null>>;
  sidePanel: "none" | "inspector" | "remnants" | "text-blocks";
  isInspectorExpanded: boolean;
  setIsInspectorExpanded: Dispatch<SetStateAction<boolean>>;
  inspectorScope: "this-page" | "all-pages";
  setInspectorScope: Dispatch<SetStateAction<"this-page" | "all-pages">>;
  setInspectorTick: Dispatch<SetStateAction<number>>;
  warpFlash: boolean;
  handleAutoFitSelectedBubble: () => Promise<void>;
  imageLayersByPage: Record<string, ImageLayer[]>;
  handleUpdatePageImageLayers: (pageKey: string, nextLayers: ImageLayer[]) => void;
  mode?: "floating" | "docked";
};

export function CanvasStudioInspectorDrawer({
  isFocusMode,
  isThumbnailsCollapsed,
  toolbarPosition,
  isToolbarCollapsed,
  onBatchApplyTypography,
  activePage,
  activePageUrlKey,
  selectedBubbleBridge,
  setSelectedBubbleBridge,
  selectedImageLayer,
  setSelectedImageLayerId,
  sidePanel,
  isInspectorExpanded,
  setIsInspectorExpanded,
  inspectorScope,
  setInspectorScope,
  setInspectorTick,
  warpFlash,
  handleAutoFitSelectedBubble,
  imageLayersByPage,
  handleUpdatePageImageLayers,
  mode = "floating",
}: CanvasStudioInspectorDrawerProps): ReactElement {
  const isDocked = mode === "docked";
  if (isDocked && !selectedBubbleBridge && !selectedImageLayer) {
    return (
      <div
        data-inspector-panel="true"
        className="flex flex-col items-center justify-center gap-2 py-10 px-4 text-center text-xs text-muted"
      >
        <SlidersHorizontal className="h-6 w-6 text-muted/70" aria-hidden="true" />
        <p className="font-medium text-foreground">ยังไม่ได้เลือกข้อความหรือรูปภาพ</p>
        <p className="text-[11px] leading-relaxed">คลิกที่บับเบิลบนหน้ามังงะเพื่อปรับฟอนต์ สี ขอบตัวอักษร และรูปทรง (Warp)</p>
      </div>
    );
  }
  return (
    <>
      {!isDocked && !isFocusMode && (selectedBubbleBridge || selectedImageLayer) && sidePanel !== "remnants" && sidePanel !== "text-blocks" && !isInspectorExpanded && (
        <button
          type="button"
          data-inspector-panel="true"
          data-testid="open-inspector-btn"
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            setIsInspectorExpanded(true);
          }}
          className={`fixed ${
            isThumbnailsCollapsed ? "bottom-16" : "bottom-34"
          } right-3 ${
            toolbarPosition === "top" && !isToolbarCollapsed ? "sm:top-28" : "sm:top-16"
          } sm:bottom-auto sm:right-3 z-[58] inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-surface/95 px-3 py-1.5 text-xs font-semibold text-foreground shadow-xl hover:bg-surface-hover active:scale-95 transition-transform cursor-pointer`}
          aria-label={selectedBubbleBridge ? "เปิดแผงแก้ไขข้อความ" : "เปิดแผงเลเยอร์รูปภาพ"}
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
          <span>{selectedBubbleBridge ? "แก้ไขข้อความ" : "เลเยอร์รูปภาพ"}</span>
        </button>
      )}
      {!isFocusMode && (selectedBubbleBridge || selectedImageLayer) && (isDocked || isInspectorExpanded) && (
        <div
          data-inspector-panel="true"
          data-testid="workspace-inspector-panel"
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          aria-label="คุณสมบัติข้อความ"
          style={{ display: !isDocked && (sidePanel === "remnants" || sidePanel === "text-blocks") ? "none" : undefined }}
          className={
            isDocked
              ? "flex h-full min-h-0 w-full flex-col gap-2.5 overflow-y-auto overscroll-contain p-2.5"
              : `fixed inset-x-2 ${
                  isThumbnailsCollapsed ? "bottom-16" : "bottom-32"
                } sm:inset-x-auto sm:bottom-auto sm:right-3 z-[58] flex flex-col gap-2 max-h-[42dvh] sm:max-w-none overflow-y-auto overscroll-contain pr-0.5 ${
                  isFocusMode
                    ? "sm:top-3 sm:max-h-[calc(100dvh-5.5rem)]"
                    : toolbarPosition === "top" && !isToolbarCollapsed
                      ? "sm:top-28 sm:max-h-[calc(100dvh-21rem)]"
                      : "sm:top-16 sm:max-h-[calc(100dvh-18rem)]"
                }`
          }
        >
          {selectedBubbleBridge && (
            <>
              <ColorMatchStatus
                profile={selectedBubbleBridge.bubble.styleProfile}
                onReanalyze={() => {
                  selectedBubbleBridge.reanalyzeColor();
                  setInspectorTick((t) => t + 1);
                }}
                onSelectMode={(mode) => {
                  selectedBubbleBridge.applyUpdates({ ownershipMode: mode });
                  setInspectorTick((t) => t + 1);
                }}
              />
              <TextPropertiesPanel
                layer={{
                  id: selectedBubbleBridge.bubbleId,
                  pageId: activePageUrlKey,
                  text: selectedBubbleBridge.bubble.t ?? selectedBubbleBridge.bubble.translated ?? "",
                  x: selectedBubbleBridge.getGeometry?.()?.x ?? 0,
                  y: selectedBubbleBridge.getGeometry?.()?.y ?? 0,
                  width: selectedBubbleBridge.getGeometry?.()?.width ?? 200,
                  height: selectedBubbleBridge.getGeometry?.()?.height ?? 80,
                  fontFamily:
                    (selectedBubbleBridge.bubble as { fontFamily?: string }).fontFamily ||
                    "var(--font-manga)",
                  fontSize: selectedBubbleBridge.getFontSize(),
                  color: selectedBubbleBridge.bubble.styleProfile?.fill || "#000000",
                  strokeColor: selectedBubbleBridge.bubble.styleProfile?.outline || "#ffffff",
                  strokeWidth:
                    (selectedBubbleBridge.bubble as { strokeWidth?: number }).strokeWidth ?? 3,
                  align:
                    (selectedBubbleBridge.bubble as { align?: "left" | "center" | "right" }).align ||
                    "center",
                  isBold:
                    (selectedBubbleBridge.bubble as { isBold?: boolean }).isBold ?? true,
                  isItalic: Boolean(
                    selectedBubbleBridge.bubble.isItalic ?? selectedBubbleBridge.bubble.italic,
                  ),
                  boxFill: (selectedBubbleBridge.bubble as { boxFill?: string }).boxFill,
                  opacity: (selectedBubbleBridge.bubble as { opacity?: number }).opacity ?? 1,
                  speaker: selectedBubbleBridge.bubble.speaker,
                  speakerConfirmed: selectedBubbleBridge.bubble.speakerConfirmed,
                }}
                scope={inspectorScope}
                onScopeChange={setInspectorScope}
                onBatchApplyTypography={onBatchApplyTypography}
                onAutoFitBubble={handleAutoFitSelectedBubble}
                onChange={(updates: Partial<TextLayer>) => {
                  selectedBubbleBridge.applyUpdates(updates as Record<string, unknown>);
                  setInspectorTick((t) => t + 1);
                }}
                onDelete={() => {
                  selectedBubbleBridge.deleteBubble();
                  setSelectedBubbleBridge(null);
                }}
                onClose={() => {
                  setIsInspectorExpanded(false);
                }}
              />
              <div
                id="warp-panel-section"
                className={`rounded-xl transition-shadow ${warpFlash ? "ring-2 ring-primary" : ""}`}
              >
              <WarpPanel
                warp={{
                  effect: (selectedBubbleBridge.bubble.warp?.type ?? "none") as WarpEffect,
                  bend: Math.round((selectedBubbleBridge.bubble.warp?.bend ?? 0) * 100),
                  horizontal: Math.round((selectedBubbleBridge.bubble.warp?.horizontal ?? 0) * 100),
                  vertical: Math.round((selectedBubbleBridge.bubble.warp?.vertical ?? 0) * 100),
                }}
                onChange={(warpUpdates) => {
                  const prevWarp = selectedBubbleBridge.bubble.warp;
                  const prevType = prevWarp?.type ?? "none";
                  const nextEffect = (warpUpdates.effect ?? prevType) as WarpEffect;

                  let rawBend = prevWarp?.bend ?? 0.45;
                  if (typeof warpUpdates.bend === "number") {
                    rawBend = warpUpdates.bend / 100;
                  } else if (prevType === "none" && nextEffect !== "none") {
                    rawBend = 0.45;
                  }

                  const rawH =
                    typeof warpUpdates.horizontal === "number"
                      ? warpUpdates.horizontal / 100
                      : (prevWarp?.horizontal ?? 0);
                  const rawV =
                    typeof warpUpdates.vertical === "number"
                      ? warpUpdates.vertical / 100
                      : (prevWarp?.vertical ?? 0);

                  selectedBubbleBridge.applyUpdates({
                    warp:
                      nextEffect === "none" && rawH === 0 && rawV === 0
                        ? undefined
                        : {
                            type: nextEffect,
                            bend: rawBend,
                            horizontal: rawH,
                            vertical: rawV,
                            frequency: prevWarp?.frequency ?? 1.5,
                          },
                  });
                  setInspectorTick((t) => t + 1);
                }}
                onReset={() => {
                  selectedBubbleBridge.applyUpdates({ warp: undefined });
                  setInspectorTick((t) => t + 1);
                }}
              />
              </div>
            </>
          )}
          {selectedImageLayer && activePage && (
            <ImageLayerPanel
              layer={selectedImageLayer}
              onClose={() => setIsInspectorExpanded(false)}
              onChange={(updates) => {
                const pageLayerKey = activePage.id || activePage.url;
                const prevLayers =
                  imageLayersByPage[pageLayerKey] ??
                  imageLayersByPage[normalizePageKey(pageLayerKey)] ??
                  imageLayersByPage[activePage.url] ??
                  [];
                const updated = prevLayers.map((item) =>
                  item.id === selectedImageLayer.id ? { ...item, ...updates } : item,
                );
                handleUpdatePageImageLayers(pageLayerKey, updated);
                undoManager.push({
                  label: "ปรับแต่งรูปภาพ",
                  undo: () => {
                    handleUpdatePageImageLayers(pageLayerKey, prevLayers);
                  },
                  redo: () => {
                    handleUpdatePageImageLayers(pageLayerKey, updated);
                  },
                });
              }}
              onDelete={(id) => {
                const pageLayerKey = activePage.id || activePage.url;
                const prevLayers =
                  imageLayersByPage[pageLayerKey] ??
                  imageLayersByPage[normalizePageKey(pageLayerKey)] ??
                  imageLayersByPage[activePage.url] ??
                  [];
                const updated = prevLayers.filter((item) => item.id !== id);
                handleUpdatePageImageLayers(pageLayerKey, updated);
                setSelectedImageLayerId(null);
                undoManager.push({
                  label: "ลบรูปภาพ",
                  undo: () => {
                    handleUpdatePageImageLayers(pageLayerKey, prevLayers);
                    setSelectedImageLayerId(id);
                  },
                  redo: () => {
                    handleUpdatePageImageLayers(pageLayerKey, updated);
                    setSelectedImageLayerId(null);
                  },
                });
              }}
            />
          )}
        </div>
      )}
    </>
  );
}
