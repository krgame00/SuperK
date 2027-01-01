import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import {
  computeBubbleTextSignature,
  detectDuplicateTranslationDrift,
} from "@/lib/workspace/duplicateImageDetector";
import {
  collectExportReviewPagesData,
  computePageApprovalRevision,
} from "@/lib/export/exportReviewCollector";
import { createPageTargetIdentity } from "@/lib/translation/pageEligibility";
import { withReviewIdentity } from "@/lib/translation/qualityReview";
import { exportArchiveZipCbz, exportLayeredPack } from "@/lib/export/exportStrategies";
import { extractRateLimitClientKey } from "@/lib/server/authRateLimit";
import {
  _resetAiRateLimiterForTest,
  checkAiRouteRateLimit,
} from "@/lib/server/aiRateLimit";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import type { PageCleaningResult } from "@/hooks/useCleaning";
import * as saveLocation from "@/lib/export/saveLocation";

describe("Business Logic Audit Remediation (BL-F01..BL-F05)", () => {
  beforeEach(() => {
    _resetAiRateLimiterForTest();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("BL-F01: duplicateImageDetector detects drift and signature changes on canonical b.t/b.translated and deleted flags", () => {
    const pageA: TranslatedBubble[] = [{ id: "b1", t: "สวัสดีครับ", box: [10, 10, 50, 50] }];
    const pageB: TranslatedBubble[] = [{ id: "b1", t: "ลาก่อนนะ!", box: [10, 10, 50, 50] }];
    const pageASame: TranslatedBubble[] = [{ id: "b1", translated: "สวัสดีครับ", box: [10, 10, 50, 50] }];
    const pageBDeleted: TranslatedBubble[] = [
      { id: "b1", t: "สวัสดีครับ", box: [10, 10, 50, 50], deleted: true },
    ];

    expect(detectDuplicateTranslationDrift(pageA, pageB)).toBe(true);
    expect(detectDuplicateTranslationDrift(pageA, pageASame)).toBe(false);
    expect(detectDuplicateTranslationDrift(pageA, pageBDeleted)).toBe(true);

    expect(computeBubbleTextSignature(pageA)).not.toBe(computeBubbleTextSignature(pageB));
    expect(computeBubbleTextSignature(pageA)).toBe(computeBubbleTextSignature(pageASame));
    expect(computeBubbleTextSignature(pageA)).not.toBe(computeBubbleTextSignature(pageBDeleted));
  });

  it("BL-F02: revision-bound export approval is automatically invalidated after text or cleaning edits", () => {
    const pageUrl = "blob:page-bl-f02";
    const srcRev = "a".repeat(64);
    const target = createPageTargetIdentity("th")!;
    const bubbles: TranslatedBubble[] = [
      {
        id: "b1",
        t: "สวัสดี",
        original_text: "Hello",
        box: [10, 10, 50, 50],
        translationReview: withReviewIdentity(
          { status: "ok", sourceText: "Hello", reviewedText: "สวัสดี" },
          "th",
          srcRev,
        ),
      },
    ];
    const bubbleCache = new Map<string, TranslatedBubble[]>([[pageUrl, bubbles]]);
    const cleaningResultsByPage = new Map<string, PageCleaningResult>();
    const pageTargetCache = new Map([[pageUrl, target]]);
    const explicitlyApprovedExportPages = new Map<string, string>();

    const baseParams = {
      snapshotPages: [{ url: pageUrl, name: "p1.png", exportSource: "translated" as const }],
      cleaningResultsByPage,
      explicitlyApprovedExportPages,
      confirmedPages: new Set<string>([pageUrl]),
      bubbleCache,
      confirmedMissingTranslations: new Map<string, string>([[pageUrl, "[]"]]),
      pageTargetCache,
      getPageSourceRevision: () => srcRev,
      getCurrentRemnantReview: () => undefined,
      getExpectedRemnantEvidence: () => ({ sourceContext: "src", textEvidence: [] }),
    };

    // Before approval: uncleaned page is blocked
    expect(collectExportReviewPagesData(baseParams)).toHaveLength(1);

    // Approve at current revision -> passes gate
    const rev1 = computePageApprovalRevision(pageUrl, baseParams);
    explicitlyApprovedExportPages.set(pageUrl, rev1);
    expect(collectExportReviewPagesData(baseParams)).toHaveLength(0);

    // Subsequent edit to bubble text -> invalidates approval automatically per ADR-0002
    bubbleCache.set(pageUrl, [
      {
        ...bubbles[0],
        t: "สวัสดีครับ",
        translationReview: withReviewIdentity(
          { status: "ok", sourceText: "Hello", reviewedText: "สวัสดีครับ" },
          "th",
          srcRev,
        ),
      },
    ]);
    const afterEdit = collectExportReviewPagesData(baseParams);
    expect(afterEdit).toHaveLength(1);
    expect(afterEdit[0].backgroundBlocked).toBe(true);
    expect(explicitlyApprovedExportPages.has(pageUrl)).toBe(false);
  });

  it("BL-F03: exportLayeredPack aborts before saveBlob and reports failures when any page asset fails", async () => {
    const saveBlobSpy = vi.spyOn(saveLocation, "saveBlob").mockResolvedValue("pack.zip");
    const reportRenderFailures = vi.fn();
    const failedExportPages: number[] = [];
    const exportErrors: string[] = [];

    // Mock fetch failing on page 2
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Asset load failed"));

    await exportLayeredPack({
      activePages: [
        { url: "data:image/png;base64,iVBORw0KGgo=", name: "p1.png" },
        { url: "blob:broken-page-2", name: "p2.png" },
      ],
      destDir: null,
      excludedNote: "",
      exportableTotal: 2,
      failedExportPages,
      exportErrors,
      assertCurrentOutput: vi.fn(),
      reportRenderFailures,
      cleaningResultsByPage: new Map(),
      getPageBubbles: () => [],
      setTranslationResult: vi.fn(),
      setExportRenderProgress: vi.fn(),
    });

    expect(saveBlobSpy).not.toHaveBeenCalled();
    expect(reportRenderFailures).toHaveBeenCalledTimes(1);
    expect(failedExportPages).toEqual([2]);
  });

  it("BL-F04: CBZ ComicInfo.xml excludes exportExcluded pages from title and languageISO", async () => {
    let savedArchiveBlob: Blob | null = null;
    vi.spyOn(saveLocation, "saveBlob").mockImplementation(async (blob, name) => {
      savedArchiveBlob = blob;
      return name;
    });

    await exportArchiveZipCbz({
      format: "cbz",
      activePages: [
        { url: "data:image/png;base64,iVBORw0KGgo=", name: "excluded_cover.png", exportSource: "original", exportExcluded: true },
        { url: "data:image/png;base64,iVBORw0KGgo=", name: "chapter01_01.png", exportSource: "original" },
        { url: "data:image/png;base64,iVBORw0KGgo=", name: "chapter01_02.png", exportSource: "original" },
      ],
      destDir: null,
      excludedNote: "",
      exportableTotal: 2,
      failedExportPages: [],
      exportErrors: [],
      assertCurrentOutput: vi.fn(),
      reportRenderFailures: vi.fn(),
      cleaningResultsByPage: new Map(),
      exportImageFormat: "auto",
      exportFormatExplicit: false,
      hasUnconfirmedReviewPage: () => false,
      renderExportImage: vi.fn(),
      getPageTargetLanguage: (url) => (url.includes("excluded") ? undefined : "th"),
      setTranslationResult: vi.fn(),
      setExportRenderProgress: vi.fn(),
    });

    expect(savedArchiveBlob).not.toBeNull();
    const zip = await JSZip.loadAsync(await savedArchiveBlob!.arrayBuffer());
    const xml = await zip.file("ComicInfo.xml")!.async("string");
    expect(xml).toContain("<Title>chapter01_01</Title>");
    expect(xml).toContain("<PageCount>2</PageCount>");
    expect(xml).toContain("<LanguageISO>th</LanguageISO>");
  });

  it("BL-F05: extractRateLimitClientKey ignores spoofed x-real-ip unless SUPERK_TRUST_PROXY_HEADERS=1", () => {
    const reqA = new Request("http://127.0.0.1:3000/api/translate", {
      method: "POST",
      headers: { "x-real-ip": "198.51.100.1" },
    });
    const reqB = new Request("http://127.0.0.1:3000/api/translate", {
      method: "POST",
      headers: { "x-real-ip": "198.51.100.2" },
    });

    // Without trusted proxy flag, rotating x-real-ip cannot bypass rate limit
    expect(extractRateLimitClientKey(reqA)).toBe("unknown");
    expect(extractRateLimitClientKey(reqB)).toBe("unknown");
    expect(checkAiRouteRateLimit(reqA, "translate", { maxRequests: 2, now: 1000, forceInTest: true })).toBeNull();
    expect(checkAiRouteRateLimit(reqB, "translate", { maxRequests: 2, now: 1100, forceInTest: true })).toBeNull();
    const blocked = checkAiRouteRateLimit(
      new Request("http://127.0.0.1:3000/api/translate", {
        method: "POST",
        headers: { "x-real-ip": "198.51.100.3" },
      }),
      "translate",
      { maxRequests: 2, now: 1200, forceInTest: true },
    );
    expect(blocked?.status).toBe(429);

    // When explicitly trusted behind Nginx/Caddy, x-real-ip is honored
    vi.stubEnv("SUPERK_TRUST_PROXY_HEADERS", "1");
    expect(extractRateLimitClientKey(reqA)).toBe("198.51.100.1");
    expect(extractRateLimitClientKey(reqB)).toBe("198.51.100.2");
  });
});
