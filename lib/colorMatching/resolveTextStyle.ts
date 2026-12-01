import type { OverlayTextStyle, TranslatedBubble } from "@/lib/translationOverlay";
import { inferTextStyleCategory } from "./nearbyStyleFallback";
import { colorDistance, extractTextColors, rgbToHex } from "./sampleTextColors";
import {
  createDefaultStyleProfile,
  type BwContrastMode,
  type ColorSampleRegion,
  type StyleSource,
  type TextGradientStyle,
  type TextShadowStyle,
  type TextStyleCategory,
  type TextStyleProfile,
} from "./types";
import {
  calculateColorLuminance,
  cloneTextStyleProfile,
  deriveSourceAccentColor,
  isChromatic,
  measureFootprintBackgroundLuminance,
  parseHexColor,
  rgbToHsl,
  strengthenSourceAccentOutline,
} from "./colorMathAndBwModes";

export {
  calculateColorLuminance,
  classifyAccentLuminance,
  cloneTextStyleProfile,
  deriveSourceAccentColor,
  isChromatic,
  measureFootprintBackgroundLuminance,
  preserveManualStyleProfiles,
  strengthenSourceAccentOutline,
  type AccentLuminanceClass,
  type FootprintLuminanceMeasurement,
} from "./colorMathAndBwModes";

export interface ResolveStyleOptions {
  autoMatchColors?: boolean;
  autoMatchOutline?: boolean;
  /** High-confidence threshold. Medium-confidence profiles must be re-analyzed before rendering. */
  minConfidence?: number;
}

/** Derived render caches from earlier policies must be regenerated. */
export const TEXT_RENDER_POLICY_VERSION = "subtle-artwork-shadow-v1";

function usesAutomaticShadowPolicy(bubble: TranslatedBubble): boolean {
  const profile = bubble.styleProfile;
  if (profile?.bwContrastMode) return false;
  return !bubble.deleted && profile?.source !== "manual" && profile?.ownershipMode !== "manual" &&
    profile?.ownershipMode !== "source_faithful";
}

/** Presentation eligibility is separate from source ink/contour measurements. */
export function usesAutoWhiteArtwork(bubble: TranslatedBubble): boolean {
  const profile = bubble.styleProfile;
  if (!profile || bubble.deleted || profile.source === "manual" ||
      (profile.ownershipMode && profile.ownershipMode !== "auto") ||
      profile.bwContrastMode) return false;
  const category = inferTextStyleCategory(bubble);
  if (category === "overlay_subtitle") return true;
  if (shouldUseMonochromeMangaStyle(profile)) return false;
  return isChromatic(profile.fill) || isChromatic(profile.outline) ||
    isChromatic(profile.sourceAccentColor) ||
    (profile.evidenceState === "admitted" && (profile.fillConfidence ?? 1) >= .80 &&
      typeof profile.backgroundLuminance === "number" && profile.backgroundLuminance < 160);
}

/** Policies affecting stored presentation, including explicit monochrome modes. */
export function needsWhiteArtworkPolicyRefresh(bubble: TranslatedBubble): boolean {
  const profile = bubble.styleProfile;
  return usesAutomaticShadowPolicy(bubble) || usesAutoWhiteArtwork(bubble) || !!(profile && !bubble.deleted && profile.source !== "manual" &&
    (profile.ownershipMode === "readable" || profile.ownershipMode === "source_faithful") &&
    shouldUseMonochromeMangaStyle(profile));
}

