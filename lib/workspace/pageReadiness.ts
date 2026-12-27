import type { PageCleaningResult } from "@/hooks/useCleaning";
import type { PageTranslationFailure } from "@/hooks/useTranslation";
import type { BackgroundInspectionResult } from "@/lib/cleaning/backgroundRemnantInspection";
import { normalizePageExportSource } from "@/lib/export/pageSource";
import {
  isPageCleaningUncertain,
  isPageTranslationUncertain,
} from "@/lib/export/reviewGate";
import type { WorkspaceExportPage } from "@/lib/export/types";
import type { TranslatedBubble } from "@/lib/translationOverlay";

export type PageReadinessStatus =
  | "untranslated"
  | "translated_uncleaned"
  | "cleaned_pending_review"
  | "ready";

export interface PageReadinessMeta {
  status: PageReadinessStatus;
  label: string;
  shortLabel: string;
  badgeClassName: string;
  dotClassName: string;
}

export const PAGE_READINESS_META: Record<PageReadinessStatus, PageReadinessMeta> = {
  untranslated: {
    status: "untranslated",
    label: "ยังไม่แปล",
    shortLabel: "ยังไม่แปล",
    badgeClassName: "bg-zinc-600/90 text-zinc-100",
    dotClassName: "bg-zinc-400",
  },
  translated_uncleaned: {
    status: "translated_uncleaned",
    label: "แปลแล้วแต่ยังไม่คลีน",
    shortLabel: "ยังไม่คลีน",
    badgeClassName: "bg-sky-600/95 text-white",
    dotClassName: "bg-sky-400",
  },
  cleaned_pending_review: {
    status: "cleaned_pending_review",
    label: "คลีนแล้วรอตรวจ",
    shortLabel: "รอตรวจ",
    badgeClassName: "bg-amber-500 text-black",
    dotClassName: "bg-amber-400",
  },
  ready: {
    status: "ready",
    label: "พร้อมส่งออก",
    shortLabel: "พร้อม",
    badgeClassName: "bg-emerald-600 text-white",
    dotClassName: "bg-emerald-400",
  },
};

export const PAGE_READINESS_ORDER: PageReadinessStatus[] = [
  "untranslated",
  "translated_uncleaned",
  "cleaned_pending_review",
  "ready",
];

export interface PageReadinessInfo {
  pageIndex: number;
  pageNumber: number;
  pageUrl: string;
  pageName: string;
  status: PageReadinessStatus;
  label: string;
  shortLabel: string;
  hasTranslation: boolean;
  translatedBubbleCount: number;
  hasCleanImage: boolean;
  severeRemnantCount: number;
  unresolvedRemnantCount: number;
  hasUnverifiedRemnantCheck: boolean;
  hasCleaningReviewPending: boolean;
  hasTranslationReviewPending: boolean;
  hasTranslationFailure: boolean;
  isConfirmed: boolean;
  exportSource: "translated" | "clean" | "original";
  exportBlockingReasons: string[];
  pendingReasons: string[];
  pendingSummary: string;
}

export interface BookReadinessSummary {
  totalPages: number;
  counts: Record<PageReadinessStatus, number>;
  pages: PageReadinessInfo[];
  byIndex: Record<number, PageReadinessInfo>;
  blockingPagesForTranslatedExport: PageReadinessInfo[];
}

export interface ComputeBookReadinessInput {
  pages: WorkspaceExportPage[];
  bubbleCache: ReadonlyMap<string, TranslatedBubble[]>;
  cleaningResultsByPage: Map<string, PageCleaningResult>;
  confirmedPages?: Set<string>;
  pageTranslationFailures?: Record<string, PageTranslationFailure>;
  getRemnantInspection?: (pageUrl: string) => BackgroundInspectionResult | undefined;
}

