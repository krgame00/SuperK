# Design System

## Theme Strategy
**Restrained Dark Mode**: Sleek, elegant, and minimalist. The interface fades into the background so the manga page remains the hero. We use pure neutral darks without warm/cool tints to keep it looking professional and tool-like.

## Color Palette (OKLCH)

```css
:root {
  /* Architectural */
  --bg: oklch(0.10 0 0); /* Pure near-black */
  --surface: oklch(0.15 0 0); /* Slightly lighter for panels */
  --surface-hover: oklch(0.20 0 0);
  
  /* Text */
  --ink: oklch(0.98 0 0); /* Crisp white */
  --muted: oklch(0.65 0 0); /* Secondary text */
  
  /* Brand (SuperK Crimson-Magenta — WCAG AA >= 5.0:1 with --primary-content) */
  --primary: oklch(0.55 0.22 352);
  --primary-hover: oklch(0.60 0.22 352);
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
- **Font**: Inter (or system sans-serif). Clean, geometric, legible.
- **Hierarchy**:
  - H1: 24px, medium weight, tracking -0.02em (no shouting).
  - Body: 14px, regular, leading 1.5.
  - Micro: 12px, medium, uppercase only for specific tiny labels.

## Layout & Components
- **Canvas-first**: The main area is an edge-to-edge or softly padded canvas for the image.
- **Floating Controls**: Actions float cleanly over or below the image rather than sitting inside heavy card blocks.
- **Borders & Radii**: Very restrained. 8px (0.5rem) max border radius for buttons/panels. 1px solid borders using `--surface-hover` for subtle separation.
- **Motion**: Instant or very snappy transitions (150ms ease-out) for hover states. No bouncy or elastic animations.

## Anti-patterns Avoided
- No glassmorphism (`backdrop-blur`) as a default on toolbars or floating panels.
- No heavy drop shadows (`shadow-xl` / `shadow-2xl`) on cards or panels.
- No "cream/warm" or cool-slate tint on dark surfaces (keep chroma `0`).
- No multi-color gradients, `Sparkles` + emoji combos, or raw emojis in UI chrome (use `lucide-react` icons exclusively).
- Single Primary CTA per viewport bar: never place two competing high-saturation primary buttons side by side.
- No persistent `animate-ping` dots competing with the manga canvas.

## Demo & Mockup Imagery
- **Approved asset only**: Mockups, design deliverables, and screenshots for notes/PRs use the demo page at `public/demo/page.*`. Never source pages from `public/translated_finish_firefly/`, user libraries, or test fixtures. They contain adult content.
- **Representative**: The demo page carries real dialogue bubbles so translation UI (overlays, handles, toolbars) reads truthfully in mockups.
- **When no approved asset exists**: Build a synthetic placeholder page first. Do not grab the nearest real page.
