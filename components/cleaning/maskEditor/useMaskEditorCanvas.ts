"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
  type SetStateAction,
  type WheelEvent as ReactWheelEvent,
} from "react";
import { dilateMask, type BrushMode, type MaskPoint } from "@/lib/cleaning/maskEdits";
import {
  applyEditorBrush,
  applyEditorBrushInPlace,
  cloneImageData,
  interpolateBrushPoints,
  isExcludedPixel,
  maskHasPixels,
  normalizeDisplayMask,
} from "@/lib/cleaning/maskCanvas";
import { BrushStrokeTracker } from "@/lib/inpaint/DirtyRectInpainter";
import { findRegionForCandidate } from "@/lib/cleaning/remnantReview";
import type { CleaningRegion, PixelRect } from "@/lib/cleaning/types";
import { undoManager, type UndoActionKind } from "@/lib/undoManager";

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
  const selectedRegionId = selectedRegion?.id;
  const selectedRectX = selectedRegion?.rect.x;
  const selectedRectY = selectedRegion?.rect.y;
  const selectedRectW = selectedRegion?.rect.width;
  const selectedRectH = selectedRegion?.rect.height;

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
    const map = regionSnapshotsRef.current;
    if (map.has(key)) map.delete(key);
    map.set(key, data);
    while (map.size > 6) {
      const oldest = map.keys().next().value;
      if (oldest !== undefined) map.delete(oldest);
      else break;
    }
  };
  // Bounded undo memory: one base snapshot per edit window plus compact
  // stroke operations — never two full-page ImageData clones per stroke.
  const strokeOpsRef = useRef<Array<{ points: MaskPoint[]; radius: number; mode: BrushMode }>>([]);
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

  const renderReplayedOps = (
    base: ImageData,
    ops: Array<{ points: MaskPoint[]; radius: number; mode: BrushMode }>,
    count: number,
  ) => {
    let current = cloneImageData(base);
    for (let index = 0; index < count && index < ops.length; index++) {
      current = applyEditorBrush(current, ops[index].points, ops[index].radius, ops[index].mode);
    }
    renderMask(current);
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

  const resolveLoadedImage = async (
    url: string | undefined,
    cacheRef: MutableRefObject<HTMLImageElement | null>,
    isCurrentDisplay: boolean,
  ): Promise<HTMLImageElement | null> => {
    if (!url) return null;
    if (cacheRef.current && cacheRef.current.naturalWidth > 0) {
      return cacheRef.current;
    }
    if (
      isCurrentDisplay &&
      sourceImageRef.current &&
      sourceImageRef.current.naturalWidth > 0
    ) {
      cacheRef.current = sourceImageRef.current;
      return sourceImageRef.current;
    }
    if (typeof Image === "undefined") return sourceImageRef.current;
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        cacheRef.current = img;
        resolve(img);
      };
      img.onerror = () => resolve(isCurrentDisplay ? sourceImageRef.current : null);
      img.src = url;
    });
  };

  // Zoom and Pan state
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const isSpacePressedRef = useRef(false);

  const renderMask = (
    imageData: ImageData,
    dirtyRect?: { x: number; y: number; width: number; height: number } | null,
  ) => {
    imageDataRef.current = imageData;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    if (dirtyRect && dirtyRect.width > 0 && dirtyRect.height > 0) {
      try {
        ctx.putImageData(
          imageData,
          0,
          0,
          dirtyRect.x,
          dirtyRect.y,
          dirtyRect.width,
          dirtyRect.height,
        );
        return;
      } catch {
        // Fallback to full putImageData if test mock only accepts 3 args
      }
    }
    ctx.putImageData(imageData, 0, 0);
  };

  const paintCanvasOverlayOnly = (overlayData: ImageData) => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    ctx.putImageData(overlayData, 0, 0);
  };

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
      const r = regions.find(region => region.id === regionId)?.rect;
      const sData = source.data;
      const cWidth = canvas.width;
      const cHeight = canvas.height;
      const rx0 = r ? r.x : 0;
      const ry0 = r ? r.y : 0;
      const rx1 = r ? r.x + r.width : 0;
      const ry1 = r ? r.y + r.height : 0;
      for (let y = 0; y < cHeight; y++) {
        const inY = r !== undefined && y >= ry0 && y < ry1;
        const rowOffset = y * cWidth;
        for (let x = 0; x < cWidth; x++) {
          const index = (rowOffset + x) * 4;
          const activePixel = inY && x >= rx0 && x < rx1 && sData[index] > 16;
          sData[index] = 255;
          sData[index + 1] = 55;
          sData[index + 2] = 80;
          sData[index + 3] = activePixel ? 150 : 0;
        }
      }
      const snapshot = regionSnapshotsRef.current.get(key);
      const rect = r;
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
    const holder: { base: ImageData | null; ops: Array<{ points: MaskPoint[]; radius: number; mode: BrushMode }> } = {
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

  const handleDilationChange = (radius: number) => {
    setDilationRadius(radius);
    if (!selectedRegion || !imageDataRef.current) return;
    const base = baseRegionMaskRef.current.get(loadedRegionRef.current);
    if (!base) return;
    if (radius <= 0) {
      renderMask(normalizeDisplayMask(base, selectedRegion.rect));
      setStatusMessage("ขนาด Mask ปกติ");
      return;
    }
    const dilated = dilateMask(base, radius, selectedRegion.rect);
    renderMask(normalizeDisplayMask(dilated, selectedRegion.rect));
    setStatusMessage(`ขยายขอบ Mask +${radius}px (Dilation)`);
  };

  const handleFillRegion = () => {
    const current = imageDataRef.current;
    if (submittingRef.current || !current || !selectedRegion) return;
    const before = cloneImageData(current);
    const updated = cloneImageData(current);
    const r = selectedRegion.rect;
    for (let y = r.y; y < r.y + r.height; y++) {
      for (let x = r.x; x < r.x + r.width; x++) {
        if (x >= 0 && x < updated.width && y >= 0 && y < updated.height) {
          const offset = (y * updated.width + x) * 4;
          updated.data[offset] = 255;
          updated.data[offset + 1] = 55;
          updated.data[offset + 2] = 80;
          updated.data[offset + 3] = 150;
        }
      }
    }
    renderMask(updated);
    const holder: { before: ImageData | null; after: ImageData | null } = { before, after: updated };
    const dispose = () => {
      holder.before = null;
      holder.after = null;
    };
    activeUndoDisposersRef.current.push(dispose);
    pushMaskUndo({
      label: "เติม Mask เต็มกรอบ",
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
    setStatusMessage("เติม Mask เต็มกรอบแล้ว");
  };

  // Quick Action: Clear Region Mask
  const handleClearRegion = () => {
    const current = imageDataRef.current;
    if (submittingRef.current || !current || !selectedRegion) return;
    const before = cloneImageData(current);
    const updated = cloneImageData(current);
    const r = selectedRegion.rect;
    for (let y = r.y; y < r.y + r.height; y++) {
      for (let x = r.x; x < r.x + r.width; x++) {
        if (x >= 0 && x < updated.width && y >= 0 && y < updated.height) {
          const offset = (y * updated.width + x) * 4;
          if (
            (current.data[offset + 3] > 0 && current.data[offset + 2] !== 255) ||
            isExcludedPixel(current, offset)
          ) {
            updated.data[offset] = 255;
            updated.data[offset + 1] = 0;
            updated.data[offset + 2] = 1;
          }
          updated.data[offset + 3] = 0;
        }
      }
    }
    renderMask(updated);
    const holder: { before: ImageData | null; after: ImageData | null } = { before, after: updated };
    const dispose = () => {
      holder.before = null;
      holder.after = null;
    };
    activeUndoDisposersRef.current.push(dispose);
    pushMaskUndo({
      label: "ล้าง Mask ในกรอบ",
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
    setStatusMessage("ล้าง Mask ในกรอบแล้ว");
  };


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
    const imageWidth = image.clientWidth, imageHeight = image.clientHeight;
    if (!imageWidth || !imageHeight || !workspace.clientWidth || !workspace.clientHeight) return;
    setZoom(Math.max(0.5, Math.min(4, workspace.clientWidth / (imageWidth * selectedRectW / canvasSize.width + 96), workspace.clientHeight / (imageHeight * selectedRectH / canvasSize.height + 96))));
    setPan({ x: imageWidth * (0.5 - (selectedRectX + selectedRectW / 2) / canvasSize.width), y: imageHeight * (0.5 - (selectedRectY + selectedRectH / 2) / canvasSize.height) });
  }, [selectedRegionId, selectedRectX, selectedRectY, selectedRectW, selectedRectH, canvasSize.width, canvasSize.height]);
  useEffect(() => { fitSelectedRegion(); }, [fitSelectedRegion]);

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
  }, [focusRect, canvasSize.width, canvasSize.height, regions, regionId, setRegionId, setStatusMessage]);

  const handleWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    const zoomDelta = event.deltaY < 0 ? 0.2 : -0.2;
    setZoom((prev) => Math.max(0.5, Math.min(4.0, Number((prev + zoomDelta).toFixed(2)))));
  };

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
