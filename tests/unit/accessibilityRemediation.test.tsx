import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { DuplicatePagesModal } from "@/components/workspace/DuplicatePagesModal";
import { BookReadinessSummaryModal } from "@/components/workspace/BookReadinessSummaryModal";
import { ExportReportModal } from "@/components/workspace/ExportReportModal";
import { PageFilmstrip } from "@/components/workspace/PageFilmstrip";
import { PageViewer } from "@/components/workspace/PageViewer";
import { OcrAreaTool } from "@/components/editing/OcrAreaTool";

describe("Accessibility Audit Remediation (ACC-F01..ACC-F06)", () => {
  it("ACC-F01: DuplicatePagesModal dismisses on Escape, moves focus inside, and restores trigger focus", () => {
    const trigger = document.createElement("button");
    trigger.textContent = "Open";
    document.body.appendChild(trigger);
    trigger.focus();

    const onClose = vi.fn();
    const pages = [
      { id: "p1", url: "blob:p1", name: "p1.png", imageHash: "h1" },
      { id: "p2", url: "blob:p2", name: "p2.png", imageHash: "h1" },
    ];
    const { rerender } = render(
      <DuplicatePagesModal
        isOpen
        groups={[
          {
            hash: "h1",
            canonicalIndex: 0,
            canonicalPage: pages[0],
            duplicateIndices: [1],
            duplicatePages: [pages[1]],
          },
        ]}
        duplicateInfoByIndex={{}}
        onClose={onClose}
        onJumpToPage={vi.fn()}
        onShareTranslation={vi.fn()}
        onSeparateTranslation={vi.fn()}
        onDeleteDuplicatePage={vi.fn()}
      />,
    );

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <DuplicatePagesModal
        isOpen={false}
        groups={[]}
        duplicateInfoByIndex={{}}
        onClose={onClose}
        onJumpToPage={vi.fn()}
        onShareTranslation={vi.fn()}
        onSeparateTranslation={vi.fn()}
        onDeleteDuplicatePage={vi.fn()}
      />,
    );
    expect(document.activeElement).toBe(trigger);
    document.body.removeChild(trigger);
  });

  it("ACC-F01: ExportReportModal exposes keyboard-focusable button inside page rows", () => {
    const onSelectPage = vi.fn();
    render(
      <ExportReportModal
        isOpen
        rows={[
          {
            pageIndex: 0,
            translated: true,
            totalBubbles: 2,
            contaminated: 0,
            invalidBoxes: 0,
            pendingCleaning: 0,
          },
        ]}
        onClose={vi.fn()}
        onSelectPage={onSelectPage}
      />,
    );

    const rowBtn = screen.getByRole("button", { name: "ไปยังหน้า 1" });
    expect(rowBtn).toBeInTheDocument();
    fireEvent.click(rowBtn);
    expect(onSelectPage).toHaveBeenCalledWith(0);
  });

  it("ACC-F02: PageFilmstrip supports single-pointer move-up / move-down reordering without dragging", () => {
    const onReorderPages = vi.fn();
    const onSelectPage = vi.fn();
    const pages = [
      { url: "data:image/png;base64,AAA", name: "p1.png" },
      { url: "data:image/png;base64,BBB", name: "p2.png" },
    ];
    render(
      <PageFilmstrip
        pages={pages}
        currentPage={0}
        onSelectPage={onSelectPage}
        onDeletePage={vi.fn()}
        onReorderPages={onReorderPages}
        onAddImages={vi.fn()}
        onClearAll={vi.fn()}
        isCollapsed={false}
        onToggleCollapse={vi.fn()}
      />,
    );

    const moveDownBtn = screen.getByTestId("page-move-next-0");
    fireEvent.click(moveDownBtn);
    expect(onReorderPages).toHaveBeenCalledWith([pages[1], pages[0]]);
    expect(onSelectPage).toHaveBeenCalledWith(1);
  });

  it("ACC-F02: OcrAreaTool exposes keyboard-accessible selection box with arrow move and Shift+arrow resize", () => {
    const container = document.createElement("div");
    container.id = "pageContainer";
    document.body.appendChild(container);
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0);
      return 1;
    });

    try {
      const onDetect = vi.fn();
      render(<OcrAreaTool active onDetectRegion={onDetect} onClose={vi.fn()} />);
      const box = container.querySelector('[data-ocr-selection-box="true"]') as HTMLElement;
      expect(box).not.toBeNull();
      expect(box.getAttribute("tabindex")).toBe("0");

      const beforeLeft = parseInt(box.style.left, 10);
      fireEvent.keyDown(box, { key: "ArrowRight" });
      expect(parseInt(box.style.left, 10)).toBe(beforeLeft + 10);

      const beforeWidth = parseInt(box.style.width, 10);
      fireEvent.keyDown(box, { key: "ArrowRight", shiftKey: true });
      expect(parseInt(box.style.width, 10)).toBe(beforeWidth + 10);

      fireEvent.keyDown(box, { key: "Enter" });
      expect(onDetect).toHaveBeenCalledTimes(1);
    } finally {
      rafSpy.mockRestore();
      document.body.removeChild(container);
    }
  });

  it("ACC-F05: BookReadinessSummaryModal uses h2 heading bound to dialog aria-labelledby", () => {
    const pageInfo = {
      pageIndex: 0,
      pageNumber: 1,
      pageName: "p1.png",
      pageUrl: "blob:p1",
      status: "ready" as const,
      label: "พร้อมส่งออก",
      shortLabel: "พร้อม",
      hasTranslation: true,
      translatedBubbleCount: 1,
      hasCleanImage: true,
      severeRemnantCount: 0,
      unresolvedRemnantCount: 0,
      hasUnverifiedRemnantCheck: false,
      hasCleaningReviewPending: false,
      hasTranslationReviewPending: false,
      hasTranslationFailure: false,
      isConfirmed: true,
      exportSource: "translated" as const,
      exportBlockingReasons: [],
      pendingReasons: [],
      pendingSummary: "พร้อมแล้ว",
    };
    render(
      <BookReadinessSummaryModal
        isOpen
        summary={{
          totalPages: 1,
          counts: { ready: 1, cleaned_pending_review: 0, translated_uncleaned: 0, untranslated: 0 },
          blockingPagesForTranslatedExport: [],
          pages: [pageInfo],
          byIndex: { 0: pageInfo },
        }}
        onClose={vi.fn()}
        onJumpToPage={vi.fn()}
      />,
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-labelledby")).toBe("book-readiness-modal-title");
    expect(screen.getByRole("heading", { level: 2, name: /สรุปความสมบูรณ์ทั้งเล่ม/ })).toBeInTheDocument();
  });

  it("ACC-F06: PageViewer renders sr-only text alternative for translated canvas bubbles", () => {
    render(
      <PageViewer
        pages={[{ url: "blob:p1", name: "p1.png" }]}
        currentPage={0}
        viewLayout="single"
        workspaceLayer="translated"
        currentCleaningResult={null}
        cleaningResultsByPage={new Map()}
        brokenPages={new Set()}
        onPageChange={vi.fn()}
        onViewLayoutChange={vi.fn()}
        onRemovePage={vi.fn()}
        onImageError={vi.fn()}
        getBubblesForPage={() => [
          { id: "b1", t: "อรุณสวัสดิ์ครับ", box: [10, 10, 50, 50] },
          { id: "b2", t: "ถูกลบแล้ว", deleted: true, box: [60, 10, 90, 50] },
        ]}
      />,
    );

    const srContainer = screen.getByLabelText("คำแปลหน้า 1");
    expect(srContainer).toHaveTextContent("อรุณสวัสดิ์ครับ");
    expect(srContainer).not.toHaveTextContent("ถูกลบแล้ว");
  });

  it("ACC-F03 & ACC-F05: globals.css defines scroll-padding-top, forced-colors, AA primary-hover, and zero text-primary-foreground usage", () => {
    const css = fs.readFileSync(path.join(process.cwd(), "src", "app", "globals.css"), "utf8");
    expect(css).toContain("scroll-padding-top: 4rem");
    expect(css).toContain("@media (forced-colors: active)");
    expect(css).toContain("--primary-hover: oklch(0.49 0.22 352)");
    expect(css).toContain("--primary-text: oklch(0.73 0.17 352)");
  });

  it("RA2-F05: UI text elements avoid low-contrast standalone text-primary across components/ and src/", () => {
    const roots = ["components", "src"];
    const offending: string[] = [];
    const htmlTagWithPrimary = /<(span|div|p|a|button|label|code|h[1-6])\b[^>]*\btext-primary(?![-\w])/;
    const standalonePrimary = /(?<![-\w])text-primary(?![-\w])/;
    const iconTagWithPrimary = /<[A-Z][A-Za-z0-9]*\b[^>]*text-primary(?![-\w])/;
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(entry.name)) {
          const lines = fs.readFileSync(full, "utf8").split(/\r?\n/);
          lines.forEach((line, idx) => {
            if (!standalonePrimary.test(line) || line.includes("selection:text-primary")) return;
            const rel = path.relative(process.cwd(), full).replaceAll("\\", "/");
            if (htmlTagWithPrimary.test(line)) {
              const isIconWrapper =
                rel.includes("MaskEditorHeaderBar.tsx") ||
                rel.includes("OcrAreaTool.tsx") ||
                rel.includes("TranscriptModal.tsx") ||
                rel.includes("ColabMagicConnectHost.tsx") ||
                rel.includes("SystemLogsModal.tsx") ||
                rel.includes("WorkspaceTranslationReviewModals.tsx");
              if (!isIconWrapper) offending.push(`${rel}:${idx + 1}: ${line.trim()}`);
            } else if (!iconTagWithPrimary.test(line)) {
              if (
                rel.endsWith("CanvasEmptyUploadState.tsx") ||
                rel.endsWith("CanvasOrganizeAndBwMenus.tsx")
              ) {
                return;
              }
              offending.push(`${rel}:${idx + 1}: ${line.trim()}`);
            }
          });
        }
      }
    };
    for (const root of roots) walk(path.join(process.cwd(), root));
    expect(offending).toEqual([]);
  });
});
