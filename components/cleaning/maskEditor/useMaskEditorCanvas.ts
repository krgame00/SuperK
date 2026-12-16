"use client";

import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  type SetStateAction,
} from "react";
import { dilateMask, type BrushMode, type MaskPoint } from "@/lib/cleaning/maskEdits";
import {
  applyEditorBrushInPlace,
  cloneImageData,
  interpolateBrushPoints,
  maskHasPixels,
  normalizeDisplayMask,
} from "@/lib/cleaning/maskCanvas";
import { BrushStrokeTracker } from "@/lib/inpaint/DirtyRectInpainter";
import type { CleaningRegion, PixelRect } from "@/lib/cleaning/types";
import { undoManager, type UndoActionKind } from "@/lib/undoManager";
import {
  applyRegionDisplayMaskInPlace,
  clearMaskRegionImageData,
  fillMaskRegionImageData,
  loadCachedHtmlImage,
  putCanvasImageData,
  replayMaskStrokeOps,
  setBoundedRegionSnapshotMap,
  type MaskStrokeOp,
} from "./maskEditorCanvasOps";
import { useMaskEditorViewportAndKeys } from "./useMaskEditorViewportAndKeys";

export interface UseMaskEditorCanvasOptions {
  sourceUrl: string;
  cleanUrl?: string;
  maskUrl: string;
  proposalMaskUrl?: string;
  regions: CleaningRegion[];
  regionId: string;
  selectedRegion: CleaningRegion | undefined;
  focusRect?: PixelRect;
  submittingRef: MutableRefObject<boolean>;
  setRegionId: Dispatch<SetStateAction<string>>;
  setStatusMessage: Dispatch<SetStateAction<string>>;
  onBeforeStrokeRef: RefObject<(() => void) | null>;
}

