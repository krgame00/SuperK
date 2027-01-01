import type { PageCleaningResult } from "@/hooks/useCleaning";
import type { WorkspaceExportPage } from "./types";
import {
  generateArchiveFilename,
  generateComicInfoXml,
  generatePhotoshopBuildScript,
  generateStripFilename,
} from "@/lib/export/exportManager";
import {
  convertExportBlobToFormat,
  exportImageBlob,
  exportImageFilename,
  resolvePageExportUrl,
  type ExportImageFormat,
} from "@/lib/export/pageSource";
import { saveBlob, type DirectoryHandleLike } from "@/lib/export/saveLocation";
import type { TranslatedBubble } from "@/lib/translationOverlay";

export interface ExportStrategyBaseContext {
  activePages: WorkspaceExportPage[];
  destDir: DirectoryHandleLike | null;
  excludedNote: string;
  exportableTotal: number;
  failedExportPages: number[];
  exportErrors: string[];
  assertCurrentOutput: () => void;
  reportRenderFailures: () => void;
  setTranslationResult: (msg: string | null) => void;
  setExportRenderProgress: (progress: { completed: number; total: number } | null) => void;
}

export interface ExportLayeredPackContext extends ExportStrategyBaseContext {
  cleaningResultsByPage: Map<string, PageCleaningResult>;
  getPageBubbles: (pageUrl: string) => TranslatedBubble[];
}

export async function exportLayeredPack({
  activePages,
  destDir,
  excludedNote,
  exportableTotal,
  failedExportPages,
  exportErrors,
  assertCurrentOutput,
  reportRenderFailures,
  cleaningResultsByPage,
  getPageBubbles,
  setTranslationResult,
  setExportRenderProgress,
}: ExportLayeredPackContext): Promise<void> {
  let exportProcessedCount = 0;
  try {
    setTranslationResult("⏳ กำลังสร้างแพ็กเกจแยกเลเยอร์ (Photoshop / Photopea Pack)...");
    const JSZip = (await import("jszip")).default;
    const layeredZip = new JSZip();
    const failedAssetPages = new Set<number>();
    let layeredCount = 0;
    for (let i = 0; i < activePages.length; i++) {
      const p = activePages[i];
      if (p.exportExcluded) continue;
      setTranslationResult(`⏳ กำลังแพ็กเลเยอร์ Photoshop หน้า ${i + 1}/${activePages.length}... (${Math.round(((i + 1) / activePages.length) * 100)}%)`);
      const numStr = String(i + 1).padStart(3, "0");
      const cleanName = `page_${numStr}_inpainted.png`;
      let origBlob: Blob | null = null;
      try {
        origBlob = await exportImageBlob(p.url);
      } catch (err) {
        failedAssetPages.add(i + 1);
        exportErrors.push(err instanceof Error ? err.message : String(err));
      }
      const origMime = origBlob?.type?.toLowerCase().split(";")[0] ?? "";
      const origExt =
        origMime === "image/jpeg" || origMime === "image/jpg"
          ? "jpg"
          : origMime === "image/webp"
            ? "webp"
            : origMime === "image/gif"
              ? "gif"
              : origMime === "image/avif"
                ? "avif"
                : origMime === "image/bmp"
                  ? "bmp"
                  : "png";
      const origName = `page_${numStr}_original.${origExt}`;
      const cleanUrl = cleaningResultsByPage.get(p.url)?.cleanUrl;
      let cleanBlob: Blob | null = null;
      if (cleanUrl) {
        try {
          cleanBlob = await exportImageBlob(cleanUrl);
        } catch (err) {
          failedAssetPages.add(i + 1);
          exportErrors.push(err instanceof Error ? err.message : String(err));
        }
      }
      assertCurrentOutput();
      const folder = layeredZip.folder(`Page_${numStr}`);
      if (!folder) continue;
      if (origBlob) folder.file(origName, origBlob);
      if (cleanBlob) folder.file(cleanName, cleanBlob);
      const bubbles = getPageBubbles(p.url);
      folder.file(
        `page_${numStr}_layers.json`,
        JSON.stringify({ page: i + 1, name: p.name, bubbles }, null, 2),
      );
      folder.file(
        `build_layered_page_${numStr}.jsx`,
        generatePhotoshopBuildScript(i + 1, origName, cleanName, bubbles),
      );
      layeredCount++;
      exportProcessedCount++;
      setExportRenderProgress({ completed: exportProcessedCount, total: exportableTotal });
    }
    if (failedAssetPages.size > 0) {
      // Abort before saving an incomplete layered pack (consistent with ZIP/CBZ/PDF — BL-F03).
      for (const pageNum of [...failedAssetPages].sort((a, b) => a - b)) {
        failedExportPages.push(pageNum);
      }
      reportRenderFailures();
      return;
    }
    const content = await layeredZip.generateAsync({ type: "blob", compression: "STORE" });
    assertCurrentOutput();
    await saveBlob(content, "SuperK_Layered_Photoshop_Pack.zip", destDir);
    setTranslationResult(`✅ ดาวน์โหลดแพ็กเกจแยกเลเยอร์สำเร็จ! (${layeredCount} หน้า)${excludedNote}`);
    setTimeout(() => setTranslationResult(null), 3000);
  } catch (err) {
    console.error("Failed to export layered pack", err);
    setTranslationResult("❌ เกิดข้อผิดพลาดในการสร้างแพ็กเกจแยกเลเยอร์");
    setTimeout(() => setTranslationResult(null), 3000);
  }
}

