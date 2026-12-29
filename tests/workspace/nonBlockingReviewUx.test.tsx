import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RemnantReviewPanel } from "@/components/cleaning/RemnantReviewPanel";
import { PageFilmstrip } from "@/components/workspace/PageFilmstrip";
import { HeaderSaveStatus } from "@/components/workspace/header/HeaderSaveStatus";
import { useTranslationSessionPersistence } from "@/hooks/useTranslationSessionPersistence";
import type { BackgroundInspectionResult, RemnantCandidate } from "@/lib/cleaning/backgroundRemnantInspection";
import type { CleaningRegion } from "@/lib/cleaning/types";
import { LRUMap } from "@/lib/lruMap";
import type { TranslatedBubble } from "@/lib/translationOverlay";

vi.mock("@/lib/projectStore", () => ({
  saveProjectSession: vi.fn().mockResolvedValue(undefined),
  loadProjectSession: vi.fn().mockResolvedValue(null),
  clearProjectSession: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/storage/projectBackupClient", () => ({
  pushRollingProjectBackup: vi.fn().mockResolvedValue(false),
  getLastAutoBackupSkipReason: vi.fn().mockReturnValue(null),
  getLastAutoBackupKind: vi.fn().mockReturnValue(null),
}));

const mockRegion: CleaningRegion = {
  id: "reg-1",
  rect: { x: 10, y: 10, width: 40, height: 20 },
  route: "flat",
  confidence: 0.9,
  status: "ready",
  residualScore: 0,
  damageScore: 0,
  pageRole: "comic",
  textRole: "dialogue",
  eligibilityConfidence: 0.8,
  automaticAction: "clean",
  protectionReasons: [],
};

const makeCandidate = (overrides: Partial<RemnantCandidate>): RemnantCandidate => ({
  id: "cand-1",
  state: "suspected-remnant",
  detail: "full-glyph",
  rect: { x: 20, y: 24, width: 30, height: 14 },
  box: [10, 10, 40, 40],
  confidence: 0.92,
  evidence: {
    removalRegionIds: ["reg-1"],
    textEvidenceIds: [],
    originalInkPixels: 180,
    survivingInkPixels: 150,
    meanLumaOriginal: 35,
    meanLumaClean: 40,
  },
  ...overrides,
});

const makeInspection = (candidates: RemnantCandidate[]): BackgroundInspectionResult => ({
  status: "inspected",
  revisionKey: "rk-1",
  revisions: { sourceRevision: "src", backgroundRevision: "bg", removalRevision: "rm" },
  candidates,
  inspectedAreas: 1,
});

