"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { MaskEditorHeaderBar } from "./maskEditor/MaskEditorHeaderBar";
import { MaskEditorCompareBar } from "./maskEditor/MaskEditorCompareBar";
import { MaskEditorCanvasStage } from "./maskEditor/MaskEditorCanvasStage";
import { MaskEditorFooterBar } from "./maskEditor/MaskEditorFooterBar";
import { useMaskEditorCanvas } from "./maskEditor/useMaskEditorCanvas";
import { useMaskEditorAiAudit } from "./maskEditor/useMaskEditorAiAudit";
import { useMaskEditorSubmissions } from "./maskEditor/useMaskEditorSubmissions";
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
  const beforeStrokeRef = useRef<(() => void) | null>(null);

  const [comparison, setComparison] = useState<"original" | "cleaned">(cleanUrl ? "cleaned" : "original");
  const [cleaner, setCleaner] = useState<CleanerOverride>("auto");
  const [regionId, setRegionId] = useState(regions[0]?.id ?? "");
  const selectedRegion = regions.find(region => region.id === regionId);
  const currentIndex = regions.findIndex(region => region.id === regionId);
  const [statusMessage, setStatusMessage] = useState("");

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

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
    loadedRegionKey,
    setLoadedRegionKey,
    regionSnapshotsRef,
    activeUndoDisposersRef,
    maskGenerationsRef,
    cachedSourceImgRef,
    cachedCleanImgRef,
    strokeTrackerRef,
    isSpacePressedRef,
    isSpacePressed,
    setIsSpacePressed,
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

  const {
    fastPreviewUrl,
    isSubmitting,
    isFastInpainting,
    handleFastCropInpaint,
    submit,
    handleRestoreWholeRegion,
    handleOneClickClean,
  } = useMaskEditorSubmissions({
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
  });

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
      setIsSpacePressed(true);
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
      setIsSpacePressed(false);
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

        <MaskEditorCanvasStage
          workspaceRef={workspaceRef}
          sourceImageRef={sourceImageRef}
          hasFittedInitialRef={hasFittedInitialRef}
          canvasRef={canvasRef}
          brushCursorRef={brushCursorRef}
          isSpacePressed={isSpacePressed}
          instructionsId={instructionsId}
          sourceUrl={sourceUrl}
          cleanUrl={cleanUrl}
          fastPreviewUrl={fastPreviewUrl}
          comparison={comparison}
          regions={regions}
          regionId={regionId}
          focusRect={focusRect}
          canvasSize={canvasSize}
          zoom={zoom}
          pan={pan}
          isPanning={isPanning}
          isSubmitting={isSubmitting}
          isCanvasFocused={isCanvasFocused}
          brushPoint={brushPoint}
          radius={radius}
          setRegionId={setRegionId}
          setStatusMessage={setStatusMessage}
          setIsCanvasFocused={setIsCanvasFocused}
          fitSelectedRegion={fitSelectedRegion}
          handleWheel={handleWheel}
          handleCanvasKeyDown={handleCanvasKeyDown}
          startStroke={startStroke}
          handlePointerMove={handlePointerMove}
          finishStroke={finishStroke}
        />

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
            loadedRegionKey !== `${sourceUrl}:${regionId}`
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
