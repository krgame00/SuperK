"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactElement,
} from "react";
import { Upload } from "lucide-react";

import { PageViewer } from "@/components/workspace/PageViewer";
import { StudioToolbar, type StudioTool } from "@/components/editing/StudioToolbar";
import { OcrAreaTool } from "@/components/editing/OcrAreaTool";
import { TranscriptModal } from "@/components/editing/TranscriptModal";
import { TextBlocksPanel } from "@/components/editing/TextBlocksPanel";
import { GlossaryModal } from "@/components/editing/GlossaryModal";
import { ImageLayerCanvas } from "@/components/editing/ImageLayerCanvas";
import { loadImageLayersFromIndexedDB, readAllImageLayers, savePageImageLayers } from "@/lib/editing/imageLayerStore";
import { workspaceResourceManager } from "@/lib/lifecycle/workspaceResourceManager";
import { emitWorkspaceEvent, onWorkspaceEvent } from "@/lib/state/workspaceEventBus";
import { TextLayerCanvas } from "@/components/editing/TextLayerCanvas";
import { WorkspaceExportButtons } from "@/components/workspace/WorkspaceExportButtons";
import { useTextLayers } from "@/hooks/useTextLayers";
import type { ImageLayer } from "@/lib/editing/commands";
import { undoManager } from "@/lib/undoManager";
import { CanvasFocusAndStatusBar } from "./canvas/CanvasFocusAndStatusBar";
import { CanvasTopControlsBar } from "./canvas/CanvasTopControlsBar";
import {
  CanvasStudioInspectorDrawer,
  type SelectedBubbleBridge,
} from "./canvas/CanvasStudioInspectorDrawer";
import { RightStudioPane, type RightStudioTab } from "./canvas/RightStudioPane";
import { CanvasEmptyUploadState } from "./canvas/CanvasEmptyUploadState";
import type {
  OrganizeTargetMode,
  SavedSessionSnapshot,
  WorkspaceCanvasHostProps,
} from "./canvas/types";

export type { OrganizeTargetMode, SavedSessionSnapshot, WorkspaceCanvasHostProps };