export function countActiveTranslatedBubbles(
  bubbles?: TranslatedBubble[] | null,
): number {
  if (!Array.isArray(bubbles)) return 0;
  let count = 0;
  for (const bubble of bubbles) {
    if (bubble.deleted) continue;
    const text = (
      bubble.t ||
      bubble.translated ||
      bubble.translated_text ||
      ""
    ).trim();
    if (text.length > 0) count += 1;
  }
  return count;
}

export function inspectRemnantSeverityCounts(
  inspection?: BackgroundInspectionResult,
): {
  severeCount: number;
  unresolvedCount: number;
  isUnverified: boolean;
} {
  if (!inspection) {
    return { severeCount: 0, unresolvedCount: 0, isUnverified: false };
  }
  let severeCount = 0;
  let unresolvedCount = 0;
  for (const candidate of inspection.candidates) {
    if (candidate.state === "human-confirmed-artwork") continue;
    unresolvedCount += 1;
    if (
      candidate.state === "suspected-remnant" ||
      candidate.state === "unchanged-candidate"
    ) {
      severeCount += 1;
    }
  }
  const isHumanConfirmedWhole =
    Boolean(inspection.revisionKey) &&
    inspection.humanImageInspection?.revisionKey === inspection.revisionKey;
  const isUnverified =
    inspection.status === "unverified" && !isHumanConfirmedWhole;
  if (inspection.truncated) {
    severeCount = Math.max(severeCount, 1);
    unresolvedCount = Math.max(unresolvedCount, 1);
  }
  return { severeCount, unresolvedCount, isUnverified };
}