export function useMaskEditorCanvas({
  sourceUrl,
  cleanUrl,
  maskUrl,
  proposalMaskUrl,
  regions,
  regionId,
  selectedRegion,
  focusRect,
  submittingRef,
  setRegionId,
  setStatusMessage,
  onBeforeStrokeRef,
}: UseMaskEditorCanvasOptions) {
  const workspaceRef = useRef<HTMLDivElement>(null);
  const sourceImageRef = useRef<HTMLImageElement>(null);
  const hasFittedInitialRef = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const brushCursorRef = useRef<HTMLDivElement>(null);
  const brushPointRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const canvasBoundsRef = useRef<DOMRect | null>(null);
  const imageDataRef = useRef<ImageData | undefined>(undefined);
  const drawingRef = useRef(false);
  const loadedRegionRef = useRef("");
  // Unsaved strokes per region: switching balloons must not wipe what the
  // user painted, and coming back must restore their work in progress.
  const regionSnapshotsRef = useRef<Map<string, ImageData>>(new Map());
  const setBoundedRegionSnapshot = (key: string, data: ImageData) => {
    setBoundedRegionSnapshotMap(regionSnapshotsRef.current, key, data);
  };
  // Bounded undo memory: one base snapshot per edit window plus compact
  // stroke operations — never two full-page ImageData clones per stroke.
  const strokeOpsRef = useRef<MaskStrokeOp[]>([]);
  const strokeStartIndexRef = useRef(0);
  const opsBaseRef = useRef<ImageData | null>(null);
  const activeUndoDisposersRef = useRef<Array<() => void>>([]);
  const maskGenerationsRef = useRef<Map<string, number>>(new Map());

  // The manager also owns unrelated workspace edits. Retire only callbacks
  // belonging to a restored region, and never replay into another selection.
  const pushMaskUndo = (action: {
    label: string;
    undo: () => void;
    redo: () => void;
    kind?: UndoActionKind;
    dispose?: () => void;
  }) => {
    const key = loadedRegionRef.current;
    const generation = maskGenerationsRef.current.get(key) ?? 0;
    const guard = (callback: () => void) => () => {
      if (submittingRef.current || loadedRegionRef.current !== key ||
        (maskGenerationsRef.current.get(key) ?? 0) !== generation) return;
      callback();
    };
    undoManager.push({
      label: action.label,
      undo: guard(action.undo),
      redo: guard(action.redo),
      kind: action.kind ?? "raster",
      dispose: action.dispose,
    });
  };

  const snapshotOpsBase = () => {
    opsBaseRef.current = imageDataRef.current ? cloneImageData(imageDataRef.current) : null;
    strokeOpsRef.current = [];
    strokeStartIndexRef.current = 0;
  };

  const renderMask = (
    imageData: ImageData,
    dirtyRect?: { x: number; y: number; width: number; height: number } | null,
  ) => {
    imageDataRef.current = imageData;
    putCanvasImageData(canvasRef.current, imageData, dirtyRect);
  };

  const paintCanvasOverlayOnly = (overlayData: ImageData) => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    ctx.putImageData(overlayData, 0, 0);
  };

  const renderReplayedOps = (
    base: ImageData,
    ops: MaskStrokeOp[],
    count: number,
  ) => {
    renderMask(replayMaskStrokeOps(base, ops, count));
  };

  const [mode, setMode] = useState<BrushMode>("paint");
  const [radius, setRadius] = useState(8);
  const [dilationRadius, setDilationRadius] = useState(0);
  const baseRegionMaskRef = useRef<Map<string, ImageData>>(new Map());
  const [brushPoint, setBrushPoint] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });
  const [isCanvasFocused, setIsCanvasFocused] = useState(false);
  const cachedSourceImgRef = useRef<HTMLImageElement | null>(null);
  const cachedCleanImgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    cachedSourceImgRef.current = null;
  }, [sourceUrl]);

  useEffect(() => {
    cachedCleanImgRef.current = null;
  }, [cleanUrl]);

  const resolveLoadedImage = (
    url: string | undefined,
    cacheRef: MutableRefObject<HTMLImageElement | null>,
    isCurrentDisplay: boolean,
  ): Promise<HTMLImageElement | null> =>
    loadCachedHtmlImage(url, cacheRef, sourceImageRef, isCurrentDisplay);

  const handleModeChange = (newMode: BrushMode) => {
    setMode(newMode);
    setStatusMessage(
      newMode === "paint"
        ? "โหมดเพิ่ม Mask"
        : newMode === "erase"
          ? "โหมดลบ Mask"
          : "โหมดกู้ภาพเดิม",
    );
  };

  const {
    zoom,
    setZoom,
    pan,
    setPan,
    isPanning,
    setIsPanning,
    panStartRef,
    isSpacePressedRef,
    fitSelectedRegion,
    handleWheel,
    resetZoom,
    handleCanvasKeyDown,
  } = useMaskEditorViewportAndKeys({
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
  });

  useEffect(() => {
    const regionSnapshots = regionSnapshotsRef.current;
    const maskGenerations = maskGenerationsRef.current;
    const undoDisposers = activeUndoDisposersRef.current;
    const baseRegionMask = baseRegionMaskRef.current;
    const canvasEl = canvasRef.current;
    return () => {
      for (const [k, gen] of maskGenerations.entries()) {
        maskGenerations.set(k, gen + 1);
      }
      for (const dispose of undoDisposers) {
        dispose();
      }
      undoDisposers.length = 0;
      regionSnapshots.clear();
      baseRegionMask.clear();
      cachedSourceImgRef.current = null;
      cachedCleanImgRef.current = null;
      opsBaseRef.current = null;
      imageDataRef.current = undefined;
      strokeOpsRef.current = [];
      if (canvasEl) {
        canvasEl.width = 0;
        canvasEl.height = 0;
      }
    };
  }, []);

  useEffect(() => {
    const key = `${sourceUrl}:${regionId}`;
    if (loadedRegionRef.current === key && imageDataRef.current) return;
    if (loadedRegionRef.current && imageDataRef.current) {
      setBoundedRegionSnapshot(loadedRegionRef.current, imageDataRef.current);
    }
    const existingSnapshot = regionSnapshotsRef.current.get(key);
    if (
      existingSnapshot &&
      canvasRef.current &&
      canvasRef.current.width === existingSnapshot.width &&
      canvasRef.current.height === existingSnapshot.height
    ) {
      setBrushPoint({
        x: Math.round(existingSnapshot.width / 2),
        y: Math.round(existingSnapshot.height / 2),
      });
      renderMask(existingSnapshot);
      snapshotOpsBase();
      loadedRegionRef.current = key;
      return;
    }
    let active = true;
    let readingProposal = false;
    const maskImage = new Image();
    maskImage.onload = () => {
      if (!active || !canvasRef.current) return;
      const canvas = canvasRef.current;
      if (canvas.width !== maskImage.naturalWidth) {
        canvas.width = maskImage.naturalWidth;
      }
      if (canvas.height !== maskImage.naturalHeight) {
        canvas.height = maskImage.naturalHeight;
      }
      setCanvasSize((prev) =>
        prev.width === maskImage.naturalWidth && prev.height === maskImage.naturalHeight
          ? prev
          : { width: maskImage.naturalWidth, height: maskImage.naturalHeight },
      );
      setBrushPoint({
        x: Math.round(maskImage.naturalWidth / 2),
        y: Math.round(maskImage.naturalHeight / 2),
      });
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) return;
      context.clearRect?.(0, 0, canvas.width, canvas.height);
      context.drawImage(maskImage, 0, 0);
      const source = context.getImageData(0, 0, canvas.width, canvas.height);
      const rect = regions.find(region => region.id === regionId)?.rect;
      applyRegionDisplayMaskInPlace(source, rect);
      const snapshot = regionSnapshotsRef.current.get(key);
      // Review status also applies to regions that were already cleaned.
      // Show their actual removal mask; use a proposal only for an empty region.
      if (!snapshot && !readingProposal && rect && !maskHasPixels(source, rect) &&
        selectedRegion?.textRole === "review" && proposalMaskUrl && proposalMaskUrl !== maskUrl) {
        readingProposal = true;
        maskImage.src = proposalMaskUrl;
        return;
      }
      if (snapshot && snapshot.width === source.width && snapshot.height === source.height) {
        // Returning to a region the user already edited: keep their strokes
        // (undo history restarts from the restored state).
        renderMask(snapshot);
        baseRegionMaskRef.current.set(key, cloneImageData(snapshot));
      } else {
        renderMask(source);
        baseRegionMaskRef.current.set(key, cloneImageData(source));
      }
      setDilationRadius(0);
      snapshotOpsBase();
      loadedRegionRef.current = key;
    };
    maskImage.onerror = () => {
      if (active) setStatusMessage("โหลด Mask ไม่สำเร็จ กรุณาคลีนหน้านี้ใหม่แล้วเปิด Mask อีกครั้ง");
    };
    maskImage.src = maskUrl;
    return () => {
      active = false;
    };
  }, [sourceUrl, maskUrl, proposalMaskUrl, regionId, regions, selectedRegion?.textRole, setStatusMessage]);

  const lastStrokePointRef = useRef<MaskPoint | null>(null);
  const coalescedPointsQueueRef = useRef<MaskPoint[]>([]);
  const rafBrushIdRef = useRef<number | null>(null);
  const strokeTrackerRef = useRef(new BrushStrokeTracker());
  useEffect(() => {
    strokeTrackerRef.current.reset();
  }, [regionId]);

  const updateBrushCursorDom = (point: { x: number; y: number }, width: number, height: number) => {
    brushPointRef.current = point;
    const cursorEl = brushCursorRef.current;
    if (cursorEl && width > 0 && height > 0) {
      cursorEl.style.left = `${(point.x / width) * 100}%`;
      cursorEl.style.top = `${(point.y / height) * 100}%`;
    }
  };

  const flushCoalescedBrushQueue = () => {
    rafBrushIdRef.current = null;
    const current = imageDataRef.current;
    const queued = coalescedPointsQueueRef.current;
    if (!current || queued.length === 0) return;
    const batch = queued.splice(0, queued.length);
    if (strokeOpsRef.current.length > strokeStartIndexRef.current) {
      const activeOp = strokeOpsRef.current[strokeOpsRef.current.length - 1];
      activeOp.points.push(...batch);
    } else {
      strokeOpsRef.current.push({ points: [...batch], radius, mode });
    }
    for (const pt of batch) {
      strokeTrackerRef.current.recordBrushDab(pt.x, pt.y, radius);
    }
    const dirtyRect = applyEditorBrushInPlace(current, batch, radius, mode);
    renderMask(current, dirtyRect);
  };

  const drawAt = (event: ReactPointerEvent<HTMLCanvasElement>, appendToCurrentStroke = false) => {
    const canvas = canvasRef.current;
    const current = imageDataRef.current;
    if (submittingRef.current || !canvas || !current) return;
    const bounds =
      appendToCurrentStroke && canvasBoundsRef.current
        ? canvasBoundsRef.current
        : canvas.getBoundingClientRect();
    canvasBoundsRef.current = bounds;

    // Extract high-frequency coalesced events when available (iPad Pencil / 120Hz touch)
    const nativeEvt = event.nativeEvent as PointerEvent & { getCoalescedEvents?: () => PointerEvent[] };
    const rawEvents =
      appendToCurrentStroke && typeof nativeEvt?.getCoalescedEvents === "function"
        ? nativeEvt.getCoalescedEvents()
        : [];
    const sampleEvents = rawEvents.length > 0 ? rawEvents : [event];

    const allPoints: MaskPoint[] = [];
    for (const sample of sampleEvents) {
      const pt = {
        x: (sample.clientX - bounds.left) * (canvas.width / Math.max(1, bounds.width)),
        y: (sample.clientY - bounds.top) * (canvas.height / Math.max(1, bounds.height)),
      };
      const seg =
        (appendToCurrentStroke || allPoints.length > 0) && lastStrokePointRef.current
          ? interpolateBrushPoints(lastStrokePointRef.current, pt, radius)
          : [pt];
      lastStrokePointRef.current = pt;
      allPoints.push(...seg);
    }

    const latestPoint = lastStrokePointRef.current ?? {
      x: (event.clientX - bounds.left) * (canvas.width / Math.max(1, bounds.width)),
      y: (event.clientY - bounds.top) * (canvas.height / Math.max(1, bounds.height)),
    };
    updateBrushCursorDom(latestPoint, canvas.width, canvas.height);
    if (!appendToCurrentStroke) {
      setBrushPoint(latestPoint);
      for (const pt of allPoints) {
        strokeTrackerRef.current.recordBrushDab(pt.x, pt.y, radius);
      }
      strokeOpsRef.current.push({ points: [...allPoints], radius, mode });
      const dirtyRect = applyEditorBrushInPlace(current, allPoints, radius, mode);
      renderMask(current, dirtyRect);
      return;
    }

    coalescedPointsQueueRef.current.push(...allPoints);
    if (typeof process !== "undefined" && process.env?.NODE_ENV === "test") {
      flushCoalescedBrushQueue();
    } else if (typeof requestAnimationFrame === "function") {
      if (rafBrushIdRef.current === null) {
        rafBrushIdRef.current = requestAnimationFrame(flushCoalescedBrushQueue);
      }
    } else {
      flushCoalescedBrushQueue();
    }
  };

  const startStroke = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (submittingRef.current) return;
    if (isSpacePressedRef.current || event.button === 1 || event.button === 2) {
      setIsPanning(true);
      panStartRef.current = { x: event.clientX - pan.x, y: event.clientY - pan.y };
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    if (!imageDataRef.current) return;
    onBeforeStrokeRef.current?.();
    drawingRef.current = true;
    canvasBoundsRef.current = event.currentTarget.getBoundingClientRect();
    strokeStartIndexRef.current = strokeOpsRef.current.length;
    lastStrokePointRef.current = null;
    event.currentTarget.setPointerCapture(event.pointerId);
    drawAt(event, false);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (isPanning) {
      setPan({
        x: event.clientX - panStartRef.current.x,
        y: event.clientY - panStartRef.current.y,
      });
      return;
    }
    if (drawingRef.current) {
      drawAt(event, true);
    }
  };

  const finishStroke = () => {
    if (isPanning) {
      setIsPanning(false);
      return;
    }
    if (rafBrushIdRef.current !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(rafBrushIdRef.current);
      rafBrushIdRef.current = null;
    }
    flushCoalescedBrushQueue();
    canvasBoundsRef.current = null;
    lastStrokePointRef.current = null;
    if (!drawingRef.current || !imageDataRef.current) {
      return;
    }
    drawingRef.current = false;
    setBrushPoint(brushPointRef.current);
    const startIndex = strokeStartIndexRef.current;
    const endIndex = strokeOpsRef.current.length;
    if (endIndex === startIndex || !opsBaseRef.current) {
      return;
    }
    const holder: { base: ImageData | null; ops: MaskStrokeOp[] } = {
      base: opsBaseRef.current,
      ops: [...strokeOpsRef.current],
    };
    const dispose = () => {
      holder.base = null;
      holder.ops = [];
    };
    activeUndoDisposersRef.current.push(dispose);
    pushMaskUndo({
      label: "แก้ Mask",
      kind: "raster",
      dispose,
      undo: () => {
        if (holder.base) renderReplayedOps(holder.base, holder.ops, startIndex);
      },
      redo: () => {
        if (holder.base) renderReplayedOps(holder.base, holder.ops, endIndex);
      },
    });
    if (imageDataRef.current) {
      baseRegionMaskRef.current.set(loadedRegionRef.current, cloneImageData(imageDataRef.current));
      setDilationRadius(0);
    }
  };

  const handleDilationChange = (nextRadius: number) => {
    setDilationRadius(nextRadius);
    if (!selectedRegion || !imageDataRef.current) return;
    const base = baseRegionMaskRef.current.get(loadedRegionRef.current);
    if (!base) return;
    if (nextRadius <= 0) {
      renderMask(normalizeDisplayMask(base, selectedRegion.rect));
      setStatusMessage("ขนาด Mask ปกติ");
      return;
    }
    const dilated = dilateMask(base, nextRadius, selectedRegion.rect);
    renderMask(normalizeDisplayMask(dilated, selectedRegion.rect));
    setStatusMessage(`ขยายขอบ Mask +${nextRadius}px (Dilation)`);
  };

  const pushSnapshotMaskEdit = (label: string, before: ImageData, after: ImageData, statusText: string) => {
    renderMask(after);
    const holder: { before: ImageData | null; after: ImageData | null } = { before, after };
    const dispose = () => {
      holder.before = null;
      holder.after = null;
    };
    activeUndoDisposersRef.current.push(dispose);
    pushMaskUndo({
      label,
      kind: "raster",
      dispose,
      undo: () => {
        if (!holder.before) return;
        renderMask(cloneImageData(holder.before));
        snapshotOpsBase();
      },
      redo: () => {
        if (!holder.after) return;
        renderMask(cloneImageData(holder.after));
        snapshotOpsBase();
      },
    });
    snapshotOpsBase();
    setStatusMessage(statusText);
  };

  const handleFillRegion = () => {
    const current = imageDataRef.current;
    if (submittingRef.current || !current || !selectedRegion) return;
    const before = cloneImageData(current);
    const updated = fillMaskRegionImageData(current, selectedRegion.rect);
    pushSnapshotMaskEdit("เติม Mask เต็มกรอบ", before, updated, "เติม Mask เต็มกรอบแล้ว");
  };

  const handleClearRegion = () => {
    const current = imageDataRef.current;
    if (submittingRef.current || !current || !selectedRegion) return;
    const before = cloneImageData(current);
    const updated = clearMaskRegionImageData(current, selectedRegion.rect);
    pushSnapshotMaskEdit("ล้าง Mask ในกรอบ", before, updated, "ล้าง Mask ในกรอบแล้ว");
  };

  const handleUndoMask = () => {
    if (submittingRef.current) return;
    const action = undoManager.undo();
    if (action) setStatusMessage("เลิกทำแล้ว");
  };

  return {
    workspaceRef,
    sourceImageRef,
    hasFittedInitialRef,
    canvasRef,
    brushCursorRef,
    imageDataRef,
    drawingRef,
    loadedRegionRef,
    regionSnapshotsRef,
    activeUndoDisposersRef,
    maskGenerationsRef,
    baseRegionMaskRef,
    cachedSourceImgRef,
    cachedCleanImgRef,
    strokeTrackerRef,
    isSpacePressedRef,
    mode,
    radius,
    setRadius,
    dilationRadius,
    setDilationRadius,
    brushPoint,
    canvasSize,
    isCanvasFocused,
    setIsCanvasFocused,
    zoom,
    setZoom,
    pan,
    isPanning,
    setBoundedRegionSnapshot,
    pushMaskUndo,
    snapshotOpsBase,
    resolveLoadedImage,
    renderMask,
    paintCanvasOverlayOnly,
    startStroke,
    handlePointerMove,
    finishStroke,
    handleDilationChange,
    handleFillRegion,
    handleClearRegion,
    fitSelectedRegion,
    handleWheel,
    resetZoom,
    handleCanvasKeyDown,
    handleModeChange,
    handleUndoMask,
  };
}
