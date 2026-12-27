import {
  cloneTextStyleProfile,
  measureFootprintBackgroundLuminance,
} from "../colorMatching/resolveTextStyle";
import { sampleBubbleRegion, sampleRectRegion } from "../colorMatching/canvasSampler";
import { extractTextColors } from "../colorMatching/sampleTextColors";
import {
  applyNearbyStyleFallbacks,
  inferTextStyleCategory,
} from "../colorMatching/nearbyStyleFallback";
import {
  autoOrganizePageBubbles,
  detectBubbleCollisions,
  isCorruptedAutoAdjustment,
} from "../bubbleLayoutOptimizer";
import {
  bubbleKeyOf,
  syncPageOverlayAdjustments,
} from "./overlayAdjustmentStore";
import type { OverlayAdjustment, TranslatedBubble } from "./overlayTypes";

export interface EnrichAndOrganizePageBubblesOptions {
  real: TranslatedBubble[];
  img: HTMLImageElement;
  iw: number;
  ih: number;
  savedAdj: Record<string, OverlayAdjustment>;
  pageKey: string;
  autoOrganizeUnorganized?: boolean;
  resolvedFontFam: string;
  fontSizeMultiplier: number;
  wordWrapLocale: string;
}

export function enrichAndOrganizePageBubbles({
  real,
  img,
  iw,
  ih,
  savedAdj,
  pageKey,
  autoOrganizeUnorganized = false,
  resolvedFontFam,
  fontSizeMultiplier,
  wordWrapLocale,
}: EnrichAndOrganizePageBubblesOptions): void {
  if (img && (img.naturalWidth > 0 || img.width > 0)) {
    real.forEach((b) => {
      if (!b.styleProfile && b.box && b.box.length === 4 && !b.isInvalidBox) {
        const sample = sampleBubbleRegion(img, b.box);
        if (sample) {
          const profile = extractTextColors(sample);
          profile.category = inferTextStyleCategory(b);
          if (profile.source === "global" && !profile.fallbackReason) {
            profile.fallbackReason = "low-confidence";
          }
          b.styleProfile = profile;
        }
      }
    });
    applyNearbyStyleFallbacks(real);
  }

  // Auto-organize: detect and resolve any bubble collisions or unconstrained overlaps
  if (real.length > 0) {
    const hasCorrupted = real.some((b) => {
      const bKey = bubbleKeyOf(b);
      return (
        isCorruptedAutoAdjustment(b, iw, ih, b.layoutAdjustment) ||
        isCorruptedAutoAdjustment(b, iw, ih, savedAdj[bKey])
      );
    });
    if (hasCorrupted) {
      for (const b of real) {
        const bKey = bubbleKeyOf(b);
        const rescuedStyle =
          b.styleProfile ??
          b.layoutAdjustment?.styleProfile ??
          savedAdj[bKey]?.styleProfile;
        if (rescuedStyle && !b.styleProfile) {
          b.styleProfile = cloneTextStyleProfile(rescuedStyle);
        }
        if (b.layoutAdjustment && isCorruptedAutoAdjustment(b, iw, ih, b.layoutAdjustment)) {
          delete b.layoutAdjustment;
        }
        if (savedAdj[bKey] && isCorruptedAutoAdjustment(b, iw, ih, savedAdj[bKey])) {
          delete savedAdj[bKey];
        }
      }
    }
    const collisions = real.length > 1 ? detectBubbleCollisions(real, iw, ih) : [];
    const allAlreadyOrganized = real.every(
      (b) =>
        b.layoutAdjustment &&
        !isCorruptedAutoAdjustment(b, iw, ih, b.layoutAdjustment) &&
        (b.layoutAdjustment.userModified ||
          b.layoutAdjustment.isAutoOptimized ||
          typeof b.targetFontSize === "number"),
    );
    if (collisions.length > 0 || hasCorrupted || (autoOrganizeUnorganized && !allAlreadyOrganized)) {
      const organized = autoOrganizePageBubbles(real, iw, ih, {
        fontFamily: resolvedFontFam,
        fontSizeMultiplier,
        locale: wordWrapLocale,
      });
      for (let i = 0; i < real.length; i++) {
        const opt = organized.optimizedBubbles[i];
        if (opt && opt.layoutAdjustment) {
          real[i].layoutAdjustment = opt.layoutAdjustment;
          real[i].targetFontSize = opt.targetFontSize;
        }
      }
      if (hasCorrupted) {
        syncPageOverlayAdjustments(pageKey, real);
      }
    }
  }
}

export interface InitialBubbleLayout {
  bubbleId: string;
  legacyAdj: OverlayAdjustment | undefined;
  adj: OverlayAdjustment | undefined;
  adjSx: number;
  currentBx: number;
  currentBy: number;
  currentBw: number;
  currentBh: number;
  currentRotation: number;
  currentIsItalic: boolean;
  manualMinHeightPx: number | undefined;
  nextFallbackY2: number;
}

