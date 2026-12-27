import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BookReadinessSummaryModal } from "@/components/workspace/BookReadinessSummaryModal";
import { PageFilmstrip } from "@/components/workspace/PageFilmstrip";
import { WorkspaceExportReviewModal } from "@/components/workspace/WorkspaceExportReviewModal";
import type { PageCleaningResult } from "@/hooks/useCleaning";
import type { BackgroundInspectionResult } from "@/lib/cleaning/backgroundRemnantInspection";
import { getUnconfirmedPages } from "@/lib/export/reviewGate";
import type { WorkspaceExportPage } from "@/lib/export/types";
import { LANGUAGE_POLICY_VERSION } from "@/lib/languagePolicy";
import { withReviewIdentity } from "@/lib/translation/qualityReview";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import { computeBookReadinessSummary } from "@/lib/workspace/pageReadiness";

const cleanResult = (url: string): PageCleaningResult =>
  ({
    jobId: `job-${url}`,
    sourceHash: `hash-${url}`,
    width: 1000,
    height: 1400,
    cleanAsset: "/clean.png",
    maskAsset: "/mask.png",
    reviewMaskAsset: "/review.png",
    protectedMaskAsset: "/protected.png",
    cleanUrl: `blob:clean-${url}`,
    maskUrl: "",
    reviewMaskUrl: "",
    protectedMaskUrl: "",
    timingsMs: {},
    regions: [],
  }) as PageCleaningResult;

const approvedInspection: BackgroundInspectionResult = {
  status: "inspected",
  revisionKey: "rev-clean",
  revisions: {
    sourceRevision: "src",
    backgroundRevision: "bg",
    removalRevision: "rm",
  },
  candidates: [],
  inspectedAreas: 1,
};

const severeRemnantInspection: BackgroundInspectionResult = {
  ...approvedInspection,
  revisionKey: "rev-severe",
  candidates: [
    {
      id: "cand-1",
      state: "suspected-remnant",
      detail: "full-glyph",
      rect: { x: 10, y: 10, width: 40, height: 20 },
      box: [10, 10, 30, 50],
      confidence: 0.9,
      evidence: {
        removalRegionIds: ["r1"],
        textEvidenceIds: ["t1"],
        originalInkPixels: 100,
        survivingInkPixels: 80,
        meanLumaOriginal: 30,
        meanLumaClean: 40,
      },
    },
  ],
};

