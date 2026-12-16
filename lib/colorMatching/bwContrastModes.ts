import type { TranslatedBubble } from "@/lib/overlay/overlayTypes";
import {
  createDefaultStyleProfile,
  type BwContrastMode,
  type TextStyleProfile,
} from "./types";
import { cloneTextStyleProfile } from "./colorMathAndBwModes";
import type { ResolvedTextStyle } from "./adaptiveReadability";

/**
 * Resolves explicit manual B&W contrast presets (black_on_white, white_on_black, pure_black).
 * Returns null if the profile does not specify one of those explicit presets.
 */
export function resolveExplicitBwContrastStyle(
  profile: TextStyleProfile,
): ResolvedTextStyle | null {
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
  return null;
}

/**
 * Resolves automatic B&W contrast styling for confirmed monochrome manga pages
 * or explicit bwContrastMode === "auto" (ADR 0016).
 */
export function resolveMonochromeAutoBwStyle(
  profile: TextStyleProfile,
  fillConf: number,
  outlineConf: number,
): ResolvedTextStyle {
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
  const autoProfile: TextStyleProfile = {
    ...baseProfile,
    bwContrastMode: "auto",
    ownershipMode: "auto",
    source: baseProfile.source === "manual" ? "auto" : baseProfile.source,
    isMonochromePage: true,
    monochromeConfidence: Math.max(baseProfile.monochromeConfidence ?? 0, 0.95),
  };
  const resolved = resolveMonochromeAutoBwStyle(
    autoProfile,
    autoProfile.fillConfidence ?? 1.0,
    autoProfile.outlineConfidence ?? 1.0,
  );

  return {
    ...bubble,
    styleProfile: {
      ...autoProfile,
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
