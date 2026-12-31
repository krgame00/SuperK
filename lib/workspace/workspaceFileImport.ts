import { blobToDataUrl } from "@/lib/projectStore";
import { pageBlobStore } from "@/lib/lifecycle/pageBlobStore";
import { computeBlobImageHash } from "@/lib/workspace/duplicateImageDetector";
import type { WorkspaceExportPage } from "@/lib/export/types";

export const MAX_ARCHIVE_IMAGE_ENTRIES = 500;
export const MAX_ARCHIVE_UNCOMPRESSED_BYTES = 512 * 1024 * 1024;
export const MAX_PDF_PAGES = 300;

const RASTER_IMAGE_EXT_RE = /\.(jpe?g|jfif|png|webp|gif|avif|bmp|tiff?)$/i;

function resolveRasterMimeFromFilename(filename: string, rawType?: string): string {
  const normalizedType = rawType?.trim().toLowerCase().split(";")[0] ?? "";
  if (
    normalizedType &&
    normalizedType !== "application/octet-stream" &&
    normalizedType !== "image/svg+xml" &&
    normalizedType.startsWith("image/")
  ) {
    return normalizedType;
  }
  const ext = filename.split(".").pop()?.toLowerCase();
  if (ext === "jpg" || ext === "jpeg" || ext === "jfif") return "image/jpeg";
  if (ext === "webp") return "image/webp";
  if (ext === "gif") return "image/gif";
  if (ext === "avif") return "image/avif";
  if (ext === "bmp") return "image/bmp";
  if (ext === "tiff" || ext === "tif") return "image/tiff";
  return "image/png";
}

export interface ImportedWorkspacePage {
  id?: string;
  url: string;
  name: string;
  originUrl?: string;
  imageHash?: string;
}

export interface ImportWorkspaceFilesOptions {
  files: File[];
  onStatusMessage: (message: string) => void;
  restoreSavedSession?: () => Promise<{
    pages: WorkspaceExportPage[];
    currentPage: number;
  } | null>;
  onProjectRestored: (pages: WorkspaceExportPage[], currentPage: number) => void;
  signal?: AbortSignal;
}

export interface ImportWorkspaceFilesResult {
  newPages: ImportedWorkspacePage[];
  failureCount: number;
  importedProject: boolean;
}

function ensureMapGetOrInsertComputed(): void {
  if (typeof Map === "undefined") return;
  if (typeof Reflect.get(Map.prototype, "getOrInsertComputed") === "function") return;
  Object.defineProperty(Map.prototype, "getOrInsertComputed", {
    configurable: true,
    writable: true,
    enumerable: false,
    value<K, V>(this: Map<K, V>, key: K, callbackfn: (key: K) => V): V {
      if (this.has(key)) return this.get(key) as V;
      const value = callbackfn(key);
      this.set(key, value);
      return value;
    },
  });
}

export async function fetchExtensionPairingToken(): Promise<string | null> {
  try {
    const res = await fetch("/api/extension/pair");
    if (!res.ok) return null;
    const data = (await res.json()) as { pairingToken?: unknown };
    return typeof data.pairingToken === "string" && data.pairingToken
      ? data.pairingToken
      : null;
  } catch {
    return null;
  }
}