export function WorkspaceCanvasHost({
  isFocusMode,
  isFocusToolbarVisible,
  onToggleFocusToolbar,
  onExitFocusMode,
  pages,
  currentPage,
  onPageChange,
  onRemovePage,
  onImageError,
  viewLayout,
  onViewLayoutChange,
  isSplitView = false,
  onToggleFocusMode,
  isThumbnailsCollapsed,
  isDragging,
  isImporting,
  importStatusMessage,
  onImageUpload,
  savedSessionData,
  onRestoreSavedSession,
  onClearSavedSession,
  diskBackupSummary,
  isRestoringDiskBackup,
  onRestoreDiskBackup,
  onDismissDiskBackup,
  workflowMessage,
  translationResult,
  onDismissTranslationResult,
  isTranslating = false,
  onCancelTranslation,
  modelPreference,
  onSwitchToAutoModel,
  toolbarPosition,
  onToggleToolbarPosition,
  isToolbarCollapsed,
  onToggleToolbarCollapsed,
  workspaceLayer,
  onLayerChange,
  operationBusy,
  currentCleaningResult,
  hasCurrentTranslation,
  cleaningProgress,
  cleaningError,
  onCleanCurrentPage,
  onEditMask,
  targetLang,
  pageTargetCache,
  isExportBusy,
  onPageExportSourceChange,
  exportImageFormat,
  onExportImageFormatChange,
  onAutoOrganizeCurrentPage,
  onAutoOrganizeAllPages,
  onApplyBwContrastCurrentPage,
  onApplyBwContrastAllPages,
  isPageReviewRequired,
  batchFailures,
  pageTranslationFailures,
  onTranslateCurrentPage,
  onOpenDiagnostics,
  onRetryFailedPages,
  cleaningResultsByPage,
  translatedImagesMap,
  getBubblesForPage,
  textStyleRef,
  brokenPages,
  onOpenFindReplace,
  onOpenShortcuts,
  onAddManualTextBubble,
  onDetectOcrRegion,
  transcriptPagesData,
  onApplyTranscriptUpdates,
  onExportLayeredArchive,
  glossary = [],
  onGlossaryChange,
  onAutoExtractGlossary,
  onQuickExport,
  onInspectorOpenChange,
  onBatchApplyTypography,
  dockedRemnantPanel,
  openRemnantCount = 0,
}: WorkspaceCanvasHostProps): ReactElement {
  const [activeStudioTool, setActiveStudioTool] = useState<StudioTool>("select");
  const [isInspectorExpanded, setIsInspectorExpanded] = useState(false);
  const [isRightPaneOpen, setIsRightPaneOpen] = useState(true);
  const [rightPaneTab, setRightPaneTab] = useState<RightStudioTab>("text");
  const [warpFlash, setWarpFlash] = useState(false);
  const [warpHint, setWarpHint] = useState<string | null>(null);
  const warpFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleWarpClick = () => {
    if (!selectedBubbleBridge) {
      setWarpHint("คลิกเลือกบับเบิลก่อน แล้วกดดัดรูปทรงอีกครั้ง");
      if (warpFlashTimerRef.current) clearTimeout(warpFlashTimerRef.current);
      warpFlashTimerRef.current = setTimeout(() => setWarpHint(null), 2600);
      return;
    }
    const triggerWarpScroll = () => {
      const section = document.getElementById("warp-panel-section");
      if (section) {
        section.scrollIntoView({ behavior: "smooth", block: "center" });
        setWarpFlash(true);
        if (warpFlashTimerRef.current) clearTimeout(warpFlashTimerRef.current);
        warpFlashTimerRef.current = setTimeout(() => setWarpFlash(false), 1600);
      }
    };
    setRightPaneTab("inspector");
    setIsRightPaneOpen(true);
    if (!isInspectorExpanded) {
      setIsInspectorExpanded(true);
      requestAnimationFrame(triggerWarpScroll);
    } else {
      triggerWarpScroll();
    }
  };
  const [isTranscriptModalOpen, setIsTranscriptModalOpen] = useState(false);
  const [isGlossaryModalOpen, setIsGlossaryModalOpen] = useState(false);
  const [inspectorScope, setInspectorScope] = useState<"this-page" | "all-pages">("this-page");
  const [, setInspectorTick] = useState(0);
  const [selectedBubbleBridge, setSelectedBubbleBridge] = useState<SelectedBubbleBridge | null>(null);
  const imageLayerInputRef = useRef<HTMLInputElement>(null);
  const [imageLayersByPage, setImageLayersByPage] = useState<Record<string, ImageLayer[]>>(() => {
    if (typeof window !== "undefined") {
      return readAllImageLayers();
    }
    return {};
  });

  useEffect(() => {
    loadImageLayersFromIndexedDB().then((layers) => {
      if (layers && Object.keys(layers).length > 0) {
        setImageLayersByPage((prev) => ({ ...prev, ...layers }));
      }
    });
  }, []);

  const [selectedImageLayerId, setSelectedImageLayerId] = useState<string | null>(null);
  const handleAutoFitSelectedBubble = useCallback(async () => {
    if (!selectedBubbleBridge) return;
    const { fitBubbleTextWithinBounds } = await import("@/lib/bubbleLayoutOptimizer");
    const imgEl = document.querySelector("#pageContainer img") as HTMLImageElement | null;
    const iw = imgEl?.naturalWidth || 1200;
    const ih = imgEl?.naturalHeight || 1800;
    const fitted = fitBubbleTextWithinBounds(selectedBubbleBridge.bubble, iw, ih, {
      forceRealign: true,
      overrideUserModified: true,
    });
    if (fitted.targetFontSize) {
      selectedBubbleBridge.applyUpdates({
        targetFontSize: fitted.targetFontSize,
        fontSize: fitted.targetFontSize,
        layoutAdjustment: fitted.layoutAdjustment,
      });
      setInspectorTick((t) => t + 1);
    }
  }, [selectedBubbleBridge]);

  const activePageUrlKey = pages[currentPage]?.url ?? "page_0";

  const handleUpdatePageImageLayers = (pageKey: string, nextLayers: ImageLayer[]) => {
    setImageLayersByPage((prev) => {
      const updated = { ...prev, [pageKey]: nextLayers };
      savePageImageLayers(pageKey, nextLayers);
      return updated;
    });
  };
  const textLayersManager = useTextLayers({ pageId: activePageUrlKey });
  const currentPageImageLayers = imageLayersByPage[activePageUrlKey] ?? [];
  const selectedImageLayer =
    currentPageImageLayers.find((l) => l.id === selectedImageLayerId) ?? null;

  const [sidePanel, setSidePanel] = useState<"none" | "inspector" | "remnants" | "text-blocks">("none");
  useEffect(() => {
    const unsubBubble = onWorkspaceEvent("superk:bubble-selected", (detail) => {
      const bridge = (detail as typeof selectedBubbleBridge) ?? null;
      setSelectedBubbleBridge(bridge);
      if (bridge) {
        setSelectedImageLayerId(null);
        setSidePanel("inspector");
        setRightPaneTab("inspector");
      }
    });
    const unsubRemnant = onWorkspaceEvent("superk:remnant-toggle", (detail) => {
      if (detail?.open) {
        setSidePanel("remnants");
      }
    });
    return () => {
      unsubBubble();
      unsubRemnant();
    };
  }, []);

  useEffect(() => {
    const isOpen =
      Boolean((selectedBubbleBridge || selectedImageLayer) && isInspectorExpanded) ||
      sidePanel === "text-blocks";
    onInspectorOpenChange?.(isOpen);
    emitWorkspaceEvent("superk:inspector-toggle", { isOpen });
  }, [selectedBubbleBridge, selectedImageLayer, isInspectorExpanded, sidePanel, onInspectorOpenChange]);


  const activePage = pages[currentPage];
  const pageBubbles =
    transcriptPagesData?.find((p) => p.pageIndex === currentPage)?.bubbles ??
    (activePage?.url ? getBubblesForPage?.(activePage.url) ?? [] : []);
  const activeTextCount = pageBubbles.filter((b) => !b.deleted).length;
  const inspectorDrawerProps = {
    isFocusMode, isThumbnailsCollapsed, toolbarPosition, isToolbarCollapsed,
    onBatchApplyTypography, activePage, activePageUrlKey,
    selectedBubbleBridge, setSelectedBubbleBridge, selectedImageLayer, setSelectedImageLayerId,
    sidePanel, isInspectorExpanded, setIsInspectorExpanded,
    inspectorScope, setInspectorScope, setInspectorTick, warpFlash,
    handleAutoFitSelectedBubble, imageLayersByPage, handleUpdatePageImageLayers,
  };

  return (
    <main
      className={`w-full flex flex-col items-center overflow-hidden transition-all duration-300 ${
        isFocusMode
          ? "h-[100dvh] mt-0"
          : pages.length > 0
            ? "h-[calc(100dvh-3rem)] mt-12"
            : "flex-1 min-h-[calc(100dvh-3rem)] mt-12"
      } ${isDragging ? "opacity-50" : "opacity-100"}`}
    >
      <CanvasFocusAndStatusBar
        isFocusMode={isFocusMode}
        isFocusToolbarVisible={isFocusToolbarVisible}
        onToggleFocusToolbar={onToggleFocusToolbar}
        onExitFocusMode={onExitFocusMode}
        isThumbnailsCollapsed={isThumbnailsCollapsed}
        workflowMessage={workflowMessage}
        translationResult={translationResult}
        onDismissTranslationResult={onDismissTranslationResult}
        isTranslating={isTranslating}
        onCancelTranslation={onCancelTranslation}
        modelPreference={modelPreference}
        onSwitchToAutoModel={onSwitchToAutoModel}
        toolbarPosition={toolbarPosition}
      />

      {pages.length > 0 ? (
        <div
          className={`w-full flex-1 min-h-0 flex flex-col items-center relative overflow-hidden transition-[padding] duration-150 ${
            isFocusMode
              ? "p-0"
              : isThumbnailsCollapsed
                ? "px-1 pb-9"
                : "px-1 pb-29 sm:pb-31"
          }`}
        >
          <CanvasTopControlsBar
            isFocusMode={isFocusMode}
            isFocusToolbarVisible={isFocusToolbarVisible}
            pages={pages}
            currentPage={currentPage}
            isThumbnailsCollapsed={isThumbnailsCollapsed}
            toolbarPosition={toolbarPosition}
            onToggleToolbarPosition={onToggleToolbarPosition}
            isToolbarCollapsed={isToolbarCollapsed}
            onToggleToolbarCollapsed={onToggleToolbarCollapsed}
            workspaceLayer={workspaceLayer}
            onLayerChange={onLayerChange}
            operationBusy={operationBusy}
            currentCleaningResult={currentCleaningResult}
            hasCurrentTranslation={hasCurrentTranslation}
            cleaningProgress={cleaningProgress}
            cleaningError={cleaningError}
            onCleanCurrentPage={onCleanCurrentPage}
            onEditMask={onEditMask}
            targetLang={targetLang}
            pageTargetCache={pageTargetCache}
            isExportBusy={isExportBusy}
            onPageExportSourceChange={onPageExportSourceChange}
            exportImageFormat={exportImageFormat}
            onExportImageFormatChange={onExportImageFormatChange}
            onAutoOrganizeCurrentPage={onAutoOrganizeCurrentPage}
            onAutoOrganizeAllPages={onAutoOrganizeAllPages}
            onApplyBwContrastCurrentPage={onApplyBwContrastCurrentPage}
            onApplyBwContrastAllPages={onApplyBwContrastAllPages}
            isPageReviewRequired={isPageReviewRequired}
            batchFailures={batchFailures}
            pageTranslationFailures={pageTranslationFailures}
            onTranslateCurrentPage={onTranslateCurrentPage}
            onOpenDiagnostics={onOpenDiagnostics}
            onRetryFailedPages={onRetryFailedPages}
            activePage={activePage}
          />

          {/* 2-Column Studio Stage: Canvas (flex-1) + Docked Right Studio Pane */}
          <div className="flex-1 min-h-0 w-full h-full flex overflow-hidden">
          <div className="flex-1 min-w-0 h-full relative flex justify-center items-center overflow-hidden">
            {onOpenFindReplace && onOpenShortcuts && !isFocusMode && (
              <div className="fixed left-3 top-1/2 -translate-y-1/2 z-30 hidden lg:flex flex-col gap-2">
                <StudioToolbar
                  activeTool={activeStudioTool}
                  onSelectTool={setActiveStudioTool}
                  onAddText={() => {
                    onAddManualTextBubble?.();
                    setActiveStudioTool("select");
                  }}
                  onAddImageLayer={() => imageLayerInputRef.current?.click()}
                  onOpenFindReplace={onOpenFindReplace}
                  onOpenShortcuts={onOpenShortcuts}
                  onOpenTranscript={transcriptPagesData ? () => setIsTranscriptModalOpen(true) : undefined}
                  onOpenGlossary={onGlossaryChange ? () => setIsGlossaryModalOpen(true) : undefined}
                  onEditMask={onEditMask}
                  onWarpClick={handleWarpClick}
                  disabled={operationBusy}
                />
                {warpHint && (
                  <div
                    role="status"
                    className="absolute left-16 top-1/2 -translate-y-1/2 z-40 w-max max-w-xs rounded-lg bg-surface border border-border px-3 py-2 text-sm text-foreground shadow-sm"
                  >
                    {warpHint}
                  </div>
                )}
                <input
                  ref={imageLayerInputRef}
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file || !activePage) return;
                    const blobUrl = URL.createObjectURL(file);
                    const pageId = activePage.id || activePage.url;
                    workspaceResourceManager.registerResource(pageId, "image-layer", blobUrl, file.size);
                    const newLayer: ImageLayer = {
                      id: `img_${Date.now()}`,
                      pageId: activePage.url,
                      src: blobUrl,
                      blob: file,
                      x: 120,
                      y: 120,
                      width: 220,
                      height: 220,
                      opacity: 1,
                      flipX: false,
                      flipY: false,
                    };
                    const prevLayers = imageLayersByPage[activePage.url] ?? [];
                    const nextLayers = [...prevLayers, newLayer];
                    handleUpdatePageImageLayers(activePage.url, nextLayers);
                    setSelectedImageLayerId(newLayer.id);
                    setSelectedBubbleBridge(null);
                    setSidePanel("inspector");
                    undoManager.push({
                      label: "เพิ่มรูปภาพ",
                      undo: () => {
                        handleUpdatePageImageLayers(activePage.url, prevLayers);
                        setSelectedImageLayerId(null);
                      },
                      redo: () => {
                        handleUpdatePageImageLayers(activePage.url, nextLayers);
                        setSelectedImageLayerId(newLayer.id);
                      },
                    });
                  }}
                />
              </div>
            )}
            <div className="lg:hidden">
              <CanvasStudioInspectorDrawer {...inspectorDrawerProps} />
            </div>
            {textLayersManager.layers.length > 0 && (
              <TextLayerCanvas
                pageId={activePageUrlKey}
                layers={textLayersManager.layers}
                selectedId={textLayersManager.selectedId ?? null}
                onSelect={textLayersManager.selectLayer}
                onChange={textLayersManager.updateLayer}
                onDelete={textLayersManager.deleteLayer}
              />
            )}
            {currentPageImageLayers.length > 0 && activePage && (
              <ImageLayerCanvas
                layers={currentPageImageLayers}
                selectedId={selectedImageLayerId}
                onSelect={(id) => {
                  setSelectedImageLayerId(id);
                  if (id) {
                    setSelectedBubbleBridge(null);
                    setSidePanel("inspector");
                  }
                }}
                onChange={(id, updates) => {
                  const prevLayers = currentPageImageLayers;
                  const updated = currentPageImageLayers.map((layer) =>
                    layer.id === id ? { ...layer, ...updates } : layer
                  );
                  handleUpdatePageImageLayers(activePageUrlKey, updated);
                  undoManager.push({
                    label: "ย้าย/ปรับขนาดรูปภาพ",
                    undo: () => {
                      handleUpdatePageImageLayers(activePageUrlKey, prevLayers);
                    },
                    redo: () => {
                      handleUpdatePageImageLayers(activePageUrlKey, updated);
                    },
                  });
                }}
                onDelete={(id) => {
                  const prevLayers = currentPageImageLayers;
                  const updated = currentPageImageLayers.filter((layer) => layer.id !== id);
                  handleUpdatePageImageLayers(activePageUrlKey, updated);
                  if (selectedImageLayerId === id) {
                    setSelectedImageLayerId(null);
                  }
                  undoManager.push({
                    label: "ลบรูปภาพ",
                    undo: () => {
                      handleUpdatePageImageLayers(activePageUrlKey, prevLayers);
                      setSelectedImageLayerId(id);
                    },
                    redo: () => {
                      handleUpdatePageImageLayers(activePageUrlKey, updated);
                      setSelectedImageLayerId(null);
                    },
                  });
                }}
              />
            )}
            {onQuickExport && isFocusMode && isFocusToolbarVisible && (
              <div className="fixed bottom-16 right-4 z-40">
                <WorkspaceExportButtons
                  disabled={isExportBusy || pages.length === 0}
                  onExport={onQuickExport}
                />
              </div>
            )}
            {transcriptPagesData && onApplyTranscriptUpdates && (
              <TranscriptModal
                isOpen={isTranscriptModalOpen}
                onClose={() => setIsTranscriptModalOpen(false)}
                pagesData={transcriptPagesData}
                currentPageIndex={currentPage}
                onApplyTranscript={onApplyTranscriptUpdates}
                onExportLayeredArchive={onExportLayeredArchive}
              />
            )}
            {onGlossaryChange && (
              <GlossaryModal
                isOpen={isGlossaryModalOpen}
                onClose={() => setIsGlossaryModalOpen(false)}
                glossary={glossary}
                onGlossaryChange={onGlossaryChange}
                onAutoExtractGlossary={onAutoExtractGlossary}
              />
            )}
            <OcrAreaTool
              active={activeStudioTool === "ocr"}
              loading={operationBusy}
              pageKey={currentPage}
              onDetectRegion={async (rect) => {
                await onDetectOcrRegion?.(rect);
                setActiveStudioTool("select");
              }}
              onClose={() => setActiveStudioTool("select")}
            />
            <PageViewer
              pages={pages}
              currentPage={currentPage}
              viewLayout={viewLayout}
              isSplitView={isSplitView}
              workspaceLayer={workspaceLayer}
              currentCleaningResult={currentCleaningResult}
              cleaningResultsByPage={cleaningResultsByPage}
              translatedImagesMap={translatedImagesMap}
              getBubblesForPage={getBubblesForPage}
              textStyleRef={textStyleRef}
              targetLang={targetLang}
              brokenPages={brokenPages}
              isFocusMode={isFocusMode}
              isFilmstripVisible={!isThumbnailsCollapsed && !isFocusMode}
              onToggleFocusMode={onToggleFocusMode}
              onPageChange={onPageChange}
              onViewLayoutChange={onViewLayoutChange}
              onRemovePage={onRemovePage}
              onImageError={onImageError}
              hasInspectorOpen={Boolean((selectedBubbleBridge || selectedImageLayer) && isInspectorExpanded)}
              hasDockedRightPane={!isFocusMode}
            />
          </div>
          <RightStudioPane
            isOpen={isRightPaneOpen}
            onOpenChange={setIsRightPaneOpen}
            activeTab={rightPaneTab}
            onTabChange={setRightPaneTab}
            textCount={activeTextCount}
            hasSelection={Boolean(selectedBubbleBridge || selectedImageLayer)}
            openRemnantCount={openRemnantCount}
            isFocusMode={isFocusMode}
            textContent={onApplyTranscriptUpdates ? (
              <TextBlocksPanel
                mode="docked" isOpen={true} onOpenChange={setIsRightPaneOpen}
                activePageUrl={activePage?.url} activePageIndex={currentPage} bubbles={pageBubbles}
                selectedBubbleId={selectedBubbleBridge?.bubbleId} onApplyUpdates={onApplyTranscriptUpdates}
                onOpenFullTranscript={transcriptPagesData ? () => setIsTranscriptModalOpen(true) : undefined}
                toolbarPosition={toolbarPosition} isToolbarCollapsed={isToolbarCollapsed}
                isThumbnailsCollapsed={isThumbnailsCollapsed} isPageReviewRequired={isPageReviewRequired} isFocusMode={isFocusMode}
              />
            ) : null}
            inspectorContent={<CanvasStudioInspectorDrawer {...inspectorDrawerProps} mode="docked" isInspectorExpanded={true} />}
            remnantsContent={dockedRemnantPanel}
          />
          </div>

          {/* Hidden container for offscreen rendering */}
          <div
            id="offscreen-container"
            className="fixed top-0 left-0 w-full max-w-4xl opacity-0 pointer-events-none -z-50"
            style={{ visibility: "hidden" }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              id="offscreen-image"
              alt="offscreen"
              className="max-w-full h-auto"
            />
          </div>

          {isDragging && (
            <div className="fixed inset-0 z-[100] bg-background/80 flex items-center justify-center">
              <div className="text-xl text-primary font-medium flex items-center gap-3">
                <Upload className="w-6 h-6" /> Drop images to add
              </div>
            </div>
          )}
        </div>
      ) : (
        <CanvasEmptyUploadState
          isDragging={isDragging}
          isImporting={isImporting}
          importStatusMessage={importStatusMessage}
          onImageUpload={onImageUpload}
          savedSessionData={savedSessionData}
          onRestoreSavedSession={onRestoreSavedSession}
          onClearSavedSession={onClearSavedSession}
          diskBackupSummary={diskBackupSummary}
          isRestoringDiskBackup={isRestoringDiskBackup}
          onRestoreDiskBackup={onRestoreDiskBackup}
          onDismissDiskBackup={onDismissDiskBackup}
        />
      )}
    </main>
  );
}