export function computePageReadiness(
  page: WorkspaceExportPage,
  pageIndex: number,
  input: Omit<ComputeBookReadinessInput, "pages">,
): PageReadinessInfo {
  const pageNumber = pageIndex + 1;
  const bubbles = input.bubbleCache?.get(page.url);
  const cleaning = input.cleaningResultsByPage?.get(page.url);
  const inspection = input.getRemnantInspection?.(page.url);
  const isConfirmed = Boolean(input.confirmedPages?.has(page.url));
  const hasTranslationFailure = Boolean(input.pageTranslationFailures?.[page.url]);
  const exportSource = normalizePageExportSource(page.exportSource);

  const translatedBubbleCount = countActiveTranslatedBubbles(bubbles);
  const hasTranslation = translatedBubbleCount > 0;
  const hasCleanImage = Boolean(cleaning?.cleanUrl);
  const {
    severeCount: severeRemnantCount,
    unresolvedCount: unresolvedRemnantCount,
    isUnverified: rawUnverifiedRemnantCheck,
  } = inspectRemnantSeverityCounts(inspection);
  // Match reviewGate.ts: a cleaned image without remnant inspection evidence
  // is not yet verified ready for export.
  const hasUnverifiedRemnantCheck =
    rawUnverifiedRemnantCheck || (hasCleanImage && !inspection);
  const hasCleaningReviewPending =
    !isConfirmed && isPageCleaningUncertain(cleaning);
  const hasTranslationReviewPending =
    !isConfirmed && isPageTranslationUncertain(bubbles);

  let status: PageReadinessStatus;
  if (!hasTranslation) {
    status = "untranslated";
  } else if (!hasCleanImage) {
    status = "translated_uncleaned";
  } else if (
    severeRemnantCount > 0 ||
    unresolvedRemnantCount > 0 ||
    hasUnverifiedRemnantCheck ||
    hasCleaningReviewPending ||
    hasTranslationReviewPending ||
    hasTranslationFailure
  ) {
    status = "cleaned_pending_review";
  } else {
    status = "ready";
  }

  const pendingReasons: string[] = [];
  if (!hasTranslation) {
    pendingReasons.push(`หน้า ${pageNumber} ยังไม่มีคำแปล`);
  }
  if (hasTranslationFailure) {
    pendingReasons.push(`หน้า ${pageNumber} แปลไม่สำเร็จ`);
  }
  if (hasTranslation && !hasCleanImage) {
    pendingReasons.push(`หน้า ${pageNumber} ยังไม่ได้คลีนภาพ`);
  }
  if (severeRemnantCount > 0) {
    pendingReasons.push(
      `หน้า ${pageNumber} ยังมีข้อความต้นฉบับหลงเหลือระดับรุนแรง ${severeRemnantCount} จุด`,
    );
  } else if (unresolvedRemnantCount > 0) {
    pendingReasons.push(
      `หน้า ${pageNumber} มีจุดข้อความต้นฉบับรอตรวจสอบ ${unresolvedRemnantCount} จุด`,
    );
  }
  if (hasUnverifiedRemnantCheck) {
    pendingReasons.push(`หน้า ${pageNumber} ยังไม่ได้ตรวจยืนยันพื้นหลังหลังคลีน`);
  }
  if (hasCleaningReviewPending) {
    pendingReasons.push(`หน้า ${pageNumber} มีจุดคลีนที่ควรตรวจสอบ`);
  }
  if (hasTranslationReviewPending) {
    pendingReasons.push(`หน้า ${pageNumber} มีคำแปลที่ควรตรวจสอบ`);
  }

  const exportBlockingReasons: string[] = [];
  if (exportSource === "translated" && !page.exportExcluded) {
    if (!hasTranslation) {
      exportBlockingReasons.push(`หน้า ${pageNumber} ยังไม่มีคำแปล`);
    }
    if (severeRemnantCount > 0) {
      exportBlockingReasons.push(
        `หน้า ${pageNumber} ยังมีข้อความต้นฉบับหลงเหลือระดับรุนแรง ${severeRemnantCount} จุด`,
      );
    }
    if (hasTranslation && !hasCleanImage) {
      exportBlockingReasons.push(`หน้า ${pageNumber} ยังไม่ได้คลีนภาพ`);
    }
    if (hasUnverifiedRemnantCheck) {
      exportBlockingReasons.push(`หน้า ${pageNumber} ยังไม่ได้ตรวจยืนยันพื้นหลังหลังคลีน`);
    }
    if (hasTranslationFailure) {
      exportBlockingReasons.push(`หน้า ${pageNumber} แปลไม่สำเร็จ`);
    }
  }

  const meta = PAGE_READINESS_META[status];
  const pendingSummary =
    pendingReasons.length > 0
      ? pendingReasons.join(" · ")
      : `หน้า ${pageNumber} พร้อมส่งออก`;

  return {
    pageIndex,
    pageNumber,
    pageUrl: page.url,
    pageName: page.name || `หน้า ${pageNumber}`,
    status,
    label: meta.label,
    shortLabel: meta.shortLabel,
    hasTranslation,
    translatedBubbleCount,
    hasCleanImage,
    severeRemnantCount,
    unresolvedRemnantCount,
    hasUnverifiedRemnantCheck,
    hasCleaningReviewPending,
    hasTranslationReviewPending,
    hasTranslationFailure,
    isConfirmed,
    exportSource,
    exportBlockingReasons,
    pendingReasons,
    pendingSummary,
  };
}

export function computeBookReadinessSummary(
  input: ComputeBookReadinessInput,
): BookReadinessSummary {
  const counts: Record<PageReadinessStatus, number> = {
    untranslated: 0,
    translated_uncleaned: 0,
    cleaned_pending_review: 0,
    ready: 0,
  };
  const pages: PageReadinessInfo[] = [];
  const byIndex: Record<number, PageReadinessInfo> = {};
  const blockingPagesForTranslatedExport: PageReadinessInfo[] = [];

  for (let i = 0; i < input.pages.length; i += 1) {
    const info = computePageReadiness(input.pages[i], i, input);
    pages.push(info);
    byIndex[i] = info;
    counts[info.status] += 1;
    if (info.exportBlockingReasons.length > 0) {
      blockingPagesForTranslatedExport.push(info);
    }
  }

  return {
    totalPages: input.pages.length,
    counts,
    pages,
    byIndex,
    blockingPagesForTranslatedExport,
  };
}
