import type { TranslatedBubble } from "@/lib/overlay/overlayTypes";
import { extractTextColors, rgbToHex } from "./sampleTextColors";
import { inferTextStyleCategory } from "./nearbyStyleFallback";
import {
  createDefaultStyleProfile,
  type ColorSampleRegion,
  type StyleSource,
  type TextGradientStyle,
  type TextShadowStyle,
  type TextStyleCategory,
  type TextStyleProfile,
} from "./types";
import {
  deriveSourceAccentColor,
  measureFootprintBackgroundLuminance,
  parseHexColor,
  rgbToHsl,
  strengthenSourceAccentOutline,
} from "./colorMathAndBwModes";

export interface ResolvedTextStyle {
  textColor: string;
  textOutline: string;
  /** Backward-compatible outline scale. */
  outlineWidth: number;
  /** Exact source-style outline presence. */
  hasOutline: boolean;
  /** Stroke width as a fraction of the rendered font size. */
  outlineWidthRatio: number;
  opacity: number;
  source: StyleSource;
  fillConfidence: number;
  outlineConfidence: number;
  fillGradient?: TextGradientStyle;
  shadow?: TextShadowStyle;
  glow?: TextShadowStyle;
  backgroundLuminance?: number;
  backgroundLuminanceSamples?: number[];
  backgroundColor?: string;
  isAdaptiveReadable?: boolean;
  readabilityHalo?: TextShadowStyle;
  backgroundPlate?: {
    color: string;
    opacity: number;
    paddingRatio?: number;
  };
  reviewRequired?: boolean;
}

export interface AdaptiveReadableOptions {
  backgroundLuminance?: number;
  backgroundColor?: string;
  backgroundLuminanceSamples?: number[];
  category?: TextStyleCategory;
  fillConfidence?: number;
  outlineConfidence?: number;
  preferredOutlineRatio?: number;
  requiresHaloEscalation?: boolean;
  requiresPlateEscalation?: boolean;
  sourceAccentColor?: string;
  sourceProfile?: TextStyleProfile;
}

export const STANDARD_TRANSLATED_TEXT_SHADOW: TextShadowStyle = Object.freeze({
  color: "#1e1e1e",
  opacity: 0.80,
  blurRatio: 0.15,
  offsetXRatio: 0.08,
  offsetYRatio: 0.08,
});

export const SUBTLE_ARTWORK_SHADOW: TextShadowStyle = Object.freeze({
  color: "#1e1e1e", opacity: .30, blurRatio: .06, offsetXRatio: .025, offsetYRatio: .025,
});

export function cloneStandardShadow(): TextShadowStyle {
  return { ...STANDARD_TRANSLATED_TEXT_SHADOW };
}

export function shouldUseMonochromeMangaStyle(
  profile: TextStyleProfile,
): boolean {
  return (
    profile.isMonochromePage === true &&
    (profile.monochromeConfidence ?? 0) >= 0.85
  );
}

