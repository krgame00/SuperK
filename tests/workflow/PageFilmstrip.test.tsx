import { createEvent, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import * as thumbnailModule from "@/lib/thumbnail";
import { PageFilmstrip } from "@/components/workspace/PageFilmstrip";

describe("PageFilmstrip", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  test("constrains the thumbnail scroller to the viewport", () => {
    render(
      <PageFilmstrip
        pages={Array.from({ length: 20 }, (_, index) => ({
          url: `/page-${index + 1}.png`,
          name: `Page ${index + 1}`,
        }))}
        currentPage={0}
        onSelectPage={vi.fn()}
        onDeletePage={vi.fn()}
        onReorderPages={vi.fn()}
        onAddImages={vi.fn()}
        onClearAll={vi.fn()}
        isCollapsed={false}
        onToggleCollapse={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("region", { name: "รายการหน้ามังงะและเครื่องมือจัดการหน้า" }),
    ).toHaveClass("min-w-0");
    expect(document.querySelector("#page-filmstrip")).toHaveClass(
      "w-full",
      "max-w-full",
      "min-w-0",
      "overflow-x-auto",
    );
    const toggle = screen.getByRole("button", { name: "ซ่อนแถบหน้าตัวอย่าง" });
    expect(toggle.className).not.toContain("absolute");
    expect(toggle.className).not.toContain("-top-7");
  });

  test("uses a vertical mouse wheel to move the horizontal filmstrip", () => {
    render(
      <PageFilmstrip
        pages={Array.from({ length: 20 }, (_, index) => ({
          url: `/page-${index + 1}.png`,
          name: `Page ${index + 1}`,
        }))}
        currentPage={0}
        onSelectPage={vi.fn()}
        onDeletePage={vi.fn()}
        onReorderPages={vi.fn()}
        onAddImages={vi.fn()}
        onClearAll={vi.fn()}
        isCollapsed={false}
        onToggleCollapse={vi.fn()}
      />,
    );

    const filmstrip = document.querySelector<HTMLDivElement>("#page-filmstrip");
    expect(filmstrip).not.toBeNull();
    Object.defineProperties(filmstrip!, {
      clientWidth: { configurable: true, value: 320 },
      scrollWidth: { configurable: true, value: 1200 },
    });

    fireEvent.wheel(filmstrip!, { deltaY: 120 });

    expect(filmstrip!.scrollLeft).toBe(120);
  });

  test("renders as a collapsible vertical left rail with native vertical scrolling and clientY drag reorder", () => {
    const onReorderPages = vi.fn();
    const onSelectPage = vi.fn();
    const pages = [
      { url: "/page-1.png", name: "Page 1" },
      { url: "/page-2.png", name: "Page 2" },
      { url: "/page-3.png", name: "Page 3" },
    ];

    const { rerender } = render(
      <PageFilmstrip
        layout="left-rail"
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

    const nav = screen.getByRole("region", {
      name: "รายการหน้ามังงะและเครื่องมือจัดการหน้า",
    });
    expect(nav).toHaveClass("w-[104px]", "border-r", "h-full");

    const scroller = document.querySelector<HTMLDivElement>("#page-filmstrip");
    expect(scroller).toHaveClass("flex-col", "overflow-y-auto");

    // Vertical layout must not hijack vertical wheel events into horizontal scrollLeft
    Object.defineProperties(scroller!, {
      clientWidth: { configurable: true, value: 104 },
      scrollWidth: { configurable: true, value: 400 },
    });
    fireEvent.wheel(scroller!, { deltaY: 120 });
    expect(scroller!.scrollLeft).toBe(0);

    // Drag page 1 onto the bottom half of page 2 using clientY
    const page1Btn = screen.getByRole("button", { name: /หน้า 1 จาก 3/ });
    const page2Btn = screen.getByRole("button", { name: /หน้า 2 จาก 3/ });
    page2Btn.getBoundingClientRect = () =>
      ({
        top: 100,
        bottom: 200,
        left: 0,
        right: 90,
        width: 90,
        height: 100,
        x: 0,
        y: 100,
        toJSON: () => ({}),
      }) as DOMRect;

    fireEvent.dragStart(page1Btn, { dataTransfer: { effectAllowed: "" } });
    const dragOverEvent = createEvent.dragOver(page2Btn);
    Object.defineProperty(dragOverEvent, "clientY", { value: 180 });
    Object.defineProperty(dragOverEvent, "clientX", { value: 10 });
    fireEvent(page2Btn, dragOverEvent);
    fireEvent.drop(page2Btn);

    expect(onReorderPages).toHaveBeenCalledWith([pages[1], pages[0], pages[2]]);
    expect(onSelectPage).toHaveBeenCalledWith(1);

    // Collapsed left rail shrinks to w-10 and Focus Mode collapses to w-0
    rerender(
      <PageFilmstrip
        layout="left-rail"
        pages={pages}
        currentPage={0}
        onSelectPage={onSelectPage}
        onDeletePage={vi.fn()}
        onReorderPages={onReorderPages}
        onAddImages={vi.fn()}
        onClearAll={vi.fn()}
        isCollapsed={true}
        onToggleCollapse={vi.fn()}
      />,
    );
    expect(nav).toHaveClass("w-10");

    rerender(
      <PageFilmstrip
        layout="left-rail"
        pages={pages}
        currentPage={0}
        onSelectPage={onSelectPage}
        onDeletePage={vi.fn()}
        onReorderPages={onReorderPages}
        onAddImages={vi.fn()}
        onClearAll={vi.fn()}
        isCollapsed={false}
        onToggleCollapse={vi.fn()}
        isFocusMode={true}
      />,
    );
    expect(nav).toHaveClass("w-0", "opacity-0", "pointer-events-none");
  });

  test("responsive layout docks left on lg+ with a single file upload input", () => {
    render(
      <PageFilmstrip
        layout="responsive"
        pages={[
          { url: "/page-1.png", name: "Page 1" },
          { url: "/page-2.png", name: "Page 2" },
        ]}
        currentPage={0}
        onSelectPage={vi.fn()}
        onDeletePage={vi.fn()}
        onReorderPages={vi.fn()}
        onAddImages={vi.fn()}
        onClearAll={vi.fn()}
        isCollapsed={false}
        onToggleCollapse={vi.fn()}
      />,
    );

    const nav = screen.getByRole("region", {
      name: "รายการหน้ามังงะและเครื่องมือจัดการหน้า",
    });
    expect(nav).toHaveClass("lg:static", "lg:w-[104px]", "lg:border-r");
    expect(document.querySelector("#page-filmstrip")).toHaveClass(
      "lg:flex-col",
      "lg:overflow-y-auto",
    );
    expect(
      document.querySelectorAll('input[aria-label="เลือกไฟล์มังงะเพื่อเพิ่ม"]'),
    ).toHaveLength(1);
  });

  test("virtualizes 150 pages in horizontal mode and generates thumbnails only for the visible window", async () => {
    const thumbSpy = vi
      .spyOn(thumbnailModule, "generateThumbnail")
      .mockImplementation(async (url) => `thumb:${url}`);

    const pages = Array.from({ length: 150 }, (_, index) => ({
      url: `blob:horizontal-${index + 1}`,
      name: `Page ${index + 1}`,
    }));

    render(
      <PageFilmstrip
        layout="bottom"
        pages={pages}
        currentPage={0}
        onSelectPage={vi.fn()}
        onDeletePage={vi.fn()}
        onReorderPages={vi.fn()}
        onAddImages={vi.fn()}
        onClearAll={vi.fn()}
        isCollapsed={false}
        onToggleCollapse={vi.fn()}
      />,
    );

    const renderedButtons = document.querySelectorAll("button[data-page-index]");
    expect(renderedButtons.length).toBeGreaterThan(0);
    expect(renderedButtons.length).toBeLessThan(40);

    const track = screen.getByTestId("filmstrip-virtual-track");
    expect(parseFloat(track.style.width)).toBeGreaterThan(9000);

    await waitFor(() => {
      expect(thumbSpy).toHaveBeenCalled();
    });
    expect(thumbSpy.mock.calls.length).toBeLessThan(40);
  });

  test("virtualizes 150 pages in left-rail mode, scrolls to page 121 on jump, and mounts zero items when collapsed", async () => {
    const thumbSpy = vi
      .spyOn(thumbnailModule, "generateThumbnail")
      .mockImplementation(async (url) => `thumb:${url}`);

    const pages = Array.from({ length: 150 }, (_, index) => ({
      url: `blob:vertical-${index + 1}`,
      name: `Page ${index + 1}`,
    }));

    const { rerender } = render(
      <PageFilmstrip
        layout="left-rail"
        pages={pages}
        currentPage={0}
        onSelectPage={vi.fn()}
        onDeletePage={vi.fn()}
        onReorderPages={vi.fn()}
        onAddImages={vi.fn()}
        onClearAll={vi.fn()}
        isCollapsed={false}
        onToggleCollapse={vi.fn()}
      />,
    );

    const initialButtons = document.querySelectorAll("button[data-page-index]");
    expect(initialButtons.length).toBeGreaterThan(0);
    expect(initialButtons.length).toBeLessThan(30);
    expect(document.querySelector('button[data-page-index="120"]')).toBeNull();

    const track = screen.getByTestId("filmstrip-virtual-track");
    expect(parseFloat(track.style.height)).toBeGreaterThan(15000);

    const scroller = document.querySelector<HTMLDivElement>("#page-filmstrip")!;
    Object.defineProperties(scroller, {
      clientHeight: { configurable: true, value: 800 },
      scrollHeight: { configurable: true, value: 18500 },
    });
    scroller.scrollTo = ((arg1?: ScrollToOptions | number, arg2?: number) => {
      const nextTop =
        typeof arg1 === "object" && arg1 !== null
          ? (arg1.top ?? scroller.scrollTop)
          : (arg2 ?? scroller.scrollTop);
      scroller.scrollTop = nextTop;
      fireEvent.scroll(scroller);
    }) as typeof scroller.scrollTo;

    rerender(
      <PageFilmstrip
        layout="left-rail"
        pages={pages}
        currentPage={120}
        onSelectPage={vi.fn()}
        onDeletePage={vi.fn()}
        onReorderPages={vi.fn()}
        onAddImages={vi.fn()}
        onClearAll={vi.fn()}
        isCollapsed={false}
        onToggleCollapse={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(document.querySelector('button[data-page-index="120"]')).not.toBeNull();
    });
    expect(document.querySelector('button[data-page-index="0"]')).toBeNull();
    expect(thumbSpy.mock.calls.length).toBeLessThan(60);

    rerender(
      <PageFilmstrip
        layout="left-rail"
        pages={pages}
        currentPage={120}
        onSelectPage={vi.fn()}
        onDeletePage={vi.fn()}
        onReorderPages={vi.fn()}
        onAddImages={vi.fn()}
        onClearAll={vi.fn()}
        isCollapsed={true}
        onToggleCollapse={vi.fn()}
      />,
    );
    expect(document.querySelectorAll("button[data-page-index]")).toHaveLength(0);
  });
});
