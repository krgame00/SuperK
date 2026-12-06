# Post-mortem: Concurrent export workers fought over one offscreen image

## Summary

Exporting a ZIP or CBZ never finished whenever two or more pages of the same export needed an offscreen render. The three archive workers shared the single `#offscreen-image` element and overwrote each other's load handlers. `renderExportPageImage` now takes its turn through a FIFO queue in `lib/export/pageRenderer.ts`. The fix sits in the working tree on `main` and is not committed yet (owner: ZCode session `0940a975`, requested by the project owner after the system review of 2026-12-06).

## Symptom

No user report exists. The defect was found by review.

A harness around the real `renderExportPageImage`, with `applyTranslationOverlay` mocked, renders three pages one after another and sees all of them settle. The same three pages started together settle as `["pending","pending","settled"]`. The regression test written before the fix fails the same way:

```
AssertionError: expected [ 'pending', 'pending', 'resolved' ] to deeply equal [ 'resolved', 'resolved', 'resolved' ]
```

In the app the export status stays at `⏳ กำลังเตรียมรูปภาพหน้า N/M...` and no archive is produced. That sentence follows from the code path. Nobody has watched it happen in a browser; see Validation.

## Root cause

- `renderExportPageImage` (`lib/export/pageRenderer.ts`) renders through two DOM nodes that exist once per app, `#offscreen-container` and `#offscreen-image` (`components/workspace/WorkspaceCanvasHost.tsx:528,534`).
- Each call assigns `offscreenImg.onload`, `offscreenImg.onerror` and `offscreenImg.src`. An `<img>` holds one `onload`, so the last assignment wins. When the image finishes loading, only the last caller's handler runs. The earlier callers' `resolve` and `reject` live in handlers that nothing will call again.
- The watchdog is armed inside `startRender`, which only the winning call reaches. The losers have neither a callback nor a timeout.
- `exportArchiveZipCbz` (`lib/export/exportStrategies.ts:408,451-452`) starts `Math.min(3, tasks)` workers that call the renderer at the same time. Commit `bfa11e6` (2026-11-19) replaced a sequential `for` loop over `activePages` with this pool in `hooks/useExportOrchestrator.ts`. Commit `cb7dffe` (2026-11-30) moved it unchanged into `lib/export/exportStrategies.ts`.
- The shared image dates from `bbe37f5` (2026-07-19) and was safe while the export loop ran one page at a time.

## Why it produced the symptom

Two of the three workers wait on promises that nothing can settle, so the pool's `Promise.all` never resolves and the archive is never written. The worker that owns the image keeps pulling tasks, so the remaining pages do render. The export still never completes.

The defect needs at least two pages of one export to need an offscreen render. Renders of recently viewed pages are reused from `translatedImageCache`, which holds 8 pages (`hooks/useTranslationSessionPersistence.ts:19`). A short or fully cached session never reaches the racing code.

## How it was found

- A system review flagged "one shared `<img>`, three workers". The harness gave the sequential-versus-concurrent result above, and `git log -S zipWorker` pointed at `bfa11e6`.
- Hypothesis rejected: "the losers time out after 10 to 30 seconds and the export fails with an error". `timeout` is assigned only inside `startRender`, which the losers never enter.
- The queue alone left a second failure visible. When the overlay itself fails, the page stays pending until the watchdog, and so does the page queued behind it: `expected [ 'pending', 'pending' ] to deeply equal [ 'rejected', 'resolved' ]`. The real `applyTranslationOverlay` is `async` (`lib/translationOverlay.ts:133`), so it reports failure by rejecting its promise, and the caller did not listen to that promise.

## Why it slipped through

Latent code behind a review miss. `bfa11e6` was a performance change in the orchestrator, and the renderer it started to call concurrently carried an unwritten single-caller assumption. No test referenced `renderExportPageImage` before this fix. Exports also need two or more uncached pages to trigger the defect, so a small session hides it.

## Fix

All changes are in `lib/export/pageRenderer.ts`.

- `withExclusiveOffscreenRender` chains each render onto a module-level promise, so one task owns `#offscreen-image` at a time. The chain keeps `run.catch(() => {})`, so a failed render never blocks the next one.
- `startRenderOrFail` routes a synchronous throw to `fail`.
- `overlayRun.catch(...)` routes an overlay rejection to `fail` at once. The export now reports the real cause instead of `(หมดเวลา)` ten to thirty seconds later, without an unhandled rejection.
- `settleResolve` / `settleReject` settle the promise exactly once and detach the element handlers. A completion that arrives after a timeout, a signature change, or an overlay failure is dropped instead of writing `translatedImageCache`, `registerRenderedImage`, and `dirtyExportPages` for a page the caller already treated as failed. That mattered more after the queue landed: by the time the stale callback fires, the next queued page owns the shared element.
- `started` makes `startRender` idempotent. A duplicated `load` event used to paint a second overlay and arm a second watchdog.
- The load phase now has its own watchdog (`OFFSCREEN_LOAD_TIMEOUT_MS`, 15 s), armed before `src` is assigned. Without it, an element that never fires `load` or `error` parked its page and every page behind it in the queue forever.

A lock was chosen over giving each call its own container. `applyTranslationOverlay` keys its overlay bookkeeping per container, and `hooks/useTranslationCropAndRender.ts:314-372` shows what a per-call container costs. The lock is the smaller change that removes the interleaving.

## Validation

- `tests/export/pageRenderer.test.ts` holds 6 tests. Each was seen failing before its fix and passing after: pages requested together settle with their own render, a synchronous overlay throw does not block the queue, an overlay rejection fails at once with its cause, a late completion cannot cache a stale render, an image that never loads fails and unblocks the queue, and a duplicated load event starts only one overlay.
- The original harness, unchanged, now prints `["settled","settled","settled"]`.
- Coverage limit: the image load is emulated because jsdom does not decode images, and the overlay is mocked. No real export was run in a browser for this fix.

## Action items

- Regression tests at the seam: `tests/export/pageRenderer.test.tsx` (ZCode, done).
- Real-browser check: export a ZIP or CBZ with at least three uncached translated pages, before and after the fix (owner: user or the next session).
- `applyTranslationOverlay` can return without calling its completion callback (`lib/translationOverlay.ts:174,191,205-206,212,231`). It cannot be treated as a failure when the promise resolves: the normal path resolves before its deferred callback (`setTimeout(..., 100)` at `lib/translationOverlay.ts:864-874`), and the empty-bubble path defers by one macrotask. The render watchdog remains the backstop.
- Revisit a per-call container if export speed matters. The queue renders pages one at a time.