describe("Non-blocking QA panel, filmstrip delete zone, and read-only page flip status (Item 3)", () => {
  it("groups findings by severity first, collapses pixel details by default, and auto-collapses when switching pages", () => {
    const moderate = makeCandidate({ id: "mod-1", state: "uncertain", detail: "partial-glyph", confidence: 0.3 });
    const severe = makeCandidate({ id: "sev-1", state: "suspected-remnant", detail: "full-glyph", confidence: 0.95 });

    const { rerender } = render(
      <RemnantReviewPanel
        sourceUrl="blob:page-1"
        cleanUrl="blob:clean-1"
        inspection={makeInspection([moderate, severe])}
        regions={[mockRegion]}
      />,
    );

    // Human-readable severity summary is visible
    const summary = screen.getByTestId("remnant-severity-summary");
    expect(summary).toHaveTextContent("รุนแรงต้องแก้ 1 จุด");
    expect(summary).toHaveTextContent("ควรตรวจสอบ 1 จุด");

    // Severe finding is ordered before moderate finding
    const cards = screen.getAllByTestId(/^remnant-candidate-(sev|mod)-/);
    expect(cards[0]).toHaveAttribute("data-testid", "remnant-candidate-sev-1");
    expect(cards[1]).toHaveAttribute("data-testid", "remnant-candidate-mod-1");

    // Technical pixel coordinates are collapsed inside <details> by default
    const techDetails = screen.getByTestId("remnant-tech-details-sev-1");
    expect(techDetails.tagName).toBe("DETAILS");
    expect(techDetails).not.toHaveAttribute("open");

    // Switching pages auto-collapses the panel so it does not cover the newly selected page
    rerender(
      <RemnantReviewPanel
        sourceUrl="blob:page-2"
        cleanUrl="blob:clean-2"
        inspection={makeInspection([severe])}
        regions={[mockRegion]}
      />,
    );
    expect(screen.getByRole("button", { name: "ขยายพาเนล" })).toBeInTheDocument();
  });

  it("places the filmstrip delete button outside the thumbnail click/drag button", () => {
    const onSelectPage = vi.fn();
    const onDeletePage = vi.fn();

    render(
      <PageFilmstrip
        pages={[
          { url: "blob:p1", name: "page-1.png" },
          { url: "blob:p2", name: "page-2.png" },
        ]}
        currentPage={0}
        onSelectPage={onSelectPage}
        onDeletePage={onDeletePage}
        onReorderPages={vi.fn()}
        onAddImages={vi.fn()}
        onClearAll={vi.fn()}
        isCollapsed={false}
        onToggleCollapse={vi.fn()}
      />,
    );

    const thumbBtn = screen.getByRole("button", { name: /หน้า 1 จาก 2/ });
    const deleteBtn = screen.getByTestId("page-delete-btn-0");

    // Delete button must not be nested inside the thumbnail click/drag button or use overlapping absolute positioning
    expect(thumbBtn.contains(deleteBtn)).toBe(false);
    expect(deleteBtn.className).not.toContain("absolute");

    fireEvent.click(deleteBtn);
    expect(onDeletePage).toHaveBeenCalledWith(0);
    expect(onSelectPage).not.toHaveBeenCalled();
  });

  it("does not show saving status on read-only page flips and labels position-only saves clearly", async () => {
    vi.useFakeTimers();
    const pages = ["blob:p1", "blob:p2"];
    const pagesRef = { current: pages };
    const currentPageRef = { current: 0 };
    const activePageRef = { current: "blob:p1" };
    const bubbleCacheRef = { current: new Map<string, TranslatedBubble[]>() };
    const pageTargetCacheRef = { current: new Map() };
    const translatedImageCacheRef = { current: new LRUMap<string, string>(8) };
    const pageRevisionsRef = { current: new Map<string, number>() };
    const completedPagesRef = { current: new Set<string>() };
    const emptyBubbles: TranslatedBubble[] = [];
    const setActiveBubbles = vi.fn();
    const setCacheRevision = vi.fn();
    const setTranslatedImages = vi.fn();
    const getPageSourceRevision = () => "src";
    const getPageTargetLanguage = () => "Thai";
    const markPageDirty = vi.fn();

    const { result, rerender } = renderHook(
      ({ currentPage }: { currentPage: number }) => {
        currentPageRef.current = currentPage;
        return useTranslationSessionPersistence({
          pages,
          pagesRef,
          currentPage,
          currentPageRef,
          activeBubbles: emptyBubbles,
          setActiveBubbles,
          cacheRevision: 0,
          setCacheRevision,
          activePageRef,
          bubbleCacheRef,
          pageTargetCacheRef,
          translatedImageCacheRef,
          setTranslatedImages,
          pageRevisionsRef,
          completedPagesRef,
          getPageSourceRevision,
          getPageTargetLanguage,
          markPageDirty,
        });
      },
      { initialProps: { currentPage: 0 } },
    );

    // Finish initial session save
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });
    expect(result.current.saveStatus).toBe("saved");

    // Flip to page 1 (read-only navigation) — must NOT enter "saving" status
    rerender({ currentPage: 1 });
    expect(result.current.saveStatus).not.toBe("saving");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });
    expect(result.current.saveStatus).toBe("position_saved");

    render(
      <HeaderSaveStatus
        pages={[{ url: "blob:p1", name: "p1" }]}
        saveStatus="position_saved"
        saveError={null}
        onRetrySaveSession={vi.fn()}
      />,
    );
    expect(screen.getByTestId("save-status-position-only")).toHaveTextContent(
      "จำตำแหน่งหน้าแล้ว",
    );

    vi.useRealTimers();
  });
});
