import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TextBlocksPanel } from "@/components/editing/TextBlocksPanel";
import type { TranslatedBubble } from "@/lib/translationOverlay";

const sampleBubbles: TranslatedBubble[] = [
  {
    original_text: "こんにちは",
    t: "สวัสดี",
    box: [0, 0, 100, 100],
  },
  {
    original_text: "削除済み",
    t: "ถูกลบแล้ว",
    deleted: true,
    box: [0, 110, 100, 180],
  },
  {
    original_text: "ありがとう",
    t: "ขอบคุณนะ",
    box: [0, 200, 100, 280],
  },
];

describe("TextBlocksPanel", () => {
  it("shows collapsed floating pill with active bubble count (excluding deleted)", () => {
    const onOpenChange = vi.fn();
    render(
      <TextBlocksPanel
        activePageUrl="blob:page-1"
        activePageIndex={0}
        bubbles={sampleBubbles}
        isOpen={false}
        onOpenChange={onOpenChange}
        onApplyUpdates={vi.fn()}
        toolbarPosition="top"
        isToolbarCollapsed={false}
        isThumbnailsCollapsed={false}
        isFocusMode={false}
      />,
    );

    const trigger = screen.getByTestId("open-text-blocks-panel-btn");
    expect(trigger).toHaveTextContent("ข้อความ");
    expect(trigger).toHaveTextContent("2");

    fireEvent.click(trigger);
    expect(onOpenChange).toHaveBeenCalledWith(true);
  });

  it("renders numbered cards, filters by query, and commits edits using original bubble index", () => {
    const onApplyUpdates = vi.fn();
    render(
      <TextBlocksPanel
        activePageUrl="blob:page-1"
        activePageIndex={0}
        bubbles={sampleBubbles}
        isOpen={true}
        onOpenChange={vi.fn()}
        onApplyUpdates={onApplyUpdates}
        toolbarPosition="top"
        isToolbarCollapsed={false}
        isThumbnailsCollapsed={false}
        isFocusMode={false}
      />,
    );

    expect(screen.getByTestId("text-block-card-1")).toBeInTheDocument();
    expect(screen.getByTestId("text-block-card-2")).toBeInTheDocument();
    expect(screen.queryByText("ถูกลบแล้ว")).not.toBeInTheDocument();

    // Edit second visible card (which is originalIndex 2 because index 1 is deleted)
    const secondTextarea = screen.getByLabelText("คำแปลกล่องที่ 2");
    fireEvent.change(secondTextarea, { target: { value: "ขอบคุณมากครับ" } });
    fireEvent.blur(secondTextarea);

    expect(onApplyUpdates).toHaveBeenCalledTimes(1);
    const updatesMap = onApplyUpdates.mock.calls[0][0] as Map<string, Map<number, string>>;
    expect(updatesMap.get("blob:page-1")?.get(2)).toBe("ขอบคุณมากครับ");

    // Search filters down to #1
    const searchInput = screen.getByLabelText("ค้นหาข้อความในหน้านี้");
    fireEvent.change(searchInput, { target: { value: "こんにちは" } });
    expect(screen.getByTestId("text-block-card-1")).toBeInTheDocument();
    expect(screen.queryByTestId("text-block-card-2")).not.toBeInTheDocument();
  });

  it("toggles original text visibility", () => {
    render(
      <TextBlocksPanel
        activePageUrl="blob:page-1"
        activePageIndex={0}
        bubbles={sampleBubbles}
        isOpen={true}
        onOpenChange={vi.fn()}
        onApplyUpdates={vi.fn()}
        toolbarPosition="top"
        isToolbarCollapsed={false}
        isThumbnailsCollapsed={false}
        isFocusMode={false}
      />,
    );

    expect(screen.getByText("こんにちは")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "ซ่อนข้อความต้นฉบับ" }));
    expect(screen.queryByText("こんにちは")).not.toBeInTheDocument();
  });

  it("guards scrollIntoView to multi-page scroll containers only", () => {
    const singlePage = document.createElement("div");
    singlePage.id = "pageContainer";
    const singleBubble = document.createElement("div");
    singleBubble.className = "translation-bubble-wrapper";
    const singleScroll = vi.fn();
    singleBubble.scrollIntoView = singleScroll;
    singlePage.appendChild(singleBubble);
    document.body.appendChild(singlePage);

    const { unmount } = render(
      <TextBlocksPanel
        activePageUrl="blob:page-1"
        activePageIndex={0}
        bubbles={sampleBubbles}
        isOpen={true}
        onOpenChange={vi.fn()}
        onApplyUpdates={vi.fn()}
        toolbarPosition="top"
        isToolbarCollapsed={false}
        isThumbnailsCollapsed={false}
        isFocusMode={false}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "ชี้ตำแหน่งกล่อง #1 บนภาพ" }));
    expect(singleScroll).not.toHaveBeenCalled();
    unmount();
    singlePage.remove();

    const scrollPage = document.createElement("div");
    scrollPage.id = "spage-0";
    const scrollBubble = document.createElement("div");
    scrollBubble.className = "translation-bubble-wrapper";
    const multiScroll = vi.fn();
    scrollBubble.scrollIntoView = multiScroll;
    scrollPage.appendChild(scrollBubble);
    document.body.appendChild(scrollPage);

    render(
      <TextBlocksPanel
        activePageUrl="blob:page-1"
        activePageIndex={0}
        bubbles={sampleBubbles}
        isOpen={true}
        onOpenChange={vi.fn()}
        onApplyUpdates={vi.fn()}
        toolbarPosition="top"
        isToolbarCollapsed={false}
        isThumbnailsCollapsed={false}
        isFocusMode={false}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "ชี้ตำแหน่งกล่อง #1 บนภาพ" }));
    expect(multiScroll).toHaveBeenCalledTimes(1);
    scrollPage.remove();
  });
});
