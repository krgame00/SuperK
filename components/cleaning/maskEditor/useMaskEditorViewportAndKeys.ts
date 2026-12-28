"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type KeyboardEvent as ReactKeyboardEvent,
  type MutableRefObject,
  type RefObject,
  type SetStateAction,
  type WheelEvent as ReactWheelEvent,
} from "react";
import type { BrushMode } from "@/lib/cleaning/maskEdits";
import { findRegionForCandidate } from "@/lib/cleaning/remnantReview";
import type { CleaningRegion, PixelRect } from "@/lib/cleaning/types";
import { undoManager } from "@/lib/undoManager";

export interface UseMaskEditorViewportAndKeysOptions {
  workspaceRef: RefObject<HTMLDivElement | null>;
  sourceImageRef: RefObject<HTMLImageElement | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  canvasSize: { width: number; height: number };
  regions: CleaningRegion[];
  regionId: string;
  selectedRegion: CleaningRegion | undefined;
  focusRect?: PixelRect;
  submittingRef: MutableRefObject<boolean>;
  radius: number;
  setRadius: Dispatch<SetStateAction<number>>;
  setBrushPoint: Dispatch<SetStateAction<{ x: number; y: number }>>;
  setRegionId: Dispatch<SetStateAction<string>>;
  setStatusMessage: Dispatch<SetStateAction<string>>;
  handleModeChange: (newMode: BrushMode) => void;
}