export function selectAdaptiveReadableStyle(
  options: AdaptiveReadableOptions = {},
): ResolvedTextStyle {
  const samples = options.backgroundLuminanceSamples?.filter(
    (s) => typeof s === "number" && !isNaN(s),
  ) ?? [];

  let bgLum = options.backgroundLuminance;
  if (bgLum === undefined && samples.length > 0) {
    bgLum = samples.reduce((sum, s) => sum + s, 0) / samples.length;
  }
  if (bgLum === undefined && options.backgroundColor) {
    const rgb = parseHexColor(options.backgroundColor);
    if (rgb) {
      bgLum = 0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b;
    }
  }

  const defaultOutlineRatio = options.category === "overlay_subtitle" ? 0.18 : 0.12;
  let outlineWidthRatio = options.preferredOutlineRatio ?? defaultOutlineRatio;

  const isDarkBg = bgLum !== undefined ? bgLum < 150 : (options.category === "overlay_subtitle");

  // White Fill Policy: All readable and adaptive fallback modes strictly use 100% Pure White Fill (#ffffff).
  const textColor = "#ffffff";
  let textOutline: string;

  // Source-Colored Outline with Hue Preservation & Safe Dark Outline Fallback
  const sourceProfile = options.sourceProfile;
  const sourceColorRejected = Boolean(
    sourceProfile &&
    (sourceProfile.evidenceState === "rejected" ||
      sourceProfile.fallbackReason === "background-contamination" ||
      sourceProfile.fallbackReason === "insufficient-evidence" ||
      (sourceProfile.fillConfidence ?? 0) < 0.65),
  );
  const accentColor = sourceColorRejected
    ? undefined
    : options.sourceAccentColor ?? deriveSourceAccentColor(sourceProfile);
  if (accentColor) {
    const rgb = parseHexColor(accentColor);
    if (!rgb) {
      textOutline = "#000000";
    } else {
      const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
      // If the accent is neutral/gray (low saturation) or extremely light:
      if (hsl.s < 0.12) {
        // Low chroma / gray: on white text, light gray has zero contrast -> safe dark outline
        textOutline = hsl.l > 0.4 ? "#000000" : rgbToHex(rgb.r, rgb.g, rgb.b);
      } else {
        // Chromatic accent: strengthen outline for white text
        textOutline = strengthenSourceAccentOutline(accentColor, "#ffffff");
      }
    }
  } else {
    // No reliable source accent detected -> Safe Dark Outline
    textOutline = "#000000";
  }

  // Outline Escalation for Mixed or Difficult Backgrounds:
  if (samples.length > 0 && options.preferredOutlineRatio === undefined) {
    const sorted = [...samples].sort((a, b) => a - b);
    const minLum = sorted[0];
    const maxLum = sorted[sorted.length - 1];
    const p15 = sorted[Math.floor(sorted.length * 0.15)];
    const p85 = sorted[Math.floor(sorted.length * 0.85)];

    const isMixed = (maxLum - minLum >= 90) || (minLum < 80 && maxLum > 160);
    const hasWeakRegion = isDarkBg
      ? (p85 > 175 || maxLum >= 210)
      : (p15 < 50 || minLum <= 35);

    if (isMixed || hasWeakRegion) {
      outlineWidthRatio = Math.min(0.20, Math.max(0.16, defaultOutlineRatio + 0.05));
    }
  }

  // ADR 0015: automatic readability never adds a per-region halo. The
  // uniform proportional shadow is the only automatic shadow treatment.
  const readabilityHalo: TextShadowStyle | undefined = undefined;

  let backgroundPlate: { color: string; opacity: number; paddingRatio?: number } | undefined = undefined;
  let reviewRequired = options.sourceProfile?.reviewRequired ?? false;

  if (options.requiresPlateEscalation) {
    if (options.category === "overlay_subtitle") {
      backgroundPlate = {
        color: "#000000",
        opacity: 0.70,
        paddingRatio: 0.15,
      };
    } else {
      reviewRequired = true;
    }
  }

  return {
    textColor,
    textOutline,
    outlineWidth: 1.0,
    hasOutline: true,
    outlineWidthRatio,
    opacity: 1.0,
    source: "fallback",
    fillConfidence: options.fillConfidence ?? 1.0,
    outlineConfidence: options.outlineConfidence ?? 1.0,
    backgroundLuminance: bgLum,
    backgroundLuminanceSamples: samples.length > 0 ? samples : undefined,
    backgroundColor: options.backgroundColor,
    isAdaptiveReadable: true,
    readabilityHalo,
    backgroundPlate,
    reviewRequired: reviewRequired ? true : undefined,
    glow: undefined,
    shadow: cloneStandardShadow(),
  };
}

export function recomputeAdaptiveReadableOnLayoutCommit(
  bubble: TranslatedBubble,
  backgroundSample?: ColorSampleRegion | null,
): TranslatedBubble {
  const profile = bubble.styleProfile;
  if (profile?.source === "manual" || profile?.ownershipMode === "manual") {
    return bubble;
  }

  if (
    backgroundSample &&
    backgroundSample.rgba &&
    backgroundSample.width > 0 &&
    backgroundSample.height > 0
  ) {
    const extracted = extractTextColors(backgroundSample);
    const footprint = measureFootprintBackgroundLuminance(backgroundSample);
    const newBgLum = footprint?.isNonWhiteFootprint
      ? footprint.backgroundLuminance
      : extracted.backgroundLuminance;
    const newBgSamples = footprint?.isNonWhiteFootprint
      ? footprint.backgroundLuminanceSamples
      : extracted.backgroundLuminanceSamples;
    const newBgColor = extracted.backgroundColor;

    const ownershipMode =
      profile?.ownershipMode ?? (profile?.source === "auto" ? "auto" : "auto");

    const category = profile?.category ?? inferTextStyleCategory(bubble);

    const adaptive = selectAdaptiveReadableStyle({
      backgroundLuminance: newBgLum,
      backgroundLuminanceSamples: newBgSamples,
      backgroundColor: newBgColor,
      category,
      fillConfidence: profile?.fillConfidence,
      outlineConfidence: profile?.outlineConfidence,
      requiresHaloEscalation: profile?.requiresHaloEscalation,
      requiresPlateEscalation: profile?.requiresPlateEscalation,
      sourceProfile: profile,
    });

    const isFallbackOrReadable =
      ownershipMode === "readable" ||
      profile?.source === "fallback" ||
      profile?.evidenceState === "rejected";

    bubble.styleProfile = {
      ...(profile ?? createDefaultStyleProfile("auto")),
      ownershipMode,
      backgroundLuminance: newBgLum,
      backgroundLuminanceSamples: newBgSamples,
      backgroundColor: newBgColor,
      isAdaptiveReadable: true,
      ...(isFallbackOrReadable
        ? {
            fill: adaptive.textColor,
            outline: adaptive.textOutline,
            hasOutline: adaptive.hasOutline,
            outlineWidthRatio: adaptive.outlineWidthRatio,
            outlineWidth: adaptive.outlineWidth,
            source: "fallback",
            backgroundPlate: adaptive.backgroundPlate,
            reviewRequired: adaptive.reviewRequired,
          }
        : {}),
    };
  }

  return bubble;
}

/**
 * Applies a high-contrast B&W readability preset ("black_on_white", "white_on_black",
 * "pure_black", or "auto") to a single bubble and returns a new bubble clone.
 */
