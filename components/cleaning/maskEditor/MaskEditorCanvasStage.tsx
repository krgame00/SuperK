"use client";

import {
  useEffect,
  type Dispatch,
  type KeyboardEvent,
  type MutableRefObject,
  type PointerEvent,
  type RefObject,
  type SetStateAction,
  type WheelEvent as ReactWheelEvent,
} from "react";
import type { CleaningRegion, PixelRect } from "@/lib/cleaning/types";

export interface MaskEditorCanvasStageProps {
  workspaceRef: RefObject<HTMLDivElement | null>;
  sourceImageRef: RefObject<HTMLImageElement | null>;
  hasFittedInitialRef: MutableRefObject<boolean>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  brushCursorRef: RefObject<HTMLDivElement | null>;
  isSpacePressed: boolean;
  instructionsId: string;
  sourceUrl: string;
  cleanUrl?: string;
  fastPreviewUrl: string | null;
  comparison: "original" | "cleaned";
  regions: CleaningRegion[];
  regionId: string;
  focusRect?: PixelRect;
  canvasSize: { width: number; height: number };
  zoom: number;
  pan: { x: number; y: number };
  isPanning: boolean;
  isSubmitting: boolean;
  isCanvasFocused: boolean;
  brushPoint: { x: number; y: number };
  radius: number;
  setRegionId: Dispatch<SetStateAction<string>>;
  setStatusMessage: Dispatch<SetStateAction<string>>;
  setIsCanvasFocused: Dispatch<SetStateAction<boolean>>;
  fitSelectedRegion: () => void;
  handleWheel: (event: ReactWheelEvent<HTMLDivElement> | WheelEvent) => void;
  handleCanvasKeyDown: (event: KeyboardEvent<HTMLCanvasElement>) => void;
  startStroke: (event: PointerEvent<HTMLCanvasElement>) => void;
  handlePointerMove: (event: PointerEvent<HTMLCanvasElement>) => void;
  finishStroke: (event: PointerEvent<HTMLCanvasElement>) => void;
}

