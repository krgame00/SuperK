import { BUILTIN_CANVAS_FONT_VARS } from "../customFonts";
import { resolveCategoryTypography } from "../typography/comicTypography";
import type { OverlayTextStyle, TranslatedBubble } from "./overlayTypes";

// next/font registers its families under build-hashed names, so canvas
// `ctx.font = "16px Itim"` silently falls back to generic sans-serif.
// Resolve the selected family through the CSS variable next/font set on <html>.
const CANVAS_FONT_VARS: Record<string, string> = {
  ...BUILTIN_CANVAS_FONT_VARS,
};

export const CANVAS_FONT_SAMPLE_TEXT =
  "กขคงจฉชซญฎฏฐฑฒณดตถทธนบปผฝพฟภมยรลวศษสหฬอฮะัาำิีึืุูเแโใไ็่้๊๋์Aa01";

function resolveBuiltinItim(): string {
  const varName = CANVAS_FONT_VARS["itim"];
  if (varName && typeof window !== "undefined" && typeof document !== "undefined") {
    const resolved = getComputedStyle(document.documentElement)
      .getPropertyValue(varName)
      .trim();
    if (resolved) return resolved;
  }
  return "Itim, sans-serif";
}

function buildFontProbeText(sampleText?: string): string {
  const trimmed = (sampleText ?? "").replace(/\s+/g, "").slice(0, 64);
  return trimmed ? `${CANVAS_FONT_SAMPLE_TEXT}${trimmed}` : CANVAS_FONT_SAMPLE_TEXT;
}

export const resolveCanvasFontFamily = (fontFamily?: string): string => {
  const fallback = fontFamily || "Itim, sans-serif";
  if (typeof window === "undefined" || typeof document === "undefined") {
    return fallback;
  }
  try {
    const cleanFont = fallback.trim();
    if (cleanFont.startsWith("var(")) {
      const match = cleanFont.match(/var\(\s*(--[\w-]+)\s*\)/);
      if (match) {
        const varName = match[1];
        if (varName === "--font-manga") {
          return resolveBuiltinItim();
        }
        const resolved = getComputedStyle(document.documentElement)
          .getPropertyValue(varName)
          .trim();
        if (resolved) return resolved;
        return resolveBuiltinItim();
      }
    }
    const parts = cleanFont.split(",").map((p) => p.trim()).filter(Boolean);
    const rawPrimary = (parts[0] || "Itim").replace(/^["']|["']$/g, "").trim();
    if (rawPrimary.toLowerCase() === "manga" || rawPrimary.toLowerCase() === "--font-manga") {
      return resolveBuiltinItim();
    }
    const varName = CANVAS_FONT_VARS[rawPrimary.toLowerCase()];
    if (varName) {
      const resolved = getComputedStyle(document.documentElement)
        .getPropertyValue(varName)
        .trim();
      if (resolved) return resolved;
    }
    if (/\s|\d/.test(rawPrimary) && !/^["']/.test(parts[0] || "")) {
      const rest = parts.slice(1).join(", ") || "sans-serif";
      return `"${rawPrimary}", ${rest}`;
    }
    return cleanFont;
  } catch {
    return fallback;
  }
};

export const resolveBubbleFontFamily = (
  bubble?: TranslatedBubble,
  style?: OverlayTextStyle,
): string => {
  const customBubbleFont = (bubble as { fontFamily?: string } | undefined)?.fontFamily;
  if (typeof customBubbleFont === "string" && customBubbleFont.trim().length > 0) {
    return resolveCanvasFontFamily(customBubbleFont);
  }
  const category =
    bubble?.bubbleCategory ||
    bubble?.styleProfile?.category ||
    (bubble as { styleCategory?: string } | undefined)?.styleCategory;
  const catFont =
    category && style?.categoryFonts ? style.categoryFonts[category] : undefined;
  if (catFont && catFont.trim().length > 0) {
    return resolveCanvasFontFamily(catFont);
  }
  if (category) {
    const rules = resolveCategoryTypography(category);
    if (rules.fontFamilyFallback && !style?.fontFamily) {
      return resolveCanvasFontFamily(rules.fontFamilyFallback);
    }
  }
  return resolveCanvasFontFamily(style?.fontFamily);
};

export function isCanvasFontLoaded(fontFamily?: string, sampleText?: string): boolean {
  if (
    typeof document === "undefined" ||
    !document.fonts ||
    typeof document.fonts.check !== "function"
  ) {
    return true;
  }
  try {
    const resolved = resolveCanvasFontFamily(fontFamily);
    const probe = buildFontProbeText(sampleText);
    return (
      document.fonts.check(`400 16px ${resolved}`, probe) &&
      document.fonts.check(`700 16px ${resolved}`, probe)
    );
  } catch {
    return false;
  }
}

export async function ensureCanvasFontLoaded(
  fontFamily?: string,
  sampleText?: string,
): Promise<boolean> {
  if (typeof document === "undefined" || !document.fonts?.load) {
    return false;
  }
  try {
    const resolved = resolveCanvasFontFamily(fontFamily);
    const probe = buildFontProbeText(sampleText);
    const [normalFaces, boldFaces] = await Promise.all([
      document.fonts.load(`400 16px ${resolved}`, probe),
      document.fonts.load(`700 16px ${resolved}`, probe),
    ]);
    if (typeof document.fonts.check === "function") {
      return (
        document.fonts.check(`700 16px ${resolved}`, probe) ||
        document.fonts.check(`400 16px ${resolved}`, probe)
      );
    }
    return normalFaces.length + boldFaces.length > 0;
  } catch {
    return false;
  }
}

export async function ensureBubblesFontsLoaded(
  bubbles: readonly TranslatedBubble[],
  style?: OverlayTextStyle,
): Promise<boolean> {
  const families = new Set<string>();
  const primary = resolveCanvasFontFamily(style?.fontFamily);
  families.add(primary);
  const sampleParts: string[] = [];
  let sampleLength = 0;

  for (const bubble of bubbles) {
    if (bubble.deleted) continue;
    families.add(resolveBubbleFontFamily(bubble, style));
    if (sampleLength < 128) {
      const text = (bubble.t || bubble.translated || "").trim();
      if (text) {
        sampleParts.push(text);
        sampleLength += text.length;
      }
    }
  }

  const probe = buildFontProbeText(sampleParts.join(" "));
  const results = await Promise.all(
    Array.from(families).map((fam) => ensureCanvasFontLoaded(fam, probe)),
  );
  return Boolean(results[0]);
}
