# Workspace UI Reorganization (Desktop Header + Canvas Toolbar)

Status: APPROVED by user on 2026-12-22 from the interactive mockup.

## Intent
The desktop workspace repeats the same actions in three or four places and mixes unrelated controls in the canvas toolbar. The goal is a calmer header where every action has one home, so the manga page stays the hero (PRODUCT.md "Content is King", "Focus").

## Goals
- Header has three groups: status (logo, save, undo/redo), view (layer switch, single/scroll, split, text size), act (primary action + run menu, export menu, overflow menu).
- One layer switch on desktop. The eye toggle is removed from the desktop header.
- All translate/clean run commands live in one run menu attached to the primary action.
- Export page source, image format and "send back to reading view" move into the export menu.
- Canvas toolbar keeps only page tools (clean progress/errors, edit mask, organize, B&W, dock/collapse).
- Remove DESIGN.md violations in the touched chrome: backdrop blur, heavy shadows, emoji in UI chrome, competing green CTA.

## Non-goals
- No change to translation, cleaning, export or persistence logic.
- Right Studio Pane and bottom filmstrip stay as they are.
- Settings modal and toast copy are out of scope.

## Approaches
1. Restyle only (remove blur/emoji). Cheap but keeps duplicated actions. Rejected.
2. Regroup existing components and reuse `WorkspaceMenu` with small extensions (sections, header slot, icon-only trigger). Picked. Minimal new code and keeps accessible names stable for tests.
3. New command palette replacing menus. Bigger behavior change. Rejected for now.

## Decisions
- The overflow menu keeps the accessible name "เครื่องมือ" so keyboard users and existing tests find it.
- Header layer switch uses `radiogroup`/`radio` so it does not collide with the toolbar `tablist` that remains for focus mode and mobile.
- Toolbar layer tabs and the clean button are hidden at `lg` and up outside focus mode, because the header owns them there.
- Mobile keeps its current controls, with emoji and the green CTA removed.
