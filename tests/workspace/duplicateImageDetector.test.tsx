import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { WorkspaceExportPage } from "@/lib/export/types";
import type { TranslatedBubble } from "@/lib/translationOverlay";
import {
  buildDuplicateInfoByIndex,
  cloneBubblesForPeer,
  computeBlobImageHash,
  detectDuplicateTranslationDrift,
  findDuplicatePageGroups,
} from "@/lib/workspace/duplicateImageDetector";
import { DuplicatePagesModal } from "@/components/workspace/DuplicatePagesModal";
import { PageFilmstrip } from "@/components/workspace/PageFilmstrip";

function makeBubble(id: string, text: string): TranslatedBubble {
  return {
    id,
    original_text: "orig",
    translated_text: text,
    box: [10, 10, 50, 110],
  } as TranslatedBubble;
}

describe("duplicateImageDetector (ข้อ 1)", () => {
  it("computes identical deterministic hashes for identical bytes and distinct hashes for different bytes", async () => {
    const a1 = new Blob([new Uint8Array([1, 2, 3, 4, 5, 6])], { type: "image/png" });
    const a2 = new Blob([new Uint8Array([1, 2, 3, 4, 5, 6])], { type: "image/png" });
    const b1 = new Blob([new Uint8Array([1, 2, 3, 4, 5, 7])], { type: "image/png" });

    const hashA1 = await computeBlobImageHash(a1);
    const hashA2 = await computeBlobImageHash(a2);
    const hashB1 = await computeBlobImageHash(b1);

    expect(hashA1).toBe(hashA2);
    expect(hashA1.length).toBeGreaterThan(8);
    expect(hashA1).not.toBe(hashB1);
  });

  it("detects page 1 and page 5 as duplicates without mutating or deleting pages", () => {
    const pages: WorkspaceExportPage[] = [
      { id: "p1", url: "blob:p1", name: "page1.png", imageHash: "hash-same" },
      { id: "p2", url: "blob:p2", name: "page2.png", imageHash: "hash-2" },
      { id: "p3", url: "blob:p3", name: "page3.png", imageHash: "hash-3" },
      { id: "p4", url: "blob:p4", name: "page4.png", imageHash: "hash-4" },
      { id: "p5", url: "blob:p5", name: "page5.png", imageHash: "hash-same" },
    ];

    const groups = findDuplicatePageGroups(pages);
    expect(groups).toHaveLength(1);
    expect(groups[0].canonicalIndex).toBe(0);
    expect(groups[0].duplicateIndices).toEqual([4]);
    expect(pages).toHaveLength(5);

    const bubbleCache = new Map<string, TranslatedBubble[]>([
      ["blob:p1", [makeBubble("b1", "สวัสดีครับ")]],
      ["blob:p5", [makeBubble("b1", "หวัดดีนะ")]],
    ]);

    const info = buildDuplicateInfoByIndex(pages, bubbleCache);
    expect(info[0].peerPageNumbers).toEqual([5]);
    expect(info[4].peerPageNumbers).toEqual([1]);
    expect(info[4].hasTranslationDrift).toBe(true);
    expect(info[1]).toBeUndefined();
  });

  it("detects translation drift accurately and clones bubbles safely for peer sync", () => {
    const b1 = [makeBubble("1", "ข้อความเดิม")];
    const b2Same = [makeBubble("1", "ข้อความเดิม")];
    const b2Diff = [makeBubble("1", "ข้อความต่างกัน")];

    expect(detectDuplicateTranslationDrift(b1, b2Same)).toBe(false);
    expect(detectDuplicateTranslationDrift(b1, b2Diff)).toBe(true);

    const cloned = cloneBubblesForPeer(b1);
    expect(cloned[0].translated_text).toBe("ข้อความเดิม");
    expect(cloned[0]).not.toBe(b1[0]);
  });

  it("renders DuplicatePagesModal with all 3 explicit user choices", () => {
    const pages: WorkspaceExportPage[] = [
      { id: "p1", url: "blob:p1", name: "page1.png", imageHash: "hash-same" },
      { id: "p5", url: "blob:p5", name: "page5.png", imageHash: "hash-same" },
    ];
    const groups = findDuplicatePageGroups(pages);
    const info = buildDuplicateInfoByIndex(pages);

    const onShare = vi.fn();
    const onSeparate = vi.fn();
    const onDelete = vi.fn();
    const onClose = vi.fn();
    const onJump = vi.fn();

    render(
      <DuplicatePagesModal
        isOpen
        groups={groups}
        duplicateInfoByIndex={info}
        onClose={onClose}
        onJumpToPage={onJump}
        onShareTranslation={onShare}
        onSeparateTranslation={onSeparate}
        onDeleteDuplicatePage={onDelete}
      />,
    );

    expect(screen.getByText(/พบภาพซ้ำกันในเล่ม/)).toBeTruthy();
    expect(screen.getByText(/หน้า 2 ซ้ำกับ หน้า 1/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /ใช้คำแปลเดิมร่วมกัน/ }));
    expect(onShare).toHaveBeenCalledWith(0, 1);

    fireEvent.click(screen.getByRole("button", { name: /แยกแปลอิสระ/ }));
    expect(onSeparate).toHaveBeenCalledWith(1);

    fireEvent.click(screen.getByRole("button", { name: /ลบหน้าที่ซ้ำออก/ }));
    expect(onDelete).toHaveBeenCalledWith(1);
  });

  it("shows duplicate badges immediately on PageFilmstrip thumbnails", () => {
    const pages: WorkspaceExportPage[] = [
      { id: "p1", url: "data:image/png;base64,AAA", name: "p1.png", imageHash: "dup-1" },
      { id: "p2", url: "data:image/png;base64,BBB", name: "p2.png", imageHash: "dup-1" },
    ];
    const info = buildDuplicateInfoByIndex(pages);
    const onOpenDuplicateModal = vi.fn();

    render(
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
        duplicateInfoByIndex={info}
        onOpenDuplicateModal={onOpenDuplicateModal}
      />,
    );

    expect(screen.getByTestId("page-duplicate-badge-0")).toBeTruthy();
    expect(screen.getByTestId("page-duplicate-badge-1")).toBeTruthy();
    fireEvent.click(screen.getByTestId("filmstrip-duplicate-summary"));
    expect(onOpenDuplicateModal).toHaveBeenCalledTimes(1);
  });
});