function resolveAutoWhiteArtwork(profile: TextStyleProfile, category: TextStyleCategory, minConfidence: number): ResolvedTextStyle {
  const trusted = profile.evidenceState === "admitted" && (profile.fillConfidence ?? 1) >= minConfidence &&
    !["background-contamination", "insufficient-evidence", "low-readability"].includes(profile.fallbackReason ?? "");
  // The sampled ink may actually be a contour. Either role supplies the same accent,
  // without requiring source outline confidence for a detected colored interior.
  const accent = trusted
    ? (isChromatic(profile.fill, profile.backgroundColor) ? profile.fill
      : isChromatic(profile.sourceAccentColor, profile.backgroundColor) ? profile.sourceAccentColor
      : profile.hasOutline && (profile.outlineConfidence ?? 1) >= minConfidence &&
          isChromatic(profile.outline, profile.backgroundColor) ? profile.outline
      : undefined)
    : undefined;
  const outline = accent
    ? (calculateColorLuminance(accent) >= 160 ? strengthenSourceAccentOutline(accent, "#ffffff") : accent)
    : "#000000";
  const adaptive = selectAdaptiveReadableStyle({
    category, backgroundLuminance: profile.backgroundLuminance,
    backgroundLuminanceSamples: profile.backgroundLuminanceSamples,
    backgroundColor: profile.backgroundColor, requiresPlateEscalation: profile.requiresPlateEscalation,
    sourceProfile: profile,
  });
  return {
    ...adaptive,
    textColor: "#ffffff", textOutline: outline, hasOutline: true, outlineWidth: 1,
    outlineWidthRatio: Math.max(adaptive.outlineWidthRatio, category === "overlay_subtitle" ? .18 : .13,
      Math.min(.25, profile.outlineWidthRatio ?? 0)),
    opacity: profile.opacity ?? 1, source: trusted ? profile.source : "fallback",
    fillConfidence: profile.fillConfidence ?? 1,
    outlineConfidence: accent ? (isChromatic(profile.fill, profile.backgroundColor) || accent === profile.sourceAccentColor
      ? profile.fillConfidence ?? 1 : profile.outlineConfidence ?? 1) : 0,
    shadow: cloneStandardShadow(), isAdaptiveReadable: true,
    backgroundLuminance: profile.backgroundLuminance,
    backgroundLuminanceSamples: profile.backgroundLuminanceSamples,
    backgroundColor: profile.backgroundColor,
    reviewRequired: adaptive.reviewRequired || (!trusted && !adaptive.backgroundPlate) ? true : undefined,
  };
}

export function usesAutoSourceFill(bubble: TranslatedBubble, minConfidence = 0.80): boolean {
  const profile = bubble.styleProfile;
  return !!profile && !bubble.deleted &&
    profile.source === "auto" &&
    (!profile.ownershipMode || profile.ownershipMode === "auto") &&
    profile.evidenceState === "admitted" &&
    (profile.fillConfidence ?? 1) >= minConfidence &&
    !shouldUseMonochromeMangaStyle(profile) &&
    !["background-contamination", "insufficient-evidence", "low-readability"].includes(profile.fallbackReason ?? "");
}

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

