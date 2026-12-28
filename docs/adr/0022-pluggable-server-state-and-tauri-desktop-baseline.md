# 0022. Pluggable Server Ephemeral State, Shared Server Modules & Tauri v2 Desktop Baseline

Date: 2026-12-28

## Status

Accepted — supersedes Electron shell decision in ADR-0003 and clarifies opt-in status of ADR-0017

## Context

The Architecture Audit (`ARCHITECTURE-AUDIT.md`) identified three structural drifts as SuperK evolved into a dual-mode system (Local Windows Desktop via Tauri v2 + Personal Cloud via Vercel/Modal):

1. **Cross-route coupling & process-local server state:** Multiple Next.js API routes (`/api/translate`, `/api/translation-review`, `/api/story-summary`, `/api/mask-review`) imported runtime state directly from `src/app/api/extension/settings/handler.ts`, while `extension/settings`, `extension/workspace/append`, and `extension/publish-back` each held private in-memory state (`Map` / module variables). In multi-instance serverless deployments (Vercel), warm-instance drift causes 404/missed-handoff/stale-settings behavior.
2. **Dual Gemini routing documentation drift:** `ADR-0017` described `executeGeminiTranslation()` as the default live image path, while `GEMINI.md` and production `/api/translate` intentionally keep fixed `requestGemini()` as the verified baseline until real manga image workloads validate dynamic routing.
3. **Desktop shell documentation drift:** `ADR-0003` was originally written for Electron/NSIS, whereas the active desktop shell is **Tauri v2** (`src-tauri/`, Rust sidecar manager).

## Decision

1. **Pluggable `ServerEphemeralStore` Boundary (`lib/server/ephemeralStore.ts`):**
   - Route handlers MUST NOT store cross-request state in ad-hoc module-local variables.
   - Ephemeral server state (extension settings, workspace handoff payloads, publish-back queue) accesses `getServerEphemeralStore()`.
   - Local Desktop / single-node deployments use `InMemoryEphemeralStore` by default; multi-instance Cloud deployments can plug in a shared backing store (e.g., Upstash Redis / Vercel KV) via `setServerEphemeralStore()` without modifying route handlers.

2. **Strict Layering Under `lib/server/` (Zero Cross-Route Imports):**
   - `src/app/api/**/route.ts` and `handler.ts` are thin HTTP adapter layers and MUST NOT import from other `src/app/api/*` routes.
   - Shared synced extension settings live in `lib/server/extensionSettingsStore.ts`.
   - Shared Gemini context resolution and image dispatch live in `lib/server/geminiDispatch.ts`.
   - All JSON POST routes enforce streamed byte limits via `readJsonBodyWithLimit()` from `lib/server/jsonBodyLimit.ts`.

3. **Verified Gemini Live Baseline (Clarifying ADR-0017):**
   - Fixed `requestGemini()` remains the default live image translation path on `/api/translate` (wrapped behind `dispatchGeminiImage()`).
   - Dynamic catalog routing (`executeGeminiTranslation()`) remains explicit opt-in pending real manga image workload verification.

4. **Tauri v2 Desktop Baseline (Superseding Electron in ADR-0003):**
   - Windows 10/11 desktop distribution uses **Tauri v2** (`src-tauri/`) managing the Next.js standalone server and Python FastAPI sidecar on loopback (`127.0.0.1:3000` and `127.0.0.1:8765`), preserving browser extension interoperability and local ONNX/DirectML execution.

5. **Clean Lifecycle Hooks in `ocr-service`:**
   - `JobStore` and `create_app()` expose explicit `on_persist` and `on_shutdown` callbacks so deployment adapters (such as `ocr-service/modal_app.py` calling `cache_volume.commit()`) integrate cleanly without monkey-patching private methods.

6. **API Consumer Compatibility, Versioning & Deprecation Policy (`F-API-11`):**
   - **Next.js `/api/*` (monorepo-coupled Web UI):** Deployed atomically with the frontend; unversioned paths are intentional. Any breaking payload change affecting the Chrome Extension (`/api/extension/*`, `/api/translate`, `/api/translation-review`, `/api/clean/v1/*`) MUST remain additive-compatible across at least one packaged extension release (keep legacy aliases such as `modelHierarchy` and `jobId`/`job_id` until deprecation notice is recorded in `docs/AI-WORKING-NOTES.md`).
   - **FastAPI `ocr-service` `/v1/*`:** Deployed independently on Modal/Colab or local Windows `.venv`. Breaking changes require bumping `pipeline_version` (checked by the web client) or introducing `/v2/*`, verified by the FastAPI OpenAPI schema regression test in `ocr-service/tests/`.
   - **Persistent Schemas:** `.superk` project bundles enforce `format: "superk-project-v1"` and `schemaVersion <= CURRENT_BUNDLE_SCHEMA_VERSION` (`1`) on both client import (`lib/storage/projectStoreMigrations.ts`) and server backup (`POST /api/system/project-backup`). SQLite `jobs.db` stamps `PRAGMA user_version = 1` on initialization so future migrations are explicit and reversible.
   - **Tauri v2 Desktop IPC:** Commands preserve backwards-compatible JSON fallbacks when introducing binary `tauri::ipc::Request` payloads, and return structured errors instead of silently discarding OS/allowlist rejections.

## Consequences

- **Positive:** Eliminates cross-route coupling (`0` imports between `src/app/api/*` routes), enables deterministic multi-instance testing and future Redis/KV adoption in one place, removes monkey-patching in `modal_app.py`, and aligns ADRs with actual production code.
- **Trade-off:** Multi-instance Vercel deployments still run `InMemoryEphemeralStore` until a distributed store adapter is configured; single-user Personal Cloud Mode remains unaffected for stateless translation and Modal-backed cleaning.
- **Reversal Point:** `setServerEphemeralStore()` can revert to `InMemoryEphemeralStore` with zero schema changes; `dispatchGeminiImage()` provides a single switch point if dynamic routing is promoted later.
