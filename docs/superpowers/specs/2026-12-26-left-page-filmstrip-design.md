# Left Vertical Page Filmstrip Design

**Date:** 2026-12-26
**Status:** Approved (Option 1 selected by user after reviewing interactive mockup)

## Intent & Problem

The current horizontal `PageFilmstrip` is fixed across the bottom edge (`h-9` header + `h-24 sm:h-28` strip, ~124–148px total), forcing `WorkspaceCanvasHost` to reserve bottom padding (`pb-29 sm:pb-31`) and lifting `PageZoomToolbar`, bottom-docked page controls, and the workflow status pill upward. On desktop viewports (`lg+`), this shrinks portrait manga pages vertically during full-page reading and proofreading.

## Approaches Considered

1. **Option 1 (Chosen): Left-most collapsible vertical page rail (`104px` expanded, `40px` collapsed) on desktop (`lg+`), with floating `StudioToolbar` anchored inside the center canvas column.**
   - Frees 100% of bottom vertical height on desktop (`lg:pb-0`).
   - Keeps page thumbnails visible alongside `RightStudioPane` (`ข้อความ`, `คุณสมบัติ`, `จุดสงสัย`) with zero tab switching.
   - `StudioToolbar` shifts automatically with the left rail because it anchors `absolute left-3` inside the center canvas column instead of `fixed left-3` on the viewport.
   - Mobile/tablet (`< lg`) keeps the existing collapsible bottom strip so narrow viewports preserve horizontal canvas width.
2. **Option 2 (Rejected): Docked left tool rail (`52px`) + adjacent left page rail (`104px`).**
   - Avoids floating tools over zoomed images, but permanently consumes `156px` on the left even when browsing.
3. **Previous Right-Side Concepts (Superseded):**
   - User clarified they prefer pages on the **left** side (standard document/reader thumbnail sidebar) rather than crowding `RightStudioPane` on the right.

## Architecture & Key Invariants

- **Single Mounted Instance (No Duplicate DOM):**
  - `PageFilmstrip` accepts `layout?: "bottom" | "left-rail" | "responsive"` (default `"bottom"` for standalone backwards compatibility; `WorkspacePage` uses `"responsive"`).
  - Rendered once inside `WorkspaceCanvasHost`'s 3-column desktop stage (`leftPageRail` slot) and suppressed in `WorkspaceBottomStripHost` (`suppressFilmstrip`).
  - Uses Tailwind responsive classes (`< lg` fixed bottom strip; `lg+` static left column rail) so there is zero hydration flash, zero duplicate `#page-filmstrip` / `input[aria-label="เลือกไฟล์มังงะเพื่อเพิ่ม"]`, and single thumbnail decoding.
- **3-Column Desktop Studio Stage (`lg+`):**
  - `[Left Page Rail: 104px / 40px collapsed]` | `[Center Canvas Column: CanvasTopControlsBar + StudioToolbar (absolute left-3) + PageViewer]` | `[RightStudioPane: 348px / 48px collapsed]`.
  - Both left rail and right studio pane extend full workspace height (`h-full`) from right below the 48px header to the bottom edge.
  - `WorkspaceCanvasHost` drops bottom padding on desktop (`lg:px-0 lg:pb-0`) while keeping mobile bottom clearance (`pb-9` / `pb-29 sm:pb-31`).
- **Desktop Bottom Clearance & Left Dialog Offset:**
  - `PageZoomToolbar`: `bottom-12 lg:bottom-3` (single) and `bottom-12 lg:bottom-4` (scroll) when `avoidBottomChrome` is true.
  - `CanvasTopControlsBar` (bottom dock): `bottom-32 sm:bottom-34 lg:bottom-3` (expanded) / `bottom-12 sm:bottom-12 lg:bottom-3` (collapsed).
  - `CanvasFocusAndStatusBar` (status pill): adds `lg:bottom-4`.
  - `KeyboardShortcutsDialog` and `FindReplaceDialog`: `lg:left-48` (`192px`) to clear both the `104px` left rail and the `StudioToolbar` (`116–172px`) on `1024px` and `1440px` viewports.
- **Vertical Rail Interaction & Visual Rules (`DESIGN.md`):**
  - Drag-and-drop reorder uses `clientY` (top/bottom indicator) when vertical and `clientX` (left/right indicator) when horizontal.
  - Mouse-wheel hijack (`deltaY -> scrollLeft`) runs only in horizontal layout; vertical layout scrolls naturally.
  - Active thumbnail scrolls into view (`scrollIntoView({ block: "nearest", inline: "nearest" })`) on page change.
  - Focus Mode hides the left rail (`w-0 border-r-0 opacity-0 pointer-events-none overflow-hidden` on `lg+`).
  - No `backdrop-blur-md` on the filmstrip surface; pure neutral dark surfaces (`bg-background`, `bg-surface`, `border-border`).
- **Modular File Budget:**
  - Extract thumbnail item rendering to `components/workspace/PageFilmstripItem.tsx` so all touched files remain comfortably under the 600-line CI limit.