function cloneStandardShadow(): TextShadowStyle {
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

const GLOBAL_OUTLINE_RATIO = 0.13;

function resolveOutlinePresence(profile: TextStyleProfile): boolean {
  // Manual user styles take precedence: if user explicitly sets hasOutline to false or outlineWidth to 0, respect it.
  if (profile.ownershipMode === "manual" || profile.source === "manual") {
    if (profile.hasOutline !== undefined) return profile.hasOutline;
    if (profile.outlineWidthRatio !== undefined) return profile.outlineWidthRatio > 0;
    if (profile.outlineWidth !== undefined) return profile.outlineWidth > 0;
    return true;
  }
  // ADR 0012: Validated source profiles preserve authored outline presence or absence (including legitimate no-outline)
  if (profile.evidenceState === "admitted" || profile.source === "auto") {
    if (profile.hasOutline !== undefined) return profile.hasOutline;
    if (profile.outlineWidthRatio !== undefined) return profile.outlineWidthRatio > 0;
    if (profile.outlineWidth !== undefined) return profile.outlineWidth > 0;
  }
  // Fallback / unverified styles always have an outline
  return true;
}

function resolveOutlineRatio(profile: TextStyleProfile, hasOutline: boolean): number {
  if (!hasOutline) return 0;
  if (typeof profile.outlineWidthRatio === "number" && profile.outlineWidthRatio > 0) {
    return Math.max(0, Math.min(0.5, profile.outlineWidthRatio));
  }
  const scale = (typeof profile.outlineWidth === "number" && profile.outlineWidth > 0)
    ? profile.outlineWidth
    : 1.0;
  return GLOBAL_OUTLINE_RATIO * scale;
}

function globalResolvedStyle(
  globalStyle: OverlayTextStyle,
  fillConfidence = 1,
  outlineConfidence = 1,
): ResolvedTextStyle {
  return {
    textColor: globalStyle.textColor || "#000000",
    textOutline: globalStyle.textOutline || "#ffffff",
    outlineWidth: 1.0,
    hasOutline: true,
    outlineWidthRatio: GLOBAL_OUTLINE_RATIO,
    opacity: 1.0,
    source: "global",
    fillConfidence,
    outlineConfidence,
    shadow: cloneStandardShadow(),
  };
}

function resolvedFromProfile(
  profile: TextStyleProfile,
  globalStyle: OverlayTextStyle,
): ResolvedTextStyle {
  const isManual = profile.ownershipMode === "manual" || profile.source === "manual";
  const isValidatedSource = profile.evidenceState === "admitted";
  const hasOutline = resolveOutlinePresence(profile);
  const outlineWidthRatio = hasOutline
    ? resolveOutlineRatio(profile, hasOutline)
    : 0;

  const textColor = profile.fill || globalStyle.textColor || "#000000";
  let textOutline = hasOutline
    ? profile.outline || globalStyle.textOutline || "#ffffff"
    : globalStyle.textOutline || "#ffffff";

  // Readable/unverified styles may strengthen an unsafe outline, but a validated
  // source profile must keep the authored outline exactly as admitted.
  if (hasOutline && !isManual && !isValidatedSource) {
    const rgbFill = parseHexColor(textColor);
    const rgbOutline = parseHexColor(textOutline);
    const dist = rgbFill && rgbOutline
      ? colorDistance(rgbFill.r, rgbFill.g, rgbFill.b, rgbOutline.r, rgbOutline.g, rgbOutline.b)
      : 0;

    if (dist < 35 || textOutline.toLowerCase() === textColor.toLowerCase()) {
      const bgLum = profile.backgroundLuminance;
      const fillLum = rgbFill ? 0.299 * rgbFill.r + 0.587 * rgbFill.g + 0.114 * rgbFill.b : 0;
      if (typeof bgLum === "number") {
        textOutline = bgLum < 140 ? "#ffffff" : (fillLum > 140 ? "#000000" : "#ffffff");
      } else {
        textOutline = fillLum > 140 ? "#000000" : "#ffffff";
      }
    }
  }

  return {
    textColor,
    textOutline,
    outlineWidth: hasOutline ? profile.outlineWidth ?? 1.0 : 0,
    hasOutline,
    outlineWidthRatio: hasOutline ? outlineWidthRatio : 0,
    opacity: profile.opacity ?? 1.0,
    source: profile.source,
    fillConfidence: profile.fillConfidence ?? 1.0,
    outlineConfidence: profile.outlineConfidence ?? 1.0,
    fillGradient: profile.fillGradient,
    shadow: isManual && profile.manualShadowMode === "off"
      ? undefined
      : cloneStandardShadow(),
    glow: undefined,
    readabilityHalo: undefined,
    reviewRequired: profile.reviewRequired ? true : undefined,
  };
}

function overlaySubtitleReadableFallback(
  fillConfidence = 1,
  outlineConfidence = 1,
): ResolvedTextStyle {
  return {
    textColor: "#ffffff",
    textOutline: "#000000",
    outlineWidth: 1.0,
    hasOutline: true,
    outlineWidthRatio: 0.18,
    opacity: 1.0,
    source: "fallback",
    fillConfidence,
    outlineConfidence,
    shadow: cloneStandardShadow(),
  };
}

export function validateOverlaySubtitleReadability(
  fill: string,
  outline: string,
  hasOutline: boolean,
): boolean {
  if (!hasOutline) return false;
  const rgbFill = parseHexColor(fill);
  const rgbOutline = parseHexColor(outline);
  if (!rgbFill || !rgbOutline) return false;
  const dist = colorDistance(
    rgbFill.r,
    rgbFill.g,
    rgbFill.b,
    rgbOutline.r,
    rgbOutline.g,
    rgbOutline.b,
  );
  return dist >= 60;
}

function resolveBubbleTextStyleBase(
  bubble: TranslatedBubble,
  globalStyle: OverlayTextStyle = {},
  options: ResolveStyleOptions = {},
): ResolvedTextStyle {
  const minConfidence = options.minConfidence ?? 0.80;
  const autoMatchEnabled = options.autoMatchColors ?? true;
  const profile = bubble.styleProfile as TextStyleProfile | undefined;
  const category = inferTextStyleCategory(bubble);

  if (!profile) {
    if (category === "overlay_subtitle") {
      return overlaySubtitleReadableFallback(1, 1);
    }
    return globalResolvedStyle(globalStyle);
  }

  const fillConf = profile.fillConfidence ?? 1.0;
  const outlineConf = profile.outlineConfidence ?? 1.0;

  // Explicit B&W Contrast Modes (ดำ-ขาว / ขาว-ดำ / ดำล้วน)
  if (profile.bwContrastMode === "black_on_white") {
    return {
      textColor: "#000000",
      textOutline: "#ffffff",
      outlineWidth: 1.0,
      hasOutline: true,
      outlineWidthRatio: 0.24,
      opacity: profile.opacity ?? 1.0,
      source: "manual",
      fillConfidence: 1.0,
      outlineConfidence: 1.0,
      shadow: undefined,
      glow: undefined,
      readabilityHalo: undefined,
      backgroundLuminance: profile.backgroundLuminance,
      backgroundLuminanceSamples: profile.backgroundLuminanceSamples,
      backgroundColor: profile.backgroundColor,
      isAdaptiveReadable: true,
    };
  }
  if (profile.bwContrastMode === "white_on_black") {
    return {
      textColor: "#ffffff",
      textOutline: "#000000",
      outlineWidth: 1.0,
      hasOutline: true,
      outlineWidthRatio: 0.22,
      opacity: profile.opacity ?? 1.0,
      source: "manual",
      fillConfidence: 1.0,
      outlineConfidence: 1.0,
      shadow: undefined,
      glow: undefined,
      readabilityHalo: undefined,
      backgroundLuminance: profile.backgroundLuminance,
      backgroundLuminanceSamples: profile.backgroundLuminanceSamples,
      backgroundColor: profile.backgroundColor,
      isAdaptiveReadable: true,
    };
  }
  if (profile.bwContrastMode === "pure_black") {
    return {
      textColor: "#000000",
      textOutline: "#ffffff",
      outlineWidth: 0,
      hasOutline: false,
      outlineWidthRatio: 0,
      opacity: profile.opacity ?? 1.0,
      source: "manual",
      fillConfidence: 1.0,
      outlineConfidence: 1.0,
      shadow: undefined,
      glow: undefined,
      readabilityHalo: undefined,
      backgroundLuminance: profile.backgroundLuminance,
      backgroundLuminanceSamples: profile.backgroundLuminanceSamples,
      backgroundColor: profile.backgroundColor,
      isAdaptiveReadable: false,
    };
  }

  // Manual user styling is authoritative until the user explicitly returns to Auto/Original.
  // This is the only mode allowed to override the monochrome page policy.
  if (profile.ownershipMode === "manual" || profile.source === "manual") {
    return resolvedFromProfile(profile, globalStyle);
  }

  // Auto artwork has white interiors by user policy, independent of which
  // source color was sampled as fill. Explicit Original/Readable remain owned.
  if (autoMatchEnabled && usesAutoWhiteArtwork(bubble)) {
    return resolveAutoWhiteArtwork(profile, category, minConfidence);
  }

  // Confirmed monochrome pages (or explicit bwContrastMode === "auto"):
  // Pure black text without outline/shadow inside clean white speech balloons (ADR 0016),
  // and high-contrast B&W outline when sitting over dark, gray screentone, or mixed backgrounds.
  if (
    profile.bwContrastMode === "auto" ||
    (profile.ownershipMode !== "readable" &&
      profile.ownershipMode !== "source_faithful" &&
      shouldUseMonochromeMangaStyle(profile))
  ) {
    const bgLum = profile.backgroundLuminance;
    const validSamples = (profile.backgroundLuminanceSamples ?? []).filter(
      (s): s is number => typeof s === "number" && !Number.isNaN(s),
    );
    const sortedSamples = [...validSamples].sort((a, b) => a - b);
    const minSample = sortedSamples[0];
    const maxSample = sortedSamples[sortedSamples.length - 1];
    const p20 =
      sortedSamples.length > 0
        ? sortedSamples[Math.floor(sortedSamples.length * 0.20)]
        : undefined;
    const p80 =
      sortedSamples.length > 0
        ? sortedSamples[Math.floor(sortedSamples.length * 0.80)]
        : undefined;

    const isMixedBg =
      sortedSamples.length >= 2 &&
      ((maxSample - minSample >= 80 && (p20 ?? minSample) < 155) ||
        (p20 !== undefined && p20 < 150));
    const isDarkOrGrayBg = typeof bgLum === "number" && bgLum < 170;
    const needsContrastOutline = isDarkOrGrayBg || isMixedBg;

    const useInvertedWhiteOnBlack =
      profile.bwContrastMode === "auto" &&
      typeof bgLum === "number" &&
      bgLum <= 65 &&
      (p80 === undefined || p80 <= 115);

    const textColor = useInvertedWhiteOnBlack ? "#ffffff" : "#000000";
    const textOutline = useInvertedWhiteOnBlack ? "#000000" : "#ffffff";
    const hasOutline = useInvertedWhiteOnBlack || needsContrastOutline;
    const outlineWidthRatio = hasOutline ? 0.22 : 0;

    return {
      textColor,
      textOutline,
      outlineWidth: hasOutline ? 1.0 : 0,
      hasOutline,
      outlineWidthRatio,
      opacity: profile.opacity ?? 1.0,
      source: profile.source ?? "auto",
      fillConfidence: fillConf,
      outlineConfidence: outlineConf,
      fillGradient: undefined,
      shadow: undefined,
      glow: undefined,
      readabilityHalo: undefined,
      backgroundLuminance: profile.backgroundLuminance,
      backgroundLuminanceSamples: profile.backgroundLuminanceSamples,
      backgroundColor: profile.backgroundColor,
      isAdaptiveReadable: hasOutline,
      reviewRequired: profile.reviewRequired ? true : undefined,
    };
  }

  // Explicit user-selected readable preset.
  if (profile.ownershipMode === "readable") {
    return selectAdaptiveReadableStyle({
      backgroundLuminance: profile.backgroundLuminance,
      backgroundLuminanceSamples: profile.backgroundLuminanceSamples,
      backgroundColor: profile.backgroundColor,
      category,
      fillConfidence: fillConf,
      outlineConfidence: outlineConf,
      requiresHaloEscalation: profile.requiresHaloEscalation,
      requiresPlateEscalation: profile.requiresPlateEscalation,
      sourceProfile: profile,
    });
  }

  // Explicit Source-faithful mode for non-monochrome pages.
  if (profile.ownershipMode === "source_faithful") {
    return resolvedFromProfile(profile, globalStyle);
  }

  // If candidate was rejected by evidence gate or background contamination,
  // do not render the rejected candidate color; degrade safely to adaptive readable fallback.
  if (
    profile.evidenceState === "rejected" ||
    profile.fallbackReason === "background-contamination" ||
    profile.fallbackReason === "insufficient-evidence" ||
    profile.fallbackReason === "low-readability"
  ) {
    return selectAdaptiveReadableStyle({
      backgroundLuminance: profile.backgroundLuminance,
      backgroundLuminanceSamples: profile.backgroundLuminanceSamples,
      backgroundColor: profile.backgroundColor,
      category,
      fillConfidence: fillConf,
      outlineConfidence: outlineConf,
      requiresHaloEscalation: profile.requiresHaloEscalation,
      requiresPlateEscalation: profile.requiresPlateEscalation,
      sourceProfile: profile,
    });
  }

  // Confident source evidence owns the original fill in Auto. Explicit readable
  // and rejected evidence were handled above; uncertain profiles still adapt.
  if (
    autoMatchEnabled &&
    usesAutoSourceFill(bubble, minConfidence)
  ) {
    return resolvedFromProfile(profile, globalStyle);
  }

  // Overlay Subtitle readability validation:
  // On variable artwork, overlay subtitles require explicit outline and adequate contrast
  if (category === "overlay_subtitle") {
    const hasSourceOutline = resolveOutlinePresence(profile);
    const outlineColor = profile.outline || profile.fill || "#000000";
    const fillColor = profile.fill || "#ffffff";
    const isReadable = validateOverlaySubtitleReadability(
      fillColor,
      outlineColor,
      hasSourceOutline,
    );
    if (!isReadable) {
      return selectAdaptiveReadableStyle({
        backgroundLuminance: profile.backgroundLuminance,
        backgroundLuminanceSamples: profile.backgroundLuminanceSamples,
        backgroundColor: profile.backgroundColor,
        category: "overlay_subtitle",
        fillConfidence: fillConf,
        outlineConfidence: outlineConf,
        requiresHaloEscalation: profile.requiresHaloEscalation,
        requiresPlateEscalation: profile.requiresPlateEscalation,
        sourceProfile: profile,
      });
    }
  }

  if (!autoMatchEnabled) {
    if (category === "overlay_subtitle") {
      return overlaySubtitleReadableFallback(fillConf, outlineConf);
    }
    return globalResolvedStyle(globalStyle, fillConf, outlineConf);
  }

  // Nearby fallback is already constrained by category and is deliberately usable
  // below the high-confidence source threshold. Exact auto profiles require >= 0.80.
  const isEligible = profile.source === "fallback" || fillConf >= minConfidence;
  if (!isEligible) {
    if (category === "overlay_subtitle") {
      return overlaySubtitleReadableFallback(fillConf, outlineConf);
    }
    return globalResolvedStyle(globalStyle, fillConf, outlineConf);
  }

  // 1. Decorative SFX (onomatopoeia sound effects) admitted with authored effects remain source-faithful
  if (category === "sfx" && profile.evidenceState === "admitted") {
    return resolvedFromProfile(profile, globalStyle);
  }

  // 2. Standard dark dialogue in a white speech balloon remains dark text
  const rgbFill = parseHexColor(profile.fill || "#000000");
  const fillLum = rgbFill ? 0.299 * rgbFill.r + 0.587 * rgbFill.g + 0.114 * rgbFill.b : 0;
  const isDarkAchromatic = rgbFill
    ? fillLum < 60 && Math.max(rgbFill.r, rgbFill.g, rgbFill.b) - Math.min(rgbFill.r, rgbFill.g, rgbFill.b) < 25
    : true;
  const isWhiteBalloon = typeof profile.backgroundLuminance === "number" && profile.backgroundLuminance >= 160;

  if (isDarkAchromatic && isWhiteBalloon) {
    return resolvedFromProfile(profile, globalStyle);
  }

  // 3. Authored high-contrast dark outline around bright fills (e.g. yellow subtitle with solid black outline)
  const hasSourceOutline = resolveOutlinePresence(profile);
  const rgbOutline = parseHexColor(profile.outline || "");
  const outlineFillDist = rgbFill && rgbOutline
    ? colorDistance(rgbFill.r, rgbFill.g, rgbFill.b, rgbOutline.r, rgbOutline.g, rgbOutline.b)
    : 0;
  if (
    category === "overlay_subtitle" &&
    hasSourceOutline &&
    outlineFillDist >= 120 &&
    rgbOutline &&
    0.299 * rgbOutline.r + 0.587 * rgbOutline.g + 0.114 * rgbOutline.b < 40
  ) {
    return resolvedFromProfile(profile, globalStyle);
  }

  // 4. White text with chromatic or dark outline (already white fill)
  if (profile.fill?.toLowerCase() === "#ffffff") {
    return resolvedFromProfile(profile, globalStyle);
  }

  // 5. White Fill + Source-Colored Outline Architecture (white-fill-source-outline-plan.md)
  // For all chromatic or artwork text in Auto mode:
  // Strictly enforce 100% Pure White Fill (#ffffff) and map the detected source color to outline.
  // Preserve neon / diffuse glow (Option A) if detected from original manga artwork.
  const accentColor = profile.sourceAccentColor ?? deriveSourceAccentColor(profile);
  if (accentColor || isChromatic(profile.fill) || isChromatic(profile.outline)) {
    const effectiveAccent = accentColor ?? (isChromatic(profile.fill) ? profile.fill : profile.outline);
    const sourceColorConfidence = Math.min(
      profile.fillConfidence ?? 0,
      profile.outlineConfidence ?? profile.fillConfidence ?? 0,
    );
    const useSourceOutline = Boolean(
      effectiveAccent &&
      sourceColorConfidence >= 0.80 &&
      profile.evidenceState === "admitted",
    );
    const strengthenedOutline = useSourceOutline && effectiveAccent
      ? effectiveAccent
      : effectiveAccent && sourceColorConfidence >= 0.65
        ? strengthenSourceAccentOutline(effectiveAccent, "#ffffff")
        : "#000000";

    const defaultOutlineRatio = category === "overlay_subtitle" ? 0.18 : 0.13;
    const outlineRatio = Math.max(
      defaultOutlineRatio,
      resolveOutlineRatio(profile, true),
    );

    return {
      textColor: "#ffffff",
      textOutline: strengthenedOutline,
      outlineWidth: profile.outlineWidth ?? 1.0,
      hasOutline: true,
      outlineWidthRatio: outlineRatio,
      opacity: profile.opacity ?? 1.0,
      source: profile.source ?? "auto",
      fillConfidence: fillConf,
      outlineConfidence: outlineConf,
      fillGradient: undefined,
      shadow: cloneStandardShadow(),
      glow: undefined,
      readabilityHalo: undefined,
      backgroundLuminance: profile.backgroundLuminance,
      backgroundLuminanceSamples: profile.backgroundLuminanceSamples,
      backgroundColor: profile.backgroundColor,
      isAdaptiveReadable: true,
      reviewRequired: profile.reviewRequired ? true : undefined,
    };
  }

  return resolvedFromProfile(profile, globalStyle);
}

/** Apply one presentation shadow rule to every preview and export resolution. */
export function resolveBubbleTextStyle(
  bubble: TranslatedBubble,
  globalStyle: OverlayTextStyle = {},
  options: ResolveStyleOptions = {},
): ResolvedTextStyle {
  const style = resolveBubbleTextStyleBase(bubble, globalStyle, options);
  if (!usesAutomaticShadowPolicy(bubble)) return style;
  const profile = bubble.styleProfile;
  const category = inferTextStyleCategory(bubble);
  const monochrome = profile && shouldUseMonochromeMangaStyle(profile) &&
    profile.ownershipMode !== "readable" && category !== "overlay_subtitle" && category !== "sfx";
  const artwork = !monochrome && (category === "overlay_subtitle" || category === "sfx" ||
    (category === "unknown" && !!profile && (isChromatic(profile.fill) || isChromatic(profile.outline) ||
      isChromatic(profile.sourceAccentColor) ||
      (typeof profile.backgroundLuminance === "number" && profile.backgroundLuminance < 160))));
  return { ...style, shadow: artwork ? { ...SUBTLE_ARTWORK_SHADOW } : undefined };
}

/**
 * Recomputes Adaptive Readable style when a bubble layout change commits
 * (move, resize, text edit), without dragging/resizing per-frame flicker.
 * Manual user styling is 100% authoritative and is NEVER mutated.
 */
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
export function applyBwContrastModeToBubble(
  bubble: TranslatedBubble,
  mode: BwContrastMode,
): TranslatedBubble {
  const baseProfile = bubble.styleProfile
    ? cloneTextStyleProfile(bubble.styleProfile)!
    : createDefaultStyleProfile("auto");

  if (mode === "black_on_white") {
    return {
      ...bubble,
      styleProfile: {
        ...baseProfile,
        bwContrastMode: "black_on_white",
        ownershipMode: "manual",
        source: "manual",
        fill: "#000000",
        outline: "#ffffff",
        hasOutline: true,
        outlineWidth: 1.0,
        outlineWidthRatio: 0.24,
        shadow: undefined,
        glow: undefined,
        isAdaptiveReadable: true,
      },
    };
  }

  if (mode === "white_on_black") {
    return {
      ...bubble,
      styleProfile: {
        ...baseProfile,
        bwContrastMode: "white_on_black",
        ownershipMode: "manual",
        source: "manual",
        fill: "#ffffff",
        outline: "#000000",
        hasOutline: true,
        outlineWidth: 1.0,
        outlineWidthRatio: 0.22,
        shadow: undefined,
        glow: undefined,
        isAdaptiveReadable: true,
      },
    };
  }

  if (mode === "pure_black") {
    return {
      ...bubble,
      styleProfile: {
        ...baseProfile,
        bwContrastMode: "pure_black",
        ownershipMode: "manual",
        source: "manual",
        fill: "#000000",
        outline: "#ffffff",
        hasOutline: false,
        outlineWidth: 0,
        outlineWidthRatio: 0,
        shadow: undefined,
        glow: undefined,
        isAdaptiveReadable: false,
      },
    };
  }

  // mode === "auto"
  const tempBubble: TranslatedBubble = {
    ...bubble,
    styleProfile: {
      ...baseProfile,
      bwContrastMode: "auto",
      ownershipMode: "auto",
      source: baseProfile.source === "manual" ? "auto" : baseProfile.source,
      isMonochromePage: true,
      monochromeConfidence: Math.max(baseProfile.monochromeConfidence ?? 0, 0.95),
    },
  };
  const resolved = resolveBubbleTextStyleBase(tempBubble);

  return {
    ...bubble,
    styleProfile: {
      ...tempBubble.styleProfile!,
      fill: resolved.textColor,
      outline: resolved.textOutline,
      hasOutline: resolved.hasOutline,
      outlineWidth: resolved.outlineWidth,
      outlineWidthRatio: resolved.outlineWidthRatio,
      shadow: undefined,
      glow: undefined,
      isAdaptiveReadable: resolved.isAdaptiveReadable,
    },
  };
}

/**
 * Applies a B&W contrast preset to an array of bubbles (skipping deleted bubbles).
 */
export function applyBwContrastModeToBubbles(
  bubbles: TranslatedBubble[],
  mode: BwContrastMode,
): TranslatedBubble[] {
  return bubbles.map((b) =>
    b.deleted ? b : applyBwContrastModeToBubble(b, mode),
  );
}

