import type { OverlayTextStyle, TranslatedBubble } from "@/lib/translationOverlay";
import {
  applyBwContrastModeToBubbles,
  cloneTextStyleProfile,
} from "@/lib/colorMatching/resolveTextStyle";
import type { BwContrastMode } from "@/lib/colorMatching/types";
import { boxesFromBubbles, snapBoxesToImageBalloons } from "@/lib/balloonSnap";

export type BubbleOrganizeMode = "readable" | "xlarge" | "original";

export function bwContrastModeLabel(mode: BwContrastMode): string {
  switch (mode) {
    case "black_on_white":
      return "ดำ-ขาว (ตัวดำ ขอบขาวหนา)";
    case "white_on_black":
      return "ขาว-ดำ (ตัวขาว ขอบดำหนา)";
    case "pure_black":
      return "ดำล้วน (ไม่มีขอบ)";
    default:
      return "ออโต้ ขาว-ดำ";
  }
}

export function cloneBubblesForUndo(bubbles: TranslatedBubble[]): TranslatedBubble[] {
  return bubbles.map((b) => ({
    ...b,
    layoutAdjustment: b.layoutAdjustment ? { ...b.layoutAdjustment } : undefined,
    styleProfile: b.styleProfile ? { ...b.styleProfile } : undefined,
  }));
}

export function cloneBubblesWithStyleProfile(bubbles: TranslatedBubble[]): TranslatedBubble[] {
  return bubbles.map((b) => ({
    ...b,
    layoutAdjustment: b.layoutAdjustment ? { ...b.layoutAdjustment } : undefined,
    styleProfile: cloneTextStyleProfile(b.styleProfile),
  }));
}

export function applyBwContrastWithLayoutSync(
  bubbles: TranslatedBubble[],
  mode: BwContrastMode,
): TranslatedBubble[] {
  return applyBwContrastModeToBubbles(bubbles, mode).map((b) =>
    b.layoutAdjustment
      ? {
          ...b,
          layoutAdjustment: {
            ...b.layoutAdjustment,
            styleProfile: cloneTextStyleProfile(b.styleProfile),
          },
        }
      : b,
  );
}

export function buildAutoOrganizeOptions(
  mode: BubbleOrganizeMode,
  imageWidth: number,
  targetLangCode: string,
  textStyle: OverlayTextStyle | undefined,
  overrideUserModified: boolean,
) {
  const isXLarge = mode === "xlarge";
  const isOriginalMode = mode === "original";
  return {
    fontFamily: textStyle?.fontFamily,
    fontSizeMultiplier: textStyle?.fontSizeMultiplier || 1.0,
    locale: (targetLangCode === "en" ? "en" : "th") as "en" | "th",
    forceRealign: true,
    overrideUserModified,
    ...(isOriginalMode
      ? {
          constrainToOriginalBox: true,
          preserveOriginalPosition: true,
        }
      : isXLarge
        ? {
            minFontSize: Math.max(22, Math.round(imageWidth * 0.0195)),
            maxEnlargeRatio: 1.75,
          }
        : {}),
  };
}

export async function loadPageDimensions(
  pageUrl: string,
  bubbles: TranslatedBubble[],
  currentPageUrl?: string,
  cleanUrl?: string,
): Promise<{ iw: number; ih: number }> {
  if (currentPageUrl && pageUrl === currentPageUrl) {
    const hostImg = typeof document !== "undefined"
      ? (document.querySelector("#pageContainer img") as HTMLImageElement | null)
      : null;
    if (hostImg?.naturalWidth && hostImg?.naturalHeight) {
      return { iw: hostImg.naturalWidth, ih: hostImg.naturalHeight };
    }
  }
  const existingAdj = bubbles.find(
    (b) => b?.layoutAdjustment && b.layoutAdjustment.iw > 0 && b.layoutAdjustment.ih > 0,
  )?.layoutAdjustment;
  try {
    const probeImg = new Image();
    const isJsdom = typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent || "");
    const decoded = await new Promise<{ iw: number; ih: number } | null>((resolve) => {
      const finish = () => {
        if (probeImg.naturalWidth > 0 && probeImg.naturalHeight > 0) {
          resolve({ iw: probeImg.naturalWidth, ih: probeImg.naturalHeight });
        } else {
          resolve(null);
        }
      };
      probeImg.onload = finish;
      probeImg.onerror = () => resolve(null);
      probeImg.src = cleanUrl ?? pageUrl;
      if (probeImg.complete || isJsdom) {
        finish();
        return;
      }
      setTimeout(() => resolve(null), 300);
    });
    if (decoded) return decoded;
  } catch {}
  if (existingAdj) {
    return { iw: existingAdj.iw, ih: existingAdj.ih };
  }
  return { iw: 1200, ih: 1800 };
}

/**
 * Refines each bubble's detected box against the actual balloon shape in the
 * page image before organizing. The detection box is often tight or shifted,
 * which makes organized text land next to the balloon instead of inside it;
 * snapping measures the white balloon region from pixels instead. Any
 * failure keeps the detected boxes, so organize still works as before.
 */
export async function refineBubblesWithBalloonSnap(
  bubbles: TranslatedBubble[],
  imageUrl?: string,
): Promise<TranslatedBubble[]> {
  if (!imageUrl || typeof document === "undefined") return bubbles;
  try {
    const img = new Image();
    const isJsdom = typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent || "");
    const loaded = await new Promise<HTMLImageElement | null>((resolve) => {
      const finish = () => {
        resolve(img.naturalWidth > 0 ? img : null);
      };
      img.onload = finish;
      img.onerror = () => resolve(null);
      img.src = imageUrl;
      if (img.complete || isJsdom) {
        finish();
        return;
      }
      setTimeout(() => resolve(null), 300);
    });
    if (!loaded) return bubbles;
    const canvas = document.createElement("canvas");
    canvas.width = loaded.naturalWidth;
    canvas.height = loaded.naturalHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return bubbles;
    ctx.drawImage(loaded, 0, 0);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    canvas.width = 0;
    canvas.height = 0;
    const snapped = snapBoxesToImageBalloons(
      { data: pixels.data, width: pixels.width, height: pixels.height },
      boxesFromBubbles(bubbles),
    );
    let refinedCount = 0;
    const refined = bubbles.map((b, i) => {
      const next = snapped[i];
      if (!next) return b;
      refinedCount++;
      return { ...b, box: next };
    });
    if (refinedCount > 0) {
      console.info(`[BalloonSnap] refined ${refinedCount}/${bubbles.length} boxes from page pixels`);
    }
    return refined;
  } catch (err) {
    console.warn("Balloon snap skipped; keeping detected boxes:", err);
    return bubbles;
  }
}
