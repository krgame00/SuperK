"use client";

import { useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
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
  ManualRegionAction,
} from "@/lib/cleaning/types";
import type { useMaskEditorCanvas } from "./useMaskEditorCanvas";
import type { useMaskEditorAiAudit } from "./useMaskEditorAiAudit";

type MaskEditorCanvasState = ReturnType<typeof useMaskEditorCanvas>;
type MaskEditorAiAuditState = ReturnType<typeof useMaskEditorAiAudit>;

export interface UseMaskEditorSubmissionsOptions {
  sourceUrl: string;
  cleanUrl?: string;
  regionId: string;
  setRegionId: Dispatch<SetStateAction<string>>;
  selectedRegion: CleaningRegion | undefined;
  currentIndex: number;
  comparison: "original" | "cleaned";
  setComparison: Dispatch<SetStateAction<"original" | "cleaned">>;
  cleaner: CleanerOverride;
  mode: MaskEditorCanvasState["mode"];
  dilationRadius: number;
  canvasSize: MaskEditorCanvasState["canvasSize"];
  submittingRef: MutableRefObject<boolean>;
  sourceImageRef: MaskEditorCanvasState["sourceImageRef"];
  imageDataRef: MaskEditorCanvasState["imageDataRef"];
  drawingRef: MaskEditorCanvasState["drawingRef"];
  loadedRegionRef: MaskEditorCanvasState["loadedRegionRef"];
  setLoadedRegionKey?: (key: string) => void;
  regionSnapshotsRef: MaskEditorCanvasState["regionSnapshotsRef"];
  maskGenerationsRef: MaskEditorCanvasState["maskGenerationsRef"];
  cachedSourceImgRef: MaskEditorCanvasState["cachedSourceImgRef"];
  cachedCleanImgRef: MaskEditorCanvasState["cachedCleanImgRef"];
  strokeTrackerRef: MaskEditorCanvasState["strokeTrackerRef"];
  setBoundedRegionSnapshot: MaskEditorCanvasState["setBoundedRegionSnapshot"];
  snapshotOpsBase: MaskEditorCanvasState["snapshotOpsBase"];
  resolveLoadedImage: MaskEditorCanvasState["resolveLoadedImage"];
  renderMask: MaskEditorCanvasState["renderMask"];
  aiAudit: MaskEditorAiAuditState["aiAudit"];
  setAiAudit: MaskEditorAiAuditState["setAiAudit"];
  setStatusMessage: Dispatch<SetStateAction<string>>;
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
}