export interface ExportWebtoonStripContext extends ExportStrategyBaseContext {
  getExportDataUrl: (pageUrl: string, index: number) => Promise<string>;
}

export async function exportWebtoonStrip({
  activePages,
  destDir,
  excludedNote,
  exportableTotal,
  failedExportPages,
  exportErrors,
  assertCurrentOutput,
  reportRenderFailures,
  getExportDataUrl,
  setTranslationResult,
  setExportRenderProgress,
}: ExportWebtoonStripContext): Promise<void> {
  let exportProcessedCount = 0;
  try {
    setTranslationResult(`⏳ กำลังโหลดและรวมภาพแบบ Webtoon Strip...`);
    const loadedImages: HTMLImageElement[] = [];
    const targetWidth = 1200;

    for (let i = 0; i < activePages.length; i++) {
      if (activePages[i].exportExcluded) continue;
      setTranslationResult(`⏳ กำลังรวมภาพ Webtoon Strip หน้า ${i + 1}/${activePages.length}... (${Math.round(((i + 1) / activePages.length) * 100)}%)`);
      try {
        const dataUrl = await getExportDataUrl(activePages[i].url, i);
        if (!dataUrl) {
          failedExportPages.push(i + 1);
          continue;
        }
        const img = new Image();
        img.src = dataUrl;
        await new Promise<void>((resolve) => {
          const timer = setTimeout(() => resolve(), 3000);
          img.onload = () => {
            clearTimeout(timer);
            resolve();
          };
          img.onerror = () => {
            clearTimeout(timer);
            resolve();
          };
        });
        if (img.naturalWidth && img.naturalHeight) {
          loadedImages.push(img);
          exportProcessedCount++;
          setExportRenderProgress({ completed: exportProcessedCount, total: exportableTotal });
        } else {
          failedExportPages.push(i + 1);
        }
      } catch (err) {
        console.warn(`Error loading page ${i + 1} for long strip`, err);
        failedExportPages.push(i + 1);
        exportErrors.push(err instanceof Error ? err.message : String(err));
      }
    }

    if (failedExportPages.length > 0) {
      reportRenderFailures();
      return;
    }

    if (loadedImages.length === 0) {
      setTranslationResult(`❌ ไม่พบรูปภาพที่สมบูรณ์สำหรับสร้าง Webtoon Strip`);
      setTimeout(() => setTranslationResult(null), 3000);
      return;
    }

    const MAX_STRIP_HEIGHT = 14000;
    let currentChunk: { img: HTMLImageElement; height: number }[] = [];
    let currentHeight = 0;
    const stagedChunks: Blob[] = [];

    const exportChunk = async (chunk: { img: HTMLImageElement; height: number }[]) => {
      const totalH = chunk.reduce((sum, item) => sum + item.height, 0);
      const stripCanvas = document.createElement("canvas");
      stripCanvas.width = targetWidth;
      stripCanvas.height = totalH;
      const ctx = stripCanvas.getContext("2d");
      if (!ctx) throw new Error("ไม่สามารถสร้างภาพ Strip");

      let yOffset = 0;
      for (const item of chunk) {
        ctx.drawImage(item.img, 0, yOffset, targetWidth, item.height);
        yOffset += item.height;
      }

      const blob = await new Promise<Blob>((resolve, reject) => {
        stripCanvas.toBlob(
          (result) => (result ? resolve(result) : reject(new Error("ไม่สามารถสร้างภาพ Strip"))),
          "image/jpeg",
          0.92,
        );
      });
      stripCanvas.width = 0;
      stripCanvas.height = 0;
      assertCurrentOutput();
      stagedChunks.push(blob);
    };

    for (const img of loadedImages) {
      const scaledHeight = Math.round((targetWidth / img.naturalWidth) * img.naturalHeight);
      if (currentHeight + scaledHeight > MAX_STRIP_HEIGHT && currentChunk.length > 0) {
        await exportChunk(currentChunk);
        currentChunk = [];
        currentHeight = 0;
      }
      currentChunk.push({ img, height: scaledHeight });
      currentHeight += scaledHeight;
    }

    if (currentChunk.length > 0) {
      await exportChunk(currentChunk);
    }

    let releaseBlob = stagedChunks[0];
    let releaseFilename = generateStripFilename(1, stagedChunks.length, activePages);
    if (stagedChunks.length > 1) {
      const JSZip = (await import("jszip")).default;
      const archive = new JSZip();
      for (let i = 0; i < stagedChunks.length; i++) {
        const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as ArrayBuffer);
          reader.onerror = () => reject(reader.error);
          reader.readAsArrayBuffer(stagedChunks[i]);
        });
        archive.file(generateStripFilename(i + 1, stagedChunks.length, activePages), bytes);
      }
      releaseBlob = await archive.generateAsync({ type: "blob", compression: "STORE" });
      releaseFilename = generateStripFilename(1, 1, activePages).replace(/\.jpg$/, ".zip");
    }
    assertCurrentOutput();
    const savedName = await saveBlob(releaseBlob, releaseFilename, destDir);
    if (savedName && savedName !== releaseFilename) {
      const toast = (await import("react-hot-toast")).default;
      toast.success(`บันทึกเป็น "${savedName}" (พบไฟล์ชื่อซ้ำ)`);
    }

    const folderLabel = destDir?.name ? ` ใน "${destDir.name}"` : "";
    setTranslationResult(
      `✅ ดาวน์โหลดภาพยาว${stagedChunks.length > 1 ? " รวมทุกส่วนใน ZIP" : ""}${folderLabel} สำเร็จ! (${loadedImages.length} หน้า)${excludedNote}`,
    );
    setTimeout(() => setTranslationResult(null), 3000);
  } catch (e) {
    console.error("Failed to generate long strip", e);
    setTranslationResult(`❌ เกิดข้อผิดพลาดในการรวมภาพ Webtoon Strip`);
    setTimeout(() => setTranslationResult(null), 3000);
  }
}

