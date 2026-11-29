"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { MaskEditorHeaderBar } from "./maskEditor/MaskEditorHeaderBar";
import { MaskEditorCompareBar } from "./maskEditor/MaskEditorCompareBar";
import { MaskEditorFooterBar } from "./maskEditor/MaskEditorFooterBar";

import {
  analyzeRegionMaskLocally,
  applyGeminiMaskReviewToSuggestion,
  buildMaskDiffOverlay,
  buildRegionComparisonStripBase64,
  extractImageRegionCrop,
  extractMaskRegionCrop,
  spliceMaskRegionCrop,
  type AiMaskAuditResult,
  type AiMaskViewMode,
  type GeminiMaskReviewPayload,
} from "@/lib/cleaning/aiMaskInspector";
import { rederiveRegionMaskFromContent, type MaskRederiveResult } from "@/lib/cleaning/maskRederive";
import { dilateMask, type BrushMode, type MaskPoint } from "@/lib/cleaning/maskEdits";
import { applyEditorBrush, applyEditorBrushInPlace, canvasToBlob, cloneImageData, encodeAuthorizedMask, hasExcludedPixels, hasRestorePixels, interpolateBrushPoints, isExcludedPixel, isRecoveredResult, loadMaskImage, maskHasPixels, maskOverflow, normalizeDisplayMask } from "@/lib/cleaning/maskCanvas";
import { inpaintCrop } from "@/lib/cleaning/client";
import { BrushStrokeTracker, computeModuloAlignedCrop } from "@/lib/inpaint/DirtyRectInpainter";
import { findRegionForCandidate } from "@/lib/cleaning/remnantReview";
import type {
  CleanerOverride,
  CleaningRegion,
  PixelRect,
  ManualRegionAction,
} from "@/lib/cleaning/types";
import { undoManager, type UndoActionKind } from "@/lib/undoManager";

interface MaskEditorProps {
  sourceUrl: string;
  cleanUrl?: string;
  maskUrl: string;
  proposalMaskUrl?: string;
  regions: CleaningRegion[];
  /** Page-pixel location of a suspected remnant; selects and marks its authorized region. */
  focusRect?: PixelRect;
  onClose: () => void;
  onRetry: (
    regionId: string,
    mask: Blob,
    cleaner: CleanerOverride,
    action: ManualRegionAction,
  ) => Promise<unknown>;
  onRefreshProposal?: (region: CleaningRegion) => Promise<{
    region: CleaningRegion;
    maskUrl: string;
  } | undefined>;
  onResolveRegion?: (region: CleaningRegion) => Promise<{
    region: CleaningRegion;
    proposalMaskUrl: string;
    remapped: boolean;
  } | undefined>;
  returnFocusRef?: React.RefObject<HTMLElement | null>;
}