export async function importWorkspaceFiles({
  files,
  onStatusMessage,
  restoreSavedSession,
  onProjectRestored,
  signal,
}: ImportWorkspaceFilesOptions): Promise<ImportWorkspaceFilesResult> {
  const sorted = [...files].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, {
      numeric: true,
      sensitivity: "base",
    }),
  );

  const newPages: ImportedWorkspacePage[] = [];
  let failureCount = 0;

  for (let fileIdx = 0; fileIdx < sorted.length; fileIdx++) {
    if (signal?.aborted) break;
    const file = sorted[fileIdx];
    const isSvgFile =
      file.type.toLowerCase() === "image/svg+xml" || /\.svg$/i.test(file.name);
    const isFontFile = /\.(ttf|otf|woff2?)$/i.test(file.name);
    const isProjectFile =
      file.name.toLowerCase().endsWith(".superk") ||
      file.name.toLowerCase().endsWith(".superk.json");
    const isArchive =
      file.type === "application/zip" ||
      file.type === "application/x-zip-compressed" ||
      file.name.toLowerCase().endsWith(".zip") ||
      file.name.toLowerCase().endsWith(".cbz");
    const isPdf =
      file.type === "application/pdf" ||
      file.name.toLowerCase().endsWith(".pdf");
    const isRasterImage =
      !isSvgFile &&
      ((file.type.startsWith("image/") && file.type.toLowerCase() !== "image/svg+xml") ||
        ((!file.type || file.type === "application/octet-stream") &&
          RASTER_IMAGE_EXT_RE.test(file.name)));

    if (isSvgFile) {
      failureCount++;
      const toast = (await import("react-hot-toast")).default;
      toast.error(`ไม่รองรับไฟล์ภาพเวกเตอร์ (SVG): ${file.name}`);
      continue;
    }

    if (isFontFile) {
      try {
        onStatusMessage(`กำลังติดตั้งแบบอักษร: ${file.name}...`);
        const { registerCustomFontFromFile } = await import("@/lib/customFonts");
        const customFont = await registerCustomFontFromFile(file);
        const toast = (await import("react-hot-toast")).default;
        toast.success(
          `🎨 ติดตั้งฟอนต์ "${customFont.familyName}" สำเร็จและพร้อมใช้งานทันที!`,
        );
        continue;
      } catch (e) {
        console.error("Failed to register custom font", e);
        failureCount++;
        const toast = (await import("react-hot-toast")).default;
        toast.error(
          e instanceof Error
            ? e.message
            : `ไม่สามารถติดตั้งฟอนต์: ${file.name}`,
        );
        continue;
      }
    }

    if (isProjectFile) {
      try {
        onStatusMessage(`กำลังเปิดไฟล์โปรเจกต์: ${file.name}...`);
        const { importPortableProjectBundle } = await import("@/lib/projectStore");
        const raw = await file.text();
        await importPortableProjectBundle(raw);
        const restored = restoreSavedSession ? await restoreSavedSession() : null;
        if (restored && restored.pages.length > 0) {
          onProjectRestored(restored.pages, restored.currentPage);
          const toast = (await import("react-hot-toast")).default;
          toast.success(
            `📂 เปิดโปรเจกต์สำเร็จ (${restored.pages.length} หน้า)!`,
          );
        }
        return { newPages, failureCount, importedProject: true };
      } catch (e) {
        console.error("Failed to import project file", e);
        failureCount++;
        const toast = (await import("react-hot-toast")).default;
        toast.error(
          e instanceof Error
            ? e.message
            : `ไม่สามารถเปิดไฟล์โปรเจกต์: ${file.name}`,
        );
        continue;
      }
    } else if (isArchive) {
      try {
        onStatusMessage(`กำลังแตกไฟล์ ZIP/CBZ: ${file.name}...`);
        const JSZip = (await import("jszip")).default;
        const zip = new JSZip();
        const loadedZip = await zip.loadAsync(file);

        const zipFiles = Object.values(loadedZip.files).filter(
          (f) => !f.dir && RASTER_IMAGE_EXT_RE.test(f.name),
        );
        zipFiles.sort((a, b) =>
          a.name.localeCompare(b.name, undefined, {
            numeric: true,
            sensitivity: "base",
          }),
        );

        if (zipFiles.length === 0) {
          const toast = (await import("react-hot-toast")).default;
          toast.error(`ไม่พบไฟล์รูปภาพใน ${file.name}`);
          failureCount++;
          continue;
        }
        if (zipFiles.length > MAX_ARCHIVE_IMAGE_ENTRIES) {
          const toast = (await import("react-hot-toast")).default;
          toast.error(
            `ไฟล์ ${file.name} มีรูปภาพเกินขีดจำกัด (${zipFiles.length}/${MAX_ARCHIVE_IMAGE_ENTRIES} รูป)`,
          );
          failureCount++;
          continue;
        }

        let extractedBytes = 0;
        for (let zIdx = 0; zIdx < zipFiles.length; zIdx++) {
          if (signal?.aborted) break;
          const zipFile = zipFiles[zIdx];
          onStatusMessage(
            `กำลังอ่านไฟล์ ${file.name} (รูปที่ ${zIdx + 1}/${zipFiles.length})...`,
          );
          const mimeType = resolveRasterMimeFromFilename(zipFile.name);
          const rawBlob = await zipFile.async("blob");
          extractedBytes += rawBlob.size;
          if (extractedBytes > MAX_ARCHIVE_UNCOMPRESSED_BYTES) {
            const toast = (await import("react-hot-toast")).default;
            toast.error(`ขนาดไฟล์หลังแตก ${file.name} เกินขีดจำกัด 512 MB`);
            failureCount++;
            break;
          }
          const blob = new Blob([rawBlob], { type: mimeType });
          const imageHash = await computeBlobImageHash(blob);
          const pageId = `page_zip_${Date.now()}_${fileIdx}_${zIdx}`;
          pageBlobStore.set(pageId, blob, mimeType);
          const durableUrl =
            pageBlobStore.getOrCreateObjectUrl(pageId) ??
            (await blobToDataUrl(blob));
          newPages.push({
            id: pageId,
            url: durableUrl,
            name: zipFile.name,
            imageHash,
          });
        }
      } catch (e) {
        console.error("Failed to extract zip/cbz", e);
        failureCount++;
        const toast = (await import("react-hot-toast")).default;
        toast.error(`ไม่สามารถเปิดไฟล์ ZIP/CBZ: ${file.name}`);
      }
    } else if (isPdf) {
      try {
        onStatusMessage(`กำลังเปิดไฟล์ PDF: ${file.name}...`);
        ensureMapGetOrInsertComputed();
        const pdfjsLib = await import("pdfjs-dist");
        if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
          pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
        }
        const arrayBuffer = await file.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        const numPages = Math.min(pdf.numPages, MAX_PDF_PAGES);
        if (pdf.numPages > MAX_PDF_PAGES) {
          const toast = (await import("react-hot-toast")).default;
          toast.error(
            `ไฟล์ PDF ${file.name} มี ${pdf.numPages} หน้า ระบบจำกัดการนำเข้าที่ ${MAX_PDF_PAGES} หน้าแรก`,
          );
        }

        for (let i = 1; i <= numPages; i++) {
          if (signal?.aborted) break;
          onStatusMessage(
            `กำลังแปลงหน้า PDF: ${file.name} (หน้า ${i}/${numPages})...`,
          );
          const page = await pdf.getPage(i);
          const viewport = page.getViewport({ scale: 2.0 });
          const canvas = document.createElement("canvas");
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          const ctx = canvas.getContext("2d");
          if (!ctx) continue;

          await page.render({ canvas, canvasContext: ctx, viewport }).promise;
          const blob = await new Promise<Blob | null>((resolve) => {
            canvas.toBlob((b) => resolve(b), "image/jpeg", 0.95);
          });
          if (!blob) continue;
          const imageHash = await computeBlobImageHash(blob);
          const pageId = `page_pdf_${Date.now()}_${fileIdx}_${i}`;
          pageBlobStore.set(pageId, blob, "image/jpeg");
          const durableUrl =
            pageBlobStore.getOrCreateObjectUrl(pageId) ??
            (await blobToDataUrl(blob));
          newPages.push({
            id: pageId,
            url: durableUrl,
            name: `${file.name.replace(/\.pdf$/i, "")}_page${i}.jpg`,
            imageHash,
          });
        }
      } catch (e) {
        console.error("Failed to parse PDF", e);
        failureCount++;
        const toast = (await import("react-hot-toast")).default;
        toast.error(`ไม่สามารถแปลงไฟล์ PDF: ${file.name}`);
      }
    } else if (isRasterImage) {
      onStatusMessage(
        `กำลังโหลดรูป: ${file.name} (${fileIdx + 1}/${sorted.length})...`,
      );
      const resolvedMime = resolveRasterMimeFromFilename(file.name, file.type);
      const typedBlob =
        file.type === resolvedMime
          ? file
          : new Blob([file], { type: resolvedMime });
      const imageHash = await computeBlobImageHash(typedBlob);
      const pageId = `page_img_${Date.now()}_${fileIdx}`;
      pageBlobStore.set(pageId, typedBlob, resolvedMime);
      const durableUrl =
        pageBlobStore.getOrCreateObjectUrl(pageId) ??
        (await blobToDataUrl(typedBlob));
      newPages.push({ id: pageId, url: durableUrl, name: file.name, imageHash });
    } else {
      failureCount++;
      const toast = (await import("react-hot-toast")).default;
      toast.error(`ไม่รองรับชนิดไฟล์: ${file.name}`);
    }
  }

  return { newPages, failureCount, importedProject: false };
}