export function resolveInitialBubbleLayout(
  b: TranslatedBubble,
  iw: number,
  ih: number,
  savedAdj: Record<string, OverlayAdjustment>,
  fallbackY2: number,
): InitialBubbleLayout {
  let rawX = 50;
  let rawY = 50;
  let rawW = 20;
  let rawH = 10;
  let isInvalidBox = false;
  let nextFallbackY2 = fallbackY2;

  if (b.box && Array.isArray(b.box) && b.box.length === 4) {
    const [ymin, xmin, ymax, xmax] = b.box;
    if (
      typeof ymin === "number" &&
      typeof xmin === "number" &&
      typeof ymax === "number" &&
      typeof xmax === "number"
    ) {
      if (xmin === 0 && ymin === 0 && xmax === 1000 && ymax === 1000) {
        isInvalidBox = true;
      } else {
        rawX = (xmin + xmax) / 2 / 10;
        rawY = (ymin + ymax) / 2 / 10;
        rawW = Math.max(4, (xmax - xmin) / 10);
        rawH = Math.max(2, (ymax - ymin) / 10);
      }
    }
  }

  if (isInvalidBox) {
    rawX = 50;
    rawY = nextFallbackY2;
    nextFallbackY2 = nextFallbackY2 + 15 > 85 ? 8 : nextFallbackY2 + 12;
    rawW = 30;
    rawH = 15;
    b.isInvalidBox = true;
  }

  const bubbleId = bubbleKeyOf(b);
  const legacyBubbleId =
    b.id !== undefined
      ? `id-${b.id}`
      : `text-${(b.t || b.translated || "").slice(0, 10)}-${rawX.toFixed(1)}-${rawY.toFixed(1)}`;
  const rawLegacyAdj = savedAdj[bubbleId] ?? savedAdj[legacyBubbleId];
  const legacyAdj =
    rawLegacyAdj && !isCorruptedAutoAdjustment(b, iw, ih, rawLegacyAdj)
      ? rawLegacyAdj
      : undefined;
  if (b.layoutAdjustment && isCorruptedAutoAdjustment(b, iw, ih, b.layoutAdjustment)) {
    delete b.layoutAdjustment;
  }
  let adj = b.layoutAdjustment ?? legacyAdj;
  const hasSavedWidthFont = [b.targetFontSize, adj?.targetFontSize, legacyAdj?.targetFontSize].some(
    (targetFontSize) =>
      typeof targetFontSize === "number" &&
      Number.isFinite(targetFontSize) &&
      targetFontSize > 0,
  );

  // Repair layout adjustments inflated by the old frame-floor bug: a
  // saved legacy frame far larger than the detected bubble box balloons
  // the whole wrapper. Width-managed frames can grow legitimately with
  // wrapped content, so preserve those saved source-pixel dimensions.
  if (adj && !b.isInvalidBox && !hasSavedWidthFont) {
    const rawPxW = (rawW / 100) * iw;
    const rawPxH = (rawH / 100) * ih;
    if (adj.bw > rawPxW * 4 || adj.bh > rawPxH * 4) {
      const cx = Math.max(0, Math.min(iw, adj.bx + adj.bw / 2));
      const cy = Math.max(0, Math.min(ih, adj.by + adj.bh / 2));
      const repairedW = adj.bw > rawPxW * 4 ? rawPxW * 4 : adj.bw;
      const repairedH = adj.bh > rawPxH * 4 ? rawPxH * 4 : adj.bh;
      adj = {
        ...adj,
        bw: repairedW,
        bh: repairedH,
        bx: Math.max(0, Math.min(iw - repairedW, cx - repairedW / 2)),
        by: Math.max(0, Math.min(ih - repairedH, cy - repairedH / 2)),
      };
    }
  }

  if (legacyAdj?.fontSizeMultiplier !== undefined && b.fontSizeMultiplier === undefined) {
    b.fontSizeMultiplier = legacyAdj.fontSizeMultiplier;
  }
  if (legacyAdj?.targetFontSize !== undefined && b.targetFontSize === undefined) {
    b.targetFontSize = legacyAdj.targetFontSize;
  }
  if (adj?.targetFontSize !== undefined && b.targetFontSize === undefined) {
    b.targetFontSize = adj.targetFontSize;
  }
  if (adj?.fontFamily !== undefined && (b as { fontFamily?: string }).fontFamily === undefined) {
    (b as { fontFamily?: string }).fontFamily = adj.fontFamily;
  }
  if (adj?.align !== undefined && (b as { align?: string }).align === undefined) {
    (b as { align?: string }).align = adj.align;
  }
  if (adj?.isBold !== undefined && (b as { isBold?: boolean }).isBold === undefined) {
    (b as { isBold?: boolean }).isBold = adj.isBold;
  }
  if (adj?.strokeWidth !== undefined && (b as { strokeWidth?: number }).strokeWidth === undefined) {
    (b as { strokeWidth?: number }).strokeWidth = adj.strokeWidth;
  }
  if (adj?.boxFill !== undefined && (b as { boxFill?: string }).boxFill === undefined) {
    (b as { boxFill?: string }).boxFill = adj.boxFill;
  }
  if (adj?.opacity !== undefined && (b as { opacity?: number }).opacity === undefined) {
    (b as { opacity?: number }).opacity = adj.opacity;
  }
  if (adj?.warp !== undefined && b.warp === undefined) {
    b.warp = { ...adj.warp };
  }
  if (adj?.bubbleCategory !== undefined && b.bubbleCategory === undefined) {
    b.bubbleCategory = adj.bubbleCategory;
  }
  const persistedStyleProfile = adj?.styleProfile ?? legacyAdj?.styleProfile;
  if (
    persistedStyleProfile &&
    (persistedStyleProfile.bwContrastMode ||
      persistedStyleProfile.ownershipMode === "manual" ||
      persistedStyleProfile.source === "manual") &&
    !b.styleProfile?.bwContrastMode &&
    b.styleProfile?.ownershipMode !== "manual" &&
    b.styleProfile?.source !== "manual"
  ) {
    b.styleProfile = cloneTextStyleProfile(persistedStyleProfile);
  }

  const adjSx = adj?.isAutoOptimized && adj.iw > 0 ? iw / adj.iw : 1;
  const adjSy = adj?.isAutoOptimized && adj.ih > 0 ? ih / adj.ih : 1;
  const currentBx = adj ? adj.bx * adjSx : (rawX / 100) * iw - ((rawW / 100) * iw) / 2;
  const currentBy = adj ? adj.by * adjSy : (rawY / 100) * ih - ((rawH / 100) * ih) / 2;
  const currentBw = adj ? adj.bw * adjSx : (rawW / 100) * iw;
  const currentBh = adj ? adj.bh * adjSy : (rawH / 100) * ih;
  let currentRotation = adj?.rotation !== undefined ? adj.rotation : (b.rotation as number) || 0;
  if (currentRotation > 180) currentRotation -= 360;
  if (
    !adj?.userModified &&
    (Math.abs(Math.abs(currentRotation) - 90) <= 20 || Math.abs(Math.abs(currentRotation) - 270) <= 20)
  ) {
    currentRotation = 0;
    b.rotation = 0;
  }
  const currentIsItalic = Boolean(
    adj?.isItalic ?? legacyAdj?.isItalic ?? b.isItalic ?? b.italic ?? false,
  );
  b.isItalic = currentIsItalic;
  const manualMinHeightPx =
    typeof adj?.manualMinHeightPx === "number" && Number.isFinite(adj.manualMinHeightPx)
      ? Math.max(0, adj.manualMinHeightPx)
      : undefined;
  // The bubble object is the authoritative layout state; adopt a
  // proportional snapshot persisted in the legacy localStorage index so
  // reopen parity does not depend on the app-state round trip.
  if (!b.layoutSnapshot && !adj?.isAutoOptimized) {
    const persistedSnapshot = adj?.layoutSnapshot ?? legacyAdj?.layoutSnapshot;
    if (persistedSnapshot) b.layoutSnapshot = persistedSnapshot;
  }
  if (!b.warp && (adj?.warp || legacyAdj?.warp)) {
    b.warp = adj?.warp ?? legacyAdj?.warp;
  }

  return {
    bubbleId,
    legacyAdj,
    adj,
    adjSx,
    currentBx,
    currentBy,
    currentBw,
    currentBh,
    currentRotation,
    currentIsItalic,
    manualMinHeightPx,
    nextFallbackY2,
  };
}

export function sampleBubbleFootprintLuminance(
  b: TranslatedBubble,
  img: HTMLImageElement,
  rect: { x: number; y: number; width: number; height: number },
): void {
  // Measure actual rendered footprint luminance on the live background image (`img`, which is the cleaned image)
  // so bubbles whose original English white halo was erased by inpainting get their true dark/gray background luminance.
  if (
    img &&
    (img.naturalWidth > 0 || img.width > 0) &&
    b.styleProfile &&
    (b.styleProfile.bwContrastMode === "auto" ||
      (b.styleProfile.ownershipMode !== "manual" &&
        b.styleProfile.source !== "manual" &&
        !b.styleProfile.bwContrastMode))
  ) {
    const footprintSample = sampleRectRegion(img, rect);
    const footprint = measureFootprintBackgroundLuminance(footprintSample);
    if (
      footprint &&
      (footprint.isNonWhiteFootprint ||
        (typeof b.styleProfile.backgroundLuminance === "number" &&
          b.styleProfile.backgroundLuminance < 195))
    ) {
      b.styleProfile = {
        ...b.styleProfile,
        backgroundLuminance: footprint.backgroundLuminance,
        backgroundLuminanceSamples: footprint.backgroundLuminanceSamples,
      };
    }
  }
}