describe("Per-page readiness status and translated export blocking (Item 2)", () => {
  it("derives all 4 readiness levels from real page data", () => {
    const pages: WorkspaceExportPage[] = [
      { url: "blob:p1", name: "page-1.png" },
      { url: "blob:p2", name: "page-2.png" },
      { url: "blob:p3", name: "page-3.png" },
      { url: "blob:p4", name: "page-4.png" },
    ];
    const bubbles = new Map<string, TranslatedBubble[]>([
      ["blob:p1", []],
      ["blob:p2", [{ box: [0, 0, 100, 100], t: "สวัสดี" }]],
      ["blob:p3", [{ box: [0, 0, 100, 100], t: "รอก่อน" }]],
      ["blob:p4", [{ box: [0, 0, 100, 100], t: "พร้อมแล้ว" }]],
    ]);
    const cleaningMap = new Map<string, PageCleaningResult>([
      ["blob:p3", cleanResult("p3")],
      ["blob:p4", cleanResult("p4")],
    ]);

    const summary = computeBookReadinessSummary({
      pages,
      bubbleCache: bubbles,
      cleaningResultsByPage: cleaningMap,
      getRemnantInspection: (url) =>
        url === "blob:p3" ? severeRemnantInspection : approvedInspection,
    });

    expect(summary.byIndex[0].status).toBe("untranslated");
    expect(summary.byIndex[0].label).toBe("ยังไม่แปล");
    expect(summary.byIndex[0].exportBlockingReasons).toContain("หน้า 1 ยังไม่มีคำแปล");

    expect(summary.byIndex[1].status).toBe("translated_uncleaned");
    expect(summary.byIndex[1].label).toBe("แปลแล้วแต่ยังไม่คลีน");

    expect(summary.byIndex[2].status).toBe("cleaned_pending_review");
    expect(summary.byIndex[2].label).toBe("คลีนแล้วรอตรวจ");
    expect(summary.byIndex[2].severeRemnantCount).toBe(1);
    expect(summary.byIndex[2].exportBlockingReasons).toContain(
      "หน้า 3 ยังมีข้อความต้นฉบับหลงเหลือระดับรุนแรง 1 จุด",
    );

    expect(summary.byIndex[3].status).toBe("ready");
    expect(summary.byIndex[3].label).toBe("พร้อมส่งออก");
    expect(summary.byIndex[3].exportBlockingReasons).toEqual([]);

    expect(summary.counts).toEqual({
      untranslated: 1,
      translated_uncleaned: 1,
      cleaned_pending_review: 1,
      ready: 1,
    });
  });

  it("blocks translated-mode export for untranslated pages and severe remnants with human-readable Thai reasons", () => {
    const pages: WorkspaceExportPage[] = Array.from({ length: 41 }, (_, i) => ({
      url: `blob:p${i + 1}`,
      name: `page-${i + 1}.png`,
      exportSource: "translated",
    }));
    const cleaningMap = new Map(pages.map((p) => [p.url, cleanResult(p.url)]));
    const bubblesMap = new Map<string, TranslatedBubble[]>();
    const targetIdentities = new Map<string, { targetId: string; policyVersion: string }>();
    const sourceRevisions = new Map<string, string>();
    const backgroundInspections = new Map<string, BackgroundInspectionResult>();

    for (let i = 0; i < pages.length; i += 1) {
      const url = pages[i].url;
      targetIdentities.set(url, { targetId: "th", policyVersion: LANGUAGE_POLICY_VERSION });
      sourceRevisions.set(url, "src-1");
      backgroundInspections.set(
        url,
        i === 4 ? severeRemnantInspection : approvedInspection,
      );
      if (i !== 40) {
        bubblesMap.set(url, [
          {
            box: [10, 10, 100, 100],
            t: "แปลแล้ว",
            original_text: "Translated",
            translationReview: withReviewIdentity(
              { status: "accepted", sourceText: "Translated", reviewedText: "แปลแล้ว" },
              "th",
              "src-1",
            ),
          },
        ]);
      }
    }

    const blocked = getUnconfirmedPages(
      pages,
      new Set(),
      cleaningMap,
      bubblesMap,
      undefined,
      undefined,
      {
        requireTranslationForTranslatedExport: true,
        targetIdentities,
        sourceRevisions,
        backgroundInspections,
      },
    );

    const page5 = blocked.find((p) => p.pageIndex === 4);
    const page41 = blocked.find((p) => p.pageIndex === 40);

    expect(page5?.severeRemnantCount).toBe(1);
    expect(page5?.humanReadableReasons).toContain(
      "หน้า 5 ยังมีข้อความต้นฉบับหลงเหลือระดับรุนแรง 1 จุด",
    );

    expect(page41?.hasNoTranslation).toBe(true);
    expect(page41?.humanReadableReasons).toContain("หน้า 41 ยังไม่มีคำแปล");

    render(
      <WorkspaceExportReviewModal
        unconfirmedReviewPages={blocked}
        pages={pages}
        cleaningResultsByPage={cleaningMap}
        onApproveExportPageInPlace={vi.fn()}
        onSubstituteExportPageWithOriginal={vi.fn()}
        onExcludeExportPage={vi.fn()}
        onNavigateToReviewPage={vi.fn()}
        onCancelReview={vi.fn()}
        onProceedWithHold={vi.fn()}
        onApproveAllPagesInPlace={vi.fn()}
        onProceedWithExport={vi.fn()}
      />,
    );

    expect(screen.getByTestId("export-no-translation-40")).toHaveTextContent(
      "หน้า 41 ยังไม่มีคำแปล",
    );
    expect(screen.getByTestId("export-severe-remnant-4")).toHaveTextContent(
      "ข้อความต้นฉบับหลงเหลือระดับรุนแรง 1 จุด",
    );
  });

  it("renders per-page readiness badges on PageFilmstrip and jumps to a pending page from BookReadinessSummaryModal", () => {
    const pages: WorkspaceExportPage[] = [
      { url: "blob:p1", name: "page-1.png" },
      { url: "blob:p2", name: "page-2.png" },
    ];
    const summary = computeBookReadinessSummary({
      pages,
      bubbleCache: new Map([["blob:p1", [{ box: [0, 0, 50, 50], t: "แปลแล้ว" }]]]),
      cleaningResultsByPage: new Map([["blob:p1", cleanResult("p1")]]),
      getRemnantInspection: () => approvedInspection,
    });
    const onOpenReadinessModal = vi.fn();
    const onJumpToPage = vi.fn();
    const onClose = vi.fn();

    render(
      <>
        <PageFilmstrip
          pages={pages}
          currentPage={0}
          onSelectPage={vi.fn()}
          onDeletePage={vi.fn()}
          onReorderPages={vi.fn()}
          onAddImages={vi.fn()}
          onClearAll={vi.fn()}
          isCollapsed={false}
          onToggleCollapse={vi.fn()}
          readinessSummary={summary}
          onOpenReadinessModal={onOpenReadinessModal}
        />
        <BookReadinessSummaryModal
          isOpen
          summary={summary}
          onClose={onClose}
          onJumpToPage={onJumpToPage}
        />
      </>,
    );

    expect(screen.getByTestId("page-readiness-badge-0")).toHaveAttribute(
      "data-readiness-status",
      "ready",
    );
    expect(screen.getByTestId("page-readiness-badge-1")).toHaveAttribute(
      "data-readiness-status",
      "untranslated",
    );

    fireEvent.click(screen.getByTestId("filmstrip-readiness-summary"));
    expect(onOpenReadinessModal).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("readiness-jump-page-1"));
    expect(onJumpToPage).toHaveBeenCalledWith(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("marks cleaned pages with missing remnant inspection as cleaned_pending_review instead of ready", () => {
    const pages: WorkspaceExportPage[] = [{ url: "blob:p1", name: "page-1.png", exportSource: "translated" }];
    const summary = computeBookReadinessSummary({
      pages,
      bubbleCache: new Map([["blob:p1", [{ box: [0, 0, 50, 50], t: "แปลแล้ว" }]]]),
      cleaningResultsByPage: new Map([["blob:p1", cleanResult("p1")]]),
      getRemnantInspection: () => undefined,
    });
    expect(summary.byIndex[0].status).toBe("cleaned_pending_review");
    expect(summary.byIndex[0].hasUnverifiedRemnantCheck).toBe(true);
    expect(summary.byIndex[0].exportBlockingReasons).toContain(
      "หน้า 1 ยังไม่ได้ตรวจยืนยันพื้นหลังหลังคลีน",
    );
  });
});