export function MaskEditor({
  sourceUrl,
  cleanUrl,
  maskUrl,
  proposalMaskUrl,
  regions,
  focusRect,
  onClose,
  onRetry,
  onRefreshProposal,
  onResolveRegion,
  returnFocusRef,
}: MaskEditorProps) {
  const titleId = useId();
  const instructionsId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const sourceImageRef = useRef<HTMLImageElement>(null);
  const [comparison, setComparison] = useState<"original" | "cleaned">(cleanUrl ? "cleaned" : "original");
  const [fastPreviewUrl, setFastPreviewUrl] = useState<string | null>(null);
  const hasFittedInitialRef = useRef(false);

  useEffect(() => {
    return () => {
      if (fastPreviewUrl) URL.revokeObjectURL(fastPreviewUrl);
    };
  }, [fastPreviewUrl]);

  useEffect(() => {
    setFastPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, [cleanUrl, sourceUrl]);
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
  const submittingRef = useRef(false);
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
  const [cleaner, setCleaner] = useState<CleanerOverride>("auto");
  const [regionId, setRegionId] = useState(regions[0]?.id ?? "");
  const selectedRegion = regions.find(region => region.id === regionId);
  const currentIndex = regions.findIndex(region => region.id === regionId);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isFastInpainting, setIsFastInpainting] = useState(false);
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
  const [statusMessage, setStatusMessage] = useState("");
  const confirmedRegionRef = useRef<Set<string>>(new Set());
  const [aiAudit, setAiAudit] = useState<AiMaskAuditResult | null>(null);
  const [aiViewMode, setAiViewMode] = useState<AiMaskViewMode>("diff");
  const [isRequestingGeminiMask, setIsRequestingGeminiMask] = useState(false);
  const [isAuditingAi, setIsAuditingAi] = useState(false);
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
    cacheRef: React.MutableRefObject<HTMLImageElement | null>,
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

  const closeAndRestoreFocus = useCallback(() => {
    onClose();
    queueMicrotask(() => {
      returnFocusRef?.current?.focus();
    });
  }, [onClose, returnFocusRef]);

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
    closeRef.current?.focus();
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
    setAiAudit(null);
    setAiViewMode("diff");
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
  }, [sourceUrl, maskUrl, proposalMaskUrl, regionId, regions, selectedRegion?.textRole]);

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

  const drawAt = (event: React.PointerEvent<HTMLCanvasElement>, appendToCurrentStroke = false) => {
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

  const startStroke = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (submittingRef.current) return;
    if (isSpacePressedRef.current || event.button === 1 || event.button === 2) {
      setIsPanning(true);
      panStartRef.current = { x: event.clientX - pan.x, y: event.clientY - pan.y };
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    if (!imageDataRef.current) return;
    if (aiAudit) {
      const activeMask = aiViewMode === "ai" ? cloneImageData(aiAudit.suggestedMask) : cloneImageData(aiAudit.baseMask);
      renderMask(activeMask);
      if (aiViewMode === "ai") snapshotOpsBase();
      setAiAudit(null);
    }
    drawingRef.current = true;
    canvasBoundsRef.current = event.currentTarget.getBoundingClientRect();
    strokeStartIndexRef.current = strokeOpsRef.current.length;
    lastStrokePointRef.current = null;
    event.currentTarget.setPointerCapture(event.pointerId);
    drawAt(event, false);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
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

  const handleFastCropInpaint = async () => {
    if (submittingRef.current || !selectedRegion || !imageDataRef.current) return;
    const r = selectedRegion.rect;
    if (!r || r.width <= 0 || r.height <= 0) return;

    const sourceImg = await resolveLoadedImage(sourceUrl, cachedSourceImgRef, true);
    if (!sourceImg) {
      setStatusMessage("ไม่สามารถโหลดภาพต้นฉบับเพื่อคลีนเฉพาะจุดได้");
      return;
    }

    submittingRef.current = true;
    setIsFastInpainting(true);
    setStatusMessage("⚡ กำลังคลีนเฉพาะจุดด้วย Fast LaMa…");
    const started = Date.now();

    try {
      const alignedBox = strokeTrackerRef.current.getAlignedCropBox(canvasSize.width, canvasSize.height, 32, 8) ??
        computeModuloAlignedCrop(r, canvasSize.width, canvasSize.height, 32, 8);
      const { x: x0, y: y0, width: cropW, height: cropH } = alignedBox;

      const imgCanvas = document.createElement("canvas");
      imgCanvas.width = cropW;
      imgCanvas.height = cropH;
      const imgCtx = imgCanvas.getContext("2d");
      if (!imgCtx) throw new Error("Canvas context creation failed");
      imgCtx.drawImage(sourceImg, x0, y0, cropW, cropH, 0, 0, cropW, cropH);
      const cropImgBlob = await canvasToBlob(imgCanvas);

      const maskCanvas = document.createElement("canvas");
      maskCanvas.width = cropW;
      maskCanvas.height = cropH;
      const maskCtx = maskCanvas.getContext("2d");
      if (!maskCtx) throw new Error("Mask canvas context creation failed");

      const currentMask = imageDataRef.current;
      const maskCropData = maskCtx.createImageData(cropW, cropH);
      for (let y = 0; y < cropH; y++) {
        const srcY = y0 + y;
        const srcRow = srcY * currentMask.width;
        const dstRow = y * cropW;
        for (let x = 0; x < cropW; x++) {
          const srcX = x0 + x;
          const srcIdx = (srcRow + srcX) * 4;
          const dstIdx = (dstRow + x) * 4;
          const active = currentMask.data[srcIdx + 3] > 0 && currentMask.data[srcIdx + 2] !== 255;
          if (active) {
            maskCropData.data[dstIdx] = 255;
            maskCropData.data[dstIdx + 1] = 255;
            maskCropData.data[dstIdx + 2] = 255;
            maskCropData.data[dstIdx + 3] = 255;
          } else {
            maskCropData.data[dstIdx + 3] = 255;
          }
        }
      }
      maskCtx.putImageData(maskCropData, 0, 0);
      const cropMaskBlob = await canvasToBlob(maskCanvas);

      const repairedCropBlob = await inpaintCrop(cropImgBlob, cropMaskBlob, {
        cleaner,
        dilation: dilationRadius,
        extendHints: true,
        featherBlend: true,
      });

      // Composite repaired patch onto preview immediately before background job sync
      if (repairedCropBlob && sourceImageRef.current && typeof createImageBitmap === "function") {
        try {
          const bmp = await createImageBitmap(repairedCropBlob);
          const fullCvs = document.createElement("canvas");
          fullCvs.width = canvasSize.width;
          fullCvs.height = canvasSize.height;
          const fullCtx = fullCvs.getContext("2d");
          if (fullCtx) {
            const baseDisplayImg =
              (comparison === "cleaned" && (fastPreviewUrl ?? cleanUrl)
                ? await resolveLoadedImage(fastPreviewUrl ?? cleanUrl!, cachedCleanImgRef, true)
                : null) ?? sourceImg;
            fullCtx.drawImage(baseDisplayImg, 0, 0);
            fullCtx.drawImage(bmp, x0, y0, cropW, cropH);
            const blob = await new Promise<Blob | null>((resolve) =>
              fullCvs.toBlob(resolve, "image/png"),
            );
            if (blob) {
              const nextPreviewUrl = URL.createObjectURL(blob);
              setFastPreviewUrl((prev) => {
                if (prev) URL.revokeObjectURL(prev);
                return nextPreviewUrl;
              });
            }
          }
          bmp.close?.();
        } catch {
          // Non-fatal in test/headless environments
        }
      }

      const authMaskBlob = await encodeAuthorizedMask(currentMask, r);
      await onRetry(regionId, authMaskBlob, cleaner, "force-clean");

      const elapsed = Math.round(Date.now() - started);
      setStatusMessage(`⚡ คลีนจุด #${currentIndex + 1} เรียบร้อย (${elapsed}ms)`);
      setComparison("cleaned");
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : "คลีนเฉพาะจุดไม่สำเร็จ");
    } finally {
      submittingRef.current = false;
      setIsFastInpainting(false);
      strokeTrackerRef.current.reset();
    }
  };

  // Quick Action: Fill Region with Mask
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

  // Region Carousel Stepper
  const goToRegion = (index: number) => {
    if (!submittingRef.current && index >= 0 && index < regions.length) {
      setRegionId(regions[index].id);
      setStatusMessage(`เลือกจุดที่ ${index + 1}`);
    }
  };

  const selectedRegionId = selectedRegion?.id;
  const selectedRectX = selectedRegion?.rect.x;
  const selectedRectY = selectedRegion?.rect.y;
  const selectedRectW = selectedRegion?.rect.width;
  const selectedRectH = selectedRegion?.rect.height;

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
  }, [focusRect, canvasSize.width, canvasSize.height, regions, regionId]);

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    const zoomDelta = event.deltaY < 0 ? 0.2 : -0.2;
    setZoom((prev) => Math.max(0.5, Math.min(4.0, Number((prev + zoomDelta).toFixed(2)))));
  };

  const resetZoom = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setStatusMessage("รีเซ็ตขนาดภาพพอดีหน้าจอ");
  };

  const handleDialogKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    // Allow Undo/Redo anywhere in the dialog (not just on canvas) so that
    // Ctrl+Z works even when focus is on a button like "ล้างกรอบนี้"
    if ((event.ctrlKey || event.metaKey) && (event.key === "z" || event.key === "Z") && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      const action = undoManager.undo();
      if (action) setStatusMessage("เลิกทำแล้ว");
      return;
    }
    if ((event.ctrlKey || event.metaKey) && (event.key === "y" || event.key === "Y" || ((event.key === "z" || event.key === "Z") && event.shiftKey))) {
      event.preventDefault();
      event.stopPropagation();
      const action = undoManager.redo();
      if (action) setStatusMessage("ทำซ้ำแล้ว");
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      closeAndRestoreFocus();
      return;
    }
    if (event.key === " " && event.target === canvasRef.current) {
      event.preventDefault();
      isSpacePressedRef.current = true;
    }
    if (event.key !== "Tab") return;

    const candidates = dialogRef.current?.querySelectorAll<HTMLElement>(
      'summary, button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    const focusable = Array.from(candidates ?? []).filter(element => { const details = element.closest("details"); return !details || details.open || element.tagName === "SUMMARY"; });
    if (focusable.length === 0) return;

    const first = focusable[0];
    const last = focusable[focusable.length - 1];

    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const handleDialogKeyUp = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === " ") {
      isSpacePressedRef.current = false;
    }
  };

  const handleCanvasKeyDown = (event: React.KeyboardEvent<HTMLCanvasElement>) => {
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

  const submit = async (action: ManualRegionAction, restoreOnly = false, excludedOnly = false) => {
    const imageData = imageDataRef.current;
    if (submittingRef.current || !imageData || !regionId) return;
    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const r = selectedRegion?.rect;
      // Brush pixels outside the region are clipped by encodeAuthorizedMask
      // (and again by the backend's authorization gate), so overflow never
      // blocks a submit — it only marks the result as adjusted below.
      if (r && action === "force-clean" && !maskHasPixels(imageData, r)) {
        setStatusMessage("ไม่มี Mask ที่ใช้คลีนได้ กรุณาวาด Mask หรือกดเติมเต็มกรอบเอง");
        return;
      }

      let effectiveRegionId = regionId;
      let adjusted = false;
      if (restoreOnly && r && !hasRestorePixels(imageData, r)) {
        setStatusMessage("ระบายจุดที่ต้องการกู้ภาพเดิมก่อน แล้วกดใช้กับจุดนี้");
        return;
      }
      let blob = await encodeAuthorizedMask(imageData, r ?? { x: 0, y: 0, width: 0, height: 0 }, restoreOnly, excludedOnly);

      if (action === "force-clean" && selectedRegion && selectedRegion.textConfirmed !== true &&
        !confirmedRegionRef.current.has(effectiveRegionId)) {
        const confirmed = await onRetry(effectiveRegionId, blob, cleaner, "confirm-text");
        if (!confirmed) {
          setStatusMessage("ยืนยันข้อความไม่สำเร็จ กรุณาลองใหม่");
          return;
        }
        if (isRecoveredResult(confirmed)) {
          adjusted = true;
          const recovered = confirmed.regions.find((item) => item.id === confirmed.recoveredRegionId);
          if (recovered) {
            effectiveRegionId = recovered.id;
            blob = await encodeAuthorizedMask(imageData, recovered.rect);
            loadedRegionRef.current = `${sourceUrl}:${recovered.id}`;
            renderMask(normalizeDisplayMask(imageData, recovered.rect));
            setRegionId(recovered.id);
          }
        }
        confirmedRegionRef.current.add(effectiveRegionId);
      }

      const result = await onRetry(effectiveRegionId, blob, cleaner, action);
      if (!result) {
        setStatusMessage("บันทึก Mask ไม่สำเร็จ กรุณาลองใหม่");
        return;
      }
      if (action === "protect") {
        const restoredId = isRecoveredResult(result) ? result.recoveredRegionId : effectiveRegionId;
        const restoredKey = `${sourceUrl}:${restoredId}`;
        const cleanedDraft = cloneImageData(imageData);
        let hadVisibleBlue = false;
        for (let idx = 0; idx < cleanedDraft.data.length; idx += 4) {
          if (cleanedDraft.data[idx + 2] === 255 && cleanedDraft.data[idx + 3] > 0) {
            hadVisibleBlue = true;
            cleanedDraft.data[idx] = 255;
            cleanedDraft.data[idx + 1] = 55;
            cleanedDraft.data[idx + 2] = 80;
            cleanedDraft.data[idx + 3] = 0;
          } else if (isExcludedPixel(cleanedDraft, idx)) {
            cleanedDraft.data[idx] = 255;
            cleanedDraft.data[idx + 1] = 55;
            cleanedDraft.data[idx + 2] = 80;
            cleanedDraft.data[idx + 3] = 0;
          }
        }
        imageDataRef.current = cleanedDraft;
        setBoundedRegionSnapshot(restoredKey, cleanedDraft);
        loadedRegionRef.current = restoredKey;
        if (hadVisibleBlue) {
          renderMask(cleanedDraft);
        }
        snapshotOpsBase();
        if (restoredId !== regionId) setRegionId(restoredId);
        if (cleanUrl) setComparison("cleaned");
      }
      if (action === "confirm-text") {
        const confirmedId = isRecoveredResult(result) ? result.recoveredRegionId : regionId;
        confirmedRegionRef.current.add(confirmedId);
        if (isRecoveredResult(result)) {
          const recovered = result.regions.find((item) => item.id === confirmedId);
          if (recovered) {
            loadedRegionRef.current = `${sourceUrl}:${confirmedId}`;
            renderMask(normalizeDisplayMask(imageData, recovered.rect));
            setRegionId(confirmedId);
          }
          setStatusMessage("ยืนยันข้อความแล้วและจับคู่พื้นที่ใหม่ กรุณาตรวจ Mask ก่อนคลีน");
        } else {
          setStatusMessage("ยืนยันข้อความแล้ว ตรวจพื้นที่สีแดงที่จะลบเฉพาะบริเวณที่เลือก");
        }
      } else if (isRecoveredResult(result) || adjusted || (r && maskOverflow(imageData, r) > 0)) {
        setStatusMessage("ปรับ Mask หรือจับคู่พื้นที่ใหม่แล้ว กรุณาตรวจบริเวณที่คลีนก่อนปิด");
      } else {
        setStatusMessage("ใช้กับจุดนี้แล้ว");
      }
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : "บันทึกไม่สำเร็จ");
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleRestoreWholeRegion = async () => {
    const current = imageDataRef.current;
    if (submittingRef.current || !current || !selectedRegion ||
      loadedRegionRef.current !== `${sourceUrl}:${selectedRegion.id}`) return;
    const selectedId = selectedRegion.id;
    const rect = { ...selectedRegion.rect };
    const key = `${sourceUrl}:${selectedId}`;
    const selectedCleaner = cleaner;
    const selection = new ImageData(new Uint8ClampedArray(current.width * current.height * 4), current.width, current.height);
    for (let y = Math.max(0, rect.y); y < Math.min(selection.height, rect.y + rect.height); y++) {
      for (let x = Math.max(0, rect.x); x < Math.min(selection.width, rect.x + rect.width); x++) {
        const offset = (y * selection.width + x) * 4;
        selection.data[offset + 2] = 255;
        selection.data[offset + 3] = 150;
      }
    }
    submittingRef.current = true;
    drawingRef.current = false;
    setIsSubmitting(true);
    setStatusMessage("กำลังกู้ภาพเดิมทั้งจุด…");
    try {
      const blob = await encodeAuthorizedMask(selection, rect, true);
      const result = await onRetry(selectedId, blob, selectedCleaner, "protect");
      if (!result) {
        setStatusMessage("กู้ภาพเดิมไม่สำเร็จ กรุณาลองใหม่");
        return;
      }
      const restoredId = isRecoveredResult(result) ? result.recoveredRegionId : selectedId;
      const restoredKey = `${sourceUrl}:${restoredId}`;
      for (const retiredKey of new Set([key, restoredKey])) {
        maskGenerationsRef.current.set(retiredKey, (maskGenerationsRef.current.get(retiredKey) ?? 0) + 1);
        regionSnapshotsRef.current.delete(retiredKey);
      }
      // A cleared snapshot keeps old applied/proposal masks from resurrecting
      // the discarded draft while updated backend assets propagate.
      const cleared = new ImageData(new Uint8ClampedArray(current.width * current.height * 4), current.width, current.height);
      setBoundedRegionSnapshot(restoredKey, cleared);
      loadedRegionRef.current = restoredKey;
      renderMask(cleared);
      snapshotOpsBase();
      setRegionId(restoredId);
      setComparison("cleaned");
      setStatusMessage(isRecoveredResult(result)
        ? "กู้ภาพเดิมทั้งจุดแล้วและจับคู่พื้นที่ใหม่ กรุณาตรวจภาพที่คลีนแล้ว"
        : "กู้ภาพเดิมทั้งจุดแล้ว");
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : "กู้ภาพเดิมไม่สำเร็จ กรุณาลองใหม่");
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleSelectAiViewMode = (nextMode: AiMaskViewMode, targetAudit = aiAudit) => {
    setAiViewMode(nextMode);
    if (!targetAudit) return;
    if (nextMode === "diff") {
      paintCanvasOverlayOnly(targetAudit.diffMask);
    } else if (nextMode === "ai") {
      paintCanvasOverlayOnly(targetAudit.suggestedMask);
    } else {
      paintCanvasOverlayOnly(targetAudit.baseMask);
    }
  };

  const handleCloseAiAudit = () => {
    if (aiAudit) {
      renderMask(cloneImageData(aiAudit.baseMask));
    }
    setAiAudit(null);
    setAiViewMode("diff");
    setStatusMessage("ปิดโหมดเปรียบเทียบ AI Mask แล้ว");
  };

  const handleRunAiMaskAudit = async () => {
    const current = aiAudit ? aiAudit.baseMask : imageDataRef.current;
    if (submittingRef.current || isAuditingAi || !current || !selectedRegion) {
      if (!selectedRegion) {
        setStatusMessage("กรุณาเลือกพื้นที่ข้อความ (Region) ที่ต้องการตรวจก่อน");
      }
      return;
    }

    setIsAuditingAi(true);
    setStatusMessage("กำลังวิเคราะห์และตรวจเทียบ Mask ด้วย AI…");
    try {
      const [origImg, cleanImg] = await Promise.all([
        resolveLoadedImage(sourceUrl, cachedSourceImgRef, comparison === "original" || !cleanUrl),
        resolveLoadedImage(cleanUrl, cachedCleanImgRef, comparison === "cleaned"),
      ]);
      const originalCrop = extractImageRegionCrop(origImg, selectedRegion.rect);
      const cleanedCrop = extractImageRegionCrop(cleanImg, selectedRegion.rect);
      const baseMaskCrop = extractMaskRegionCrop(current, selectedRegion.rect);

      let workingBase = current;
      let contentRederived: MaskRederiveResult | null = null;
      if (originalCrop && baseMaskCrop) {
        contentRederived = rederiveRegionMaskFromContent({
          crop: originalCrop,
          baseMask: baseMaskCrop,
        });
        workingBase = spliceMaskRegionCrop(current, contentRederived.mask, selectedRegion.rect);
      }

      const audit = analyzeRegionMaskLocally({
        regionId: selectedRegion.id,
        rect: selectedRegion.rect,
        baseMask: workingBase,
        originalCrop,
        cleanedCrop,
      });

      if (contentRederived) {
        const diff = buildMaskDiffOverlay(current, audit.suggestedMask, selectedRegion.rect);
        audit.diffMask = diff.diffMask;
        audit.stats = diff.stats;
      }

      setAiAudit(audit);
      setAiViewMode("diff");
      paintCanvasOverlayOnly(audit.diffMask);
      setStatusMessage(audit.summary);
    } catch (err) {
      console.error("[MaskEditor] AI mask audit failed:", err);
      setStatusMessage("เกิดข้อผิดพลาดในการตรวจเทียบ AI Mask กรุณาลองใหม่อีกครั้ง");
    } finally {
      setIsAuditingAi(false);
    }
  };

  const handleAskGeminiMaskReview = async () => {
    if (submittingRef.current || isRequestingGeminiMask || !selectedRegion) return;
    const baseMask = aiAudit ? aiAudit.baseMask : imageDataRef.current;
    if (!baseMask) return;
    const [origImg, cleanImg] = await Promise.all([
      resolveLoadedImage(sourceUrl, cachedSourceImgRef, comparison === "original" || !cleanUrl),
      resolveLoadedImage(cleanUrl, cachedCleanImgRef, comparison === "cleaned"),
    ]);
    const originalCrop = extractImageRegionCrop(origImg, selectedRegion.rect);
    const cleanedCrop = extractImageRegionCrop(cleanImg, selectedRegion.rect);
    const baseAudit =
      aiAudit ??
      analyzeRegionMaskLocally({
        regionId: selectedRegion.id,
        rect: selectedRegion.rect,
        baseMask,
        originalCrop,
        cleanedCrop,
      });
    if (!aiAudit) {
      setAiAudit(baseAudit);
      setAiViewMode("diff");
      paintCanvasOverlayOnly(baseAudit.diffMask);
    }
    const strip = buildRegionComparisonStripBase64({
      rect: selectedRegion.rect,
      originalCrop,
      cleanedCrop,
      maskData: baseMask,
    });
    if (!strip) {
      setStatusMessage("ใช้ผลวิเคราะห์ Local AI แล้ว (ไม่สามารถสร้างภาพส่ง Gemini ในโหมดจำลอง)");
      return;
    }
    setIsRequestingGeminiMask(true);
    setStatusMessage("กำลังส่งภาพจุดนี้ให้ Gemini Vision ช่วยตรวจเทียบ Mask…");
    try {
      const apiKey =
        typeof localStorage !== "undefined"
          ? localStorage.getItem("gemini_api_key") ||
            localStorage.getItem("manga_gemini_api_key") ||
            ""
          : "";
      const response = await fetch("/api/mask-review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: strip.base64,
          mimeType: strip.mimeType,
          regionId: selectedRegion.id,
          localStats: baseAudit.stats,
          apiKey,
        }),
      });
      const payload = (await response.json()) as Partial<GeminiMaskReviewPayload> & {
        error?: string;
      };
      if (!response.ok || !payload || typeof payload.summary !== "string") {
        setStatusMessage(
          payload?.error ||
            "ไม่สามารถเรียก Gemini Vision ได้ในขณะนี้ ระบบแสดงผลเทียบจาก Local AI ให้แทน",
        );
        return;
      }
      const refined = applyGeminiMaskReviewToSuggestion(
        baseAudit,
        {
          verdict: payload.verdict ?? baseAudit.verdict,
          summary: payload.summary,
          addBoxes: Array.isArray(payload.addBoxes) ? payload.addBoxes : [],
          protectBoxes: Array.isArray(payload.protectBoxes) ? payload.protectBoxes : [],
        },
        originalCrop,
      );
      setAiAudit(refined);
      setAiViewMode("diff");
      paintCanvasOverlayOnly(refined.diffMask);
      setStatusMessage(`Gemini: ${refined.summary}`);
    } catch {
      setStatusMessage("ใช้ผลเทียบจาก Local AI แทน (การเชื่อมต่อ Gemini ขัดข้อง)");
    } finally {
      setIsRequestingGeminiMask(false);
    }
  };

  const commitAiSuggestedMaskToCanvas = (): ImageData | null => {
    if (!aiAudit) return imageDataRef.current ?? null;
    const before = cloneImageData(aiAudit.baseMask);
    const after = cloneImageData(aiAudit.suggestedMask);
    renderMask(after);
    const holder: { before: ImageData | null; after: ImageData | null } = {
      before,
      after,
    };
    const dispose = () => {
      holder.before = null;
      holder.after = null;
    };
    activeUndoDisposersRef.current.push(dispose);
    pushMaskUndo({
      label: "ใช้ Mask ที่ AI แนะนำ",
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
    setAiAudit(null);
    setAiViewMode("diff");
    return after;
  };

  const handleApplyAiSuggestedMask = () => {
    if (!aiAudit || submittingRef.current) return;
    commitAiSuggestedMaskToCanvas();
    setStatusMessage("นำ Mask ที่ AI แนะนำมาใช้แล้ว (กด 'ใช้กับจุดนี้' เพื่อคลีน หรือ Ctrl+Z เพื่อเลิกทำ)");
  };

  // One-Click Clean: seamlessly confirms text if necessary and cleans the region immediately
  const handleOneClickClean = async (overrideMask?: ImageData) => {
    if (aiAudit && !overrideMask) {
      renderMask(cloneImageData(aiAudit.baseMask));
      setAiAudit(null);
    }
    const imageData = overrideMask ?? imageDataRef.current;
    if (submittingRef.current || !imageData || !regionId || !selectedRegion) return;
    if (!maskHasPixels(imageData, selectedRegion.rect)) {
      if (hasExcludedPixels(imageData, selectedRegion.rect)) {
        await submit("protect", false, true);
        return;
      }
      if (mode === "erase") {
        setStatusMessage("ไม่มีพื้นที่สีแดงที่จะลบ จุดนี้ยังไม่ได้เปลี่ยนภาพ");
        return;
      }
    }
    submittingRef.current = true;
    setIsSubmitting(true);
    setStatusMessage("กำลังคลีนข้อความจุดนี้...");
    try {
      let effectiveRegion = selectedRegion;
      let effectiveMask = imageData;
      // Overflow is clipped at encode time (and by the backend gate); it only
      // flags the adjusted notice below.
      const initialOverflow = maskOverflow(imageData, selectedRegion.rect);
      let adjusted = initialOverflow > 0;
      if (onResolveRegion) {
        const resolved = await onResolveRegion(selectedRegion);
        if (!resolved) {
          setStatusMessage("ไม่พบพื้นที่ Mask ที่ตรงกัน กรุณาตรวจและเลือกพื้นที่ใหม่");
          return;
        }
        effectiveRegion = resolved.region;
        adjusted = adjusted || resolved.remapped;
        if (resolved.remapped) {
          effectiveMask = normalizeDisplayMask(imageData, effectiveRegion.rect);
          loadedRegionRef.current = `${sourceUrl}:${effectiveRegion.id}`;
          renderMask(effectiveMask);
          setRegionId(effectiveRegion.id);
        }
        if (!maskHasPixels(effectiveMask, effectiveRegion.rect) && resolved.proposalMaskUrl) {
          effectiveMask = normalizeDisplayMask(await loadMaskImage(resolved.proposalMaskUrl), effectiveRegion.rect);
          if (maskHasPixels(effectiveMask, effectiveRegion.rect)) renderMask(effectiveMask);
        }
      }
      let hasPixels = maskHasPixels(effectiveMask, effectiveRegion.rect);
      if (!hasPixels && onRefreshProposal) {
        const refreshed = await onRefreshProposal(selectedRegion);
        if (refreshed) {
          effectiveRegion = refreshed.region;
          adjusted = adjusted || effectiveRegion.id !== regionId;
          effectiveMask = normalizeDisplayMask(await loadMaskImage(refreshed.maskUrl), effectiveRegion.rect);
          hasPixels = maskHasPixels(effectiveMask, effectiveRegion.rect);
          if (hasPixels) {
            renderMask(normalizeDisplayMask(effectiveMask, effectiveRegion.rect));
            if (effectiveRegion.id !== regionId) {
              loadedRegionRef.current = `${sourceUrl}:${effectiveRegion.id}`;
              setRegionId(effectiveRegion.id);
            }
          }
        }
      }
      if (!hasPixels) {
        setStatusMessage("ไม่มี Mask ที่ใช้คลีนได้ กรุณาวาด Mask หรือกดเติมเต็มกรอบเอง");
        return;
      }
      adjusted = adjusted || maskOverflow(effectiveMask, effectiveRegion.rect) > 0;
      let blob = await encodeAuthorizedMask(effectiveMask, effectiveRegion.rect);

      // Auto confirm text if needed by backend authorization gate.
      // retryRegion returns undefined when the cleaning job fails, so do not
      // continue to force-clean or close the editor unless each step succeeds.
      if (effectiveRegion.textConfirmed !== true && !confirmedRegionRef.current.has(effectiveRegion.id)) {
        const confirmed = await onRetry(effectiveRegion.id, blob, cleaner, "confirm-text");
        if (!confirmed) {
          setStatusMessage("ยืนยันข้อความไม่สำเร็จ กรุณาลองใหม่");
          return;
        }
        confirmedRegionRef.current.add(effectiveRegion.id);
        if (isRecoveredResult(confirmed)) {
          effectiveRegion = confirmed.regions.find((item) => item.id === confirmed.recoveredRegionId) ?? effectiveRegion;
          adjusted = true;
          blob = await encodeAuthorizedMask(effectiveMask, effectiveRegion.rect);
          loadedRegionRef.current = `${sourceUrl}:${effectiveRegion.id}`;
          renderMask(normalizeDisplayMask(effectiveMask, effectiveRegion.rect));
          setRegionId(effectiveRegion.id);
        }
      }
      const cleaned = await onRetry(effectiveRegion.id, blob, cleaner, "force-clean");
      if (!cleaned) {
        setStatusMessage("คลีนตาม Mask ไม่สำเร็จ กรุณาลองใหม่");
        return;
      }
      if (isRecoveredResult(cleaned)) adjusted = true;
      if (adjusted) {
        setStatusMessage("ปรับ Mask หรือจับคู่พื้นที่ใหม่แล้ว กรุณาตรวจบริเวณที่คลีนก่อนปิด");
      } else {
        setStatusMessage("ใช้กับจุดนี้แล้ว");
      }
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : "บันทึกไม่สำเร็จ");
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleUndoMask = () => {
    if (submittingRef.current) return;
    const action = undoManager.undo();
    if (action) setStatusMessage("เลิกทำแล้ว");
  };

  return (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-2 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onKeyDown={handleDialogKeyDown}
      onKeyUp={handleDialogKeyUp}
    >
      <div className="flex h-[94vh] max-h-[95vh] w-full max-w-7xl flex-col overflow-hidden rounded-xl border border-border/80 bg-background shadow-2xl">
        <MaskEditorHeaderBar
          titleId={titleId}
          regions={regions}
          currentIndex={currentIndex}
          regionId={regionId}
          isSubmitting={isSubmitting}
          zoom={zoom}
          closeRef={closeRef}
          goToRegion={goToRegion}
          setRegionId={setRegionId}
          setZoom={setZoom}
          resetZoom={resetZoom}
          closeAndRestoreFocus={closeAndRestoreFocus}
        />

        <MaskEditorCompareBar
          sourceUrl={sourceUrl}
          cleanUrl={cleanUrl}
          comparison={comparison}
          setComparison={setComparison}
          isSubmitting={isSubmitting}
          isAuditingAi={isAuditingAi}
          isRequestingGeminiMask={isRequestingGeminiMask}
          selectedRegion={selectedRegion}
          canvasSize={canvasSize}
          aiAudit={aiAudit}
          aiViewMode={aiViewMode}
          handleCloseAiAudit={handleCloseAiAudit}
          handleRunAiMaskAudit={handleRunAiMaskAudit}
          handleAskGeminiMaskReview={handleAskGeminiMaskReview}
          handleSelectAiViewMode={handleSelectAiViewMode}
          handleApplyAiSuggestedMask={handleApplyAiSuggestedMask}
          commitAiSuggestedMaskToCanvas={commitAiSuggestedMaskToCanvas}
          handleOneClickClean={handleOneClickClean}
        />

        {/* Canvas & Image Workspace */}
        <div
          ref={workspaceRef}
          onWheel={handleWheel}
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
                className="block max-h-[72vh] max-w-full pointer-events-none"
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
                        className={`absolute transition-all ${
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
                  isPanning ? "cursor-grabbing" : isSpacePressedRef.current ? "cursor-grab" : "cursor-crosshair"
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


        <MaskEditorFooterBar
          instructionsId={instructionsId}
          selectedRegion={selectedRegion}
          currentIndex={currentIndex}
          statusMessage={statusMessage}
          mode={mode}
          isSubmitting={isSubmitting}
          isFastInpainting={isFastInpainting}
          radius={radius}
          dilationRadius={dilationRadius}
          regionId={regionId}
          cleaner={cleaner}
          isRestoreWholeRegionDisabled={
            isSubmitting ||
            !selectedRegion ||
            !canvasSize.width ||
            loadedRegionRef.current !== `${sourceUrl}:${regionId}`
          }
          handleModeChange={handleModeChange}
          setRadius={setRadius}
          setStatusMessage={setStatusMessage}
          handleUndoMask={handleUndoMask}
          handleDilationChange={handleDilationChange}
          handleRestoreWholeRegion={handleRestoreWholeRegion}
          handleFastCropInpaint={handleFastCropInpaint}
          handleOneClickClean={handleOneClickClean}
          submit={submit}
          setCleaner={setCleaner}
          handleFillRegion={handleFillRegion}
          handleClearRegion={handleClearRegion}
        />
      </div>
    </div>
  );
}