export interface ExportPdfBookContext extends ExportStrategyBaseContext {
  getExportDataUrl: (pageUrl: string, index: number) => Promise<string>;
}

export async function exportPdfBook({
  activePages,
  destDir,
  excludedNote,
  exportableTotal,
  failedExportPages,
  exportErrors,
  assertCurrentOutput,
  reportRenderFailures,
  getExportDataUrl,
  setTranslationResult,
  setExportRenderProgress,
}: ExportPdfBookContext): Promise<void> {
  let exportProcessedCount = 0;
  try {
    const { jsPDF } = await import("jspdf");
    const pdf = new jsPDF({ orientation: "portrait", unit: "px" });
    let addedCount = 0;

    for (let i = 0; i < activePages.length; i++) {
      if (activePages[i].exportExcluded) continue;
      setTranslationResult(`⏳ กำลังสร้างหน้า PDF หน้า ${i + 1}/${activePages.length}... (${Math.round(((i + 1) / activePages.length) * 100)}%)`);
      try {
        const dataUrl = await getExportDataUrl(activePages[i].url, i);
        if (!dataUrl) {
          failedExportPages.push(i + 1);
          continue;
        }

        const img = new Image();
        img.src = dataUrl;
        await new Promise<void>((resolve) => {
          const timer = setTimeout(() => resolve(), 3000);
          img.onload = () => {
            clearTimeout(timer);
            resolve();
          };
          img.onerror = () => {
            clearTimeout(timer);
            resolve();
          };
        });

        if (!img.naturalWidth || !img.naturalHeight) {
          console.warn(`Skipping broken page ${i + 1} for PDF export`);
          failedExportPages.push(i + 1);
          continue;
        }

        const orientation = img.naturalWidth > img.naturalHeight ? "l" : "p";
        if (addedCount > 0) pdf.addPage([img.naturalWidth, img.naturalHeight], orientation);
        else pdf.setPage(1);

        if (addedCount === 0) {
          pdf.deletePage(1);
          pdf.addPage([img.naturalWidth, img.naturalHeight], orientation);
        }

        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("ไม่สามารถสร้างภาพสำหรับ PDF");
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(img, 0, 0);
        pdf.addImage(canvas.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, img.naturalWidth, img.naturalHeight);
        canvas.width = 0;
        canvas.height = 0;
        addedCount++;
        exportProcessedCount++;
        setExportRenderProgress({ completed: exportProcessedCount, total: exportableTotal });
      } catch (err) {
        console.warn(`Error processing PDF page ${i + 1}`, err);
        failedExportPages.push(i + 1);
        exportErrors.push(err instanceof Error ? err.message : String(err));
      }
    }

    if (failedExportPages.length > 0) {
      reportRenderFailures();
      return;
    }

    if (addedCount > 0) {
      const pdfFilename = generateArchiveFilename("pdf", activePages);
      setTranslationResult(`⏳ กำลังบันทึก PDF...`);
      assertCurrentOutput();
      const savedName = await saveBlob(pdf.output("blob"), pdfFilename, destDir);
      const wasRenamed = savedName !== pdfFilename;
      const folderLabel = destDir?.name ? ` ใน "${destDir.name}"` : "";
      setTranslationResult(
        wasRenamed
          ? `✅ บันทึก ${savedName}${folderLabel} สำเร็จ! (พบชื่อซ้ำ จึงเปลี่ยนชื่อให้อัตโนมัติ)`
          : `✅ ดาวน์โหลด PDF${folderLabel} สำเร็จ! (${addedCount} หน้า)${excludedNote}`,
      );
      if (wasRenamed) {
        import("react-hot-toast").then((m) =>
          m.default.success(`บันทึกเป็น "${savedName}"${folderLabel} (พบไฟล์ชื่อซ้ำ)`),
        );
      }
    } else {
      setTranslationResult(`❌ ไม่พบรูปภาพที่สมบูรณ์สำหรับสร้าง PDF`);
    }
    setTimeout(() => setTranslationResult(null), 3000);
  } catch (e) {
    console.error("Failed to generate PDF", e);
    setTranslationResult(`❌ เกิดข้อผิดพลาดในการสร้าง PDF`);
    setTimeout(() => setTranslationResult(null), 3000);
  }
}

