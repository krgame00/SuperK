import { applyTranscriptUpdatesToBubbles } from "@/lib/editing/transcriptUpdates";
import { ensureCanvasFontLoaded } from "@/lib/overlay/canvasFont";
import type { TranslatedBubble } from "@/lib/translationOverlay";

export interface TextSizePageLike {
  originUrl?: string;
  id?: string;
  url?: string;
}

export interface ResolveTextSizePointsParams {
  currentPageUrl?: string;
  page?: TextSizePageLike;
  activeBubbles?: TranslatedBubble[];
  bubbleCacheRef?: { current: Map<string, TranslatedBubble[]> };
}

export function resolveTextSizePointsForPage({
  currentPageUrl,
  page,
  activeBubbles,
  bubbleCacheRef,
}: ResolveTextSizePointsParams): TranslatedBubble[] {
  const textSizePageKeys = [
    currentPageUrl,
    page?.originUrl,
    page?.id,
    page?.url,
  ].filter(Boolean) as string[];

  let cachedTextSizeBubbles: TranslatedBubble[] | undefined;
  for (const k of textSizePageKeys) {
    const list = bubbleCacheRef?.current?.get(k);
    if (list && list.length > 0) {
      cachedTextSizeBubbles = list;
      break;
    }
  }

  return (activeBubbles && activeBubbles.length > 0)
    ? activeBubbles
    : (cachedTextSizeBubbles ?? []);
}

export interface DetectAndTranslateOcrRegionParams {
  rect: { x: number; y: number; width: number; height: number };
  currentPageUrl?: string;
  translateCrop?: (
    cropBox: { x: number; y: number; w: number; h: number },
    cropBase64: string,
    fullWidth: number,
    fullHeight: number,
  ) => void | Promise<void>;
}

export async function detectAndTranslateOcrRegion({
  rect,
  currentPageUrl,
  translateCrop,
}: DetectAndTranslateOcrRegionParams): Promise<void> {
  if (!currentPageUrl || typeof document === "undefined") return;
  const imgEl = document.querySelector<HTMLImageElement>("#pageContainer img");
  if (!imgEl || !imgEl.naturalWidth || !imgEl.naturalHeight) return;
  const cvs = document.createElement("canvas");
  cvs.width = Math.max(16, Math.round(rect.width));
  cvs.height = Math.max(16, Math.round(rect.height));
  const ctx = cvs.getContext("2d");
  if (!ctx) return;
  ctx.drawImage(
    imgEl,
    rect.x,
    rect.y,
    rect.width,
    rect.height,
    0,
    0,
    cvs.width,
    cvs.height,
  );
  const cropBase64 = cvs.toDataURL("image/jpeg", 0.95).split(",")[1] || "";
  cvs.width = 0;
  cvs.height = 0;
  if (cropBase64 && typeof translateCrop === "function") {
    await translateCrop(
      { x: rect.x, y: rect.y, w: rect.width, h: rect.height },
      cropBase64,
      imgEl.naturalWidth,
      imgEl.naturalHeight,
    );
  }
}

export interface ApplyWorkspaceTranscriptUpdatesParams {
  updatesByPageUrl: Map<string, Map<number, string>>;
  currentPageUrl?: string;
  activeBubbles: TranslatedBubble[];
  bubbleCacheRef?: { current: Map<string, TranslatedBubble[]> };
  cleaningResultsByPage: Map<string, { cleanUrl?: string }>;
  setActiveBubbles: (bubbles: TranslatedBubble[]) => void;
  replaceBubbleText: (options: {
    pageUrls: string[];
    backgroundUrls: Record<string, string>;
    transform: () => boolean;
  }) => unknown;
}

export function applyWorkspaceTranscriptUpdates({
  updatesByPageUrl,
  currentPageUrl,
  activeBubbles,
  bubbleCacheRef,
  cleaningResultsByPage,
  setActiveBubbles,
  replaceBubbleText,
}: ApplyWorkspaceTranscriptUpdatesParams): void {
  const targetUrls = Array.from(updatesByPageUrl.keys());
  if (targetUrls.length === 0) return;
  const bgMap: Record<string, string> = {};
  for (const u of targetUrls) {
    bgMap[u] = cleaningResultsByPage.get(u)?.cleanUrl ?? u;
  }
  for (const [pageUrlKey, idxMap] of updatesByPageUrl.entries()) {
    const list =
      pageUrlKey === currentPageUrl && activeBubbles.length > 0
        ? activeBubbles
        : (bubbleCacheRef?.current?.get(pageUrlKey) ?? []);
    const { nextBubbles, changed } = applyTranscriptUpdatesToBubbles(list, idxMap);
    if (changed) {
      bubbleCacheRef?.current?.set(pageUrlKey, nextBubbles);
      if (pageUrlKey === currentPageUrl) {
        setActiveBubbles(nextBubbles);
      }
    }
  }
  replaceBubbleText({
    pageUrls: targetUrls,
    backgroundUrls: bgMap,
    transform: () => true,
  });
}

export interface ExportWorkspaceLayeredArchiveParams {
  pages: { url: string; name: string }[];
  currentPage: number;
  activeBubbles: TranslatedBubble[];
  bubbleCacheRef?: { current: Map<string, TranslatedBubble[]> };
  cleaningResultsByPage: Map<string, { cleanUrl?: string }>;
}

