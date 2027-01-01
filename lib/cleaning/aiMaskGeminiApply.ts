import {
  clampRect,
  cloneImageData,
  computeMedian,
  type AiMaskAuditResult,
  type GeminiMaskReviewPayload,
} from "./aiMaskTypes";
import { buildMaskDiffOverlay } from "./aiMaskOverlayAndCrop";

/**
 * Apply Gemini Vision's normalized [ymin, xmin, ymax, xmax] (0..1000) addBoxes and protectBoxes
 * onto an existing AiMaskAuditResult and recompute the diff overlay and stats.
 */
export function applyGeminiMaskReviewToSuggestion(
  audit: AiMaskAuditResult,
  review: GeminiMaskReviewPayload,
  originalCrop?: ImageData | null,
): AiMaskAuditResult {
  const suggestedMask = cloneImageData(audit.suggestedMask);
  const sData = suggestedMask.data;
  const width = suggestedMask.width;
  const height = suggestedMask.height;
  const rect = clampRect(audit.rect, width, height);
  const rw = rect.width;
  const rh = rect.height;

  // Estimate background luma if originalCrop is available so addBoxes snap to strokes when possible
  let luma: Float32Array | null = null;
  if (originalCrop && originalCrop.width === rw && originalCrop.height === rh) {
    luma = new Float32Array(rw * rh);
    for (let i = 0; i < rw * rh; i++) {
      const p = i * 4;
      const yVal =
        0.299 * originalCrop.data[p] +
        0.587 * originalCrop.data[p + 1] +
        0.114 * originalCrop.data[p + 2];
      luma[i] = yVal;
    }
  }

  for (const box of review.addBoxes) {
    const [ymin, xmin, ymax, xmax] = box;
    const boxAreaRatio = ((ymax - ymin) * (xmax - xmin)) / 1_000_000;
    // On large regions, ignore overly broad boxes (> 85% of region) that
    // accidentally enclose the entire panel frame instead of missed text glyphs.
    if (rw * rh > 20_000 && boxAreaRatio > 0.85) {
      continue;
    }
    const lx0 = Math.max(1, Math.floor((xmin / 1000) * rw));
    const ly0 = Math.max(1, Math.floor((ymin / 1000) * rh));
    const lx1 = Math.min(rw - 1, Math.ceil((xmax / 1000) * rw));
    const ly1 = Math.min(rh - 1, Math.ceil((ymax / 1000) * rh));
    if (!luma) {
      for (let ly = ly0; ly < ly1; ly++) {
        const rowOff = (rect.y + ly) * width;
        for (let lx = lx0; lx < lx1; lx++) {
          const idx = (rowOff + rect.x + lx) * 4;
          sData[idx] = 255;
          sData[idx + 1] = 55;
          sData[idx + 2] = 80;
          sData[idx + 3] = 150;
        }
      }
      continue;
    }
    // Compute local background median inside this specific addBox so only high-contrast text strokes are masked
    const boxSamples: number[] = [];
    for (let ly = ly0; ly < ly1; ly++) {
      for (let lx = lx0; lx < lx1; lx++) {
        boxSamples.push(luma[ly * rw + lx]);
      }
    }
    const localBoxBg = computeMedian(boxSamples);
    for (let ly = ly0; ly < ly1; ly++) {
      const rowOff = (rect.y + ly) * width;
      for (let lx = lx0; lx < lx1; lx++) {
        const shouldAdd = Math.abs(luma[ly * rw + lx] - localBoxBg) >= 28;
        if (shouldAdd) {
          const idx = (rowOff + rect.x + lx) * 4;
          sData[idx] = 255;
          sData[idx + 1] = 55;
          sData[idx + 2] = 80;
          sData[idx + 3] = 150;
        }
      }
    }
  }

  for (const box of review.protectBoxes) {
    const [ymin, xmin, ymax, xmax] = box;
    const boxAreaRatio = ((ymax - ymin) * (xmax - xmin)) / 1_000_000;
    if (rw * rh > 20_000 && boxAreaRatio > 0.9) {
      continue;
    }
    const lx0 = Math.max(0, Math.floor((xmin / 1000) * rw));
    const ly0 = Math.max(0, Math.floor((ymin / 1000) * rh));
    const lx1 = Math.min(rw, Math.ceil((xmax / 1000) * rw));
    const ly1 = Math.min(rh, Math.ceil((ymax / 1000) * rh));
    for (let ly = ly0; ly < ly1; ly++) {
      const rowOff = (rect.y + ly) * width;
      for (let lx = lx0; lx < lx1; lx++) {
        const idx = (rowOff + rect.x + lx) * 4;
        sData[idx] = 255;
        sData[idx + 1] = 55;
        sData[idx + 2] = 80;
        sData[idx + 3] = 0;
      }
    }
  }

  const { diffMask, stats } = buildMaskDiffOverlay(
    audit.baseMask,
    suggestedMask,
    rect,
  );

  return {
    ...audit,
    suggestedMask,
    diffMask,
    stats,
    verdict: review.verdict,
    summary: review.summary || audit.summary,
    source: "hybrid-gemini",
    geminiSummary: review.summary,
  };
}