export interface ExportArchiveZipCbzContext extends ExportStrategyBaseContext {
  format: "zip" | "cbz";
  cleaningResultsByPage: Map<string, PageCleaningResult>;
  exportImageFormat: ExportImageFormat;
  exportFormatExplicit: boolean;
  hasUnconfirmedReviewPage: (index: number) => boolean;
  renderExportImage: (
    pageUrl: string,
    index: number,
    pagesToRender: WorkspaceExportPage[],
  ) => Promise<string | null>;
  getPageTargetLanguage: (pageUrl: string) => string | undefined;
}

export async function exportArchiveZipCbz({
  format,
  activePages,
  destDir,
  excludedNote,
  exportableTotal,
  failedExportPages,
  exportErrors,
  assertCurrentOutput,
  reportRenderFailures,
  cleaningResultsByPage,
  exportImageFormat,
  exportFormatExplicit,
  hasUnconfirmedReviewPage,
  renderExportImage,
  getPageTargetLanguage,
  setTranslationResult,
  setExportRenderProgress,
}: ExportArchiveZipCbzContext): Promise<void> {
  let exportProcessedCount = 0;
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();
  let zipAddedCount = 0;

  // Bounded concurrency pool (concurrency = 3 per WP-4.6)
  const exportTasks = activePages
    .map((page, i) => ({ page, index: i }))
    .filter(({ page }) => !page.exportExcluded);

  const renderResults: Array<{ filename: string; bytes: ArrayBuffer } | null> = new Array(activePages.length).fill(null);
  const CONCURRENCY = 3;
  let nextZipTaskIdx = 0;

  const zipWorker = async () => {
    while (nextZipTaskIdx < exportTasks.length) {
      const taskIdx = nextZipTaskIdx++;
      const { page, index: i } = exportTasks[taskIdx];
      setTranslationResult(`⏳ กำลังเตรียมรูปภาพหน้า ${i + 1}/${activePages.length}... (${Math.round(((i + 1) / activePages.length) * 100)}%)`);
      try {
        if (hasUnconfirmedReviewPage(i)) {
          throw new Error("กรุณาตรวจหลักฐานหน้านี้ใหม่ เลือกต้นฉบับ หรือข้ามหน้า");
        }
        const selectedUrl = await resolvePageExportUrl(
          page,
          cleaningResultsByPage.get(page.url)?.cleanUrl,
          () => renderExportImage(page.url, i, activePages),
        );
        const rawBlob = await exportImageBlob(selectedUrl);
        const blob = await convertExportBlobToFormat(
          rawBlob,
          exportImageFormat,
          exportFormatExplicit,
        );
        const filename = exportImageFilename(page.name, i, blob.type);
        const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as ArrayBuffer);
          reader.onerror = () => reject(reader.error);
          reader.readAsArrayBuffer(blob);
        });
        renderResults[i] = { filename, bytes };
        exportProcessedCount++;
        setExportRenderProgress({ completed: exportProcessedCount, total: exportableTotal });
        setTranslationResult(`📦 บีบอัดลง ${format.toUpperCase()} ${exportProcessedCount}/${activePages.length} หน้า...`);
      } catch (err) {
        console.warn(`Error processing ZIP page ${i + 1}`, err);
        failedExportPages.push(i + 1);
        exportErrors.push(err instanceof Error ? err.message : String(err));
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, exportTasks.length) }, () => zipWorker()),
  );

  for (let i = 0; i < activePages.length; i++) {
    const item = renderResults[i];
    if (item) {
      zip.file(item.filename, item.bytes);
      zipAddedCount++;
    }
  }

  if (failedExportPages.length > 0) {
    reportRenderFailures();
    return;
  }

  try {
    if (zipAddedCount > 0) {
      if (format === "cbz") {
        // Compute CBZ metadata strictly from exported pages (never include exportExcluded pages — BL-F04).
        const exportedPages = activePages.filter((page) => !page.exportExcluded);
        const xml = generateComicInfoXml({
          title: exportedPages[0]?.name?.replace(/\.[^/.]+$/, "") || "Manga Translation",
          pageCount: zipAddedCount,
          languageISO: (() => {
            const targets = exportedPages.map((page) => getPageTargetLanguage(page.url));
            if (targets.length === 0 || targets.some((target) => !target)) return "und";
            const languages = [...new Set(targets.map((target) => target!.split("-")[0]))];
            return languages.length === 1 ? languages[0] : "mul";
          })(),
        });
        zip.file("ComicInfo.xml", xml);
      }

      const archiveFilename = generateArchiveFilename(format, activePages);
      setTranslationResult(`⏳ กำลังสร้างไฟล์ ${format.toUpperCase()}...`);
      const content = await zip.generateAsync({ type: "blob", compression: "STORE" });
      assertCurrentOutput();
      const savedName = await saveBlob(content, archiveFilename, destDir);
      const wasRenamed = savedName !== archiveFilename;
      const folderLabel = destDir?.name ? ` ใน "${destDir.name}"` : "";
      setTranslationResult(
        wasRenamed
          ? `✅ บันทึก ${savedName}${folderLabel} สำเร็จ! (พบชื่อซ้ำ จึงเปลี่ยนชื่อให้อัตโนมัติ)`
          : `✅ ดาวน์โหลด ${format.toUpperCase()}${folderLabel} สำเร็จ! (${zipAddedCount} หน้า)${excludedNote}`,
      );
      if (wasRenamed) {
        import("react-hot-toast").then((m) =>
          m.default.success(`บันทึกเป็น "${savedName}"${folderLabel} (พบไฟล์ชื่อซ้ำ)`),
        );
      }
    } else {
      setTranslationResult(`❌ ไม่พบรูปภาพที่สมบูรณ์สำหรับสร้าง ${format.toUpperCase()}`);
    }
    setTimeout(() => setTranslationResult(null), 3000);
  } catch (e) {
    console.error(`Failed to generate ${format}`, e);
    setTranslationResult(`❌ เกิดข้อผิดพลาดในการสร้าง ${format.toUpperCase()}`);
    setTimeout(() => setTranslationResult(null), 3000);
  }
}