export function useMaskEditorSubmissions({
  sourceUrl,
  cleanUrl,
  regionId,
  setRegionId,
  selectedRegion,
  currentIndex,
  comparison,
  setComparison,
  cleaner,
  mode,
  dilationRadius,
  canvasSize,
  submittingRef,
  sourceImageRef,
  imageDataRef,
  drawingRef,
  loadedRegionRef,
  setLoadedRegionKey,
  regionSnapshotsRef,
  maskGenerationsRef,
  cachedSourceImgRef,
  cachedCleanImgRef,
  strokeTrackerRef,
  setBoundedRegionSnapshot,
  snapshotOpsBase,
  resolveLoadedImage,
  renderMask,
  aiAudit,
  setAiAudit,
  setStatusMessage,
  onRetry,
  onRefreshProposal,
  onResolveRegion,
}: UseMaskEditorSubmissionsOptions) {
  const confirmedRegionRef = useRef<Set<string>>(new Set());
  const setLoadedRegion = (key: string) => {
    loadedRegionRef.current = key;
    setLoadedRegionKey?.(key);
  };
  const [fastPreviewUrl, setFastPreviewUrl] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isFastInpainting, setIsFastInpainting] = useState(false);

  useEffect(() => {
    return () => {
      if (fastPreviewUrl) URL.revokeObjectURL(fastPreviewUrl);
    };
  }, [fastPreviewUrl]);

  const previewResetKey = `${cleanUrl ?? ""}\u0000${sourceUrl}`;
  const [prevPreviewResetKey, setPrevPreviewResetKey] = useState(previewResetKey);
  if (previewResetKey !== prevPreviewResetKey) {
    setPrevPreviewResetKey(previewResetKey);
    setFastPreviewUrl(null);
  }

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
      const alignedBox =
        strokeTrackerRef.current.getAlignedCropBox(canvasSize.width, canvasSize.height, 32, 8) ??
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
      let blob = await encodeAuthorizedMask(
        imageData,
        r ?? { x: 0, y: 0, width: 0, height: 0 },
        restoreOnly,
        excludedOnly,
      );

      if (
        action === "force-clean" &&
        selectedRegion &&
        selectedRegion.textConfirmed !== true &&
        !confirmedRegionRef.current.has(effectiveRegionId)
      ) {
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
            setLoadedRegion(`${sourceUrl}:${recovered.id}`);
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
        setLoadedRegion(restoredKey);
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
            setLoadedRegion(`${sourceUrl}:${confirmedId}`);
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
    if (
      submittingRef.current ||
      !current ||
      !selectedRegion ||
      loadedRegionRef.current !== `${sourceUrl}:${selectedRegion.id}`
    ) {
      return;
    }
    const selectedId = selectedRegion.id;
    const rect = { ...selectedRegion.rect };
    const key = `${sourceUrl}:${selectedId}`;
    const selectedCleaner = cleaner;
    const selection = new ImageData(
      new Uint8ClampedArray(current.width * current.height * 4),
      current.width,
      current.height,
    );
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
        maskGenerationsRef.current.set(
          retiredKey,
          (maskGenerationsRef.current.get(retiredKey) ?? 0) + 1,
        );
        regionSnapshotsRef.current.delete(retiredKey);
      }
      // A cleared snapshot keeps old applied/proposal masks from resurrecting
      // the discarded draft while updated backend assets propagate.
      const cleared = new ImageData(
        new Uint8ClampedArray(current.width * current.height * 4),
        current.width,
        current.height,
      );
      setBoundedRegionSnapshot(restoredKey, cleared);
      setLoadedRegion(restoredKey);
      renderMask(cleared);
      snapshotOpsBase();
      setRegionId(restoredId);
      setComparison("cleaned");
      setStatusMessage(
        isRecoveredResult(result)
          ? "กู้ภาพเดิมทั้งจุดแล้วและจับคู่พื้นที่ใหม่ กรุณาตรวจภาพที่คลีนแล้ว"
          : "กู้ภาพเดิมทั้งจุดแล้ว",
      );
    } catch (error) {
      setStatusMessage(
        error instanceof Error ? error.message : "กู้ภาพเดิมไม่สำเร็จ กรุณาลองใหม่",
      );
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
          setLoadedRegion(`${sourceUrl}:${effectiveRegion.id}`);
          renderMask(effectiveMask);
          setRegionId(effectiveRegion.id);
        }
        if (!maskHasPixels(effectiveMask, effectiveRegion.rect) && resolved.proposalMaskUrl) {
          effectiveMask = normalizeDisplayMask(
            await loadMaskImage(resolved.proposalMaskUrl),
            effectiveRegion.rect,
          );
          if (maskHasPixels(effectiveMask, effectiveRegion.rect)) renderMask(effectiveMask);
        }
      }
      let hasPixels = maskHasPixels(effectiveMask, effectiveRegion.rect);
      if (!hasPixels && onRefreshProposal) {
        const refreshed = await onRefreshProposal(selectedRegion);
        if (refreshed) {
          effectiveRegion = refreshed.region;
          adjusted = adjusted || effectiveRegion.id !== regionId;
          effectiveMask = normalizeDisplayMask(
            await loadMaskImage(refreshed.maskUrl),
            effectiveRegion.rect,
          );
          hasPixels = maskHasPixels(effectiveMask, effectiveRegion.rect);
          if (hasPixels) {
            renderMask(normalizeDisplayMask(effectiveMask, effectiveRegion.rect));
            if (effectiveRegion.id !== regionId) {
              setLoadedRegion(`${sourceUrl}:${effectiveRegion.id}`);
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
      if (
        effectiveRegion.textConfirmed !== true &&
        !confirmedRegionRef.current.has(effectiveRegion.id)
      ) {
        const confirmed = await onRetry(effectiveRegion.id, blob, cleaner, "confirm-text");
        if (!confirmed) {
          setStatusMessage("ยืนยันข้อความไม่สำเร็จ กรุณาลองใหม่");
          return;
        }
        confirmedRegionRef.current.add(effectiveRegion.id);
        if (isRecoveredResult(confirmed)) {
          effectiveRegion =
            confirmed.regions.find((item) => item.id === confirmed.recoveredRegionId) ??
            effectiveRegion;
          adjusted = true;
          blob = await encodeAuthorizedMask(effectiveMask, effectiveRegion.rect);
          setLoadedRegion(`${sourceUrl}:${effectiveRegion.id}`);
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

  return {
    fastPreviewUrl,
    isSubmitting,
    isFastInpainting,
    handleFastCropInpaint,
    submit,
    handleRestoreWholeRegion,
    handleOneClickClean,
  };
}
