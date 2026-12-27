"use client";

import { useState, useCallback, useEffect, useRef, useMemo } from "react";
import {
  MAX_ZOOM_SCALE,
  MIN_ZOOM_SCALE,
  ZOOM_PRESETS,
  clampZoomPan,
  clampZoomScale,
  computeFocalZoomState,
  computePaneDimensions,
  resolveEventFocalPoint,
  type ZoomState,
} from "@/lib/workspace/pageZoomMath";
import { usePageZoomKeyboard } from "./usePageZoomKeyboard";

export { MIN_ZOOM_SCALE, MAX_ZOOM_SCALE, ZOOM_PRESETS };

export interface UsePageZoomOptions {
  currentPage: number;
  workspaceLayer: string;
  viewLayout: "single" | "scroll";
  containerRef: React.RefObject<HTMLElement | null>;
  imageNaturalWidth?: number;
  imageNaturalHeight?: number;
  isSplitView?: boolean;
}

export interface UsePageZoomReturn {
  scale: number;
  displayPercentage: number;
  pan: { x: number; y: number };
  fitScale: number;
  isFit: boolean;
  isPanning: boolean;
  isSpacePressed: boolean;
  isInertiaActive: boolean;
  isWheelActive: boolean;
  scrollZoomMode: "fit-width" | "actual-size";
  setScrollZoomMode: (mode: "fit-width" | "actual-size") => void;
  toggleScrollZoomMode: () => void;
  zoomIn: (focalPoint?: { x: number; y: number }) => void;
  zoomOut: (focalPoint?: { x: number; y: number }) => void;
  zoomTo: (targetScale: number, focalPoint?: { x: number; y: number }) => void;
  resetToFit: () => void;
  toggleActualSize: (focalPoint?: { x: number; y: number }) => void;
  handleWheel: (e: React.WheelEvent | WheelEvent) => void;
  handlePointerDown: (e: React.PointerEvent) => void;
  handlePointerMove: (e: React.PointerEvent) => void;
  handlePointerUp: (e: React.PointerEvent) => void;
  handlePointerCancel: (e: React.PointerEvent) => void;
  handleDoubleClick: (e: React.MouseEvent) => void;
  stageStyle: React.CSSProperties;
}

