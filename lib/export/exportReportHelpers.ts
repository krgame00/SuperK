import type { ExportReportRow } from "@/components/workspace/ExportReportModal";
import type { PageCleaningResult } from "@/hooks/useCleaning";
import { normalizePageExportSource, type PageExportSource } from "@/lib/export/pageSource";
import type { PageTargetIdentity } from "@/lib/translation/pageEligibility";
import type { OverlayTextStyle, TranslatedBubble } from "@/lib/translationOverlay";

export interface InspectedTranslatedPageSummary {
  pageIndex: number;
  total: number;
  contaminated: number;
  invalidBoxes: number;
}

export interface ExportReportPageLike {
  url: string;
  exportSource?: PageExportSource;
}

export interface BuildExportReportRowsParams {
  pages: ExportReportPageLike[];
  inspectedPages: InspectedTranslatedPageSummary[];
  cleaningResultsByPage: Map<string, PageCleaningResult>;
}

export function buildExportReportRowsData({
  pages,
  inspectedPages,
  cleaningResultsByPage,
}: BuildExportReportRowsParams): ExportReportRow[] {
  return pages.map((page, pageIndex) => {
    const source = normalizePageExportSource(page.exportSource);
    const info =
      source === "translated"
        ? inspectedPages.find((item) => item.pageIndex === pageIndex)
        : undefined;
    const cleaning = cleaningResultsByPage.get(page.url);
    return {
      pageIndex,
      exportSource: source,
      translated: Boolean(info),
      totalBubbles: info?.total ?? 0,
      contaminated: info?.contaminated ?? 0,
      invalidBoxes: info?.invalidBoxes ?? 0,
      pendingCleaning:
        source === "original"
          ? 0
          : cleaning?.regions.filter((region) => region.status === "needs_review").length ?? 0,
    };
  });
}

export interface ComputeExportInputSignatureParams {
  pageTarget: PageTargetIdentity | undefined;
  bubbles: TranslatedBubble[] | undefined;
  textStyle: OverlayTextStyle | undefined;
  remnantRevisionKey: string | undefined;
  pageSourceRevision: string | undefined;
  cleaningResult: PageCleaningResult | undefined;
}

export function computeExportInputSignature({
  pageTarget,
  bubbles,
  textStyle,
  remnantRevisionKey,
  pageSourceRevision,
  cleaningResult,
}: ComputeExportInputSignatureParams): string {
  return JSON.stringify([
    pageTarget,
    bubbles?.map((b) => [
      b.id,
      b.box,
      b.t ?? b.translated,
      b.deleted,
      b.hidden,
      b.rotation,
      b.isItalic ?? b.italic,
      b.layoutAdjustment,
      b.fontSizeMultiplier,
      b.targetFontSize,
      b.styleProfile?.bwContrastMode,
      b.styleProfile?.fill,
      b.styleProfile?.outline,
      b.styleProfile?.hasOutline,
      b.warp,
    ]),
    textStyle,
    remnantRevisionKey,
    pageSourceRevision,
    cleaningResult?.sourceFingerprint,
    cleaningResult?.cleanUrl,
  ]);
}
