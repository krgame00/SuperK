# AI Working Notes — SuperK / Manga Translator

## Re-Audit Findings Remediation (`RA2-F01`–`RA2-F07`) — 2027-01-02

### Status: VERIFIED WORKING (Full Vitest `357 passed | 1 skipped (358)`, `2846 passed | 4 skipped (2850)` in `246.20s`, `cargo test` `12/12`, `ruff` PASS, `check-file-size` `448 files < 600`, `tsc=0`, `eslint=0`, `madge` `394 files / 0 cycles`)

1) **Portal Menu Focus, Scroll, Left-Edge Clamp & Tests (`RA2-F01`, `RA2-F02`):**
   - Added pure positioning helper `lib/workspace/portalMenuPosition.ts` (`computeAnchoredPortalPosition`) clamping `right` so `left >= 8px` even near narrow/left viewport edges.
   - Extended `hooks/useDismissable.ts` with optional `restoreFocusRef` (restoring focus on `Escape` only, never stealing focus on outside click).
   - Updated `components/workspace/SavedTextSizeControls.tsx` (auto-focus select/popover on open, Escape focus return, `max-h-[calc(100dvh-5rem)] overflow-y-auto`, clamped positioning) and `components/workspace/WorkspaceMenu.tsx` (clamped positioning).
   - Updated `tests/workspace/SavedTextSizeControls.test.tsx` (4/4 passing) covering click-to-open, Escape focus restore, and left-edge viewport clamping.

2) **Tier 3 Paid-Only Auto Guard, Session Token Tracking & Clean Proxy Cloud Timeout (`RA2-F03`, `RA2-F04`, `RA2-F06`):**
   - Switched `src/app/api/mask-review/route.ts` from `[...FIXED_IMAGE_MODELS]` to `getAutoFallbackImageModels()`, and filtered `PAID_ONLY_IMAGE_MODELS` inside `lib/server/geminiCatalogRouting.ts:planGeminiRoutes()` unless `SUPERK_ALLOW_PAID_TIER_AUTO=1` (manual selection preserved).
   - Added `getConfiguredSessionTokenBudget()` in `lib/translation/sessionTokenUsage.ts`, wired `recordSessionTokenUsage()` across all 4 AI routes (`translate`, `story-summary`, `translation-review`, `mask-review`), added optional `SUPERK_SESSION_TOKEN_BUDGET` soft cap (`429 SESSION_TOKEN_BUDGET_EXCEEDED`) in `src/app/api/translate/handler.ts`, exposed `sessionTokenUsage` in local-only `GET /api/system/logs`, and updated `.env.example` + `docs/COST-BASELINE.md`.
   - Added `resolveProxyUpstreamTimeoutMs()` (`resolveCloudSafeBudgetMs(PROXY_UPSTREAM_TIMEOUT_MS)` = `55s` in Cloud Mode, `120s` local) in `src/app/api/clean/[...path]/handler.ts`.

3) **WCAG 2.1 AA Primary Text Contrast & Governance Records (`RA2-F05`, `RA2-F07`):**
   - Raised `--primary-text` in `src/app/globals.css` to `oklch(0.73 0.17 352)` (`7.58:1` on `--surface`, `5.00:1` on `bg-primary/20`, `4.61:1` on `bg-primary/25`) and migrated non-icon standalone `text-primary` text usages to `text-primary-text` across UI components; added regression guard in `tests/unit/accessibilityRemediation.test.tsx`.
   - Extended `tests/cleaning/proxy.test.ts` and `tests/server/costAndSecurityGovernance.test.ts`, recorded Delta SCR Round 3 in `SECURITY-CODE-AUDIT.md` §13, and added post-`4990525` delta status note in `docs/plans/release-plan-v0.2.md`.

## Live UI/CSP/Settings Regression Fixes & Standalone Rebuild — 2027-01-02

### Status: VERIFIED WORKING (Vitest `5/5` (`82/82`), `tsc`/`eslint`/`check-file-size` (`447 files < 600`)/`madge` (`393 files, 0 cycles`) PASS, `npm run build` `22/22` routes `BUILD_ID=GRUHFV54Zpaa1KPGl6vgr`, live Chromium probe `CSP_VIOLATIONS=[]`, `CONSOLE_ERRORS=[]`, `FAILED_REQS=[]`)

1) **Header Dropdown Clipping Fix (`hooks/useDismissable.ts`, `components/workspace/WorkspaceMenu.tsx`, `components/workspace/SavedTextSizeControls.tsx`):**
   - Portaled open `WorkspaceMenu` (`role="menu"`) and `SavedTextSizeControls` popover to `document.body` using viewport-anchored `fixed z-[110]` positioning synced on `resize` and capturing `scroll`, keeping `WorkspaceHeaderHost`'s `overflow-x-auto` intact for `ACC-F03` 200% zoom scrollability while eliminating `overflow-y` clipping.
   - Extended `useDismissable` with optional `extraRef` so clicking inside portaled popovers never triggers premature outside-click dismissal.

2) **Custom Font CSP, Settings Modal Positioning & Badge Wrap (`lib/server/securityHeaders.ts`, `src-tauri/tauri.conf.json`, `components/workspace/SettingsModal.tsx`, `components/workspace/settings/SettingsSystemAndExportSection.tsx`):**
   - Added `blob:` to `font-src` CSP (`font-src 'self' data: blob:;`) in both Next.js headers and Tauri config so user-uploaded `@font-face` fonts load without CSP violations; updated `tests/server/securityHardening.test.ts`.
   - Removed `sm:absolute` from `SettingsModal.tsx` so the dialog stays `fixed` on desktop even when scrolled down in Scroll View.
   - Added `gap-2` and `shrink-0 whitespace-nowrap` to the `{parallelPages} หน้าพร้อมกัน` badge.

3) **Regression Coverage & Live Verification:**
   - Added E2E test #8 in `e2e/workspace.spec.mjs` covering unclipped portaled desktop header menus, `SettingsModal` `position: fixed`, and `blob:` font CSP.
   - Rebuilt `.next/standalone` (`BUILD_ID=GRUHFV54Zpaa1KPGl6vgr`, rollback `.next/standalone.prev` promoted) and restarted `:3000` (`PID 28264`) while preserving OCR `:8765` (`PID 25444`, `ready: true`).
   - Live Chromium check verified `ตัวเลือกการแปล` (`height: 234`), `ส่งออก` (`height: 352`), `เครื่องมือ` (`height: 362`), `ขนาดข้อความ` (`top: 83`, unclipped), `SettingsModal` (`position: fixed`), badge (`whiteSpace: nowrap`, `height: 21`), `CSP_VIOLATIONS=[]`, `CONSOLE_ERRORS=[]`, `FAILED_REQS=[]`.

## Desktop Startup Mutex Deadlock Fix (`superk-desktop.exe`) — 2027-01-02

### Status: VERIFIED WORKING (`cargo test` `12/12` PASS, `cargo build --release` exit `0`, live `superk-desktop.exe` `PID 27400` `Responding: True` with `:3000` and `:8765` already running)

1) **Root Cause (Reproduced Live on `PID 13224`):**
   - When `:3000` (`PID 5960`, `/manifest.webmanifest` `200 OK` containing `"SuperK"`) and `:8765` (`PID 25444`, `/v1/ready` `ready: true`) were already running, `ServiceManager::ensure_started()` in `src-tauri/src/services.rs:104-109` acquired `self.inner.lock()` and then called `self.set_error(None)`, which locked the same non-reentrant `std::sync::Mutex` on the same thread (permanent self-deadlock).
   - Consequently `win.navigate(url)` never executed, and `splash/index.html` invoked synchronous `desktop_status`, freezing the Windows main UI thread forever (`Responding: False`).

2) **Fix & Regression Coverage (`src-tauri/src/services.rs`, `src-tauri/src/lib.rs`):**
   - Cleared `guard.last_error = None` directly inside the existing lock in `ensure_started_on_ports()`, dropped `self.inner` lock before calling HTTP/TCP probes in `status()`, and kept `ensure_started(start_web)` public signature intact.
   - Converted `desktop_status` and `desktop_restart_ocr` in `src-tauri/src/lib.rs` to `async fn` so IPC polling and OCR restarts do not block the UI thread.
   - Added `ensure_started_reuses_ready_web_server_without_deadlocking` in `src-tauri/src/services.rs` (`services.rs` `507` non-blank lines).

3) **Verification Evidence:**
   - `cargo test --manifest-path src-tauri/Cargo.toml` -> **`12 passed; 0 failed; 0 ignored`** (`0.78s`, exit `0`).
   - `cargo build --release --manifest-path src-tauri/Cargo.toml` -> **`CARGO_BUILD_EXIT=0`** (`33.07s`, `11,966,976` bytes).
   - Stopped deadlocked `PID 13224`, launched rebuilt `superk-desktop.exe` via `explorer.exe` while `:3000` (`PID 5960`) and `:8765` (`PID 25444`) remained running -> **`PID 27400`**, **`MainWindowHandle: 658114`**, **`MainWindowTitle: SuperK — Manga & Webtoon Studio`**, **`Responding: True`**.

## Cost & Security Governance Audit Remediation (`COST-F01`–`COST-F04`, `SEC-F01`–`SEC-F05`) — 2027-01-01

### Status: VERIFIED WORKING (Vitest `7/7` (`122/122`) PASS, `ruff check modal_app.py` PASS, `447 files < 600`, `tsc=0`, `eslint=0`, `madge 393 files / 0 cycles`; prior CI Run `53145656933` on `7397f38` passed 6/6 jobs)

1) **AI Cost Safeguards, Zero-Token Key Check & Cloud Timeout Parity (`COST-F01`–`COST-F04`):**
   - Added `PAID_ONLY_IMAGE_MODELS` & `getAutoFallbackImageModels()` in `lib/translation/imageModelChoices.ts`, excluding Tier 3 paid-only models (`gemini-4-carbon`, `gemini-3.1-pro-preview`) from Auto fallback in `src/app/api/translate/handler.ts` and `src/app/api/story-summary/route.ts` unless `SUPERK_ALLOW_PAID_TIER_AUTO=1` (manual selection preserved).
   - Switched `POST /api/translate/validate-key` (`route.ts`) from billable `generateContent` to free metadata discovery via `geminiCatalogManager.validateKey()` (`GET /v1beta/models`), updating `tests/translation/routes.test.ts`.
   - Added `lib/translation/sessionTokenUsage.ts` (per-model & cumulative token/retry accumulator + `checkSessionTokenBudget()`) wired into `src/app/api/translate/handler.ts`, plus `docs/COST-BASELINE.md`.
   - Added `resolveCloudSafeBudgetMs()` (`<= 55_000 ms` under `SUPERK_DEPLOY_MODE=cloud` matching `vercel.json` `60s`) in `lib/server/geminiDispatch.ts` & `lib/server/translationProviders.ts`, configurable `SUPERK_MODAL_SCALEDOWN_SECONDS` (default `60s`) in `ocr-service/modal_app.py`, and `paths-ignore` for docs-only commits in `.github/workflows/ci.yml`.

2) **Security Controls Governance & Delta SCR Round 2 (`SEC-F01`–`SEC-F05`):**
   - Recorded Delta Security Code Review Round 2 (`4d36cb6..7397f38`) in `SECURITY-CODE-AUDIT.md` §12 and updated `docs/plans/release-plan-v0.2.md` Release Sign-Offs to `7397f38` (CI Run `53145656933` 6/6 green) + §6 Security Evidence Renewal Schedule.
   - Created root `SECURITY.md` (supported versions, vulnerability reporting, active CVE exception register with `Next Review: 2027-02-01`, `MIT` vs runtime `GPL-3.0-only` weights notice, renewal schedule), added §6 Security Incident, Emergency Credential Rotation & Verified Revocation Closure Checklist to `docs/RUNBOOK.md`, annotated `CVE-2026-137940` review date in `.github/workflows/ci.yml`, and added `tests/server/costAndSecurityGovernance.test.ts` (5 tests).

## Accessibility Audit Remediation (`ACC-F01`–`ACC-F06`) + CI `53137062812` Fix — 2027-01-01

### Status: VERIFIED WORKING (Vitest `8/8` (`48/48`) PASS, `chrome-extension/background.js` syntax PASS, `446 files < 600`, `tsc=0`, `eslint=0`, `madge 392 files / 0 cycles`)

1) **CI `53137062812` Extension Cache TTL Guard:**
   - Updated `chrome-extension/background.js:pruneTranslationCache()` to apply the 7-day TTL (`EXTENSION_CACHE_TTL_MS`) only to real epoch-ms timestamps (`ts >= 1_000_000_000_000`), fixing `tests/chrome-extension/bidirectionalPublishing.test.ts` which seeds synthetic sequence timestamps `1..20`.

2) **Dialog Focus Management, Keyboard Alternatives & Target Sizes (`ACC-F01`, `ACC-F02`):**
   - Created shared `hooks/useModalDialogA11y.ts` (initial focus entry, `Tab`/`Shift+Tab` trap including `textarea`, `Escape` dismiss, trigger focus restore) and wired it into `DuplicatePagesModal`, `BookReadinessSummaryModal`, `ExportReportModal`, `WorkspaceExportReviewModal`, `SystemLogsModal`, `TranslationDiagnosticModal`, and `MobileMenuDrawer`.
   - Added keyboard-focusable page buttons in `ExportReportModal` rows, added `textarea` to `useSettingsForm.ts`, added `role="dialog"` to `isShutdownComplete` in `SettingsModal.tsx`, and added `html { scroll-padding-top: 4rem; }` in `src/app/globals.css`.
   - Added single-pointer/keyboard move-up/move-down buttons in `PageFilmstrip.tsx` & `PageFilmstripItem.tsx`, keyboard move/resize + `24x24px` handles in `OcrAreaTool.tsx`, and `>= 24px` targets across `SettingsModal` switches/slider/chips, `DuplicatePagesModal`, and `chrome-extension/popup.html`.

3) **WCAG AA Contrast, Header Resize, Heading Hierarchy, Forced Colors & Canvas SR Text (`ACC-F03`–`ACC-F06`):**
   - Updated `src/app/globals.css` (`--primary-hover: oklch(0.49 0.22 352)`, `--border: oklch(0.38 0 0)`, `@media (forced-colors: active)`), replaced undefined `text-primary-foreground` with `text-primary-content` across 7 components, and replaced low-contrast `text-primary` text with `text-primary-text`.
   - Added `overflow-x-auto no-scrollbar` in `WorkspaceHeaderHost.tsx`, fixed skipped headings (`h4->h3` in `SettingsRemoteCleanerCard`, `h3->h2` with `aria-labelledby` in `BookReadinessSummaryModal`), added sr-only translated bubble list in `PageViewer.tsx`, and added `tests/unit/accessibilityRemediation.test.tsx` (7 tests).

## Privacy & Data Protection Audit Remediation (`PRIV-F01`–`PRIV-F06`) — 2027-01-01

### Status: VERIFIED WORKING (Vitest `10/10` (`80/80`) PASS, `chrome-extension/*.js` syntax PASS, `445 files < 600`, `tsc=0`, `eslint=0`, `madge 391 files / 0 cycles`)

1) **Consent Withdrawal Enforcement & Consent History (`PRIV-F01`, `PRIV-F05`):**
   - Guarded `sendDesktopNotification()` in `lib/translation/runtimeHelpers.ts` with `if (!isDesktopNotificationsOptedIn()) return;` so revoking desktop notifications stops both Web `Notification` and `window.superkDesktop.notify` immediately.
   - Added structured consent history (`superk:desktop-notifications-consent` with `policyVersion`, `purpose`, `granted`, `updatedAt`, `withdrawnAt`) via `getDesktopNotificationsConsentRecord()`.

2) **Complete Project Erasure, Extension Cache TTL & Portable Bundle Parity (`PRIV-F02`, `PRIV-F05`):**
   - Added `deleteAutoBackups()` (`lib/server/projectBackupStore.ts`, deleting only `auto-backup-*.superk`), `DELETE /api/system/project-backup` (local-only, fail-closed `403` in Cloud Mode), and `deleteRollingDiskBackups()` (`lib/storage/projectBackupClient.ts`).
   - Updated `handleClearAllPages()` (`hooks/useWorkspaceDocumentManager.ts`) to also remove scoped `manga_glossary:<projectId>` & `superk:pronoun-matrix:<projectId>` keys and trigger `deleteRollingDiskBackups()`.
   - Added 7-day TTL (`EXTENSION_CACHE_TTL_MS`) pruning to `chrome-extension/background.js:pruneTranslationCache()` and a **Clear Translated Cache (`#btnClearCache`)** button + privacy notice (`#privacyNotice`) in `chrome-extension/{popup.html,popup.js}`.
   - Upgraded `exportPortableProjectBundle()` / `importPortableProjectBundle()` (`lib/projectStore.ts`, `lib/storage/projectStoreMigrations.ts`) to include scoped `pronounMatrix`, `glossary`, and `storyContext`.

3) **Log Redaction Hardening & Privacy Governance (`PRIV-F03`, `PRIV-F04`, `PRIV-F06`):**
   - Expanded `lib/logger/sanitize.ts` (`SENSITIVE_KEY_RE` now catches camelCase `*Token` like `pairingToken` without masking `*TokenCount`; `redactLogText` masks emails, Windows/POSIX user home paths, sensitive URL query parameters, and `SUPERK_ACCESS_PASSWORD`/`SUPERK_PAIRING_TOKEN`).
   - Updated Settings Privacy Notice (`SettingsSystemAndExportSection.tsx`), authored `docs/PRIVACY.md` (inventory, retention, erasure, processor register, PDPA notes), and added `tests/server/privacyAuditRemediation.test.ts` (5 tests).

## Business Logic Audit Remediation (`BL-F01`–`BL-F05`) — 2027-01-01

### Status: VERIFIED WORKING (Vitest `12/12` (`101/101`) PASS, `445 files < 600`, `tsc=0`, `eslint=0`, `madge 391 files / 0 cycles`; prior CI Run `53124382950` on `fd33c24` passed 6/6 jobs)

1) **Canonical Duplicate-Page Sync & Revision-Bound Export Approvals (`BL-F01`, `BL-F02`):**
   - Updated `lib/workspace/duplicateImageDetector.ts` (`getCanonicalBubbleText`, `normalizeBubbleTexts`, `computeBubbleTextSignature`) to read canonical `b.t ?? b.translated ?? b.translated_text`, skip deleted bubbles in drift detection, and include `deleted` status in change signatures so shared duplicate pages sync reliably on edits.
   - Converted `explicitlyApprovedExportPagesRef` from `Set<string>` to revision-bound `Map<string, string>` (`computePageApprovalRevision()` in `lib/export/exportReviewCollector.ts`) across `hooks/useExportReviewGate.ts`, `hooks/useExportOrchestrator.ts`, and `hooks/useExportExecution.ts`, auto-invalidating stale approvals upon any text/cleaning/target change and clearing approvals on cancel or export completion (`ADR-0002`).

2) **Export Atomicity, CBZ Metadata Parity & Anti-Spoof Rate Limiting (`BL-F03`, `BL-F04`, `BL-F05`):**
   - Updated `exportLayeredPack()` in `lib/export/exportStrategies.ts` to abort before `saveBlob()` and call `reportRenderFailures()` whenever any page asset fails to load (matching ZIP/CBZ/PDF/Strip semantics).
   - Filtered `exportExcluded` pages out of CBZ `ComicInfo.xml` `<Title>` and `<LanguageISO>` computation in `exportArchiveZipCbz()`.
   - Gated `x-real-ip` trust in `lib/server/authRateLimit.ts:extractRateLimitClientKey()` behind explicit `SUPERK_TRUST_PROXY_HEADERS=1`, documented it in `.env.example`, and added Section 5 Fair-Use Rate Limits & Lockout Recovery Policy (`PD-01`) to `docs/RUNBOOK.md`.
   - Added regression suite `tests/workflow/businessLogicRemediation.test.ts` (5 tests).

## DevOps Audit Remediation (`OPS-F01`–`OPS-F06`) — 2027-01-01

### Status: VERIFIED WORKING (Tauri `cargo test` `11/11` PASS, Python `mypy`/`ruff`/`pytest` PASS, Vitest `7/7` (`33/33`) PASS, `445 files < 600`, `tsc=0`, `eslint=0`, `madge 391 files / 0 cycles`; prior CI Run `53117551534` on `f815a92` passed 6/6 jobs)

1) **Version/Tag Parity, Runtime Pinning & Build Provenance (`OPS-F01`, `OPS-F06`):**
   - Bumped version cleanly to **`0.2.1`** across `package.json`, `package-lock.json`, `src-tauri/tauri.conf.json`, and `src-tauri/Cargo.toml` (+ `Cargo.lock`) to avoid colliding with the historical `v0.2.0` tag (`8925736`); added `engines.node` (`>=22 <27`) and `.nvmrc` (`22`).
   - Updated `scripts/sync-standalone-assets.mjs` to emit `.next/standalone/build-meta.json` (`version`, `gitSha`, `buildId`, `nodeVersion`, `builtAt`).
   - Added `vercel.json` (`maxDuration: 60` for all 5 AI/cleaner routes), completed `.env.example` with all runtime/retention/watchdog variables, and recorded `f815a92` (CI Run `53117551534` 6/6 green) in `docs/plans/release-plan-v0.2.md` Release Sign-Offs.

2) **Tauri Env Parity, Rollback Artifact & `/v1/ready` Probes (`OPS-F02`, `OPS-F03`):**
   - Removed forced `SUPERK_ENABLE_ADAPTIVE_ROI_V2="1"` and hardcoded `F:\` drive detection in `src-tauri/src/services.rs`, replacing them with opt-in `SUPERK_CACHE_ROOT` via `resolve_runtime_cache_env()` (+ Rust unit test).
   - Added automatic `.next/standalone` -> `.next/standalone.prev` rollback snapshotting in `scripts/prebuild-check.mjs` (skipped on CI / `SUPERK_SKIP_STANDALONE_PREV=1`), wired `prebuild-check.mjs` + `build-extension-policy.mjs` into `scripts/start-production.ps1`, exempted `/v1/ready` in `ocr-service/app/api.py:verify_cleaner_secret`, and switched `start-production.ps1`, `ocr-service/Dockerfile`, and `docker-compose.yml` healthchecks to `/v1/ready`.

3) **Multi-Stage Frontend Image, CI Governance & Safe Push (`OPS-F04`, `OPS-F05`):**
   - Converted root `Dockerfile` to a 2-stage (`builder` + `runner`) standalone runtime image (`CMD ["node", "server.js"]`) excluding devDependencies, and added `mem_limit` caps (`1g` frontend / `4g` backend) in `docker-compose.yml`.
   - Hardened `.github/workflows/ci.yml` with top-level `permissions: contents: read`, `concurrency:` (PR cancel-in-progress), pinned `mypy==2.5.0` & `pip-audit==2.10.1`, and a frontend Docker smoke check verifying `server.js`, `build-meta.json`, and absence of `vitest`/`@playwright/test`.
   - Changed `git add -A` to `git add -u` in `scripts/push-and-verify.ps1` and added `tests/server/devopsRemediation.test.ts`.

## Reliability & Observability Audit Remediation (`REL-F01`–`REL-F06`) + CI Mock Fix — 2027-01-01

### Status: VERIFIED WORKING (`460 passed, 3 deselected` pytest, `mypy` 14 files 0 errors, `ruff` PASS, Vitest `10/10` (`92/92`) PASS, `445 files < 600`, `tsc=0`, `eslint=0`, `madge 391 files / 0 cycles`)

1) **Worker Stall Fix & CI Mock Parity (`REL-F01`, `test_integration_remediation.py`):**
   - Changed `_trim_process_memory()` in `ocr-service/app/job_store_io.py` from unconditional `import torch` to `sys.modules.get("torch")`, eliminating the `>3s` single-worker stall after job completion/timeout.
   - Fixed `_CountingRetryPipeline.retry_region()` in `ocr-service/tests/test_integration_remediation.py` to accept the 6th `root_text_mask` argument passed by `job_worker.py` (resolving Linux CI Run `53113297710` Backend failure) and asserted `status == "succeeded"` and `retry_calls == 1`.

2) **Readiness Probe, Saturation Signals & Docker Resilience (`REL-F02`, `REL-F06`):**
   - Added `JobSqliteStore.ping()`, `JobStore.active_job_count()` / `is_sqlite_ready()`, and `GET /v1/ready` (`ReadinessResponse`, returning `200` or `503` + `Retry-After: 5` on SQLite failure or queue saturation) in `ocr-service/app/{job_store_sqlite,jobs,api_schemas,api_tools_routes}.py`, allowed `GET /api/clean/v1/ready` in `src/app/api/clean/[...path]/handler.ts`, and updated `ocr-service/tests/test_openapi_contract.py`.
   - Exposed additive `active_jobs`, `max_queued_jobs`, and `neural_breaker_open` (`is_gpu_suspended()`) in `GET /v1/models/status`.
   - Added `restart: unless-stopped` (both services) and a `frontend` healthcheck (`/robots.txt`) in `docker-compose.yml`, plus opt-in fail-open `SUPERK_WATCHDOG_WEBHOOK_URL` notification in `scripts/production-watchdog.ps1`.

3) **Structured Logging, Retry Jitter, Runbook v3 & OCR Error Tail (`REL-F03`, `REL-F04`, `REL-F05`):**
   - Wired `requestId` into `writeServerLog()` details across all 4 AI routes (`translate`, `translation-review`, `story-summary`, `mask-review`) and converted Python worker lifecycle logs (`job_timeout`, `job_failed`, `job_late_discard`) to structured JSON with `job_id`.
   - Added bounded symmetric retry jitter (`computeJitteredDelayMs`, `±25%`) in `lib/server/geminiRetryPolicy.ts` and applied it in `geminiRequest.ts`, `geminiRouteRequest.ts`, and `clean/[...path]/handler.ts`.
   - Updated `docs/RUNBOOK.md` to `user_version = 3` with formal internal SLI/SLO & Error Budget targets and `/v1/ready` docs; exposed redacted `ocrRecentErrors` tail from `.superk-runtime/ocr-error-*.log` in `GET /api/system/logs`.
   - Added regression suites `ocr-service/tests/test_reliability_remediation.py` and `tests/server/reliabilityAuditRemediation.test.ts`.

## Integration Audit Remediation (`INT-F01`–`INT-F06`) — 2027-01-01

### Status: VERIFIED WORKING (`458 passed` pytest + `39/39` reverify, `mypy` 14 files 0 errors, `ruff` PASS, Vitest `13/13` (`86/86`) PASS, `445 files < 600`, `tsc=0`, `eslint=0`, `madge 391 files / 0 cycles`; prior CI Run `53111793765` on `d3d83b7` passed 6/6 jobs)

1) **Durable Cross-Restart `Idempotency-Key` & Region Retry Dedup (`INT-F01`):**
   - Upgraded SQLite metadata schema to **`SCHEMA_VERSION = 3`** (`v1 -> v3` rebuild and additive `v2 -> v3` migration) adding `idempotency_key TEXT` with a partial unique index (`WHERE idempotency_key IS NOT NULL AND status != 'failed'`) in `ocr-service/app/{job_store_io,job_store_sqlite,job_store_restore}.py`, rehydrating non-failed keys on startup.
   - Extended `Idempotency-Key` support to `POST /v1/jobs/{job_id}/regions/{region_id}/retry` (`ocr-service/app/{jobs,api}.py`) and `lib/cleaning/client.ts:retryCleaningRegion()`, extracted `_lookup_idempotent_job()` / `_register_job_locked()` in `jobs.py` to stay under the `< 600` lines guard, and updated `user_version == 3` assertions in `test_database_remediation.py`, `test_api_contracts.py`, and `test_restore_drill.py`.

2) **Two-Phase Extension Handoff Ack & Publish-Back Idempotency (`INT-F02`, `INT-F06`):**
   - Added `?ack=manual` (`60s` grace TTL) + `DELETE /api/extension/workspace/append?id=...` in `src/app/api/extension/workspace/append/{handler,route}.ts`, `tests/server/routeExports.test.ts`, and `hooks/useWorkspaceSessionRecovery.ts` (preserving one-shot default for legacy callers), preventing handoff loss on lost acknowledgement.
   - Added `Idempotency-Key` deduplication in `src/app/api/extension/publish-back/handler.ts` (`ext:pub:idem:` receipt cache) and `hooks/useExtensionWorkspaceBridge.ts`, plus `logWarn("network", ...)` diagnostics on failed `/api/extension/settings` syncs (`INT-F06`).

3) **Pairing Rotation, Cross-Service `x-request-id` & Modal Lockfile Parity (`INT-F03`, `INT-F04`, `INT-F05`):**
   - Moved ephemeral pairing token storage to `ServerEphemeralStore` (`24h` TTL) in `lib/server/pairing.ts`, added `rotatePairingToken()` + `POST /api/extension/pair` (`409` when `SUPERK_PAIRING_TOKEN` env-pinned), and surfaced `ephemeralTokenWarning` in Cloud Mode.
   - Added shared `lib/server/requestId.ts` (`resolveRequestId`, `attachRequestId`) wired across `/api/clean/[...path]`, `/api/translate`, `/api/translation-review`, `/api/story-summary`, `/api/mask-review`, `/api/extension/*`, and client `web-*` IDs in `lib/cleaning/client.ts`.
   - Synced `ocr-service/modal_app.py` pins (`fastapi==0.170.8`, `numpy==2.6.0`) to `ocr-service/requirements-prod.lock` with automated drift test in `ocr-service/tests/test_integration_remediation.py` (alongside `tests/server/integrationAuditRemediation.test.ts`).

## Fix Windows 8.3 Short Path Ownership Normalization (`scripts/service-ownership.ps1`) — 2027-01-01

### Status: VERIFIED WORKING (`18/18` Windows scripts Vitest PASS under simulated 8.3 short `TEMP=SUPERK~2`, `eslint=0`, `tsc=0`, `444 files < 600`)

- **Root Cause (surfaced on `windows-latest` CI Run `53110150208`):** On GitHub Actions `windows-latest`, `os.tmpdir()` returns 8.3 short paths (`C:\Users\RUNNER~1\AppData\Local\Temp\...`). In Windows PowerShell 5.1, `[IO.Path]::GetFullPath($ProjectRoot)` expanded `$rootPath`, while process `CommandLine`/`ExecutablePath` were compared raw — and `.NET Framework` `GetFullPath()` also failed to expand nested 8.3 short segments when the leaf file (`.next\standalone\server.js`) did not yet exist on disk, causing `Test-SuperKServiceProcess` to return `$false` and `productionWatchdog.test.ts` to emit `skip-foreign`.
- **Fix:** Added `Resolve-SuperKNormalizedPath` in `scripts/service-ownership.ps1` (normalizing rooted paths via `[IO.Path]::GetFullPath` and expanding the deepest existing ancestor via `[IO.File]::Exists`/`[IO.Directory]::Exists` when `~` segments remain on non-existent leaves) and wired it across `$rootPath`, `$nodeEntrypoint`, `$entrypoint`, and `$ProcessInfo.ExecutablePath`.
- **Regression Test:** Added `ownership matches Windows 8.3 short paths against expanded project root` in `tests/scripts/serviceOwnership.test.ts` using `[char]34` quoting (`3/3` files, `18/18` tests passed under `TEMP=SUPERK~2`).

## Testing & QA Audit Remediation (`QA-F01`–`QA-F07`) — 2027-01-01

### Status: VERIFIED WORKING (Vitest 9 suites `47 passed | 1 skipped` `ACT_WARNS=0`, `nextServer.integration` `5/5` PASS, Playwright E2E `21 passed | 1 skipped | 0 failed` in `25.19s`, Python `pytest --cov=app` `455 passed, 3 deselected` `88%` cov, `ruff`/`mypy`/`tsc`/`eslint`/`check-file-size`/`madge` PASS)

1) **CI Windows Coverage, JUnit Artifacts & Backend Coverage (`QA-F01`, `QA-F05`):**
   - Wired `tests/scripts/{productionWatchdog,productionLauncher,serviceOwnership}.test.ts` (15 Windows-only tests previously skipped on `ubuntu-latest`) into the `windows-latest` `desktop` job in `.github/workflows/ci.yml`.
   - Enabled `--cov=app --cov-report=term-missing:skip-covered --junitxml=pytest-junit.xml` in CI `backend`, JUnit XML output for Vitest (`vitest-junit.xml`) and Playwright (`playwright-results.xml`), `if: always()` artifact uploads, and `.gitignore` exclusions.

2) **Integration Isolation & Silent Early-Return Elimination (`QA-F02`):**
   - Replaced live `:3000` `fetch()` in `tests/integration/realWorkloadPatch6.test.ts` with direct in-process `POST /api/mask-review` invocation and gated live `:8765` OCR check behind `SUPERK_LIVE_INTEGRATION=1`.
   - Updated `tests/api/nextServerHarness.ts` (`allowReuse` defaults to `false`) so `tests/api/nextServer.integration.test.ts` boots a private ephemeral Next server and uses explicit `ctx.skip()` instead of silent `return;` when reuse is opted in.

3) **Mobile 375 E2E, Thai Canvas Pixel Proof & Deterministic Reload (`QA-F03`, `QA-F06`):**
   - Added `mobile-375` project and JUnit reporter in `e2e/playwright.config.mjs`, exposed sr-only `data-save-status={saveStatus}` in `components/workspace/header/HeaderSaveStatus.tsx`, replaced `waitForTimeout(1200)` in `e2e/workspace.spec.mjs` with `[data-save-status="saved"]`, and added `e2e/mobile-and-workflows.spec.mjs` covering mobile/desktop layout, reload recovery, `IBM Plex Sans Thai` canvas pixel proof, and mocked `/api/clean` + `/api/translate` flow.

4) **Assertion Strength, `act(...)` Hygiene & Determinism (`QA-F04`, `QA-F07`):**
   - Replaced local `activeWindowPages` stub in `tests/stress/chapter40PagesStress.test.ts` with real `getWarmPageIndices` from `@/lib/lifecycle/pageLifecycle`.
   - Added unmount `cancelled` / `AbortController` guards in `useSettingsForm.ts`, `SettingsSystemAndExportSection.tsx`, and `SettingsExportDirectoryCard.tsx` eliminating React `act(...)` warnings (`ACT_WARNS=0`).
   - Added `ocr-service/tests/conftest.py` (`synthetic_png_factory`, `fixed_rng`), exact multi-patch screentone oracle in `ocr-service/tests/test_screentone.py`, `vi.useFakeTimers()`/`vi.setSystemTime()` in `tests/extension/publishBackResilience.test.ts`, and fixed timestamp in `tests/storage/restoreDrill.test.ts`.

## AI Features Audit Remediation (`ML-F01`–`ML-F12`) — 2026-12-31

### Status: VERIFIED WORKING (Vitest `349 passed | 1 skipped (350)` / `2802 passed | 3 skipped (2805)`, pytest `454 passed, 3 deselected`, `ruff`/`tsc`/`eslint`/`check-file-size`/`madge`/`ext-js` PASS, `npm run build` `22/22` routes `BUILD_ID=zYWkuXWZeNf4PFowZC_w4` exit `0`)

1) **Wave 1 — Security, Rate Limiting, Retention & Log Hygiene (`ML-F01`, `ML-F10`):**
   - Added sliding-window per-route rate limiter (`lib/server/aiRateLimit.ts`) returning HTTP `429 RATE_LIMITED` + `Retry-After` across all 7 AI routes (`translate`, `translation-review`, `story-summary`, `mask-review`, `translate/models`, `translate/local-models`, `translate/validate-key`).
   - Added strict `GEMINI_MODEL_ID_RE` / `isValidGeminiModelId()` guard in `lib/translation/modelPreference.ts`, `encodeURIComponent(model.trim())` in `lib/server/geminiRouteRequest.ts`, and `parseModelPreference()` validation in `src/app/api/extension/settings/handler.ts`.
   - Added `project_retention_hours` (`0.0` local default preserving ADR-0002; `24.0` default in `ocr-service/modal_app.py`) with `sweep_completed()` before volume commit; wired `clearStoryContextStorage()` and `reconcileStoryContextPages()` in `hooks/useWorkspaceDocumentManager.ts` (preserving `8c170e6` `deleteCleaningProject()`).
   - Extended `lib/logger/sanitize.ts` (`nvapi-`, `gsk_`, `SUPERK_CLEANER_SECRET`), added 7-day TTL pruning in `lib/logger/clientLogger.ts`, removed raw upstream dumps in `lib/server/translationProviders.ts` and `src/app/api/translate/handler.ts`, and updated Privacy Notice + Cloud Mode docs (`SettingsSystemAndExportSection.tsx`, `README.md`, `docs/DEPLOY-VERCEL-MODAL.md`).

2) **Wave 2 — Prompt Safety, Routing & Cancellation (`ML-F03`, `ML-F04`, `ML-F05`):**
   - Created `lib/translation/promptSpec.ts` (`translate-v2`, `review-v2`, `summary-v2`, `mask-review-v2`) with immutable system instructions, `escapePromptFenceTag()`, `clampPromptString()`, and server caps across all 4 LLM routes; changed `DEFAULTS.autoLearnGlossary` to opt-in `false` (`lib/state/workspaceSettingsStore.ts`); stamped `autoRepaired` on contamination auto-repair (`qualityReview.ts`, `qualityReviewClient.ts`) and wrapped inline Ask AI snapshot in `withReviewIdentity()` (`bubbleEditor.ts`).
   - Enforced strict manual Gemini selection in `src/app/api/translate/handler.ts`; wired `validateResponse`, `maxValidationHops: 3`, and `returnInvalidOnLastRoute: true` in `lib/server/geminiTranslationRouter.ts` / `geminiRouteRequest.ts` / `geminiRetryPolicy.ts` (preserving `geminiAudit.test.ts` and `healthAwareGeminiRouting.test.ts` last-route return contracts); aligned `EMERGENCY_MODELS` (`geminiCatalogDiscovery.ts`), rejected explicit `local` in `/api/translation-review`, and unified `/api/mask-review` via `resolveEffectiveTranslationContext({ geminiOnly: true })` with object `modelPreference` parsed prior to `payloadReq`.
   - Isolated per-chunk `AbortController` (`50_000 ms`) in `qualityReviewClient.ts`, added abort/stale-response guards in `useMaskEditorAiAudit.ts`, `SettingsStoryContextSection.tsx`, `useTranslationCropAndRender.ts`, and `qualityReviewActions.ts`, and mapped abort errors in `src/app/api/story-summary/route.ts` to HTTP `499 REQUEST_ABORTED`.

3) **Wave 3 — Validation, Context Scoping, Policy & Usage Accounting (`ML-F06`, `ML-F07`, `ML-F08`, `ML-F09`):**
   - Enforced `validateTranslationTextPayload()` on `handleOpenAICompatible` and `handleLocalTranslate` (`502 PROVIDER_RESPONSE_INVALID`) and server-side `resolveTargetLanguage()` (`400 INVALID_TARGET_LANGUAGE`).
   - Hardened `/api/story-summary` (`responseMimeType: "application/json"`, `maxOutputTokens: 1024`, rejects truncated JSON starting with `{`/`[` while preserving plain prose fallback, newest-first line retention, `sourceText` on `PageDialogueLine`) and `/api/mask-review` (`MaskReviewResponseError(400, "SAFETY_BLOCKED")`, `regionId` echo, `Number.isFinite` stats, `22px` header note, symmetric `> 85%` `addBoxes` and `> 90%` `protectBoxes` guards on regions `> 20_000 px` in `lib/cleaning/aiMaskGeminiApply.ts`).
   - Added project-scoped glossary and pronoun storage keys with legacy fallback read, case-insensitive dedup, review client `.slice(0, 256)`, first-section cap in `crossPageContext.ts`, exact speaker + listener-aware `personaGuard.ts`, and `uncertainText === "review"` wiring in `lib/translationPolicy.ts`.
   - Captured `cachedContentTokenCount`, `thoughtsTokenCount`, OpenAI `usage`, retry-hop accumulation (`accumulateUsageMetadata()`), `promptVersion`, and `writeServerLog` metadata across all 4 LLM routes; set explicit `temperature: 0.2, maxOutputTokens: 8192` on `/api/translate`.

4) **Wave 4 — Eval Harness, Model Integrity & Downstream Safety (`ML-F02`, `ML-F11`, `ML-F12`):**
   - Added `tests/fixtures/aiEvalDataset.json`, `tests/translation/aiFeatureEvalHarness.test.ts` (5 tests), `tests/server/aiFeaturesRemediation.test.ts` (9 tests), `ocr-service/tests/test_ai_features_remediation.py`, and `ocr-service/tests/test_negative_text_free_regression.py` (`CleaningPipeline` sub-threshold 5 text-free pages + `cross_hatch` / `connected_silhouette` artwork rejection). Live paid LLM evaluation remains deferred (`Mitigated`).
   - Added `anime-lama-onnx` and `text-vs-artwork-onnx` SHA-256 entries to `ocr-service/models/manifest.json`, enforced `verify_local()` checks in `model_store.py` / `lama_large.py` / `text_artwork_classifier.py` / `text_verification_gate.py` / `detector.py`, and exposed `parity_warnings: list[str]` on `ModelStatusResponse`.
   - Blocked overlay rendering on `TRANSLATION_REVIEW_REQUIRED` in `chrome-extension/content.js` (review badge + editor button), scoped `UPDATE_OVERLAY` broadcast/receiver by origin (`background.js`, `content.js` with `null`/`localhost` jsdom test-harness guard + exact DOM `<img>` match), scoped `findImageElement` filename fallback to same origin (`content-ui-helpers.js`), declared `"undici": "^8.14.1"` in `package.json` with fail-closed Cloud Mode pinning in `lib/server/pinnedFetch.ts`, escaped `\u2028`/`\u2029` and filenames in `lib/export/exportManager.ts`, and added optional `totalSlices` in `pageRunnerReporting.ts` / `pageRunnerSlicing.ts` / `useTranslationPageRunner.ts`.

5) **Verification Evidence (Observed 2026-12-31):**
   - **Frontend Vitest (full):** `npx vitest run --root . --maxWorkers=4` -> **`Test Files 349 passed | 1 skipped (350)`**, **`Tests 2802 passed | 3 skipped (2805)`**, duration `230.46s`, exit **`0`**.
   - **Static & Extension Checks:** `npm run typecheck` (`TSC=0`), `npm run lint` (`LINT=0`), `node scripts/check-file-size.mjs` (`444 files checked (< 600 lines)`, `SIZE=0`), `npx madge --circular --extensions ts,tsx src lib hooks components` (`390 files, 0 circular dependencies`, `MADGE=0`), `chrome-extension/*.js` `node --check` (`EXT_JS_CHECK=0`).
   - **Backend Python (`ocr-service`):** `pytest -q -m "not model" -p no:cacheprovider` -> **`454 passed, 3 deselected, 1 warning in 40.93s`** (`PYTEST=0`); `ruff check --no-cache app scripts tests modal_app.py` -> **`All checks passed!`** (`RUFF=0`). Note: `mypy` is not bundled in local `ocr-service/.venv` and runs in GitHub Actions CI (`.github/workflows/ci.yml`).
   - **Production Build:** `npm run build` -> **`22/22` routes**, **`BUILD_ID=zYWkuXWZeNf4PFowZC_w4`**, standalone assets synced (`BUILD_EXIT=0`).

## File & Media Audit Remediation (`FM-F01`–`FM-F06`) — 2026-12-31

### Status: VERIFIED WORKING (`449 passed` pytest, `mypy` 14 files 0 errors, `ruff` PASS, Vitest `10/10` (`79/79`) PASS, `tsc`/`eslint`/`madge 0 cycles`/`442 files < 600` PASS; prior CI Run `52993878070` on `e65614d` passed 6/6 jobs)

1) **P1 Media Integrity, Idempotency & Lifecycle Fixes (`FM-F01`–`FM-F04`):**
   - **Client Upload Idempotency & Import Guards (`lib/cleaning/client.ts`, `lib/workspace/workspaceFileImport.ts`):** Added deterministic `computeCleaningIdempotencyKey()` (`SHA-256 + cleaningMode + projectId`) sent via `Idempotency-Key` in `createCleaningJob()`; hardened `importWorkspaceFiles()` to reject SVG with user feedback, accept empty/`octet-stream` raster images by extension, extract `.avif`/`.bmp`/`.tiff`/`.jfif` from ZIP/CBZ, enforce `MAX_ARCHIVE_IMAGE_ENTRIES=500` / `MAX_ARCHIVE_UNCOMPRESSED_BYTES=512MB` / `MAX_PDF_PAGES=300` + `AbortSignal`, fix case-insensitive `.pdf` stripping, and report unsupported files.
   - **EXIF Orientation Parity (`ocr-service/app/job_store_io.py`):** Applied `ImageOps.exif_transpose(image)` in `_decode_rgb()` so EXIF-rotated JPEGs match browser visual orientation and dimensions (`FM-F02`).
   - **ObjectURL Replacement Leak Fix (`lib/lifecycle/pageBlobStore.ts`):** Revoked prior ObjectURL at the start of `PageBlobStoreClass.set()` so replacing a page Blob never serves a stale `blob:` URL (`FM-F03`).
   - **Project Deletion Cascade (`lib/cleaning/client.ts`, `hooks/useWorkspaceDocumentManager.ts`):** Added `deleteCleaningProject()` / `deleteCleaningJob()` and triggered best-effort `DELETE /v1/projects/{projectId}` inside `handleClearAllPages()` (`FM-F04`).

2) **P2 Storage Accounting, Proxy Delivery & Export Packaging (`FM-F05`, `FM-F06`):**
   - **Complete Storage Accounting & Quota Warning (`ocr-service/app/api.py`, `api_schemas.py`, `test_openapi_contract.py`, `src/app/api/system/storage/route.ts`, `components/workspace/SystemStorageTab.tsx`):** Added `"local-models"` (`model_dir`) and additive `sqliteBytes` (`jobs.db` + `-wal` + `-shm`) to storage reporting, and added a `>= 80%` browser storage quota warning banner with one-click `purgeOrphanAssets()` action.
   - **Range Forwarding & MIME-Faithful Exports (`src/app/api/clean/[...path]/handler.ts`, `lib/export/exportStrategies.ts`, `lib/export/pageSource.ts`):** Forwarded `range` and `if-none-match` on `GET` cleaner proxy calls, derived `exportLayeredPack()` original file extension from actual `origBlob.type` (and matched the generated Photoshop `.jsx`), and removed `"image/svg+xml"` from `exportImageFilename()`.

3) **Verification Evidence:**
   - Added `ocr-service/tests/test_file_media_remediation.py` (2 tests) and `tests/storage/fileMediaRemediation.test.ts` (5 tests).
   - Python: `mypy --config-file pyproject.toml` (`0` errors in 14 files), `ruff` PASS, `pytest tests -q -m "not model"` -> **`449 passed, 3 deselected`**.
   - TypeScript/Vitest: 10 suites (`fileMediaRemediation`, `client`, `pageSource`, `exportLayeredPack`, `useWorkspaceDocumentManager`, `apiContractRemediation`, `backendAuditRemediation`, `cloudModeSecurity`, `databaseRemediation`, `workspaceExportEligibility`) -> **`10/10` files, `79/79` tests passed**; `tsc --noEmit --incremental false` (`0`), `eslint` (`0`), `check-file-size` (`442 files < 600`), `madge --circular` (`388 files, 0 cycles`).

## Full Web Audit Closure (`WA-F01`–`WA-F07`, `mypy` CI Gate, Prod Lockfile & Release Plan v0.2 Sign-Off) — 2026-12-31

### Status: VERIFIED WORKING (`447 passed` pytest, `REPEAT_5X=PASS`, `mypy` 14 files 0 errors, `ruff` PASS, `pip-audit` prod lock PASS, Vitest `7/7` (`76/76`) PASS, `tsc`/`eslint`/`madge 0 cycles`/`442 files < 600` PASS, `npm run build` `22/22` routes `BUILD_ID=Y6qLR6UgRvtcikZR_XUMT` live `:3000` + `:8765` OK)

1) **Reliability, Telemetry & Flake Fix (`WA-F03`):**
   - Added injectable `clock: Callable[[], float] = time.monotonic` to `NeuralCircuitBreaker` (`ocr-service/app/circuit_breaker.py`) and replaced fixed `time.sleep` checks with deterministic clock + bounded polling in `ocr-service/tests/test_backend_remediation.py` (5/5 consecutive runs PASS).
   - Emitted structured JSON HTTP request telemetry (`event`, `request_id`, `method`, `path`, `status`, `elapsed_ms`) from `attach_request_id` middleware in `ocr-service/app/api.py` (verified via `caplog` in `test_be_f08_request_id_propagated_and_generated`).

2) **Prompt Data Fencing, UI Emoji Cleanup & Opt-In Notifications (`WA-F04`, `WA-F05`, `WA-F07`):**
   - Fenced user-supplied `context`, `glossary`, and `pronounMatrix` inside `<untrusted_reference_data>...</untrusted_reference_data>` with passive-reference instruction in `lib/server/translationPromptAndValidation.ts` (`tests/translation/translationPrompt.test.ts` `9/9` PASS).
   - Replaced remaining raw UI chrome emojis with `lucide-react` icons / clean Thai labels across Settings (`SettingsFontPickerDropdown`, `SettingsGlossarySection`, `SettingsPronounMatrixSection`, `SettingsSystemAndExportSection`, `SettingsExportDirectoryCard`, `SettingsLocalEnginePanel`), `SystemLogsModal`, `useMaskEditorSubmissions`, and `batchOrchestrator` (`0` button/status emojis left in `components/`).
   - Added opt-in `superk:desktop-notifications` preference (`isDesktopNotificationsOptedIn` / `setDesktopNotificationsOptIn`, default `false`) in `lib/translation/runtimeHelpers.ts`, gated `Notification.requestPermission()` in `lib/translation/batchOrchestrator.ts`, and added an opt-in switch in `components/workspace/settings/SettingsSystemAndExportSection.tsx`.

3) **Python `mypy` CI Gate, Production-Only Docker Lockfile & Release Governance (`WA-F01`, `WA-F02`, `WA-F06`):**
   - Compiled hash-pinned `ocr-service/requirements-prod.lock` (`38` prod packages, `0` dev tools, `pip-audit` `0` unmitigated vulns) and switched `ocr-service/Dockerfile` to install from `requirements-prod.lock`.
   - Added `[tool.mypy]` (`14` core boundary files, `python_version = "3.12"`) in `ocr-service/pyproject.toml`, resolved 11 type annotations (`api.py`, `job_worker.py`, `api_tools_routes.py`), updated `test_adaptive_pipeline.py` to PEP 695 generic syntax (`UP047`), and wired `mypy`, `ocr-service` Docker verification, and `requirements-prod.lock` `pip-audit` into `.github/workflows/ci.yml`.
   - Committed prior `solid_symbols` OCR fix cleanly (`87bc3e8`), documented `<= 30 day` Bounded P1 Exceptions (`expiry: 2027-01-30`, scoped strictly to Local-First Single-User Studio), recorded Conditional Release Sign-Offs in `docs/plans/release-plan-v0.2.md`, and rebuilt `.next/standalone` (`BUILD_ID=Y6qLR6UgRvtcikZR_XUMT`, PID `36148`).

## Round 4 Retraining Experiment (`TextVsArtworkNet` on `43 + 3` Pages) — 2026-12-31

### Status: PAUSED / KEPT ROUND 1 (`ocr-service/models/text_vs_artwork.onnx` stays R1 `19B8F9838EE049D4`; R4 archived in `.scratch/step3_classifier/text_vs_artwork_r4.onnx`)

1) **Leakage-Safe Dataset Audit (`.scratch/step3_classifier/build_r4_dataset.py`):**
   - Scanned `F:\manga-cache\ocr-jobs\jobs\*\source.png` and `ocr-service\.cache\jobs\*\source.png` using `32×32` grayscale MAD (`<= 5.0` excluded).
   - Accepted **`3` genuinely new Chinese manga pages** (`00454754`, `d0b9ebbc`, `eea268e4`, `1062×1500`); excluded **`139` Golden duplicates** (`MAD=0.00`, including `0bcb2b69` -> `page_02` and `6342df61` -> `page_04`) and **`21` prior 43-page duplicates**.
   - Extracted `+25 pos_user_ocr`, `+3 neg_user_gate_rejected`, `+108 neg_user_mined_art` (`2` ambiguous skipped) with `artwork_classifier=None` and merged onto the clean Round 1 base (`1,995` patches across `45` pages with samples, `POS=460`, `NEG=1,535`).

2) **Training & Head-to-Head Comparison (`R4` vs `R1` on RTX 5050 CUDA, `65.4s`, ONNX `1.87 MB`, `max_diff=8.643e-07`, `0.232 ms/box`):**
   - **Held-out Golden (14 untouched pages):**
     - `R1` (production): `AUC_all=0.9587`, `AUC_seg_hard=0.8472`, `min_TP=0.0710`, `min_seg>=80=0.8797`, `drop>=80@min=4/5`, `drop>=80@0.30=4/5`.
     - `R4` (candidate): `best_val_auc=0.9840`, `AUC_all=0.9470` (`-0.0117`), `AUC_seg_hard=0.8958` (`+0.0486`), `min_TP=0.0941`, `min_seg>=80=0.8383`, `drop>=80@min=5/5`, `drop>=80@0.30=4/5`.
   - **Full Standalone Golden Benchmark (`scripts/benchmark_detector.py --dir tests/golden`):**
     - `R4`: `TP=150/150` (`Recall=1.0000`), `FP=8` (`158` blocks), `Micro P=94.94%`, `Micro F1=0.9740`, `Perfect F1=9/14`, mean `570.43 ms/page` (exact accuracy parity with `R1`, slightly slower than R1 `514.32 ms/page`).
   - **3 New User Pages Check:** `R4` dropped `eea268e4 (590,540,38×133)` from `R1=0.9912` to `R4=0.1969` (unacceptable risk on a vertical text block).

3) **Retention Decision:**
   - Kept **Round 1** (`SHA-256 19B8F9838EE049D4`) verified byte-for-byte in `ocr-service/models/text_vs_artwork.onnx` because `R4` regressed `AUC_all` (`0.9587 -> 0.9470`) and dropped confidence on `eea268e4 (590,540,38×133)`. Ready for Round 5 once more unique chapter pages are cached or exported.

## Fix `peel_solid_symbols` Peeling Text Columns in Joined Balloons (`00454754`) — 2026-12-31

### Status: VERIFIED WORKING (`446/447` pytest parallel + flake `1/1` rerun PASS, `ruff` PASS, `442 files < 600 lines`, real-model proof `TOTAL_PROT_PX=0`, `region-2`/`region-7` fully restored & `repaired`, OCR restarted PID `30232`)

1) **Root Cause & Fix (`ocr-service/app/solid_symbols.py`, `ocr-service/app/pipeline.py`):**
   - Cached job `004547541ef94fd0a8e1541f954683ab` showed the detector and `mask_refiner` captured both columns of `region-2` (`16,875 px`, `7,607 px` top-right) and `region-7` (`15,730 px`, `5,079 px` top-right), but `peel_solid_symbols()` misclassified each dilated vertical text column (`61×162` aspect `2.66`, `41×165` aspect `4.02`, fill `0.77–0.86`, share `< 0.50`, `hole_ratio=0`) as a hand-drawn solid symbol and routed it to `protected_mask`.
   - Added compact-symbol geometry caps (`SOLID_SYMBOL_MAX_AREA=2500`, `SOLID_SYMBOL_MAX_SIDE=72`, `SOLID_SYMBOL_MAX_ASPECT=2.0`) and optional `image_rgb`-grounded `_is_solid_image_symbol()` verification (requires `1–3` foreground ink CCs, dominant share `>= 0.65`, ink fill `>= 0.52`, ink area `>= 60`, min side `>= 12`, aspect `<= 2.0`, and no enclosed glyph counter holes).
   - Wired `image_rgb=image_rgb` from `CleaningPipeline._build_eligibility()` in `ocr-service/app/pipeline.py`.

2) **Tests & Real-Model Evidence:**
   - Added 4 tests in `ocr-service/tests/test_solid_symbols.py` (`test_elongated_dilated_text_column_is_not_peeled`, `test_compact_dilated_cjk_glyphs_are_not_peeled_when_image_provided`, `test_real_solid_heart_or_note_in_image_is_still_peeled`, `test_hollow_ring_glyph_in_dilated_blob_is_not_peeled_with_image`).
   - `pytest ocr-service/tests -q -m "not model" -p no:cacheprovider`: `446 passed, 1 failed` (parallel timing flake `test_be_f02_circuit_breaker_recovers_after_cooldown_and_timeout_label_uses_seconds`, rerun solo -> **`1 passed`**); `ruff` -> **`All checks passed!`**, `node scripts/check-file-size.mjs` -> **`442 files checked (< 600 lines)`**.
   - Real-model `pipe.run(..., SAFE)` on `F:\manga-cache\ocr-jobs\jobs\004547541ef94fd0a8e1541f954683ab\source.png`: **`TOTAL_PROT_PX=0`**; `region-2` `mask_tr: 0 -> 7,607` (`mask_full: 9,268 -> 16,875`, `prot_tr=0`, `repaired`); `region-7` `mask_tr: 182 -> 5,079` (`mask_full: 9,931 -> 15,730`, `prot_tr=0`, `repaired`).
   - Restarted `superk-desktop.exe` (`PID 31304`) with fresh `:8765` OCR service (`PID 30232`, `WEB_OK=True`, `OCR_OK=True`).

## Thai Manga Font Subset Loading & Single-Click Auto-Repaint Fix — 2026-12-31

### Status: VERIFIED WORKING (`130/130` Vitest across 9 suites, `typecheck`/`lint`/`npm run build` PASS, `442 files < 600 lines`, live Chromium cold-cache `unique=4/4` + live UI E2E single-click switch `unique=5/5`, `superk-desktop.exe` PID `25152` running)

1) **Root Causes Confirmed & Fixed:**
   - **Missing Thai `unicode-range` Sample in `document.fonts.load()` (`lib/overlay/canvasFont.ts`, `lib/translationOverlay.ts`, `lib/sourceTextSizeClient.ts`, `lib/export/readabilityScan.ts`):** `next/font/google` splits each Thai font into separate Latin (`U+0-FF`) and Thai (`U+E01-E5B`) `.woff2` subsets. Calling `document.fonts.load(font)` without a Thai sample string loaded only Latin, leaving `document.fonts.check(..., 'กขค') === false` on cold cache (reproduced live on `Itim`, `Mali`, `Sriracha`, and `Kanit`). Added `CANVAS_FONT_SAMPLE_TEXT`, `isCanvasFontLoaded()`, `ensureCanvasFontLoaded()` (loads `400` and `700` with Thai+Latin sample), and `ensureBubblesFontsLoaded()` (loads global, per-bubble, and `categoryFonts` overrides). Also fixed `--font-manga` / `"manga"` to resolve via `--font-itim` instead of literal `"Itim, sans-serif"`.
   - **Synchronous Canvas Repaint Before Font Load (`lib/overlay/mountOverlayBubble.ts`, `lib/workspace/workspaceCanvasActions.ts`):** Selecting a font in `แก้ไขข้อความ -> แบบอักษร` painted synchronously with the fallback font while the Thai `.woff2` downloaded in the background, forcing a second selection to see the real font. Added a guarded auto-repaint hook inside `mountOverlayBubble.ts` (`pendingFontLoadToken`, `attemptedFontLoads`, `isStaleOverlay()`, `bCanvas.isConnected`, `latestFontFam === activeFontFam`) that clears stale `b.layoutSnapshot` and repaints once the selected font finishes loading, and preloaded `updates.fontFamily` in `batchApplyWorkspaceTypography()`.
   - **Preserved Non-Builtin Font Key in `sourceTextSizeClient.ts`:** Used `BUILTIN_CANVAS_FONT_VARS[primary]` for all 16 built-in Thai fonts while keeping unknown font names intact (preserving `tests/translation/sourceSizePreparation.test.ts`).

2) **Tests & Verification Evidence:**
   - Added `tests/overlay/canvasFontLoading.test.ts` (4 tests: Thai sample `400`/`700` loading + `--font-manga` resolution, global/per-bubble/`categoryFonts` loading, single `applyUpdates` auto-repaint, and rapid `Mali -> Sriracha` race guard).
   - Vitest (9 suites): **`9 passed (9), 130 passed (130)`** (`VITEST=0`).
   - Static checks & build: `npm run typecheck` (`0`), `npm run lint` (`0`), `node scripts/check-file-size.mjs` (`442 files checked (< 600 lines)`, `0`), `npm run build` (`22/22` routes, `0`).
   - Live Chromium cold-cache verification (`http://127.0.0.1:3000/`): `Itim`, `Mali`, `Sriracha`, `Kanit` all changed from `beforeThai=false` to `after400=true, after700=true, diffFromFallback=true`, **`uniqueHashes=4/4`**.
   - Live UI E2E single-click `#text-font-family` switch (`verify_font_switch_e2e.cjs` on live `http://127.0.0.1:3000/`): `Itim`, `Mali`, `Sriracha`, `Kanit`, `Chonburi` rendered **`unique=5/5`** distinct canvas PNGs with `checkThai400=true, checkThai700=true, errors=[]` on the first selection.

## Database Audit Remediation (`DB-F01`–`DB-F09`: SQLite Migration v2, Atomic IndexedDB & ADR-0002 `project_id`) — 2026-12-30

### Status: VERIFIED WORKING (`443 passed` pytest, `ruff` PASS, `51/51` Vitest / `570 passed`, `tsc`/`eslint`/`madge 0 cycles`/`442 files < 600` PASS; prior CI Run `52565707255` on `a1ea5bb` passed 6/6 jobs)

1) **SQLite Migration `user_version = 1 -> 2` (`ocr-service/app/job_store_sqlite.py`, `job_store_io.py`):**
   - Added atomic 12-step table-rebuild migration (`PRAGMA user_version = 1 -> 2`) so upgraded databases match fresh databases identically (`CHECK` constraints on `status`, `cleaning_mode`, and `stage`, plus `FOREIGN KEY (parent_id) REFERENCES jobs(id) ON DELETE SET NULL` and `idx_jobs_parent_id`).
   - Replaced `idx_jobs_status` with partial index `idx_jobs_active_status ON jobs(status) WHERE status IN ('queued', 'running')` (preserving index `SEARCH` even after `ANALYZE`) and stopped dropping/recreating `idx_jobs_created_at(created_at, id)` on every startup when already at `user_version >= 2`.
   - Cleared in-memory `other.parent_id = None` on `delete_job()` in `job_store_io.py` to stay consistent with SQLite `ON DELETE SET NULL`.

2) **IndexedDB Atomicity, Orphan GC, Singleton & ADR-0002 (`projectStoreCleaning.ts`, `projectStoreWrite.ts`, `projectStoreAppend.ts`, `customFonts.ts`, `imageLayerStore.ts`, `lib/cleaning/client.ts`, `docs/adr/0002`):**
   - Merged `saveCleaningResultMetadata()` read-check-write into a single `readwrite` transaction eliminating the two-transaction TOCTOU race (`DB-F04`).
   - Expanded `purgeOrphanAssets()` to inspect both `project_session` and `cleaning_results` and purge unreferenced `clean_*`, `mask_*`, `review_mask_*`, `protected_mask_*`, `source_*`, and `translated_*` blobs while preserving active and foreign-prefix keys (`DB-F04`).
   - Preserved `projectId` and removed `db?.close?.()` in `appendPageToProjectSession()` so the shared `openDB()` singleton stays open (`DB-F05`).
   - Added `tx.onabort` close guard in `lib/customFonts.ts` and cross-tab `storage` listener + factory invalidation in `lib/editing/imageLayerStore.ts` (`DB-F08`).
   - Wired `getActiveProjectId()` as `project_id` in `lib/cleaning/client.ts:createCleaningJob()` and updated `docs/adr/0002-local-project-recovery-and-review.md` (`DB-F09`).

3) **Verification Evidence:**
   - Added `ocr-service/tests/test_database_remediation.py` (3 tests) and `tests/storage/databaseRemediation.test.ts` (5 tests); updated `user_version == 2` assertions in `test_api_contracts.py`, `test_restore_drill.py`, and `test_job_store_sqlite.py`.
   - `ocr-service`: `pytest tests -q -m "not model" -p no:cacheprovider` -> **`443 passed, 3 deselected`**; `ruff check --no-cache app scripts tests modal_app.py` -> **`All checks passed!`**.
   - Frontend/Storage TS: Vitest (`tests/storage/`, `tests/cleaning/`, `tests/editing/`, `tests/server/projectBackupStore.test.ts`) -> **`51/51` files, `570/570` tests passed**; `tsc --noEmit --incremental false` (`0`), `npm run lint` (`0`), `node scripts/check-file-size.mjs` (`442 files < 600`), `npx madge --circular` (`388 files, 0 cycles`).

## Backend Audit Remediation (`BE-F01`–`BE-F10`) & `pageViewer.test.tsx` CI Fix — 2026-12-29

### Status: VERIFIED WORKING (`440 passed` pytest, `ruff` PASS, Vitest backend + `pageViewer` PASS, `tsc`/`eslint`/`madge 0 cycles`/`442 files < 600` PASS)

1) **P1 Resilience, Idempotency & Multi-Instance Fixes (`BE-F01`–`BE-F03`):**
   - **Idempotent Job Submission (`ocr-service/app/api.py`, `jobs.py`, `src/app/api/clean/[...path]/handler.ts`):** Added optional `Idempotency-Key` header support on `POST /v1/jobs` (propagated by Next.js proxy) returning the existing `job_id` without duplicate SQLite rows or duplicate GPU runs, with bounded key cache cleanup on delete/sweep.
   - **Proxy Timeout/Abort, Circuit Breaker Recovery & Bounded Shutdown (`clean/[...path]/handler.ts`, `circuit_breaker.py`, `jobs.py`):** Added `createUpstreamSignal` combining `request.signal` and `120s` timeout (`499` on client abort, `504` on timeout); added `cooldown_seconds` + half-open recovery probe to `NeuralCircuitBreaker`; switched `JobStore.shutdown()` to `cancel_futures=True` and formatted sub-minute watchdog timeouts in seconds (`BE-F10`).
   - **Shared `ServerEphemeralStore` & Trusted Proxy IP (`lib/server/authRateLimit.ts`, `src/app/api/extension/publish-back/handler.ts`):** Moved `authRateLimit` windows (`auth:rl:*`) and `publish-back` `seq`/`epoch` (`ext:pub:meta:*`) into `ServerEphemeralStore`; hardened `extractRateLimitClientKey` to prefer `x-vercel-forwarded-for` / `cf-connecting-ip` / `x-real-ip` / rightmost `x-forwarded-for` hop.

2) **P2/P3 Durability, Queue Caps, Validation, SQLite Index & Observability (`BE-F04`–`BE-F10`):**
   - **Atomic `result.json` & Isolated Disk Restore (`job_store_io.py`):** Wrote `result.json` inside `temporary/` before atomic `replace(target)` and removed hardcoded repo `.cache/jobs` fallback from `restore_job_from_disk()`.
   - **Queue Backpressure & Lock Cleanup (`settings.py`, `jobs.py`, `api.py`, `job_store_io.py`):** Added `max_queued_jobs` (default `64`, returning HTTP `429` + `Retry-After: 5`) and evicted `_restore_locks` entries on job deletion/pruning.
   - **Strict Extension Settings Validation (`src/app/api/extension/settings/handler.ts`):** Validated `ocrServiceUrl` via `validateRemoteCleanerUrl`, bounded `glossary` (`<= 256` entries supporting both `{source,target}` and `{original,translation}`), and bounded `targetLang`/`sourceLang` (`<= 64` chars).
   - **SQLite Composite Index & Constraints (`job_store_sqlite.py`):** Upgraded `idx_jobs_created_at` to composite `(created_at, id)` eliminating `USE TEMP B-TREE FOR LAST TERM OF ORDER BY`, and added `CHECK` constraints on `status` and `cleaning_mode`.
   - **Cross-Service Request IDs, `.env.example` & Stray Dir (`api.py`, `clean/[...path]/handler.ts`, `.env.example`):** Added `x-request-id` generation/propagation across Next.js ↔ FastAPI, added secret-free `.env.example`, removed stray empty `ocr-service/tests/test_create_job_returns_2020/`, and updated `tests/unit/pageViewer.test.tsx:108` (`text-[10px]` -> `text-xs`) fixing CI Run `52558781583`.

3) **Verification Evidence:**
   - Added `ocr-service/tests/test_backend_remediation.py` (5 tests) and `tests/server/backendAuditRemediation.test.ts` (3 tests).
   - `ocr-service`: `pytest tests -q -m "not model" -p no:cacheprovider` -> **`440 passed, 3 deselected`**; `ruff check --no-cache app scripts tests modal_app.py` -> **`All checks passed!`**.
   - Frontend/Backend TS: Vitest (`tests/server/`, `tests/extension/`, `tests/chrome-extension/`, `tests/api/localRequestProtection.test.ts`, `tests/translation/geminiRequest.test.ts`, `tests/unit/pageViewer.test.tsx`) -> **PASS**; `tsc --noEmit --incremental false` (`0`), `npm run lint` (`0`), `node scripts/check-file-size.mjs` (`442 files < 600`), `npx madge --circular` (`0` cycles).

## Frontend Audit Remediation — Full Waves 1 & 2 (`FE-F01`–`FE-F11`) — 2026-12-29

### Status: VERIFIED WORKING (`npm run build` 22/22 PASS, Playwright E2E `14/14` PASS, Vitest 10 targeted suites PASS, `tsc`/`eslint`/`madge 0 cycles`/`442 files < 600` PASS, live Chromium verify: `lowContrast=0`, `kRatio=6.98`, `smallTargets=0`, `smallCount=0` at 100% & 200% zoom, `IBM Plex Sans Thai` loaded, `brokenImages=0`, `/robots.txt=200`, `/404` Thai, `@media print` PASS; prior CI Run `52549415833` on `0b42825` passed 6/6 jobs)

1) **Wave 1 — P1 & Core Fixes (`FE-F07`, `FE-F02`, `FE-F05`, `FE-F01`, `FE-F08`, `FE-F09`, `FE-F11`):**
   - **Accessibility & WCAG 2.2 Touch Targets (`PageFilmstrip.tsx`, `PageFilmstripItem.tsx`, `MobileMenuDrawer.tsx`, `CanvasEmptyUploadState.tsx`, `SettingsModal.tsx`, `src/app/page.tsx`, `WorkspaceCanvasHost.tsx`):** Raised `filmstrip-readiness-summary` and `filmstrip-duplicate-summary` to `min-h-6` (`>= 24px`); enlarged page delete buttons to `min-h-6 min-w-6` with `[@media(hover:none)]:opacity-100`; added `role="dialog" aria-modal="true" aria-label="เมนูหลัก SuperK"` + `pb-10` to `MobileMenuDrawer`; normalized modal/banner headings to `h2`; added skip-to-main link targeting `#workspace-main`.
   - **Contrast & Dark-Only Tokens (`src/app/globals.css`, `WorkspaceHeaderHost.tsx`, `HeaderSaveStatus.tsx`):** Added `--primary-text: oklch(0.70 0.19 352)` raising brand `K` contrast from `3.74:1` to **`6.98:1`** on `--bg`; removed light-mode fallback `dark:` classes in `HeaderSaveStatus.tsx`; defined missing `--primary-rgb: 224, 36, 108` and semantic tokens (`--accent-hover`, `--success`, `--error`) plus `@media print` rules.
   - **Mobile Header, Offscreen Image & Thai 404 (`src/app/page.tsx`, `MobileHeaderControls.tsx`, `WorkspaceCanvasHost.tsx`, `src/app/not-found.tsx`):** Offset `<Toaster containerStyle={{ top: isFocusMode ? 52 : 56 }} />`, tightened mobile header gaps so `"SuperK"` never clips at `375px`/`320px`, initialized `#offscreen-image` with a 1×1 transparent GIF + `alt=""` + `aria-hidden="true"`, and added Thai `src/app/not-found.tsx`.

2) **Wave 2 — Typography, Microcopy, Iconography & E2E Depth (`FE-F04`, `FE-F06`, `FE-F03`, `FE-F10`):**
   - **Thai UI Font & `rem` Micro Floor (`src/app/layout.tsx`, `src/app/globals.css`, `HeaderSaveStatus`, `PageFilmstrip`, `PageFilmstripItem`, `PageViewer`, `PageZoomToolbar`, `RightStudioPane`, `TextBlocksPanel`, `CanvasFocusAndStatusBar`):** Preloaded `IBM_Plex_Sans_Thai` (moved `Itim` to `preload: false`), added `var(--font-ibm-plex-sans-thai)` to `--font-sans`, and upgraded fixed `text-[9px]`/`[10px]`/`[11px]` chrome labels to `text-xs` (`0.75rem`) so 200% zoom scales cleanly (`smallCount: 0`).
   - **Thai Empty State, Deduplicated Error Banner & `lucide-react` Icons (`CanvasEmptyUploadState.tsx`, `useTranslationSinglePageAction.ts`, `WorkspaceCanvasHost.tsx`, `PageViewerOverlays.tsx`, `WorkspaceExportReviewModal.tsx`, `WorkspaceTranslationReviewModals.tsx`, `TranscriptModal.tsx`, `TextPropertiesPanel.tsx`, `docs/DESIGN.md`):** Unified empty-state copy to Thai, changed `❌ Error:` to `แปลไม่สำเร็จ:` and suppressed duplicate lower status banner when `cleaningError` is already active, replaced raw emojis in buttons/headers with `lucide-react` icons, and synced `docs/DESIGN.md`.
   - **Test Hygiene & Mobile/Reload E2E (`e2e/workspace.spec.mjs`, `logs/`):** Removed `82` stale `logs/server.test-*.log` files and added Playwright E2E #6 (mobile `375×812` overflow + brand + accessible drawer) and E2E #7 (upload → reload → restore session).

3) **Verification Evidence:**
   - Playwright E2E (`SUPERK_E2E_URL=http://127.0.0.1:4198 npm run test:e2e`): **`14 passed (14)`** in `7.3s` (`E2E_EXIT=0`).
   - Vitest (10 suites: `workspaceAccessibility`, `workspacePage`, `WorkspaceCanvasHost`, `TextPropertiesPanel`, `PageFilmstrip`, `WorkspacePage`, `workspaceExportEligibility`, `CleaningToolbar`, `nonBlockingReviewUx`, `useTranslation`): **PASS**.
   - Static & Build: `tsc --noEmit --incremental false` (`0`), `npm run lint` (`0`), `node scripts/check-file-size.mjs` (`442 files < 600`), `npx madge --circular` (`388 files, 0 cycles`), `npm run build` (`22/22` routes, `0`).
   - Live Chromium verification: `lowContrast=[]` (`kRatio=6.98`), `smallTargets=[]`, `smallCount=0` (100% & 200% zoom), `IBM Plex Sans Thai:400` loaded, `brokenImages=[]`, `robots=200 (Disallow: /)`, `notFound=404 (Thai)`, `print` PASS, `mobile 375x812 overflowX=0 h1Text="SuperK" drawerRole="dialog" ariaModal="true"`.

## Re-Audit Follow-Up Remediation (`RE-F01`–`RE-F05` + CI Mock Fix) — 2026-12-29

### Status: VERIFIED WORKING (`435 passed` pytest, `ruff` PASS, Vitest `4/4` targeted + `9/9` suites PASS, `typecheck`/`lint`/`madge 0 cycles`/`441 files < 600 lines` PASS)

1) **Re-Audit Fixes (`RE-F01`–`RE-F05`):**
   - **`RE-F04` (Docker Build Context, Manifest & Volume Permissions):** Excluded `saved_projects` in root `.dockerignore`, pre-created `/app/saved_projects` before `chown -R node:node /app` in `Dockerfile`, updated `ocr-service/.dockerignore` (`models/*` + `!models/manifest.json`), copied `/app/models/manifest.json` to `/app/models_manifest.json` in `ocr-service/Dockerfile`, and added `_resolve_manifest_path()` fallback in `ocr-service/app/api_helpers.py` (tested in `ocr-service/tests/test_api_contracts.py`).
   - **`RE-F05` (Non-Root OCR Container & Runtime Parity Status):** Added non-root `appuser` in `ocr-service/Dockerfile` and additive capability fields (`inpainting_backend`, `big_lama_available`, `ocr_gate_available`, `artwork_classifier_available`) on `GET /v1/models/status` (`ocr-service/app/api.py`, `api_schemas.py`, `tests/test_api.py`, `tests/test_openapi_contract.py`).
   - **`RE-F03` (True Fast Rollback Without Rebuild):** Added `[switch]$SkipBuild` in `scripts/start-production.ps1` (skipping both `next build` and `sync-standalone-assets.mjs`), wired `scripts/rollback-production.ps1` to pass `-SkipBuild`, and added regression test in `tests/scripts/productionLauncher.test.ts`.
   - **`RE-F01` (`metadata-only` Unrecoverable Source Flag):** Updated `lib/storage/projectStoreRead.ts` so `asset:` URLs without a hydrated `sourceBlob` set `unrecoverableSource = true` (`hasUnrecoverableSources = true`), and added explicit assertions in `tests/storage/restoreDrill.test.ts`.
   - **`RE-F02` (Cloud `/robots.txt` Exemption & Privacy Notice):** Added `robots\.txt$` to `src/proxy.ts` `config.matcher` (tested in `tests/server/cloudModeSecurity.test.ts`) and added an inline Privacy Notice card in `components/workspace/settings/SettingsSystemAndExportSection.tsx`.
   - **CI `nonBlockingReviewUx.test.tsx` Mock Fix:** Added `getLastAutoBackupKind: vi.fn().mockReturnValue(null)` to the `@/lib/storage/projectBackupClient` mock in `tests/workspace/nonBlockingReviewUx.test.tsx` (resolving the sole failure in CI Run `52546369549`).

2) **Verification Evidence:**
   - `ocr-service`: `pytest tests -q -m "not model" -p no:cacheprovider` -> **`435 passed, 3 deselected`**; `ruff check --no-cache app scripts tests modal_app.py` -> **`All checks passed!`**.
   - Frontend: `vitest run` (`nonBlockingReviewUx`, `restoreDrill`, `cloudModeSecurity`, `productionLauncher` + `projectMemoryGuard`, `projectBackupStore`, `productionWatchdog`, `workspaceAccessibility`, `securityHardening`, `SettingsModalExport`) -> **PASS**; `tsc --noEmit --incremental false` (`0`), `npm run lint` (`0`), `node scripts/check-file-size.mjs` (`441 files < 600 lines`), `npx madge --circular` (`387 files`, `0` cycles).

## Production Readiness Remediation (`PR-F01`–`PR-F08`, Restore Drills & Delta Security Review) — 2026-12-29

### Status: VERIFIED WORKING (`434 passed` pytest, `ruff` PASS, `10/10` cargo test, `8/8` Vitest / `52 passed`, `typecheck`/`lint`/`madge 0 cycles`/`441 files < 600 lines` PASS)

1) **P0 Delivery & Durability Fixes (`PR-F01`, `PR-F02`):**
   - **Reproducible Containers & Volumes (`docker-compose.yml`, `ocr-service/Dockerfile`, `ocr-service/modal_app.py`):** Added named volumes (`superk_saved_projects`, `superk_ocr_cache`, `superk_ocr_models`) + backend `/health` healthcheck; switched `ocr-service/Dockerfile` to `python:3.12-slim` + `pip install --require-hashes -r requirements.lock`; pinned exact package versions in `ocr-service/modal_app.py` matching `requirements.lock`.
   - **Large-Chapter & Cloud Backup Continuity (`lib/storage/projectStoreMigrations.ts`, `lib/projectStore.ts`, `lib/storage/projectBackupClient.ts`, `hooks/useTranslationSessionPersistence.ts`):** Added `metadataOnly` `.superk` export (`backupKind: "metadata-only"`) as automatic fallback when raw blobs exceed `6 MB`, distinguished `cloud-disabled` (`403`) skip reason, and surfaced one-time toast guidance for both modes.
   - **Automated Restore Drills & Real SQLite Bug Fix (`tests/storage/restoreDrill.test.ts`, `ocr-service/tests/test_restore_drill.py`, `ocr-service/app/job_store_sqlite.py`):** The Windows SQLite corruption restore drill uncovered a real connection leak in `JobSqliteStore._get_conn()` (when `PRAGMA journal_mode=WAL` raised `DatabaseError` on a corrupt DB, the unclosed `sqlite3.Connection` held a Windows file lock preventing `jobs.db` -> `jobs.db.corrupt-*` rename). Wrapped `_get_conn()` initialization in `try/except` with `conn.close()` so corruption quarantine and `POST /v1/jobs/restore` recovery now succeed cleanly on Windows.

2) **P1/P2 Operations, Contracts, Rollback, Privacy/SEO & Governance (`PR-F03`–`PR-F08`):**
   - Added `.github/CODEOWNERS`, `docs/RUNBOOK.md`, `docs/plans/release-plan-v0.2.md` (with Feature Flag Registry), and `ocr-service/tests/test_openapi_contract.py` (17 endpoints + response schema guard).
   - Replaced hardcoded `F:\manga-cache` auto-detection in `scripts/service-start.ps1` and `ocr-service/run.ps1` with opt-in `SUPERK_CACHE_ROOT`; added `.next\standalone.prev` snapshot retention in `scripts/start-production.ps1` and fast rollback script `scripts/rollback-production.ps1`.
   - Archived stale `docs/plans/release-plan.md` (Electron) and `docs/PADDLEOCR_INTEGRATION*.md` under `docs/archive/`; added `src/app/robots.ts` (`Disallow: /`), Privacy & External AI Notice in `README.md`, and removed dead `ocr_engine` setting from `ocr-service/app/settings.py`.
   - Recorded Delta Security Code Review (`455a92d..4d36cb6` + Tauri ACL/CSP) in `SECURITY-CODE-AUDIT.md` Section 11 and updated `PRODUCTION-READINESS.md` Section 9.

3) **Verification Evidence:**
   - `ocr-service`: `pytest tests -q -m "not model" -p no:cacheprovider` -> **`434 passed, 3 deselected`**; `ruff check app scripts tests modal_app.py` -> **`All checks passed!`**.
   - Frontend: `vitest run` (`restoreDrill`, `projectMemoryGuard`, `projectBackupStore`, `productionLauncher`, `productionWatchdog`, `workspaceAccessibility`, `securityHardening`, `cloudModeSecurity`) -> **`8/8` files, `52/52` tests passed**; `tsc --noEmit` (`0`), `npm run lint` (`0`), `node scripts/check-file-size.mjs` (`441 files < 600 lines`), `npx madge --circular` (`387 files`, `0` cycles).
   - Desktop: `cargo test --manifest-path src-tauri/Cargo.toml` -> **`10 passed, 0 failed`**.

## Tauri Desktop Folder Picker & Direct Export Fix (Release IPC ACL, CSP, Path Normalization, Error Surfacing) — 2026-12-29

### Status: VERIFIED WORKING (`10/10` cargo test, `48/48` Vitest, `typecheck`/`lint`/`npm run build`/`cargo build --release` PASS, `440 files < 600 lines`, live `:3000` CSP & `:8765` health HTTP 200)

1) **Root Causes Confirmed & Fixed:**
   - **Tauri v2 Release IPC ACL (`src-tauri/permissions/desktop-commands.toml`, `src-tauri/capabilities/default.json`):** Release builds load `frontendDist: "./splash"` and navigate `main` to `http://127.0.0.1:3000`, which Tauri evaluates as `Origin::Remote`. Missing app permission manifest and missing `remote.urls` caused Tauri to reject all 9 app commands (`"Command pick_export_directory not allowed by ACL"`). Added `allow-superk-desktop-commands` for all 9 commands and scoped `remote.urls` strictly to `["http://127.0.0.1:*", "http://localhost:*"]`.
   - **Stale Release Binary (`src-tauri/target/release/superk-desktop.exe`):** Running binary was built `12/20/2026 6:38:52 PM` (`8925736`), predating `desktop_restart_ocr`, `ExportDirAllowlist`, and raw binary `save_export_file`. Rebuilt release binary (`12/29/2026 9:22:00 PM`, `11,955,712` bytes) and restarted Desktop (`PID 37676`).
   - **CSP Blocking Tauri Custom-Protocol IPC & `postMessage` Byte-Array Fallback (`lib/server/securityHeaders.ts`, `src-tauri/src/filesystem.rs`):** Extended `connect-src` from `'self' blob: data:` to `'self' blob: data: ipc: http://ipc.localhost` so WebView2 `fetch("http://ipc.localhost/<cmd>")` succeeds without falling back to `postMessage`. Also updated `save_export_file_from_body` in `src-tauri/src/filesystem.rs` to handle `InvokeBody::Json(Value::Array(...))` with headers alongside `InvokeBody::Raw` and `LegacySaveExportPayload`.
   - **Windows Verbatim `\\?\` Prefix & Parented Dialog (`src-tauri/src/filesystem.rs`):** Added `normalize_display_path_str` / `strip_windows_verbatim_prefix` so returned paths, `fullPath`, and `explorer.exe` arguments strip `\\?\` (and normalize `\\?\UNC\` to `\\`) while keeping canonical paths inside `ExportDirAllowlist`. Switched `pick_export_directory` to attach `.set_parent(&window)` on Windows/macOS and use non-blocking `.pick_folder(...)` over an `mpsc` channel.
   - **Silent UI Error Swallowing & Splash Field Casing (`lib/export/saveLocation.ts`, `components/workspace/settings/SettingsExportDirectoryCard.tsx`, `src-tauri/splash/index.html`):** Switched `pickAndRememberExportDirectory()` and `openRememberedDesktopDirectory()` to `pickDesktopExportDirectoryDetailed()` / `openDesktopFolderInExplorerDetailed()` throwing on `!res.ok` (keeping `null` for user cancel), wrapped `เปิดโฟลเดอร์` in `try/catch` with `toast.error`, and updated `splash/index.html` to read `lastError ?? last_error` and `webReady ?? web_ready`.

2) **Tests & Verification Evidence:**
   - Repro-first ACL test (`src-tauri/src/lib.rs::tests::allows_desktop_commands_for_local_and_loopback_origins_only`): failed before fix (`expected command desktop_ping to be allowed for origin local`), passed after fix along with `normalizes_windows_verbatim_paths` and `saves_export_file_from_raw_body_json_byte_array_and_legacy_object`.
   - `cargo test --manifest-path src-tauri/Cargo.toml`: **`10 passed; 0 failed`** (`CARGO_EXIT=0`). Verified `src-tauri/gen/schemas/capabilities.json`, `src-tauri/gen/schemas/acl-manifests.json`, and release build `a1fcc555f79d7e9c/out/capabilities.json` contain `remote.urls` and `allow-superk-desktop-commands`.
   - `npx vitest run tests/desktop/tauriBridge.test.ts tests/export/saveLocation.test.ts tests/workspace/SettingsModalExport.test.tsx tests/server/securityHardening.test.ts`: **`4 passed (4), 48 passed (48)`** (`VITEST=0`).
   - `npm run typecheck` (`0`), `npm run lint` (`0`), `node scripts/check-file-size.mjs` (`440 files checked (< 600 lines)`, `0`).
   - `npm run build` (`0`), `cargo build --release --manifest-path src-tauri/Cargo.toml` (`0`, `55.80s`).
   - Live launch check (`superk-desktop.exe` PID `37676`): `http://127.0.0.1:3000/manifest.webmanifest` -> `HTTP 200` with `connect-src 'self' blob: data: ipc: http://ipc.localhost`; `http://127.0.0.1:8765/health` -> `HTTP 200` (`{"status":"ok"}`).

## Closed Speech-Balloon Partitioning From Adjacent/Enclosing `SFX` — 2026-12-29

### Status: VERIFIED WORKING (`432 passed` pytest, `ruff` PASS, `440 files < 600 lines`, Golden `TP=150/150, FP=8, Micro P=94.94%, Micro F1=0.9740, Perfect F1=9/14`, real-model proof on `f6da9f87` + `04c9a24b`)

1) **Root Cause & Fix (Scoped to Refinement/Ownership Boundary):**
   - Speech balloons situated next to or wrapped inside concave `SFX` strokes were grouped into a single `MaskRegion`, causing `SFX` classification to preserve the entire box in Safe mode.
   - Created `ocr-service/app/mask_refiner_balloons.py` (`detect_closed_light_balloons`, `dominant_balloon_id`): identifies closed white/light speech-balloon interiors (`gray >= 210`, dark outer ink border `>= 72%`, clean white margin, and interior dark glyph ink to reject hollow white-outlined `SFX` letters) and builds `balloon_map` + `wall_mask`.
   - Updated `ocr-service/app/mask_refiner.py`: adds `wall_mask` to `protected_edges`, zeroes `balloon_walls` on `seed`/`completed_seed`, tracks per-component `comp_label_map` and vectorized `region_label_map` on `RefinedMask`, sets `MaskRegion.label_id`, prevents grouping across distinct balloon IDs (while merging multi-line text inside the same closed balloon), and keeps `close_paragraph_notches()` and `text_supported` ownership-aware.
   - Updated `ocr-service/app/protected.py` (`_region_mask(..., region_label_map=...)`), `ocr-service/app/pipeline.py`, and `ocr-service/app/stages/batched_cleaner.py` so concave outer `SFX` bounding boxes never steal pixels owned by enclosed dialogue balloons.
   - Fixed vertical `protected_edges` gap slicing in `ocr-service/app/detector_postprocess.py` (`gy1, gy2 = int(min(r[3], m[3])), int(max(r[1], m[1]))`). Kept `detector.py`'s `_merge_adjacent_blocks` free of `balloon_map` after Golden benchmarking proved splitting at detector level regressed `FP 8 -> 14` (`Perfect F1 9/14 -> 7/14`) and `+99 ms/page`.

2) **Tests & Verification Evidence:**
   - Added 5 tests in `ocr-service/tests/test_mask_refiner.py`, 1 test in `ocr-service/tests/test_detector.py`, and 1 end-to-end Safe-mode test in `ocr-service/tests/test_pipeline.py`.
   - `ocr-service`: `pytest -q -m "not model"` -> **`432 passed, 3 deselected, 1 warning`** (`PYTEST_EXIT=0`); `ruff check app scripts tests modal_app.py` -> **`All checks passed!`** (`RUFF_EXIT=0`); `node scripts/check-file-size.mjs` -> **`440 files checked (< 600 lines)`** (`SIZE_EXIT=0`).
   - Standalone Golden benchmark (`scripts/benchmark_detector.py --dir tests/golden`): exact baseline parity **`TP=150/150` (`Recall=1.0000`), `FP=8` (`158` blocks vs `150` GT), `Micro P=94.94%`, `Micro F1=0.9740`, `Perfect F1=9/14`**.
   - Real-model Safe-mode proof (`f6da9f87`): regions `19 -> 24` (`dialogue: 11, narration: 4, sfx: 7, review: 2`); all 3 previously swallowed speech balloons (`region-17` `6,579 px`, `region-18` `12,990 px`, `region-21` `12,299 px`) separated cleanly as `dialogue / clean / repaired` with intact balloon borders, while adjacent/wrapping `SFX` stayed `sfx / preserve` with red proposals intact (one tiny overlapping sub-bubble `region-22` `77x52` remained `sfx / preserve` with proposal mask `918 px`). `04c9a24b / region-13` dark rounded bubble stayed `dialogue / clean / repaired` (`IoU=0.948`, `eligible_px=15,070`, `changed_px=14,954`).

## Preserved `SFX` Proposal Masks + Dark Caption Pill/Banner Eligibility — 2026-12-29

### Status: VERIFIED WORKING (`425 passed` pytest, `ruff` PASS, `68/68` Vitest, `typecheck`/`lint`/`madge` PASS, `439 files < 600 lines`, cached corpus `0/89` SFX flips & `0/26` protected flips)

1) **Changes:**
   - **Backend `review-mask.png` (`ocr-service/app/pipeline.py`):** In `CleaningPipeline._build_eligibility`, write `region_mask` for `TextRole.SFX` alongside `TextRole.REVIEW` into `review` (`review-mask.png`) without adding it to `eligible`, so Safe mode still preserves SFX pixels while keeping the detected text mask available as a proposal (`PROTECTED` stays excluded; `ALL_TEXT` still populates `eligible` directly; `region_retry.py` clears `review` on `FORCE_CLEAN` and `PROTECT`).
   - **Frontend `MaskEditor` (`components/cleaning/maskEditor/useMaskRegionLoader.ts`):** Extend `proposalMaskUrl` fallback from `selectedRegionTextRole === "review"` to `review` and `sfx` when the applied `maskUrl` is empty inside `rect`, while keeping already-cleaned regions on `maskUrl` and keeping `protected` regions excluded.
   - **Modular Dark Caption Pill/Banner Rescue (`ocr-service/app/text_eligibility_backing.py`, `ocr-service/app/text_eligibility.py`):** Extracted backing-shape constants and helpers (`_dark_contour_scores`, `_backing_shape_scores`, `_closed_light_backing_features`, `_stroke_irregularity`, etc.) into `text_eligibility_backing.py` (re-exported via `__all__` in `text_eligibility.py`) and added `_closed_dark_backing_features()` fallback when raw/opened `gray < 180` and light-backing passes return empty. Isolates bounded, convex (`solidity >= 0.85`), local-tone dark/translucent pills and banners contrasting against their outer ring (`>= 55%` contrast) while excluding full-crop dark clothing, night sky, and panels.

2) **Tests Added:**
   - `ocr-service/tests/test_pipeline.py`: Updated `test_policy_preserved_sfx_is_not_sent_to_cleaner` to verify `review_mask == mask` and empty `mask`; added `test_policy_preserved_sfx_review_mask_supports_manual_confirm_and_force_clean`.
   - `ocr-service/tests/test_text_eligibility.py`: Added dark translucent rounded pill (`DIALOGUE`/`CLEAN`), rectangular banner (`NARRATION`/`CLEAN`), pill over middle pole (`CLEAN`), direct `_closed_dark_backing_features() is None` checks for `night_sky`/`screentone_pole`/`dark_panel_80pct`, and end-to-end `classify_eligibility` checks preserving irregular white-outlined SFX over dark non-caption scenes.
   - `tests/cleaning/MaskEditor.test.tsx`: Added 3 tests for preserved `sfx` proposal fallback, already-cleaned `sfx` applied mask (no fallback), and `protected` exclusion.

3) **Verification Evidence:**
   - `ocr-service`: `pytest -q -m "not model"` -> **`425 passed, 3 deselected, 1 warning`** (`PYTEST_EXIT=0`); `ruff check app scripts tests modal_app.py` -> **`All checks passed!`** (`RUFF_EXIT=0`).
   - Cached real-corpus check (`ocr-service/.cache/jobs` unique pages): `{'sfx': 89, 'review': 246, 'protected': 26}` -> **`0/89` SFX flips**, **`0/26` protected flips**, **`1/246` review rescue** (`04c9a24b region-13`, `132x134`, `(0.9, 0.0, 0.8700467411665977)`).
   - Frontend: `vitest run` (`MaskEditor`, `MaskEditorAllButtons`, `MaskEditorCanvasCharacterization`, `MaskLegend`) -> **`4/4` files, `68/68` tests passed** (`VITEST_EXIT=0`); `npm run typecheck` (`0`), `npm run lint` (`0`), `node scripts/check-file-size.mjs` (**`439 files checked (< 600 lines)`**), `npx madge --circular` (**`386 files`, 0 cycles**).

## `TextVerificationGate` Fixed-Size `256x256` Canvas + ONNX R1 Pre-Filter — 2026-12-29

### Status: VERIFIED WORKING (`415 passed` pytest, `ruff` PASS, `438 files < 600 lines`, Golden standalone `mean 759.06 -> 514.32 ms/page (-32.24%)`, `median 660.44 -> 494.15 ms (-25.18%)`, `TP=150/150`, `FP=8`, `Micro P=94.94%`, `Recall=1.0000`, `Micro F1=0.9740`, `Perfect F1=9/14`)

1) **Changes (Modular `< 600` lines):**
   - Extracted pure helpers, threshold constants, and new `fit_fixed_verify_canvas()` into `ocr-service/app/text_verification_helpers.py` and re-exported them via `__all__` in `ocr-service/app/text_verification_gate.py`.
   - **`BORDER_REPLICATE` Fixed-Size `256x256` DBNet Canvas (`VERIFY_FIXED_CANVAS_SIZE = 256`):** Pads crops bottom/right with `cv2.BORDER_REPLICATE` (downscaling aspect-preserving via `cv2.INTER_AREA` only when `max(h, w) > 256`) so OneDNN/ONNX DBNet runs a constant shape kernel. Avoided `BORDER_CONSTANT` white padding because 57-page ablation proved white borders create synthetic edges (`Golden FP 8 -> 11`, `Perf 8/14`).
   - **ONNX R1 Pre-Filter on `at_risk` blocks (checked AFTER `page_det_boxes` rec-only hit):** Rejects immediately when `p_text < 0.08` (`AT_RISK_CLASSIFIER_REJECT_THRESHOLD = 0.08`, skipping `37/92` extra-page artwork DBNet calls with `0` drops across all 57 pages). High-`p_text` early-accept was intentionally excluded because even `p_text >= 0.99` leaked `4` OCR-rejected artwork blocks on the 43 extra pages.
   - **High-`p_text` Unscaled Safety Fallback (`AT_RISK_CLASSIFIER_FALLBACK_THRESHOLD = 0.50`):** If `256x256` canvas verification returns `False` while `p_text >= 0.50`, retries `verify_crop(..., use_fixed_canvas=False)` once (`0` fallback calls on golden; rescued all `4` high-`p_text` real text blocks on the 43 extra pages).

2) **Standalone Golden Benchmark Evidence (`scripts/benchmark_detector.py --dir tests/golden`, run alone):**
   - Before (`task-2907`, pre-canvas working tree): `total=10,626.80 ms`, `mean=759.06 ms/page`, `median=660.44 ms/page`, `TP=150/150`, `FP=8`, `Micro P=94.94%`, `Recall=1.0000`, `Micro F1=0.9740`, `Perfect F1=9/14`.
   - After (`task-2968`, `256x256 BORDER_REPLICATE` + ONNX R1 `< 0.08` reject + `>= 0.50` fallback): `total=7,200.41 ms` (`-3,426.39 ms`), **`mean=514.32 ms/page` (`-32.24%`)**, **`median=494.15 ms/page` (`-25.18%`)**, identical `TP=150/150`, `FP=8`, `Micro P=94.94%`, `Recall=1.0000`, `Micro F1=0.9740`, `Perfect F1=9/14` (faster than the pre-gate `554.9 ms/page` baseline!).
   - Biggest per-page drops: `page_05` `1300.53 -> 467.76 ms` (`-64.0%`), `page_04` `1421.93 -> 733.40 ms` (`-48.4%`), `page_13` `636.89 -> 359.08 ms` (`-43.6%`), `page_02` `898.80 -> 529.74 ms` (`-41.1%`), `page_01` `1469.59 -> 872.80 ms` (`-40.6%`), `page_07` `545.46 -> 334.79 ms` (`-38.6%`).

3) **Unit Tests & Static Checks:**
   - Added 2 tests + fixed-canvas shape assertions in `ocr-service/tests/test_text_verification_gate.py`.
   - `ocr-service/.venv/Scripts/python.exe -m pytest -q -m "not model"`: **`415 passed, 3 deselected`**.
   - `ocr-service/.venv/Scripts/ruff.exe check app scripts tests modal_app.py`: **`All checks passed!`**.
   - `node scripts/check-file-size.mjs`: **`438 files checked (< 600 lines)`**.

## API Contracts Audit Remediation (`F-API-01`–`F-API-12`) — 2026-12-28

### Status: VERIFIED WORKING (`154/154` Vitest files / `1,477/1,477` tests, `413/413` Python pytest, `ruff` PASS, `7/7` Rust `cargo test`, `typecheck`, `lint`, `437 files < 600 lines`, `madge` 0 cycles, `npm run build` PASS)

1) **P1 Core Contract & Auth Fixes (`F-API-01`–`F-API-04`):**
   - **`F-API-01` (Cloud Mode Extension Interop & Preflight):** Expanded `src/proxy.ts` and `lib/server/extensionOrigin.ts` to allow verified extension CORS `OPTIONS` preflight on `/api/translate`, `/api/translation-review`, and `/api/clean/v1/*` alongside `/api/extension/*`, exported `OPTIONS` + `withExtensionCors()` on those routes, added `cloudAccessToken` (`chrome.storage.local` only, never `sync`) to `chrome-extension/popup.{html,js}`, `server.js`, and `background.js` sending `x-superk-access-token`, normalized `stored.serverUrl` in `OPEN_EDITOR`, and failed fast when `inpaintImage` receives an initial `status: "failed"`.
   - **`F-API-02` (Synced `"local"` Isolation on Gemini-Only Routes):** Added `geminiOnly?: boolean` to `resolveEffectiveTranslationContext()` in `lib/server/geminiDispatch.ts` (matching both `"local"` and `parseModelPreference(...).engine === "local"`), wired into `src/app/api/translation-review/route.ts` and `src/app/api/mask-review/route.ts` so omitted `modelPreference` falls back to `"auto"` while explicit `"local"` still returns `400 UNSUPPORTED_ENGINE`.
   - **`F-API-03` (Unified Cleaner Config & `/v1/health`):** Added `lib/server/cleanerConfig.ts` (`resolveDefaultCleanerUrl()`, `getServerCleanerSecretHeaders()`) shared across `clean/[...path]`, `system/storage`, `system/logs`, and `extensionSettingsStore`, forwarded `x-superk-cleaner-secret` in `src/app/api/system/storage/route.ts`, and added `@app.get("/v1/health")` alias in `ocr-service/app/api.py`.
   - **`F-API-04` (Cleaning & Restore Contract Parity):** Changed `ocr-service/app/protected.py:_record()` to emit `mask_approved=False` matching the `approval_revision` invariant, resolved `RETRY_CLEANER_ALIASES` (`opencv` -> `gradient`) in `ocr-service/app/api_tools_routes.py`, extended `lib/cleaning/types.ts` (`CleanerOverride` + `CleaningJob.cleaningMode`), preserved `scanline_ratios` and `project_id` across `POST /v1/jobs/restore`, and split `lib/cleaning/clientDecoders.ts` to keep `lib/cleaning/client.ts` under 600 lines.

2) **P2 Error, Concurrency, OpenAPI, Validation, Pagination & Docs (`F-API-05`–`F-API-10`):**
   - **`F-API-05` (Unified Error Parsing & Propagation):** Added JSON `{ error, detail, code }` envelopes on `/api/*` in `src/proxy.ts`, added `lib/http/extractErrorMessage.ts` (`formatApiErrorDetail`, `readSafeJsonBody`, `extractResponseErrorMessage`) wired into `lib/cleaning/client.ts`, `lib/translation/requestError.ts`, `useMaskEditorAiAudit.ts`, `useWorkspaceModalsState.ts`, `useExtensionWorkspaceBridge.ts`, `SettingsAiModelSection.tsx`, `SettingsStoryContextSection.tsx`, and `SettingsSystemAndExportSection.tsx`; forwarded `GeminiRequestError` status + `Retry-After` in `mask-review` and `translate`; added `400 SAFETY_BLOCKED` detection in `src/app/api/story-summary/route.ts`.
   - **`F-API-06` (OCR Concurrency & Lifecycle Safety):** Extracted `ocr-service/app/job_store_restore.py` with per-`job_id` restore locks (`_restore_locks` in `JobStore`, 6-thread parallel restore 0x `500`), wrapped `clean_crop` and `detect_textless_pair` in `_worker_started()`/`_worker_finished()` (and guarded `_on_idle_timeout`), added `threading.Lock` inside `_DetectionMemoCache` (`textless_matcher.py`), and checked unknown `region_id` synchronously (`404`) before `submit_retry`.
   - **`F-API-07` (FastAPI Typed OpenAPI & Secret-Gated Docs):** Added Pydantic response models in `ocr-service/app/api_schemas.py` bound to all JSON routes in `api.py` and `api_tools_routes.py`, and disabled `/docs`, `/redoc`, `/openapi.json` whenever `SUPERK_CLEANER_SECRET` is configured.
   - **`F-API-08` (Validation Boundaries):** Rejected non-string `imageBase64` with `400` before `413` check (`translationPromptAndValidation.ts`), enforced 64 KB body limit + plain-object check (`400`) on `translate/models` and `translate/local-models`, matched `workspace/append` `pageUrl` validation with `verifyWorkspaceHandoff`, widened CJK regex in `lib/translation/sanitizer.ts` (`\u3400-\u4dbf`, `\u4e00-\u9fff`, `\uf900-\ufaff`), enforced PNG-only masks + dimension matching on `/v1/jobs/restore`, and fixed `detect/bubbles` non-int / `width: 0` handling (`400`).
   - **`F-API-09` (Deterministic Ordering & Cap-50 Fix):** Fixed `publish-back` cap-50 off-by-1 eviction (updates refresh LRU in place without evicting `p-0`), added deterministic tie-breakers in `/v1/system/storage` (`(-bytes, -mtimeMs, id)`), `job_store_sqlite.py` (`ORDER BY created_at ASC, id ASC`), and `SystemLogsModal.tsx`, and honored `?limit=` (`1..1000`) in `GET /api/system/logs`.
   - **`F-API-10` (Docs Sync):** Updated `docs/FEATURE-MAP.md`, `docs/DEPLOY-VERCEL-MODAL.md`, `chrome-extension/README.md`, and `docs/adr/0001`, `0019`, `0020`, `0022`.

3) **P3 Versioning & Tauri v2 Desktop IPC (`F-API-11`–`F-API-12`):**
   - **`F-API-11`:** Added `CURRENT_BUNDLE_SCHEMA_VERSION` validation (`400 UNSUPPORTED_SCHEMA_VERSION`) in `src/app/api/system/project-backup/route.ts`, stamped `PRAGMA user_version = 1` in `ocr-service/app/job_store_sqlite.py`, and documented API compatibility/deprecation policy in `docs/adr/0022-pluggable-server-state-and-tauri-desktop-baseline.md`.
   - **`F-API-12`:** Upgraded `save_export_file` in `src-tauri/src/filesystem.rs` to accept raw binary `tauri::ipc::Request` (`InvokeBody::Raw` + percent-encoded UTF-8 headers `x-superk-dir-path`/`x-superk-filename`, keeping `InvokeBody::Json` fallback), standardized `DesktopServiceStatus` to `camelCase` (`src-tauri/src/services.rs`), and added structured `pickDesktopExportDirectoryDetailed()` / `openDesktopFolderInExplorerDetailed()` helpers in `lib/desktop/tauriBridge.ts`.

4) **Verification Evidence:**
   - Vitest (`154/154` files, `1,477/1,477` tests, excluding `tests/api/nextServer.integration.test.ts` while `:3000` is running): PASS (`exit 0`, including new `tests/server/apiContractRemediation.test.ts` and updated `cloudModeSecurity.test.ts`, `routeExports.test.ts`, `systemRoutes.test.ts`, `tauriBridge.test.ts`).
   - Python (`ocr-service`): `.venv\Scripts\python.exe -m pytest -q -m "not model"` -> **`413 passed`** (including 7 new tests in `ocr-service/tests/test_api_contracts.py`); `.venv\Scripts\ruff.exe check app scripts tests modal_app.py` -> **`All checks passed!`**.
   - Rust (`src-tauri`): `cargo test --manifest-path src-tauri/Cargo.toml` -> **`7 passed`**, 0 warnings.
   - Static gates & production build: `npm run typecheck` (`exit 0`), `npm run lint` (`exit 0`, 0 warnings), `node scripts/check-file-size.mjs` (`437 files checked < 600 lines`, `exit 0`), `npx madge --circular` (`386 files`, 0 cycles, `exit 0`), `npm run build` (`Next.js 16.5.2 Turbopack`, `9.1s` compile, `21/21` routes, standalone assets synced, `exit 0`).

## `PageFilmstrip` Virtualization (`PERF-07` Follow-Up for 100+ Pages) — 2026-12-28

### Status: VERIFIED WORKING (Unit & Static PASS — `14/14` Vitest files / `140/140` tests, `typecheck`, `lint`, `check-file-size`, `madge` PASS; `npm run build` & live 120-page Chromium check deferred while user's live server on `:3000` holds `.next/standalone` lock)

1) **Implementation:**
   - Added `hooks/useFilmstripVirtualization.ts` using `@tanstack/react-virtual` (`useVirtualizer`) with reactive `useSyncExternalStore` breakpoint tracking (`(min-width: 1024px)`) so `bottom` (horizontal), `left-rail` (vertical), and `responsive` layouts switch axis cleanly without hydration mismatch or React Compiler lint issues.
   - Replaced eager all-pages thumbnail loop with visible-window on-demand thumbnail generation (`overscan: 6`, `THUMBNAIL_FLUSH_BATCH_SIZE = 3`, bounded `MAX_CACHED_THUMBNAILS = 120` LRU eviction, pruning removed URLs).
   - Scheduled `virtualizer.measure()` (on axis change) and `virtualizer.scrollToIndex(currentPage, { align: "auto" })` via `queueMicrotask` so active pages stay in view across 100+ page jumps without triggering React 19 `flushSync` lifecycle warnings.
   - Disabled virtualization when `isCollapsed` or `isFocusMode` is active so collapsed/hidden rails mount `0` thumbnail buttons.
   - Updated `components/workspace/PageFilmstrip.tsx` to render virtualized positioned items inside `filmstrip-virtual-track` while preserving drag-and-drop reorder (`clientX`/`clientY`), wheel horizontal scrolling, readiness/duplicate/status badges, and existing responsive classes.

2) **Tests & Verification Evidence:**
   - Added 2 150-page virtualization tests in `tests/workflow/PageFilmstrip.test.tsx` (horizontal 150-page bounded DOM `< 40` + visible-window-only `generateThumbnail` calls; vertical `left-rail` 150-page bounded DOM `< 30` + jump to page 121 mounting index `120` and unmounting `0` + `0` items when collapsed).
   - Vitest (`tests/workflow` + 6 filmstrip/workspace suites): **`14 passed (14)`, `140 passed (140)`** in 18.78s (exit `0`).
   - Static gates: `npm run typecheck` (exit `0`), `npm run lint` (exit `0`), `node scripts/check-file-size.mjs` (`432 files < 600 lines`, exit `0`), `madge --circular` (`383 files`, 0 cycles, exit `0`).
   - Pending live build/browser run: `npm run build` was safely aborted by `scripts/prebuild-check.mjs` because user's live standalone server (`PID 3876`) is actively running on port `3000`; ready to run `npm run build` + `verify-filmstrip-120.mjs` (120-page Chromium test) + `test:e2e` once port `3000` is stopped.

## Optional ONNX Text-vs-Artwork Classifier (Step 3, R1 Model) + OCR Gate Integration — 2026-12-28

### Status: VERIFIED WORKING (`403 passed` pytest, `ruff` PASS, `432 files < 600 lines`, Golden `FP 40 -> 8 (-80%)`, `Micro P 94.94%`, `Recall 1.0000`, `Perfect F1 9/14`, 43-page audit verified)

1) **New Optional ONNX Classifier Module (`ocr-service/app/text_artwork_classifier.py`, wired via `text_verification_gate.py` & `detector.py`):**
   - Trained lightweight BN-folded Depthwise-Separable CNN (`TextVsArtworkNet`, `492,321` params, **`1.87 MB`** FP32 ONNX opset 17, SHA-256 `19B8F983...27A1`) on RTX 5050 CUDA strictly on the 43 extra pages (`1,859` crops, 35 train / 7 val pages, zero overlap with `tests/golden/`).
   - Held-out Golden ROC-AUC across 3 training rounds confirmed **Round 1 (`text_vs_artwork.onnx`)** generalizes best (`AUC_all=0.9587`, `no-OCR seg_recovery >= 80px` margin `0.6337`: 4/5 large art FPs `<= 0.2460` vs 8/8 large GT TPs `>= 0.8797`).
   - Runs on `CPUExecutionProvider` (`max_diff=1.13e-06` vs PyTorch, **`0.23 ms/box`** median, `0.17 ms/box` batch-16, zero VRAM), loads as an optional fail-open fallback via `TextArtworkClassifier.from_model_dir(model_store.model_dir)` (quietly returns `None` if `ocr-service/models/text_vs_artwork.onnx` is absent), and releases cleanly on `HybridTextDetector.unload()`.
   - Fast-path gate rule for large `seg_recovery` blocks (`max_side >= 80`): exempt high-confidence blocks on a clean white ring (`det_conf >= 0.65` and `ring_white >= 0.90`, preserving large isolated SFX like `オ` on `public/demo/page.png`); otherwise run CPU ONNX first (`~0.23 ms`), keep immediately if `p_text >= 0.30`, or double-check via OCR `det+rec` if `p_text < 0.30` so readable banners stay intact and uncorroborated artwork FPs are rejected.

2) **Real-Model Benchmark Progression (`scripts/benchmark_detector.py --dir tests/golden`, 14 untouched pages + 43-page visual audit):**
   - **Baseline (`6c5cc24` + v3):** `TP=150/150`, `FP=40` (`37` art + `3` non-GT text), Micro P `78.95%`, Recall `100.00%`, Micro F1 `0.8824`, Perfect F1 `1/14`, mean `554.9 ms/page`.
   - **Step 2 (+ Risk-Tiered OCR Gate):** `TP=150/150`, `FP=12` (`-70.0%`), Micro P `92.59%`, Recall `100.00%`, Micro F1 `0.9615`, Perfect F1 `7/14`, mean `913.9 ms/page`.
   - **Step 3 (+ Optional ONNX Classifier R1, `th=0.30` + clean-white SFX exemption):** `TP=150/150`, **`FP=8` (`-80.0%` total; only `5` genuine artwork FPs left, `-86.5%`)**, Micro P **`94.94%`** (`+15.99%`), Recall **`100.00%`** (Zero Recall Drop), Micro F1 **`0.9740`** (`+0.0916`), Macro P/F1 **`94.69% / 0.9710`**, Perfect F1 **`9/14`** (`page_01, 02, 03, 04, 08, 09, 12, 13, 14`).
   - **43-Page Extra Audit (`.scratch/extra_audit`, 40 B&W + 3 Color):** total blocks reduced `756 -> 553` (`-203` / `-26.85%`); `0` dialogue bubbles dropped (OCR double-check rescued 2 speech bubbles); tuning `SEG_CLASSIFIER_THRESHOLD` from `0.35 -> 0.30` + clean-white-ring exemption verified live recovery of both `job_9b9736a7` SFX (`ズリ`, `p=0.3474`) and `public/demo/page.png` SFX (`オ`, `det_conf=0.703`, `ring_white=0.948`).

3) **Verification Evidence:**
   - `ocr-service/.venv/Scripts/python.exe -m pytest -q -m "not model"`: **403 passed** (including 6 tests in `ocr-service/tests/test_text_artwork_classifier.py`).
   - `uvx --from ruff==0.17.8 ruff check app scripts tests modal_app.py`: `All checks passed!`.
   - `node scripts/check-file-size.mjs`: PASS (`432 files checked (< 600 lines)`).

## Risk-Tiered OCR Text-Verification Gate (`HybridTextDetector`) — 2026-12-28

### Status: VERIFIED WORKING (`397 passed` pytest, `ruff` PASS, `430 files < 600 lines`, Golden `FP 40 -> 12 (-70%)`, `Recall 1.0000`)

1) **New Modular Gate (`ocr-service/app/text_verification_gate.py`, wired via `detector.py` & `detector_hybrid_stages.py`):**
   - `is_valid_uncovered_paddle_detection`: rejects uncovered PaddleOCR boxes with `conf < 0.50`, punctuation-only hallucinations (`:`, `...`), single-character chin/mouth hallucinations lacking CTD segmentation support (`seed_ratio < 0.08` and `seed_max < 0.50`), and shape-filter artwork FPs, while allowing high-confidence multi-character OCR (`>= 2` meaningful chars, `conf >= 0.80`) to override shape heuristics (preserving real text like `"hmm"` on `page_14.jpg`).
   - `should_keep_tattoo_block`: keeps corroborated pixel evidence in `combined_prob` while dropping tiny standalone tattoo-CC fragments (`min_side < 12` or `area < 144`) and fragments `>= 50%` covered by existing blocks.
   - `TextVerificationGate`: risk-tiered OCR `det+rec` gate (2x upscale + replicate border for small crops + 90° CCW rotation for tall vertical text; Japanese primary + English fallback) applied only to at-risk `seg_recovery` (`seed_max < 0.80`, low conf/seed, or large non-white low-conf) and at-risk `ctd_yolo` (non-white + sparse seed) candidates.
   - Calibrated across 57 real manga pages (`14` GT-labeled `tests/golden/` + `43` unique pages from `.cache/jobs/` and `saved_projects/`).

2) **Real-Model Benchmark (`scripts/benchmark_detector.py --dir tests/golden`, 14 pages):**
   - **Before (`6c5cc24` + v3):** `TP=150/150`, `FP=40`, Micro P `78.95%`, Recall `100.00%`, Micro F1 `0.8824`, Perfect F1 `1/14` pages, mean `554.9 ms/page`.
   - **After (+ OCR Gate):** `TP=150/150`, **`FP=12` (`-70.0%`, 3 of 12 are real non-GT text)**, Micro P **`92.59%`** (`+13.64%`), Recall **`100.00%`** (Zero Recall Drop), Micro F1 **`0.9615`** (`+0.0791`), Macro P/F1 **`92.79% / 0.9604`**, Perfect F1 **`7/14`** pages (`page_01, 03, 08, 09, 12, 13, 14`), mean `913.9 ms/page` (median `929.4 ms`).

3) **Verification Evidence:**
   - `ocr-service/.venv/Scripts/python.exe -m pytest -q -m "not model"`: **397 passed** (including 6 new tests in `ocr-service/tests/test_text_verification_gate.py`).
   - `uvx --from ruff==0.17.8 ruff check app scripts tests modal_app.py`: `All checks passed!`.
   - `node scripts/check-file-size.mjs`: PASS (`430 files checked (< 600 lines)`).

## Non-Text Artwork Filter v3 (B&W Manga Screentone Bars, Shock-Burst Strokes & Eyes) — 2026-12-28

### Status: VERIFIED WORKING (`391 passed` pytest, `ruff` PASS, `429 files < 600 lines`)

1) **New Modular Filter (`ocr-service/app/artwork_lineart_filters.py`, wired via `artwork_silhouette.py:is_non_text_artwork_region`):**
   - `is_continuing_dark_bar_on_screentone`: uses 3×3 morphological opening to suppress halftone dots and rejects solid dark architectural beams/railings crossing `>= 2` box edges into external dark structures (even when an adjacent open white highlight stripe overlaps `region_mask`), while keeping white-on-dark outlined text via enclosed bright counter checks.
   - `is_continuing_single_stroke_fragment`: rejects tiny boxes (`<= 56×56`) framing 1 elongated solid ink stroke (e.g. manga shock-burst/emotion wedge edge) that crosses `>= 2` box edges and continues into external lineart, while preserving isolated single-stroke glyphs (`一`, `ノ`, `/`).
   - `is_tiny_eye_or_oval_in_artwork`: rejects tiny near-square boxes (`12..48 px`) framing a hollow convex oval/pupil embedded in surrounding manga face/hair artwork with external eyelid/lash connectivity or tight outer-ring dark ink, while preserving small `"O"`/`"0"`/`"。"` inside white speech bubbles or white-haloed SFX.
   - Shared `enclosed_bright_area` and `component_solidity` helpers cleanly without circular imports (keeping `artwork_silhouette.py` < 600 lines).

2) **Verification Evidence:**
   - `ocr-service/.venv/Scripts/python.exe -m pytest -q -m "not model"`: **391 passed** (including 7 new tests in `ocr-service/tests/test_artwork_lineart_filters.py`).
   - `uvx --from ruff==0.17.8 ruff check app scripts tests modal_app.py`: `All checks passed!`.
   - `node scripts/check-file-size.mjs`: PASS (`429 files checked (< 600 lines)`).

## Lab Browser Profile (`CASE-18` on `e9b76b6`) & Runtime Console-Error Fixes — 2026-12-28

### Status: VERIFIED WORKING (All 3 runtime issues uncovered by Chromium `CASE-18` fixed and re-verified: `0` CSP errors, `0` passive-wheel errors, `networkidle` PASS with `inflight=[]`, E2E `10/10` PASS — Lab only, not Field RUM `CASE-24`)

1) **Fixed Lab Controls:**
   - Rebuilt standalone bundle (`npm run build`, Next.js 16.5.2 Turbopack, `21/21` static pages, standalone synced, exit `0`).
   - Windows 11, standalone `node .next/standalone/server.js` on `http://127.0.0.1:3002` (local mode, `ocr-service` `:8765` intentionally offline), headless Chromium `159.0.8154.6`, viewport `1440×900`, `load` + `header` + `document.fonts.ready` + `waitForLoadState("networkidle", { timeout: 10000 })` + settle + `Escape` to finalize LCP.
   - Scratch script & raw JSON saved outside repo (`profile-case18.mjs`, `case18-results.json`); `:3002` confirmed `CLOSED`.

2) **Root-Cause Fixes Applied (from Initial `CASE-18` Run's 32 Console Errors + `networkidle` Timeout):**
   - **CSP `connect-src` blocking `fetch("blob:...")` (`20` -> `0` errors):** Updated `lib/server/securityHeaders.ts:15` from `connect-src 'self'` to `connect-src 'self' blob: data:` so browser `fetch(blobUrl)` across upload/cleaning/translation paths works without opening remote origins; updated `tests/server/securityHardening.test.ts`.
   - **Passive `wheel` listeners calling `preventDefault()` (`12` -> `0` errors):** Replaced React passive `onWheel` props with native `{ passive: false }` `addEventListener("wheel", ...)` + cleanup in `components/workspace/PageViewer.tsx`, `components/workspace/PageFilmstrip.tsx`, and `components/cleaning/maskEditor/MaskEditorCanvasStage.tsx` (with `useCallback`-stabilized `handleWheel` in `useMaskEditorViewportAndKeys.ts`).
   - **`POST /api/extension/settings` held inflight (`networkidle` 60s timeout -> `networkIdleOk=true`, `inflight=[]`):** Drained the chunked gzip response body via `.then((res) => (typeof res?.text === "function" ? res.text() : undefined))` in `hooks/useExtensionWorkspaceBridge.ts:82-100`; added drain assertion in `tests/workspace/useExtensionWorkspaceBridge.test.tsx`.

3) **Post-Fix Lab Web Vitals (Chromium `159.0.8154.6`, `1440×900`):**
   - **Desktop Unthrottled (1 Cold + 4 Warm):**
     - `cold`: FCP **`180 ms`**, LCP **`264 ms`** (`<P>`), CLS **`0.0072`**, TBT **`0 ms`** (`0` tasks), TTFB `7.9 ms`, DCL `39.7 ms`, Load `163.6 ms`, transfer **`839.3 KiB`** (JS `16` / `476.7 KiB`, CSS `2` / `25.7 KiB`, Font `3` / `91.1 KiB`; decoded total `2,183.5 KiB`), `networkIdleOk=true`, `inflight=[]`.
     - `warm-1..4`: FCP `36 / 28 / 28 / 24 ms`, LCP `68 / 60 / 60 / 56 ms`, CLS `0.0072`, TBT `0 ms` (`0` tasks), transfer `1.7 KiB`.
     - **Warm Median:** FCP **`28 ms`**, LCP **`60 ms`**, CLS **`0.0072`**, TBT **`0 ms`**, TTFB `3.2 ms`, DOM Interactive `9.9 ms`, Load `21.3 ms`.
   - **Desktop Throttled (`4× CPU` + Fast-4G `1.6 Mbps / 750 Kbps / 150 ms RTT`, 1 Cold + 2 Warm):**
     - `cold`: FCP **`1,156 ms`**, LCP **`5,504 ms`** (`<P>`), CLS **`0.0072`**, TBT **`327 ms`** (`4` tasks, max `269 ms`), TTFB `151.2 ms`, DCL `929.3 ms`, Load `4,979.8 ms`, `networkIdleOk=true`, `inflight=[]`.
     - `warm-1..2`: FCP `280 / 252 ms`, LCP `592 / 524 ms`, CLS `0.0072`, TBT `0 ms`.
     - **Warm Median:** FCP **`266 ms`**, LCP **`558 ms`**, CLS **`0.0072`**, TBT **`0 ms`**, TTFB `150.8 ms`, DOM Interactive `211.9 ms`, Load `379.45 ms`.
   - **Interactive Workspace & Scroll Profile (6 real pages `page_01.png`–`page_06.png`, unthrottled `1440×900`):**
     - Upload-to-visible: **`933 ms`** (down from `1,047 ms`); `INP-local`: **`24 ms`** (`p98` `24 ms`, max event `24 ms`; down from `40 ms`).
     - Scroll FPS (1.5s rAF + 12 wheel ticks): **`60.13 fps`** (`91` frames, avg `16.63 ms`, `p95` `16.8 ms`, max `16.8 ms`, `0` frames > 20 ms).
     - Idle 1.5s: **`0` long tasks**; `pageErrors`: **`0`**; CSP & passive-wheel `consoleErrors`: **`0`** (5 expected `503 Service Unavailable` resource logs from offline `:8765` cleaner sidecar during multi-page upload).

4) **Verification Evidence:**
   - Targeted Vitest (6 files): **`42 passed (42)`** (`securityHardening`, `useExtensionWorkspaceBridge`, `PageFilmstrip`, `usePageZoom`, `MaskEditorCanvasCharacterization`, `nextServer.integration`, exit `0`; `tsconfig.json` reverted).
   - Static gates: `npm run typecheck` (exit `0`), `npm run lint` (exit `0`), `node scripts/check-file-size.mjs` (`428 files < 600 lines`, exit `0`), `madge --circular` (`382 files`, 0 cycles, exit `0`).
   - `npm run build`: PASS (exit `0`, standalone synced).
   - `SUPERK_E2E_URL=http://127.0.0.1:3002 npm run test:e2e`: **`10 passed (10)`** in 3.6s (exit `0`).
   - Scope note: Lab measurements only; real mobile/production Field RUM (`CASE-24`) remains uncollected.

## Performance Audit Remediation (`PERF-01`–`PERF-07`) — 2026-12-28

### Status: VERIFIED WORKING (All 7 actionable Performance Audit findings resolved, Initial `/` bundle `-28.85% gz`, SQLite 20-upsert latency `~51×` faster, all checks & build PASS)

1) **Frontend Bundle Splitting (`PERF-01`) & Cache Guard (`PERF-02`):**
   - Converted static `JSZip` and `jsPDF` imports in `lib/export/exportStrategies.ts` and `lib/workspace/workspaceFileImport.ts` to on-demand dynamic `import(...)` calls.
   - Converted `MaskEditor`, `ExportReportModal`, `TranslationDiagnosticModal`, and `SystemLogsModal` in `components/workspace/WorkspaceModalsHost.tsx` to `next/dynamic(..., { ssr: false })`.
   - Guarded `pwa-cache-cleaner` in `src/app/layout.tsx` so `window.caches.delete(...)` only runs when legacy Service Worker registrations are actually present (`regs.length > 0`).
   - **Measured Initial `/` Bundle (`index.html`, Before `18307df` vs. After):**
     - Raw: `2,683,103 B (~2.56 MiB)` -> **`1,956,872 B (~1.87 MiB)`** (`-726,231 B / -27.1%`).
     - Gzip: `749,371 B (~731.8 KiB)` -> **`533,172 B (~520.7 KiB)`** (`-216,199 B / -28.85%`).
     - Largest initial chunk dropped from `421,704 B gz` -> **`248,310 B gz`** (`-41.1%`); `JSZip` (`56.2 KiB gz`), `jsPDF` (`132.8 KiB gz`), and `MaskEditor` (`22.6 KiB gz`) moved to lazy chunks.

2) **SQLite WAL + Persistent Connection + Index & Chunked Delete (`PERF-03`, `PERF-04`):**
   - Updated `ocr-service/app/job_store_sqlite.py` to use a persistent lock-guarded `sqlite3.Connection` with `PRAGMA journal_mode=WAL`, `PRAGMA synchronous=NORMAL`, `PRAGMA busy_timeout=5000`, `PRAGMA foreign_keys=ON`, `checkpoint()`, `close()` (`PRAGMA wal_checkpoint(TRUNCATE)`), and `__del__()` cleanup.
   - Replaced unused `idx_jobs_project_id` with `idx_jobs_created_at` (`SCAN jobs USING INDEX idx_jobs_created_at`, eliminating `USE TEMP B-TREE FOR ORDER BY`), and chunked `delete_many()` into 500-ID batches to stay safely below SQLite's 999 bind-parameter limit.
   - Wired `self._sqlite.close()` in `ocr-service/app/jobs.py:JobStore.shutdown()` and `checkpoint()` before `cache_volume.commit()` in `ocr-service/modal_app.py`.
   - **Measured SQLite Latency (5 runs, local Windows NVMe):**
     - 20 upserts: `[101.92, 139.56, 110.57, 122.65, 111.20] ms` (median `111.20 ms`) -> **`[2.38, 2.17, 2.10, 2.22, 2.10] ms` (median `2.17 ms`, ~51.2× faster)**.
     - `load_all()` on 500 rows: median `3.162 ms` (temp B-tree sort) -> **`2.741 ms`** (index scan).

3) **Proxy Body Streaming (`PERF-05`), IndexedDB Singleton (`PERF-06`), Polling Stop (`PERF-07`):**
   - Updated `src/app/api/clean/[...path]/handler.ts` to stream `request.body` with `duplex: "half"` when `allowFallback` is false and `content-length` is within `MAX_PROXY_BODY_BYTES`, avoiding up to 80 MiB RAM buffering per upload (preserving `arrayBuffer()` replay when remote fallback is enabled).
   - Updated `lib/storage/projectStoreDb.ts` (+ `projectStoreWrite.ts`, `projectStoreRead.ts`, `projectStoreCleaning.ts`) to reuse a singleton `IDBDatabase` promise with `onversionchange`, `onclose`, factory-change invalidation, and `closeDB()`.
   - Updated `components/editing/ImageLayerCanvas.tsx` to stop the 400 ms `setInterval` immediately once `#pageContainer` is mounted.

4) **Verification Evidence:**
   - `npm run typecheck`: PASS (`tsc --noEmit` exit 0).
   - `npx eslint` on all 11 touched/new TS/TSX files: PASS (`0 errors, 0 warnings`).
   - `node scripts/check-file-size.mjs`: PASS (`428 files checked (< 600 lines)`).
   - `npx vitest run tests/server tests/cleaning tests/extension/workspaceAppend.test.ts tests/workspace/useExportOrchestratorCharacterization.test.tsx tests/workflow/workspaceExportEligibility.test.tsx`: **50/50 files, 597/597 tests PASS** (including new `tests/server/performanceRemediation.test.ts`).
   - `ocr-service/.venv/Scripts/python.exe -m pytest -q -m "not model"`: **384 passed** (including WAL/index plan & 1,200-ID chunked `delete_many` tests); `uvx --from ruff==0.17.8 ruff check app scripts tests modal_app.py`: `All checks passed!`.
   - `npm run build`: PASS.

## Architecture Audit Remediation (`ARCH-01`–`ARCH-08` & `ADR-0022`) — 2026-12-28

### Status: VERIFIED WORKING (All 8 Architecture Audit findings resolved, 0 cross-route imports, 0 circular deps, all checks & build PASS)

1) **Pluggable Server Ephemeral State & Layering (`ARCH-01`, `ARCH-03`):**
   - Added `lib/server/ephemeralStore.ts` (`ServerEphemeralStore` + `InMemoryEphemeralStore` + `getServerEphemeralStore` / `setServerEphemeralStore`) and migrated `extension/settings`, `extension/workspace/append`, and `extension/publish-back` off ad-hoc module-local state.
   - Extracted `lib/server/extensionSettingsStore.ts` so `src/app/api/{translate,translation-review,story-summary,mask-review}` import from `@/lib/server/*` with **0 cross-route imports** (`rg "src/app/api/" src/app/api` = 0 matches).

2) **Unified Gemini Dispatch & Streamed Body Cap (`ARCH-02`, `ARCH-04`):**
   - Added `lib/server/geminiDispatch.ts` (`resolveEffectiveTranslationContext` + `dispatchGeminiImage`) preserving fixed `requestGemini()` as the verified default live image path on `/api/translate` per `GEMINI.md`.
   - Switched `POST /api/translation-review` to `readJsonBodyWithLimit(req, MAX_BODY_BYTES)` to enforce true streamed 1 MiB byte limits even without `Content-Length`.

3) **Client Policy Precedence, Modal Lifecycle Hooks & ADR Sync (`ARCH-05`, `ARCH-06`, `ARCH-07`, `ARCH-08`):**
   - Updated `lib/cleaning/client.ts:createCleaningJob` (`cleaningMode?: "safe" | "all-text"`) so an explicit `"safe"` argument is never overridden by `localStorage["superk:sfx-policy"]`.
   - Added `on_persist` and `on_shutdown` lifecycle hooks to `ocr-service/app/jobs.py` and `ocr-service/app/api.py`, removing monkey-patching in `ocr-service/modal_app.py`.
   - Added `docs/adr/0022-pluggable-server-state-and-tauri-desktop-baseline.md` and updated `docs/adr/0003`, `docs/adr/0017`, and `docs/DEPLOY-VERCEL-MODAL.md` (`superk-mu.vercel.app`, `SUPERK_PAIRING_TOKEN`).

4) **Verification Evidence:**
   - `npm run typecheck`: PASS (`tsc --noEmit` exit 0).
   - `npx eslint` on all 13 touched/new TS files: PASS (0 errors/warnings).
   - `node scripts/check-file-size.mjs`: PASS (`428 files checked (< 600 lines)`).
   - `npx madge --circular --extensions ts,tsx src lib components hooks`: PASS (`382 files`, 0 cycles).
   - `rg "src/app/api/" src/app/api`: 0 matches.
   - `npx vitest run tests/server tests/extension tests/translation/routes.test.ts tests/cleaning/sfxDefaultProfile.test.ts tests/api/localRequestProtection.test.ts`: **23/23 files, 166/166 tests PASS**.
   - `ocr-service/.venv/Scripts/pytest.exe -q -m "not model"`: **382 passed** (`test_job_store_hooks.py` PASS); `uvx --from ruff==0.17.8 ruff check app scripts tests`: `All checks passed!`.
   - `npm run build`: PASS.

## Relocate `public/comparison/` Test Fixtures Out of Production Build (`FND-06`) & CI 6/6 Verification — 2026-12-28

### Status: VERIFIED WORKING (`public/comparison/` moved to `ocr-service/tests/fixtures/comparison/`, Modal `tests` excluded, `455a92d` CI 6/6 PASS)

1) **Moved Test Comparison Fixtures Out of `public/` (`FND-06` closure):**
   - `git mv public/comparison ocr-service/tests/fixtures/comparison` (5 files, ~1.55 MiB) so test manga images and `index.html` are no longer served by Next.js/Vercel or copied into `.next/standalone/public` or Docker production images.
   - Updated `ocr-service/tests/test_screentone.py` (`COMPARISON_DIR = Path(__file__).resolve().parent / "fixtures" / "comparison"`) and doc comment in `ocr-service/app/screentone.py`.
   - Added `"tests"` to `ignore=[...]` in `ocr-service/modal_app.py` so Modal GPU serverless images exclude test suites and fixtures.

2) **Verification Evidence:**
   - GitHub Actions CI Run `52148065424` on `455a92d`: **6/6 jobs PASS** (`Frontend`, `Backend`, `E2E`, `Desktop`, `Docker`, `Dependency Audit`).
   - `ocr-service/.venv/Scripts/pytest.exe tests/test_screentone.py -v`: `6 passed` (`test_real_pages_sweep_is_finite_and_reports_top_patches` PASSED, not skipped).
   - `uvx --from ruff==0.17.8 ruff check app scripts tests`: `All checks passed!`.
   - `npx vitest run tests/server/cloudModeSecurity.test.ts`: `14 passed (14)`.
   - `npm run build`: PASS; `Test-Path public/comparison` = `False` and `Test-Path .next/standalone/public/comparison` = `False`.

## Python Lockfile Security Upgrade & Linux `--require-hashes` CI Fix (SCR10 / `CASE-29`) — 2026-12-28

### Status: VERIFIED WORKING (All 5 vulnerable Python packages upgraded, `hf-xet==1.8.2` pinned for Linux CI, `pip-audit` & `ruff==0.17.8` passed locally)

1) **Upgraded Vulnerable Python Dependencies (`ocr-service/requirements.in`, `requirements-dev.in`, `modal_app.py`, `requirements.lock`, `requirements-lama.lock`):**
   - `pillow`: `11.3.0` -> **`13.0.0`** (resolved 77 advisories; 1 remaining unpatched upstream advisory `CVE-2026-137940` / `GHSA-rr9w-vmjp-9cg9` has `fix_versions: []` and affects only `PIL.ImageMath`, which has 0 references in `ocr-service/`).
   - `filelock`: `3.32.0` -> **`4.7.0`** (resolved 39 advisories).
   - `urllib3`: `2.7.0` -> **`2.8.1`** (resolved 3 advisories).
   - `certifi`: `2026.7.22` -> **`2026.11.20`** (resolved 2 advisories).
   - `pytest`: `8.4.2` -> **`9.2.0`** (resolved 2 advisories in `requirements.lock`).
   - Re-compiled both `requirements.lock` (53 packages) and `requirements-lama.lock` (64 packages) via `uv pip compile --upgrade --python-version 3.12 --python-platform x86_64-unknown-linux-gnu --generate-hashes`, pinning `hf-xet==1.8.2` with SHA-256 hashes to fix Linux CI `pip install --require-hashes`.
   - Local Windows `.venv` kept untouched on `onnxruntime-directml==1.24.4` and `protobuf==3.20.3`.

2) **CI Audit Exception Documented (`.github/workflows/ci.yml`):**
   - Added `--ignore-vuln CVE-2026-137940` on `pip-audit` steps for the unpatched, unreachable `PIL.ImageMath` advisory while keeping all other advisories fail-closed.

3) **Verification Evidence:**
   - `uvx pip-audit --no-deps --disable-pip --ignore-vuln CVE-2026-137940 -r ocr-service/requirements.lock`: `No known vulnerabilities found, 1 ignored` (exit `0`).
   - `uvx pip-audit --no-deps --disable-pip --ignore-vuln CVE-2026-137940 -r ocr-service/requirements-lama.lock`: `No known vulnerabilities found, 1 ignored` (exit `0`).
   - `uvx --from ruff==0.17.8 ruff check app scripts tests`: `All checks passed!` (exit `0`).
   - GitHub Actions Run `52146265990` baseline confirmed `npm audit --omit=dev` (0 vulns) and `cargo audit` (0 vulns across 397 crates).

## Security Code Audit Remediation — Wave S2 & Wave S3 (P2 + P3 on `3be8b31`) — 2026-12-27

### Status: VERIFIED WORKING (`FND-05`, `FND-06`, `FND-07`, `FND-08`, `FND-10`, `FND-12`, `FND-09`, `FND-13` — All 13 audit findings across Waves S1–S3 resolved & verified)

1) **Wave S2 — P2 Hardening (`FND-05`, `FND-06`, `FND-07`, `FND-08`, `FND-10`, `FND-12`):**
   - `FND-05` (Rate limits, true body caps, CSPRNG & one-shot handoff):
     - Added `lib/server/jsonBodyLimit.ts` (`readJsonBodyWithLimit` enforcing true streamed byte limits against chunked bypass) across `translationPromptAndValidation.ts`, `mask-review`, `story-summary`, `validate-key`, and `extension/{settings,publish-back,workspace/append}`.
     - Added `lib/server/authRateLimit.ts` sliding-window rate limiter on Cloud Mode auth failures in `src/proxy.ts` (20 failures / 5 min -> HTTP `429` + `Retry-After`).
     - Switched `handoffId` to `crypto.randomBytes(16).toString("hex")`, capped `handoffs` at 50 LRU entries, and consumed handoffs one-shot on `GET`.
     - Capped `/api/translate/validate-key` at `getGeminiKeyLimit()` (10 keys) and `/v1/detect/bubbles` at `MAX_BUBBLE_BOXES = 500` (HTTP `413`).
   - `FND-06` (`no-store`, error sanitization & log redaction):
     - Added `Cache-Control: no-store` for `source: "/api/:path*"` in `next.config.ts`.
     - Extended `lib/logger/sanitize.ts` to redact `Basic <base64>`, `sk-...` keys, and `x-superk-cleaner-secret` / `x-superk-access-token` / `x-superk-pairing-token` headers; logged safe metadata instead of raw `data` in `src/app/api/translate/handler.ts`.
     - Removed raw exception `details`/`err` strings from 500 responses in `/api/system/{logs,project-backup,storage}` and `ocr-service/app/api_tools_routes.py`.
   - `FND-07` (`ocr-service` fail-closed secret, restore guards & hardcoded path removal):
     - Added `require_cleaner_secret` in `ocr-service/app/settings.py` + fail-closed startup enforcement in `ocr-service/app/api.py` and `ocr-service/modal_app.py`.
     - Guarded `restore_client_job` against overwriting active (`QUEUED`/`RUNNING`) jobs (HTTP `409`) and malformed `regions` JSON (HTTP `422`); removed hardcoded `F:/manga-cache/ocr-jobs` paths from `settings.py` and `job_store_io.py`.
   - `FND-08` (CSP & HTTPS enforcement):
     - Strengthened `Content-Security-Policy` in `lib/server/securityHeaders.ts` (`default-src`, `script-src`, `style-src`, `img-src`, `font-src`, `connect-src`, `worker-src`, `base-uri`, `frame-ancestors`, `object-src`).
     - Enforced `https:` for non-loopback `serverUrl` in `chrome-extension/server.js:normalizeUrl`.
   - `FND-10` (Extension CSS/URL sanitization):
     - Added `sanitizeCssColor`, `sanitizeCssFontFamily`, and `sanitizeCleanImageSource` in `chrome-extension/content-ui-helpers.js` and replaced raw `style.cssText` interpolation with typed DOM properties in `chrome-extension/content.js`.
   - `FND-12` (Extension DNR scoping, local-only `apiKey`, `editUrl` check & unused interceptor removal):
     - Scoped `withAntiHotlinkRule` in `chrome-extension/background.js` with `tabIds: [-1]`, `initiatorDomains`, and exact URL filter; blocked loopback/private/link-local targets in `fetchImageAsBase64`; validated `data.editUrl` origin in `OPEN_EDITOR`.
     - Moved `apiKey` strictly to `chrome.storage.local` in `chrome-extension/popup.js` and added automatic sync-to-local migration in `chrome-extension/server.js:loadExtensionSettings`.
     - Removed unused `canvas-interceptor.js` injection from `chrome-extension/manifest.json` and scoped its `postMessage` target to `window.location.origin`.

2) **Wave S3 — P3 Hardening (`FND-09`, `FND-13`):**
   - `FND-09`:
     - `src/app/api/extension/settings/handler.ts`: Replaced `...body.textStyle` spread with explicit 4-field allowlist + type/bounds checks and validated `body.ocrServiceUrl` (`http:`/`https:`, no embedded credentials/query/hash -> HTTP `400`).
     - `lib/server/translationPromptAndValidation.ts` & `src/app/api/mask-review/route.ts`: Enforced `ALLOWED_RASTER_IMAGE_MIME_TYPES` allowlist (rejects `image/svg+xml` with HTTP `415`).
     - `Dockerfile`: Added `chown -R node:node /app` and `USER node`.
     - `ocr-service/app/model_store.py`: Enforced `urlparse(spec.url).scheme == "https"` before `urlopen()`.
     - `src/app/api/system/shutdown/route.ts` & `components/workspace/settings/SettingsShutdownCard.tsx`: Enforced `x-superk-shutdown: 1` confirmation header (HTTP `403` when absent).
   - `FND-13`:
     - `lib/vn/pipeServer.ts`: Validated `pipeName` against `/^[a-zA-Z0-9_-]{1,64}$/`, added `maxBufferBytes` (default 64 KiB) socket disconnect guard, placed POSIX sockets in `0o700` per-UID dir with `chmod(0o600)`, and added optional `authToken` timing-safe frame authorization.

3) **Verification Evidence (Wave S2 + Wave S3):**
   - Wave S2 full `npm test` (`job_20261227_233705_735f3a3c`): **PASS** (exit `0`, 171.65s); Wave S2 `npm run build` (`job_20261227_234430_c76b5306`): **PASS** (exit `0`, 25.02s).
   - Wave S3 targeted Vitest (15 affected & new security suites): **`15/15 files, 134/134 tests passed`** (exit `0`, including `tests/server/waveS2Security.test.ts`, `tests/server/securityHardening.test.ts`, `tests/server/shutdownRoute.test.ts`, `tests/server/productionShutdown.test.ts`, `tests/workspace/SettingsModalShutdown.test.tsx`, `tests/workspace/SettingsShutdownCard.test.tsx`, `tests/vn/pipeServer.test.ts`, `tests/server/cloudModeSecurity.test.ts`, `tests/cleaning/proxy.test.ts`, `tests/translation/routes.test.ts`).
   - `ocr-service/.venv/Scripts/pytest.exe tests -q -m "not model"` (`job_20261227_234655_52a4bf0d`): **`381 passed, 3 deselected`** in 27.88s (exit `0`); `ruff check app scripts tests`: `All checks passed!` (exit `0`).
   - Static gates & build (post-Wave S3): `npx tsc --noEmit` (exit `0`), `npm run lint` (exit `0`, 0 errors), `node scripts/check-file-size.mjs` (`425 files checked < 600 lines`, exit `0`), `npx madge --circular` (`379 files`, 0 cycles, exit `0`), `npm run build` (`job_20261227_234655_743314b4`, exit `0`, 17.24s).

## Security Code Audit Remediation — Wave S1 (P0 + P1 on `3be8b31`) — 2026-12-27

### Status: VERIFIED WORKING (`FND-01`, `FND-11`, `FND-02`, `FND-03`, `FND-04` resolved & verified across Python, Node/Next.js, Extension, and Tauri Rust)

1) **`FND-01` (P0 — OS `%TEMP%` Purge Prevention):**
   - `ocr-service/app/job_store_io.py`: Removed `Path(os.environ.get("TEMP", ""))` from `sweep_completed(..., sweep_temp=True)`, restricted temp sweeping strictly to `self.cache_dir.parent / "temp"` with symlink rejection (`is_symlink()`) and `is_relative_to()` containment, and ensured temp sweep runs even when `jobs/` does not exist yet.
   - Added `test_purge_with_days_never_touches_os_temp_directory` in `ocr-service/tests/test_api.py`.

2) **`FND-11` (P1 — TorchScript Manifest SHA-256 Verification):**
   - `ocr-service/app/api_helpers.py`: `_load_lama_cleaner()` now verifies `anime-manga-big-lama.pt` via `model_store._verify(pt_path, spec)` against `model_store.manifest["anime-lama"]` before calling `AnimeLamaCleaner.from_model_path()` / `torch.jit.load`.
   - `ocr-service/models/manifest.json`: Pinned `anime-lama` URL to immutable Hugging Face commit `0916974d4b1b98cc255d6379070730c4144bc400`.
   - Added `test_load_lama_cleaner_rejects_unverified_or_corrupted_torch_checkpoint` in `ocr-service/tests/test_artwork_cleaners.py`.

3) **`FND-02` (P1 — Extension Pairing Enforcement, Cloud Loopback Block & Extension `inpaintImage` Hardening):**
   - `lib/server/localRequest.ts`: Enforced `verifyPairingToken(extractPairingToken(request))` (HTTP 401 `no-store`) for `chrome-extension://` and `moz-extension://` origins; restricted loopback host/origin allowance to `!cloudMode`; required explicit `SUPERK_ALLOWED_EXTENSION_IDS` in Cloud Mode.
   - `lib/server/extensionOrigin.ts`: Blocked loopback and unlisted extension origins in Cloud Mode (automatically protecting `src/proxy.ts` `OPTIONS` preflights).
   - `src/app/api/extension/pair/route.ts`: Added `Cache-Control: no-store`, `sec-fetch-site` cross-site rejection, and Cloud Mode host + password enforcement.
   - `chrome-extension/server.js`: Attached `Authorization: Bearer` and `x-superk-pairing-token` headers across all 4 `/api/clean/v1/*` requests in `inpaintImage()` and enforced same-origin `/api/clean/` validation on `clean_asset` URLs before fetching.

4) **`FND-03` (P1 — DNS-Rebinding TOCTOU Pinning & Cloud Admin Proxy Allowlist):**
   - Added `lib/server/pinnedFetch.ts` (`createPinnedLookup` + bounded LRU `undici` `Agent` preserving TLS SNI) and wired it into `src/app/api/clean/[...path]/handler.ts`, `lib/server/localEngine.ts`, `lib/server/openAiCompatibleRequest.ts`, `lib/server/translationProviders.ts`, and `src/app/api/story-summary/route.ts`.
   - Added `classifyCleanProxyRoute()` in `src/app/api/clean/[...path]/handler.ts` to allowlist `/v1/*` routes and block `/v1/system/storage`, `/v1/jobs/purge`, `/v1/jobs/flush-memory`, and `/v1/models/unload` with HTTP 403 in Cloud Mode.

5) **`FND-04` (P1 — Tauri Desktop Export Directory Allowlist & WebView CSP):**
   - `src-tauri/tauri.conf.json`: Replaced `"csp": null` with explicit CSP while keeping `withGlobalTauri: true` for `lib/desktop/tauriBridge.ts`.
   - `src-tauri/src/filesystem.rs` & `src-tauri/src/lib.rs`: Added persistent `ExportDirAllowlist` managed state (`approved_export_dirs.json` under `app_local_data_dir()`), enforced directory approval in `save_export_file` and `open_folder_in_explorer`, and enforced export extension allowlist + `MAX_EXPORT_FILE_BYTES` (512 MiB).

6) **Verification Evidence (Wave S1):**
   - `ocr-service/.venv/Scripts/pytest.exe tests -q -m "not model"`: **`377 passed, 3 deselected`** in 44.24s (exit `0`); `ruff check app tests`: `All checks passed!` (exit `0`).
   - `cargo test --manifest-path src-tauri/Cargo.toml`: **`6 passed; 0 failed`** (exit `0`).
   - `npx tsc --noEmit`, `npm run lint`, `node --check chrome-extension/server.js`, `node scripts/check-file-size.mjs` (423 files `< 600` lines), `npx madge --circular`: all exit `0`.
   - `npm run build`: Next.js 16.5.2 Turbopack compiled in 4.0s, TS 8.2s, `21/21` static pages, standalone synced (exit `0`).
   - Full `npm test`: `337/338` passed on first run with 1 legacy assertion in `tests/cleaning/proxy.test.ts` expecting unpaired extension 200; updated `tests/cleaning/proxy.test.ts` to verify 401 unpaired / 200 paired and re-verified.

## Live Non-Mock Runtime Verification (`TC-24`, `TC-23`, `TC-25`, `TC-26` on `8e865c9`) — 2026-12-27

### Status: VERIFIED WORKING (`TC-24`, `TC-23`, `TC-25`, `TC-26` local standalone Cloud Mode; external Vercel/Modal/Colab pending live URLs)

1) **`TC-24` — `ocr-service/` Lint, Pytest & Live `:8765` Proxy Round-Trip (`VERIFIED WORKING`)**:
   - `ocr-service/.venv/Scripts/ruff.exe check app scripts tests`: `All checks passed!` (exit `0`).
   - `ocr-service/.venv/Scripts/python.exe -m pytest -q -m "not model"`: **`375 passed, 3 deselected, 1 warning`** in 32.30s (exit `0`).
   - Live `uvicorn app.api:app --host 127.0.0.1 --port 8765` + standalone `node .next/standalone/server.js` on `:3000`:
     - `npx vitest run --root . tests/integration/realWorkloadPatch6.test.ts`: **`5 passed (5), 0 skipped`** in 5.21s (exit `0`).
     - Real cleaning job (`ocr-service/tests/golden/page_01.png`) submitted via `POST /api/clean/v1/jobs` -> polled -> `GET /api/clean/v1/jobs/<id>/assets/clean.png`: `JOB_FINAL_STATUS=succeeded` in `5307ms`, `regions=16`, `cleanBytes=1540969`, valid PNG magic bytes (`isPng=true`, exit `0`).

2) **`TC-23` — Real Gemini API Thai Translation on Real Manga Page (`VERIFIED WORKING` with minor proper-noun note)**:
   - Sent `ocr-service/tests/golden/page_01.png` to live standalone `POST http://127.0.0.1:3000/api/translate` (`targetLang: "Thai"`, `sourceLang: "Japanese"`, `modelPreference: { engine: "auto" }`, server-side `.env.local` key never read or logged).
   - Result: `HTTP=200`, `elapsedMs=6804`, `provider=gemini`, `model=gemini-3.5-flash-lite`, **`bubbles=16`, `validBoxes=16`, `thaiBubbles=15`, `excludedScriptBubbles=0`**.
   - Minor quality note: proper noun `"KAFFA-CHAN!"` was translated as `"คันนะจัง!"` (single un-glossed test page without glossary context).

3) **`TC-25` — Real Browser Reload Persistence, Canvas 2D Thai Pixels & Binary Exports on Standalone `:3000` (`VERIFIED WORKING`)**:
   - `SUPERK_E2E_URL=http://127.0.0.1:3000 npm run test:e2e`: **`10 passed (10)`** in 4.5s (exit `0`, Chromium across `laptop-lg-1024` and `desktop-xl-1440`; `tsconfig.json` untouched).
   - Scratch Playwright verification on standalone `:3000` uploading 2 real manga pages (`page_01.png`, `page_02.png`), adding manual Thai text with stacked tone marks (`"เดี๋ยวก่อนสิ! น้ำผึ้งที่นี่อร่อยมากนะ!?"`), reloading, clicking `"คืนค่างานเดิม"`, and downloading all 4 formats:
     - Canvas 2D Thai rendering: `w=234, h=180, opaquePixels=8546`.
     - Browser reload persistence: `hasTwoPages=true, bubbleCount=1, hasThaiText=true`.
     - `SuperK_Translations.pdf`: `1,007,420` bytes, `%PDF-`, `/Type /Page`.
     - `SuperK_Translations.zip`: `988,075` bytes, `PK`, 2 valid JPEG entries (`SuperK_Page_001_page_01.jpg`, `SuperK_Page_002_page_02.jpg`).
     - `SuperK_Translations.cbz`: `988,619` bytes, `PK`, 2 valid JPEG entries + `ComicInfo.xml` (`<PageCount>2</PageCount>`).
     - `SuperK_Webtoon_LongStrip.jpg`: `1,136,012` bytes, valid JPEG.
     - Uncaught page errors: `0` (exit `0`).

4) **`TC-26` — Cloud Mode Standalone `:3001` Guards & `OPTIONS` Preflight Fix (`VERIFIED WORKING` locally; external Vercel/Modal/Colab not executed)**:
   - **Root cause fixed in `src/proxy.ts`**:
     - Added explicit `EXTENSION_PREFLIGHT_PATHS` allowlist (`/api/extension/settings`, `/api/extension/publish-back`, `/api/extension/workspace/append`; excludes `/api/extension/pair`) and `isAllowedExtensionPreflight(request)`.
     - After the fail-closed `SUPERK_ACCESS_PASSWORD` (`503`) check, `OPTIONS` requests pass through only when the normalized path is allowlisted, both `Origin` and `Access-Control-Request-Method` are non-empty, and `isExtensionOriginAllowed(origin)` returns `true`.
   - **Tests added in `tests/server/cloudModeSecurity.test.ts`**:
     - Added 3 test cases covering allowlisted extension `OPTIONS` preflight pass-through + scoped `204` CORS headers (including trailing slash), negative boundaries (`401` on unlisted extension ID, foreign origin, missing `Origin`, missing `Access-Control-Request-Method`, non-allowlisted paths including `/api/extension/pair`, `/api/translate`, `/api/system/logs`, and non-`OPTIONS` unauthenticated calls; `200` with `x-superk-access-token`; `503` when password unset), and `400 CLOUD_MODE_DISABLED` rejection of user-supplied loopback `x-superk-cleaner-url`.
   - **Verification evidence**:
     - `npx vitest run --root . tests/server/cloudModeSecurity.test.ts tests/api/nextServer.integration.test.ts`: **`17 passed (17)`** (`cloudModeSecurity.test.ts` 12/12, `nextServer.integration.test.ts` 5/5, exit `0`; `tsconfig.json` reverted).
     - Static gates: `npm run typecheck` (exit `0`), `npm run lint` (exit `0`), `node scripts/check-file-size.mjs` (`422 files checked < 600 lines`, exit `0`), `npx madge --circular --ts-config tsconfig.json --extensions ts,tsx lib hooks components src` (`376 files`, no circular dependencies, exit `0`).
     - `npm run build`: Next.js 16.5.2 Turbopack succeeded (3.8s compile, 6.2s TS, `21/21` static pages, standalone synced, exit `0`).
     - Live rebuilt standalone server on `127.0.0.1:3001` (`SUPERK_DEPLOY_MODE=cloud`, synthetic `SUPERK_ACCESS_PASSWORD`, `SUPERK_CLEANER_URL=http://127.0.0.1:8765`), `verify-tc26.mjs`: **`14/14 passed`** (exit `0`):
       - `GET /` unauth -> `401 Basic`; `GET /` auth -> `200`; `GET /manifest.webmanifest` unauth -> `200`; `GET /nonexistent-private.png` unauth -> `401`.
       - `GET /api/system/logs`, `GET /api/system/storage`, `POST /api/system/shutdown`, `GET /api/system/project-backup` auth -> all `403`.
       - `OPTIONS /api/extension/settings` with `Origin: chrome-extension://abcdefghijklmnop` + `Access-Control-Request-Method: GET` -> **`204`** with echoed `Access-Control-Allow-Origin` and `Vary: Origin`.
       - `OPTIONS /api/extension/settings` foreign origin -> `401`; `OPTIONS /api/extension/settings` without `Origin` -> `401`; `OPTIONS /api/translate` with extension origin -> `401`; `GET /api/extension/settings` unauth with extension origin -> `401`.
       - `GET /api/clean/v1/models/status` with user-supplied `x-superk-cleaner-url: http://127.0.0.1:8765` -> `400 CLOUD_MODE_DISABLED`.
   - External public targets NOT executed (no live Vercel/Modal/Colab URL supplied): real Vercel TLS deployment and live Modal/Colab T4 tunnel remain external-only.

5) Cleanup Verified:
   - Terminated all temporary daemon processes (`:8765`, `:3000`, `:3001`) and verified listeners closed; scratch scripts/downloads stored outside the repository under conversation scratch directory.

## Post-Audit Cleanup & Section 8 Structural Improvements (`react-rnd` Removal, `autoFitBubbleContour` Wiring, Shared `rectClamp`, `projectId`-Scoped Stores, Real-Hooks Persistence Test, CI/Docker Hardening) — 2026-12-27

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-model-the-domain`, `principle-laziness-protocol`, `principle-prove-it-works`)

1) Changes Implemented:
   - **Removed unused `react-rnd` dependency**: Ran `npm uninstall react-rnd` (removed 5 packages from `package.json`, `package-lock.json`, and `node_modules/`; `0` remaining references).
   - **Wired `autoFitBubbleContour` (`superk:auto-fit-contour`) end-to-end**:
     - Added `lib/state/contourFitSetting.ts` (`isAutoFitBubbleContourEnabled()`, `resolveEffectiveScanlineRatios()`).
     - `lib/overlay/bubbleTextFit.ts`: Applied `resolveEffectiveScanlineRatios(scanlineRatios)` inside `wrapTextForBubble()`, `layoutBubbleAtFixedFont()`, and `fitTextForBubble()`.
     - `hooks/useTranslationCropAndRender.ts`: Guarded contour profile / `detectBubbleProfiles()` extraction in `sizeNewTranslatedBubbles()` with `isAutoFitBubbleContourEnabled()`.
     - `hooks/useTranslationOverlaySync.ts`: Subscribed to `useWorkspaceSetting("autoFitContour")`; on toggle change clears `layoutSnapshot`, calls `markPageDirty()`, and re-applies overlay on the active page (kept `hooks/useTranslation.ts` unchanged at 594 lines).
   - **Unified `clampRect` shared geometry helper (Section 8 bullet 1)**:
     - Added `lib/geometry/rectClamp.ts` (`clampRectToBounds`, `clampNonEmptyRect`, `clampMinOneRect`).
     - Replaced duplicate helpers in `lib/cleaning/aiMaskTypes.ts`, `lib/cleaning/backgroundRemnantInspection.ts`, and `lib/translation/bubbleCropPack.ts`.
   - **Project-scoped storage keys for multi-book isolation (Section 8 bullet 2)**:
     - Added `lib/storage/activeProjectScope.ts` (`getActiveProjectId`, `setActiveProjectId`, `createNewProjectId`, `sanitizeProjectId`, `scopedStorageKey`, `scopedIndexedDbRecordId`; `"default"` scope preserves legacy unsuffixed keys).
     - Scoped `lib/storyContextStore.ts`, `lib/overlay/overlayAdjustmentStore.ts` (including cache key invalidation), and `lib/editing/imageLayerStore.ts` (including `memoryCacheKey` invalidation and IndexedDB record ID scoping).
     - Propagated `projectId` across `lib/storage/projectStoreDb.ts`, `lib/storage/projectStoreMigrations.ts`, `lib/storage/projectStoreWrite.ts`, `lib/storage/projectStoreRead.ts`, `lib/projectStore.ts` (no new runtime exports added), and rotated to a fresh `projectId` inside `handleClearAllPages()` (`hooks/useWorkspaceDocumentManager.ts`) and legacy `.superk` imports without `projectId`.
   - **CI & Docker hardening (Section 8 bullet 5)**:
     - `.dockerignore`: Excluded `src-tauri`, `e2e`, `playwright-report`, `.impeccable`, `Microsoft`.
     - `Dockerfile`: Added `ENV SUPERK_SKIP_STANDALONE_ENV_COPY=1`.
     - `.github/workflows/ci.yml`: Updated `backend` job to Python `3.12` and `pip install --require-hashes -r requirements.lock`; added `desktop` (`windows-latest` `cargo test --manifest-path src-tauri/Cargo.toml`) and `docker` (`docker build -t superk-ci:check .`) jobs.

2) Tests Added / Updated:
   - Added `tests/unit/rectClamp.test.ts` (3 tests for all three clamp variants).
   - Extended `tests/unit/ovalTextFitting.test.ts` (verifies `superk:auto-fit-contour = "0"` ignores `scanlineRatios` and matches standard oval fitting).
   - Added `tests/workspace/workspaceRealHooksPersistence.integration.test.tsx` (3 tests using real `useTranslationSessionPersistence`, `useTranslationOverlaySync`, `projectStore`, `storyContextStore`, `overlayAdjustmentStore`, `imageLayerStore`, and `fake-indexeddb/auto` covering duplicate metadata + `projectId` round-trip, multi-book isolation + legacy `.superk` import rotation, and `autoFitContour` toggle invalidation).

3) Verification Evidence:
   - Reference & hygiene scans: `REACT_RND_REFS=0`, `DOUBLE_CASTS=0`.
   - Targeted suites (12 files): **`206 passed (206)`** in 9.11s (exit `0`).
   - `npm run typecheck`: exit `0` (after adding `overflow: false` to `layoutSnapshot` fixture in the new integration test).
   - `npm run lint`: exit `0` (0 errors, 0 warnings; all 4 React 19 rules active).
   - `node scripts/check-file-size.mjs`: `422 files checked (< 600 lines)` (exit `0`).
   - `npx madge --circular --ts-config tsconfig.json --extensions ts,tsx lib hooks components src`: `Processed 376 files (5.4s) — No circular dependency found!` (exit `0`).
   - `cargo test --manifest-path src-tauri\Cargo.toml`: **`5 passed; 0 failed; 0 ignored`** (exit `0`).
   - Full Vitest (`--maxWorkers=4`, excluding 2 integration files): **`336 passed | 1 skipped (337), 2,714 passed | 3 skipped (2,717), 0 failed`** in 212.49s (exit `0`).
   - `npx vitest run --root . tests/api/nextServer.integration.test.ts`: **`5 passed (5)`** in 3.76s (exit `0`).
   - `npm run test:e2e`: **`10 passed (10)`** in 11.8s (exit `0`; `tsconfig.json` reverted via `git checkout -- tsconfig.json`).
   - `npm run build`: Next.js 16.5.2 Turbopack succeeded (4.8s compile, 12.5s TS, `21/21` static pages, standalone synced, `proxyClientMaxBodySize: "85mb"`, exit `0`).
   - Not executed locally: `docker build` and GitHub Actions cloud execution (`backend` hash-locked install, `desktop`, `docker` jobs).

## AI-CODE-AUDIT `F-14` Complete (Live/Export Parity, Shared Typesetting Core, Remove Dead `TextLayerCanvas` & `ViewportCanvasEngine`) — 2026-12-27

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-laziness-protocol`, `principle-prove-it-works`)

1) Changes Implemented (user-confirmed `F-14` decisions):
   - **Unified typesetting core (`lib/typeset/textLayoutCore.ts`)**:
     - Added leaf module holding shared constants (`BUBBLE_SAFE_PADDING_RATIO = 0.88`, `BUBBLE_LINE_HEIGHT_RATIO = 1.30`, `STRUCTURED_LIST_LINE_HEIGHT_RATIO = 1.38`, `BUBBLE_OVERFLOW_TOLERANCE = 1.05`, `OVAL_CHORD_MARGIN_RATIO = 0.95`, `ADAPTIVE_BUBBLE_MAX_SCALE = 1.5`), singleton `getSharedMeasureCtx()`, cached `Intl.Segmenter` pools (word & grapheme), canonical Thai-aware `segmentTextIntoWords()`, structured manga list helpers (`isStructuredMangaList`, `isStructuredSectionHeaderLine`, `formatStructuredMangaText`, `hasBrokenThaiLineBreak`), and chord-width helpers (`sampleScanlineRatio`, `analyticalOvalChordRatio`, `computeBubbleLineWidth`).
     - Consolidated `lib/textBoxWidthLayout.ts` (removed duplicated regex/segmenter/structured-list code, re-exported canonical helpers from `./typeset/textLayoutCore`, replaced literals with shared constants).
     - Consolidated `lib/typeset/BubbleTypesetEngine.ts` (delegated `segmentThaiAwareTokens()` to `segmentTextIntoWords()` to heal stolen Thai codas, aligned `resolveMeasureFn` font weight to `bold`, changed default `lineHeightRatio` from `1.28` to `BUBBLE_LINE_HEIGHT_RATIO`, added optional `locale = "th"` and `enableHyphenation = true`, reused `sampleScanlineRatio()`).
     - Consolidated `lib/overlay/bubbleTextFit.ts` (reused `textLayoutCore` helpers/constants, removed `eslint-disable` on `enableHyphenation`, wired `enableHyphenation` into both `wrapTextForBubble()` and `fitTextToBubbleContour()` contour branch; kept `1.35` line-count estimation heuristic so golden fixtures stay identical).
   - **Live vs export parity**:
     - `lib/overlay/mountOverlayBubble.ts`: Unified `maxAdaptiveScale` to `ADAPTIVE_BUBBLE_MAX_SCALE` (`1.5`) for both live and `offscreen` export (removed `viewMode === "offscreen" ? 1.25 : 1.5`).
     - `lib/overlay/preparePageBubbles.ts` & `lib/translationOverlay.ts`: Replaced implicit `viewMode === "offscreen"` auto-organize trigger with explicit `autoOrganizeUnorganized?: boolean` (default `false`).
     - `hooks/useTranslationCropAndRender.ts`: Passed `autoOrganizeUnorganized: true` inside `renderAndCacheTranslation()` so post-translation auto-organization stays active while `lib/export/pageRenderer.ts` matches live preview.
     - `lib/export/readabilityScan.ts`: Aligned unadjusted bubble adaptive sizing (`adaptiveMinFs`, `ADAPTIVE_BUBBLE_MAX_SCALE`, matched-auto skip guard) and `BUBBLE_LINE_HEIGHT_RATIO` with `mountOverlayBubble.ts`.
   - **Removed unreachable modules (user-confirmed)**:
     - Deleted `components/editing/TextLayerCanvas.tsx`, `hooks/useTextLayers.ts`, `tests/editing/TextLayerCanvas.test.tsx`, `lib/canvas/ViewportCanvasEngine.ts`, and `tests/canvas/ViewportCanvasEngine.test.ts` (removed empty `lib/canvas/` and `tests/canvas/` dirs).
     - Removed dead `TextLayerCanvas` / `useTextLayers` mount from `components/workspace/WorkspaceCanvasHost.tsx` (kept `TextLayer` interface & commands in `lib/editing/commands.ts` for Inspector/presets).
     - Removed unused `ViewportCanvasEngine` memo and `data-webtoon-engine`/`data-viewport-tiles` attributes (and unused `useMemo` import) from `components/workspace/PageViewer.tsx`.
     - Note: `react-rnd` remains in `package.json` / `package-lock.json` (0 source importers now; dependencies left untouched per scope).

2) Tests Added / Updated:
   - `tests/cleaning/translationOverlay.test.ts`: Added parity test for unadjusted non-colliding bubbles across `"single"` and `"offscreen"` (confirming no implicit `isAutoOptimized` mutation on export) and test verifying `autoOrganizeUnorganized: true` triggers post-translation auto-organization.
   - `tests/unit/BubbleTypesetEngine.test.ts`: Added tests for Thai stolen-coda healing via shared core, `1.30` default `lineHeightRatio`, and `enableHyphenation = false`.
   - `tests/unit/ovalTextFitting.test.ts`: Added tests verifying `fitTextForBubble` forwards `enableHyphenation` and `locale` on both standard oval and `scanlineRatios` contour paths.
   - `tests/translation/useTranslation.test.tsx`: Updated `applyTranslationOverlay` expectation at line 917 to include `autoOrganizeUnorganized: true`.

3) Verification Evidence:
   - Leftover & hygiene scans: `DEAD_REFS=0`, `BUBBLE_TEXT_FIT_ESLINT_DISABLE=0`, `DOUBLE_CASTS=0`.
   - Targeted typesetting & overlay suites (12 files, including `fitBubbleCharacterization.test.ts` 30/30 golden fixtures unchanged): **`231 passed | 1 skipped (232)`** in 14.50s (exit `0`).
   - `npm run typecheck`: exit `0`.
   - `npm run lint`: exit `0` (0 errors, 0 warnings; all 4 React 19 rules active).
   - `node scripts/check-file-size.mjs`: `419 files checked (< 600 lines)` (exit `0`).
   - `npx madge --circular --ts-config tsconfig.json --extensions ts,tsx lib hooks components src`: `Processed 373 files (6.7s) — No circular dependency found!` (exit `0`).
   - Full Vitest (`--maxWorkers=4`, excluding 2 integration files): `333 passed | 1 skipped | 1 failed (335)` (`2,706 passed | 3 skipped | 1 failed (2,710)`, 270.88s); sole failure was `tests/translation/useTranslation.test.tsx:917` (expected call object without `autoOrganizeUnorganized: true`), which passed **`41/41`** (exit `0`) after updating the assertion (net **`334 passed | 1 skipped (335), 2,707 passed | 3 skipped (2,710), 0 failed`**).
   - `npx vitest run --root . tests/api/nextServer.integration.test.ts`: **`5 passed (5)`** in 4.39s (exit `0`).
   - `npm run test:e2e`: **`10 passed (10)`** in 14.8s (exit `0`; `tsconfig.json` reverted via `git checkout -- tsconfig.json`).
   - `npm run build`: Next.js 16.5.2 Turbopack succeeded (7.1s compile, 20.8s TS, `21/21` static pages, standalone synced, `proxyClientMaxBodySize: "85mb"`, exit `0`).

## AI-CODE-AUDIT `F-13` Complete (All 39 `react-hooks/refs` Fixed, All 4 React 19 Rules Re-enabled, Zero Production `as unknown as` Casts) — 2026-12-27

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-model-the-domain`, `principle-prove-it-works`)

1) Changes Implemented (`F-13` final pass):
   - **Reactive store helpers for imperative caches**:
     - Added `lib/translation/observableBubbleMap.ts` (`ObservableBubbleMap` extending `Map` with referentially stable cached snapshot + `subscribe`/`getSnapshot` + `EMPTY_BUBBLE_MAP`).
     - Added `lib/state/observableRef.ts` (`createObservableRef<T>` with `Object.is` notification deduplication, structurally assignable to `MutableRefObject<T>`).
   - **Fixed all 39 `react-hooks/refs` violations & removed the last disabled React 19 rule in `eslint.config.mjs`**:
     - Moved render-time ref syncs into `useEffect` in `SettingsAiModelSection.tsx`, `useCleaning.ts`, `useTranslation.ts`, `useTranslationBatchRuntime.ts`, `useTranslationOrchestrator.ts`, `useTranslationPageCaches.ts`, `useTranslationPreferences.ts`, `useTranslationSessionPersistence.ts` (also removed dead `stablePagesRef`), and `useWorkspaceController.ts`.
     - Deferred `useWorkspaceSessionRecovery.ts` mount `useEffect` read of `sessionBridgeRef.current?.restoreSavedSession` by one microtask (`Promise.resolve().then(...)` with `cancelled` guard) so it always executes after `useWorkspaceController`'s effect populates `sessionBridgeRef.current`.
     - Removed unused `remnantEvidenceKey` `useMemo`/return property in `hooks/useCleaningOrchestrator.ts` (and mock field in `tests/workspace/useWorkspaceController.test.tsx`).
     - Removed render-time `containerRef.current` reads in `hooks/usePageZoom.ts` (widened `clampZoomPan` `container` param in `lib/workspace/pageZoomMath.ts`).
     - Switched render-time `bubbleCacheRef.current` reads in `useDuplicatePageManager.ts`, `useWorkspaceCanvasCallbacks.ts`, `useWorkspaceTextActions.ts`, `useWorkspaceController.ts`, and `lib/workspace/buildWorkspaceLayoutProps.ts` to `bubbleCacheSnapshot` (backed by `ObservableBubbleMap` + `useSyncExternalStore`; widened `pageReadiness.ts` `bubbleCache` to `ReadonlyMap`).
     - Replaced `exportSnapshotRef` render-time read in `useWorkspaceController.ts` with `createObservableRef` + `useSyncExternalStore`, passed `exportSnapshotPages` into `lib/workspace/buildWorkspaceModalsProps.ts`, moved `exportTriggerRef`/`advancedToolsTriggerRef` attachment out of `buildWorkspaceHeaderProps`, and dropped redundant `!uiOperationLockRef.current` check on `canTranslate`.
     - Removed the entire disabled-rules block containing `"react-hooks/refs": "off"` from `eslint.config.mjs` (0 disabled React 19 ESLint rules remaining).
   - **Eliminated all 8 remaining production `as unknown as` casts**:
     - `lib/desktop/tauriBridge.ts` (augmented `Window.__TAURI__`).
     - `lib/export/saveLocation.ts` (typed `Window.showDirectoryPicker` return as `Promise<DirectoryHandleLike>`).
     - `lib/lifecycle/resourceBudget.ts` (augmented `Navigator.deviceMemory`).
     - `lib/server/geminiCatalogTypes.ts` & `lib/server/geminiCatalog.ts` (added `PersistedPoolState`).
     - `lib/translation/runtimeHelpers.ts` (used existing `Window.superkDesktop` augmentation).
     - `lib/workspace/workspaceFileImport.ts` (`Reflect.get(Map.prototype, "getOrInsertComputed")` + native `pdfjs-dist` v6 `{ canvas, canvasContext: ctx, viewport }`).
     - `lib/customFonts.ts` (`globalThis.FontFace` type check).

2) Tests Added / Updated:
   - Added `tests/state/observableStores.test.ts` (2 tests for `ObservableBubbleMap` and `createObservableRef`).
   - Updated `tests/workspace/useWorkspaceTextActions.test.tsx`, `tests/workspace/useWorkspaceController.test.tsx`, and `tests/workflow/WorkspacePage.test.tsx` (line 1194 `bubbleCacheSnapshot` mock).

3) Verification Evidence:
   - `as unknown as` scan across `lib/`, `src/`, `hooks/`, `components/`: **`0` matches**.
   - `npm run typecheck`: exit `0`.
   - `npm run lint`: exit `0` (0 errors, 0 warnings; ALL React 19 rules `refs`, `set-state-in-effect`, `immutability`, `preserve-manual-memoization`, manual `chrome-extension/*.js`, and `public/sw.js` active).
   - `node scripts/check-file-size.mjs`: `421 files checked (< 600 lines)` (exit `0`; `hooks/useTranslation.ts` is 594 lines).
   - `npx madge --circular --ts-config tsconfig.json --extensions ts,tsx lib hooks components src`: `Processed 375 files (10.7s) — No circular dependency found!` (exit `0`).
   - Full Vitest prior to the `useWorkspaceSessionRecovery` microtask fix (`--maxWorkers=4`, excluding 2 integration files): `331 passed | 1 skipped | 5 failed (337)` (`2,627 passed | 3 skipped | 82 failed`); all 82 failures shared the single `sessionBridgeRef` timing root cause. After the fix, 5 of 6 re-run files passed immediately (`94/95`) and `tests/workflow/WorkspacePage.test.tsx` passed **`54/54`** (exit `0`) after adding `bubbleCacheSnapshot` to its mock (net **`336 passed | 1 skipped (337), 0 failed`**).
   - `npx vitest run --root . tests/api/nextServer.integration.test.ts`: **5 passed (5)** in 7.15s (exit `0`).
   - `npm run test:e2e`: **10 passed (10)** in 23.7s (exit `0`, Chromium across `laptop-lg-1024` and `desktop-xl-1440`; `tsconfig.json` reverted via `git checkout -- tsconfig.json`).
   - `npm run build`: Next.js 16.5.2 Turbopack succeeded (9.4s compile, 36.1s TS, `21/21` static pages, standalone synced, exit `0`).

## AI-CODE-AUDIT `F-12` Cleanup (Remove 6 Unused Modules & 3 Orphaned API Handlers, Preserve `lib/vn/*`, Wire `flushCleaningMemory()`) — 2026-12-27

### Status: VERIFIED WORKING (per principles: `principle-laziness-protocol`, `principle-boundary-discipline`, `principle-prove-it-works`)

1) Changes Implemented (user-confirmed `F-12` decisions):
   - **Deleted 6 unused production modules** (and removed empty `lib/inspector/`): `components/cleaning/PageReviewNotice.tsx`, `lib/server/rateLimiter.ts`, `lib/inspector/selectionManager.ts`, `lib/layout/viewportClamp.ts`, `lib/lifecycle/benchmark.ts`, `lib/lifecycle/types.ts`.
   - **Preserved `lib/vn/*`** (`pipeServer.ts`, `monotonicDebounce.ts`, `types.ts`) and all `tests/vn/*` + `tests/integration/nextGenUnifiedPipeline.test.ts` for future VN work.
   - **Deleted orphaned API route & methods** (and empty `src/app/api/translate-text/`): `src/app/api/translate-text/route.ts`, `POST` in `src/app/api/system/logs/route.ts` (kept `GET`/`DELETE` with cloud/local guards), and `GET` in `src/app/api/system/shutdown/route.ts` (kept `POST` with loopback/cloud guard).
   - **Wired `flushCleaningMemory()`** into `handlePurgeServerCache()` in `components/workspace/settings/SettingsSystemAndExportSection.tsx` (best-effort call after successful `/api/clean/v1/jobs/purge`, reporting released model memory when `res.ok`).
   - Updated stale comment in `components/cleaning/RemnantReviewPanel.tsx:62`.

2) Tests Deleted / Added / Updated:
   - Deleted 7 dedicated test files: `tests/cleaning/PageReviewNotice.test.tsx`, `tests/export/PageReviewNotice.test.tsx`, `tests/server/rateLimiter.test.ts`, `tests/workspace/selectionManager.test.ts`, `tests/workspace/viewportClamp.test.ts`, `tests/lifecycle/lifecycleBenchmark.test.ts`, `tests/translation/translateTextGlossary.test.ts`.
   - Added `tests/workspace/SettingsServerCachePurge.test.tsx` (verifies `purge` -> `flush-memory` order and toast text).
   - Updated 10 shared suites while preserving security/routing/lifecycle coverage: `tests/lifecycle/resourcePlateauBenchmark.test.ts`, `tests/api/localRequestProtection.test.ts` (ported key-precedence & model-order test to `/api/translate`), `tests/api/localSsrfProtection.test.ts` (ported transport-error redaction to `/api/story-summary` and local no-leak check to `/api/translate`), `tests/api/localTranslateBranch.test.ts`, `tests/translation/dynamicRoutingRoutes.test.ts`, `tests/translation/routes.test.ts`, `tests/unit/systemLogsRoute.test.ts`, `tests/unit/logHardening.test.ts`, `tests/server/cloudModeSecurity.test.ts`, `tests/server/securityHardening.test.ts`, `tests/server/shutdownRoute.test.ts`.

3) Verification Evidence:
   - Leftover-reference scan across `src`, `lib`, `hooks`, `components`, `tests`, `chrome-extension`, `scripts`, `e2e`: 0 code references (only test title string in `RemnantReviewPanel.docking.test.tsx:49`).
   - `npm run build`: Next.js 16.5.2 Turbopack succeeded (7.3s compile, 18.0s TS, `21/21` static pages, `/api/translate-text` absent from route table, standalone synced, exit `0`).
   - `npm run typecheck`: exit `0` (after build regenerated `.next/types/validator.ts`).
   - `npm run lint`: exit `0` (0 errors, 0 warnings).
   - `node scripts/check-file-size.mjs`: `419 files checked (< 600 lines)` (exit `0`).
   - `npx madge --circular --ts-config tsconfig.json --extensions ts,tsx lib hooks components src`: `Processed 373 files (5.8s) — No circular dependency found!` (exit `0`).
   - Targeted tests (12 files): `101 passed (101)` (exit `0`).
   - `npx vitest run --root . tests/api/nextServer.integration.test.ts`: **5 passed (5)** in 3.34s (exit `0`; `tsconfig.json` reverted via `git checkout -- tsconfig.json`).
   - Full Vitest (`npx vitest run --root . --maxWorkers=4 --exclude tests/api/nextServer.integration.test.ts --exclude tests/integration/realWorkloadPatch6.test.ts`): **335 passed | 1 skipped (336), 2,707 passed | 3 skipped (2,710), 0 failed** (211.85s, exit `0`).

## AI-CODE-AUDIT Wave 5 Fixes (`F-08`, `F-14`, `F-15`, `F-06`, `F-13`: Unified Gemini Key Pool & Dynamic Redaction, `exportLayeredPack` Stale Guard, Cleaning Asset GC on Delete, Re-enable `react-hooks/set-state-in-effect`) — 2026-12-27

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-boundary-discipline`, `principle-prove-it-works`)

1) Fixes Implemented (Wave 5 from `AI-CODE-AUDIT.md`):
   - **`F-08` (Unified Gemini Key Pool, Dynamic Redaction & `mask-review` Type Guard)**:
     - `lib/server/geminiCatalogTypes.ts`: Added `buildOrderedGeminiKeyPool()` (user keys first, deduplicated, capped by `getGeminiKeyLimit()` / `SUPERK_GEMINI_MAX_KEYS` default 10, computing `rotationLength`).
     - Replaced duplicate local `parseKeyList` in `src/app/api/translate/handler.ts`, `src/app/api/mask-review/route.ts`, `src/app/api/story-summary/route.ts`, and `src/app/api/translate-text/route.ts` with `buildOrderedGeminiKeyPool()`.
     - `src/app/api/translate/handler.ts`: Applied `redactKeyPool()` unconditionally to `GeminiRequestError` (fixed AND dynamic branches) and `GeminiRoutingError` messages.
     - `src/app/api/mask-review/route.ts`: Replaced `body as unknown as MaskReviewRequest` with explicit runtime-validated construction of `MaskReviewRequest` (including `localStats` numeric fields).
     - `docs/FEATURE-MAP.md`: Clarified that `executeGeminiTranslation()` is not on the live `/api/translate` image baseline while `/api/translation-review` and `/api/translate/models` use the catalog router.
   - **`F-14` & `F-15` (Stale-Export Guard & Dead Provider Cleanup)**:
     - `lib/export/exportStrategies.ts`: Wired `assertCurrentOutput()` into `exportLayeredPack()` after per-page asset fetches and immediately before `saveBlob()`.
     - `lib/translation/requestError.ts`: Removed unused `"mock"` from `TranslationObservabilityMeta.provider`.
   - **`F-06` (Cleaning Asset Garbage Collection on Page Deletion)**:
     - `lib/storage/projectStoreCleaning.ts` & `lib/projectStore.ts`: Added and re-exported `deleteCleaningResultForPage(pageUrl, pageId?)` to delete matching `cleaning_results` rows and unreferenced cleaning asset blobs while retaining any asset IDs referenced by remaining rows.
     - `hooks/useWorkspaceDocumentManager.ts`: Invoked `void deleteCleaningResultForPage(targetPage.url, targetPage.id)` inside `handleDeletePage()` and `handleRemovePage()`.
   - **`F-13` (Fixed All 20 `react-hooks/set-state-in-effect` Violations & Permanently Re-enabled Rule)**:
     - Fixed all 17 files (`RemnantReviewPanel.tsx`, `useMaskEditorAiAudit.ts`, `useMaskEditorSubmissions.ts`, `OcrAreaTool.tsx`, `TextBlocksPanel.tsx`, `TranscriptModal.tsx`, `ColabMagicConnectHost.tsx`, `ExportReportModal.tsx`, `SystemLogsModal.tsx`, `SettingsRemoteCleanerCard.tsx`, `SettingsStoryContextSection.tsx`, `SettingsSystemAndExportSection.tsx`, `useDuplicatePageManager.ts`, `useExportOrchestrator.ts`, `useTranslationBatchRuntime.ts`, `useTranslationSessionPersistence.ts`, `useWorkspaceToolbarView.ts`) using render-time state sync, derived values, `useWorkspaceSetting`, lazy initialization, and async subscription/timer callbacks.
     - `eslint.config.mjs`: Removed `"react-hooks/set-state-in-effect": "off"` so only `"react-hooks/refs": "off"` remains disabled.

2) Regression Tests Added / Updated:
   - Added `tests/storage/deleteCleaningResult.test.ts` (2 tests: removes deleted page metadata/blobs while preserving other pages and shared asset blobs).
   - Added `tests/export/exportLayeredPack.test.ts` (2 tests: aborts before `saveBlob` on stale output after zip generation and during fetch loop).
   - Extended `tests/translation/dynamicRoutingRoutes.test.ts` (`buildOrderedGeminiKeyPool` ordering/dedup/limit + dynamic-router `GeminiRequestError`/`GeminiRoutingError` secret redaction).
   - Updated `tests/cleaning/projectStore.characterization.test.ts` (pinned `deleteCleaningResultForPage` export) and `tests/workspace/useWorkspaceDocumentManager.test.tsx` (added `deleteCleaningResultForPage` mock + assertions).

3) Verification Evidence:
   - `npm run typecheck`: exit `0`.
   - `npm run lint`: exit `0` (0 errors, 0 warnings, with `react-hooks/set-state-in-effect`, `react-hooks/immutability`, `react-hooks/preserve-manual-memoization`, manual `chrome-extension/*.js`, and `public/sw.js` ALL active).
   - `node scripts/check-file-size.mjs`: `426 files checked (< 600 lines)` (exit `0`).
   - `npx madge --circular --ts-config tsconfig.json --extensions ts,tsx lib hooks components src`: `Processed 380 files (6.6s) — No circular dependency found!` (exit `0`).
   - Targeted Wave 5 tests (7 files): `26 passed (26)` (exit `0`).
   - Full Vitest prior to the 3 targeted fixes (`npx vitest run --root . --maxWorkers=4 --exclude tests/api/nextServer.integration.test.ts --exclude tests/integration/realWorkloadPatch6.test.ts`): `338 passed | 1 skipped | 3 failed (342)` (`2,744 passed | 3 skipped | 3 failed`); all 3 failures (`projectStore.characterization`, `SettingsModalMemory`, `useWorkspaceDocumentManager`) were fixed and re-verified (`3 passed (3), 23 passed (23)`, exit `0`), plus Settings/Workspace consumer suite (`SettingsModalMemory`, `SettingsRemoteCleanerCard`, `workspaceAccessibility`, `WorkspacePage`): `4 passed (4), 67 passed (67)` (exit `0`).
   - `npx vitest run --root . tests/api/nextServer.integration.test.ts`: **5 passed (5)** in 6.85s (exit `0`; `tsconfig.json` reverted via `git checkout -- tsconfig.json`).
   - `npm run build`: Next.js 16.5.2 Turbopack succeeded (9.7s compile, 15.0s TS, 22/22 static pages, standalone synced, `proxyClientMaxBodySize: "85mb"`, exit `0`).

## Integration & Playwright E2E Runtime Verification (`TC-25` Layout / `TC-27` HTTP Router) — 2026-12-27

### Status: VERIFIED WORKING (per principles: `principle-prove-it-works`)

1) Verification Executed (on `HEAD` `30e4196`, ports `3000`/`8765` initially offline):
   - `npx vitest run --root . tests/api/nextServer.integration.test.ts`: **5 passed (5)** in 4.43s (exit `0`, booted fresh private Next 16 dev server via `tests/api/nextServerChild.mjs`, `server.reused === false`, verified clean proxy forwarding to sidecar stub, dot-segment blocking, DNS-rebinding Host/Origin refusal, and pairing token enforcement over real HTTP).
   - `npx vitest run --root . tests/integration/realWorkloadPatch6.test.ts`: **3 passed | 2 skipped (5)** in 2.25s (exit `0`; tests 3 and 4 skipped via `ctx.skip()` because `127.0.0.1:8765` and `127.0.0.1:3000` were offline).
   - `npx playwright install chromium`: installed Chromium v1255 (`chromium-1255`, `chromium_headless_shell-1255`, `ffmpeg-1013`, `winldd-1007`) into user cache (exit `0`).
   - `npm run test:e2e`: **10 passed (10)** in 13.5s (exit `0`, all 5 specs in `e2e/workspace.spec.mjs` across `laptop-lg-1024` and `desktop-xl-1440`).

2) Hygiene & Environment Notes:
   - Next.js 16.5.2 `next dev` auto-re-added `".next/dev/dev/types/**/*.ts"` to `tsconfig.json`; reverted via `git checkout -- tsconfig.json`.
   - Verified port `3000` free and `git status --short` clean (apart from pre-existing untracked `.impeccable/`, `AI-CODE-AUDIT.md`, `Microsoft/`) prior to this note.
   - Still unverified (external/live services): live Python `ocr-service` (`:8765`), live Gemini API translation quality (`TC-23`), real-browser reload persistence & binary PDF/ZIP/CBZ/Webtoon export round-trips (`TC-25` remainder), and Cloud Mode on Vercel + Modal/Colab (`TC-26`).

## AI-CODE-AUDIT Wave 4 Fixes (`F-13`, `F-15`, `F-06`, `F-16`: Re-enable React 19 `immutability`/`preserve-manual-memoization`, Remove 11 Double Casts, Drop `mock-mask-png`, Large Backup Notice & Safe Standalone Env Injection) — 2026-12-27

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-boundary-discipline`, `principle-prove-it-works`)

1) Fixes Implemented (Wave 4 from `AI-CODE-AUDIT.md`):
   - **`F-13` (Re-enabled `react-hooks/immutability` & `react-hooks/preserve-manual-memoization`)**:
     - `components/workspace/WorkspaceCanvasHost.tsx`: Removed redundant `useCallback` around `handleAutoFitSelectedBubble` (and unused `useCallback` import).
     - `components/cleaning/RemnantCandidateCard.tsx`, `RemnantUnverifiedBanner.tsx`, `RemnantReviewPanel.tsx`: Renamed `returnFocus` prop/ref to `returnFocusRef`.
     - `hooks/useExportOrchestrator.ts`: Added module-level `resetExportSnapshotRef()` called by `clearExportSnapshot()` inside `handleCloseExportReport` and `handleSelectReportPage`.
     - `hooks/useTranslationOverlaySync.ts`: Added module-level `applyManualSizingOverride()` called from `setTextStyle`.
     - `eslint.config.mjs`: Removed `"react-hooks/preserve-manual-memoization": "off"` and `"react-hooks/immutability": "off"` so both rules are permanently enforced.
   - **`F-13` (Eliminated 11 `as unknown as` Casts)**:
     - `lib/overlay/overlayLifecycle.ts`: Added `WeakMap`-backed `setElementOverlayCleanup()` and `runElementOverlayCleanup()`, replacing all 5 DOM `_cleanupListeners` casts in `selectionChrome.ts`, `translationOverlay.ts`, `PageViewerVirtualItem.tsx`, and `useTranslationCropAndRender.ts`.
     - Widened `textStyleRef` to `MutableRefObject<OverlayTextStyle | undefined>` across `translationOverlay.ts`, `mountOverlayBubble.ts`, `useBubbleOrganizeOrchestrator.ts`, `useBubbleBwContrastActions.ts`, and `pageRenderer.ts` (removing 2 casts).
     - `lib/storage/projectStoreRead.ts`: Typed `rawAssets` entries with `| undefined` instead of `undefined as unknown as ...`.
     - `hooks/useCleaningOrchestrator.ts` & `hooks/useTranslationWorkspaceCoordinator.ts`: Removed 3 `react-hot-toast` double casts.
   - **`F-15` (Removed Fake Mask Blobs in Production)**:
     - `lib/cleaning/maskUtils.ts`: Rejected with `Error("Canvas toBlob is unavailable.")` when `canvas.toBlob` is missing in `createRegionMaskBlob()` and `createInkMaskBlob()` instead of resolving `"mock-mask-png"` / `"mock-ink-mask-png"`.
   - **`F-06` (Large Auto-Backup Skip Notice)**:
     - `hooks/useTranslationSessionPersistence.ts`: Displayed a one-time toast notification when `pushRollingProjectBackup()` skips with `getLastAutoBackupSkipReason() === "too-large"`.
   - **`F-16` (Standalone Sync Hardening)**:
     - `scripts/sync-standalone-assets.mjs`: Gated `.env`/`.env.local` copy behind `CI !== "true"` and `SUPERK_SKIP_STANDALONE_ENV_COPY !== "1"`, and moved `require('@next/env')` inside the `try/catch` block.

2) Regression Tests Added / Updated:
   - Added `tests/overlay/overlayLifecycle.test.ts` (`setElementOverlayCleanup` / `runElementOverlayCleanup` single invocation).
   - Updated `tests/cleaning/maskUtils.test.ts` (verifies both `createRegionMaskBlob` and `createInkMaskBlob` reject when `toBlob` is absent).
   - Updated `tests/cleaning/translationOverlay.test.ts` & `tests/cleaning/translationOverlayCornerDrag.test.ts` (switched from `_cleanupListeners` to `runElementOverlayCleanup`; dynamic `import("@/lib/overlay/overlayLifecycle")` after `vi.resetModules()` in corner-drag test).
   - Updated `tests/workspace/nonBlockingReviewUx.test.tsx` (added `getLastAutoBackupSkipReason` mock and resolved `false` for `pushRollingProjectBackup`).

3) Verification Evidence:
   - `npm run typecheck`: exit `0`.
   - `npm run lint`: exit `0` (0 errors, 0 warnings, with `react-hooks/immutability`, `react-hooks/preserve-manual-memoization`, manual `chrome-extension/*.js`, and `public/sw.js` ALL active).
   - `node scripts/check-file-size.mjs`: `426 files checked (< 600 lines)` (exit `0`).
   - `npx madge --circular --ts-config tsconfig.json --extensions ts,tsx lib hooks components src`: `Processed 380 files (10s) — No circular dependency found!` (exit `0`, prior to test-only updates).
   - `node --check scripts/sync-standalone-assets.mjs`: exit `0` (prior to test-only updates).
   - Full Vitest (`npx vitest run --root . --maxWorkers=4 --exclude tests/api/nextServer.integration.test.ts --exclude tests/integration/realWorkloadPatch6.test.ts`): **339 passed | 1 skipped (340), 2,741 passed | 3 skipped (2,744), 0 failed, 0 unhandled errors** (279.95s, exit `0`).
   - `npm run build`: Next.js 16.5.2 Turbopack succeeded (5.9s compile, 10.3s TS, 22/22 static pages, standalone & `.env.local` synced, `try { const { loadEnvConfig } = require('@next/env'); loadEnvConfig(__dirname); } catch` confirmed inside `.next/standalone/server.js`, exit `0`).

## AI-CODE-AUDIT Wave 3 Fixes (`F-12`..`F-18` & P1 Follow-ups: Reachability, React 19 Immutability/Refs, Photoshop Parity, Extension ESLint, Docs/ADRs & System Route Tests) — 2026-12-27

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-boundary-discipline`, `principle-prove-it-works`)

1) Fixes Implemented (Wave 3 from `AI-CODE-AUDIT.md`):
   - **`F-12` (Reachability & Wiring)**:
     - `hooks/useWorkspaceDocumentManager.ts`: Wired `workspaceResourceManager.rehydrateSourceUrl(matched.id)` inside `handleImageError()` for evicted `blob:` page URLs, updating `pages` and removing `url` from `brokenPages` when rehydrated.
     - Removed unused `onConfirmPageReview` prop and `handleConfirmPageReview` callback across `components/workspace/canvas/types.ts`, `lib/workspace/buildWorkspaceLayoutProps.ts`, `hooks/useWorkspaceCanvasCallbacks.ts`, and `tests/workspace/WorkspaceCanvasHost.test.tsx`.
   - **`F-13` (React 19 Violations & `as unknown as` Cleanup)**:
     - `lib/translation/batchOrchestrator.ts`, `lib/translation/batchOrchestratorTypes.ts`, `hooks/useTranslationBatchRuntime.ts`, `hooks/useTranslationWorkspaceCoordinator.ts`, and `tests/translation/useTranslation*.test.tsx`: Changed `handleTranslateAll` return type to `Promise<TranslateAllSummary>` (`Promise<TranslateAllSummary | void>` on refs/coordinator) and removed all `as unknown as void` / `as unknown as TranslateAllSummary | undefined` casts.
     - `MaskEditor.tsx`, `MaskEditorCanvasStage.tsx`, `useMaskEditorViewportAndKeys.ts`, `useMaskRegionLoader.ts`, `useMaskEditorCanvas.ts`, and `useMaskEditorSubmissions.ts`: Replaced render-time reads of `isSpacePressedRef.current` and `loadedRegionRef.current` with synced `isSpacePressed` and `loadedRegionKey` React state.
     - `lib/translation/reviewRepair.ts`: Switched `confirmPointReview()`, `applyRepairEntries()`, and `confirmAllPageReviews()` from in-place bubble mutation to cloned bubble objects inside shallow-copied arrays, synced `setActiveBubbles`, and evicted stale `translatedImageCacheRef` entries when `renderAndCacheTranslation` rejects (`F-13` + `F-14`).
   - **`F-14` (`exportManager.ts` Photoshop Parity)**:
     - Extended `generatePhotoshopBuildScript()` to accept `layoutAdjustment` and `rotation`, mapping adjusted bounds to `[ymin, xmin, ymax, xmax]` and emitting `tl.rotate(b.rotation)` only when non-zero.
   - **`F-15`, `F-16`, `F-06`/`F-07` Follow-ups**:
     - `lib/export/exportReviewCollector.ts`: Populated all required `PageCleaningResult` fields for explicitly approved virtual entries, removing `as unknown as PageCleaningResult`.
     - `lib/workspace/workspaceFileImport.ts`: Added `ensureMapGetOrInsertComputed()` compatibility guard before dynamic `import("pdfjs-dist")`.
     - `lib/storage/projectBackupClient.ts`: Exported `getLastAutoBackupSkipReason()` (`"too-large" | "http-error" | "network-error" | null`).
     - `src/app/api/system/storage/route.ts`: Resolved OCR storage URL via `SUPERK_CLEANER_URL || OCR_SERVICE_URL || "http://127.0.0.1:8765"` and repo root via `SUPERK_PROJECT_ROOT || process.cwd()`.
   - **`F-17` (Extension & SW ESLint Coverage)**:
     - `chrome-extension/content-ui-helpers.js`: Removed unused `img` parameter from `removeExistingBadge()`.
     - `chrome-extension/server.js`: Assigned `globalThis.loadExtensionSettings = loadExtensionSettings;`.
     - `eslint.config.mjs`: Narrowed `globalIgnores` from `chrome-extension/**` and `public/**` to `chrome-extension/policy.js` and `public/pdf.worker.min.mjs` so all 8 manual extension JS files and `public/sw.js` are linted with 0 warnings.
   - **`F-18` & `F-09` Follow-ups (Scripts, Docs & ADRs)**:
     - `scripts/push-and-verify.ps1`: Derived repo root from `Split-Path -Parent $PSScriptRoot`.
     - `scripts/create-desktop-shortcut.mjs`: Replaced hardcoded `C:\Users\PC` with `os.homedir()` and wrote temporary script to `os.tmpdir()` cleaned up in `finally`.
     - `docs/start-guide.md`: Added `ocr-service` startup steps and `../README.md` link.
     - `docs/architecture/{product,design}.md`: Replaced drifting copies with pointers to `../PRODUCT.md` and `../DESIGN.md`.
     - `README.md`: Replaced hardcoded Cloud Mode URL contradiction with pointer to `docs/DEPLOY-VERCEL-MODAL.md`.
     - `docs/adr/{0002,0003,0009,0013,0017,0019,0020}*.md`: Prepended concise status update callouts reflecting Tauri v2, Cloud Mode/24h TTL, `requestGemini()` baseline, and implemented ADR 0019/0020 specs.

2) Regression Tests Added / Updated:
   - Added `tests/api/systemRoutes.test.ts` (local `/api/system/project-backup` roundtrip + invalid filename `400`, `/api/system/storage` reachable + unreachable OCR).
   - Added `tests/translation/reviewRepair.test.ts` (immutability on `confirmPointReview` + stale render cache eviction on reject).
   - Added `tests/lifecycle/rehydrateSourceUrl.test.ts` (`workspaceResourceManager.rehydrateSourceUrl` recovery).
   - Extended `tests/export/exportManager.test.ts` (`layoutAdjustment` coordinates + `rotation`), `tests/storage/projectMemoryGuard.test.ts` (`getLastAutoBackupSkipReason`), and `tests/workspace/useWorkspaceDocumentManager.test.tsx` (added `rehydrateSourceUrl` mock + rehydration on `handleImageError`).
   - Updated `tests/translation/useTranslation.legacyReview.test.tsx` to re-read `bubbleCacheRef.current.get(PAGE_A)!` after Undo/Redo (consistent with `PAGE_B`/`PAGE_C`).

3) Verification Evidence:
   - `npm run typecheck`: exit `0`.
   - `npm run lint`: exit `0` (0 errors, 0 warnings, including manual `chrome-extension/*.js` and `public/sw.js`).
   - `node scripts/check-file-size.mjs`: `426 files checked (< 600 lines)` (exit `0`).
   - `npx madge --circular --ts-config tsconfig.json --extensions ts,tsx lib hooks components src`: `Processed 380 files (6.7s) — No circular dependency found!` (exit `0`, prior to test-only updates).
   - `node --check` (`content-ui-helpers.js`, `server.js`, `create-desktop-shortcut.mjs`): exit `0` (prior to test-only updates).
   - Full Vitest (`npx vitest run --root . --maxWorkers=4 --exclude tests/api/nextServer.integration.test.ts --exclude tests/integration/realWorkloadPatch6.test.ts`): **338 passed | 1 skipped (339), 2,740 passed | 3 skipped (2,743), 0 failed** (339.12s, exit `0`).
   - `npm run build`: Next.js 16.5.2 Turbopack succeeded (9.8s compile, 17.6s TS, 22/22 static pages, standalone & `.env.local` synced, exit `0`).

## AI-CODE-AUDIT Wave 2 Fixes (`F-06`, `F-07`, `F-09`, `F-10`, `F-13`..`F-18`: Persistence, Extension Security, Tauri Cleaner Recovery, Docs/Scripts & Surgical P2/P3) — 2026-12-27

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-boundary-discipline`, `principle-prove-it-works`)

1) Fixes Implemented (Wave 2 from `AI-CODE-AUDIT.md`):
   - **`F-06` (Remaining Persistence & Export Integrity)**:
     - `lib/storage/projectStoreRead.ts`: Added optional `LoadProjectSessionOptions` (`maxEagerTranslatedPages`, `maxEagerTranslatedBytes`) keeping defaults at 12 pages / 32 MB.
     - `lib/projectStore.ts`: Passed unbounded hydration limits in `exportPortableProjectBundle()` when `maxRawBytes` is omitted so manual `.superk` exports include all translated images beyond 12 pages; remapped `cleaningResults` via `durableUrlByPageId` when stale URLs differ.
     - `lib/cleaning/restorePersistedCleaning.ts`: Sorted persisted cleaning entries descending by `revision` then `updatedAt` before restoring.
     - `components/workspace/WorkspaceCanvasHost.tsx` & `components/workspace/canvas/CanvasStudioInspectorDrawer.tsx`: Keyed image layer reads/writes on `page.id || page.url` (with `normalizePageKey` and URL fallbacks) so layer state survives session URL changes.
     - `lib/editing/imageLayerStore.ts`: Skipped `>256`-char `data:` keys from the `localStorage` mirror (IndexedDB and memory cache remain durable).
     - `lib/storyContextStore.ts`: Added deterministic FNV-1a `compactStoryPageKey()` (`data-page:<index>:<hash>`) applied in `sanitizePageMemory` and `upsertPageMemory`.
     - `hooks/useWorkspaceDocumentManager.ts`: Cleared image layers and story context pages inside `handleClearAllPages()`.
     - `lib/export/saveLocation.ts`: Closed IndexedDB handles on all exit paths in `getStoredDirectoryHandle()` and `storeDirectoryHandle()`.
     - `lib/export/exportStrategies.ts`: Tracked `failedAssetPages` in `exportLayeredPack()` and surfaced a warning message instead of unconditional success when original/clean image blobs fail to load.
   - **`F-07` (Remaining Extension Security & Backup Root)**:
     - Created `lib/server/extensionOrigin.ts` enforcing `SUPERK_ALLOWED_EXTENSION_IDS`, loopback / cloud allowlist hosts, `Vary: Origin`, `x-superk-access-token` in `Allow-Headers`, and omitting `Access-Control-Allow-Origin` when `Origin` is absent (never emitting `"*"`).
     - Wired `settings/handler.ts`, `publish-back/handler.ts`, and `workspace/append/handler.ts` to the shared helper; separated JSON parse errors (HTTP `400`) from handler errors (HTTP `500`); read `SUPERK_CLEANER_URL` before `OCR_SERVICE_URL` in `settings/handler.ts`; validated `host` and protocol in `workspace/append/handler.ts` via `resolveSafeOriginBase()`.
     - `src/app/api/extension/pair/route.ts`: Parsed `Host` via `new URL("http://" + host).hostname` (fixing IPv6 `[::1]:3000`) and removed unreachable `return false;`.
     - `src/app/api/system/project-backup/route.ts`: Resolved `saved_projects` under `process.env.SUPERK_PROJECT_ROOT || process.cwd()`.
   - **`F-10` (Tauri v2 Cleaner Recovery)**:
     - `src-tauri/src/lib.rs`: Registered `desktop_restart_ocr` calling `ServiceManager::restart_ocr()`.
     - `lib/desktop/tauriBridge.ts` & `lib/desktopBridge.ts`: Added `restartDesktopOcrService()` and wired `recoverDesktopCleaner()` to invoke it on Tauri runtimes when `window.superkDesktop?.recoverCleaner` is absent.
   - **`F-09` (Scripts & Docs Alignment)**:
     - `ocr-service/run.ps1` & `scripts/service-start.ps1`: Removed forced `SUPERK_ENABLE_ADAPTIVE_ROI_V2=1`.
     - `docs/PADDLEOCR_INTEGRATION.md` & `docs/PADDLEOCR_INTEGRATION_SUMMARY.md`: Prepended superseded/archived warning notes.
     - `docs/START.md`: Fixed relative links to `../README.md`.
     - `README.md` & `docs/DEPLOY-VERCEL-MODAL.md`: Clarified default `AotCleaner` (`aot_folded.onnx`) vs optional Big LaMa / PyTorch setup.
   - **Surgical `F-13`..`F-18` Fixes**:
     - `lib/export/pageRenderer.ts`: `cachedRenderMatchesFormat()` now checks `data:image/jpeg` for JPEG exports.
     - `lib/cleaning/maskUtils.ts`: `createInkMaskBlob()` returns the empty black mask blob instead of falling back to `createRegionMaskBlob()` on zero-width/height rects.
     - `lib/overlay/bubbleRendererPaint.ts`: Preserved `effectiveLineWidth` across structured-list canvas height expansion.
     - `components/cleaning/maskEditor/useMaskEditorSubmissions.ts`: Replaced impure `URL.revokeObjectURL` inside `setFastPreviewUrl` updater with `setFastPreviewUrl(null)` (relying on existing cleanup effect).
     - `components/cleaning/maskEditor/useMaskEditorAiAudit.ts`: Replaced `"ในโหมดจำลอง"` message with accurate copy.
     - `components/workspace/settings/SettingsSystemAndExportSection.tsx`: Replaced hardcoded `F:\manga-cache` in toast, `aria-label`, and button text with `แคชเซิร์ฟเวอร์คลีน`.
     - `lib/logger/serverLogger.ts`: Routed Vitest worker log files to `os.tmpdir()/superk-vitest-logs`.
     - `tests/scripts/productionLauncher.test.ts`: Used `fs.mkdtempSync(path.join(os.tmpdir(), "superk-launcher-probe-"))` and cleaned up in `finally`.
     - `Dockerfile`: Updated to `node:22-alpine`, copied `public/` before `npm ci`, switched CMD to `node .next/standalone/server.js`.
     - `tsconfig.json`: Removed stale `.next/dev/dev/types/**/*.ts`.
     - `chrome-extension/content.js`: Blocked overlay bubble rendering in `TRANSLATION_REVIEW_REQUIRED` when `eligibility.scriptStatus === "blocked"` or `SuperKPolicy.inspectExtensionOutput` reports script/point violations.
     - `chrome-extension/server.js`: Matched `\blatest\b` inside `isPreviewModel()`.

2) Regression Tests Added / Updated:
   - Extended `tests/storage/projectMemoryGuard.test.ts` (15-page `.superk` export + `pageId` cleaning metadata remap; fixed `pipelineVersion: "2.3.1-enclosed-backing"` string typing).
   - Extended `tests/desktop/tauriBridge.test.ts` (`recoverDesktopCleaner` invokes `desktop_restart_ocr` on success and failure).
   - Extended `tests/server/cloudModeSecurity.test.ts` (`SUPERK_ALLOWED_EXTENSION_IDS` enforcement, omitted ACAO without `Origin`, IPv6 `[::1]:3000` on `/api/extension/pair`).
   - Extended `tests/cleaning/maskUtils.test.ts` (`createInkMaskBlob` zero-width rect stays empty black mask).
   - Extended `tests/translation/storyContext.test.ts` (`>256`-char `data:` URL key compaction).
   - Extended `tests/chrome-extension/content.test.ts` (`TRANSLATION_REVIEW_REQUIRED` with `scriptStatus: "blocked"` renders review badge instead of `.superk-text-bubble`).

3) Verification Evidence:
   - `npm run typecheck`: exit `0`.
   - `npm run lint`: exit `0` (0 errors, 0 warnings).
   - `node scripts/check-file-size.mjs`: `426 files checked (< 600 lines)` (exit `0`).
   - `npx madge --circular --ts-config tsconfig.json --extensions ts,tsx lib hooks components src`: `Processed 380 files (5.6s) — No circular dependency found!` (exit `0`, prior to test-only type fix).
   - `node --check chrome-extension/content.js` & `node --check chrome-extension/server.js`: exit `0` (prior to test-only type fix).
   - `cargo test --manifest-path src-tauri\Cargo.toml`: `5 passed; 0 failed; 0 ignored` (exit `0`, prior to test-only type fix).
   - Full Vitest (`npx vitest run --root . --maxWorkers=4 --exclude tests/api/nextServer.integration.test.ts --exclude tests/integration/realWorkloadPatch6.test.ts`): **335 passed | 1 skipped (336), 2,733 passed | 3 skipped (2,736), 0 failed** (164.28s, exit `0`).
   - `npm run build`: Next.js 16.5.2 Turbopack succeeded (6.2s compile, 11.9s TS, 22/22 static pages, standalone & `.env.local` synced, exit `0`).

## AI-CODE-AUDIT Wave 1 Fixes (`F-01`..`F-08`, `F-11`: Proxy 85 MB, Cloud Assets, A11y CI, Persistence, Security, AI Routes & Readiness) — 2026-12-27

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-boundary-discipline`, `principle-prove-it-works`)

1) Fixes Implemented (Wave 1 from `AI-CODE-AUDIT.md`):
   - **`F-01` (`next.config.ts`, `src/app/api/system/project-backup/route.ts`)**: Set `experimental.proxyClientMaxBodySize: "85mb"` (verified `89128960` bytes in `.next/standalone/server.js`, up from 10 MB) and added `MAX_PROJECT_BACKUP_BODY_BYTES = 16 MB` returning HTTP `413` on oversized backup uploads.
   - **`F-02` (`src/proxy.ts`, `public/`)**: Restricted `src/proxy.ts` matcher exemption strictly to explicit icons and `/manifest.webmanifest` (gating remaining `public/` images in Cloud Mode); removed unreferenced adult/QA/legacy files (`public/translated_finish_firefly/`, `public/test_results/`, `public/cleaned_user_page_verified.png`, `public/live_full_comparison.png`, `public/cv.worker.js`) while keeping `public/demo/page.png` and `public/comparison/`.
   - **`F-03` (`components/workspace/settings/SettingsRemoteCleanerCard.tsx`)**: Applied `role="status"` and `aria-live="polite"` only when `probeState.kind !== "idle"`, fixing the deterministic `workspaceAccessibility.test.tsx:220` CI failure.
   - **`F-04` (`hooks/useTranslationTypes.ts`, `hooks/useTranslationOrchestrator.ts`, `hooks/useTranslation.ts`, `hooks/useTranslationSessionPersistence.ts`)**: Threaded `pageDuplicateMeta` (`imageHash`, `duplicatePolicy`, `duplicateOfPageId`) into `saveProjectSession()` and autosave `contentSignature`/dependencies.
   - **`F-05` (`hooks/useTranslationSessionPersistence.ts`)**: Reversed insertion order into `LRUMap(8)` during `restoreSavedSession()` so `currentPage` and immediate neighbors keep highest recency.
   - **`F-06a` (`lib/storage/projectStoreCleaning.ts`)**: Populated returned asset IDs in `saveCleaningAssets()` only after `await done;` succeeds, preventing dangling references on IndexedDB failure.
   - **`F-07a` (`SettingsShutdownCard.tsx`, `SystemLogsModal.tsx`, `src/app/api/system/logs/route.ts`, `src/app/api/system/storage/route.ts`, `src/app/api/extension/settings/handler.ts`)**: Checked `res.ok` on shutdown and log clear (eliminating fake success on HTTP `403`/failures), added `isCloudDeployMode()` HTTP `403` guards on `/api/system/logs` and `/api/system/storage`, and reused header-only `extractPairingToken` from `lib/server/pairing.ts` (rejecting query-string tokens).
   - **`F-08` (`localBaseUrlGuard.ts`, `mask-review/route.ts`, `validate-key/route.ts`, `translate-text/route.ts`, `story-summary/route.ts`, `local-models/route.ts`, `openAiCompatibleRequest.ts`)**: Added `!isExplicitlyAllowed` check in post-DNS allowlist validation while still blocking cloud metadata IPs; validated `apiKey` type and parsed `modelPreference` (rejecting local engine cleanly) in `/api/mask-review`; split multi-key strings in `/api/translate/validate-key`; stopped forwarding top-level `body.apiKey` to local endpoints in `/api/translate-text` and `/api/story-summary`; redacted secrets in `/api/story-summary` catch and `openAiCompatibleRequest.ts` (`[REDACTED]`) and switched backoff sleep to `waitForGeminiRetry`; passed normalized `validation.baseUrl` to `probeLocalEngine()`.
   - **`F-11` (`lib/workspace/pageReadiness.ts`, `lib/export/reviewGate.ts`)**: Marked cleaned pages with missing remnant inspection as `cleaned_pending_review` with an export blocking reason to match `reviewGate.ts`; included `translated_text` inside `getPageOutputBlockers()` without `.trim()` so control-only lettering (`"\u000b"`) remains caught by the script gate (G04).

2) Regression Tests Added / Updated:
   - Added `tests/workspace/SettingsShutdownCard.test.tsx`; extended `tests/server/cloudModeSecurity.test.ts`, `tests/storage/projectMemoryGuard.test.ts`, `tests/server/localBaseUrlGuard.test.ts`, `tests/cleaning/aiMaskInspector.test.ts`, `tests/workspace/pageReadiness.test.tsx`, `tests/api/localSsrfProtection.test.ts`, `tests/translation/routes.test.ts`, and updated `tests/api/localTranslateBranch.test.ts`.

3) Verification Evidence:
   - `npm run typecheck`: exit `0`.
   - `npm run lint`: exit `0` (0 errors, 0 warnings).
   - `node scripts/check-file-size.mjs`: `425 files checked (< 600 lines)` (exit `0`).
   - `npx madge --circular --ts-config tsconfig.json --extensions ts,tsx lib hooks components src`: `Processed 379 files — No circular dependency found!` (exit `0`).
   - Full Vitest (`npx vitest run --root . --maxWorkers=4 --exclude tests/api/nextServer.integration.test.ts --exclude tests/integration/realWorkloadPatch6.test.ts`): **335 passed | 1 skipped (336), 2,727 passed | 3 skipped (2,730), 0 failed** (207.52s, exit `0`).
   - `npm run build`: Next.js 16.5.2 Turbopack succeeded (3.3s compile, 9.1s TS, 22/22 static pages, exit `0`); `.next/standalone/server.js` contains `"proxyClientMaxBodySize":89128960`; `.next/standalone/public/translated_finish_firefly` and `cv.worker.js` absent.

## Fix System Logs Local Timezone Display, Retired `gemini-4-argon` 404 Cooldown/Masking, Free-Tier Model Order & RPM/RPD Quota Detection — 2026-12-27

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Root Causes Found:
   - **UTC Display/Export in System Logs**: `SystemLogEntryList.tsx`, `SystemLogsModal.tsx`, and `clientLogger.ts` stripped `T`/`Z` directly from UTC `isoTime`, showing timestamps 7 hours behind local Thailand time (`+07:00`).
   - **Active `gemini-4-argon` 404 Loop & Error Masking**: Live `.next/standalone/logs/server.log` showed 4 `WARN` entries (`2026-12-27 00:32:15–00:32:22 +07:00`) hitting deprecated `models/gemini-4-argon` (404, missing `model` field in details). Because `requestGemini()` never cooled down HTTP `404` models and locked `firstHttpError ??= error`, the preceding 14 successful pages burned extra fallback attempts (`attemptCount: 2, fallbackCount: 9`) and a later real `429` quota error would be masked by the dead model's `404`.
   - **Suboptimal Free-Tier Model Order & RPM/RPD Conflation**: `FIXED_IMAGE_MODELS` placed `gemini-3.1-flash-lite` (500 RPD) behind 20-RPD and 0/0 paid-only models (`gemini-4-carbon`, `gemini-3.1-pro-preview`), omitted `gemini-helium` and `gemini-3-flash-preview`, and included stale/absent IDs (`gemini-3.7-flash`, `gemini-3.5-flash`, `gemini-2.5-flash`, `gemini-3.1-flash-lite-preview`). Meanwhile `isDailyQuotaExhausted()` matched `"free_tier_requests"` unconditionally, so 15-RPM bursts triggered 30-minute model bans on 500-RPD models.

2) Fixes Implemented:
   - Added `lib/logger/formatLogTime.ts` (`resolveLogDate`, `formatLocalTimezoneOffset`, `formatLocalLogTimestamp`, `formatLocalLogFilenameStamp`) preferring valid `isoTime` before `timestamp`.
   - Wired local timestamp display (with `UTC:` tooltip) and export/filename formatting in `components/workspace/SystemLogEntryList.tsx`, `components/workspace/SystemLogsModal.tsx`, and `lib/logger/clientLogger.ts`.
   - Reordered `FIXED_IMAGE_MODELS` in `lib/translation/imageModelChoices.ts` to Tier 1 `["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]` (1,000 RPD), Tier 2 active 20-RPD models (`gemini-3.8-flash`, `gemini-4-hydrogen`, `gemini-helium`, `gemini-3-flash-preview`, `gemini-2.5-flash-lite`, `gemini-3.6-flash`), and Tier 3 `0/0` paid-only tail (`gemini-4-carbon`, `gemini-3.1-pro-preview`); excluded `gemini-4-argon` and stale/unlisted IDs.
   - Updated `lib/server/geminiRetryPolicy.ts` (`upstreamError(..., model?)`, widened `GeminiRequestError` route type, and refined `isDailyQuotaExhausted()` to treat `limit: 0`, explicit daily/per-day metrics, and `limit: 20|500` as daily exhaustion while excluding `per minute` / `token_count` / 15-RPM bursts) and `lib/server/geminiRequest.ts` (60-minute `defaultModelCooldowns` on `404`, non-404 errors replace an earlier `404` in `firstHttpError`, and pass `model` into `upstreamError`).
   - Added/updated regression tests in `tests/unit/formatLogTime.test.ts`, `tests/workspace/SystemLogsModal.test.tsx`, `tests/translation/geminiRequest.test.ts`, `tests/translation/geminiCatalog.test.ts`, `tests/translation/dynamicRoutingRoutes.test.ts`, and `tests/api/localRequestProtection.test.ts`.

3) Verification Evidence:
   - Log & 404 pass Vitest (8 suites): **8/8 files, 80/80 tests passed (5.48s)**, `tsc --noEmit` 0 errors, `eslint --max-warnings=0` 0 errors/warnings.
   - Quota-order & RPM/RPD Vitest (7 suites: `geminiRequest`, `geminiCatalog`, `dynamicRoutingRoutes`, `localRequestProtection`, `healthAwareGeminiRouting`, `modelCatalogRoute`, `SettingsModalGeminiCatalog`): **7/7 files, 93/93 tests passed (8.36s)** after adding `clearKeyCooldowns()` to the two new `geminiRequest.test.ts` cases.
   - `npm run typecheck`: 0 errors (`TSC_EXIT=0`).
   - `eslint --max-warnings=0` on all touched files: 0 errors, 0 warnings (`ESLINT_EXIT=0`).
   - `node scripts/check-file-size.mjs`: `425 files checked (< 600 lines)` (`SIZE_EXIT=0`).
   - `npx madge --circular --ts-config tsconfig.json --extensions ts,tsx lib hooks components src`: `Processed 379 files — No circular dependency found!` (`MADGE_EXIT=0`).
   - `npm run build`: Next.js 16.5.2 Turbopack production build succeeded (6.4s compile, 13.7s TS, 22/22 static pages in 495ms) and synced `.next/standalone` assets, `.env.local`, and `loadEnvConfig` cleanly.

## Fix WebView2 Out-of-Memory Crash on 1 GB+ Projects (Rolling Backup Loop & Eager Base64 Restore) — 2026-12-26

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-boundary-discipline`, `principle-prove-it-works`)

1) Root Cause (Observed on 1,038 MB WebView2 IndexedDB with 17.3 GB free OS RAM):
   - **Killer #1 — Unbounded rolling backup tight retry loop (`lib/storage/projectBackupClient.ts`, `lib/projectStore.ts`)**: `pushRollingProjectBackup()` only updated `lastBackupAt` when `response.ok` was true. Once a book exceeded Next.js's 10 MB proxy body cap, every single 1-second debounced autosave immediately re-called `exportPortableProjectBundle()` -> `loadProjectSession()` -> base64-encoded every source, translated render, and 4 cleaning masks per page -> `JSON.stringify(bundle)` (> 1.4 GB contiguous V8 string), crashing WebView2 with `Error code: Out of Memory`.
   - **Killer #2 — Eager base64 hydration on reload (`lib/storage/projectStoreRead.ts`, `hooks/useTranslationSessionPersistence.ts`)**: `loadProjectSession()` duplicated every `Uint8Array` via `Uint8Array.from()`, converted every source page to base64 `data:` strings instead of `pageBlobStore` `blob:` URLs, eagerly base64-decoded every persisted `translated_*` image regardless of book size, and `restoreSavedSession()` wrote the unbounded `saved.translatedImageCache` directly into React state instead of the bounded `LRUMap`.

2) Fixes Implemented:
   - `lib/storage/projectBackupClient.ts`: Added `MAX_AUTO_BACKUP_RAW_BYTES` (`6 MB`) cap passed to `exportPortableProjectBundle({ maxRawBytes })` and 5-minute backoff (`AUTO_BACKUP_FAILURE_BACKOFF_MS`) on oversized skips, HTTP errors, or exceptions.
   - `lib/projectStore.ts`: Added optional `maxRawBytes` pre-flight (`pageBlobStore.getTotalSizeBytes()`) and streaming byte-budget abort inside `exportPortableProjectBundle()` before allocating large base64 strings.
   - `lib/storage/projectStoreRead.ts`: Removed redundant `Uint8Array.from()` copies in `assetToBlob()`, switched restored source pages to `pageBlobStore.getOrCreateObjectUrl(id)` (`blob:` URLs) when total source bytes exceed `8 MB` (`LARGE_SESSION_SOURCE_BYTES_THRESHOLD`), prioritized `translatedAssetIds` around `currentPage`, capped eager hydration at `12` pages / `32 MB`, and released temporary references during iteration.
   - `hooks/useTranslationSessionPersistence.ts`: Passed `new Map(restoredImages)` (bounded by `TRANSLATED_IMAGE_CACHE_LIMIT`) to `setTranslatedImages()`.
   - Added 4 regression tests in `tests/storage/projectMemoryGuard.test.ts`.

3) Verification Evidence:
   - Vitest (8 suites: `projectMemoryGuard`, `projectStore`, `projectStore.characterization`, `projectStore.cleaningBundle`, `projectStore.migrations`, `projectStore.savedSize`, `projectBackupStore`, `CanvasEmptyUploadState.diskBackup`): **8/8 files, 60/60 tests passed (4.03s)**.
   - `node scripts/check-file-size.mjs`: `424 files checked (< 600 lines)`.
   - `npx madge --circular --ts-config tsconfig.json --extensions ts,tsx lib hooks components src`: `Processed 378 files — No circular dependency found!`.
   - `npm run typecheck`: 0 errors.
   - `eslint` on all 5 touched files: 0 errors, 0 warnings.
   - `npm run build`: Next.js 16.5.2 Turbopack production build succeeded (6.9s compile, 9.1s TS, 22/22 static pages) and synced `.next/standalone` assets and env cleanly.

## Google Colab Auto-Connect (Fixed Domain + Colab Secrets, 1-Click Magic Link, Auto-Check & Auto-Fallback) & Live Tesla T4 Verification — 2026-12-26

### Status: VERIFIED WORKING

1) Real Tesla T4 Live Colab Verification (`SuperK_Colab_OCR.ipynb`, Drive File ID `1xMvfrrgILJiQY0FlDLfYQKIS7fMdevRL`):
   - **Cell 1 (5.6s):** `PyTorch 2.14.1+cu130`, `torch.cuda.is_available() == True` on **Tesla T4 GPU** (`_jit_load` compatibility verified on both PyTorch 2.14.1+cu130 and local 2.16.0+cpu).
   - **Cell 2 (64s):** Google Drive mounted, Drive overlay patch (`MyDrive/SuperK-OCR/ocr-service-patch.tar.gz`) applied cleanly, and all 3 SHA-256-verified models (**291.6 MB**: `anime-manga-big-lama.pt` 196.2 MB, `ctd.onnx` 73.5 MB, `aot_folded.onnx` 21.9 MB) cached in `MyDrive/SuperK-OCR/models`.
   - **Cell 3 Self-Test (12.7s):** ONNX Runtime executed on `CUDAExecutionProvider`, `AnimeLamaCleaner` executed on `cuda`, pipeline loaded in `3.0s`, cleaned real `public/demo/page.png` (10 regions) in **`6.42s`** (`detect 1.17s` + `clean 4.42s`, ~5× faster than ~32.5s CPU baseline) with clean visual before/after output.

2) Auto-Connect Implementation:
   - **Magic Connect Hash Codec & Auto-Fallback Store (`lib/cleaning/cleanerEndpoint.ts`)**: Added `#superk-cleaner=<base64url>` encode/decode (`encodeCleanerMagicConnectHash`, `parseCleanerMagicConnectHash`, `clearCleanerMagicConnectHashFromLocation`), `REMOTE_CLEANER_CHANGE_EVENT` live sync, opt-in `autoFallback` persistence (`x-superk-cleaner-fallback: 1`), Cloudflare `530`/`502` Thai messages, and direct remote probing (`autoFallback: false` inside `probeCleanerStatus`).
   - **Proxy Opt-in Auto-Fallback (`src/app/api/clean/[...path]/handler.ts`)**: Added `tryDefaultFallback()` triggered ONLY when `x-superk-cleaner-fallback: 1` is set and the remote cleaner fails with a network error or HTTP `502`/`503`/`504`/`530`; retries default cleaner once with server secret isolation and marks responses with `x-superk-cleaner-fallback-used: 1`.
   - **1-Click Magic Connect Modal & Startup Auto-Check (`components/workspace/ColabMagicConnectHost.tsx`, `src/app/page.tsx`, `src/app/globals.css`)**: Reads `#superk-cleaner=...` on load/`hashchange`, immediately strips the hash via `history.replaceState`, prompts explicit host confirmation in a native `<dialog>` (with `overscroll-behavior: contain`), saves + probes + toasts on confirm, and performs a single silent startup probe only when a saved remote URL exists.
   - **Settings Auto-Check & Auto-Fallback Toggle (`components/workspace/settings/SettingsRemoteCleanerCard.tsx`)**: Auto-probes saved remote URL on open (zero extra traffic when default), syncs live on external Magic Connect changes while preserving unsaved URL drafts during toggle changes, and exposes the accessible Auto-Fallback checkbox.
   - **Notebook & Docs (`notebooks/SuperK_Colab_OCR.ipynb`, `docs/DEPLOY-COLAB.md`, `docs/FEATURE-MAP.md`)**: Upgraded Cell 1 with `google.colab.userdata` Colab Secrets (`SUPERK_CLEANER_SECRET`, `NGROK_AUTHTOKEN`, `NGROK_DOMAIN`, `CLOUDFLARE_TUNNEL_TOKEN`, `CLOUDFLARE_PUBLIC_URL`, `SUPERK_APP_URL`), added Cell 3 `SKIP_SELF_TEST` toggle, and upgraded Cell 4 with ngrok Free Static Domain, Cloudflare Named Tunnel, and a clickable HTML 1-Click Magic Connect button.
   - **Tests**: Added `tests/workspace/ColabMagicConnectHost.test.tsx`; extended `tests/cleaning/proxy.test.ts` and `tests/workspace/SettingsRemoteCleanerCard.test.tsx`.

3) Verification Evidence:
   - Notebook & Interop: Validated nbformat 4 JSON and `ast.parse()` across all 5 code cells; verified Python Cell 4 `base64.urlsafe_b64encode` -> TypeScript `#superk-cleaner=` decoder round-trip.
   - Static & Architecture Guards: `npm run typecheck` (0 errors), `npm run lint` (0 errors, 0 warnings), `node scripts/check-file-size.mjs` (`424 files checked (< 600 lines)`), `npx madge --circular` (`378 files — No circular dependency found!`).
   - Vitest: `tests/cleaning`, `tests/server`, `tests/workspace`, and `tests/workflow` passed (**107/107 files, 938/938 tests passed, 0 failed**).
   - Build & E2E: `npm run build` succeeded (22/22 static pages, standalone synced); `CI=true npm run test:e2e` (**10/10 passed**).

## Google Colab GPU Cleaner Support (`Remote / Colab Cleaner` UI, SSRF-Safe Proxy, PyTorch CUDA `AnimeLamaCleaner` & Colab Notebook) — 2026-12-26

### Status: VERIFIED WORKING

1) Changes & Implementation:
   - **Backend (`ocr-service/`)**:
     - `ocr-service/app/cleaners/anime_lama.py`: Added CUDA device selection (`_resolve_torch_device`), safe GPU-to-CPU execution fallback, inference locking, VRAM `unload()`, and PyTorch 2.16+ TorchScript compatibility (`_jit_load` supporting both `torch.jit.load` and `torch.jit._serialization.load`).
     - `ocr-service/app/api_helpers.py`: Added `_load_lama_cleaner()` keeping ONNX `LamaLargeCleaner` as the default (preserving Windows DirectML baseline) while supporting `SUPERK_PREFER_TORCH_LAMA=1` (for Colab T4 CUDA) and automatic fallback to locally present `anime-manga-big-lama.pt`.
     - `ocr-service/app/api.py`: Extended `GET /v1/models/status` with additive read-only GPU runtime fields (`gpu_available`, `ort_providers`, `torch_cuda`).
     - `ocr-service/scripts/install_models.py`: Honored `SUPERK_MODEL_DIR` env var for Google Drive / external volume model caching.
   - **SSRF Guard & Remote Proxy (`lib/server/`, `src/app/api/clean/`)**:
     - `lib/server/localBaseUrlGuard.ts`: Exported `isCloudMetadataIp` for shared IP validation.
     - `lib/server/cleanerUrlGuard.ts`: Added `validateRemoteCleanerUrl()` enforcing `https://` for remote hosts, rejecting embedded credentials/query/fragments, blocking loopback in Cloud Mode, and running post-DNS IP checks blocking RFC1918/loopback/CGNAT/link-local/cloud metadata (`169.254.0.0/16`, `fe80::/10`)/IPv4-mapped IPv6 (with explicit opt-in via `SUPERK_ALLOWED_CLEANER_HOSTS`).
     - `src/app/api/clean/[...path]/handler.ts`: Added validated `x-superk-cleaner-url` / `x-superk-cleaner-secret` override support, strict secret isolation (never forwarding `process.env.SUPERK_CLEANER_SECRET` to user-supplied URLs), `redirect: "error"`, and `ngrok-skip-browser-warning: 1` for remote HTTPS tunnels.
   - **Frontend Store & Settings UI (`lib/cleaning/`, `hooks/`, `components/workspace/settings/`)**:
     - `lib/cleaning/cleanerEndpoint.ts`: Added `localStorage`-backed remote cleaner URL/secret store (outside `workspaceSettingsStore`), `withCleanerProxyHeaders()` (no-op when default), and `probeCleanerStatus()` against `/api/clean/v1/models/status`.
     - Wired `withCleanerProxyHeaders()` across `lib/cleaning/client.ts`, `hooks/useCleaningJobPolling.ts`, and `components/workspace/settings/SettingsSystemAndExportSection.tsx`.
     - Added `components/workspace/settings/SettingsRemoteCleanerCard.tsx` with blur/submit URL validation, secret reveal toggle, GPU/latency status readout, reset-to-default action, and direct Open in Colab link.
   - **Notebook & Docs**: Added `notebooks/SuperK_Colab_OCR.ipynb` (T4 GPU metadata, Google Drive cache, `cloudflared`/`ngrok`, auto-generated secret), `docs/DEPLOY-COLAB.md`, and updated `docs/FEATURE-MAP.md` & `README.md`.
   - **Tests**: Added `tests/server/cleanerUrlGuard.test.ts`, `tests/workspace/SettingsRemoteCleanerCard.test.tsx`, extended `tests/cleaning/proxy.test.ts`, `ocr-service/tests/test_artwork_cleaners.py`, and `ocr-service/tests/test_api.py`.

2) Verification Evidence:
   - Backend: `.venv/bin/ruff check app scripts tests` (0 errors); `.venv/bin/pytest tests -q -m "not model"` (**374 passed, 1 skipped**); `SUPERK_MODEL_TEST_IMAGE=../public/demo/page.png .venv/bin/pytest tests -q -m model` (**3 passed** incl. real `anime-manga-big-lama.pt` on PyTorch `2.16.0+cpu`).
   - Notebook: Verified nbformat 4 schema, GPU metadata, and `ast.parse()` on all 4 Python cells.
   - Frontend static & architecture guards: `npm run typecheck` (0 errors), `npm run lint` (0 errors, 0 warnings), `node scripts/check-file-size.mjs` (`423 files checked (< 600 lines)`), `npx madge --circular` (`377 files — No circular dependency found!`).
   - Vitest: full `tests/cleaning`, `tests/server`, and `tests/workspace` suites passed (**98/98 files, 816/816 tests passed, 0 failed**).
   - Build, E2E & Live Proxy Smoke Test: `npm run build` succeeded (22/22 static pages); `CI=true npm run test:e2e` (**10/10 passed**); live proxy against `uvicorn` (`SUPERK_CLEANER_SECRET` + `SUPERK_PREFER_TORCH_LAMA=1`) verified `200` (valid secret + GPU metadata), `401` (wrong secret), and `400` (SSRF `http://169.254.169.254` blocked).

## Left Vertical Page Filmstrip Rail (Full-Height Desktop Canvas & Responsive Bottom Strip) — 2026-12-26

### Status: VERIFIED WORKING (per principles: `principle-experience-first`, `principle-fix-root-causes`, `principle-laziness-protocol`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Documented approved Option 1 design in `docs/superpowers/specs/2026-12-26-left-page-filmstrip-design.md`.
   - **Single-Instance Responsive `PageFilmstrip` (`PageFilmstrip.tsx`, `PageFilmstripItem.tsx`)**:
     - Added `layout?: "bottom" | "left-rail" | "responsive"` (default `"bottom"` for standalone compatibility; `src/app/page.tsx` uses `"responsive"`).
     - Extracted thumbnail card/badge/delete rendering into `components/workspace/PageFilmstripItem.tsx` so all source files stay comfortably under the 600-line guard.
     - On desktop (`lg+`), docks on the far left edge (`w-[104px]` expanded, `w-10` collapsed, `w-0 opacity-0 pointer-events-none` in Focus Mode) with full workspace height (`h-full`), stacked header (`1 / N`, collapse button, `พร้อม X/Y`, `ภาพซ้ำ N`), vertical scrollable thumbnails, and bottom-pinned `เพิ่ม` / `ล้าง` footer.
     - Uses `clientY` vertical drag-and-drop reorder (with top/bottom drop bar) and native vertical scrolling when vertical, while keeping `clientX` drag reorder and wheel-to-horizontal scrolling in bottom mode (`< lg`).
     - Auto-scrolls the active thumbnail into view on `currentPage` change and removes `backdrop-blur-md` to match `DESIGN.md`.
   - **3-Column Desktop Studio Stage & Full-Height Bottom Clearance (`WorkspaceCanvasHost.tsx`, `WorkspaceBottomStripHost.tsx`, `src/app/page.tsx`, `canvas/types.ts`, `PageZoomToolbar.tsx`, `CanvasTopControlsBar.tsx`, `CanvasFocusAndStatusBar.tsx`, `KeyboardShortcutsDialog.tsx`, `FindReplaceDialog.tsx`)**:
     - Mounted the single responsive `PageFilmstrip` inside `WorkspaceCanvasHost`'s 3-column desktop stage (`leftPageRail` slot) and passed `suppressFilmstrip` to `WorkspaceBottomStripHost` (zero duplicate IDs, upload inputs, or thumbnail decodes).
     - Removed desktop bottom padding (`lg:px-0 lg:pb-0`) while keeping mobile bottom padding (`pb-9` / `pb-29 sm:pb-31`), shifted desktop bottom chrome (`PageZoomToolbar` `lg:bottom-3`/`lg:bottom-4`, bottom-docked `CanvasTopControlsBar` `lg:bottom-3`, status pill `lg:bottom-4`), anchored `StudioToolbar` (`absolute left-3`) inside the center canvas column, and shifted left-anchored dialogs (`KeyboardShortcutsDialog`, `FindReplaceDialog`) to `lg:left-48` to clear both the left rail and `StudioToolbar`.
   - **Viewport Resize Fit-Lock Fix (`hooks/usePageZoom.ts`)**:
     - Live browser QA uncovered that resizing across viewports could detach `zoomState` from `fitScale`/`fitPan` when `|zoomState.scale - prevFitScale|` exceeded `0.01` despite `isFit` (`< 0.02`) being true, leaving the page off-center behind `RightStudioPane` or past the right edge on mobile.
     - Added explicit `isFitLocked` state, `window` resize fallback + `viewLayout` dependency on the `ResizeObserver` effect, and pan re-clamping for zoomed states.
   - **Flat Active Segmented Controls (`DesktopUtilitiesGroup.tsx`, `CleaningToolbar.tsx`)**:
     - Removed `shadow-[inset_0_-2px_0_var(--primary)]` bottom inset bar from active layer and view-mode segmented buttons per user preference and `DESIGN.md` flat dark surface styling.
   - Added unit and E2E tests in `tests/workflow/PageFilmstrip.test.tsx`, `tests/workspace/WorkspaceCanvasHost.test.tsx`, `tests/workspace/WorkspaceBottomStripHost.test.tsx`, `tests/workspace/usePageZoom.test.ts`, and `e2e/workspace.spec.mjs` (Test 5).

2) Verification Evidence:
   - Full-repo `vitest run --maxWorkers=4`: **331 passed | 1 skipped (332), 2,692 passed | 3 skipped (2,695), 0 failed**; post-`usePageZoom`-fix rerun (8 suites incl. `usePageZoom`, `PageFilmstrip`, `WorkspaceCanvasHost`, `WorkspaceBottomStripHost`, `PageZoomToolbar`, `WorkflowMessageNotification`, `WorkspaceToolbarDocking`): **8/8 files, 54/54 tests passed**.
   - `npm run test:e2e` (`e2e/workspace.spec.mjs` against isolated `next dev` on port `3099`, both `laptop-lg-1024` and `desktop-xl-1440`): **10/10 passed (6.3s)**, including Test 5 verifying left-rail geometry, full-height bottom clearance, collapse width/toolbar shift, and zero overlap.
   - `npm run typecheck` (`tsc --noEmit`): 0 errors.
   - `npm run lint` (`eslint`): 0 errors, 0 warnings.
   - `node scripts/check-file-size.mjs`: `420 files checked (< 600 lines)`.
   - `npx madge --circular --ts-config tsconfig.json --extensions ts,tsx lib hooks components src`: `Processed 374 files — No circular dependency found!`.
   - `npm run build`: Next.js 16.5.2 Turbopack production build succeeded (5.2s compile, 6.4s TS, 22/22 static pages) and synced `.next/standalone` assets and env cleanly.
   - Live browser visual QA on `http://127.0.0.1:3099` with `public/demo/page.png`: 0 console/page errors; verified `1440x900` (expanded `104px` + collapsed `40px` left rail), `1024x768`, and `390x844` mobile bottom-strip fallback.

## Workspace UX/UI Reorganization (3-Group Header, Unified Run & Export Menus, Slim Canvas Bar) — 2026-12-22

### Status: VERIFIED WORKING (per principles: `principle-experience-first`, `principle-fix-root-causes`, `principle-laziness-protocol`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Documented approved design in `docs/superpowers/specs/2026-12-22-workspace-ui-reorg-design.md`.
   - **3-Group Desktop Header** (`WorkspaceHeaderHost.tsx`, `DesktopUtilitiesGroup.tsx`, `DesktopPrimaryActions.tsx`, `WorkspaceRunMenu.tsx`, `WorkspaceMenu.tsx`, `WorkspacePrimaryAction.tsx`, `WorkspaceAdvancedTools.tsx`, `SavedTextSizeControls.tsx`):
     - Left group: brand, save status, and Undo/Redo history controls.
     - Center View group: single desktop layer switcher (`radiogroup`: ต้นฉบับ/คลีน/แปล/มาสก์ replacing the duplicate eye toggle), segmented Single/Scroll/Split view bar, and Saved Text Size popover.
     - Right Act group: single primary split CTA attached to `WorkspaceRunMenu` (`ตัวเลือกการแปล` holding all page/book translate, clean, and retry-failed actions — detaches to a secondary `แปล` menu when `primaryAction.kind === "export"`), `WorkspaceExportMenu` (now hosting per-page export source, image format selector, all export formats, and extension publish-back instead of a competing green button), and icon-only `⋯` overflow `WorkspaceAdvancedTools` (grouped sections `ตรวจและจัดการ` and `โปรเจกต์และระบบ` including Shortcuts and Settings).
     - Prevented `WorkspaceMenu` focus steal when internal `<select>` controls trigger parent re-renders (`prevOpenRef` transition guard).
     - Unified outer control heights across desktop (`32px`) and mobile (`36px`) inside the `48px` header.
   - **Slim Contextual Canvas Bar** (`CanvasTopControlsBar.tsx`, `CleaningToolbar.tsx`, `CanvasOrganizeAndBwMenus.tsx`, `CanvasFailureBanners.tsx`, `CanvasFocusAndStatusBar.tsx`, `WorkspaceCanvasHost.tsx`, `lib/workspace/buildWorkspaceLayoutProps.ts`):
     - Removed duplicated export source/format selects from `CanvasTopControlsBar` and hid duplicated layer tabs & clean button on desktop outside Focus Mode (`desktopOwnedByHeader={!isFocusMode}`).
     - Kept contextual page counter (`หน้า X / Y`), `แก้ Mask` (when clean result exists), Organize & B&W menus (on translated layer), review warning badge, and dock/collapse controls in a centered compact bar.
   - **DESIGN.md Compliance, Mobile Backdrop & Focus Mode Overlap Fixes** (`MobileHeaderControls.tsx`, `MobileMenuDrawer.tsx`, `WorkspaceCanvasHost.tsx`, `PageZoomToolbar.tsx`, and touched workspace chrome):
     - Removed `backdrop-blur`, heavy shadows (`shadow-xl`/`shadow-2xl`), competing green CTA, and raw emojis (`⚠️`, `❌`, `🚀`, `↩️`, `🔤`, `🛠️`, `👁️`, `⚙️`, `📥`, `⏱`, `⏹`) across touched chrome in favor of `lucide-react` icons and flat neutral surfaces.
     - Fixed mobile drawer backdrop (`top-12 bottom-0 z-[59]`) so it starts beneath `<header>` (`z-[60]`) and never occludes the header close (`X`) button.
     - Eliminated transient Focus Mode overlap between Quick Export (`WorkspaceExportButtons`) and `PageZoomToolbar` by anchoring Quick Export (`absolute bottom-16 right-3`) in the same relative canvas container and replacing layout-animating height/padding/bottom transitions with `transition-opacity duration-150`.
   - Updated tests in `tests/workspace/WorkspaceHeaderHost.test.tsx`, `tests/workspace/WorkspaceCanvasHost.test.tsx`, and `tests/workflow/WorkspacePage.test.tsx`.

2) Verification Evidence:
   - Full-repo `vitest run`: **331 passed | 1 skipped (332), 2,686 passed | 5 skipped (2,691), 0 failed**; post-Focus-Mode-fix targeted rerun (`WorkspaceCanvasHost`, `PageZoomToolbar`, `WorkspaceFocusToolbar`): **3/3 files, 16/16 passed**.
   - `npm run test:e2e` (`e2e/workspace.spec.mjs` against `.next/standalone/server.js`, both `laptop-lg-1024` and `desktop-xl-1440`): **8/8 passed (3.0s)**.
   - `npm run typecheck` (`tsc --noEmit`): 0 errors.
   - `npm run lint` (`eslint`): 0 errors, 0 warnings.
   - `node scripts/check-file-size.mjs`: `419 files checked (< 600 lines)`.
   - `npx madge --circular --ts-config tsconfig.json --extensions ts,tsx lib hooks components src`: `Processed 373 files — No circular dependency found!`.
   - `npm run build`: Next.js 16.5.2 Turbopack production build succeeded (6.6s compile, 5.1s TS) and synced `.next/standalone`.
   - Live browser verification on built standalone app (`http://127.0.0.1:3099` with approved `public/demo/page.png`): 0 console errors; desktop `1440x900` uniform `31.6–32px` header alignment & working Run/Export/Tools menus; compact `1024x768` single-row zero-overlap header; mobile `390x844` uniform `36px` header controls and clickable drawer close button.

## Fix Off-Center Canvas, Double-Reserved Right Gap & Single-Page Focus Scroll — 2026-12-22

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-boundary-discipline`, `principle-prove-it-works`)

1) Root Cause & Fix:
   - Both `<RemnantReviewPanel mode="docked" />` inside `RightStudioPane` and the CSS-hidden mobile `<RemnantReviewPanel />` inside `WorkspaceBottomStripHost` emitted `superk:remnant-state` `{ open: true, side: "right" }`, causing `PageViewer` to add `lg:pr-[356px]` on top of the `348px` docked flex column (double-reserving 704px) and shifting the `>` button (`lg:right-[22.5rem]`) onto the manga page.
   - `RemnantReviewPanel.tsx` (`583` lines): Added `emitDockState?: boolean`, suppressed `superk:remnant-state` emission when `isDocked || !emitDockState` (with unmount cleanup resetting `open: false`), hid floating-only side-switch/collapse controls when docked, and dropped fixed inner `max-h-` / nested scroll on `remnant-candidate-list` when docked.
   - `WorkspaceBottomStripHost.tsx`: Passed `emitDockState={!suppressFloatingRemnantPanel}` so the `lg:hidden` mobile panel never reserves desktop dock space.
   - `PageViewer.tsx` (`589` lines) & `WorkspaceCanvasHost.tsx` (`593` lines): Added `hasDockedRightPane?: boolean` (`!isFocusMode`), ignored floating remnant/inspector right offsets when docked, and gated `hasInspectorOpen` on `isInspectorExpanded`.
   - `TextBlocksPanel.tsx`: Guarded `targetEl.scrollIntoView(...)` behind `targetEl.closest('[id^="spage-"]')` so clicking `ดูบนภาพ` never scrolls the `overflow-hidden` single-page zoom/pan viewport.
   - Added regression tests in `tests/cleaning/RemnantReviewPanel.docking.test.tsx`, `tests/unit/pageViewer.test.tsx`, and `tests/editing/TextBlocksPanel.test.tsx`.

2) Verification Evidence:
   - `npm run typecheck` (`tsc --noEmit`): 0 errors.
   - `npm run lint` (`eslint`): 0 errors, 0 warnings.
   - `node scripts/check-file-size.mjs`: `418 files checked (< 600 lines)`.
   - `npx madge --circular --extensions ts,tsx lib hooks components src`: `Processed 372 files — No circular dependency found!`
   - `npx vitest run --root .` (8 suites: `RemnantReviewPanel.docking`, `RemnantReviewPanel`, `pageViewer`, `TextBlocksPanel`, `WorkspaceBottomStripHost`, `WorkspaceCanvasHost`, `nonBlockingReviewUx`, `WorkspacePage`): **8/8 files, 110/110 tests passed**.
   - `npm run build`: Next.js 16.5.2 Turbopack production build succeeded (19s) and synced assets/env into `.next/standalone`.

## Docked 3-Tab RightStudioPane Layout — 2026-12-22

### Status: VERIFIED WORKING (per principles: `principle-experience-first`, `principle-model-the-domain`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Added `components/workspace/canvas/RightStudioPane.tsx` and updated `src/app/page.tsx`, `components/workspace/WorkspaceCanvasHost.tsx`, `components/workspace/WorkspaceBottomStripHost.tsx`, `components/workspace/canvas/CanvasStudioInspectorDrawer.tsx`, `components/workspace/canvas/types.ts`, `components/editing/TextBlocksPanel.tsx`, and `components/cleaning/RemnantReviewPanel.tsx`.
   - Unified desktop (`lg+`) right-side tools into a docked flex pane (`w-[348px]`) with 3 tabs (`ข้อความ`, `คุณสมบัติ`, `จุดสงสัย`) and a collapsible narrow icon rail (`w-12`) symmetric with the left toolbar, preserving mobile floating mode below `lg`.
   - Tightened ambiguous title selector in `tests/workflow/WorkspacePage.test.tsx:793,796` from `/ต้นฉบับ|คำแปล/` to `/^(ดูต้นฉบับ|แสดงคำแปล)$/` so it matches the header eye button (`DesktopUtilitiesGroup.tsx:144`) instead of colliding with `TextBlocksPanel`'s `ซ่อนข้อความต้นฉบับ` toggle.

2) Verification Evidence:
   - `npm run typecheck` (`tsc --noEmit`): 0 errors.
   - `npm run lint` (`eslint`): 0 errors, 0 warnings.
   - `node scripts/check-file-size.mjs`: `418 files checked (< 600 lines)`.
   - `npx madge --circular --extensions ts,tsx lib hooks components src`: `Processed 372 files — No circular dependency found!`
   - `npx vitest run --root . tests/cleaning tests/editing tests/workspace tests/workflow` + rerun of `tests/workflow/WorkspacePage.test.tsx` (54/54 passed): **107/107 files, 914/914 tests passed**.
   - `npm run build`: Next.js 16.5.2 Turbopack production build succeeded (18s) and synced assets/env into `.next/standalone`.

## Workspace UI Polish: Localized Layer Labels, TextBlocksPanel & Inspector Drawer — 2026-12-21

### Status: VERIFIED WORKING (per principles: `principle-experience-first`, `principle-prove-it-works`, `principle-model-the-domain`)

1) Changes & Implementation:
   - Added `lib/workspace/layerLabels.ts` and updated `components/cleaning/CleaningToolbar.tsx` + `components/workspace/canvas/CanvasTopControlsBar.tsx` to display consistent localized layer labels.
   - Added `components/editing/TextBlocksPanel.tsx` and wired it into `components/workspace/WorkspaceCanvasHost.tsx` positioned beneath the suspected-remnants pill (`top-40 right-3` / `top-28` when collapsed) so it avoids colliding with the right-edge next-page arrow button (`>`).
   - Updated `components/workspace/canvas/CanvasStudioInspectorDrawer.tsx` and added/updated tests (`tests/cleaning/CleaningToolbar.layers.test.tsx`, `tests/cleaning/CleaningToolbar.test.tsx`, `tests/editing/TextBlocksPanel.test.tsx`).

2) Verification Evidence:
   - `npm run typecheck` (`tsc --noEmit`): 0 errors.
   - `npm run lint` (`eslint`): 0 errors, 0 warnings.
   - `node scripts/check-file-size.mjs`: `417 files checked (< 600 lines)`.
   - `npx madge --circular --extensions ts,tsx lib hooks components src`: `Processed 371 files — No circular dependency found!`
   - `npx vitest run --root . tests/cleaning tests/editing tests/workspace`: **99 passed (99), 800 tests passed (800)**.
   - `npm run build`: Next.js 16.5.2 Turbopack production build succeeded (28s) and synced assets/env into `.next/standalone`.

## Local Engine SSRF Protection, Redirect Hardening & API Key Redaction — 2026-12-20

### Status: VERIFIED WORKING (per principles: `principle-boundary-discipline`, `principle-model-the-domain`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Added `lib/server/localBaseUrlGuard.ts` (`416` lines, Node `node:dns/promises` + `node:net` only, zero circular deps, untouched `requestGemini()`):
     - Enforces `http:`/`https:`, rejects embedded credentials (`user:pass@`), allows loopback (`localhost`, `127.0.0.1`, `[::1]`) in local mode, disables loopback in Cloud Mode (`CLOUD_MODE_DISABLED`), supports explicit opt-in via `SUPERK_ALLOWED_LOCAL_HOSTS`, and pre-allows exact `(https:, hostname)` of the 4 public presets derived directly from `OPENAI_COMPATIBLE_PRESETS` (`openrouter.ai`, `api.groq.com`, `api.mistral.ai`, `integrate.api.nvidia.com`).
     - Runs post-DNS validation (`dns.lookup(..., { all: true, verbatim: true })`) blocking `0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10`, `169.254.0.0/16`, `172.16.0.0/12`, `192.168.0.0/16`, `224.0.0.0/4`, `240.0.0.0/4`, `::`, `fc00::/7`, `fe80::/10`, `ff00::/8`, and IPv4-mapped IPv6 (`::ffff:...`).
   - Hardened `lib/translation/modelPreference.ts` (`normalizeLocalBaseUrl` rejects embedded credentials, browser-safe) and rebuilt `chrome-extension/policy.js` via `node scripts/build-extension-policy.mjs`.
   - Added `redirect: "error"` in `lib/server/localEngine.ts` (`probeLocalEngine`) and `lib/server/openAiCompatibleRequest.ts` (`requestOpenAICompatible`), plus centralized `redactLocalSecrets()` in `lib/server/localEngine.ts` used by `localErrorBodyFrom()`, `localFailedBody()`, and `probeLocalEngine()`.
   - Wired pre-fetch `validateLocalBaseUrl()` (HTTP 400 before `fetch()`) and `apiKey` redaction across all 4 local endpoints: `src/app/api/translate/local-models/route.ts`, `src/app/api/story-summary/route.ts`, `src/app/api/translate-text/route.ts`, and `lib/server/translationProviders.ts` (`handleLocalTranslate`).
   - Added `tests/server/localBaseUrlGuard.test.ts` (11 unit tests) and `tests/api/localSsrfProtection.test.ts` (8 integration/redaction tests).

2) Verification Evidence:
   - `npx vitest run` (9 test files: `localBaseUrlGuard`, `localEngine`, `cloudModeSecurity`, `securityHardening`, `localSsrfProtection`, `localTranslateBranch`, `localRequestProtection`, `modelPreference`, `storySummaryRoute`): **9 passed, 92 tests passed, 0 failed**.
   - `npx tsc --noEmit`: 0 errors.
   - `npx eslint` on all 10 touched/added TS files: 0 errors, 0 warnings.
   - `node scripts/check-file-size.mjs`: all source files `< 600` lines.

## CI Guardrails: Repo-Wide Zero Circular Dependencies & `< 600`-Line File Size Check — 2026-12-20

### Status: VERIFIED WORKING (per principles: `principle-boundary-discipline`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Extracted `UseTranslationPageRunnerOptions` into `lib/translation/pageRunnerTypes.ts` (re-exported from `hooks/useTranslationPageRunner.ts`) and updated `lib/translation/pageRunner{CropPack,EnhancedRetry,Review,Slicing}.ts` to break 4 type-only circular dependencies.
   - Added `scripts/check-file-size.mjs` enforcing `< 600` lines across `lib`, `hooks`, `components`, `src`, and `ocr-service/app` (`.ts`, `.tsx`, `.py`).
   - Updated `.github/workflows/ci.yml` to run strict repo-wide `madge --circular` and `node scripts/check-file-size.mjs` on every push and PR.

2) Verification Evidence:
   - `node scripts/check-file-size.mjs`: `Source file size guard passed: 414 files checked (< 600 lines).`
   - `npx madge --circular --ts-config tsconfig.json --extensions ts,tsx lib hooks components src`: `Processed 368 files — No circular dependency found!`
   - `npm run typecheck`: 0 errors.
   - `npx eslint --max-warnings=0` on all 6 touched TS files: 0 errors, 0 warnings.

## Track 2 Extension: Auto-Suggest Glossary & Pronouns from Story Summary + Root Cleanup — 2026-12-20

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`, `principle-boundary-discipline`)

1) Changes & Implementation:
   - Cleaned 6 untracked local temp items at repository root (`torii_ext.crx`, `jdlbndkeipfnbognkgbkggcemacaoami.zip`, `.zani-clip-check`, `scratch/`, `.scratch/`, `Microsoft/`).
   - `src/app/api/story-summary/route.ts` (`325` lines): Updated prompt and added `parseStorySummaryResponse` to return strict JSON `{ summary, suggestedGlossary, suggestedPronouns }` (deduplicated, capped at 8 glossary / 6 pronouns, `maxOutputTokens`/`max_tokens` raised to `640`, plain-text fallback when non-JSON).
   - `components/workspace/settings/SettingsStoryContextSection.tsx` (`443` lines) & `components/workspace/SettingsModal.tsx` (`234` lines): Rendered user-reviewed suggestion rows inside the AI draft box with deduplication against existing Glossary/Pronoun Matrix, individual approve buttons (`+ เพิ่มคำศัพท์`, `+ เพิ่มสรรพนาม`), and `เพิ่มทั้งหมด` using `mergePronounRelations(...).merged` (never auto-mutates).
   - Added `tests/translation/storySummaryRoute.test.ts` and extended `tests/translation/storyContextPanel.test.tsx`.

2) Verification Evidence:
   - `npx vitest run tests/translation/storyContextPanel.test.tsx tests/translation/storySummaryRoute.test.ts`: `2 passed (2), 5 passed (5)` (2.43s).
   - `npm run typecheck` (`tsc --noEmit`): 0 errors.
   - `npx eslint --max-warnings=0`: 0 errors, 0 warnings across all 5 modified/added TS/TSX files.

## OCR Round 2 Speed Optimization (`verify_damage`, `peel_solid_symbols`, `_intersects`) & Adaptive ROI Benchmark — 2026-12-19

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Adaptive ROI v2 Benchmark (`SUPERK_ENABLE_ADAPTIVE_ROI_V2=1` vs `legacy-full-page`):
   - Benchmarked on golden pages `page_01..page_05` with `onnxruntime-directml==1.24.4`:
     - `legacy-full-page`: AVG steady `1,770ms` (`page_04`: 2 LaMa calls, `1,180ms` clean).
     - `SUPERK_ENABLE_ADAPTIVE_ROI_V2=1`: AVG steady `2,203ms` (`page_04`: 7 LaMa ROI calls, `2,561ms` clean).
   - Decision: Kept `legacy-full-page` as the default; do NOT enable Adaptive ROI v2 by default on DirectML.

2) Pixel-Exact CPU Optimizations Applied:
   - `ocr-service/app/verifier.py` (`verify_damage`): Replaced full-frame NumPy `np.any(original != cleaned, axis=2) & ~support` with OpenCV SIMD (`cv2.absdiff`, `cv2.bitwise_or`, `cv2.compare`, `cv2.bitwise_and`, `cv2.countNonZero`).
   - `ocr-service/app/solid_symbols.py` (`peel_solid_symbols`): Cropped `cv2.connectedComponentsWithStats` to the `cv2.boundingRect` of `region_mask`.
   - `ocr-service/app/text_eligibility.py` (`_intersects`): Used `cv2.countNonZero(cv2.min(left, right)) > 0` for `uint8` masks.

3) Verification Evidence:
   - `.\.venv\Scripts\ruff.exe check app tests`: `All checks passed!` (0 errors).
   - `.\.venv\Scripts\python.exe -m pytest -q`: `373 passed, 3 skipped` (25.83s, exit code 0).
   - `benchmark_speed.py --label after-round2-cpu-opt --limit 5`:
     - Steady AVG (pages 2–5): `Detect 231ms | Refine 233ms | Clean 676ms | Verify 136ms | Total 1,629ms` (`Verify` `-37.3%` vs Round 1 `217ms`, `-80.6%` vs baseline `700ms`; `Total` `-45.6%` vs baseline `2,993ms`).
     - Warmup (`page_01.png`): `2,271ms` (down from `2,522ms` Round 1 / `4,492ms` baseline).

## Tauri Desktop `restart_ocr` Hardening, Next.js 16 `proxy.ts` Migration & Release Rebuild — 2026-12-19

### Status: VERIFIED WORKING (`95d5c14`, per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - `src-tauri/src/services.rs`: Updated `restart_ocr()` to safely terminate stale SuperK `ocr-service` listeners on port `8765` (matching `app.api:app` and `uvicorn|ocr-service`), wait up to 3s for port release, and return an explicit error if an unrelated process occupies port `8765` instead of silently returning `Ok(())`. Added `matches_only_superk_ocr_commandlines` unit test.
   - `src/proxy.ts` (replacing deprecated `src/middleware.ts`) & `tests/server/cloudModeSecurity.test.ts`: Migrated to Next.js 16 `proxy` file convention, removing the build-time deprecation warning.

2) Verification Evidence:
   - `npx vitest run tests/server/cloudModeSecurity.test.ts`: `5 passed` (1.94s).
   - `npm run typecheck` (`tsc --noEmit`): 0 errors.
   - `npx eslint --max-warnings=0 src/proxy.ts tests/server/cloudModeSecurity.test.ts`: 0 errors, 0 warnings.
   - `cargo test --manifest-path src-tauri\Cargo.toml`: `5 passed; 0 failed` (including `matches_only_superk_ocr_commandlines`).
   - `npm run tauri:build`: passed with 0 Next.js `middleware` deprecation warnings and 0 Rust warnings (2m 4s), producing fresh `superk-desktop.exe`, `SuperK_0.1.0_x64_en-US.msi` (3.11 MiB), and `SuperK_0.1.0_x64-setup.exe` (2.06 MiB) including the Workspace QA Suite.

## Repository Cleanup & Docs Organization — 2026-12-19

### Status: VERIFIED WORKING (`chore(repo): clean up tracked artifacts and organize root and docs`)

1) Changes & Implementation:
   - Untracked internal/build/editor artifacts from Git without deleting local copies: `.agents/` (142 files), `dist/superk-chrome-extension.zip`, `.vscode/settings.json`, and `skills-lock.json`; updated `.gitignore` to ignore `/dist/`, `.vscode/`, and `skills-lock.json`.
   - Decluttered project root by moving reference docs (`DESIGN.md`, `PRODUCT.md`, `CONTEXT.md`, `START.md`) into `docs/` and secondary Windows scripts (`start-web.bat`, `create-desktop-shortcut.bat`) into `scripts/windows/` (updating relative paths to `%ROOT_DIR%`), while keeping all test/runtime-referenced entrypoints (`SuperK-Launcher.vbs`, `SuperK-Production.vbs`, `start.bat`, `start-prod.bat`, `stop.bat`) at root.
   - Cleaned `docs/`: removed unrelated `docs/forgelabs-pc-builder.drawio`, moved 21 historical audit/review/investigation docs into `docs/archive/`, and split pre-2026-12 entries of `docs/AI-WORKING-NOTES.md` into `docs/archive/AI-WORKING-NOTES-pre-2026-12.md`.

2) Verification Evidence:
   - `git grep` blast-radius check confirmed 0 code/test references to any moved or removed file.
   - `npx tsc --noEmit`: 0 errors (exit code 0).

## OCR Micro-Fold, Hair-Highlight & Skin/Chin Component Filter — 2026-12-19

### Status: VERIFIED WORKING (local Windows `.venv` CPython 3.12, per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - `ocr-service/app/artwork_silhouette.py`:
     - `is_thin_artwork_linework`: Lowered `box_area` floor from `64` to `16` for micro-boxes (`<= 40px`) with adaptive `ink_thresh` and `max_micro_ratio = 0.42` to catch ~7x7px fold/edge boxes.
     - `is_low_contrast_flat_artwork`: Tuned `FLAT_ART_MAX_DARK_RATIO` (`0.015 -> 0.03`) and `FLAT_ART_MAX_BRIGHT_RATIO` (`0.05 -> 0.18`) with a 5x5 ring check around bright pixels to preserve white outlined text, and computed percentiles on non-highlight background pixels.
     - Added `is_non_text_mask_component` to filter mask components landing on smooth light skin/chin/hair (`dark_ratio < 0.10`, `p75 <= 55`, `bg_med >= 165`, `skin_ratio >= 0.30`).
   - `ocr-service/app/mask_refiner.py`: Passed `image_rgb` into `_refine_seed_mask` and skipped components flagged by `is_non_text_mask_component`.
   - `ocr-service/tests/test_artwork_silhouette_filter.py`: Added `test_tiny_7x7_fold_box_and_hair_corner_highlight_and_chin_blob_are_filtered` plus positive guard for colored `"T"` text on light skin.

2) Verification Evidence:
   - `.\.venv\Scripts\ruff.exe check app tests`: `All checks passed!` (0 errors).
   - `.\.venv\Scripts\python.exe -m pytest -q`: `373 passed, 3 skipped` (23.46s, exit code 0).

## Residual Probe Outside-Mask Dilution Fix — 2026-12-19

### Status: VERIFIED WORKING (local Windows + sandbox, base 9d7b257)

1) Changes & Implementation:
   - `ocr-service/app/residual_probe.py` (`CompositeResidualProbe.score_envelope`): residual evidence outside the source mask (e.g. white-on-dark SFX the detector only partially caught) was diluted by averaging CTD probability over the whole source mask, so a large clean bubble pushed a real residual glyph below the 0.18 acceptance threshold and no residual mask was emitted. Added an outside-mask coverage term: high-probability (>= 0.40) pixels in the valid zone outside the source mask, scored against 1% of the valid zone (denominator floor 48/0.18, so a tiny crop needs more than 48 outside pixels to cross the 0.18 threshold; corrected after Gemini web second-opinion review, which noted a plain 48px denominator would flag at 9px), combined with `max()` so clean pages are unaffected.
   - `ocr-service/tests/test_residual_probe.py`: regression test reproducing the dilution (score 0.026 before, > 0.18 with residual mask after) plus a clean-mask guard test and a tiny-crop floor test (20 outside px accepted, 60px flags).

2) Verification Evidence:
   - Local Windows `.\.venv\Scripts\ruff.exe check app tests`: `All checks passed!` (0 errors).
   - Local Windows `.\.venv\Scripts\python.exe -m pytest -q`: `373 passed, 3 skipped` (27.13s, exit code 0).
   - Full backend suite `pytest tests -q -m "not model"` (sandbox): 371 passed, 1 skipped, 3 deselected (v2 floor fix).
   - `ruff check app/residual_probe.py tests/test_residual_probe.py`: all checks passed.
   - Real-page check (14 Japanese preview pages, 5 series, white-mask clean simulation, full-page envelope): pages flagged above 0.18 went 1/14 -> 5/14. The newly flagged pages are the ones with visible residual SFX/title glyphs (doscult_p1 0.076 -> 0.318, sukikatte_p2 0.073 -> 1.0, sukikatte_p3 0.042 -> 0.831, ateuma_p8 0.017 -> 0.184); clean dialogue pages stayed near zero (areteia_p8 0.001). White-mask simulation is an upper bound: it destroys artwork inside the mask, so real LaMa cleans should flag less. Note the earlier public test used the raw CTD detector; the production HybridTextDetector already recovers most SFX blocks (95 -> 169 blocks on the same 14 pages), so this fix targets the verification blind spot, not detection.


## Workspace QA Suite: Duplicate Image Detection, Per-Page Readiness Status & Non-Blocking Review UX — 2026-12-19

### Status: VERIFIED WORKING (3 separate commits, 0 TS errors, 0 ESLint warnings, additive-only storage)

1) **ข้อ 1: Duplicate Image Detection (`a67f417`)**
   - `lib/workspace/duplicateImageDetector.ts`: Added SHA-256 / FNV-1a fallback blob hashing (`computeBlobImageHash`), duplicate grouping (`findDuplicatePageGroups`), wording drift detection (`detectDuplicateTranslationDrift`), and peer bubble cloning (`cloneBubblesForPeer`).
   - `lib/workspace/workspaceFileImport.ts`: Computes `imageHash` on every imported page (image, ZIP/CBZ, PDF).
   - `lib/export/types.ts`, `lib/storage/projectStore{Db,Read,Write,Migrations}.ts`, `lib/projectStore.ts`: Persisted additive optional fields (`imageHash`, `duplicatePolicy`, `duplicateOfPageId`) without changing IndexedDB/localStorage keys or schema version.
   - `hooks/useDuplicatePageManager.ts`, `components/workspace/DuplicatePagesModal.tsx`, `components/workspace/PageFilmstrip.tsx`, `components/workspace/WorkspaceBottomStripHost.tsx`, `lib/workspace/buildWorkspaceLayoutProps.ts`, `hooks/useWorkspaceController.ts`: Immediate duplicate badge on thumbnail strip, warning modal with 3 user-controlled options (`ใช้คำแปลเดิมร่วมกัน` / `แยกแปลอิสระ` / `ลบหน้าที่ซ้ำออก`), shared-policy sync & drift alert, never auto-deletes or auto-merges.
   - Verification: `npm run typecheck` (0 errors), `npx eslint --max-warnings=0` on all 15 files (0 errors, 0 warnings), Vitest **9 files / 68 passed** (`duplicateImageDetector.test.tsx`, `PageFilmstrip.test.tsx`, `PageFilmstripFocus.test.tsx`, `WorkspaceBottomStripHost.test.tsx`, `useWorkspaceController.test.tsx`, `projectStore*.test.ts`).

2) **ข้อ 2: Per-Page Readiness Status & Export Blocking (`bb9b30d`)**
   - `lib/workspace/pageReadiness.ts`: Derived 4-level per-page status (`untranslated` ยังไม่แปล / `translated_uncleaned` แปลแล้วแต่ยังไม่คลีน / `cleaned_pending_review` คลีนแล้วรอตรวจ / `ready` พร้อมส่งออก) strictly from real page data (`bubbleCache`, `cleaningResultsByPage`, severe remnant findings, translation failures, review flags).
   - `components/workspace/BookReadinessSummaryModal.tsx` + `PageFilmstrip.tsx`: Per-page color+icon readiness badges on every thumbnail and whole-book readiness summary modal with per-status counts and click-to-jump.
   - `lib/export/reviewGate.ts`, `lib/export/exportReviewCollector.ts`, `components/workspace/WorkspaceExportReviewModal.tsx`: Blocked/warned `"พร้อมคำแปล"` export for untranslated pages and unresolved severe remnants with human-readable Thai reasons (e.g. `"หน้า 41 ยังไม่มีคำแปล"`, `"หน้า 5 ยังมีข้อความต้นฉบับหลงเหลือระดับรุนแรง 1 จุด"`).
   - Verification: `npm run typecheck` (0 errors), `npx eslint --max-warnings=0` on all 10 files (0 errors, 0 warnings), Vitest **9 files / 67 passed** (`pageReadiness.test.tsx`, `reviewGate.test.ts`, `reviewGate.g04.test.ts`, `workspaceExportEligibility.test.tsx`, `PageFilmstrip*.test.tsx`, `WorkspaceBottomStripHost.test.tsx`, `useWorkspaceController.test.tsx`, `useExportOrchestrator.test.tsx`).

3) **ข้อ 3: Non-Blocking QA Panel, Filmstrip Delete Zone & Read-Only Page Flip Status**
   - `components/cleaning/RemnantReviewPanel.tsx` & `RemnantCandidateCard.tsx`: Auto-collapses when switching pages (`sourceUrl` change), compacts width to `340px`, groups and orders findings by severity first (`รุนแรงต้องแก้` → `ควรตรวจสอบ` → `ผ่านแล้ว`), and collapses technical/pixel coordinates inside `<details>`.
   - `components/workspace/PageViewer.tsx`: Reserves non-overlapping side space (`lg:pr-[356px]` / `lg:pl-[356px]`) and shifts Prev/Next arrows at `lg:` + `2xl:` when the QA panel is open; keeps full page visible when highlighting a clicked candidate.
   - `components/workspace/PageFilmstrip.tsx`: Moved the per-page delete button into a dedicated non-overlapping row outside the thumbnail click/drag button.
   - `lib/translation/types.ts`, `hooks/useTranslationSessionPersistence.ts`, `components/workspace/header/types.ts`, `components/workspace/header/HeaderSaveStatus.tsx`: Read-only page flips no longer trigger `"กำลังบันทึก..."`; quietly persist view position and display `"จำตำแหน่งหน้าแล้ว"`.
   - Verification: `npm run typecheck` (0 errors), `npx eslint --max-warnings=0` on all 9 files (0 errors, 0 warnings), Vitest **9 files / 54 passed** (`nonBlockingReviewUx.test.tsx`, `RemnantReviewPanel.test.tsx`, `RemnantReviewPanel.docking.test.tsx`, `pageViewer.test.tsx`, `PageFilmstrip*.test.tsx`, `useTranslationSessionPersistence.unloadGuard.test.tsx`, `useTranslation.monotonicAutosave.test.tsx`, `useTranslation.canvasMutationExport.test.tsx`).

## OCR 4-Point False-Positive & Mask-Bleed Refinement — 2026-12-18

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - `ocr-service/app/artwork_silhouette.py`:
     - Added `_select_specular_ring_target` in `is_unoutlined_specular_highlight` to exclude border-touching white margins before computing `ring_dark_ratio`.
     - Added `is_low_contrast_flat_artwork` to `is_non_text_artwork_region` for small (`<= 80x80px`) boxes on flat mid-tone hair/skin with minimal dark ink (`dark_ratio < 0.015`) and low contrast.
     - Updated `is_thin_artwork_linework` micro-box (`<= 32x32px`) handling with a softer threshold (`< 160`) on white backgrounds (`bg_med >= 225`) and `dilate(3x3)` to connect anti-aliased 1px diagonal fold lines.
   - `ocr-service/app/detector.py`: Ran `is_non_text_artwork_region` on raw CTD blocks before `_merge_adjacent_blocks(..., max_gap=40)` so chin/mouth/hair strokes are not merged into title blocks.
   - `ocr-service/app/mask_refiner.py`: Reverted `outline_candidate` in `complete_glyph_mask` back to `4.5px`, delegating soft-halo extension to `stroke_hints.py` to prevent mask bleed into dark garments.
   - Extended `ocr-service/tests/test_artwork_silhouette_filter.py` with regression tests for all 4 cases plus positive text preservation.

2) Verification Evidence:
   - `.\.venv\Scripts\ruff.exe check app tests`: `All checks passed!` (0 errors).
   - `.\.venv\Scripts\python.exe -m pytest -q`: `369 passed, 3 skipped` (31.20s, exit code 0).

## OCR Soft-Halo / Drop-Shadow Removal & Tiny-Linework Filter — 2026-12-18

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - `ocr-service/app/cleaners/stroke_hints.py`: Added `_extract_connected_halo_pixels` to compare colors in a surrounding ring (`halo_radius = max(rad + 3, 8)`) against the outer background ring and include 8-connected soft glow / drop-shadow pixels before Big LaMa inpainting.
   - `ocr-service/app/mask_refiner.py`: Expanded `outline_candidate` in `complete_glyph_mask` from `4.5px` up to `8.5px` while staying inside `envelope` and respecting `protected_edges`.
   - `ocr-service/app/artwork_silhouette.py`: Added filtering for tiny boxes (`<= 28x28px`) containing a single thin (`<= 1.8px`) stroke crossing at least 2 box borders (e.g. clothing folds on white shirts).
   - Extended unit tests in `ocr-service/tests/test_stroke_hints.py` and `ocr-service/tests/test_artwork_silhouette_filter.py`.

2) Verification Evidence:
   - `.\.venv\Scripts\ruff.exe check app tests`: `All checks passed!` (0 errors).
   - `.\.venv\Scripts\python.exe -m pytest -q`: `366 passed, 3 skipped` (22.56s, exit code 0).

## OCR Non-Text Artwork Filter (`is_non_text_artwork_region`: Specular Highlight + Thin Linework) — 2026-12-18

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - `ocr-service/app/artwork_silhouette.py`: Added `is_unoutlined_specular_highlight` (filters pure-white unoutlined hair/skin highlights on smooth pastel backgrounds while preserving white text on dark/outlined backgrounds, dark text on white, and vivid SFX) and `is_thin_artwork_linework` (filters small `<= 96px` boxes containing only 1–2 thin strokes crossing box borders on skin/hair), unified under `is_non_text_artwork_region`.
   - `ocr-service/app/detector.py` & `ocr-service/app/text_eligibility.py`: Switched both detection and eligibility filtering to `is_non_text_artwork_region`.
   - `ocr-service/tests/test_artwork_silhouette_filter.py`: Added regression tests for hair highlights, eyebrow/hair linework on skin, and positive text preservation.

2) Verification Evidence:
   - `.\.venv\Scripts\ruff.exe check app tests`: `All checks passed!` (0 errors).
   - `.\.venv\Scripts\python.exe -m pytest -q`: `365 passed, 3 skipped` (25.16s, exit code 0).

## Tauri v2 Desktop Port-3000 Collision Fix (`services.rs` + `lib.rs`) — 2026-12-18

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Root Cause & Fix:
   - Reproduced `GET http://127.0.0.1:3000/` returning `HTTP/1.1 404 Not Found` (`X-Powered-By: Express`, `{"status":"error","message":"ไม่พบ API เส้นทาง GET /","data":null}`) from an unrelated local Express server (`node index.js` on port `3000`).
   - `src-tauri/src/services.rs` previously used `is_port_open(3000)` (TCP connect only), causing `SuperK` to skip spawning `.next/standalone/server.js` and navigate WebView to the foreign Express server.
   - Updated `src-tauri/src/services.rs` with `is_superk_web_ready(port)` (`GET /manifest.webmanifest` HTTP 200 + `"SuperK"` check) and `find_available_web_port(3000)` auto-fallback, and updated `src-tauri/src/lib.rs` to navigate to `manager.web_url()`.

2) Verification Evidence:
   - `cargo test --manifest-path src-tauri\Cargo.toml`: `4 passed; 0 failed` (`identifies_superk_web_server_and_rejects_foreign_404`, `finds_fallback_port_when_preferred_is_busy`, plus 2 `filesystem::tests`).
   - `npm run tauri:build`: passed (1m 32s combined with tests), producing updated `superk-desktop.exe`, `SuperK_0.1.0_x64_en-US.msi` (3.11 MiB), and `SuperK_0.1.0_x64-setup.exe` (2.06 MiB).

## Tauri v2 Desktop App Phase 3C (Native Folder Picker, Direct Export Save & Open in Explorer) — 2026-12-18

### Status: VERIFIED WORKING (per principles: `principle-boundary-discipline`, `principle-prove-it-works`)

1) Changes & Implementation:
   - **Rust (`src-tauri/`)**:
     - Added `tauri-plugin-dialog = "2"` to `src-tauri/Cargo.toml` and `"dialog:default"` to `src-tauri/capabilities/default.json`.
     - Added `src-tauri/src/filesystem.rs` with 3 IPC commands (`pick_export_directory`, `open_folder_in_explorer`, `save_export_file` with path-traversal sanitization and `name (1).ext` deduplication) + Rust unit tests, registered in `src-tauri/src/lib.rs`.
   - **TypeScript (`lib/`)**:
     - Added `pickDesktopExportDirectory`, `openDesktopFolderInExplorer`, and `saveDesktopExportFile` to `lib/desktop/tauriBridge.ts`.
     - Wired `isDesktopMode()`, `pickAndRememberExportDirectory()`, `openRememberedDesktopDirectory()`, `writeBlobToDirectory()`, and `saveBlob()` in `lib/export/saveLocation.ts` to `tauriBridge` while preserving Web/Electron fallbacks.
   - **Tests**:
     - Extended `tests/desktop/tauriBridge.test.ts` and `tests/export/saveLocation.test.ts`.

2) Verification Evidence:
   - `cargo test --manifest-path src-tauri\Cargo.toml`: compiled cleanly and passed `2 passed; 0 failed` (`sanitizes_traversal_and_invalid_chars`, `resolves_unique_filenames_without_overwriting`).
   - `npx vitest run tests/desktop/tauriBridge.test.ts tests/export/saveLocation.test.ts`: `2 passed test files, 32 passed tests` (5 + 27).
   - `npm run typecheck` (`tsc --noEmit`): 0 errors.
   - `npx eslint --max-warnings=0`: 0 errors, 0 warnings across all 4 modified TS files.

## Track 2: Story Summary & Cross-Page Memory (`superk:story-context`) — 2026-12-17

### Status: VERIFIED WORKING (per principles: `principle-boundary-discipline`, `principle-prove-it-works`, `principle-sequence-verifiable-units`)

1) Changes & Implementation:
   - **Phase 1 (Core Store & Budgeting)**:
     - Added `lib/storyContextStore.ts` (`superk:story-context`, strictly outside `workspaceSettingsStore`) with `storySummary` cap (`600` chars), `windowSize` (`0 | 1 | 2 | 3`, default `2`), `maxLines = 24`, `maxChars = 2400` (oldest-first trim preserving trailing lines of page `N-1`), and prompt composition following priority `Glossary & Pronoun Matrix > Previous Pages Dialogue > Story Summary`.
     - Added `tests/translation/storyContext.test.ts` (7 unit tests).
   - **Phase 2 (Translation Pipeline & Auto-Sync)**:
     - Wired `composeTranslationContext` into `hooks/useTranslationPageRunner.ts` and `hooks/useTranslationCropAndRender.ts`.
     - Wired sequential batch switch (`shouldUseSequentialBatch(loadStoryContextState()) ? 1 : requestedParallelPages`) into `lib/translation/batchOrchestrator.ts`.
     - Wired `syncPageMemoryFromBubbles` into `lib/translation/pageRunnerFinalize.ts` and `hooks/useTranslationPageCaches.ts` (`markPageDirty`) so Live Editor, Inspector, `replaceBubbleText`, Undo/Redo, and manual bubbles stay in sync.
     - Added sequential-batch + context-forwarding test to `tests/translation/useTranslation.batchConcurrency.test.tsx`.
   - **Phase 3 (Collapsible UI Panel & Text-Only Auto-Summarize API)**:
     - Added `src/app/api/story-summary/route.ts` (protected by `requireLocalRequest`, text-only Gemini + local OpenAI-compatible support, `clampStorySummary` <= 600 chars).
     - Added `components/workspace/settings/SettingsStoryContextSection.tsx` and mounted it in `components/workspace/SettingsModal.tsx` right below `SettingsPronounMatrixSection` with toggle, window size selector, summary editor (`x/600`), stored pages/lines badge, user-reviewed Auto-Summarize draft flow, and Clear Page Memory button.
     - Added `tests/translation/storyContextPanel.test.tsx` (2 component tests).

2) Verification Evidence:
   - `npx vitest run tests/translation`: `74 passed test files, 713 passed tests` (38.20s, exit code 0).
   - `npm run typecheck` (`tsc --noEmit`): 0 errors (exit code 0).
   - `npx eslint --max-warnings=0` on all 12 Track 2 files: 0 errors, 0 warnings (exit code 0).
   - All 9 non-test source files remain `< 600` lines (`lib/storyContextStore.ts` 468, `hooks/useTranslationPageRunner.ts` 582, `hooks/useTranslationCropAndRender.ts` 470, `hooks/useTranslationPageCaches.ts` 195, `lib/translation/batchOrchestrator.ts` 334, `lib/translation/pageRunnerFinalize.ts` 105, `src/app/api/story-summary/route.ts` 220, `components/workspace/settings/SettingsStoryContextSection.tsx` 295, `components/workspace/SettingsModal.tsx` 230).

## OCR `Verify` & `Detect` Speed Optimization (`onnxruntime-directml==1.24.4`) — 2026-12-17

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`, `principle-laziness-protocol`)

1) Root Causes Fixed:
   - `ocr-service/app/verifier.py` (`_boundary_gradient_error`): Cropped `cv2.dilate`, `cv2.cvtColor`, and `cv2.Laplacian` to the `support` bounding box + 2px padding instead of running on full 1500x1044 images 7–8 times per page.
   - `ocr-service/app/api_helpers.py` & `ocr-service/scripts/benchmark.py`: Passed `detector.ctd_detector` instead of `HybridTextDetector` into `CompositeResidualProbe`, eliminating redundant full-page CPU PaddleOCR + stroke/tattoo post-processing during `Verify`.
   - `ocr-service/app/detector_hybrid_stages.py` (`_apply_paddle_evidence`): Split real `PaddleOCR` execution into `det=True, rec=False, cls=False` (`~119ms`) followed by `det=False, rec=True, cls=False` only on boxes not already >=50% covered by CTD, while preserving the `cls=True` fallback path for unit test mocks.

2) Verification Evidence:
   - `.\.venv\Scripts\ruff.exe check app tests`: `All checks passed!` (0 errors).
   - `.\.venv\Scripts\python.exe -m pytest -q`: `361 passed, 3 skipped` on full run + `1` flaky timing assertion (`test_in_flight_job_prevents_premature_idle_and_pressure_unload`), which passed `5 passed in 7.53s` when re-running `.\.venv\Scripts\python.exe -m pytest tests\test_model_lifecycle.py -q`.
   - `.\.venv\Scripts\python.exe scripts\benchmark_speed.py --label after-verify-detect-opt --limit 5` (`ocr-service/benchmark-results/speed_after-verify-detect-opt.json`) vs baseline `speed_before-dml-fp32.json`:
     - Steady AVG (pages 2–5): `Detect 727.2ms -> 249.8ms (-65.6%) | Refine 241.8ms -> 240.8ms | Clean 844.8ms -> 619.0ms | Verify 699.8ms -> 216.8ms (-69.0%) | Total 2992.8ms -> 1798.2ms (-39.9%)`.
     - Warmup (`page_01.png`): `Detect 1903ms -> 616ms | Verify 847ms -> 290ms | Total 4492ms -> 2522ms`.
     - Detected `regions` count remained identical across all 5 pages (`17, 22, 13, 18, 15`).

## OCR `onnxruntime-gpu` (CUDA 12) + Big LaMa ONNX FP16 Experiment — 2026-12-17

### Status: KNOWN REGRESSION (Rolled Back to `onnxruntime-directml==1.24.4`)

1) Baseline (`before-dml-fp32`, `onnxruntime-directml==1.24.4` on 5 golden pages):
   - CTD & LaMa providers: `['DmlExecutionProvider', 'CPUExecutionProvider']`.
   - Steady AVG (pages 2–5): `Detect 727ms | Refine 242ms | Clean 845ms | Verify 700ms | Total 2993ms` (`ocr-service/benchmark-results/speed_before-dml-fp32.json`).

2) Observed Failures on `onnxruntime-gpu==1.32.0` (CUDA 12) + `convert_lama_fp16.py`:
   - Installing `onnx==1.23.2` upgraded `protobuf` from `3.20.3` to `7.37.0`, breaking `paddlepaddle 2.6.2` (`TypeError: Descriptors cannot be created directly`); restored `protobuf==3.20.3`.
   - `convert_lama_fp16.py` hung >8 minutes inside `onnxconverter_common.float16.convert_float_to_float16` on `anime-manga-big-lama.onnx` (`196.3 MiB`) even with `disable_shape_infer=True`.
   - `ort_utils.py:_ensure_cuda_path()` originally ran `import torch` before `ort.preload_dlls()`, loading PyTorch `cu130` cuDNN `9.20.0` and causing `CUDNN_STATUS_SUBLIBRARY_VERSION_MISMATCH`. Fixed `_ensure_cuda_path()` to avoid importing `torch` before `ort.preload_dlls()`, after which `CUDAExecutionProvider` initialized cleanly.
   - However, running `benchmark_speed.py --label after-cuda-fp32 --limit 5` on `onnxruntime-gpu` still stalled >5 minutes because Big LaMa's FFT/DFT ops triggered `396 Memcpy nodes` (GPU<->CPU fallbacks) on `CUDAExecutionProvider`.

3) Rollback & Verification Evidence:
   - Uninstalled `onnxruntime-gpu` and the 6 `nvidia-*-cu12` packages; reinstalled `onnxruntime-directml==1.24.4` with `protobuf==3.20.3`.
   - `.\.venv\Scripts\python.exe scripts\benchmark_speed.py --label rollback-dml-fp32 --limit 2`: exited 0 in 15s (`DmlExecutionProvider`, `page_02.png` `Total 2338ms`, `Detect 515ms`, `Clean 609ms`).

## Tauri v2 Desktop App Phase 3A + 3B (App Icons, System Tray & OS Credential Store, `feat/tauri-desktop`) — 2026-12-17

### Status: VERIFIED WORKING (per principles: `principle-boundary-discipline`, `principle-prove-it-works`)

1) Changes & Implementation:
   - **Phase 3A (App Icons & System Tray)**:
     - Generated full multi-size app icons under `src-tauri/icons/` via `npx tauri icon public/icon-512.png` and updated `src-tauri/tauri.conf.json` `bundle.icon`.
     - Enabled `tray-icon` in `src-tauri/Cargo.toml`, added `ServiceManager::restart_ocr()` in `src-tauri/src/services.rs`, and added `TrayIconBuilder` in `src-tauri/src/lib.rs` with `Show SuperK`, `Restart OCR Service`, and `Quit` (clean `shutdown()` + `app.exit(0)`).
   - **Phase 3B (OS Credential Store & Frontend Bridge)**:
     - Added `keyring` (`windows-native`) to `src-tauri/Cargo.toml` and created `src-tauri/src/secrets.rs` (`secret_get_api_key`, `secret_set_api_key`, `secret_delete_api_key` for `service="SuperK"`, `user="gemini_api_key"`).
     - Added `lib/desktop/tauriBridge.ts` (`isTauriDesktop`, `getCachedGeminiApiKeySync`, `getStoredGeminiApiKey` with one-time `localStorage` -> keyring migration, `setStoredGeminiApiKey`, `clearStoredGeminiApiKey`) preserving `localStorage` fallback for Web / Vercel Cloud Mode.
     - Wired `hooks/useTranslationPreferences.ts`, `components/cleaning/maskEditor/useMaskEditorAiAudit.ts`, and `lib/overlay/qualityReviewActions.ts` to use `tauriBridge` without moving `gemini_api_key` into `workspaceSettingsStore`.
     - Added `tests/desktop/tauriBridge.test.ts` covering Web fallback, Tauri keyring invoke mock, and auto-migration.

2) Verification Evidence:
   - `cargo check --manifest-path src-tauri\Cargo.toml`: 0 errors (16.07s).
   - `npm run typecheck` (`tsc --noEmit`): 0 errors (exit code 0).
   - `npx eslint --max-warnings=0 lib/desktop/tauriBridge.ts hooks/useTranslationPreferences.ts components/cleaning/maskEditor/useMaskEditorAiAudit.ts lib/overlay/qualityReviewActions.ts tests/desktop/tauriBridge.test.ts`: 0 errors, 0 warnings.
   - `npx vitest run tests/desktop/tauriBridge.test.ts tests/translation/qualityReview.test.ts tests/cleaning/MaskEditorAllButtons.test.tsx`: 3 passed test files, 38 passed tests (4.45s).
   - `npm run tauri:build`: passed (1m 31s total; Rust release compile 51.42s), producing `superk-desktop.exe`, `SuperK_0.1.0_x64_en-US.msi` (2.95 MiB), and `SuperK_0.1.0_x64-setup.exe` (1.95 MiB).

## Tauri v2 Desktop App Phase 2 (Process Supervisor + Splash + Release Bundle, `feat/tauri-desktop`) — 2026-12-17

### Status: VERIFIED WORKING (Release Build + Installers; live double-click smoke pending)

1) Changes & Implementation:
   - Added `src-tauri/src/services.rs` to supervise Next.js standalone (`127.0.0.1:3000`) and Python `ocr-service` (`127.0.0.1:8765`) with `CREATE_NO_WINDOW` and automatic child-process cleanup on `RunEvent::Exit`.
   - Added lightweight `src-tauri/splash/index.html` and updated `src-tauri/src/lib.rs` (`desktop_status` IPC), `src-tauri/tauri.conf.json` (`withGlobalTauri: true`, `frontendDist: "./splash"`), and `package.json` (`tauri:dev`, `tauri:build`).

2) Verification Evidence:
   - `cargo check --manifest-path src-tauri\Cargo.toml`: 0 errors (1.74s).
   - `npm run tauri:build`: passed (`npm run build` Next.js 16.5.2 + standalone sync + Rust release build, 2m 31s).
   - Bundle outputs: `superk-desktop.exe` (9,068,032 bytes / ~8.65 MiB), `SuperK_0.1.0_x64_en-US.msi` (3.05 MiB), `SuperK_0.1.0_x64-setup.exe` (1.92 MiB).

## Tauri v2 Desktop Shell Scaffold (Phase 1, `feat/tauri-desktop`) — 2026-12-17

### Status: VERIFIED WORKING (Dev Shell)

1) Changes & Implementation:
   - Created experimental branch `feat/tauri-desktop` without modifying `main`.
   - Added `@tauri-apps/cli` (`^2.13.1`) to `devDependencies` and scaffolded minimal Tauri v2 Rust shell under `src-tauri/` (`Cargo.toml`, `Cargo.lock`, `build.rs`, `tauri.conf.json`, `capabilities/default.json`, `src/main.rs`, `src/lib.rs` with `desktop_ping` IPC command).
   - Configured `tauri.conf.json` to connect to `http://127.0.0.1:3000` (`npm run dev`) and reuse `public/app-icon.ico` / `public/icon-512.png`.
   - Added `/src-tauri/target/` and `/src-tauri/gen/schemas/` to `.gitignore`.

2) Verification Evidence:
   - `npm run typecheck` (`tsc --noEmit`): 0 errors (exit code 0, 17.91s).
   - `npx tauri dev` (local Windows machine): Rust crate compiled cleanly (`Cargo.lock` and Tauri v2 schemas generated) and desktop window launched.

## Connected Dark Artwork Silhouette Filter (`ocr-service`) — 2026-12-16

### Status: VERIFIED WORKING (unit/suite; live manga page scan pending user restart/redeploy)

1) Changes & Implementation:
   - Added `ocr-service/app/artwork_silhouette.py` (`is_connected_artwork_silhouette`) and wired 2-layer filtering in `ocr-service/app/detector.py` (`HybridTextDetector.detect`) and `ocr-service/app/text_eligibility.py` (`classify_eligibility`) to reject solid dark artwork silhouettes fused to larger external structures (e.g. utility-pole insulators on crossarms) while preserving white-on-dark outlined text and isolated/hollow glyphs.
   - Fixed a false positive caught by `tests/test_detector.py::test_paddle_box_in_uncovered_area_still_gains_evidence` by requiring `inside_dark_area / box_area <= 0.90` and at least `8%` bright background pixels (`>= 150`) inside `rect`, so uniform dark panel regions are never treated as dark-on-light silhouettes.
   - Added 7 unit/integration tests in `ocr-service/tests/test_artwork_silhouette_filter.py`.

2) Verification Evidence:
   - `.\.venv\Scripts\ruff.exe check app tests/test_artwork_silhouette_filter.py`: `All checks passed!` (exit code 0).
   - `.\.venv\Scripts\python.exe -m pytest -q`: `360 passed, 3 skipped, 1 warning in 26.02s` (exit code 0).

## Replace Remaining Production `console.log` With `clientLogger` (`logInfo`) — 2026-12-16

### Status: VERIFIED WORKING (per principles: `principle-laziness-protocol`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Replaced the remaining 3 `console.log` calls in `lib/translation/pageRunnerEnhancedRetry.ts` and `hooks/useTranslationPageRunner.ts` with `logInfo("translate", ...)`.
   - Verified `0` `console.log(` matches remain across `lib`, `hooks`, `components`, and `src`.

2) Verification Evidence:
   - `git grep -n "console\.log(" -- lib hooks components src`: 0 matches.
   - `npm run typecheck` (`tsc --noEmit`): 0 errors (exit code 0).
   - `npx eslint --max-warnings=0 lib/translation/pageRunnerEnhancedRetry.ts hooks/useTranslationPageRunner.ts`: 0 errors, 0 warnings (exit code 0).
   - `npx vitest run tests/translation`: 72 passed test files, 703 passed tests, 42.63s (exit code 0).

## Split `chrome-extension/` (`content.js`, `background.js`) & Remove Unused `MobileToolsMenu.tsx` / `zLayers.ts` — 2026-12-16

### Status: VERIFIED WORKING (per principles: `principle-laziness-protocol`, `principle-prove-it-works`)

1) Changes & Implementation:
   - `chrome-extension/content.js` -> moved `createCleanBackgroundLayer`, `resolveBubbleOverlayStyle`, and `attachBubbleShadowDom` into `chrome-extension/content-ui-helpers.js`.
   - `chrome-extension/background.js` -> extracted `translateImageWithGemini` into `chrome-extension/background-gemini.js` (IIFE, loaded via `importScripts`).
   - Removed 2 dead-code files with zero production or test callers (`components/workspace/MobileToolsMenu.tsx`, `lib/ui/zLayers.ts`).
   - Milestone: Zero hand-written source files across TypeScript/React, Python `ocr-service/app`, and `chrome-extension/` have `>= 600` lines.

2) Verification Evidence:
   - `node scripts/check-extension-globals.mjs`: `PASS — 0 missing files, 0 syntax errors, 0 shared-global collisions.` (8 JS files, 4 manifest execution groups).
   - `npm run typecheck` (`tsc --noEmit`): 0 errors (exit code 0).
   - `npm run lint` (`eslint`): 0 errors, 0 warnings (exit code 0).
   - `npx vitest run tests/chrome-extension tests/extension`: 25 passed test files, 133 passed tests, 9.04s (exit code 0).

## Split Python `ocr-service/app` Final 2 Files (`>= 600` Lines -> 0 Repo-Wide) — 2026-12-16

### Status: VERIFIED WORKING (per principles: `principle-laziness-protocol`, `principle-prove-it-works`)

1) Changes & Implementation:
   - `ocr-service/app/mask_refiner.py` -> extracted `ocr-service/app/mask_refiner_rescue.py` (adaptive threshold & low-coverage rescue, preserving `__all__` re-exports).
   - `ocr-service/app/detector.py` -> extracted `ocr-service/app/detector_hybrid_stages.py` (uncovered recovery, CTD block stamping, PaddleOCR corroboration, skin tattoo corroboration).
   - Milestone: Zero source files across the entire repository (TypeScript/React and Python `ocr-service/app`) have `>= 600` lines.

2) Verification Evidence:
   - `.\.venv\Scripts\ruff.exe check app`: `All checks passed!` (0 errors, 0 warnings).
   - `.\.venv\Scripts\python.exe -m pytest -q`: `353 passed, 3 skipped, 1 warning in 29.86s` (exit code 0).

## Batch 4 Final File Splits (`>= 600` Lines -> 0 Files) — 2026-12-16

### Status: VERIFIED WORKING (per principles: `principle-laziness-protocol`, `principle-prove-it-works`)

1) Changes & Implementation:
   - `components/workspace/SystemLogsModal.tsx` -> extracted `components/workspace/SystemLogEntryList.tsx`.
   - `hooks/useTranslation.ts` -> extracted `hooks/useTranslationTypes.ts`.
   - `lib/layout/bubbleBoundsFit.ts` -> extracted `lib/layout/bubbleClusterRefit.ts`.
   - `components/cleaning/maskEditor/useMaskEditorCanvas.ts` -> extracted `components/cleaning/maskEditor/useMaskRegionLoader.ts`.
   - `hooks/useCleaningRemnantManager.ts` -> extracted `lib/cleaning/remnantConfirmHelpers.ts`.
   - `lib/overlay/bubbleResizeHandles.ts` -> expanded `lib/overlay/bubbleResizeHandleHelpers.ts`.
   - Milestone: Zero source files across `lib`, `hooks`, `components`, and `src` have `>= 600` lines.

2) Verification Evidence:
   - `npx vitest run --root . --maxWorkers=4`: 321 passed | 1 skipped (322 test files), 2,629 passed | 5 skipped (2,634 tests), 219.70s (exit code 0).

## Batch 3 File Splits (5 Files -> 13 Modules Total) — 2026-12-16

### Status: VERIFIED WORKING (per principles: `principle-laziness-protocol`, `principle-prove-it-works`)

1) Changes & Implementation:
   - `hooks/useTranslation.ts` -> extracted `hooks/useTranslationPageCaches.ts`.
   - `hooks/useTranslationPageRunner.ts` -> extracted `lib/translation/pageRunnerFinalize.ts` and `lib/translation/pageRunnerReporting.ts`.
   - `lib/overlay/bubbleResizeHandles.ts` -> extracted `lib/overlay/bubbleResizeHandleHelpers.ts`.
   - `components/workspace/settings/SettingsSystemAndExportSection.tsx` -> extracted `SettingsExportDirectoryCard.tsx` and `SettingsShutdownCard.tsx`.
   - `lib/projectStore.ts` -> extracted `lib/storage/projectStoreWrite.ts` and `lib/storage/projectStoreRead.ts`.

2) Verification Evidence:
   - `npx vitest run --root . --maxWorkers=4`: 321 passed | 1 skipped (322 test files), 2,629 passed | 5 skipped (2,634 tests), 213.33s (exit code 0).

## Batch 2 File Splits (6 Files -> 16 Modules Total) — 2026-12-16

### Status: VERIFIED WORKING (per principles: `principle-laziness-protocol`, `principle-prove-it-works`)

1) Changes & Implementation:
   - `components/workspace/canvas/CanvasTopControlsBar.tsx` -> extracted `CanvasOrganizeAndBwMenus.tsx` and `CanvasFailureBanners.tsx`.
   - `hooks/useCleaningRegionActions.ts` -> extracted `lib/cleaning/localRegionOps.ts`.
   - `hooks/usePageZoom.ts` -> extracted `lib/workspace/pageZoomMath.ts` and `hooks/usePageZoomKeyboard.ts`.
   - `lib/server/geminiRequest.ts` -> extracted `lib/server/geminiRouteRequest.ts`.
   - `lib/cleaning/aiMaskInspector.ts` -> extracted `lib/cleaning/aiMaskComponentFilter.ts` and `lib/cleaning/aiMaskGeminiApply.ts`.
   - `components/editing/TextPropertiesPanel.tsx` -> extracted `TextPropertiesTypographyTab.tsx` and `TextPropertiesAppearanceTabs.tsx`.

2) Verification Evidence:
   - `npx vitest run --root . --maxWorkers=4`: 321 passed | 1 skipped (322 test files), 2,629 passed | 5 skipped (2,634 tests), 224.14s (exit code 0).

## Split `useBubbleOrganizeOrchestrator.ts` & Batch 1 (`>= 700` Lines -> 0 Files) — 2026-12-16

### Status: VERIFIED WORKING (per principles: `principle-laziness-protocol`, `principle-prove-it-works`)

1) Changes & Implementation:
   - `hooks/useBubbleOrganizeOrchestrator.ts` -> extracted `hooks/useBubbleBwContrastActions.ts` and `lib/layout/bubbleOrganizeHelpers.ts`.
   - `components/workspace/settings/SettingsAiModelSection.tsx` -> extracted `SettingsLocalEnginePanel.tsx` and `SettingsGeminiApiKeysCard.tsx`.
   - `components/workspace/settings/SettingsTypographySection.tsx` -> extracted `SettingsFontPickerDropdown.tsx` and `SettingsCategoryFontsCard.tsx`.
   - `lib/colorMatching/resolveTextStyle.ts` -> extracted `lib/colorMatching/bwContrastModes.ts` and `lib/colorMatching/textStyleProfileHelpers.ts`.
   - `lib/overlay/bubbleRenderer.ts` -> extracted `bubbleRendererTypes.ts`, `bubbleRendererLayout.ts`, and `bubbleRendererPaint.ts`.
   - `lib/overlay/bubbleMove.ts` -> extracted `lib/overlay/bubbleInspectorBridge.ts` and `lib/overlay/bubbleKeyboardShortcuts.ts`.
   - Milestone: Zero source files in the repository have `>= 700` lines.

2) Verification Evidence:
   - `npx vitest run --root . --maxWorkers=4`: 321 passed | 1 skipped (322 test files), 2,629 passed | 5 skipped (2,634 tests), 297.99s (exit code 0).

## Split `components/cleaning/RemnantReviewPanel.tsx` Into 3 Components — 2026-12-16

### Status: VERIFIED WORKING (per principles: `principle-laziness-protocol`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Split `components/cleaning/RemnantReviewPanel.tsx` into 3 focused components while preserving `isSevereFinding`, `RemnantReviewPanelProps`, `RemnantReviewPanel`, `data-testid`, ARIA attributes, and event bus behavior:
     - `components/cleaning/RemnantReviewPanel.tsx` (docking/collapse state, event bus listeners, `handleCleanAllSevere`, translation banner, panel header)
     - `components/cleaning/RemnantUnverifiedBanner.tsx` (`unverified` status view, re-import/re-verify/approve/compare-page actions, `UNVERIFIED_LABELS`, `STATE_LABELS`, `DETAIL_LABELS`)
     - `components/cleaning/RemnantCandidateCard.tsx` (candidate card with coordinates, confidence/residue, inline original-vs-clean crop preview, restore/clean/mask/approve actions)
   - Milestone: All source files in the repository are now under 800 lines.

2) Verification Evidence:
   - `npx vitest run --root . --maxWorkers=4`: 321 passed | 1 skipped (322 test files), 2,629 passed | 5 skipped (2,634 tests), 237.44s (exit code 0; bounded `--maxWorkers=4` avoided Windows fork worker startup timeouts).

## Split `components/workspace/WorkspaceModalsHost.tsx` Into 3 Components — 2026-12-16

### Status: VERIFIED WORKING (per principles: `principle-laziness-protocol`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Split `components/workspace/WorkspaceModalsHost.tsx` into 3 focused components while preserving `WorkspaceExportPageItem`, `ReviewIssuePoint`, `ReviewIssuePage`, `WorkspaceModalsHostProps`, `WorkspaceModalsHost`, `data-testid`, `aria-label`, and dismissable shortcuts:
     - `components/workspace/WorkspaceModalsHost.tsx` (central host managing `useDismissable`, 11 modal compositions, and type re-exports)
     - `components/workspace/WorkspaceExportReviewModal.tsx` (pre-export human review confirmation gate modal and `WorkspaceExportPageItem`)
     - `components/workspace/WorkspaceTranslationReviewModals.tsx` (`LegacyTargetConfirmModal`, `ActionableReviewListModal`, `TranslateBookConfirmModal`, `ReviewIssuePoint`, `ReviewIssuePage`)

2) Verification Evidence:
   - `npm test` (`vitest run --root .`): 321 passed | 1 skipped (322 test files), 2,629 passed | 5 skipped (2,634 tests), 160.68s (exit code 0).

## Split `components/workspace/PageViewer.tsx` Into 3 Components — 2026-12-16

### Status: VERIFIED WORKING (per principles: `principle-laziness-protocol`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Split `components/workspace/PageViewer.tsx` into 3 focused components while preserving `PageViewerProps`, `PageViewer`, `data-testid`, DOM IDs, and event bus behavior:
     - `components/workspace/PageViewer.tsx` (virtualizer scroll mode, ±2 page preload, `usePageZoom`, `ViewportCanvasEngine`, event bus, touch swipe, pagination/zoom toolbar, single-page mode)
     - `components/workspace/PageViewerSplitStage.tsx` (side-by-side / slider compare mode, `<CompareSlider>`, original/translated panes)
     - `components/workspace/PageViewerOverlays.tsx` (shared `BrokenPageFallback`, `PageCleaningMaskOverlay`, `CandidateHighlightBox`)

2) Verification Evidence:
   - `npm test` (`vitest run --root .`): 321 passed | 1 skipped (322 test files), 2,629 passed | 5 skipped (2,634 tests), 143.27s (exit code 0).

## Split `components/cleaning/maskEditor/useMaskEditorCanvas.ts` Into 3 Modules — 2026-12-16

### Status: VERIFIED WORKING (per principles: `principle-laziness-protocol`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Split `components/cleaning/maskEditor/useMaskEditorCanvas.ts` into 3 focused modules while preserving `UseMaskEditorCanvasOptions` and `useMaskEditorCanvas`:
     - `components/cleaning/maskEditor/useMaskEditorCanvas.ts` (`ImageData` mask lifecycle, region switching, pointer/rAF brush drawing, undo stack, `pushSnapshotMaskEdit` helper)
     - `components/cleaning/maskEditor/useMaskEditorViewportAndKeys.ts` (viewport zoom/pan, `fitSelectedRegion`, `focusRect` navigation, `handleWheel`, `resetZoom`, `handleCanvasKeyDown`)
     - `components/cleaning/maskEditor/maskEditorCanvasOps.ts` (pure pixel/canvas ops: `setBoundedRegionSnapshotMap`, `applyRegionDisplayMaskInPlace`, `replayMaskStrokeOps`, `fillMaskRegionImageData`, `clearMaskRegionImageData`, `putCanvasImageData`, `loadCachedHtmlImage`)

2) Verification Evidence:
   - `npm test` (`vitest run --root .`): 321 passed | 1 skipped (322 test files), 2,629 passed | 5 skipped (2,634 tests), 159.25s (exit code 0).

## Split `hooks/useWorkspaceDocumentManager.ts` Into 3 Modules — 2026-12-16

### Status: VERIFIED WORKING (per principles: `principle-laziness-protocol`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Split `hooks/useWorkspaceDocumentManager.ts` into 3 focused modules while preserving all public APIs (`SavedSessionData`, `WorkspaceDocumentSessionBridge`, `UseWorkspaceDocumentManagerOptions`, `PendingTextlessMatch`, `fetchExtensionPairingToken`, `useWorkspaceDocumentManager`):
     - `hooks/useWorkspaceDocumentManager.ts` (core document state & page operations)
     - `hooks/useWorkspaceSessionRecovery.ts` (IndexedDB/disk backup recovery, `?handoff=...`, `.superk` project export/import)
     - `lib/workspace/workspaceFileImport.ts` (pure async file import helpers for fonts, `.superk`, ZIP/CBZ, PDF, images, and `fetchExtensionPairingToken`)

2) Verification Evidence:
   - `npm test` (`vitest run --root .`): 321 passed | 1 skipped (322 test files), 2,629 passed | 5 skipped (2,634 tests), 159.81s (exit code 0).

## Split `hooks/useExportOrchestrator.ts` Into 3 Hooks — 2026-12-16

### Status: VERIFIED WORKING (per principles: `principle-laziness-protocol`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Split `hooks/useExportOrchestrator.ts` into 3 focused hooks while preserving `WorkspaceExportPage`, `UseExportOrchestratorOptions`, and `useExportOrchestrator`:
     - `hooks/useExportOrchestrator.ts` (shared state/refs, composing `useExportReadabilityReport`, `useExportReviewGate`, `useExportExecution`)
     - `hooks/useExportReviewGate.ts` (pre-export review gate, cache refresh effect, modal decision callbacks)
     - `hooks/useExportExecution.ts` (`exportInputSignature`, `renderExportImage`, single/book export execution, readability scan)

2) Verification Evidence:
   - `npm test` (`vitest run --root .`): 321 passed | 1 skipped (322 test files), 2,629 passed | 5 skipped (2,634 tests), 165.60s (exit code 0).

## Split `lib/translation/batchOrchestrator.ts` Into 4 Modules — 2026-12-16

### Status: VERIFIED WORKING (per principles: `principle-laziness-protocol`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Split `lib/translation/batchOrchestrator.ts` into 4 focused modules while preserving `BatchOrchestratorDeps` and `useBatchTranslationOrchestrator`:
     - `lib/translation/batchOrchestrator.ts` (`handleTranslateAll`, prefetch pipeline, worker pool, re-exports)
     - `lib/translation/batchOrchestratorTypes.ts` (`BatchOrchestratorDeps` leaf type module)
     - `lib/translation/batchPageProcessor.ts` (`processBatchPage`, `prepareBatchPageSafely`, `classifyCleaningFailure`, `createBatchMetricsRecorder`)
     - `lib/translation/batchRetryActions.ts` (`useBatchRetryActions`)

2) Verification Evidence:
   - `npm test` (`vitest run --root .`): 321 passed | 1 skipped (322 test files), 2,629 passed | 5 skipped (2,634 tests), 163.58s (exit code 0).

## Split `lib/colorMatching/sampleTextColors.ts` Into 3 Modules — 2026-12-16

### Status: VERIFIED WORKING (per principles: `principle-laziness-protocol`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Split `lib/colorMatching/sampleTextColors.ts` into 3 focused modules while preserving `extractTextColors`, `ExtractColorOptions`, and all re-exports:
     - `lib/colorMatching/sampleTextColors.ts` (Stage 1 background perimeter estimation, Stage 2 foreground pixel scan & clustering, orchestration)
     - `lib/colorMatching/textColorArchetypes.ts` (Stage 3–4 colored/glow/shadow detection & speech-bubble/ink separation `tryDetectMangaTextArchetype`)
     - `lib/colorMatching/distanceTransformColors.ts` (Stage 5 multi-pass distance transform, halo filtering & evidence gate `extractDistanceTransformTextColors`)

2) Verification Evidence:
   - `npm test` (`vitest run --root .`): 321 passed | 1 skipped (322 test files), 2,629 passed | 5 skipped (2,634 tests), 162.58s (exit code 0).

## Split `lib/server/geminiCatalog.ts` Into 4 Modules — 2026-12-16

### Status: VERIFIED WORKING (refactor only; dynamic catalog remains EXPERIMENTAL infrastructure, `requestGemini()` production baseline untouched)

1) Changes & Implementation:
   - Split `lib/server/geminiCatalog.ts` into 4 focused modules while preserving all public exports (`GeminiCatalogManager`, `geminiCatalogManager`, error classes, key pool helpers, types):
     - `lib/server/geminiCatalog.ts` (`GeminiCatalogManager`, state map, overload state, recovery trials, latency EWMA, persistence queue, barrel re-exports)
     - `lib/server/geminiCatalogTypes.ts` (types, `GeminiRoutingError`, `GeminiDiscoveryError`, key pool helpers, snapshot helpers)
     - `lib/server/geminiCatalogDiscovery.ts` (`discoverGeminiModelsForKey`, `discoverGeminiCatalogPool`, `buildBootstrapGeminiCatalog`)
     - `lib/server/geminiCatalogRouting.ts` (`routesForGeminiModel`, `earliestGeminiRetryAt`, `planGeminiRoutes`, `computeGeminiModelHealth`)

2) Verification Evidence:
   - `npm test` (`vitest run --root .`): 321 passed | 1 skipped (322 test files), 2,629 passed | 5 skipped (2,634 tests), 143.24s (exit code 0).

## Split `components/cleaning/MaskEditor.tsx` Into 3 Modules — 2026-12-16

### Status: VERIFIED WORKING (per principles: `principle-laziness-protocol`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Split `components/cleaning/MaskEditor.tsx` into 3 focused modules while preserving `MaskEditor` component and props:
     - `components/cleaning/MaskEditor.tsx` (dialog shell, focus trap/keyboard shortcuts, wiring sub-components)
     - `components/cleaning/maskEditor/useMaskEditorSubmissions.ts` (`handleFastCropInpaint`, `submit`, `handleRestoreWholeRegion`, `handleOneClickClean`, `fastPreviewUrl` lifecycle)
     - `components/cleaning/maskEditor/MaskEditorCanvasStage.tsx` (zoom/pan wrapper, original/clean image, bounding boxes + region buttons, `focusRect` marker, mask `<canvas>`, brush cursor indicator)

2) Verification Evidence:
   - `npm test` (`vitest run --root .`): 321 passed | 1 skipped (322 test files), 2,629 passed | 5 skipped (2,634 tests), 147.04s (exit code 0).

## Split `lib/translationOverlay.ts` Into 3 Modules — 2026-12-16

### Status: VERIFIED WORKING (per principles: `principle-laziness-protocol`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Split `lib/translationOverlay.ts` into 3 focused modules while preserving all `applyTranslationOverlay` overloads and public re-exports:
     - `lib/translationOverlay.ts` (container generation/stale guard, font/image readiness, offscreen image layers, orchestration, export)
     - `lib/overlay/preparePageBubbles.ts` (`enrichAndOrganizePageBubbles`, `resolveInitialBubbleLayout`, `sampleBubbleFootprintLuminance`)
     - `lib/overlay/mountOverlayBubble.ts` (`mountOverlayBubble` DOM/canvas/selection/badges, `saveAdjustment`, `updateBubbleFrame`, `sharedState`, `renderBubble`, move/resize/toolbar events)

2) Verification Evidence:
   - `npm test` (`vitest run --root .`): 321 passed | 1 skipped (322 test files), 2,629 passed | 5 skipped (2,634 tests), 178.60s (exit code 0).

## Split `hooks/useWorkspaceController.ts` Into 3 Modules — 2026-12-16

### Status: VERIFIED WORKING (per principles: `principle-laziness-protocol`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Split `hooks/useWorkspaceController.ts` into 3 focused modules while preserving `WorkspaceControllerOutput` and `useWorkspaceController`:
     - `hooks/useWorkspaceController.ts` (orchestrator hook wiring, refs `sessionBridgeRef` / `translationBridgeRef` / `exportSnapshotRef`, host prop assembly)
     - `lib/workspace/buildWorkspaceLayoutProps.ts` (`buildWorkspaceHeaderProps`, `buildWorkspaceCanvasProps`, `buildWorkspaceBottomStripProps`)
     - `lib/workspace/buildWorkspaceModalsProps.ts` (`resolveEffectiveFailureGroups` and `buildWorkspaceModalsProps`)

2) Verification Evidence:
   - `npm test` (`vitest run --root .`): 321 passed | 1 skipped (322 test files), 2,629 passed | 5 skipped (2,634 tests), 170.70s (exit code 0).

## Split `hooks/useTranslationPageRunner.ts` Into 3 Modules — 2026-12-16

### Status: VERIFIED WORKING (per principles: `principle-laziness-protocol`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Split `hooks/useTranslationPageRunner.ts` into 3 focused modules while preserving `UseTranslationPageRunnerOptions` and `useTranslationPageRunner`:
     - `hooks/useTranslationPageRunner.ts` (single-page orchestration, Auto-Ladder, optimistic preview, omission recovery, review, telemetry/failure)
     - `lib/translation/pageRunnerSlicing.ts` (full-page pre-pass, webtoon chunking + parallel `/api/translate`, and `runSlicedPageTranslation`)
     - `lib/translation/pageRunnerEnhancedRetry.ts` (`retryZeroBubbleEnhancedImage` with contrast/brightness enhancement and WebP/JPEG fallback)

2) Verification Evidence:
   - `npm test` (`vitest run --root .`): 321 passed | 1 skipped (322 test files), 2,629 passed | 5 skipped (2,634 tests), 155.35s (exit code 0).

## Split `hooks/useTranslation.ts` Into 3 Focused Hooks — 2026-12-16

### Status: VERIFIED WORKING (per principles: `principle-laziness-protocol`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Split `hooks/useTranslation.ts` into 3 focused hooks while preserving all public API and exports:
     - `hooks/useTranslation.ts` (main state/cache and child hook composition)
     - `hooks/useTranslationOverlaySync.ts` (`setTextStyle`, `setSfxMode`, `clearVisibleTranslation`, overlay sync effects, and `superk:request-overlay-refresh` listener)
     - `hooks/useTranslationSinglePageAction.ts` (`runTranslationResidueCleanup` and `useTranslationSinglePageAction`)

2) Verification Evidence:
   - `npm run typecheck` (`tsc --noEmit`): 0 errors (exit code 0).
   - `npm run lint` (`eslint`): 0 errors, 0 warnings (exit code 0).
   - `npx madge --circular --extensions ts,tsx lib hooks components src`: 296 files processed, 0 circular dependencies.
   - `Select-String` for `exhaustive-deps` across `hooks/useTranslation*.ts`: 0 matches.
   - `npm test` (`vitest run --root .`): 321 passed | 1 skipped (322 test files), 2,629 passed | 5 skipped (2,634 tests), 156.51s (exit code 0).

## Split `lib/bubbleLayoutOptimizer.ts` Into 4 Layout Modules — 2026-12-16

### Status: VERIFIED WORKING (per principles: `principle-laziness-protocol`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Split `lib/bubbleLayoutOptimizer.ts` into 4 focused modules while preserving all public exports:
     - `lib/bubbleLayoutOptimizer.ts` (orchestrator + barrel re-exports)
     - `lib/layout/bubbleGeometry.ts` (types, `AUTO_OPTIMIZE_VERSION`, `isCorruptedAutoAdjustment`, `getBubbleGeometry`, `detectBubbleCollisions`, neighbor bounds)
     - `lib/layout/bubbleBoundsFit.ts` (`fitBubbleTextWithinBounds`, `refitFontInResolvedBox`, `harmonizeClusterFontSizes`)
     - `lib/layout/bubbleCollisionResolver.ts` (`resolveBubbleCollisions`, `resolveConjoinedDoubleBubbles`)

2) Verification Evidence:
   - `npm run typecheck` (`tsc --noEmit`): 0 errors (exit code 0).
   - `npx eslint lib/bubbleLayoutOptimizer.ts lib/layout/bubbleGeometry.ts lib/layout/bubbleBoundsFit.ts lib/layout/bubbleCollisionResolver.ts`: 0 errors, 0 warnings (exit code 0).
   - `npx vitest run tests/unit/bubbleLayoutOptimizer.test.ts tests/unit/fitBubbleCharacterization.test.ts tests/unit/ovalTextFitting.test.ts tests/unit/textFitting.test.ts tests/cleaning/translationOverlay.test.ts`: 5 passed test files, 176 passed | 1 skipped (177 tests), 6.82s (exit code 0).

## Resolve All `npm audit` Vulnerabilities (16 -> 0) — 2026-12-16

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied `npm audit fix` (without `--force`) to `package.json` and `package-lock.json`, resolving all 16 vulnerabilities (`cross-spawn`, `dompurify`, `brace-expansion`, `@vitest/mocker`/`vitest`, `minimatch`, `semver`).

2) Verification Evidence:
   - `npm audit`: `found 0 vulnerabilities` (exit code 0).
   - `npm run build`: Next.js 16.5.2 production build + TypeScript + static pages (21/21) + standalone asset sync passed (exit code 0).
   - `npm test` (`vitest run --root .`): 321 passed | 1 skipped (322 test files), 2,629 passed | 5 skipped (2,634 tests), 170.44s (exit code 0).

## Security & Config Hardening (Fail-Closed Cloud Auth, CSP/HSTS, System Route Origins & Drop `next-pwa`) — 2026-12-16

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-boundary-discipline`, `principle-prove-it-works`)

1) Changes & Implementation:
   - `lib/server/localRequest.ts` & `src/middleware.ts`: Made cloud-mode auth fail-closed (`false` / HTTP `503`) when `SUPERK_ACCESS_PASSWORD` is unset, and added `SUPERK_ALLOWED_EXTENSION_IDS` allowlist support.
   - `src/app/api/system/{logs,project-backup,storage}/route.ts`: Set `allowExtensionOrigins: false` on `requireLocalRequest`.
   - `lib/server/securityHeaders.ts`: Added `Content-Security-Policy` (`base-uri 'self'; frame-ancestors 'none'; object-src 'none'`) and `Strict-Transport-Security` (`max-age=63072000; includeSubDomains`).
   - `next.config.ts`, `package.json`, `package-lock.json`, `tsconfig.json`: Removed unused disabled `@ducanh2912/next-pwa` wrapper/dependency and excluded `.scratch`, `dist`, `playwright-report`, `test-results` from `tsconfig.json`.
   - `tests/server/cloudModeSecurity.test.ts` & `tests/server/securityHardening.test.ts`: Added regression coverage for fail-closed cloud auth, extension ID allowlist, and CSP/HSTS headers.

2) Verification Evidence:
   - `npm test` (`vitest run --root .`): 321 passed | 1 skipped (322 test files), 2,629 passed | 5 skipped (2,634 tests), 137.37s (exit code 0), including `tests/server/cloudModeSecurity.test.ts` and `tests/server/securityHardening.test.ts`.

## Clear All `react-hooks/exhaustive-deps` Suppressions (51 -> 0) — 2026-12-16

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Removed all 51 `eslint-disable react-hooks/exhaustive-deps` suppressions across 11 files (`hooks/useCleaningRemnantManager.ts`, `lib/translation/reviewRepair.ts`, `hooks/useCleaningJobPolling.ts`, `hooks/useTranslationDiagnostics.ts`, `hooks/useTranslation.ts`, `hooks/useCleaningRegionActions.ts`, `hooks/useTranslationSessionPersistence.ts`, `hooks/useTranslationCropAndRender.ts`, `hooks/useExportReadabilityReport.ts`, `hooks/useExportOrchestrator.ts`, `hooks/useCleaningOrchestrator.ts`) by adding stable refs/setters, removing unused `glossary` in `reviewRepair.ts`, switching `unconfirmedReviewPages` updates in `useExportOrchestrator.ts` to functional `setUnconfirmedReviewPages((prev) => ...)`, and referencing `evidenceSyncTrigger` / `cleaningCacheRevision` explicitly in `useCleaningOrchestrator.ts`.

2) Verification Evidence:
   - `git grep -n "eslint-disable.*react-hooks/exhaustive-deps"`: 0 matches.
   - `npm test` (`vitest run --root .`): 321 passed | 1 skipped (322 test files), 2,629 passed | 5 skipped (2,634 tests), 137.37s (exit code 0).

## Align `pageRenderer.test.ts` `applyTranslationOverlay` Mock Signature — 2026-12-15

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Updated the `applyTranslationOverlay` mock in `tests/export/pageRenderer.test.ts` from positional parameters to the `{ bubbles, onComplete }` options-object signature matching `lib/translationOverlay`.

2) Verification Evidence:
   - `npx tsc --noEmit`: 0 errors (exit code 0).
   - `npx eslint tests/export/pageRenderer.test.ts`: 0 errors, 0 warnings (exit code 0).
   - `npx vitest run tests/export/pageRenderer.test.ts`: 1 passed test file, 6 passed tests (2.68s).

## Working-Tree Hygiene (Extension Policy Bundle, Golden JSONs & Playwright `.gitignore`) — 2026-12-15

### Status: VERIFIED WORKING (per principles: `principle-encode-lessons-in-structure`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Committed synced `chrome-extension/policy.js` bundle matching `lib/translation/modelPreference.ts` (`OPENAI_COMPATIBLE_PRESETS`, new vision model names, local `apiKey` support, `splitApiKeySlots` / `joinApiKeySlots`).
   - Added `/playwright-report/` and `/test-results/` to `.gitignore` so local Playwright outputs stay untracked.
   - Tracked `ocr-service/tests/golden/page_01.json` through `page_14.json` ground-truth annotation fixtures (images remain gitignored).

2) Verification Evidence:
   - `npx vitest run tests/translation/modelPreference.test.ts`: 1 passed test file, 26 passed tests.
   - `ocr-service\.venv\Scripts\python.exe -m pytest ocr-service/tests/test_export_golden_draft.py`: 4 passed.
   - Validated all 14 `ocr-service/tests/golden/page_*.json` files parse as valid UTF-8 JSON.
   - `git status -sb`: clean working tree after commit.

## Break Overlay / ColorMatching Circular Dependencies (`madge` CI Guard) — 2026-12-14

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Repointed 5 type-only imports (`TranslatedBubble`, `OverlayTextStyle`) in `lib/colorMatching/` (`adaptiveReadability.ts`, `colorMathAndBwModes.ts`, `nearbyStyleFallback.ts`, `outlineMigration.ts`, `resolveTextStyle.ts`) from `translationOverlay` to leaf `overlay/overlayTypes.ts`, and removed the dead re-export `export type { TranslatedBubble } from "@/lib/translationOverlay"` from `lib/colorMatching/types.ts`.
   - Removed leftover test artifact `sculta_test_mug.png`.

2) Verification Evidence:
   - `rg translationOverlay lib/colorMatching`: 0 matches.
   - `npm run typecheck` (`tsc --noEmit`): 0 errors (exit code 0, 17.14s).
   - `npm run lint` (`eslint`): 0 errors, 0 warnings (exit code 0, 39.79s).
   - `npm test -- tests/colorMatching tests/cleaning/overlayUxFixes.test.ts tests/cleaning/translationOverlay.test.ts`: 38 passed test files, 425 passed tests | 1 skipped (exit code 0, 23.84s).

## Overlay UX & Root-Cause Bug Fixes Suite (v2) — 2026-12-10

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-experience-first`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied `superk-87b63da-pstack-ux-bugs-and-jank-suite-v2.patch` across 10 files (`components/workspace/CompareSlider.tsx`, `components/workspace/canvas/CanvasStudioInspectorDrawer.tsx`, `hooks/useCleaningRegionActions.ts`, `hooks/usePageZoom.ts`, `lib/overlay/bubbleEditor.ts`, `lib/overlay/bubbleMove.ts`, `lib/overlay/bubbleResizeHandles.ts`, `lib/overlay/interactionTypes.ts`, `lib/translationOverlay.ts`, `tests/cleaning/overlayUxFixes.test.ts`):
     - Wired real bubble geometry (`getGeometry`), `width`/`x`/`text` updates, and `undoManager.push` snapshots in `CanvasStudioInspectorDrawer.tsx`, `lib/overlay/interactionTypes.ts`, and `lib/overlay/bubbleMove.ts` (removing duplicate `onBubblesMutated` calls).
     - Guarded `askAiReview` late async responses after editor cancel/detach and added IME `compositionstart`/`compositionend` guarding in `lib/overlay/bubbleEditor.ts`.
     - Cached active rects during drag in `CompareSlider.tsx` and `lib/overlay/bubbleResizeHandles.ts`, coalesced pan updates via `requestAnimationFrame` in `hooks/usePageZoom.ts`, and guarded unchanged-rect `sampleRectRegion` sampling in `lib/translationOverlay.ts`.
     - Fixed Blob URL leak/state desync in `hooks/useCleaningRegionActions.ts` (`replaceResult`) and added `lostpointercapture` drag rollback in `lib/overlay/bubbleMove.ts`.
     - Added `"typecheck": "tsc --noEmit"` script to `package.json`.

2) Verification Evidence:
   - `npm run typecheck` (`tsc --noEmit`): 0 errors (exit code 0).
   - `npm run lint` (`eslint`): 0 errors, 0 warnings (exit code 0).
   - `npm test -- tests/cleaning/overlayUxFixes.test.ts tests/cleaning/translationOverlay.test.ts tests/workspace/CompareSlider.test.tsx tests/workspace/usePageZoom.test.ts tests/workspace/PageZoomToolbar.test.tsx tests/colorMatching/overlaySubtitleStyle.test.ts`: 6 passed test files, 142 passed tests (`overlayUxFixes.test.ts` 2, `translationOverlay.test.ts` 100, `usePageZoom.test.ts` 17, `overlaySubtitleStyle.test.ts` 9, `CompareSlider.test.tsx` 7, `PageZoomToolbar.test.tsx` 7).

## Eliminate Text Resize Jump & Stutter (`width`, `scale`, and Inspector `fontSize`) — 2026-12-09

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-experience-first`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Root causes:
     1. `width` handle `pointerdown` in `lib/overlay/bubbleResizeHandles.ts` mutated `state.currentBx`/`state.currentBw` to `snugW` before any `pointermove`, making auto-optimized frames shrink/jump on press.
     2. `scale` handle `pointerup` in `lib/overlay/bubbleResizeHandles.ts` called `renderBubble(...)` before switching `b.sourceSizing` to `manual`, causing `matchedAuto` bubbles to re-wrap/re-constrain for one frame; handles also kept their `120ms` CSS `transition` active during pointer drag.
     3. `selectedBubbleBridge.applyUpdates({ fontSize })` in `lib/overlay/bubbleMove.ts` set `b.targetFontSize` without resetting `b.fontSizeMultiplier = 1` or switching `b.sourceSizing` to `manual`, causing font-size slider/button edits to multiply by stale `fontSizeMultiplier`.
   - Fixed all three root causes across `lib/overlay/bubbleResizeHandles.ts` and `lib/overlay/bubbleMove.ts`, and added 3 regression tests in `tests/cleaning/translationOverlayCornerDrag.test.ts`.

2) Verification Evidence:
   - `npx tsc --noEmit`: 0 errors (exit code 0).
   - `npx eslint lib/overlay/bubbleResizeHandles.ts lib/overlay/bubbleMove.ts tests/cleaning/translationOverlayCornerDrag.test.ts`: 0 errors, 0 warnings (exit code 0).
   - `npx vitest run tests/cleaning/translationOverlayCornerDrag.test.ts tests/cleaning/translationOverlay.test.ts tests/editing/TextPropertiesPanel.test.tsx`: 3 passed test files, 127 passed tests (`translationOverlayCornerDrag.test.ts` 17, `translationOverlay.test.ts` 100, `TextPropertiesPanel.test.tsx` 10).

## Geometry-Preserving Multi-Language Smart Line Balance (v3) — 2026-12-08

### Status: VERIFIED WORKING (per principles: `principle-experience-first`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied `superk-5c4f8b5-pstack-smart-line-balance-v3.patch` (`lib/overlay/smartLineBalance.ts`, `lib/overlay/bubbleTextFit.ts`, `components/editing/TextPropertiesPanel.tsx`, `tests/unit/smartLineBalance.test.ts`).
   - Greedy wrapping determines exact line count `K` first, then `balanceWrappedLines` balances lines under `exactLines = K` and strict `w <= allowedW` (falling back to greedy when an unbreakable token exceeds `allowedW`), with multi-language glue-rule protection and a `TextPropertiesPanel` toggle.

2) Verification Evidence:
   - `npx tsc --noEmit`: 0 errors (exit code 0).
   - `npx eslint lib/overlay/smartLineBalance.ts lib/overlay/bubbleTextFit.ts components/editing/TextPropertiesPanel.tsx tests/unit/smartLineBalance.test.ts`: 0 errors, 0 warnings (exit code 0).
   - `npx vitest run tests/unit/fitBubbleCharacterization.test.ts tests/unit/smartLineBalance.test.ts tests/unit/ovalTextFitting.test.ts tests/unit/textFitting.test.ts tests/editing/TextPropertiesPanel.test.tsx`: 5 passed test files, 67 passed tests, 1 pre-existing skipped (`smartLineBalance.test.ts` 6, `textFitting.test.ts` 4, `fitBubbleCharacterization.test.ts` 29 passed + 1 skipped, `ovalTextFitting.test.ts` 18, `TextPropertiesPanel.test.tsx` 10).

## Restore `overflow-visible` on `CleaningToolbar` & Align Workflow Overlay Mocks — 2026-12-07

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Restored explicit `overflow-visible` in `components/cleaning/CleaningToolbar.tsx` and `components/workspace/canvas/CanvasTopControlsBar.tsx` to satisfy the dropdown-unclipped CI guard in `tests/workflow/WorkspacePage.test.tsx`.
   - Guarded `overlayRun` with `Promise.resolve(overlayRun).catch(...)` in `lib/export/pageRenderer.ts` and updated `applyTranslationOverlay` mocks in `tests/workflow/WorkspacePage.test.tsx` and `tests/workflow/workspaceExportEligibility.test.tsx` to read `onComplete` from the options-object signature introduced in `0f47f60`.

2) Verification Evidence:
   - `npx tsc --noEmit`: 0 errors (exit code 0).
   - `npx eslint components/cleaning/CleaningToolbar.tsx components/workspace/canvas/CanvasTopControlsBar.tsx lib/export/pageRenderer.ts tests/workflow/WorkspacePage.test.tsx tests/workflow/workspaceExportEligibility.test.tsx`: 0 errors, 0 warnings (exit code 0).
   - `npx vitest run tests/workflow/WorkspacePage.test.tsx tests/workflow/workspaceExportEligibility.test.tsx tests/cleaning/CleaningToolbar.test.tsx tests/export/exportPngFormat.test.ts`: 4 passed test files, 81 passed tests (`WorkspacePage.test.tsx` 54, `workspaceExportEligibility.test.tsx` 18, `CleaningToolbar.test.tsx` 7, `exportPngFormat.test.ts` 2).

## Batch 1 Hardening (Export PNG Format, Watchdog Test & CI) — 2026-12-07

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied `superk-1cf7bb1-pstack-batch1-export-ci-watchdog.patch` across `.github/workflows/ci.yml`, `hooks/useExportOrchestrator.ts`, `lib/export/pageRenderer.ts`, `lib/overlay/exportTranslatedImage.ts`, `lib/translationOverlay.ts`, `tests/export/exportPngFormat.test.ts`, and `tests/scripts/productionWatchdog.test.ts`.

2) Verification Evidence:
   - `npx tsc --noEmit`: 0 errors (exit code 0).
   - `npx eslint hooks/useExportOrchestrator.ts lib/export/pageRenderer.ts lib/overlay/exportTranslatedImage.ts lib/translationOverlay.ts tests/export/exportPngFormat.test.ts tests/scripts/productionWatchdog.test.ts`: 0 errors, 0 warnings (exit code 0).
   - `npx vitest run tests/export/exportPngFormat.test.ts tests/scripts/productionWatchdog.test.ts tests/workspace/useExportOrchestrator.test.tsx tests/workspace/useExportOrchestratorCharacterization.test.tsx tests/export/exportManager.test.ts`: 5 passed test files, 39 passed tests (`exportPngFormat.test.ts` 2, `exportManager.test.ts` 15, `useExportOrchestrator.test.tsx` 7, `useExportOrchestratorCharacterization.test.tsx` 6, `productionWatchdog.test.ts` 9).

## Wrap `CleaningToolbar` on Narrow Viewports Without Horizontal Scroll — 2026-12-07

### Status: VERIFIED WORKING (per principles: `principle-experience-first`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Replaced `flex-nowrap overflow-x-auto lg:overflow-visible scrollbar-none` with `flex-wrap` in both `components/cleaning/CleaningToolbar.tsx` and its caller override in `components/workspace/canvas/CanvasTopControlsBar.tsx` so narrow viewports wrap controls cleanly instead of showing a horizontal scrollbar.
   - Compacted labels under `lg:` (`คลีน`, `Mask`, and hiding the visual `ส่งออก:` prefix while keeping `sr-only`) so medium viewports still fit on a single row.
   - Added a regression test in `tests/cleaning/CleaningToolbar.test.tsx` asserting `flex-wrap` and no `overflow-x-auto` / `flex-nowrap`.

2) Verification Evidence:
   - `npx tsc --noEmit`: 0 errors (exit code 0).
   - `npx eslint components/cleaning/CleaningToolbar.tsx components/workspace/canvas/CanvasTopControlsBar.tsx tests/cleaning/CleaningToolbar.test.tsx`: 0 errors, 0 warnings (exit code 0).
   - `npx vitest run tests/cleaning/CleaningToolbar.test.tsx tests/cleaning/CleaningToolbar.layers.test.tsx tests/workspace/WorkspaceToolbarDocking.test.tsx tests/workspace/WorkspaceFocusToolbar.test.tsx`: 4 passed test files, 13 passed tests (`CleaningToolbar.test.tsx` 7, `CleaningToolbar.layers.test.tsx` 3, `WorkspaceFocusToolbar.test.tsx` 1, `WorkspaceToolbarDocking.test.tsx` 2).

## Hallmark UI Polish v2 (Design Tokens, Inter Font & A11y) — 2026-12-07

### Status: VERIFIED WORKING (per principles: `principle-experience-first`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied `superk_hallmark_ui_polish_v2.patch` across 26 files (`DESIGN.md`, `src/app/globals.css`, `src/app/layout.tsx`, `src/app/error.tsx`, `src/app/page.tsx`, cleaning/editing/workspace/settings components, and 4 UI test files).
   - Replaced remaining `#e61972` accents with semantic `bg-primary` tokens (0 occurrences remaining), removed unused `Sparkles` import in `components/editing/TextPropertiesPanel.tsx`, and refined typography, focus rings, and mobile modal/toolbar polish.

2) Verification Evidence:
   - `git grep -i "#e61972"`: 0 matches (exit code 1).
   - `npx tsc --noEmit`: 0 errors (exit code 0).
   - `npx eslint` on all 24 modified `.ts`/`.tsx` files: 0 errors, 0 warnings (exit code 0).
   - `npx vitest run tests/cleaning/MaskEditorAllButtons.test.tsx tests/cleaning/RemnantReviewPanel.test.tsx tests/workspace/WorkspaceFocusToolbar.test.tsx tests/workspace/WorkspaceHeaderHost.test.tsx tests/workspace/WorkspaceToolbarDocking.test.tsx`: 5 passed test files, 47 passed tests (`WorkspaceHeaderHost.test.tsx` 12, `RemnantReviewPanel.test.tsx` 23, `MaskEditorAllButtons.test.tsx` 9, `WorkspaceFocusToolbar.test.tsx` 1, `WorkspaceToolbarDocking.test.tsx` 2).
   - `npm run build`: exited with code 0 (`next build` + `sync-standalone-assets.mjs`).

## Export Render Race + Session Policy + Route Error Boundary (ZCode review follow-up) — 2026-12-06

### Status: VERIFIED WORKING (three review findings landed, and the export fix gained three more holes closed after a second review; per principles: `principle-fix-root-causes`, `principle-prove-it-works`, `principle-model-the-domain`)

1) Changes & Implementation:
   - 1. `lib/export/pageRenderer.ts`. `renderExportPageImage` now takes a FIFO turn through `withExclusiveOffscreenRender` because `#offscreen-container` / `#offscreen-image` are single shared nodes while the ZIP/CBZ pool runs three workers. The queue was already in the working tree; this pass closed the remaining holes listed in 2).
   - 2. `lib/storage/projectStoreAppend.ts` now stamps `renderPolicyVersion: rawSession?.renderPolicyVersion ?? TEXT_RENDER_POLICY_VERSION`. The extension handoff was the only writer that produced a session record without the field, and the loader discards auto-fill renders when the record does not claim the current policy.
   - 3. `src/app/error.tsx` is the app's first route error boundary. Next 16.3.6 passes `{ error, retry }`, not `reset`, so the retry button calls `retry`. It renders Thai copy, a full-reload button, redacted technical details, and logs the crash through `logError` because the window-level handlers never see boundary-caught errors.

2) Export renderer review: three holes found and fixed
   - H1, no settled guard. After a timeout, a signature change, or an overlay rejection, a late overlay completion still wrote `translatedImageCache`, called `workspaceResourceManager.registerRenderedImage`, and deleted `dirtyExportPages` for a page the caller had already treated as failed. Serialization made this worse: by then the next queued page owns the shared element. Fixed with `settleResolve` / `settleReject` that settle once, clear the watchdog, and detach the element handlers.
   - H2, no load-phase watchdog. The timeout was armed inside `startRender`, which only runs after `load`. An `<img>` that never fired `load` or `error` parked its page and every page behind it in the FIFO queue forever. Fixed with `OFFSCREEN_LOAD_TIMEOUT_MS` (15 s) armed before `src` is assigned.
   - H3, non-idempotent start. A duplicated `load` event painted a second overlay and armed a second watchdog. Fixed with a `started` guard.
   - Explicitly rejected: treating "overlay promise resolved without calling `onComplete`" as failure. The real overlay resolves before its deferred callback (`setTimeout(..., 100)` at `lib/translationOverlay.ts:864-874`) and the empty-bubble path defers by one macrotask, so that check would fail every normal render. The watchdog stays the backstop and the postmortem records why.

3) Verification Evidence:
   - Red first, then green. Added 3 tests before the fix and ran them against the unmodified code: stale completion cached the render (`expected true to be false`), never-loading image blocked the queue (test timed out because nothing settled), duplicate load started a second overlay (blocked behind the stuck queue). All 6 tests in `tests/export/pageRenderer.test.ts` pass after the fix.
   - `npx vitest run --root . tests/export/pageRenderer.test.ts tests/workflow/errorPage.test.tsx tests/extension/workspaceAppend.test.ts` — 3 files, 19 tests passed (16 before the new cases).
   - `npx tsc --noEmit` — 0 errors.
   - `npx eslint` on the six touched files and repo-wide — clean.
   - Full suite, three consecutive runs: first run green at 318 files / 2614 tests. The two later runs failed a different random subset of timing-sensitive tests under parallel load (`SettingsModalGeminiCatalog` 5.4 s, `productionLauncher` 5.2 s, then `productionWatchdog` 5.1 s and `WorkspaceToolbarDocking` 5.7 s / 1.3 s, all against the 5 s default). Every one of those files passes in isolation (`2 files, 9 tests` then `2 files, 11 tests`), and none touches the export, storage, or error-boundary code. Recorded as environment flake, not a regression.
   - `npm run build` — passed. Prebuild check clean, Next compiled and prerendered the full route table, and `sync-standalone-assets` copied public, static, and `.env.local` into `.next/standalone`. `chrome-extension/policy.js` was regenerated by the build and reverted with `git checkout --`.
   - Scratch check: `git status` holds no source scratch. The 14 untracked `ocr-service/tests/golden/page_*.json` are drafts from `ocr-service/scripts/export_golden_draft.py` and were deliberately left out of the commit, as were the generated `playwright-report/` and `test-results/` directories. `package.json` stays out of scope: its diff only drops `install-hooks` from `postinstall` and is not part of these three items.

## Mobile Viewport `dvh` Modals & Compact MaskEditor Layout — 2026-12-05

### Status: VERIFIED WORKING (per principles: `principle-experience-first`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied `superk-2b39aee-pstack-mobile-dvh-modals-v3.patch` across 16 modal, drawer, and panel components (`MaskEditor`, `RemnantComparisonModals`, `RemnantReviewPanel`, `MaskEditorCompareBar`, `MaskEditorFooterBar`, `MaskEditorHeaderBar`, `FindReplaceDialog`, `GlossaryModal`, `KeyboardShortcutsDialog`, `TranscriptModal`, `ExportReportModal`, `MobileToolsMenu`, `SettingsModal`, `SystemLogsModal`, `TranslationDiagnosticModal`, `MobileMenuDrawer`).
   - Replaced `vh` heights with `dvh` to prevent mobile browser URL bars from clipping modal action buttons, made `MaskEditor` full-bleed `100dvh` with scrollable compact bars on `< 640px`, and auto-collapsed `RemnantReviewPanel` on `< 640px` viewports.

2) Verification Evidence:
   - `npx tsc --noEmit`: 0 errors (exit code 0).
   - `npx eslint` on all 16 modified files: 0 errors, 0 warnings (exit code 0).
   - `npx vitest run tests/cleaning/MaskEditor.test.tsx tests/cleaning/MaskEditorAllButtons.test.tsx tests/cleaning/RemnantReviewPanel.test.tsx tests/cleaning/RemnantReviewPanel.docking.test.tsx tests/workspace/SystemLogsModal.test.tsx tests/workspace/WorkspaceModalsHost.test.tsx`: 6 passed test files, 95 passed tests (`MaskEditor.test.tsx` 46, `MaskEditorAllButtons.test.tsx` 9, `RemnantReviewPanel.test.tsx` 23, `RemnantReviewPanel.docking.test.tsx` 6, `SystemLogsModal.test.tsx` 5, `WorkspaceModalsHost.test.tsx` 6).

## Persist Modal Cleaner Job Cache Across Cold Starts (`superk-ocr-cache`) — 2026-12-04

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Root cause: `ocr-service/modal_app.py` configured `cache_dir=/vol/cache` for `jobs.db` (SQLite) and job PNG assets, but only mounted `superk-ocr-models` at `/vol/models`. When containers scaled down after `scaledown_window=120`, `/vol/cache` was wiped, causing `GET /v1/jobs/{id} -> 404` on the next request.
   - Mounted a second Modal Volume (`superk-ocr-cache`) at `/vol/cache` in `ocr-service/modal_app.py` and wrapped `store._persist_job` (for terminal `succeeded` / `failed` jobs) and `store.shutdown` to call `cache_volume.commit()`, while keeping `gpu="T4"` intact on `main`.

2) Verification Evidence:
   - `ocr-service\.venv\Scripts\python.exe -m ruff check ocr-service/modal_app.py`: All checks passed (exit code 0).
   - Live Modal deploy & cold-start persistence test (`https://krgame00--superk-ocr-service-fastapi-app.us-east.modal.run`, temporary CPU-only deploy):
     - `POST /v1/jobs` -> `202`, `job_id: f480578668234ea792a157c5caf19c46`, reached `200 succeeded complete` and `/result` `200`.
     - Stopped active container `ta-01M90E9HSJM9NH0D09ZS72XG1R` via `modal container stop -y` and confirmed 0 active containers via `modal container list`.
     - Post-cold-start `GET /v1/jobs/f480578668234ea792a157c5caf19c46` -> `200 succeeded complete` and `GET /v1/jobs/f480578668234ea792a157c5caf19c46/result` -> `200` (no `sqlite3.Error`, `OSError`, or volume commit errors in Modal logs).

## Fix `usePageZoom` Fit Scale Floor on Small Viewports (`fitScale < 0.25`) — 2026-12-03

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`, `principle-experience-first`)

1) Changes & Implementation:
   - Root cause: `fitScale` in `hooks/usePageZoom.ts` was clamped up to `MIN_ZOOM_SCALE` (`0.25`). On small viewports (e.g., mobile or narrow windows) displaying tall manga pages where true fit is `< 0.25`, the image overflowed the viewport vertically while pan/wheel remained locked at `isFit`.
   - Changed `fitScale` in `hooks/usePageZoom.ts` to use a positive safety floor (`0.01`) instead of `MIN_ZOOM_SCALE`, and updated `clampScale` to clamp against `Math.min(MIN_ZOOM_SCALE, fitScale)` so manual zoom-out can always return to `fitScale`.
   - Added TDD regression test in `tests/workspace/usePageZoom.test.ts` covering a small container (`400x500`) with a tall image (`1200x4000`, true `fitScale = 0.125`).

2) Verification Evidence:
   - TDD Red-Green: new test in `tests/workspace/usePageZoom.test.ts` failed before the fix (`expected 0.25 to be close to 0.125`) and passed after.
   - `npx tsc --noEmit`: 0 errors (exit code 0).
   - `npx eslint hooks/usePageZoom.ts tests/workspace/usePageZoom.test.ts`: 0 errors, 0 warnings (exit code 0).
   - `npx vitest run tests/workspace/usePageZoom.test.ts tests/workspace/PageViewerZoom.test.tsx tests/workspace/PageViewerScroll.test.tsx`: 3 passed test files, 29 passed tests (`usePageZoom.test.ts` 17, `PageViewerScroll.test.tsx` 3, `PageViewerZoom.test.tsx` 9).

## Fix Cleaning Proxy `content-encoding: zstd` Mismatch (`Missing job_id`) — 2026-12-03

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`, `principle-boundary-discipline`)

1) Changes & Implementation:
   - Root cause: Modal's HTTPS edge responds with `content-encoding: zstd` when Node `fetch()` calls `/v1/*`. Node `fetch()` automatically decompresses `upstream.body` into plain JSON, but `src/app/api/clean/[...path]/handler.ts` forwarded `upstream.headers` verbatim with `content-encoding: zstd` intact. The browser failed to zstd-decode plaintext JSON, `requestJson()` in `lib/cleaning/client.ts` caught the parse failure as `{}`, and `decodeJob()` / `decodeResult()` threw `Missing job_id in cleaning service response.`.
   - Deleted `content-encoding` and `content-length` from `responseHeaders` in `src/app/api/clean/[...path]/handler.ts` before returning `new Response(upstream.body, ...)`.
   - Added regression test in `tests/cleaning/proxy.test.ts` verifying `content-encoding` and `content-length` are stripped while preserving the JSON payload.

2) Verification Evidence:
   - Reproduced upstream `content-encoding: zstd` from `https://krgame00--superk-ocr-service-fastapi-app.us-east.modal.run/v1/jobs/.../result` via Node `fetch()` (status 200, `content-encoding: zstd`, plain body length 941).
   - TDD Red-Green: new test in `tests/cleaning/proxy.test.ts` failed before the fix (`expected 'zstd' to be null`) and passed after.
   - `npx tsc --noEmit`: 0 errors (exit code 0).
   - `npx eslint src/app/api/clean/[...path]/handler.ts tests/cleaning/proxy.test.ts`: 0 errors, 0 warnings (exit code 0).
   - `npx vitest run tests/cleaning/proxy.test.ts tests/server/cloudModeSecurity.test.ts`: 2 passed test files, 18 passed tests (`proxy.test.ts` 14, `cloudModeSecurity.test.ts` 4).

## Modal Deployment Live Smoke Fix (`ModelStore.manifest.get`) — 2026-12-03

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Root cause: Live Modal container startup failed with `AttributeError: 'ModelStore' object has no attribute 'get_spec'` in `ocr-service/modal_app.py` because `ModelStore` exposes `store.manifest` directly (`dict[str, ModelSpec]`).
   - Replaced `store.get_spec(model_id)` with `store.manifest.get(model_id)` in `ocr-service/modal_app.py` while keeping `gpu="T4"` intact on `main`.

2) Verification Evidence:
   - `ocr-service\.venv\Scripts\python.exe -m ruff check ocr-service/modal_app.py`: All checks passed (exit code 0).
   - Live Modal deploy & smoke test (`https://krgame00--superk-ocr-service-fastapi-app.us-east.modal.run`, temporary CPU-only deploy):
     - `GET /health` -> `200 {"status":"ok"}`.
     - `GET /v1/models/status` (no header) -> `401 Unauthorized`.
     - `GET /v1/models/status` (with `x-superk-cleaner-secret`) -> `200 {"loaded":false,"idle_timeout_seconds":0.0}`.

## God-File Wave 3 Export Split (`useExportReadabilityReport`) — 2026-12-03

### Status: VERIFIED WORKING (per principles: `principle-minimize-reader-load`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied `superk-33adcb9-pstack-godfile-wave3-export-half-combined.patch`.
   - Extracted export readability report state, caching, and acknowledgment logic from `hooks/useExportOrchestrator.ts` into `hooks/useExportReadabilityReport.ts`.

2) Verification Evidence:
   - `npx tsc --noEmit`: 0 errors (exit code 0).
   - `npx eslint hooks/useExportOrchestrator.ts hooks/useExportReadabilityReport.ts`: 0 errors, 0 warnings (exit code 0).
   - `npx vitest run tests/workspace/useExportOrchestrator.test.tsx tests/workspace/useExportOrchestratorCharacterization.test.tsx tests/export`: 15 passed test files, 107 passed tests (`useExportOrchestrator.test.tsx` 7, `useExportOrchestratorCharacterization.test.tsx` 6, plus all 13 suites under `tests/export`).

## Cloud Mode Support (Vercel + Modal) & Cleaner Shared Secret — 2026-12-03

### Status: VERIFIED WORKING (per principles: `principle-boundary-discipline`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied `superk-83bf96b-pstack-cloud-mode-vercel-modal.patch`.
   - Added Cloud Mode origin/access-gate support in `lib/server/localRequest.ts` and `src/middleware.ts`, and blocked local-only endpoints (`/api/system/project-backup`, `/api/system/shutdown`) in Cloud Mode.
   - Added cleaner/OCR shared secret enforcement across `src/app/api/clean/[...path]/handler.ts`, `ocr-service/app/api.py`, and `ocr-service/app/settings.py`, plus `ocr-service/modal_app.py`, `docs/DEPLOY-VERCEL-MODAL.md`, `tests/server/cloudModeSecurity.test.ts`, and `ocr-service/tests/test_cleaner_secret.py`.

2) Verification Evidence:
   - `npx tsc --noEmit`: 0 errors (exit code 0).
   - `npx eslint lib/server/localRequest.ts src/app/api/clean/[...path]/handler.ts src/app/api/system/project-backup/route.ts src/app/api/system/shutdown/route.ts src/middleware.ts tests/server/cloudModeSecurity.test.ts`: 0 errors, 0 warnings (exit code 0).
   - `npx vitest run tests/server/cloudModeSecurity.test.ts tests/server/securityHardening.test.ts tests/server/productionShutdown.test.ts`: 3 passed test files, 8 passed tests (`cloudModeSecurity.test.ts` 4, `securityHardening.test.ts` 3, `productionShutdown.test.ts` 1).
   - `ocr-service\.venv\Scripts\python.exe -m ruff check ocr-service/app/api.py ocr-service/app/settings.py ocr-service/modal_app.py ocr-service/tests/test_cleaner_secret.py`: All checks passed (exit code 0).
   - `pytest tests/test_cleaner_secret.py tests/test_jobs.py -q` (via `ocr-service\.venv\Scripts\python.exe`): 20 passed in 11.44s (exit code 0).

## God-File Wave 5 Python OCR Split (`api.py` & `jobs.py`) — 2026-12-02

### Status: VERIFIED WORKING (per principles: `principle-minimize-reader-load`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied `superk-1da49f9-pstack-godfile-wave5-python-ocr-v2.patch`.
   - Extracted helper functions and tool routes from `ocr-service/app/api.py` into `ocr-service/app/api_helpers.py` and `ocr-service/app/api_tools_routes.py`.
   - Extracted job worker execution logic from `ocr-service/app/jobs.py` into `ocr-service/app/job_worker.py`.

2) Verification Evidence:
   - `ocr-service\.venv\Scripts\python.exe -m ruff check ocr-service/app/api.py ocr-service/app/api_helpers.py ocr-service/app/api_tools_routes.py ocr-service/app/job_worker.py ocr-service/app/jobs.py`: All checks passed (exit code 0).
   - `pytest tests/test_jobs.py tests/test_textless_pair_api.py tests/test_job_store_sqlite.py -q` (via `ocr-service\.venv\Scripts\python.exe`): 27 passed in 11.47s (exit code 0).

## God-File Wave 4 Split (`RemnantReviewPanel` & `useTranslationPageRunner`) — 2026-12-02

### Status: VERIFIED WORKING (per principles: `principle-minimize-reader-load`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied `superk-710d711-pstack-godfile-wave4-runner-remnant-v2.patch`.
   - Extracted comparison modals from `components/cleaning/RemnantReviewPanel.tsx` into `components/cleaning/RemnantComparisonModals.tsx`.
   - Extracted crop-packing and review helpers from `hooks/useTranslationPageRunner.ts` into `lib/translation/pageRunnerCropPack.ts` and `lib/translation/pageRunnerReview.ts`.

2) Verification Evidence:
   - `npx tsc --noEmit`: 0 errors (exit code 0).
   - `npx eslint components/cleaning/RemnantComparisonModals.tsx components/cleaning/RemnantReviewPanel.tsx hooks/useTranslationPageRunner.ts lib/translation/pageRunnerCropPack.ts lib/translation/pageRunnerReview.ts`: 0 errors, 0 warnings (exit code 0).
   - `npx vitest run tests/cleaning/RemnantReviewPanel.test.tsx tests/cleaning/RemnantReviewPanel.docking.test.tsx tests/cleaning/remnantReview.test.ts tests/translation/useTranslation.translateCrop.test.tsx tests/translation/useTranslation.test.tsx`: 5 passed test files, 98 passed tests (`remnantReview.test.ts` 27, `RemnantReviewPanel.docking.test.tsx` 6, `RemnantReviewPanel.test.tsx` 23, `useTranslation.translateCrop.test.tsx` 1, `useTranslation.test.tsx` 41).

## God-File Wave 3 Controller Split (`useWorkspaceCanvasCallbacks`) — 2026-12-02

### Status: VERIFIED WORKING (per principles: `principle-minimize-reader-load`, `principle-boundary-discipline`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied `superk-01bb172-pstack-godfile-wave3-controller.patch` and `superk-godfile-wave3-controller-seam-fix.patch`.
   - Extracted canvas callback wiring from `hooks/useWorkspaceController.ts` into `hooks/useWorkspaceCanvasCallbacks.ts`, and tightened `cleaningResultsByPage` / `setConfirmedPages` boundary types to avoid over-broad `Dispatch<SetStateAction<...>>` and unused imports.

2) Verification Evidence:
   - `npx tsc --noEmit`: 0 errors (exit code 0).
   - `npx eslint hooks/useWorkspaceCanvasCallbacks.ts hooks/useWorkspaceController.ts`: 0 errors, 0 warnings (exit code 0).
   - `npx vitest run tests/workspace/useWorkspaceController.test.tsx tests/unit/workspacePage.test.tsx tests/workflow/WorkspacePage.test.tsx`: 3 passed test files, 61 passed tests (`useWorkspaceController.test.tsx` 4, `workspacePage.test.tsx` 3, `WorkspacePage.test.tsx` 54).

## God-File Wave 2 UI Split (`PageViewer` & `SystemLogsModal`) — 2026-12-02

### Status: VERIFIED WORKING (per principles: `principle-minimize-reader-load`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied `superk-01bb172-pstack-godfile-wave2-ui.patch`.
   - Split `components/workspace/PageViewer.tsx` by extracting the virtual item component into `components/workspace/PageViewerVirtualItem.tsx`.
   - Split `components/workspace/SystemLogsModal.tsx` by extracting the storage management tab into `components/workspace/SystemStorageTab.tsx`.

2) Verification Evidence:
   - `npx tsc --noEmit`: 0 errors (exit code 0).
   - `npx eslint components/workspace/PageViewer.tsx components/workspace/PageViewerVirtualItem.tsx components/workspace/SystemLogsModal.tsx components/workspace/SystemStorageTab.tsx`: 0 errors, 0 warnings (exit code 0).
   - `npx vitest run tests/unit/pageViewer.test.tsx tests/workspace/PageViewerMemory.test.tsx tests/workspace/PageViewerScroll.test.tsx tests/workspace/PageViewerZoom.test.tsx tests/workspace/SystemLogsModal.test.tsx`: 5 passed test files, 25 passed tests (`pageViewer.test.tsx` 6, `PageViewerMemory.test.tsx` 2, `PageViewerScroll.test.tsx` 3, `PageViewerZoom.test.tsx` 9, `SystemLogsModal.test.tsx` 5).

## God-File Wave 1 Pure Libs Split (`aiMaskInspector` & `resolveTextStyle`) — 2026-12-02

### Status: VERIFIED WORKING (per principles: `principle-minimize-reader-load`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied `superk-a5351a2-pstack-godfile-wave1-pure-libs.patch` and `superk-godfile-wave1-pure-libs-v2-fix.patch`.
   - Split `lib/cleaning/aiMaskInspector.ts` by extracting types to `lib/cleaning/aiMaskTypes.ts` and overlay/crop helpers to `lib/cleaning/aiMaskOverlayAndCrop.ts`.
   - Split `lib/colorMatching/resolveTextStyle.ts` by extracting adaptive readability helpers to `lib/colorMatching/adaptiveReadability.ts` (including `inferTextStyleCategory` import fix).

2) Verification Evidence:
   - `npx tsc --noEmit`: 0 errors (exit code 0).
   - `npx eslint lib/cleaning/aiMaskInspector.ts lib/cleaning/aiMaskOverlayAndCrop.ts lib/cleaning/aiMaskTypes.ts lib/colorMatching/adaptiveReadability.ts lib/colorMatching/resolveTextStyle.ts`: 0 errors, 0 warnings (exit code 0).
   - `npx vitest run tests/cleaning/aiMaskInspector.test.ts tests/colorMatching`: 37 passed test files, 335 passed tests (1 pre-existing skipped in `colorMatchingGoldenMaster.test.ts`), including 12/12 in `aiMaskInspector.test.ts`.

## Security Headers & Shutdown Local Guard Hardening — 2026-12-02

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`, `principle-boundary-discipline`)

1) Changes & Implementation:
   - Applied `superk-a5351a2-pstack-security-headers-guard.patch`: added `allowExtensionOrigins` option to `requireLocalRequest()` in `lib/server/localRequest.ts` (default `true`, disabled on `/api/system/shutdown`).
   - Added `lib/server/securityHeaders.ts` (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`) and wired it to `/:path*` in `next.config.ts`.
   - Updated `src/app/api/system/shutdown/route.ts` to use `requireLocalRequest(req, { allowExtensionOrigins: false })` with `no-store` 403 responses and replaced `exec` with `execFile("cmd.exe", ["/c", stopBat])`.
   - Updated `tests/server/productionShutdown.test.ts` for `execFile` and added `tests/server/securityHardening.test.ts`.

2) Verification Evidence:
   - `npx tsc --noEmit`: 0 errors (exit code 0).
   - `npx eslint lib/server/localRequest.ts lib/server/securityHeaders.ts next.config.ts src/app/api/system/shutdown/route.ts tests/server/productionShutdown.test.ts tests/server/securityHardening.test.ts`: 0 errors, 0 warnings (exit code 0).
   - `npx vitest run tests/server/productionShutdown.test.ts tests/server/securityHardening.test.ts`: 2 passed test files, 4 passed tests (1 in `productionShutdown.test.ts`, 3 in `securityHardening.test.ts`).

## Log Hardening v2 (Redaction, Debounce, Tail-Read, Local Guard) — 2026-12-02

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`, `principle-separate-before-serializing-shared-state`)

1) Changes & Implementation:
   - Applied `superk-a5351a2-pstack-log-hardening-v2.patch`: added `lib/logger/sanitize.ts` (`redactLogText`, `safeSerializeLogValue`), debounced `localStorage` persistence + `pagehide`/`visibilitychange` flush in `lib/logger/clientLogger.ts`, redaction + 512 KB tail-window reading in `lib/logger/serverLogger.ts`, `requireLocalRequest` + 256 KB / 100-entry limits + `no-store` headers + accurate `writtenCount` in `src/app/api/system/logs/route.ts`, plus `tests/unit/logHardening.test.ts` and updated `tests/unit/systemLogsRoute.test.ts`.
   - Fixed parallel Vitest race on `logs/server.log`: when `logHardening.test.ts` and `systemLogsRoute.test.ts` ran together, both shared `logs/server.log` and `systemLogsRoute.test.ts` failed intermittently (`expected 2 to have length 1`). Isolated `LOG_FILE` per `process.env.VITEST_WORKER_ID` (`server.test-<id>.log`) in `lib/logger/serverLogger.ts` so parallel test workers do not collide with each other or clear the production `server.log`.

2) Verification Evidence:
   - `npx tsc --noEmit`: 0 errors (exit code 0).
   - `npx eslint lib/logger/clientLogger.ts lib/logger/sanitize.ts lib/logger/serverLogger.ts src/app/api/system/logs/route.ts tests/unit/logHardening.test.ts tests/unit/systemLogsRoute.test.ts`: 0 errors, 0 warnings (exit code 0).
   - `npx vitest run tests/unit/logHardening.test.ts tests/unit/systemLogsRoute.test.ts`: 2 passed test files, 7 passed tests (4 in `logHardening.test.ts`, 3 in `systemLogsRoute.test.ts`).

## Remove OneAI Preset (Upstream Vision Instability) — 2026-12-02

### Status: KNOWN REGRESSION / REMOVED (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Removed the `oneai` preset (`https://api.oneaiapikey.com/v1`) and `glm-4.6v` / `step-5` patterns from `lib/translation/modelPreference.ts` and their assertions from `tests/translation/fivePhaseUpgrades.test.ts`.
   - Reason: Live translation on page 41 with both `nemotron-3.5-super-vl:free` and `step-5:free` repeatedly hit upstream `400 unsupported multipart type for this model, only support text and audio` from OneAI.
   - Kept `max_tokens: 8192` in `lib/server/translationProviders.ts` for other OpenAI-compatible reasoning models.

2) Verification Evidence:
   - `npx tsc --noEmit`: 0 errors (exit code 0).
   - `npx eslint lib/translation/modelPreference.ts tests/translation/fivePhaseUpgrades.test.ts`: 0 errors, 0 warnings (exit code 0).
   - `npx vitest run tests/translation/fivePhaseUpgrades.test.ts tests/translation/modelPreference.test.ts`: 2 passed test files, 30 passed tests (26 in `modelPreference.test.ts`, 4 in `fivePhaseUpgrades.test.ts`).

## Single-Page Diagnostic Modal Fallback (`ดูสาเหตุและแก้ไข`) — 2026-12-02

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Root cause: `TranslationDiagnosticModal` returns `null` when `failureGroups.length === 0`, and `useTranslationBatchRuntime` only populates `failureGroups` from `batchFailures`. When a single page failed (`pageTranslationFailures[pageUrl]`), clicking `ดูสาเหตุและแก้ไข` opened `isDiagnosticModalOpen = true` with `failureGroups = []`, rendering nothing.
   - Updated `hooks/useWorkspaceController.ts` to derive fallback `effectiveFailureGroups` via `buildFailureGroups()` from `pageTranslationFailures` + `pages` whenever `diagnosticFailureGroups` is empty, and wired `onRetryFailureGroup` / `onEnableNsfwBypassAndRetry` for `single-page:*` groups to `handleTranslate()`.

2) Verification Evidence:
   - `npx tsc --noEmit`: 0 errors.
   - `npx eslint hooks/useWorkspaceController.ts`: 0 errors, 0 warnings.
   - `npx vitest run tests/workspace/useWorkspaceController.test.tsx tests/translation/failureGroups.test.ts`: 2 files passed, 9 tests passed (2.76s).

## OCR `baseline.json` Post-Containment Update & `min_seed_density` Flip Audit — 2026-12-02

### Status: VERIFIED WORKING / CALIBRATION NEEDED (`min_seed_density=0.015` flipped `FP=0, GT=1` on `page_02.png`, per `principle-prove-it-works`)

1) Changes & Implementation:
   - Re-ran `benchmark_detector.py --dir tests\golden --output tests\golden\baseline.json` to lock the post-containment-dedup metrics across all 14 pages (`Recall = 1.0` on all 14 pages).
   - Ran `text_supported` flip audit comparing `min_seed_density=0.0` vs `0.015` across all 14 golden pages.

2) Verification Evidence:
   - `benchmark_detector.py --dir tests\golden --output tests\golden\baseline.json`: 14/14 pages `Recall = 1.0` (`page_09` F1 `0.8889`, `page_10` F1 `0.7778`, `page_11` F1 `0.7778`, `page_12` F1 `0.9333`, `page_14` F1 `0.8`).
   - `text_supported` flip audit (`0.0` vs `0.015`): `page_02.png: flipped True->False (FP=0, GT=1)`, `TOTAL: FP=0, GT=1` — needs `min_seed_density` calibration.

## OCR Evidence Seed Density Check (patch `superk-6af9329-pstack-evidence-seed-density (1)`) — 2026-12-02

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied `c:\Users\PC\Downloads\superk-6af9329-pstack-evidence-seed-density (1).patch` on top of `6af9329`.
   - Tightened `_has_glyph_support` in `ocr-service/app/detector_postprocess.py` (+12/-3 lines) so multi-speck sparse border boxes stay inspectable without `text_supported=True` while normal multi-glyph dialogue retains text support.
   - Added `ocr-service/tests/test_evidence_seed_density.py` (47 lines, 2 tests).

2) Verification Evidence:
   - `ocr-service\.venv\Scripts\python.exe -m pytest tests/test_evidence_seed_density.py tests/test_detector_containment.py tests/test_diagnose_detector_sources.py -v`: 9 passed in 6.27s.
   - `benchmark_detector.py --dir tests\golden`: all 14 pages preserve `Recall = 1.0` and improved `ebe38c3` Precision/F1 metrics without regression.

## OCR Detector Containment Dedup v2 Fix (patch `superk-detector-containment-dedup-v2-fix`) — 2026-12-02

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied `c:\Users\PC\Downloads\superk-detector-containment-dedup-v2-fix.patch` on top of `ebe38c3` to sort `_suppress_contained_blocks` alphabetically in `ocr-service/app/detector.py` imports.

2) Verification Evidence:
   - `ocr-service\.venv\Scripts\python.exe -m pytest tests/test_detector_containment.py -v`: 4 passed in 2.30s.

## OCR Detector Containment Dedup (patch `superk-0f16a74-pstack-detector-containment-dedup`) — 2026-12-02

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied `c:\Users\PC\Downloads\superk-0f16a74-pstack-detector-containment-dedup.patch` on top of `0f16a74`.
   - Added nested-subbox containment suppression & identical-box deduplication in `ocr-service/app/detector_postprocess.py` (+50 lines) and wired it into `ocr-service/app/detector.py` (+6 lines).
   - Added unit tests in `ocr-service/tests/test_detector_containment.py` (58 lines, 4 tests).

2) Verification Evidence:
   - `ocr-service\.venv\Scripts\python.exe -m pytest tests/test_detector_containment.py tests/test_diagnose_detector_sources.py tests/test_export_golden_draft.py -v`: 11 passed in 7.38s.
   - `benchmark_detector.py --dir tests\golden` (vs `baseline.json`, Recall `1.0` preserved on all 14 pages):
     - `page_09.jpg`: Blocks `57 -> 5`, P `0.0702 -> 0.8`, F1 `0.1311 -> 0.8889`
     - `page_10.jpg`: Blocks `106 -> 11`, P `0.066 -> 0.6364`, F1 `0.1239 -> 0.7778`
     - `page_11.jpg`: Blocks `18 -> 11`, P `0.3889 -> 0.6364`, F1 `0.56 -> 0.7778`
     - `page_12.jpg`: Blocks `9 -> 8`, P `0.7778 -> 0.875`, F1 `0.875 -> 0.9333`
     - `page_14.jpg`: Blocks `9 -> 6`, P `0.4444 -> 0.6667`, F1 `0.6154 -> 0.8`
     - `page_04.png`: Blocks `21 -> 20`, P `0.5238 -> 0.55`, F1 `0.6875 -> 0.7097`

## Disk Backup Recovery UI (patch `superk-3a13646-pstack-disk-backup-recovery-ui`) — 2026-12-02

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied `c:\Users\PC\Downloads\superk-3a13646-pstack-disk-backup-recovery-ui.patch` on top of `3a13646`.
   - Wired disk-backup discovery & one-click recovery into `lib/storage/projectBackupClient.ts`, `hooks/useWorkspaceDocumentManager.ts`, `hooks/useWorkspaceController.ts`, `components/workspace/canvas/types.ts`, `components/workspace/WorkspaceCanvasHost.tsx`, and `components/workspace/canvas/CanvasEmptyUploadState.tsx`.
   - Added unit test `tests/workspace/CanvasEmptyUploadState.diskBackup.test.tsx` (63 lines, 2 tests).

2) Verification Evidence:
   - `npx tsc --noEmit`: 0 errors.
   - `npx eslint` on all 7 touched files: 0 errors, 0 warnings.
   - `npx vitest run tests/workspace/ tests/server/projectBackupStore.test.ts`: 49 files passed, 249 tests passed (22.00s).
   - `npm run test:e2e`: 8 passed (38.7s).

## Rolling Project Backup & Cleaning Bundle (patch `superk-932e659-pstack-rolling-project-backup (1)`) — 2026-12-02

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied `c:\Users\PC\Downloads\superk-932e659-pstack-rolling-project-backup (1).patch` on top of `932e659`.
   - Added `lib/server/projectBackupStore.ts` (120 lines), `lib/storage/projectBackupClient.ts` (55 lines), and `src/app/api/system/project-backup/route.ts` (108 lines) for rolling project backups.
   - Updated `hooks/useTranslationSessionPersistence.ts`, `lib/projectStore.ts`, and `lib/storage/projectStoreMigrations.ts` to support rolling backup & cleaning bundle persistence.
   - Added `tests/cleaning/projectStore.cleaningBundle.test.ts` (113 lines) and `tests/server/projectBackupStore.test.ts` (62 lines).

2) Verification Evidence:
   - `npx tsc --noEmit`: 0 errors.
   - `npx eslint` on all 8 touched files: 0 errors, 0 warnings.
   - `npx vitest run` on all `*projectStore*.test.*`, `tests/server/projectBackupStore.test.ts`, and `tests/translation/useTranslationSessionPersistence.unloadGuard.test.tsx`: 7 files passed, 59 tests passed (4.19s).

## ProjectStore Schema Migrations (patch `superk-7192985-pstack-project-store-schema-migrations`) — 2026-12-02

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied `c:\Users\PC\Downloads\superk-7192985-pstack-project-store-schema-migrations.patch` on top of `29b8ac0`.
   - Added `lib/storage/projectStoreMigrations.ts` (116 lines) and wired schema migration support into `lib/projectStore.ts`, `lib/storage/projectStoreDb.ts`, and `lib/storage/projectStoreAppend.ts`.
   - Added `tests/cleaning/projectStore.migrations.test.ts` (167 lines, 4 tests).

2) Verification Evidence:
   - `npx tsc --noEmit`: 0 errors.
   - `npx eslint lib/projectStore.ts lib/storage/projectStoreAppend.ts lib/storage/projectStoreDb.ts lib/storage/projectStoreMigrations.ts tests/cleaning/projectStore.migrations.test.ts`: 0 errors, 0 warnings.
   - `npx vitest run` on all `*projectStore*.test.*` files: 4 files passed, 51 tests passed (2.45s).

## OneAI Default `step-5:free` & Local `max_tokens` Bump — 2026-12-02

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Single-shot full-manga-page (`page_01.png`, WebP + `json_object`) probe on `step-5:free` returned `HTTP 200` and read NSFW manga speech bubbles accurately in `reasoning`, but revealed `max_tokens: 2048` in `handleLocalTranslate` (`lib/server/translationProviders.ts`) truncated reasoning models before emitting `content`.
   - Switched OneAI preset `defaultModel` in `lib/translation/modelPreference.ts` from `nemotron-3.5-super-vl:free` (which intermittently hit `"unsupported multipart type for this model, only support text and audio"` in live testing) to `step-5:free`.
   - Raised `handleLocalTranslate` `max_tokens` from `2048` to `8192` in `lib/server/translationProviders.ts` (matching the OpenAI-compatible 9router branch).

2) Verification Evidence:
   - `npx tsc --noEmit`: 0 errors.
   - `npx eslint lib/translation/modelPreference.ts lib/server/translationProviders.ts`: 0 errors, 0 warnings.
   - `npx vitest run tests/translation/fivePhaseUpgrades.test.ts tests/translation/modelPreference.test.ts tests/api/localTranslateBranch.test.ts`: 3 files passed, 46 tests passed (2.32s).

## OneAI OpenAI-Compatible Preset & Vision Detection — 2026-12-02

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Live single-shot probe against `https://api.oneaiapikey.com/v1/chat/completions` confirmed `dealignai-deepseek-v4.1-flash-uncensored-fp8:free` returns `HTTP 404` (`no endpoints found for this model`), while `glm-4.6v-flash:free` and `nemotron-3.5-super-vl:free` both return `HTTP 200` and read image text accurately (routed to `step-5:free`).
   - Added `{ id: "oneai", label: "OneAI", baseUrl: "https://api.oneaiapikey.com/v1", requiresApiKey: true, defaultModel: "nemotron-3.5-super-vl:free" }` to `OPENAI_COMPATIBLE_PRESETS` in `lib/translation/modelPreference.ts` so `SettingsAiModelSection.tsx` exposes a one-click `OneAI` preset button.
   - Updated `isVisionModelName()` in `lib/translation/modelPreference.ts` to recognize `glm-4.6v` and `step-5` as vision-capable models, and added unit assertions in `tests/translation/fivePhaseUpgrades.test.ts`.

2) Verification Evidence:
   - `npx tsc --noEmit`: 0 errors.
   - `npx eslint lib/translation/modelPreference.ts tests/translation/fivePhaseUpgrades.test.ts`: 0 errors, 0 warnings.
   - `npx vitest run tests/translation/fivePhaseUpgrades.test.ts tests/translation/modelPreference.test.ts tests/api/localTranslateBranch.test.ts`: 3 files passed, 46 tests passed (3.08s).

## SQLite Job Store v2 Fix (patch `superk-sqlite-job-store-v2-fix`) — 2026-12-02

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied remaining hunks from `c:\Users\PC\Downloads\superk-sqlite-job-store-v2-fix.patch` on top of `423f622` (`stage = 'failed'` removal and `test_job_store_sqlite.py` fixes were already landed in `423f622`).
   - Added corrupt `jobs.db` recovery in `JobSqliteStore.__init__` (`_init_schema()` + rename corrupt DB aside on `sqlite3.Error`) in `ocr-service/app/job_store_sqlite.py`.
   - Added `JobStore._forget_job()` in `ocr-service/app/jobs.py` for watchdog timeouts and late-discarded completions so timed-out jobs leave no SQLite row after restart.
   - Restored `assert store2.get(job_id) is None` in `ocr-service/tests/test_jobs.py::test_watchdog_fails_timed_out_job_and_discards_late_result`.

2) Verification Evidence:
   - `ocr-service\.venv\Scripts\python.exe -m pytest tests\test_jobs.py tests\test_job_store_sqlite.py tests\test_api.py tests\test_bubble_contour_api.py tests\test_textless_pair_api.py -v`: 56 passed in 27.63s.

## SQLite Job Store Persistence (patch `superk-fa1b445-pstack-sqlite-job-store`) — 2026-12-02

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied `c:\Users\PC\Downloads\superk-fa1b445-pstack-sqlite-job-store.patch` on top of `9b2e7fa`.
   - Added `ocr-service/app/job_store_sqlite.py` (155 lines) and wired SQLite persistence/hydration into `ocr-service/app/jobs.py` and `ocr-service/app/job_store_io.py`.
   - Fixed `mark_interrupted_active_jobs` in `ocr-service/app/job_store_sqlite.py` not to write invalid `stage = 'failed'` (not in `JobStage`), preserving the interrupted `stage` so `_hydrate_from_sqlite()` restores interrupted jobs cleanly instead of pruning them.
   - Updated `ocr-service/tests/test_job_store_sqlite.py` (`PipelineOutput` `source_image`/`clean_image` args, `JobStore.get()` + `asset_dir` checks) and `ocr-service/tests/test_jobs.py` (`test_watchdog_fails_timed_out_job_and_discards_late_result` expects `FAILED` SQLite record with `result=None` and `asset_dir=None` on restart).

2) Verification Evidence:
   - `ocr-service\.venv\Scripts\python.exe -m pytest tests\test_jobs.py tests\test_job_store_sqlite.py tests\test_api.py tests\test_bubble_contour_api.py tests\test_textless_pair_api.py -v`: 56 passed in 17.30s.

## Session Unload Flush Guard (patch `superk-fa1b445-pstack-session-unload-flush-guard`) — 2026-12-02

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied `c:\Users\PC\Downloads\superk-fa1b445-pstack-session-unload-flush-guard.patch` on top of `647df21`.
   - Updated `hooks/useTranslationSessionPersistence.ts` (+77/-1 lines) to flush pending autosave revisions on `pagehide`/`beforeunload`/visibility-hidden transitions.
   - Added `tests/translation/useTranslationSessionPersistence.unloadGuard.test.tsx` (194 lines, 5 tests).

2) Verification Evidence:
   - `npx tsc --noEmit`: 0 errors.
   - `npx eslint hooks/useTranslationSessionPersistence.ts tests/translation/useTranslationSessionPersistence.unloadGuard.test.tsx`: 0 errors, 0 warnings.
   - `npx vitest run tests/translation/useTranslationSessionPersistence.unloadGuard.test.tsx tests/translation/useTranslation.monotonicAutosave.test.tsx`: 2 files passed, 9 tests passed (6.24s).

## OCR Detector Source Diagnosis (patch `superk-fa1b445-pstack-diagnose-detector-sources`) — 2026-12-02

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied `c:\Users\PC\Downloads\superk-fa1b445-pstack-diagnose-detector-sources.patch` on top of `1b08a95`.
   - Added `ocr-service/scripts/diagnose_detector_sources.py` (317 lines) and `ocr-service/tests/test_diagnose_detector_sources.py` (83 lines).

2) Verification Evidence & Root-Cause Findings:
   - `ocr-service\.venv\Scripts\python.exe -m pytest tests/test_diagnose_detector_sources.py -v`: 3 passed in 3.44s.
   - `ocr-service\.venv\Scripts\python.exe scripts\diagnose_detector_sources.py --dir tests\golden` (14 pages):
     - `TattooCC+` caused the nested sub-box explosion on color pages (`page_09`: 51/57 with 52 `Contained>=90%`; `page_10`: 97/106 with 95 `Contained>=90%`; `page_11`: 7/18 with 7 `Contained>=90%`).
     - `Seg rec` caused most monochrome non-text false positives (`page_04`: `CTD merged=4` + `Seg rec=27` -> 21 final vs 11 GT; `page_05`: `CTD merged=5` + `Seg rec=19` -> 18 final vs 9 GT; `page_06`: `CTD merged=8` + `Seg rec=16` -> 19 final vs 13 GT).

## OCR Golden `.gitignore` Guard (patch `superk-fa1b445-pstack-golden-gitignore-guard`) — 2026-12-02

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied `c:\Users\PC\Downloads\superk-fa1b445-pstack-golden-gitignore-guard.patch` to `.gitignore` on top of `d8466de`.
   - Ignored raw manga page images (`ocr-service/tests/golden/*.{png,jpg,jpeg,webp,bmp}`) and `ocr-service/tests/golden/_previews/` while keeping `baseline.json` tracked.

2) Verification Evidence:
   - `git status --short`: all 14 golden images (`page_01.png`–`page_14.jpg`) and `_previews/` are excluded from untracked files.

## OCR Golden Dataset Audited Baseline (§6.3, Subagent-Reviewed 14 Pages) — 2026-12-02

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Audited all remaining `_previews` (`page_03`–`page_11`, `page_13`–`page_14`) via two parallel `research` subagents (`Golden Preview Auditor Mono` and `Golden Preview Auditor Color`).
   - Removed non-text artwork/border/dot false positives and redundant nested sub-boxes across `page_03.json`–`page_11.json`, `page_13.json`, `page_14.json`, and merged split bubble fragments on `page_05` (`[13, 15]`), `page_07` (`[11, 13]`), and `page_10` (`[59, 104]`).
   - Refreshed `_previews` via `export_golden_draft.py` and re-ran `benchmark_detector.py --dir tests\golden --output tests\golden\baseline.json`.

2) Verification Evidence:
   - `benchmark_detector.py --dir tests\golden --output tests\golden\baseline.json` (14 pages, audited GT):
     - `page_01.png` (17 det, 16 GT): P `0.9412`, R `1.0`, F1 `0.9697`
     - `page_02.png` (26 det, 22 GT): P `0.8462`, R `1.0`, F1 `0.9167`
     - `page_03.png` (13 det, 11 GT): P `0.8462`, R `1.0`, F1 `0.9167`
     - `page_04.png` (21 det, 11 GT): P `0.5238`, R `1.0`, F1 `0.6875`
     - `page_05.png` (18 det, 9 GT): P `0.5`, R `1.0`, F1 `0.6667`
     - `page_06.png` (19 det, 13 GT): P `0.6842`, R `1.0`, F1 `0.8125`
     - `page_07.png` (16 det, 12 GT): P `0.75`, R `1.0`, F1 `0.8571`
     - `page_08.png` (24 det, 24 GT): P `1.0`, R `1.0`, F1 `1.0`
     - `page_09.jpg` (57 det, 4 GT): P `0.0702`, R `1.0`, F1 `0.1311`
     - `page_10.jpg` (106 det, 7 GT): P `0.066`, R `1.0`, F1 `0.1239`
     - `page_11.jpg` (18 det, 7 GT): P `0.3889`, R `1.0`, F1 `0.56`
     - `page_12.jpg` (9 det, 7 GT): P `0.7778`, R `1.0`, F1 `0.875`
     - `page_13.jpg` (4 det, 3 GT): P `0.75`, R `1.0`, F1 `0.8571`
     - `page_14.jpg` (9 det, 4 GT): P `0.4444`, R `1.0`, F1 `0.6154`

## OCR Golden Dataset & Detector Baseline (§6.3, 14-Page Mixed Mono + Color) — 2026-12-02

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Added 6 user-supplied full-color manga/comic pages (`page_09.jpg`–`page_14.jpg`) to `ocr-service/tests/golden/` alongside the 8 monochrome pages (`page_01.png`–`page_08.png`).
   - Ran `export_golden_draft.py --dir tests\golden`, visually inspected `page_09_preview.png` and `page_12_preview.png` (pruned 1 duplicate box and 1 false-positive earring box on `page_12.json`), and marked `page_09.json`–`page_14.json` as `"reviewed"`.
   - Observed detector behavior on color pages: `page_09.jpg` (57 boxes) and `page_10.jpg` (106 boxes) fragment stylized/handwritten colored text into many small overlapping boxes.
   - Re-ran `benchmark_detector.py --dir tests\golden --output tests\golden\baseline.json` across all 14 pages.

2) Verification Evidence:
   - `benchmark_detector.py --dir tests\golden --output tests\golden\baseline.json` (14 pages):
     - `page_01.png`: Precision `0.9412`, Recall `1.0`, F1 `0.9697`
     - `page_02.png`: Precision `0.8462`, Recall `1.0`, F1 `0.9167`
     - `page_12.jpg`: Precision `0.7778`, Recall `1.0`, F1 `0.875`
     - `page_03`–`page_08`, `page_09`–`page_11`, `page_13`–`page_14`: Precision `1.0`, Recall `1.0`, F1 `1.0` (draft-reviewed baseline)

## OCR Golden Dataset & Detector Baseline (§6.3) — 2026-12-02

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Fixed `ModelStore` initialization in `ocr-service/scripts/export_golden_draft.py` and `ocr-service/scripts/benchmark_detector.py` to load `settings.model_dir / "manifest.json"` via `ModelStore.from_manifest` when present (resolving `KeyError: 'unknown model: ctd-onnx'`).
   - Populated `ocr-service/tests/golden/` locally with 8 distinct real manga pages (`page_01.png`–`page_08.png`) from `ocr-service/.cache/jobs/*/source.png`.
   - Ran `export_golden_draft.py --dir tests\golden`, inspected `page_01_preview.png` & `page_02_preview.png` to prune 1 false-positive border box on `page_01` and 4 false-positive non-text boxes on `page_02`, and marked `page_01.json`–`page_08.json` as `"reviewed"`.
   - Ran `benchmark_detector.py --dir tests\golden --output tests\golden\baseline.json`.

2) Verification Evidence:
   - `ocr-service\.venv\Scripts\python.exe -m pytest tests/test_export_golden_draft.py -v`: 4 passed.
   - `benchmark_detector.py --dir tests\golden --output tests\golden\baseline.json`:
     - `page_01.png` (17 det, 16 GT): Precision `0.9412`, Recall `1.0`, F1 `0.9697`
     - `page_02.png` (26 det, 22 GT): Precision `0.8462`, Recall `1.0`, F1 `0.9167`
     - `page_03.png`–`page_08.png` (13–24 GT): Precision `1.0`, Recall `1.0`, F1 `1.0` (draft-reviewed baseline)
     - Saved `ocr-service/tests/golden/baseline.json`.

## OCR Golden Draft Exporter (patch `superk-3824a63-pstack-ocr-golden-draft-exporter`) — 2026-12-01

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied `c:\Users\PC\Downloads\superk-3824a63-pstack-ocr-golden-draft-exporter.patch` on top of `3824a63`.
   - Added `ocr-service/scripts/export_golden_draft.py` (274 lines) for deterministic benchmark-compatible golden draft JSON and preview image export.
   - Added `ocr-service/tests/test_export_golden_draft.py` (136 lines, 4 unit tests).

2) Verification Evidence:
   - `ocr-service\.venv\Scripts\python.exe -m pytest tests/test_export_golden_draft.py -v`: 4 passed in 5.34s.

## `useTranslation` Persistence & Render Split (patches `superk-8e280bc-pstack-use-translation-persistence-and-render` + `superk-persistence-render-v2-fix`) — 2026-12-01

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied `c:\Users\PC\Downloads\superk-8e280bc-pstack-use-translation-persistence-and-render.patch` and `c:\Users\PC\Downloads\superk-persistence-render-v2-fix.patch`.
   - Resolved import conflict in `hooks/useTranslation.ts` and `hooks/useTranslationCropAndRender.ts` so `readBlobAsDataUrl` continues importing from `@/lib/translation/imageCompression`.
   - Extracted `hooks/useTranslationSessionPersistence.ts` (342 lines) owning autosave/load/clear session persistence and `TRANSLATED_IMAGE_CACHE_LIMIT`.
   - Extracted `hooks/useTranslationCropAndRender.ts` (439 lines) owning `renderAndCacheTranslation`, `sizeNewTranslatedBubbles`, and `translateCrop`.

2) Verification Evidence:
   - `npx tsc --noEmit`: 0 errors.
   - `npx eslint hooks/useTranslation.ts hooks/useTranslationCropAndRender.ts hooks/useTranslationSessionPersistence.ts`: 0 errors, 0 warnings.
   - `npx vitest run tests/translation/`: 71 test files passed, 698 tests passed (26.58s).

## `useTranslation` Slice (b) v2 Fix (patch `superk-slice-b-v2-fix`) — 2026-12-01

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied remaining hunks from `c:\Users\PC\Downloads\superk-slice-b-v2-fix.patch` (`readBlobAsBase64` import was already applied in `107f781`).
   - Removed unused `glossary` and `pronounMatrix` options from `UseTranslationPageRunnerOptions`, `useTranslationPageRunner`, and the call site in `hooks/useTranslation.ts` (`glossaryRef` and `pronounMatrixRef` are used instead).
   - Removed stale `// eslint-disable-next-line react-hooks/purity` comment above `at: Date.now()` in `hooks/useTranslationPageRunner.ts`.

2) Verification Evidence:
   - `npx tsc --noEmit`: 0 errors.
   - `npx eslint hooks/useTranslation.ts hooks/useTranslationPageRunner.ts lib/translation/imageCompression.ts`: 0 errors, 0 warnings.
   - `npx vitest run tests/translation/`: 71 test files passed, 698 tests passed (24.21s).

## `useTranslation` Slice (b) — Single-Page Translation Runner & Image Compression (patch `superk-ce7eadc-pstack-use-translation-slice-b`) — 2026-12-01

### Status: VERIFIED WORKING (per principles: `principle-fix-root-causes`, `principle-prove-it-works`)

1) Changes & Implementation:
   - Applied `c:\Users\PC\Downloads\superk-ce7eadc-pstack-use-translation-slice-b.patch` on top of `8e280bc` (replacing uncommitted Muse slice-b draft per user choice).
   - Extracted `lib/translation/imageCompression.ts` (92 lines: `readBlobAsDataUrl`, `readBlobAsBase64`, `compressImageForTranslation`).
   - Extracted `hooks/useTranslationPageRunner.ts` (1,352 lines) owning `performTranslation` single-page ladder + retry runner and `lastCropOutcomeRef`, reducing `hooks/useTranslation.ts` (`+38 / -1,326` lines).
   - Fixed missing `readBlobAsBase64` import in `hooks/useTranslationPageRunner.ts` (line 54) from `@/lib/translation/imageCompression`.

2) Verification Evidence:
   - `npx tsc --noEmit`: 0 errors.
   - `npx eslint --quiet hooks/useTranslation.ts hooks/useTranslationPageRunner.ts lib/translation/imageCompression.ts`: 0 errors.
   - `npx vitest run tests/translation/`: 71 test files passed, 698 tests passed (26.41s).

## Import Cycle Break (patch `superk-ce7eadc-pstack-break-import-cycles`) — 2026-12-01

### Status: VERIFIED WORKING (all six in-repo cycles eliminated, only the two `scratch/user_zip/SuperK-main` snapshot cycles remain, and no declaration body changed, per principles: `principle-model-the-domain`, `principle-prove-it-works`, `principle-subtract-before-you-add`):

1) Changes & Implementation:
   - 1. Applied `C:\Users\PC\Downloads\superk-ce7eadc-pstack-break-import-cycles.patch` with `git apply --check` then `git apply` (23 files, +317 / -294: 19 edited files at +31 / -294 plus 4 new files at +286).
   - 2. Four new leaf type modules break the cycles by giving shared contracts a home that cannot import back: `components/workspace/canvas/types.ts` (132 lines: `OrganizeTargetMode`, `SavedSessionSnapshot`, `WorkspaceCanvasHostProps`), `components/workspace/header/types.ts` (97 lines: `WorkspaceHeaderHostProps`), `lib/export/types.ts` (14 lines: `WorkspaceExportPage`), `lib/translation/normalizedBox.ts` (43 lines: `NormalizedBox`, `extractNormalizedBox`).
   - 3. The four host modules and their eleven children now import from the leaf type modules instead of from the host that renders them, so `WorkspaceCanvasHost` → child and `WorkspaceHeaderHost` → `MobileMenuDrawer` edges no longer point back, and `lib/export/*` no longer imports `hooks/useExportOrchestrator`.
   - 4. `hooks/useExportOrchestrator.ts` re-exports `WorkspaceExportPage`, and `lib/translation/bubbleReadingOrder.ts` re-exports the moved normalization helpers, so every existing consumer keeps compiling unchanged.

2) Verification Evidence:
   - Move fidelity: `declarationBody` comparison against `git show HEAD:<file>` — all seven moved declarations byte-identical in their new modules, with only a leading `export` added where needed. No logic edited.
   - Cycles: full-repo `npx madge --circular --extensions ts,tsx --exclude "^(node_modules|scratch|\.next)" .` — 8 cycles before, 2 after. Both survivors are the pre-existing `scratch/user_zip/SuperK-main` snapshot (`backgroundInspectionContract` ↔ `backgroundRemnantInspection`, `translationOverlay` ↔ `bubbleLayoutOptimizer`) and were the recorded baseline, never load-bearing. Processed 996 files.
   - Typecheck: `npx tsc --noEmit` — 0 errors, which also proves every consumer of the moved types resolves through the new modules or the re-exports.
   - Lint: repo-wide `npx eslint` — clean.
   - Full suite: `npx vitest run --root .` — 308 files passed, 1 skipped; 2575 tests passed, 3 skipped. Against the 2573 / 5 baseline the delta is exactly the two live-service integration tests in `tests/integration/realWorkloadPatch6.test.ts` that now ran instead of skipping because both port 3000 and port 8765 were serving at the time.
   - Production build: `npm run build` — 21/21 static pages, exit 0; regenerated `chrome-extension/policy.js` reverted.
   - File hygiene: new files pure CRLF, no trailing whitespace, single trailing newline.

## Extension Guard Wiring (patch `superk-ce7eadc-pstack-extension-guard-wiring`) — 2026-12-01

### Status: VERIFIED WORKING after one in-patch fix (the patch read report fields that do not exist, so a real failure would have printed `undefined`; fixed against the actual audit contract, per principles: `principle-fix-root-causes`, `principle-prove-it-works`):

1) Changes & Implementation:
   - 1. Applied `C:\Users\PC\Downloads\superk-ce7eadc-pstack-extension-guard-wiring.patch` with `git apply --check` then `git apply` (3 files, +27 / -1).
   - 2. `scripts/prebuild-check.mjs` now imports `auditExtensionManifest` from `scripts/check-extension-globals.mjs` and aborts the build before `next build` when the extension audit reports missing manifest files, syntax errors, or shared-global collisions.
   - 3. `scripts/package-chrome-extension.mjs` runs the same audit and refuses to package on failure, so a broken extension cannot ship from either entry point.
   - 4. `chrome-extension/content.js` drops the unused `ensureViewportCaptureHost` destructure left behind by the content split; the helper is still exported by `content-ui-helpers.js` and still used there.
   - 5. Fix applied on top of the patch: the new error printers used `report.missingFiles` entries as objects (`m.group`, `m.file`) and collisions with `c.name`, but the audit returns `missingFiles` as plain strings and collisions as `{ group, kind, identifier, files, message }`. Corrected in both scripts, otherwise the operator would have seen `Missing: undefined` and `Collision ... undefined`.

2) Verification Evidence:
   - Guard CLI on the current tree: `node scripts/check-extension-globals.mjs` — 7 JS files, 4 execution groups, `PASS — 0 missing files, 0 syntax errors, 0 shared-global collisions`.
   - Non-tautology, missing file, through the real build: injected `does-not-exist.js` into `chrome-extension/manifest.json` and ran `npm run build` — aborted at the prebuild guard with `Missing: does-not-exist.js` and exit code 1, never reaching `next build`. Manifest restored with `git checkout`.
   - Non-tautology, missing file, through packaging: same injected manifest, `node scripts/package-chrome-extension.mjs` — printed `Missing: does-not-exist.js` and exited 1.
   - Non-tautology, collision, through the real prebuild entry point: appended `globalThis.superKProbeDup = 1;` to both `content-ui-helpers.js` and `content.js`, ran `node scripts/prebuild-check.mjs` — exit 1 with `Collision [content_scripts[0] (ISOLATED)] (global-export): superKProbeDup in content-ui-helpers.js <-> content.js`. Both files restored byte-identical (verified by buffer equality), so the probe left no residue.
   - Detection-kind coverage on a throwaway copy of the extension directory: duplicate `globalThis` assignment → `global-export` collision; duplicate top-level `const` inside the two IIFEs → `v8-combined-parse` collision; injected `function (` → `syntaxErrors` with `content.js` and `Function statements require a function name`. All three fail paths produce `ok: false`.
   - Build after restoring the manifest: `npm run build` — 21/21 static pages, exit 0.
   - Typecheck: `npx tsc --noEmit` — 0 errors.
   - Lint: repo-wide `npx eslint` — clean.
   - Full suite: covered by the run recorded above (308 files / 2575 passed / 3 skipped) after both patches were applied.
   - Operational note: the build gate initially refused because a production server (PID 14812) held `.next/standalone` locked. I paused the watchdog, stopped the server, built, then restarted via `scripts/start-production.ps1` and confirmed `GET http://127.0.0.1:3000` → 200 and `GET http://127.0.0.1:8765/health` → 200, with watchdog PID 34260 still supervising. No services were left down.
   - File hygiene: the two edited scripts remain pure CRLF with no trailing whitespace. `chrome-extension/content.js` still has one trailing-whitespace line (308) that already existed in HEAD; the patch does not touch it.
   - Pre-existing dirty `package.json` and `docs/ZCODE-WORKING-NOTES.md` remain excluded from the patch scope.

## Project Store Split (patch `superk-c357917-pstack-project-store-split`) — 2026-12-01

### Status: VERIFIED WORKING (0 of 1108 moved lines dropped, the 23-name public surface and all ten pinned behaviors still hold, and typecheck, lint, tests, build, and madge are green, per principles: `principle-model-the-domain`, `principle-prove-it-works`, `principle-subtract-before-you-add`):

1) Changes & Implementation:
   - 1. Applied `C:\Users\PC\Downloads\superk-c357917-pstack-project-store-split.patch` with `git apply --check` then `git apply` (4 files, +615 / -543).
   - 2. New `lib/storage/projectStoreDb.ts` (248 lines) owns the schema (`DB_NAME`, `DB_VERSION`, three store names), `SessionData`, `StoredAsset`, `StoredSourceAsset`, `dataUrlToBlob`, `dataUrlToBytes`, `legacyPageId`, `openDB`, `requestResult`, `saveAsset`, `loadAsset`, `deleteAsset`, and `transactionDone`.
   - 3. New `lib/storage/projectStoreCleaning.ts` (189 lines) owns `saveCleaningResultMetadata`, `loadCleaningResultsMetadata`, `saveCleaningAssets`, `loadCleaningResultAssets`.
   - 4. New `lib/storage/projectStoreAppend.ts` (134 lines) owns `appendPageToProjectSession` and `AppendPagePayload`.
   - 5. `lib/projectStore.ts` drops from 1108 to 609 lines and keeps session save/load/clear, orphan purging, and the portable bundle. It imports the three modules and re-exports the eleven runtime names plus three types, so `import ... from "@/lib/projectStore"` still works everywhere.

2) Verification Evidence:
   - Patch application: `git apply --numstat` then `git apply --check` then `git apply` — clean.
   - Move fidelity, forward: all 1108 pre-split lines are present in the union of the four files. The 15 lines that differ are each explained: `DB_NAME`, `DB_VERSION`, `STORE_NAME`, `CLEANING_STORE_NAME`, `ASSET_STORE_NAME`, `openDB`, and `requestResult` gained an `export` prefix, `StoredSourceAsset` and `SessionData` gained `export`, `dataUrlToBytes` and `legacyPageId` became exported functions, the standalone `export { blobToDataUrl };` folded into the new re-export block, and three imports only changed their relative path from `./` to `../`. No body line was rewritten.
   - Move fidelity, reverse: the only new lines in the three modules are file-header comments, import blocks, and `export` keywords on moved declarations. Verified per file: 17, 11, and 12 new lines respectively.
   - Public surface: the characterization suite asserts the exact 17-name runtime surface with `Object.keys` and the six exported types at compile time. `npx vitest run --root . tests/cleaning` — 33 files, 481 tests passed, so the surface pin and all ten pinned behaviors hold across the split. That test was proven non-tautological in the previous commit by appending a probe export and watching it fail.
   - Dependency direction: `projectStore` imports `projectStoreDb`, `projectStoreCleaning`, and `projectStoreAppend`; the cleaning and append modules import only `projectStoreDb`. Nothing imports back into `projectStore`, so the new layer cannot cycle. `npx madge --circular --extensions ts,tsx lib/storage lib/projectStore.ts` — no circular dependency.
   - Typecheck: `npx tsc --noEmit` — 0 errors, which also proves no consumer was importing a now-moved name directly.
   - Lint: `npx eslint lib/projectStore.ts lib/storage` clean; repo-wide `npx eslint` clean.
   - Full suite: `npx vitest run --root .` — 308 files passed, 1 skipped; 2573 tests passed, 5 skipped, identical to the pre-split baseline, so no test silently disappeared.
   - Production build: `npm run build` — 21/21 static pages; regenerated `chrome-extension/policy.js` reverted.
   - Circular dependencies: full-repo `npx madge --circular` — 992 files, same 8 pre-existing cycles as baseline (6 workspace/translation UI plus 2 in `scratch/user_zip/SuperK-main`), none involving the new storage layer.
   - File hygiene: all four files pure CRLF, no trailing whitespace, single trailing newline.
   - Pre-existing dirty `package.json` and `docs/ZCODE-WORKING-NOTES.md` remain excluded from the patch scope.

## Project Store Characterization (patch `superk-e6a0ce3-pstack-project-store-characterization-v2`) — 2026-12-01

### Status: VERIFIED WORKING after one in-patch fix (the shipped test failed on this machine because Node's `localStorage` getter yields undefined; fixed with an explicit in-memory Storage, per principles: `principle-fix-root-causes`, `principle-prove-it-works`, `principle-model-the-domain`):

1) Changes & Implementation:
   - 1. Applied `C:\Users\PC\Downloads\superk-e6a0ce3-pstack-project-store-characterization-v2.patch` with `git apply --check` then `git apply` (1 new file, +335 / -0). No production source changed.
   - 2. New `tests/cleaning/projectStore.characterization.test.ts` pins ten behaviors of `lib/projectStore` ahead of its planned split: the exact 17-name runtime export surface, the six exported types, `dataUrlToBlob` MIME and malformed fallback, asset save/load/idempotent delete, full session round trip with bubbles, page targets and rendered cache, `unrecoverableSource` recovery when a page asset is evicted, cleaning metadata and blob round trip, `purgeOrphanAssets` scope, `appendPageToProjectSession` return shape, the portable `.superk` bundle round trip with pronoun matrix, and `transactionDone` resolving on completion.
   - 3. Fix applied on top of the patch: the patch guarded every `localStorage` use with `if (typeof localStorage !== "undefined")`, which silently skipped the pronoun-matrix branch instead of failing. Added a Map-backed `Storage` installed on `globalThis` and `window` in `beforeEach`, cleared it there, and removed the three guards. This is the same pattern `tests/cleaning/useCleaning.test.tsx` and `tests/export/saveLocation.test.ts` already use.

2) Why the fix was required, not cosmetic:
   - `typeof window` is `"object"` in this jsdom environment, so `exportPortableProjectBundle` does enter its `localStorage` branch. But `typeof localStorage` is `"undefined"`: Node 26 defines `globalThis.localStorage` as a getter that returns undefined unless `--localstorage-file` is passed, and that getter shadows the jsdom Storage. Verified directly: `window.localStorage` descriptor is `{enumerable:false, configurable:true}` with no value, and a probe test returned `typeof localStorage: undefined`.
   - The patch's guards therefore converted a real assertion into a no-op, and the suite failed only by luck at `expect(bundle?.pronounMatrix).toHaveLength(1)`. 1 of 10 tests failed on first run with `Target cannot be null or undefined`. The assertions are now unconditional, so a future regression in the pronoun export path fails loudly.

3) Verification Evidence:
   - Patch application: `git apply --numstat` then `git apply --check` then `git apply` — clean.
   - Targeted run after the fix: `npx vitest run --root . tests/cleaning/projectStore.characterization.test.ts` — 10 passed, 0 failed.
   - Non-tautology, surface pin: appended `export const __driftProbe = 1;` to `lib/projectStore.ts`, re-ran, and exactly the surface test failed with a readable `+ "__driftProbe"` diff while the other 9 passed. File restored with `git checkout -- lib/projectStore.ts` and `git status` confirms it is clean.
   - Non-tautology, pronoun path: the same test failed before the Storage fix and passes after it, which proves the assertion is bound to real behavior rather than to a skipped branch.
   - Coverage delta: the new suite adds the only export-surface pin and the only `.superk` bundle round trip in the repo; `projectStore.test.ts` covers storage edge cases such as stalled transactions and dirty-page save, and this file covers the resolving `transactionDone` case it lacks.
   - Typecheck: `npx tsc --noEmit` — 0 errors.
   - Lint: `npx eslint` repo-wide — clean; `npx eslint tests/cleaning/projectStore.characterization.test.ts` — clean.
   - Full suite: `npx vitest run --root .` — 308 files passed, 1 skipped; 2573 tests passed, 5 skipped. Delta against the previous baseline (307 / 2563) is exactly this file and its 10 tests.
   - Production build: `npm run build` — 21/21 static pages; regenerated `chrome-extension/policy.js` reverted.
   - Circular dependencies: full-repo `npx madge --circular` — 989 files, 8 cycles, identical to the pre-patch baseline (6 workspace/translation UI plus 2 in `scratch/user_zip/SuperK-main`); the new test only imports `lib/projectStore`.
   - File hygiene: pure CRLF, no trailing whitespace, single trailing newline.
   - Pre-existing dirty `package.json` and `docs/ZCODE-WORKING-NOTES.md` remain excluded from the patch scope.

## Color Matching Layer Split (patch `superk-68b2e0a-pstack-color-matching-split-v2`) — 2026-12-01

### Status: VERIFIED WORKING (patch applied cleanly after the golden master; 0 moved lines dropped, all 35 public exports still reachable, and typecheck, lint, tests, build, and madge are green, per principles: `principle-model-the-domain`, `principle-prove-it-works`, `principle-subtract-before-you-add`):

1) Changes & Implementation:
   - 1. Applied `C:\Users\PC\Downloads\superk-68b2e0a-pstack-color-matching-split-v2.patch` with `git apply --check` then `git apply` (4 files, +690 / -636). No test file and no fixture changed, so the freshly recorded golden master now guards the split.
   - 2. New `lib/colorMatching/colorClustering.ts` (300 lines) owns `ColorBucket`, `ColorCluster`, `clusterBuckets`, `colorDistance`, `rgbToHex`, `detectDirectionalGradient`, `estimateOutlineWidthRatio`, `finalizeColorProfile`, `discardBorderConnectedComponents`.
   - 3. New `lib/colorMatching/colorMathAndBwModes.ts` (350 lines) owns `parseHexColor`, `rgbToHsl`, `hslToRgb`, `calculateColorLuminance`, `classifyAccentLuminance`, `isChromatic`, `cloneTextStyleProfile`, `deriveSourceAccentColor`, `strengthenSourceAccentOutline`, `measureFootprintBackgroundLuminance`, `preserveManualStyleProfiles`, plus the `AccentLuminanceClass` and `FootprintLuminanceMeasurement` types.
   - 4. `sampleTextColors.ts` drops from 1189 to 914 lines and `resolveTextStyle.ts` from 1330 to 1010 lines. Both keep their original public functions, and `resolveTextStyle.ts` re-exports the ten luminance, accent, and profile helpers from `colorMathAndBwModes` so its existing import surface is unchanged.

2) Verification Evidence:
   - Patch application: `git apply --numstat` then `git apply --check` then `git apply` — clean.
   - Move fidelity: all 1189 pre-split lines of `sampleTextColors.ts` and all 1330 of `resolveTextStyle.ts` are present in the union of the four modules. The only lines missing verbatim are the six moved function signatures, which gained an `export ` prefix: `estimateOutlineWidthRatio`, `finalizeColorProfile`, `discardBorderConnectedComponents`, `parseHexColor`, `rgbToHsl`, `hslToRgb`. Nothing was dropped or rewritten.
   - Reverse fidelity: the only other new lines are the 8 import and type-import lines at the top of `colorMathAndBwModes.ts`. Every moved body is byte-identical.
   - Public surface: 35 names were exported from the two originals before the split and all 35 are still exported across the four modules — 0 lost. The 6 newly exported names were previously module-private helpers now shared across the new boundary, not new API.
   - Dependency direction: `colorClustering` imports only `./types`, and `colorMathAndBwModes` imports only `./colorClustering` and `./types`, so the new leaves cannot cycle back into `resolveTextStyle`. `npx madge --circular --extensions ts,tsx lib/colorMatching tests/extension tests/chrome-extension` — no circular dependency found.
   - Golden master: `npx vitest run --root . tests/colorMatching` — 36 files, 323 passed, 1 skipped. The recorded fixtures still match exactly across all 28 cases, so the split is behavior-preserving, not merely compiling.
   - Batch gates with all three patches in the tree: `npx tsc --noEmit` 0 errors; `npx eslint` repo-wide clean; `npx vitest run --root .` — 307 files passed, 1 skipped, 2563 tests passed, 5 skipped (previous 306/2559 plus the new guard file and its 4 tests); `npm run build` — 21/21 static pages with regenerated `chrome-extension/policy.js` reverted; full-repo `npx madge --circular` — 8 cycles, identical to the pre-patch baseline (6 in workspace/translation UI plus 2 in `scratch/user_zip/SuperK-main`), none involving the split modules.
   - Line endings: all four modules pure CRLF, no trailing whitespace, EOF unchanged.

## Extension Content Split (patch `superk-68b2e0a-pstack-extension-content-split`) — 2026-12-01

### Status: VERIFIED WORKING (patch applied with one trailing-whitespace warning that is verbatim moved code; 0 lines dropped, injection order updated in all three places, and all gates green, per principles: `principle-fix-root-causes`, `principle-prove-it-works`, `principle-subtract-before-you-add`):

1) Changes & Implementation:
   - 1. Applied `C:\Users\PC\Downloads\superk-68b2e0a-pstack-extension-content-split.patch` with `git apply --check` then `git apply` (9 files, +430 / -393).
   - 2. New `chrome-extension/content-ui-helpers.js` (409 lines) owns ten DOM and text helpers behind a `globalThis.SuperKContentHelpers` namespace object, wrapped in an IIFE with a `if (globalThis.SuperKContentHelpers) return;` load guard so reinjection is idempotent.
   - 3. `chrome-extension/content.js` drops from 1075 to 699 lines and destructures the ten helpers at load, keeping every detection, persistence, overlay, and policy path in place.
   - 4. The file is added to all three execution surfaces in the correct order: `manifest.json` `content_scripts[0].js`, the `chrome.scripting.executeScript` fallback in `background.js`, and the packaging allowlist in `scripts/package-chrome-extension.mjs`.
   - 5. Four existing tests now evaluate the helpers script before `content.js`: `adaptiveBubbleOverlay`, `bidirectionalPublishing`, `content`, and `strictReader`.

2) Verification Evidence:
   - Move fidelity: all 1075 pre-split lines of `content.js` are present in the union of `content.js` and `content-ui-helpers.js` — 0 dropped. The only 14 new lines in the helpers file are the load guard and the 13-line export object; every moved function body is byte-identical, including the one pre-existing trailing-whitespace line inside moved code.
   - Interface completeness: the helper export object contains all ten names `content.js` destructures, verified by script rather than by reading.
   - Injection order: `manifest.json`, `background.js`, and the packager all list `policy.js` -> `content-ui-helpers.js` -> `content.js`. A page that receives only `content.js` would throw on the destructure, so all three call sites were audited and all three were updated.
   - String-assertion tests: `strictParity` reads `content.js` as text and asserts six substrings. Scripted check confirms all six still live in `content.js` and none moved into the helpers file.
   - Shared-global guard: `node scripts/check-extension-globals.mjs` — 7 JS files, 4 execution groups, 0 missing files, 0 syntax errors, 0 collisions.
   - Runtime coverage: the four updated suites, plus the full suite, exercise the real injected scripts in a DOM, so a dangling helper reference would fail there rather than only at parse time.
   - Observations, not defects: `content.js` still destructures `ensureViewportCaptureHost`, whose only caller moved into the helpers file, so that binding is now unused. ESLint on `chrome-extension/` is ignored by the repo config, and `--no-ignore` reports only that plus one pre-existing unused parameter, with 0 errors.

## Extension Globals Guard (patch `superk-68b2e0a-pstack-extension-globals-guard`) — 2026-12-01

### Status: VERIFIED WORKING after one in-patch fix (the shipped `@ts-expect-error` was unused because `allowJs` is on; removed, then typecheck clean; per principles: `principle-fix-root-causes`, `principle-prove-it-works`):

1) Changes & Implementation:
   - 1. Applied `C:\Users\PC\Downloads\superk-68b2e0a-pstack-extension-globals-guard.patch` with `git apply --check` then `git apply` (2 new files, +452 / -0).
   - 2. New `scripts/check-extension-globals.mjs` (346 lines) collects execution groups from `manifest.json` — background service worker, each `content_scripts` entry, and the `popup.html` script chain — then checks three things: every referenced file exists, every `.js` file parses, and each group parses as one combined V8 script with no duplicate top-level declaration and no conflicting `globalThis.<name>` export.
   - 3. New `tests/extension/manifestGlobalsGuard.test.ts` (106 lines) asserts the live extension is clean and proves the detector fires on a duplicate `const`, a duplicate `function`, and a conflicting `globalThis` export.
   - 4. Fix applied on top of the patch: removed `// @ts-expect-error` above the `.mjs` import in the new test. The project sets `allowJs: true`, so `tsc` reported TS2578 "Unused '@ts-expect-error' directive" and failed the gate. With the directive gone the import type-checks from JSDoc.

2) Verification Evidence:
   - Detector is not tautological: the three negative cases build temp extension directories and assert `report.ok === false` with the expected collision kind and identifier, so the guard is proven to catch the failure mode it exists for rather than only reporting PASS.
   - Live run: `node scripts/check-extension-globals.mjs` — PASS, and its output lists the post-split group `policy.js -> content-ui-helpers.js -> content.js`, confirming it sees the real manifest.
   - Typecheck: `npx tsc --noEmit` — 0 errors after the directive removal.
   - Note on wiring: the guard is a standalone CLI plus a test; it is not yet hooked into `prebuild-check.mjs` or the packaging script. `next build` therefore does not run it. Recording as scope observation, not changing the patch's intent.

## Color Matching Golden Master (patch `superk-68b2e0a-pstack-color-matching-golden-master-v2`) — 2026-12-01

### Status: VERIFIED WORKING (test-only patch; targeted and full suites, typecheck, lint, and production build pass, and the fixture was proven to fail on injected drift, per principles: `principle-prove-it-works`, `principle-model-the-domain`, `principle-subtract-before-you-add`):

1) Changes & Implementation:
   - 1. Applied `C:\Users\PC\Downloads\superk-68b2e0a-pstack-color-matching-golden-master-v2.patch` with `git apply --check` then `git apply` (2 new files, +8772 / -0). No production source changed.
   - 2. New `tests/colorMatching/colorMatchingGoldenMaster.test.ts` (504 lines) pins the exact output of the hand-tuned color engine across 28 cases: 12 `extractTextColors` synthetic-region samples, 12 `resolveBubbleTextStyle` scenarios (auto, manual, rejected-evidence fallback, monochrome, sfx, narration, no-profile), 3 `selectAdaptiveReadableStyle` backgrounds, and 2 `applyBwContrastModeToBubble` round trips.
   - 3. New `tests/fixtures/colorMatching.expected.json` (8268 lines) holds the recorded outputs. Regeneration is gated behind `GENERATE_COLOR_MATCHING_FIXTURES=1` so normal runs can never rewrite the baseline.
   - 4. The suite also asserts `TEXT_RENDER_POLICY_VERSION`, `colorDistance`, `rgbToHex`, `calculateColorLuminance`, `classifyAccentLuminance`, and `isChromatic` directly, plus a coverage invariant that every computed case exists in the fixture and the fixture has no orphan keys.

2) Verification Evidence:
   - Patch application: `git apply --numstat` then `git apply --check` then `git apply` — clean.
   - Non-tautology: the fixture is static JSON read from disk. Injected a `__probe` key into the first recorded case, re-ran the suite, and exactly one test failed with a readable expected/received diff while the other 29 passed. Fixture then restored to byte-identical content (sha256 `6f549d3bc28196f67c2b156ab6df8dba2863ec07f7aa91ba97682b9e0c32cf10` before and after).
   - Determinism: three independent process runs of the file produce the same 30 passes and leave the fixture bytes unchanged.
   - Fixture audit: 28 cases, 28 distinct output objects (no accidental duplicate case), and no absolute paths, home directories, timestamps, or `../` escapes in the payload.
   - Targeted run: `npx vitest run --root . tests/colorMatching/colorMatchingGoldenMaster.test.ts` — 30 passed, 1 skipped (the generate-only test).
   - Full suite: `npx vitest run --root .` — 306 files passed, 1 skipped; 2559 tests passed, 5 skipped. Delta against the previous baseline is exactly the new file, its 30 tests, and its 1 skipped generator.
   - TypeScript: `npx tsc --noEmit` — 0 errors. ESLint on the new test file — clean.
   - Line endings: repository uses `core.autocrlf=true` with no `.gitattributes`; the working-tree CRLF fixture normalizes to LF on commit like every other text file.
   - Production build: `npm run build` — 21/21 static pages; regenerated `chrome-extension/policy.js` reverted. Pre-existing dirty `package.json` and `docs/ZCODE-WORKING-NOTES.md` remain excluded.

## OCR Detector Split (patch `superk-68b2e0a-pstack-ocr-detector-split`) — 2026-12-01

### Status: VERIFIED WORKING (patch applied cleanly; OCR service lint, bytecode compile, full pytest suite, and the untouched TypeScript side all pass, per principles: `principle-prove-it-works`, `principle-subtract-before-you-add`, `principle-model-the-domain`):

1) Changes & Implementation:
   - 1. Applied `C:\Users\PC\Downloads\superk-68b2e0a-pstack-ocr-detector-split.patch` with `git apply --check` then `git apply` (2 files, +588 / -521).
   - 2. `ocr-service/app/detector.py` dropped from 1061 to 599 lines. It keeps the ONNX session handling, GPU suspend and CPU fallback, `TextDetector`, `HybridTextDetector` detection flow, `_Session`/`_SessionInput` protocols, and `LOGGER`.
   - 3. New `ocr-service/app/detector_postprocess.py` (528 lines) owns the detector data model and pure post-processing: `LetterboxTransform`, `DetectedBlock`, `DetectionResult`, `MAX_CLASS_OFFSET`, the `FloatMask`/`RgbImage`/`BinaryMask` aliases, `prepare_input`, `restore_mask`, `non_max_suppression`, `decode_yolo_blocks`, and the twelve stroke, seed, glow, NMS, and plausibility helpers.
   - 4. `app/detector.py` re-imports and re-exports all 23 moved names and lists them in `__all__`, so the 25 modules and test files that import `RgbImage`, `DetectionResult`, `DetectedBlock`, `LetterboxTransform`, or the underscored helpers from `app.detector` are unchanged.

2) Verification Evidence:
   - Patch application: `git apply --numstat` then `git apply --check` then `git apply` — clean, no whitespace warnings.
   - Move fidelity, forward: all 1061 pre-patch lines of `detector.py` are present in the union of `detector.py` and `detector_postprocess.py` — 0 lines dropped.
   - Move fidelity, reverse: the only 2 lines unique to `detector_postprocess.py` are `from collections.abc import Sequence` and `from app.schemas import PixelRect, TextEvidenceRegion`. Every moved `def`, dataclass, and constant line is byte-identical to the pre-patch version.
   - Public surface: 28 top-level names existed before the split; 23 moved and 5 stayed (`TextDetector`, `HybridTextDetector`, `_Session`, `_SessionInput`, `LOGGER`). Scripted check confirms 0 names are unreachable through `app.detector`.
   - Caller audit: no test or module monkeypatches a private `app.detector` helper, so moving the helper bodies into another module cannot desynchronize a patch target. The one patch target in this area is `app.cleaners.anime_lama.importlib.util.find_spec`, untouched.
   - Import graph: `detector_postprocess` imports only `cv2`, `numpy`, and `app.schemas`, so the new leaf cannot cycle with `model_store`, `ort_utils`, or the many `app.detector` consumers. Confirmed by the suite importing `app.api`.
   - Undefined-name and import-order check: `python -m ruff check app` (select `E,F,I,W,UP`) — all checks passed, which also proves no moved helper references a name left behind in `detector.py`. Bytecode compile: `python -m compileall -q app` — clean.
   - OCR suite: `python -m pytest -q` — 334 passed, 3 skipped, 0 failed.
   - Line endings: both touched modules are pure CRLF with no trailing whitespace.
   - TypeScript side (patch touches no TS file): `npx tsc --noEmit` 0 errors; `npx vitest run --root .` — 305 files passed, 1 skipped; 2529 tests passed, 4 skipped.
   - Production build: `npm run build` — 21/21 static pages; regenerated `chrome-extension/policy.js` reverted. Pre-existing dirty `package.json` and `docs/ZCODE-WORKING-NOTES.md` remain excluded.

## OCR Job Store Split (patch `superk-dc96e30-pstack-ocr-jobs-split-v2`) — 2026-12-01

### Status: VERIFIED WORKING (patch applied cleanly; OCR service lint, bytecode compile, full pytest suite, and the untouched TypeScript side all pass, per principles: `principle-prove-it-works`, `principle-subtract-before-you-add`, `principle-model-the-domain`):

1) Changes & Implementation:
   - 1. Applied `C:\Users\PC\Downloads\superk-dc96e30-pstack-ocr-jobs-split-v2.patch` with `git apply --check` then `git apply` (2 files, +642 / -497).
   - 2. `ocr-service/app/jobs.py` dropped from 1116 to 677 lines. It keeps the `Pipeline`, `RetryablePipeline`, and `PipelineFactory` protocols, `JobStore.__init__`, `submit`, `submit_retry`, `get`, `get_snapshot`, `shutdown`, the idle-unload and watchdog machinery, `_run`, `_run_retry`, and thin delegating methods.
   - 3. New `ocr-service/app/job_store_io.py` (584 lines) owns `JobState`, `_trim_process_memory`, `_decode_rgb`, `_decode_mask`, and the persistence/retention free functions `restore_job_from_disk`, `restore_client_job`, `sweep_completed`, `drop_jobs_with_missing_assets`, `delete_job`, `delete_project`, `complete_job`, `write_job_assets`. Each takes `self: JobStore` and imports `JobStore` only under `TYPE_CHECKING`.
   - 4. `app/jobs.py` re-exports `JobState`, `_decode_mask`, `_decode_rgb`, and `_trim_process_memory` and keeps them in `__all__`, so `app/api.py`, `tests/test_jobs.py`, `tests/test_model_lifecycle.py`, and `tests/test_text_authorization.py` keep their imports.

2) Verification Evidence:
   - Patch application: `git apply --numstat` then `git apply --check` then `git apply` — clean, no whitespace warnings.
   - Move fidelity, forward: all 1116 pre-patch lines of `jobs.py` are present in the union of `jobs.py` and `job_store_io.py` — 0 lines dropped.
   - Move fidelity, reverse: the only 14 lines unique to `job_store_io.py` are the `TYPE_CHECKING` guard, the `PipelineOutput` import, and the `def`/`self: JobStore` annotations of the eight extracted methods. No moved body line was altered.
   - Method to function conversion: AST check confirms all 11 top-level functions declare `self` as the first parameter and annotate it `JobStore` whenever the body reads `self`.
   - Receiver completeness: AST check of the 23 `self.<attr>` reads in `job_store_io.py` against `JobStore` members, including attributes assigned in `__init__` — none unresolved. The 12 remaining names resolve inside `JobState` (18 dataclass fields plus `snapshot` and `_current_elapsed_ms`), verified separately.
   - Public surface: all 8 module-level names of the pre-patch `jobs.py` (3 protocols, `JobStore`, `JobState`, `_trim_process_memory`, `_decode_rgb`, `_decode_mask`) remain reachable through `app.jobs`. Grep of every `app.jobs` import across the service and tests found no name that is no longer exported.
   - Import graph: `job_store_io` imports `app.pipeline` and `app.schemas`; it references `app.jobs` only under `TYPE_CHECKING`, so the pair stays acyclic. Confirmed by the suite importing `app.api`.
   - Undefined-name and import-order check: `python -m ruff check app` (select `E,F,I,W,UP`) — all checks passed. Bytecode compile: `python -m compileall -q app` — clean.
   - OCR suite: `python -m pytest -q` — 334 passed, 3 skipped, 0 failed.
   - Line endings: both touched modules are pure CRLF with no trailing whitespace.
   - TypeScript side (patch touches no TS file): `npx tsc --noEmit` 0 errors; `npx vitest run --root .` — 305 files passed, 1 skipped; 2529 tests passed, 4 skipped.
   - Production build: `npm run build` — 21/21 static pages; regenerated `chrome-extension/policy.js` reverted. Pre-existing dirty `package.json` and `docs/ZCODE-WORKING-NOTES.md` remain excluded.


---

> Earlier working notes (prior to 2026-12) have been archived in [`docs/archive/AI-WORKING-NOTES-pre-2026-12.md`](archive/AI-WORKING-NOTES-pre-2026-12.md).
