// Blob/DataURL readers and image compression helper for single-page translation

export async function readBlobAsDataUrl(blob: Blob): Promise<string> {
  if (typeof blob.arrayBuffer === "function") {
    const buffer = await blob.arrayBuffer();
    const mimeType = blob.type && blob.type.startsWith("image/") ? blob.type : "image/jpeg";
    if (typeof Buffer !== "undefined") {
      return `data:${mimeType};base64,${Buffer.from(buffer).toString("base64")}`;
    }
    const bytes = new Uint8Array(buffer);
    let binary = "";
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return `data:${mimeType};base64,${btoa(binary)}`;
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("อ่านรูปภาพคลีนไม่สำเร็จ"));
    reader.readAsDataURL(blob);
  });
}

export async function readBlobAsBase64(blob: Blob): Promise<string> {
  const dataUrl = await readBlobAsDataUrl(blob);
  const commaIndex = dataUrl.indexOf(",");
  return commaIndex !== -1 ? dataUrl.slice(commaIndex + 1) : dataUrl;
}

export async function compressImageForTranslation(
  blob: Blob,
): Promise<{ base64: string; mimeType: string }> {
  // If already WebP, read directly without recompression
  if (blob.type === "image/webp") {
    const base64 = await readBlobAsBase64(blob);
    return { base64, mimeType: "image/webp" };
  }

  // JSDOM in test environment does not implement canvas.toBlob or image loading
  if (typeof navigator !== "undefined" && navigator.userAgent.includes("jsdom")) {
    const base64 = await readBlobAsBase64(blob);
    const mimeType = blob.type && blob.type.startsWith("image/") ? blob.type : "image/jpeg";
    return { base64, mimeType };
  }

  // Compress to WebP (0.85 quality) using canvas to reduce payload by 50-70% (WP-4.5)
  if (typeof document !== "undefined") {
    try {
      const img = new Image();
      const objectUrl = URL.createObjectURL(blob);
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("Image decode failed for translation compression"));
        img.src = objectUrl;
      });
      URL.revokeObjectURL(objectUrl);

      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext("2d");
      if (ctx && typeof canvas.toBlob === "function") {
        ctx.drawImage(img, 0, 0);
        const webpBlob = await new Promise<Blob | null>((resolve) => {
          const timeout = setTimeout(() => resolve(null), 1000);
          try {
            canvas.toBlob((b) => {
              clearTimeout(timeout);
              resolve(b);
            }, "image/webp", 0.85);
          } catch {
            clearTimeout(timeout);
            resolve(null);
          }
        });
        canvas.width = 0;
        canvas.height = 0;
        if (webpBlob && webpBlob.type === "image/webp" && webpBlob.size > 0) {
          const base64 = await readBlobAsBase64(webpBlob);
          return { base64, mimeType: "image/webp" };
        }
      }
    } catch {
      // Fall through to raw blob if canvas or WebP encoding fails
    }
  }

  const base64 = await readBlobAsBase64(blob);
  const mimeType = blob.type && blob.type.startsWith("image/") ? blob.type : "image/jpeg";
  return { base64, mimeType };
}
