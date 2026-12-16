import type { OverlayTextStyle, TranslatedBubble } from "@/lib/overlay/overlayTypes";
import { inferTextStyleCategory } from "./nearbyStyleFallback";
import { colorDistance } from "./sampleTextColors";
import type { TextStyleCategory, TextStyleProfile } from "./types";
import {
  calculateColorLuminance,
  isChromatic,
  parseHexColor,
  strengthenSourceAccentOutline,
} from "./colorMathAndBwModes";
import {
  cloneStandardShadow,
  selectAdaptiveReadableStyle,
  shouldUseMonochromeMangaStyle,
  type ResolvedTextStyle,
} from "./adaptiveReadability";

export const GLOBAL_OUTLINE_RATIO = 0.13;

export function usesAutomaticShadowPolicy(bubble: TranslatedBubble): boolean {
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

export function resolveAutoWhiteArtwork(
  profile: TextStyleProfile,
  category: TextStyleCategory,
  minConfidence: number,
): ResolvedTextStyle {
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

export function resolveOutlinePresence(profile: TextStyleProfile): boolean {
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

export function resolveOutlineRatio(profile: TextStyleProfile, hasOutline: boolean): number {
  if (!hasOutline) return 0;
  if (typeof profile.outlineWidthRatio === "number" && profile.outlineWidthRatio > 0) {
    return Math.max(0, Math.min(0.5, profile.outlineWidthRatio));
  }
  const scale = (typeof profile.outlineWidth === "number" && profile.outlineWidth > 0)
    ? profile.outlineWidth
    : 1.0;
  return GLOBAL_OUTLINE_RATIO * scale;
}

export function globalResolvedStyle(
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

export function resolvedFromProfile(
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

export function overlaySubtitleReadableFallback(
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