export function usePageZoom({
  currentPage,
  viewLayout,
  containerRef,
  imageNaturalWidth,
  imageNaturalHeight,
  isSplitView = false,
}: UsePageZoomOptions): UsePageZoomReturn {
  const [containerDimensions, setContainerDimensions] = useState<{ width: number; height: number }>({
    width: 800,
    height: 1000,
  });

  // Track container size via ResizeObserver (+ window resize fallback) outside of render phase
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const updateDimensions = () => {
      const nextWidth = container.clientWidth || 800;
      const nextHeight = container.clientHeight || 1000;
      setContainerDimensions((prev) =>
        prev.width === nextWidth && prev.height === nextHeight ? prev : { width: nextWidth, height: nextHeight },
      );
    };
    updateDimensions();
    window.addEventListener("resize", updateDimensions);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateDimensions) : null;
    observer?.observe(container);
    return () => {
      window.removeEventListener("resize", updateDimensions);
      observer?.disconnect();
    };
  }, [containerRef, viewLayout]);

  // Compute available dimensions per pane (accounting for 2-column split with p-2 and gap-3)
  const availableDimensions = useMemo(
    () =>
      computePaneDimensions(
        containerDimensions.width || 800,
        containerDimensions.height || 1000,
        isSplitView,
      ),
    [containerDimensions.width, containerDimensions.height, isSplitView],
  );

  // Calculate Fit scale based on available dimensions and image natural size
  const fitScale = useMemo(() => {
    if (!imageNaturalWidth || !imageNaturalHeight) return 1.0;
    const scaleX = availableDimensions.width / imageNaturalWidth;
    const scaleY = availableDimensions.height / imageNaturalHeight;
    const computedFit = Math.min(scaleX, scaleY);
    return Math.max(0.01, Math.min(MAX_ZOOM_SCALE, computedFit));
  }, [availableDimensions.width, availableDimensions.height, imageNaturalWidth, imageNaturalHeight]);

  const fitPan = useMemo(() => {
    if (!imageNaturalWidth || !imageNaturalHeight) return { x: 0, y: 0 };
    return {
      x: Math.max(0, (availableDimensions.width - imageNaturalWidth * fitScale) / 2),
      y: Math.max(0, (availableDimensions.height - imageNaturalHeight * fitScale) / 2),
    };
  }, [availableDimensions.width, availableDimensions.height, fitScale, imageNaturalWidth, imageNaturalHeight]);

  const [zoomState, setZoomState] = useState<ZoomState>({
    scale: fitScale,
    pan: fitPan,
  });
  const [isFitLocked, setIsFitLocked] = useState(true);

  const [isPanning, setIsPanning] = useState(false);
  const [isSpacePressed, setIsSpacePressed] = useState(false);
  const [isInertiaActive, setIsInertiaActive] = useState(false);
  const [isWheelActive, setIsWheelActive] = useState(false);
  const [scrollZoomMode, setScrollZoomMode] = useState<"fit-width" | "actual-size">("fit-width");

  // Track dragging origins and motion samples
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const pointerHistoryRef = useRef<Array<{ x: number; y: number; time: number }>>([]);
  const inertiaRafRef = useRef<number | null>(null);
  const panRafRef = useRef<number | null>(null);
  const pendingPanRef = useRef<{ x: number; y: number } | null>(null);
  const wheelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stopInertia = useCallback(() => {
    if (inertiaRafRef.current !== null) {
      cancelAnimationFrame(inertiaRafRef.current);
      inertiaRafRef.current = null;
    }
    setIsInertiaActive(false);
  }, []);

  // Cleanup inertia and wheel timers on unmount
  useEffect(() => () => {
    if (inertiaRafRef.current !== null) cancelAnimationFrame(inertiaRafRef.current);
    if (panRafRef.current !== null) cancelAnimationFrame(panRafRef.current);
    if (wheelTimerRef.current) clearTimeout(wheelTimerRef.current);
  }, []);

  // Synchronize state when props change using React's official previous-render state pattern
  const [prevFitScale, setPrevFitScale] = useState(fitScale);
  const [prevFitPan, setPrevFitPan] = useState(fitPan);
  if (prevFitScale !== fitScale || prevFitPan.x !== fitPan.x || prevFitPan.y !== fitPan.y) {
    setPrevFitScale(fitScale);
    setPrevFitPan(fitPan);
    if (isFitLocked || Math.abs(zoomState.scale - prevFitScale) < 0.02) {
      setZoomState({ scale: fitScale, pan: fitPan });
    } else {
      const nextPan = clampZoomPan(
        zoomState.pan,
        zoomState.scale,
        { clientWidth: containerDimensions.width, clientHeight: containerDimensions.height },
        imageNaturalWidth,
        imageNaturalHeight,
        isSplitView,
      );
      if (nextPan.x !== zoomState.pan.x || nextPan.y !== zoomState.pan.y) {
        setZoomState((prev) => ({ ...prev, pan: nextPan }));
      }
    }
  }

  const [prevPage, setPrevPage] = useState(currentPage);
  if (prevPage !== currentPage) {
    setPrevPage(currentPage);
    setIsFitLocked(true);
    setZoomState({ scale: fitScale, pan: fitPan });
  }

  const [prevLayout, setPrevLayout] = useState(viewLayout);
  if (prevLayout !== viewLayout) {
    setPrevLayout(viewLayout);
    if (viewLayout !== "scroll") {
      setIsFitLocked(true);
      setZoomState({ scale: fitScale, pan: fitPan });
    }
  }

  const [prevSplitView, setPrevSplitView] = useState(isSplitView);
  if (prevSplitView !== isSplitView) {
    setPrevSplitView(isSplitView);
    setIsFitLocked(true);
    setZoomState({ scale: fitScale, pan: fitPan });
  }

  const clampPan = useCallback(
    (nextPan: { x: number; y: number }, targetScale: number) =>
      clampZoomPan(
        nextPan,
        targetScale,
        containerRef.current,
        imageNaturalWidth,
        imageNaturalHeight,
        isSplitView,
      ),
    [containerRef, imageNaturalWidth, imageNaturalHeight, isSplitView],
  );

  // Core Zoom to scale with focal point
  const zoomTo = useCallback(
    (targetScale: number, focalPoint?: { x: number; y: number }) => {
      stopInertia();
      const clampedTarget = clampZoomScale(targetScale, fitScale);
      setIsFitLocked(Math.abs(clampedTarget - fitScale) < 0.01);
      setZoomState((prev) =>
        computeFocalZoomState(
          prev,
          clampedTarget,
          containerRef.current,
          imageNaturalWidth,
          imageNaturalHeight,
          isSplitView,
          focalPoint,
        ),
      );
    },
    [fitScale, containerRef, imageNaturalWidth, imageNaturalHeight, stopInertia, isSplitView],
  );

  const zoomIn = useCallback(
    (focalPoint?: { x: number; y: number }) => {
      stopInertia();
      setIsFitLocked(false);
      setZoomState((prev) => {
        const nextPreset = ZOOM_PRESETS.find((p) => p > prev.scale + 0.05);
        const clampedTarget = clampZoomScale(nextPreset ?? prev.scale * 1.25, fitScale);
        return computeFocalZoomState(
          prev,
          clampedTarget,
          containerRef.current,
          imageNaturalWidth,
          imageNaturalHeight,
          isSplitView,
          focalPoint,
        );
      });
    },
    [fitScale, containerRef, imageNaturalWidth, imageNaturalHeight, stopInertia, isSplitView],
  );

  const zoomOut = useCallback(
    (focalPoint?: { x: number; y: number }) => {
      stopInertia();
      setIsFitLocked(false);
      setZoomState((prev) => {
        const prevPreset = [...ZOOM_PRESETS].reverse().find((p) => p < prev.scale - 0.05);
        const clampedTarget = clampZoomScale(prevPreset ?? prev.scale / 1.25, fitScale);
        return computeFocalZoomState(
          prev,
          clampedTarget,
          containerRef.current,
          imageNaturalWidth,
          imageNaturalHeight,
          isSplitView,
          focalPoint,
        );
      });
    },
    [fitScale, containerRef, imageNaturalWidth, imageNaturalHeight, stopInertia, isSplitView],
  );

  const resetToFit = useCallback(() => {
    stopInertia();
    setIsFitLocked(true);
    setZoomState({ scale: fitScale, pan: fitPan });
  }, [fitScale, fitPan, stopInertia]);

  const toggleActualSize = useCallback(
    (focalPoint?: { x: number; y: number }) => {
      stopInertia();
      if (Math.abs(zoomState.scale - 1.0) < 0.05) {
        resetToFit();
      } else {
        zoomTo(1.0, focalPoint);
      }
    },
    [zoomState.scale, resetToFit, zoomTo, stopInertia],
  );

  const toggleScrollZoomMode = useCallback(() => {
    setScrollZoomMode((prev) => (prev === "fit-width" ? "actual-size" : "fit-width"));
  }, []);

  // Ctrl/Cmd + wheel zooms; ordinary wheel input pans the zoomed image.
  const handleWheel = useCallback(
    (e: React.WheelEvent | WheelEvent) => {
      stopInertia();
      setIsWheelActive(true);
      if (wheelTimerRef.current) clearTimeout(wheelTimerRef.current);
      wheelTimerRef.current = setTimeout(() => {
        setIsWheelActive(false);
      }, 100);

      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const focal = resolveEventFocalPoint(e, containerRef.current, isSplitView);

        // Distinguish high-frequency trackpad pinch vs discrete mouse wheel notch
        const isContinuousPinch = e.deltaMode === 0 && Math.abs(e.deltaY) < 50;
        let factor: number;
        if (isContinuousPinch) {
          factor = Math.exp(-e.deltaY * 0.01);
          factor = Math.max(0.85, Math.min(1.15, factor));
        } else {
          factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
        }

        zoomTo(zoomState.scale * factor, focal);
        return;
      }

      if (zoomState.scale <= fitScale + 0.05 || (!e.deltaX && !e.deltaY)) return;

      e.preventDefault();
      setZoomState((prev) => ({
        ...prev,
        pan: clampPan(
          { x: prev.pan.x - e.deltaX, y: prev.pan.y - e.deltaY },
          prev.scale,
        ),
      }));
    },
    [clampPan, containerRef, fitScale, zoomState.scale, zoomTo, stopInertia, isSplitView],
  );

  // Pointer drag panning
  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      stopInertia();
      const target = e.target as HTMLElement | null;
      if (
        target?.closest(
          ".translation-bubble-wrapper, .action-handle, .bubble-quick-toolbar, [data-translation-editor], button, a, input, select, textarea"
        )
      ) {
        return;
      }

      const isMiddleClick = e.button === 1;
      const isLeftClick = e.button === 0;

      const canPan =
        (zoomState.scale > fitScale + 0.05 && isLeftClick) ||
        isMiddleClick ||
        (isSpacePressed && isLeftClick);

      if (canPan) {
        e.preventDefault();
        setIsPanning(true);
        dragStartRef.current = {
          x: e.clientX,
          y: e.clientY,
          panX: zoomState.pan.x,
          panY: zoomState.pan.y,
        };
        pointerHistoryRef.current = [
          { x: e.clientX, y: e.clientY, time: performance.now() },
        ];
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      }
    },
    [zoomState.scale, fitScale, zoomState.pan, isSpacePressed, stopInertia],
  );

  const cancelPendingPanFrame = useCallback(() => {
    if (panRafRef.current !== null) {
      cancelAnimationFrame(panRafRef.current);
      panRafRef.current = null;
    }
    pendingPanRef.current = null;
  }, []);

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!isPanning || !dragStartRef.current) return;
      const now = performance.now();
      pointerHistoryRef.current.push({ x: e.clientX, y: e.clientY, time: now });
      if (pointerHistoryRef.current.length > 10) {
        pointerHistoryRef.current = pointerHistoryRef.current.filter(
          (pt) => now - pt.time <= 120,
        );
      }

      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;
      pendingPanRef.current = {
        x: dragStartRef.current.panX + dx,
        y: dragStartRef.current.panY + dy,
      };
      if (panRafRef.current === null) {
        panRafRef.current = requestAnimationFrame(() => {
          panRafRef.current = null;
          const nextPan = pendingPanRef.current;
          pendingPanRef.current = null;
          if (!nextPan) return;
          setZoomState((prev) => ({
            ...prev,
            pan: clampPan(nextPan, prev.scale),
          }));
        });
      }
    },
    [isPanning, clampPan],
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent) => {
      if (isPanning) {
        if (panRafRef.current !== null) {
          cancelAnimationFrame(panRafRef.current);
          panRafRef.current = null;
        }
        const finalPendingPan = pendingPanRef.current;
        pendingPanRef.current = null;
        if (finalPendingPan) {
          setZoomState((prev) => ({
            ...prev,
            pan: clampPan(finalPendingPan, prev.scale),
          }));
        }
        setIsPanning(false);
        dragStartRef.current = null;
        try {
          (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
        } catch {
          // ignore if already released
        }

        // Calculate release velocity for inertial glide
        const history = pointerHistoryRef.current;
        const now = performance.now();
        const recentSamples = history.filter((p) => now - p.time <= 100);

        if (recentSamples.length >= 2) {
          const oldest = recentSamples[0];
          const latest = recentSamples[recentSamples.length - 1];
          const dt = Math.max(10, latest.time - oldest.time);
          const vx = (latest.x - oldest.x) / dt;
          const vy = (latest.y - oldest.y) / dt;
          const speed = Math.hypot(vx, vy);

          if (speed > 0.15) {
            let currentVx = vx * 16.67;
            let currentVy = vy * 16.67;
            const friction = 0.92;

            setIsInertiaActive(true);

            const step = () => {
              currentVx *= friction;
              currentVy *= friction;

              if (Math.hypot(currentVx, currentVy) < 0.25) {
                stopInertia();
                return;
              }

              setZoomState((prev) => ({
                ...prev,
                pan: clampPan(
                  { x: prev.pan.x + currentVx, y: prev.pan.y + currentVy },
                  prev.scale,
                ),
              }));

              inertiaRafRef.current = requestAnimationFrame(step);
            };

            inertiaRafRef.current = requestAnimationFrame(step);
          }
        }
        pointerHistoryRef.current = [];
      }
    },
    [isPanning, clampPan, stopInertia],
  );

  const handlePointerCancel = useCallback(
    (e: React.PointerEvent) => {
      if (isPanning) {
        cancelPendingPanFrame();
        setIsPanning(false);
        dragStartRef.current = null;
        pointerHistoryRef.current = [];
        stopInertia();
        try {
          (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
        } catch {
          // ignore if already released
        }
      }
    },
    [isPanning, stopInertia, cancelPendingPanFrame],
  );

  // Double click toggles between Fit and 100%
  const handleDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      stopInertia();
      const target = e.target as HTMLElement | null;
      if (
        target?.closest(
          ".translation-bubble-wrapper, .action-handle, .bubble-quick-toolbar, [data-translation-editor], button, a, input, select, textarea"
        )
      ) {
        return;
      }

      const focal = resolveEventFocalPoint(e, containerRef.current, isSplitView);
      if (Math.abs(zoomState.scale - fitScale) < 0.05) {
        zoomTo(1.0, focal);
      } else {
        resetToFit();
      }
    },
    [containerRef, zoomState.scale, fitScale, zoomTo, resetToFit, stopInertia, isSplitView],
  );

  usePageZoomKeyboard({
    viewLayout,
    setIsSpacePressed,
    zoomIn,
    zoomOut,
    resetToFit,
    zoomTo,
  });

  const isFit = Math.abs(zoomState.scale - fitScale) < 0.02;
  const displayPercentage = Math.round(zoomState.scale * 100);

  const stageStyle: React.CSSProperties = useMemo(
    () => ({
      transform: `translate3d(${zoomState.pan.x}px, ${zoomState.pan.y}px, 0) scale(${zoomState.scale})`,
      transformOrigin: "0 0",
      willChange: isPanning || isInertiaActive ? "transform" : "auto",
      touchAction: isFit && !isSpacePressed ? "pan-y" : "none",
    }),
    [zoomState.pan.x, zoomState.pan.y, zoomState.scale, isPanning, isInertiaActive, isFit, isSpacePressed],
  );

  return {
    scale: zoomState.scale,
    displayPercentage,
    pan: zoomState.pan,
    fitScale,
    isFit,
    isPanning,
    isSpacePressed,
    isInertiaActive,
    isWheelActive,
    scrollZoomMode,
    setScrollZoomMode,
    toggleScrollZoomMode,
    zoomIn,
    zoomOut,
    zoomTo,
    resetToFit,
    toggleActualSize,
    handleWheel,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    handleDoubleClick,
    stageStyle,
  };
}
