"use client";

import {
  useEffect,
  type Dispatch,
  type MutableRefObject,
  type RefObject,
  type SetStateAction,
} from "react";
import { cloneImageData, maskHasPixels } from "@/lib/cleaning/maskCanvas";
import type { CleaningRegion } from "@/lib/cleaning/types";
import {
  applyRegionDisplayMaskInPlace,
  putCanvasImageData,
  setBoundedRegionSnapshotMap,
  type MaskStrokeOp,
} from "./maskEditorCanvasOps";

export interface UseMaskRegionLoaderOptions {
  sourceUrl: string;
  maskUrl: string;
  proposalMaskUrl?: string;
  regionId: string;
  regions: CleaningRegion[];
  selectedRegionTextRole: CleaningRegion["textRole"] | undefined;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  imageDataRef: MutableRefObject<ImageData | undefined>;
  loadedRegionRef: MutableRefObject<string>;
  setLoadedRegionKey: (key: string) => void;
  regionSnapshotsRef: MutableRefObject<Map<string, ImageData>>;
  baseRegionMaskRef: MutableRefObject<Map<string, ImageData>>;
  opsBaseRef: MutableRefObject<ImageData | null>;
  strokeOpsRef: MutableRefObject<MaskStrokeOp[]>;
  strokeStartIndexRef: MutableRefObject<number>;
  setCanvasSize: Dispatch<SetStateAction<{ width: number; height: number }>>;
  setBrushPoint: Dispatch<SetStateAction<{ x: number; y: number }>>;
  setDilationRadius: Dispatch<SetStateAction<number>>;
  setStatusMessage: Dispatch<SetStateAction<string>>;
}

export function useMaskRegionLoader({
  sourceUrl,
  maskUrl,
  proposalMaskUrl,
  regionId,
  regions,
  selectedRegionTextRole,
  canvasRef,
  imageDataRef,
  loadedRegionRef,
  setLoadedRegionKey,
  regionSnapshotsRef,
  baseRegionMaskRef,
  opsBaseRef,
  strokeOpsRef,
  strokeStartIndexRef,
  setCanvasSize,
  setBrushPoint,
  setDilationRadius,
  setStatusMessage,
}: UseMaskRegionLoaderOptions): void {
  useEffect(() => {
    const renderLoadedMask = (imageData: ImageData) => {
      imageDataRef.current = imageData;
      putCanvasImageData(canvasRef.current, imageData);
    };
    const snapshotOpsBase = () => {
      opsBaseRef.current = imageDataRef.current ? cloneImageData(imageDataRef.current) : null;
      strokeOpsRef.current = [];
      strokeStartIndexRef.current = 0;
    };

    const key = `${sourceUrl}:${regionId}`;
    if (loadedRegionRef.current === key && imageDataRef.current) return;
    if (loadedRegionRef.current && imageDataRef.current) {
      setBoundedRegionSnapshotMap(regionSnapshotsRef.current, loadedRegionRef.current, imageDataRef.current);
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
      renderLoadedMask(existingSnapshot);
      snapshotOpsBase();
      loadedRegionRef.current = key;
      setLoadedRegionKey(key);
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
      // Review and SFX regions can be preserved with an empty applied removal mask
      // (while already-cleaned regions carry real removal pixels in mask.png).
      // Show their actual removal mask when present; fall back to the proposal mask
      // only when the applied mask is empty inside the region.
      const supportsProposalFallback =
        selectedRegionTextRole === "review" || selectedRegionTextRole === "sfx";
      if (!snapshot && !readingProposal && rect && !maskHasPixels(source, rect) &&
        supportsProposalFallback && proposalMaskUrl && proposalMaskUrl !== maskUrl) {
        readingProposal = true;
        maskImage.src = proposalMaskUrl;
        return;
      }
      if (snapshot && snapshot.width === source.width && snapshot.height === source.height) {
        // Returning to a region the user already edited: keep their strokes
        // (undo history restarts from the restored state).
        renderLoadedMask(snapshot);
        baseRegionMaskRef.current.set(key, cloneImageData(snapshot));
      } else {
        renderLoadedMask(source);
        baseRegionMaskRef.current.set(key, cloneImageData(source));
      }
      setDilationRadius(0);
      snapshotOpsBase();
      loadedRegionRef.current = key;
      setLoadedRegionKey(key);
    };
    maskImage.onerror = () => {
      if (active) setStatusMessage("โหลด Mask ไม่สำเร็จ กรุณาคลีนหน้านี้ใหม่แล้วเปิด Mask อีกครั้ง");
    };
    maskImage.src = maskUrl;
    return () => {
      active = false;
    };
  }, [
    baseRegionMaskRef,
    canvasRef,
    imageDataRef,
    loadedRegionRef,
    setLoadedRegionKey,
    maskUrl,
    opsBaseRef,
    proposalMaskUrl,
    regionId,
    regions,
    regionSnapshotsRef,
    selectedRegionTextRole,
    setBrushPoint,
    setCanvasSize,
    setDilationRadius,
    setStatusMessage,
    sourceUrl,
    strokeOpsRef,
    strokeStartIndexRef,
  ]);
}
