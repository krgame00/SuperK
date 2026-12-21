import { render, screen, fireEvent, act } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PageViewer } from "@/components/workspace/PageViewer";

describe("PageViewer navigation", () => {
  const pages = [
    { url: "page1.jpg", name: "Page 1" },
    { url: "page2.jpg", name: "Page 2" },
    { url: "page3.jpg", name: "Page 3" },
  ];

  it("calls onPageChange with prev + 1 when clicking the Next Page (Right Arrow) button", () => {
    const onPageChange = vi.fn();
    render(
      <PageViewer
        pages={pages}
        currentPage={0}
        viewLayout="single"
        workspaceLayer="original"
        currentCleaningResult={null}
        cleaningResultsByPage={new Map()}
        brokenPages={new Set()}
        onPageChange={onPageChange}
        onViewLayoutChange={vi.fn()}
        onRemovePage={vi.fn()}
        onImageError={vi.fn()}
      />
    );

    const nextBtn = screen.getByTitle("Next Page (Right Arrow)");
    fireEvent.click(nextBtn);

    expect(onPageChange).toHaveBeenCalledTimes(1);
    const updater = onPageChange.mock.calls[0][0];
    expect(typeof updater).toBe("function");
    expect(updater(0)).toBe(1);
  });

  it("safely docks the Next Page button on 2xl and hides on smaller viewports when hasInspectorOpen is true", () => {
    render(
      <PageViewer
        pages={pages}
        currentPage={0}
        viewLayout="single"
        workspaceLayer="original"
        currentCleaningResult={null}
        cleaningResultsByPage={new Map()}
        brokenPages={new Set()}
        onPageChange={vi.fn()}
        onViewLayoutChange={vi.fn()}
        onRemovePage={vi.fn()}
        onImageError={vi.fn()}
        hasInspectorOpen={true}
      />
    );

    const nextBtn = screen.getByTitle("Next Page (Right Arrow)");
    expect(nextBtn).toHaveClass("hidden");
    expect(nextBtn).toHaveClass("2xl:right-[22rem]");
  });

  it("calls onPageChange with prev - 1 when clicking the Previous Page (Left Arrow) button", () => {
    const onPageChange = vi.fn();
    render(
      <PageViewer
        pages={pages}
        currentPage={1}
        viewLayout="single"
        workspaceLayer="original"
        currentCleaningResult={null}
        cleaningResultsByPage={new Map()}
        brokenPages={new Set()}
        onPageChange={onPageChange}
        onViewLayoutChange={vi.fn()}
        onRemovePage={vi.fn()}
        onImageError={vi.fn()}
      />
    );

    const prevBtn = screen.getByTitle("Previous Page (Left Arrow)");
    expect(prevBtn).toHaveClass("lg:left-20");
    fireEvent.click(prevBtn);

    expect(onPageChange).toHaveBeenCalledTimes(1);
    const updater = onPageChange.mock.calls[0][0];
    expect(typeof updater).toBe("function");
    expect(updater(1)).toBe(0);
  });

  it("renders a compact page badge pinned to the top-left corner", () => {
    render(
      <PageViewer
        pages={pages}
        currentPage={1}
        viewLayout="single"
        workspaceLayer="original"
        currentCleaningResult={null}
        cleaningResultsByPage={new Map()}
        brokenPages={new Set()}
        onPageChange={vi.fn()}
        onViewLayoutChange={vi.fn()}
        onRemovePage={vi.fn()}
        onImageError={vi.fn()}
      />
    );

    const badge = screen.getByText("2 / 3");
    expect(badge).toHaveClass("top-2", "left-2", "text-[10px]");
    expect(badge).toHaveAttribute("aria-live", "polite");
  });

  it("shifts the Next Page button when remnantPanel is open on the right without inspector", () => {
    render(
      <PageViewer
        pages={pages}
        currentPage={0}
        viewLayout="single"
        workspaceLayer="original"
        currentCleaningResult={null}
        cleaningResultsByPage={new Map()}
        brokenPages={new Set()}
        onPageChange={vi.fn()}
        onViewLayoutChange={vi.fn()}
        onRemovePage={vi.fn()}
        onImageError={vi.fn()}
        hasInspectorOpen={false}
      />
    );

    act(() => {
      window.dispatchEvent(
        new CustomEvent("superk:remnant-state", {
          detail: { open: true, side: "right" },
        })
      );
    });

    const nextBtn = screen.getByTitle("Next Page (Right Arrow)");
    expect(nextBtn).toHaveClass("2xl:right-[28rem]");
  });

  it("shifts the Previous Page button when remnantPanel is open on the left", () => {
    render(
      <PageViewer
        pages={pages}
        currentPage={1}
        viewLayout="single"
        workspaceLayer="original"
        currentCleaningResult={null}
        cleaningResultsByPage={new Map()}
        brokenPages={new Set()}
        onPageChange={vi.fn()}
        onViewLayoutChange={vi.fn()}
        onRemovePage={vi.fn()}
        onImageError={vi.fn()}
      />
    );

    act(() => {
      window.dispatchEvent(
        new CustomEvent("superk:remnant-state", {
          detail: { open: true, side: "left" },
        })
      );
    });

    const prevBtn = screen.getByTitle("Previous Page (Left Arrow)");
    expect(prevBtn).toHaveClass("2xl:left-[28rem]");
  });

  it("ignores floating dock offsets when hasDockedRightPane is true", () => {
    const { container } = render(
      <PageViewer
        pages={pages}
        currentPage={0}
        viewLayout="single"
        workspaceLayer="original"
        currentCleaningResult={null}
        cleaningResultsByPage={new Map()}
        brokenPages={new Set()}
        onPageChange={vi.fn()}
        onViewLayoutChange={vi.fn()}
        onRemovePage={vi.fn()}
        onImageError={vi.fn()}
        hasInspectorOpen={true}
        hasDockedRightPane={true}
      />,
    );

    act(() => {
      window.dispatchEvent(
        new CustomEvent("superk:remnant-state", {
          detail: { open: true, side: "right" },
        }),
      );
    });

    const root = container.querySelector("[data-remnant-dock-reserve]");
    expect(root).toHaveAttribute("data-remnant-dock-reserve", "none");
    expect(root).not.toHaveClass("lg:pr-[356px]");

    const nextBtn = screen.getByTitle("Next Page (Right Arrow)");
    expect(nextBtn).toHaveClass("right-3", "sm:right-6");
    expect(nextBtn).not.toHaveClass("lg:right-[22.5rem]");
    expect(nextBtn).not.toHaveClass("2xl:right-[28rem]");
    expect(nextBtn).not.toHaveClass("2xl:right-[22rem]");
  });
});
