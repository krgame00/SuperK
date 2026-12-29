# Design System

## Theme Strategy
**Restrained Dark Mode**: Sleek, elegant, and minimalist. The interface fades into the background so the manga page remains the hero. We use pure neutral darks without warm/cool tints to keep it looking professional and tool-like.

## Color Palette (OKLCH)

```css
:root {
  /* Architectural */
  --bg: oklch(0.11 0 0); /* Pure near-black */
  --surface: oklch(0.15 0 0); /* Slightly lighter for panels */
  --surface-hover: oklch(0.20 0 0);
  --surface-active: oklch(0.25 0 0);
  --border: oklch(0.24 0 0);
  --border-subtle: oklch(0.19 0 0);

  /* Text */
  --ink: oklch(0.96 0 0); /* Crisp white */
  --muted: oklch(0.70 0 0); /* Secondary text (AA >= 7:1 on bg/surface) */
  --muted-dark: oklch(0.58 0 0);

  /* Brand (SuperK Crimson-Magenta — WCAG AA >= 5.0:1 with --primary-content) */
  --primary: oklch(0.55 0.22 352);
  --primary-hover: oklch(0.60 0.22 352);
  --primary-text: oklch(0.70 0.19 352); /* Foreground text on dark bg/surface (>= 6.5:1) */
  --primary-rgb: 224, 36, 108;
  --primary-content: oklch(0.99 0 0); /* Pure crisp white */

  /* Accent */
  --accent: oklch(0.85 0.05 200); /* Desaturated cool blue for subtle contrast */
  --accent-hover: oklch(0.90 0.05 200);

  /* Status */
  --success: oklch(0.65 0.15 150);
  --error: oklch(0.60 0.18 25);
}
```

## Typography
- **UI Font Pairing**: `Inter` (Latin/numerals) paired with `IBM Plex Sans Thai` (Thai UI chrome, preloaded), falling back to system sans-serif. Manga bubble overlay fonts load lazily on demand.
- **Hierarchy & Rem Floor**:
  - Page/Modal Heading: `16px–24px` (`1rem–1.5rem`), medium/semibold weight, tracking `-0.02em`.
  - Body: `14px` (`0.875rem`), regular, leading `1.5`.
  - Micro / Controls: `12px` (`0.75rem`, `text-xs`) minimum in workspace chrome so 200% text resize (`WCAG 2.2 SC 1.4.4`) scales every label proportionally.

## Layout & Components
- **Canvas-first**: The main area is an edge-to-edge or softly padded canvas for the image.
- **Toolbars vs. Modal Dialogs**: Fixed toolbars, rails, and docked panes stay flat and restrained (`rounded-lg`, crisp `1px` `--border`, no `backdrop-blur` or heavy drop shadows). Modal dialogs and floating overlays may use `rounded-xl` / `rounded-2xl`, subtle scrim `backdrop-blur`, and elevation shadows to separate clearly from the manga canvas underneath.
- **Motion**: Instant or very snappy transitions (`150ms ease-out`) for hover states, honoring `prefers-reduced-motion: reduce`. No bouncy or elastic animations.

## Anti-patterns Avoided
- No glassmorphism (`backdrop-blur`) or heavy drop shadows (`shadow-xl` / `shadow-2xl`) on docked toolbars, rails, or status panels.
- No "cream/warm" or cool-slate tint on dark surfaces (keep chroma `0`).
- No multi-color gradients, `Sparkles` + emoji combos, or raw emojis in UI buttons/headers (use `lucide-react` icons exclusively).
- Single Primary CTA per viewport bar: never place two competing high-saturation primary buttons side by side.
- No persistent `animate-ping` dots competing with the manga canvas.

## Demo & Mockup Imagery
- **Approved asset only**: Mockups, design deliverables, and screenshots for notes/PRs use the demo page at `public/demo/page.*`. Never source pages from `public/translated_finish_firefly/`, user libraries, or test fixtures. They contain adult content.
- **Representative**: The demo page carries real dialogue bubbles so translation UI (overlays, handles, toolbars) reads truthfully in mockups.
- **When no approved asset exists**: Build a synthetic placeholder page first. Do not grab the nearest real page.