export async function exportWorkspaceLayeredArchive({
  pages,
  currentPage,
  activeBubbles,
  bubbleCacheRef,
  cleaningResultsByPage,
}: ExportWorkspaceLayeredArchiveParams): Promise<void> {
  if (pages.length === 0) return;
  try {
    const JSZipMod = (await import("jszip")).default;
    const { generatePhotoshopBuildScript } = await import("@/lib/export/exportManager");
    const zip = new JSZipMod();
    for (let i = 0; i < pages.length; i++) {
      const p = pages[i];
      const numStr = String(i + 1).padStart(3, "0");
      const folder = zip.folder(`Page_${numStr}`);
      if (!folder) continue;
      const origName = `page_${numStr}_original.png`;
      const cleanName = `page_${numStr}_inpainted.png`;
      try {
        const origRes = await fetch(p.url);
        if (origRes.ok) folder.file(origName, await origRes.blob());
      } catch {}
      const cleanUrl = cleaningResultsByPage.get(p.url)?.cleanUrl;
      if (cleanUrl) {
        try {
          const cleanRes = await fetch(cleanUrl);
          if (cleanRes.ok) folder.file(cleanName, await cleanRes.blob());
        } catch {}
      }
      const bubbles =
        i === currentPage && activeBubbles.length > 0
          ? activeBubbles
          : (bubbleCacheRef?.current?.get(p.url) ?? []);
      folder.file(`page_${numStr}_layers.json`, JSON.stringify({ page: i + 1, name: p.name, bubbles }, null, 2));
      folder.file(`build_layered_page_${numStr}.jsx`, generatePhotoshopBuildScript(i + 1, origName, cleanName, bubbles));
    }
    const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "SuperK_Layered_Photoshop_Pack.zip";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  } catch (err) {
    console.warn("[SuperK] Export layered archive error:", err);
  }
}

export interface BatchApplyWorkspaceTypographyParams {
  updates: { fontFamily?: string; isBold?: boolean; isItalic?: boolean };
  pages: { url: string }[];
  currentPageUrl?: string;
  bubbleCacheRef: { current: Map<string, TranslatedBubble[]> };
  dirtyExportPagesRef: { current: Set<string> };
  setActiveBubbles: (bubbles: TranslatedBubble[]) => void;
  markPageDirty: (pageUrl: string) => void;
}

export async function batchApplyWorkspaceTypography({
  updates,
  pages,
  currentPageUrl,
  bubbleCacheRef,
  dirtyExportPagesRef,
  setActiveBubbles,
  markPageDirty,
}: BatchApplyWorkspaceTypographyParams): Promise<void> {
  if (pages.length === 0) return;
  const targetPages = pages.filter((p) => {
    const b = bubbleCacheRef.current.get(p.url);
    return b && b.length > 0;
  });

  if (targetPages.length === 0) {
    import("react-hot-toast").then((m) =>
      m.default("ยังไม่มีหน้าที่มีคำแปลให้ปรับฟอนต์", { icon: "ℹ️" }),
    );
    return;
  }

  const toastModule = await import("react-hot-toast");
  const toast = toastModule.default;
  const toastId = toast.loading(
    `กำลังกระจายฟอนต์ไปยังทุกหน้า (${targetPages.length} หน้า)...`,
  );

  try {
    if (updates.fontFamily !== undefined) {
      await ensureCanvasFontLoaded(updates.fontFamily);
    }
    let totalUpdatedBubbles = 0;
    for (const pageItem of targetPages) {
      const pageUrl = pageItem.url;
      const currentBubbles = bubbleCacheRef.current.get(pageUrl) ?? [];
      if (currentBubbles.length === 0) continue;

      const updated = currentBubbles.map((bubble) => {
        const nextBubble = { ...bubble };
        if (updates.fontFamily !== undefined) {
          (nextBubble as Record<string, unknown>).fontFamily = updates.fontFamily;
        }
        if (updates.isBold !== undefined) {
          (nextBubble as Record<string, unknown>).isBold = updates.isBold;
        }
        if (updates.isItalic !== undefined) {
          (nextBubble as Record<string, unknown>).isItalic = updates.isItalic;
          (nextBubble as Record<string, unknown>).italic = updates.isItalic;
        }
        if (nextBubble.layoutAdjustment) {
          nextBubble.layoutAdjustment = {
            ...nextBubble.layoutAdjustment,
            fontFamily: updates.fontFamily ?? nextBubble.layoutAdjustment.fontFamily,
            isBold: updates.isBold ?? nextBubble.layoutAdjustment.isBold,
            isItalic: updates.isItalic ?? nextBubble.layoutAdjustment.isItalic,
            layoutSnapshot: undefined,
          };
        }
        totalUpdatedBubbles++;
        return nextBubble;
      });

      bubbleCacheRef.current.set(pageUrl, updated);
      if (pageUrl === currentPageUrl) {
        setActiveBubbles(updated);
      }
      dirtyExportPagesRef.current.add(pageUrl);
      // Same dirtying path setTextStyle uses: without the revision bump
      // and rendered-cache eviction the baked translated render keeps the
      // old font until something else re-renders the page.
      markPageDirty(pageUrl);
    }

    toast.success(
      `กระจายฟอนต์ไปยัง ${totalUpdatedBubbles} บับเบิล (${targetPages.length} หน้า) สำเร็จ`,
      { id: toastId },
    );
  } catch {
    toast.error("เกิดข้อผิดพลาดในการกระจายฟอนต์", { id: toastId });
  }
}
