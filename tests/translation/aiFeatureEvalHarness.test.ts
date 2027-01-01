import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveTargetLanguage } from "@/lib/languagePolicy";
import { validateTranslationTextPayload } from "@/lib/server/translationPromptAndValidation";
import { guardQualityReview } from "@/lib/translation/qualityReview";
import { parseStorySummaryResponse } from "@/src/app/api/story-summary/route";
import {
  analyzeRegionMaskLocally,
  applyGeminiMaskReviewToSuggestion,
} from "@/lib/cleaning/aiMaskInspector";

interface EvalDataset {
  translate: Array<{
    id: string;
    category: string;
    targetLang: string;
    rawText: string;
    expectValid: boolean;
    expectReason?: string;
  }>;
  unsupportedTargets: string[];
  translationReview: Array<{
    id: string;
    targetLang: string;
    sourceText: string;
    translatedText: string;
    providerStatus: "ok" | "suggested" | "needs_review";
    suggestion?: string;
    expectStatus: string;
  }>;
  storySummary: Array<{
    id: string;
    raw: string;
    expectSummaryNonEmpty: boolean;
    expectGlossaryCount: number;
  }>;
  maskReview: Array<{
    id: string;
    addBoxes: Array<[number, number, number, number]>;
    protectBoxes: Array<[number, number, number, number]>;
    expectAddApplied: boolean;
    expectProtectApplied: boolean;
  }>;
}

const dataset = JSON.parse(
  readFileSync(join(process.cwd(), "tests/fixtures/aiEvalDataset.json"), "utf8"),
) as EvalDataset;

describe("AI Feature Deterministic Evaluation Harness (ML-F02)", () => {
  it("evaluates all labeled translation payload cases with explicit denominators", () => {
    expect(dataset.translate.length).toBeGreaterThanOrEqual(5);
    let passed = 0;
    for (const row of dataset.translate) {
      const result = validateTranslationTextPayload(row.rawText, row.targetLang);
      expect(result.valid, row.id).toBe(row.expectValid);
      if (row.expectReason) {
        expect(result.reason, row.id).toBe(row.expectReason);
      }
      passed += 1;
    }
    expect(passed).toBe(dataset.translate.length);
  });

  it("blocks ambiguous and unsupported target languages", () => {
    expect(dataset.unsupportedTargets.length).toBeGreaterThanOrEqual(3);
    for (const target of dataset.unsupportedTargets) {
      expect(resolveTargetLanguage(target).status, target).toBe("blocked");
    }
  });

  it("guards all labeled translation-review cases against script contamination", () => {
    expect(dataset.translationReview.length).toBeGreaterThanOrEqual(4);
    for (const row of dataset.translationReview) {
      const guarded = guardQualityReview(
        {
          status: row.providerStatus,
          sourceText: row.sourceText,
          reviewedText: row.translatedText,
          ...(row.suggestion !== undefined ? { suggestion: row.suggestion } : {}),
        },
        row.targetLang,
      );
      expect(guarded.status, row.id).toBe(row.expectStatus);
    }
  });

  it("evaluates story-summary parser cases without leaking truncated JSON", () => {
    expect(dataset.storySummary.length).toBeGreaterThanOrEqual(3);
    for (const row of dataset.storySummary) {
      const parsed = parseStorySummaryResponse(row.raw);
      expect(parsed.summary.length > 0, row.id).toBe(row.expectSummaryNonEmpty);
      expect(parsed.suggestedGlossary, row.id).toHaveLength(row.expectGlossaryCount);
    }
  });

  it("evaluates mask-review box safety bounds on large regions", () => {
    const width = 200;
    const height = 200;
    const makeData = (fillAlpha: number): ImageData => {
      const data = new Uint8ClampedArray(width * height * 4);
      for (let i = 3; i < data.length; i += 4) data[i] = fillAlpha;
      return { width, height, data, colorSpace: "srgb" } as ImageData;
    };
    const baseMask = makeData(0);
    // Mark a small patch inside protectBox area (600..750 => px 120..150)
    for (let y = 125; y < 140; y++) {
      for (let x = 125; x < 140; x++) {
        baseMask.data[(y * width + x) * 4 + 3] = 200;
      }
    }
    const baseAudit = analyzeRegionMaskLocally({
      regionId: "eval-reg",
      rect: { x: 0, y: 0, width, height },
      baseMask,
    });
    const originalCrop = makeData(255);
    for (let i = 0; i < originalCrop.data.length; i += 4) {
      originalCrop.data[i] = 255;
      originalCrop.data[i + 1] = 255;
      originalCrop.data[i + 2] = 255;
    }
    for (let y = 24; y < 40; y++) {
      for (let x = 24; x < 44; x++) {
        const idx = (y * width + x) * 4;
        originalCrop.data[idx] = 10;
        originalCrop.data[idx + 1] = 10;
        originalCrop.data[idx + 2] = 10;
      }
    }
    for (const row of dataset.maskReview) {
      const applied = applyGeminiMaskReviewToSuggestion(
        baseAudit,
        {
          verdict: "adjusted",
          summary: row.id,
          addBoxes: row.addBoxes,
          protectBoxes: row.protectBoxes,
        },
        originalCrop,
      );
      if (row.expectAddApplied) {
        expect(applied.stats.addedCount, row.id).toBeGreaterThan(baseAudit.stats.addedCount);
      } else if (row.addBoxes.length > 0) {
        expect(applied.stats.addedCount, row.id).toBe(baseAudit.stats.addedCount);
      }
      if (row.expectProtectApplied) {
        expect(applied.stats.removedCount, row.id).toBeGreaterThan(baseAudit.stats.removedCount);
      } else if (row.protectBoxes.length > 0) {
        expect(applied.stats.removedCount, row.id).toBe(baseAudit.stats.removedCount);
      }
    }
  });
});
