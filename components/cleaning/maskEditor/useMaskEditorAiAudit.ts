"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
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
import { cloneImageData } from "@/lib/cleaning/maskCanvas";
import type { CleaningRegion } from "@/lib/cleaning/types";
import { getStoredGeminiApiKey } from "@/lib/desktop/tauriBridge";
import { formatApiErrorDetail, readSafeJsonBody } from "@/lib/http/extractErrorMessage";
import { modelPreferenceToString, readPersistedModelPreference } from "@/lib/translation/modelPreference";
import { getWorkspaceSetting } from "@/lib/state/workspaceSettingsStore";
import type { UndoActionKind } from "@/lib/undoManager";

export interface UseMaskEditorAiAuditOptions {
  sourceUrl: string;
  cleanUrl?: string;
  maskUrl: string;
  proposalMaskUrl?: string;
  regionId: string;
  regions: CleaningRegion[];
  selectedRegion: CleaningRegion | undefined;
  comparison: "original" | "cleaned";
  imageDataRef: MutableRefObject<ImageData | undefined>;
  submittingRef: MutableRefObject<boolean>;
  cachedSourceImgRef: MutableRefObject<HTMLImageElement | null>;
  cachedCleanImgRef: MutableRefObject<HTMLImageElement | null>;
  activeUndoDisposersRef: MutableRefObject<Array<() => void>>;
  resolveLoadedImage: (
    url: string | undefined,
    cacheRef: MutableRefObject<HTMLImageElement | null>,
    isCurrentDisplay: boolean,
  ) => Promise<HTMLImageElement | null>;
  renderMask: (
    imageData: ImageData,
    dirtyRect?: { x: number; y: number; width: number; height: number } | null,
  ) => void;
  paintCanvasOverlayOnly: (overlayData: ImageData) => void;
  snapshotOpsBase: () => void;
  pushMaskUndo: (action: {
    label: string;
    undo: () => void;
    redo: () => void;
    kind?: UndoActionKind;
    dispose?: () => void;
  }) => void;
  setStatusMessage: Dispatch<SetStateAction<string>>;
}

export function useMaskEditorAiAudit({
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
}: UseMaskEditorAiAuditOptions) {
  const [aiAudit, setAiAudit] = useState<AiMaskAuditResult | null>(null);
  const [aiViewMode, setAiViewMode] = useState<AiMaskViewMode>("diff");
  const [isRequestingGeminiMask, setIsRequestingGeminiMask] = useState(false);
  const [isAuditingAi, setIsAuditingAi] = useState(false);
  const geminiAbortRef = useRef<AbortController | null>(null);
  const geminiReqSeqRef = useRef(0);
  const selectedRegionIdRef = useRef<string | undefined>(selectedRegion?.id);

  useEffect(() => {
    selectedRegionIdRef.current = selectedRegion?.id;
    return () => {
      geminiAbortRef.current?.abort();
      geminiAbortRef.current = null;
    };
  }, [selectedRegion?.id]);

  const [prevAuditDeps, setPrevAuditDeps] = useState({
    sourceUrl,
    maskUrl,
    proposalMaskUrl,
    regionId,
    regions,
    textRole: selectedRegion?.textRole,
  });
  if (
    prevAuditDeps.sourceUrl !== sourceUrl ||
    prevAuditDeps.maskUrl !== maskUrl ||
    prevAuditDeps.proposalMaskUrl !== proposalMaskUrl ||
    prevAuditDeps.regionId !== regionId ||
    prevAuditDeps.regions !== regions ||
    prevAuditDeps.textRole !== selectedRegion?.textRole
  ) {
    setPrevAuditDeps({
      sourceUrl,
      maskUrl,
      proposalMaskUrl,
      regionId,
      regions,
      textRole: selectedRegion?.textRole,
    });
    setAiAudit(null);
    setAiViewMode("diff");
  }

  const dismissAiAuditForStroke = useCallback(() => {
    if (!aiAudit) return;
    const activeMask =
      aiViewMode === "ai"
        ? cloneImageData(aiAudit.suggestedMask)
        : cloneImageData(aiAudit.baseMask);
    renderMask(activeMask);
    if (aiViewMode === "ai") snapshotOpsBase();
    setAiAudit(null);
  }, [aiAudit, aiViewMode, renderMask, snapshotOpsBase]);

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
      setStatusMessage("ใช้ผลวิเคราะห์ Local AI แล้ว (ไม่สามารถสร้างภาพเทียบเพื่อส่งให้ Gemini ได้)");
      return;
    }
    const targetRegionId = selectedRegion.id;
    geminiAbortRef.current?.abort();
    const controller = new AbortController();
    geminiAbortRef.current = controller;
    const reqSeq = ++geminiReqSeqRef.current;
    const timer = setTimeout(() => controller.abort(), 40_000);
    setIsRequestingGeminiMask(true);
    setStatusMessage("กำลังส่งภาพจุดนี้ให้ Gemini Vision ช่วยตรวจเทียบ Mask…");
    try {
      const storedKey = await getStoredGeminiApiKey();
      const legacyKey =
        typeof localStorage !== "undefined"
          ? localStorage.getItem("manga_gemini_api_key") || ""
          : "";
      const apiKey = storedKey || legacyKey;
      const persistedPref = readPersistedModelPreference();
      const modelPreference =
        persistedPref.engine === "local" ? "auto" : modelPreferenceToString(persistedPref);
      const allowPreview = getWorkspaceSetting("allowPreviewModels");
      const response = await fetch("/api/mask-review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          imageBase64: strip.base64,
          mimeType: strip.mimeType,
          regionId: targetRegionId,
          localStats: baseAudit.stats,
          apiKey,
          modelPreference,
          allowPreview,
        }),
      });
      if (
        controller.signal.aborted ||
        reqSeq !== geminiReqSeqRef.current ||
        selectedRegionIdRef.current !== targetRegionId
      ) {
        return;
      }
      const { json, rawText } = await readSafeJsonBody(response);
      if (
        controller.signal.aborted ||
        reqSeq !== geminiReqSeqRef.current ||
        selectedRegionIdRef.current !== targetRegionId
      ) {
        return;
      }
      const payload = (json && typeof json === "object"
        ? json
        : {}) as Partial<GeminiMaskReviewPayload> & {
        error?: string;
        detail?: unknown;
      };
      if (!response.ok || typeof payload.summary !== "string") {
        setStatusMessage(
          formatApiErrorDetail(json) ??
            formatApiErrorDetail(rawText) ??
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
      if (controller.signal.aborted || reqSeq !== geminiReqSeqRef.current) return;
      setStatusMessage("ใช้ผลเทียบจาก Local AI แทน (การเชื่อมต่อ Gemini ขัดข้อง)");
    } finally {
      clearTimeout(timer);
      if (geminiAbortRef.current === controller) {
        geminiAbortRef.current = null;
      }
      if (reqSeq === geminiReqSeqRef.current) {
        setIsRequestingGeminiMask(false);
      }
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

  return {
    aiAudit,
    setAiAudit,
    aiViewMode,
    setAiViewMode,
    isRequestingGeminiMask,
    isAuditingAi,
    dismissAiAuditForStroke,
    handleSelectAiViewMode,
    handleCloseAiAudit,
    handleRunAiMaskAudit,
    handleAskGeminiMaskReview,
    commitAiSuggestedMaskToCanvas,
    handleApplyAiSuggestedMask,
  };
}
