"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { MaskEditorHeaderBar } from "./maskEditor/MaskEditorHeaderBar";
import { MaskEditorCompareBar } from "./maskEditor/MaskEditorCompareBar";
import { MaskEditorFooterBar } from "./maskEditor/MaskEditorFooterBar";
import { useMaskEditorCanvas } from "./maskEditor/useMaskEditorCanvas";
import { useMaskEditorAiAudit } from "./maskEditor/useMaskEditorAiAudit";
import {
  canvasToBlob,
  cloneImageData,
  encodeAuthorizedMask,
  hasExcludedPixels,
  hasRestorePixels,
  isExcludedPixel,
  isRecoveredResult,
  loadMaskImage,
  maskHasPixels,
  maskOverflow,
  normalizeDisplayMask,
} from "@/lib/cleaning/maskCanvas";
import { inpaintCrop } from "@/lib/cleaning/client";
import { computeModuloAlignedCrop } from "@/lib/inpaint/DirtyRectInpainter";
import type {
  CleanerOverride,
  CleaningRegion,
  PixelRect,
  ManualRegionAction,
} from "@/lib/cleaning/types";
import { undoManager } from "@/lib/undoManager";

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
  const submittingRef = useRef(false);
  const confirmedRegionRef = useRef<Set<string>>(new Set());
  const beforeStrokeRef = useRef<(() => void) | null>(null);

  const [comparison, setComparison] = useState<"original" | "cleaned">(cleanUrl ? "cleaned" : "original");
  const [fastPreviewUrl, setFastPreviewUrl] = useState<string | null>(null);
  const [cleaner, setCleaner] = useState<CleanerOverride>("auto");
  const [regionId, setRegionId] = useState(regions[0]?.id ?? "");
  const selectedRegion = regions.find(region => region.id === regionId);
  const currentIndex = regions.findIndex(region => region.id === regionId);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isFastInpainting, setIsFastInpainting] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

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

  const closeAndRestoreFocus = useCallback(() => {
    onClose();
    queueMicrotask(() => {
      returnFocusRef?.current?.focus();
    });
  }, [onClose, returnFocusRef]);

  const {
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
    cachedSourceImgRef,
    cachedCleanImgRef,
    strokeTrackerRef,
    isSpacePressedRef,
    mode,
    radius,
    setRadius,
    dilationRadius,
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
  } = useMaskEditorCanvas({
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
    onBeforeStrokeRef: beforeStrokeRef,
  });

  const {
    aiAudit,
    setAiAudit,
    aiViewMode,
    isRequestingGeminiMask,
    isAuditingAi,
    dismissAiAuditForStroke,
    handleSelectAiViewMode,
    handleCloseAiAudit,
    handleRunAiMaskAudit,
    handleAskGeminiMaskReview,
    commitAiSuggestedMaskToCanvas,
    handleApplyAiSuggestedMask,
  } = useMaskEditorAiAudit({
    sourceUrl,
    cleanUrl,
    maskUrl,
    proposalMaskUrl,
    regionId,
    regions,
    selectedRegion,
    comparison,
    imageDataRef,
    submittingRef,
    cachedSourceImgRef,
    cachedCleanImgRef,
    activeUndoDisposersRef,
    resolveLoadedImage,
    renderMask,
    paintCanvasOverlayOnly,
    snapshotOpsBase,
    pushMaskUndo,
    setStatusMessage,
  });

  useEffect(() => {
    beforeStrokeRef.current = dismissAiAuditForStroke;
  }, [dismissAiAuditForStroke]);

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



  const goToRegion = (index: number) => {
    if (!submittingRef.current && index >= 0 && index < regions.length) {
      setRegionId(regions[index].id);
      setStatusMessage(`เลือกจุดที่ ${index + 1}`);
    }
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


  return (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-0 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onKeyDown={handleDialogKeyDown}
      onKeyUp={handleDialogKeyUp}
    >
      <div className="flex h-[100dvh] max-h-[100dvh] sm:h-[94dvh] sm:max-h-[95dvh] w-full max-w-7xl flex-col overflow-hidden rounded-none sm:rounded-xl border-0 sm:border sm:border-border/80 bg-background shadow-2xl">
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