export function useMaskEditorViewportAndKeys({
  workspaceRef,
  sourceImageRef,
  canvasRef,
  canvasSize,
  regions,
  regionId,
  selectedRegion,
  focusRect,
  submittingRef,
  radius,
  setRadius,
  setBrushPoint,
  setRegionId,
  setStatusMessage,
  handleModeChange,
}: UseMaskEditorViewportAndKeysOptions) {
  const selectedRegionId = selectedRegion?.id;
  const selectedRectX = selectedRegion?.rect.x;
  const selectedRectY = selectedRegion?.rect.y;
  const selectedRectW = selectedRegion?.rect.width;
  const selectedRectH = selectedRegion?.rect.height;

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const isSpacePressedRef = useRef(false);
  const [isSpacePressed, setIsSpacePressed] = useState(false);

  const fitSelectedRegion = useCallback(() => {
    const workspace = workspaceRef.current;
    const image = sourceImageRef.current;
    if (
      !workspace ||
      !image ||
      selectedRegionId === undefined ||
      selectedRectX === undefined ||
      selectedRectY === undefined ||
      selectedRectW === undefined ||
      selectedRectH === undefined ||
      !canvasSize.width
    ) {
      return;
    }
    const imageWidth = image.clientWidth;
    const imageHeight = image.clientHeight;
    if (!imageWidth || !imageHeight || !workspace.clientWidth || !workspace.clientHeight) return;
    setZoom(
      Math.max(
        0.5,
        Math.min(
          4,
          workspace.clientWidth / (imageWidth * selectedRectW / canvasSize.width + 96),
          workspace.clientHeight / (imageHeight * selectedRectH / canvasSize.height + 96),
        ),
      ),
    );
    setPan({
      x: imageWidth * (0.5 - (selectedRectX + selectedRectW / 2) / canvasSize.width),
      y: imageHeight * (0.5 - (selectedRectY + selectedRectH / 2) / canvasSize.height),
    });
  }, [
    workspaceRef,
    sourceImageRef,
    selectedRegionId,
    selectedRectX,
    selectedRectY,
    selectedRectW,
    selectedRectH,
    canvasSize.width,
    canvasSize.height,
  ]);

  useEffect(() => {
    fitSelectedRegion();
  }, [fitSelectedRegion]);

  // Remnant navigation: bring the finding's authorized removal region into
  // view and mark the exact suspected location for original/clean comparison.
  // Editing stays clipped to the region's normalized bounds as before.
  const appliedFocusRef = useRef("");
  useEffect(() => {
    const key = focusRect ? `${focusRect.x},${focusRect.y},${focusRect.width},${focusRect.height}` : "";
    if (!focusRect || !canvasSize.width || appliedFocusRef.current === key) return;
    appliedFocusRef.current = key;
    const target = findRegionForCandidate(regions, focusRect);
    if (!target) return;
    if (target.id !== regionId) {
      setRegionId(target.id);
      const targetIndex = regions.findIndex((region) => region.id === target.id);
      setStatusMessage(`เลือกจุดที่ ${targetIndex + 1} จากจุดสงสัย`);
    }
    setBrushPoint({
      x: Math.max(0, Math.min(canvasSize.width - 1, Math.round(focusRect.x + focusRect.width / 2))),
      y: Math.max(0, Math.min(canvasSize.height - 1, Math.round(focusRect.y + focusRect.height / 2))),
    });
  }, [focusRect, canvasSize.width, canvasSize.height, regions, regionId, setRegionId, setStatusMessage, setBrushPoint]);

  const handleWheel = useCallback(
    (event: ReactWheelEvent<HTMLDivElement> | WheelEvent) => {
      event.preventDefault();
      const zoomDelta = event.deltaY < 0 ? 0.2 : -0.2;
      setZoom((prev) => Math.max(0.5, Math.min(4.0, Number((prev + zoomDelta).toFixed(2)))));
    },
    [],
  );

  const resetZoom = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setStatusMessage("รีเซ็ตขนาดภาพพอดีหน้าจอ");
  };

  const handleCanvasKeyDown = (event: ReactKeyboardEvent<HTMLCanvasElement>) => {
    if (submittingRef.current) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (
      event.key === "ArrowLeft" ||
      event.key === "ArrowRight" ||
      event.key === "ArrowUp" ||
      event.key === "ArrowDown"
    ) {
      event.preventDefault();
      event.stopPropagation();
      const step = event.shiftKey ? 10 : 1;
      const dx = event.key === "ArrowRight" ? step : event.key === "ArrowLeft" ? -step : 0;
      const dy = event.key === "ArrowDown" ? step : event.key === "ArrowUp" ? -step : 0;
      setBrushPoint((prev) => ({
        x: Math.max(0, Math.min(canvas.width - 1, prev.x + dx)),
        y: Math.max(0, Math.min(canvas.height - 1, prev.y + dy)),
      }));
      return;
    }

    // Space is reserved for panning: let it bubble to the dialog handler,
    // which owns the pan flag. Keyboard events never paint the mask.

    if (event.key === "[" || event.key === "]") {
      event.preventDefault();
      event.stopPropagation();
      const delta = event.key === "]" ? 1 : -1;
      const nextRadius = Math.max(2, Math.min(48, radius + delta));
      setRadius(nextRadius);
      setStatusMessage(`ขนาดแปรง ${nextRadius} พิกเซล`);
      return;
    }

    if (!event.ctrlKey && !event.metaKey && !event.altKey && (event.key === "1" || event.key === "2" || event.key === "3")) {
      event.preventDefault();
      event.stopPropagation();
      handleModeChange(event.key === "1" ? "paint" : event.key === "2" ? "restore" : "erase");
      return;
    }

    if ((event.ctrlKey || event.metaKey) && (event.key === "y" || event.key === "Y" || ((event.key === "z" || event.key === "Z") && event.shiftKey))) {
      event.preventDefault();
      event.stopPropagation();
      const action = undoManager.redo();
      if (action) {
        setStatusMessage("ทำซ้ำแล้ว");
      }
      return;
    }

    if ((event.ctrlKey || event.metaKey) && (event.key === "z" || event.key === "Z")) {
      event.preventDefault();
      event.stopPropagation();
      const action = undoManager.undo();
      if (action) {
        setStatusMessage("เลิกทำแล้ว");
      }
      return;
    }
  };

  return {
    zoom,
    setZoom,
    pan,
    setPan,
    isPanning,
    setIsPanning,
    panStartRef,
    isSpacePressedRef,
    isSpacePressed,
    setIsSpacePressed,
    fitSelectedRegion,
    handleWheel,
    resetZoom,
    handleCanvasKeyDown,
  };
}
