/**
 * Asynchronous canvas-to-dataURL / base64 encoding helpers.
 * Uses `canvas.toBlob` to offload image compression from the main thread when
 * supported, with a jsdom guard and timeout race so a non-responding `toBlob`
 * (such as jsdom without native `canvas`) falls back cleanly to `toDataURL`.
 */

function isJsdomEnvironment(): boolean {
  return typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent || "");
}

export async function canvasToDataUrlAsync(
  canvas: HTMLCanvasElement,
  mimeType: string = "image/jpeg",
  quality: number = 0.9,
  toBlobTimeoutMs: number = 1500,
): Promise<string> {
  if (
    !isJsdomEnvironment() &&
    typeof canvas.toBlob === "function" &&
    typeof FileReader !== "undefined"
  ) {
    try {
      const blob = await new Promise<Blob | null>((resolve) => {
        let settled = false;
        const finish = (value: Blob | null) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(value);
        };
        const timer = setTimeout(() => finish(null), Math.max(10, toBlobTimeoutMs));
        try {
          canvas.toBlob((result) => finish(result), mimeType, quality);
        } catch {
          finish(null);
        }
      });

      if (blob) {
        return await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => {
            if (typeof reader.result === "string") {
              resolve(reader.result);
            } else {
              reject(new Error("FileReader produced non-string result"));
            }
          };
          reader.onerror = () => reject(reader.error ?? new Error("FileReader failed"));
          reader.readAsDataURL(blob);
        });
      }
    } catch {
      // Fall through to synchronous fallback below
    }
  }
  return canvas.toDataURL(mimeType, quality);
}

export async function canvasToBase64Async(
  canvas: HTMLCanvasElement,
  mimeType: string = "image/jpeg",
  quality: number = 0.95,
  toBlobTimeoutMs: number = 1500,
): Promise<string> {
  const dataUrl = await canvasToDataUrlAsync(canvas, mimeType, quality, toBlobTimeoutMs);
  const commaIdx = dataUrl.indexOf(",");
  return commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : "";
}