export function MaskEditorCanvasStage({
  workspaceRef,
  sourceImageRef,
  hasFittedInitialRef,
  canvasRef,
  brushCursorRef,
  isSpacePressed,
  instructionsId,
  sourceUrl,
  cleanUrl,
  fastPreviewUrl,
  comparison,
  regions,
  regionId,
  focusRect,
  canvasSize,
  zoom,
  pan,
  isPanning,
  isSubmitting,
  isCanvasFocused,
  brushPoint,
  radius,
  setRegionId,
  setStatusMessage,
  setIsCanvasFocused,
  fitSelectedRegion,
  handleWheel,
  handleCanvasKeyDown,
  startStroke,
  handlePointerMove,
  finishStroke,
}: MaskEditorCanvasStageProps) {
  useEffect(() => {
    const el = workspaceRef.current;
    if (!el) return;
    const listener = (event: WheelEvent) => {
      handleWheel(event);
    };
    el.addEventListener("wheel", listener, { passive: false });
    return () => el.removeEventListener("wheel", listener);
  }, [workspaceRef, handleWheel]);

  return (
    <div
      ref={workspaceRef}
      className="relative min-h-0 flex-1 overflow-hidden bg-neutral-950/90 select-none cursor-default"
    >
      {/* Scrollable / Zoomable Pan Wrapper */}
      <div
        className="flex h-full w-full items-center justify-center transition-transform duration-75"
        style={{
          transform: `scale(${zoom}) translate(${pan.x}px, ${pan.y}px)`,
          transformOrigin: "center center",
          ...(isPanning ? { transitionDuration: "0ms" } : {}),
        }}
      >
        <div className="relative mx-auto w-fit max-w-full shadow-2xl">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            ref={sourceImageRef}
            onLoad={() => {
              if (!hasFittedInitialRef.current) {
                fitSelectedRegion();
                hasFittedInitialRef.current = true;
              }
            }}
            src={comparison === "cleaned" ? (fastPreviewUrl ?? cleanUrl ?? sourceUrl) : sourceUrl}
            alt={comparison === "cleaned" && (fastPreviewUrl || cleanUrl) ? "ภาพที่คลีนแล้ว" : "ภาพเดิม"}
            className="block max-h-[55dvh] sm:max-h-[72dvh] max-w-full pointer-events-none"
          />

          {/* Interactive Region Bounding Boxes Overlay */}
          {canvasSize.width > 0 && (
            <div className="absolute inset-0 pointer-events-none">
              {regions.map((region, idx) => {
                const isSelected = region.id === regionId;
                const r = region.rect;
                const left = (r.x / canvasSize.width) * 100;
                const top = (r.y / canvasSize.height) * 100;
                const width = (r.width / canvasSize.width) * 100;
                const height = (r.height / canvasSize.height) * 100;

                return (
                  <div
                    key={region.id}
                    style={{
                      left: `${left}%`,
                      top: `${top}%`,
                      width: `${width}%`,
                      height: `${height}%`,
                    }}
                    className={`absolute transition-colors duration-150 ${
                      isSelected
                        ? "border-2 border-primary bg-primary/10 shadow-sm"
                        : "border border-dashed border-white/30 bg-white/5 hover:border-primary/60 hover:bg-primary/5"
                    }`}
                  >
                    {/* Clickable Region Pill / Badge */}
                    <button
                      type="button"
                      aria-label={`เลือกจุดที่ ${idx + 1}`}
                      disabled={isSubmitting}
                      onClick={(e) => {
                        e.stopPropagation();
                        setRegionId(region.id);
                        setStatusMessage(`เลือกจุดที่ ${idx + 1}`);
                      }}
                      title={`เลือกจุดที่ ${idx + 1}`}
                      className={`pointer-events-auto absolute -top-5 left-0 flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold shadow-sm transition-transform active:scale-95 ${
                        isSelected
                          ? "bg-primary text-primary-content font-bold shadow-sm"
                          : "bg-neutral-800/90 text-white/80 hover:bg-neutral-700"
                      }`}
                    >
                      <span>#{idx + 1}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Suspected-remnant location marker (from the review list) */}
          {focusRect && canvasSize.width > 0 && (
            <div
              title="ตำแหน่งจุดสงสัย"
              aria-label="ตำแหน่งจุดสงสัย"
              style={{
                left: `${(focusRect.x / canvasSize.width) * 100}%`,
                top: `${(focusRect.y / canvasSize.height) * 100}%`,
                width: `${(focusRect.width / canvasSize.width) * 100}%`,
                height: `${(focusRect.height / canvasSize.height) * 100}%`,
              }}
              className="pointer-events-none absolute border-2 border-dashed border-amber-400 bg-amber-400/10"
            />
          )}

          {/* Mask Canvas Layer */}
          <canvas
            ref={canvasRef}
            tabIndex={0}
            role="application"
            aria-label="พื้นที่แก้ Mask"
            aria-describedby={instructionsId}
            className={`absolute inset-0 h-full w-full touch-none focus-visible:outline-2 focus-visible:outline-primary ${
              isPanning ? "cursor-grabbing" : isSpacePressed ? "cursor-grab" : "cursor-crosshair"
            }`}
            onFocus={() => setIsCanvasFocused(true)}
            onBlur={() => setIsCanvasFocused(false)}
            onKeyDown={handleCanvasKeyDown}
            onPointerDown={startStroke}
            onPointerMove={handlePointerMove}
            onPointerUp={finishStroke}
            onPointerCancel={finishStroke}
          />

          {/* Brush Cursor Indicator */}
          {isCanvasFocused && canvasSize.width > 0 && !isPanning && (
            <div
              ref={brushCursorRef}
              aria-hidden="true"
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary ring-1 ring-white/75 transition-[width,height] duration-75 motion-reduce:transition-none"
              style={{
                left: `${(brushPoint.x / canvasSize.width) * 100}%`,
                top: `${(brushPoint.y / canvasSize.height) * 100}%`,
                width: `${((radius * 2) / canvasSize.width) * 100}%`,
                aspectRatio: "1/1",
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
