import type { OverlayTextStyle, TranslatedBubble } from "@/lib/overlay/overlayTypes";
import { inferTextStyleCategory } from "./nearbyStyleFallback";
import { colorDistance } from "./sampleTextColors";
import type { TextStyleProfile } from "./types";
import {
  deriveSourceAccentColor,
  isChromatic,
  parseHexColor,
  strengthenSourceAccentOutline,
} from "./colorMathAndBwModes";
import {
  SUBTLE_ARTWORK_SHADOW,
  cloneStandardShadow,
  selectAdaptiveReadableStyle,
  shouldUseMonochromeMangaStyle,
  type ResolvedTextStyle,
} from "./adaptiveReadability";
import {
  resolveExplicitBwContrastStyle,
  resolveMonochromeAutoBwStyle,
} from "./bwContrastModes";
import {
  globalResolvedStyle,
  overlaySubtitleReadableFallback,
  resolveAutoWhiteArtwork,
  resolvedFromProfile,
  resolveOutlinePresence,
  resolveOutlineRatio,
  usesAutomaticShadowPolicy,
  usesAutoSourceFill,
  usesAutoWhiteArtwork,
  validateOverlaySubtitleReadability,
} from "./textStyleProfileHelpers";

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

export {
  recomputeAdaptiveReadableOnLayoutCommit,
  selectAdaptiveReadableStyle,
  shouldUseMonochromeMangaStyle,
  STANDARD_TRANSLATED_TEXT_SHADOW,
  SUBTLE_ARTWORK_SHADOW,
  type AdaptiveReadableOptions,
  type ResolvedTextStyle,
} from "./adaptiveReadability";

export {
  applyBwContrastModeToBubble,
  applyBwContrastModeToBubbles,
} from "./bwContrastModes";

export {
  needsWhiteArtworkPolicyRefresh,
  usesAutoSourceFill,
  usesAutoWhiteArtwork,
  validateOverlaySubtitleReadability,
} from "./textStyleProfileHelpers";

export interface ResolveStyleOptions {
  autoMatchColors?: boolean;
  autoMatchOutline?: boolean;
  /** High-confidence threshold. Medium-confidence profiles must be re-analyzed before rendering. */
  minConfidence?: number;
}

/** Derived render caches from earlier policies must be regenerated. */
export const TEXT_RENDER_POLICY_VERSION = "subtle-artwork-shadow-v1";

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
  const explicitBw = resolveExplicitBwContrastStyle(profile);
  if (explicitBw) return explicitBw;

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
    return resolveMonochromeAutoBwStyle(profile, fillConf, outlineConf);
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
