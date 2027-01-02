# SuperK Manga Translator v0.2 — Release Plan, Rollout Strategy, Feature Flag Registry & Sign-Offs

**Version:** `0.2.1` *(supersedes tag `v0.2.0` @ `8925736` from 2026-12-20 to avoid tag collision)*  
**Effective Date:** 2027-01-01  
**Supersedes:** `docs/archive/release-plan-electron-2026-09-10.md` (Electron portable plan)  
**Target Platforms:**
1. **Local-First Windows Studio:** Next.js 16 Standalone + FastAPI OCR (`DirectML`/CPU) + Tauri v2 Desktop (`src-tauri/`) + Chrome Extension MV3
2. **Docker Compose Self-Hosted:** `docker-compose.yml` with persistent volumes + hash-pinned Python 3.12 lockfile
3. **Personal Cloud Mode (Single-User):** Vercel (`SUPERK_DEPLOY_MODE=cloud`) + Modal T4 GPU (`ocr-service/modal_app.py`)

---

## 1. Mandatory Release Gates

| Gate | Requirement | Verification Command / Record |
| :--- | :--- | :--- |
| **G-01 Static & Quality** | `tsc`, `eslint`, `madge` (0 cycles), `check-file-size` (`< 600` lines), `ruff` | `npx tsc --noEmit && npm run lint && node scripts/check-file-size.mjs && npx madge --circular ...` |
| **G-02 Automated Tests & Build** | Vitest, Python `pytest` (including `test_openapi_contract.py` & `test_restore_drill.py`), Rust `cargo test`, Playwright E2E, `npm run build`, Docker build | GitHub Actions CI 6/6 jobs green on candidate SHA |
| **G-03 Security & Dependencies** | Security Code Review covering candidate SHA + `npm audit --omit=dev`, `pip-audit`, `cargo audit` = 0 unmitigated high/critical | `SECURITY-CODE-AUDIT.md` (including Delta Review) + CI `dependency-audit` |
| **G-04 Durability & Recovery** | Automated restore drill passed (full + metadata-only `.superk` + SQLite corruption quarantine) | `tests/storage/restoreDrill.test.ts` + `ocr-service/tests/test_restore_drill.py` |
| **G-05 Operations** | `CODEOWNERS`, `docs/RUNBOOK.md`, rollback artifact retention (`.next/standalone.prev`), healthchecks active | Repo verification + `scripts/rollback-production.ps1` |

### Open P1 Release Rule
- **P0 findings:** Zero tolerance — always block release (`NOT READY`).
- **P1 findings:** Must be resolved prior to release unless a **documented Bounded Exception** specifies: exact scope (e.g., Local Single-User Only), owner, mitigation, and expiry date (`<= 30 days`).

---

## 2. Rollout Strategy & Stop Thresholds

1. **Stage 0 — Local Dogfooding (Owner Workstation):**
   - *Cohort:* Developer workstation (Windows 11 + Tauri v2 + Chrome Extension).
   - *Observation Window:* 24 hours across at least 1 real multi-page manga chapter (clean, MaskEditor SFX proposal, translate, export, reload).
   - *Stop Threshold:* Any data loss, unhandled 5xx, recall regression on Golden 14 pages (`Recall < 1.0`), or Tauri IPC failure.
2. **Stage 1 — Personal Cloud Mode (Optional, Single-User):**
   - *Cohort:* Owner personal mobile/remote access (`SUPERK_DEPLOY_MODE=cloud`, Basic Auth).
   - *Expansion Criteria:* Stage 0 green + Modal `/health` & `/v1/models/status` verified + Vercel payload limit verified for typical manga page sizes.
   - *Observation Window:* 48 hours.
   - *Stop Threshold:* Any `401`/`503` auth failure with valid token, Modal crash loop, or unrecoverable job state.
3. **Rollback Authority:** `@krgame00` has immediate authority to trigger rollback per `docs/RUNBOOK.md` Section 4.

---

## 3. Feature Flag & Runtime Toggle Registry (`PR-F08`)

| Flag / Toggle | Default | Cohort | Owner | Off-State Evidence | Expiry / Cleanup Plan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `SUPERK_DEPLOY_MODE` | `""` (local) | `"cloud"` on Vercel | `@krgame00` | `tests/server/cloudModeSecurity.test.ts` | Permanent platform switch |
| `SUPERK_GEMINI_IMAGE_ROUTER` | `"fixed"` | Opt-in `"dynamic"` | `@krgame00` | `tests/translation/dynamicRoutingRoutes.test.ts` | Review Q1 2027 after real manga image validation; remove `"fixed"` or `"dynamic"` after decision |
| `SUPERK_ENABLE_ADAPTIVE_ROI_V2` | `"0"` (off) | Experimental only (off on DirectML) | `@krgame00` | `ocr-service/tests/test_adaptive_scope.py` | **Retire by 2027-03-31** if still slower than full-page LaMa |
| `SUPERK_DISABLE_ADAPTIVE_ROI` | `""` | Legacy kill-switch | `@krgame00` | `batched_cleaner.py:73` | **Remove alongside `SUPERK_ENABLE_ADAPTIVE_ROI_V2` by 2027-03-31** |
| `SUPERK_CACHE_ROOT` | `""` (repo `.cache`) | Local power-users relocating cache | `@krgame00` | `scripts/service-start.ps1`, `ocr-service/run.ps1` | Permanent opt-in storage switch |
| `SUPERK_FORCE_CPU` / `SUPERK_ENABLE_TENSORRT` | `""` (auto GPU) | Hardware troubleshooting | `@krgame00` | `ocr-service/tests/test_detector.py` | Permanent hardware switch |
| `SUPERK_REQUIRE_CLEANER_SECRET` | `false` (local) / `true` (Modal) | Cloud / remote OCR | `@krgame00` | `ocr-service/tests/test_cleaner_secret.py` | Permanent security switch |
| Optional `text_vs_artwork.onnx` | Auto-load if present | Local Windows `.venv` | `@krgame00` | `ocr-service/tests/test_text_artwork_classifier.py` | Evaluate adding to Modal volume in v0.3 |
| `superk:sfx-policy` (Client) | `"safe"` | User preference (`"all-text"`) | `@krgame00` | `ocr-service/tests/test_pipeline.py` | Permanent user setting |

---

## 4. Documented Bounded P1 Exceptions (`<= 30 Days` — Local-First Single-User Scope)

| Finding ID | Scope of Exception | Owner | Mitigation in Place | Approved Date | Expiry Date |
| :--- | :--- | :---: | :--- | :---: | :---: |
| **`WA-F02` (`PR-F04`)** | **Local-First Single-User Studio & Single-User Personal Cloud Only** *(Multi-user SaaS out of scope for v0.2)* | `@krgame00` | `ServerEphemeralStore` pluggable interface ready (`setServerEphemeralStore()`); `publish-back` & `authRateLimit` share store; Modal `max_containers=1` bounded for personal use | `2026-12-31` | **`2027-01-30`** |
| **`WA-F03` (External Cloud Uptime Alert)** | **Local-First Single-User Studio Only** *(External HTTP uptime alert required before unattended Cloud exposure)* | `@krgame00` | Local `scripts/production-watchdog.ps1` supervises `:3000` & `:8765`; FastAPI emits structured JSON request logs with `request_id` & `elapsed_ms`; `docs/RUNBOOK.md` active | `2026-12-31` | **`2027-01-30`** |

---

## 5. Mandatory Release Sign-Offs (Local-First Single-User Studio `v0.2.1`)

| Role | Owner | Candidate SHA / Verified CI Run | Status | Date |
| :--- | :--- | :---: | :---: | :---: |
| Engineering Lead | `@krgame00` | `4990525` (CI Run `53147247625` **6/6 green**, tag `v0.2.1` published) | **Approved** | `2027-01-01` |
| Security Reviewer | `@krgame00` | `4990525` (Delta SCR §12 + `SECURITY.md` + CI `dependency-audit` **0 vulns**) | **Approved** | `2027-01-01` |
| QA / Product Owner | `@krgame00` | `4990525` (Vitest + Pytest + E2E + Cargo + Win scripts + A11y/Privacy/BL/Cost) | **Approved** | `2027-01-01` |
| Operations / Release Owner | `@krgame00` | `4990525` (tag `v0.2.1` Latest Release + Bounded Exceptions `WA-F02`/`WA-F03`) | **Approved** | `2027-01-01` |

> **Post-`4990525` Delta Status (`8fd47fc` + `2027-01-02` working tree):** Delta SCR Round 3 recorded in `SECURITY-CODE-AUDIT.md` §13 (`RA2-F01`–`RA2-F07` remediated locally). Fresh GitHub Actions CI `6/6` verification for `8fd47fc` (`@v7` actions) and the `2027-01-02` fixes is pending next push.

---

## 6. Security & Operational Evidence Renewal Schedule (`SEC-F05`)

| Control / Evidence | Owner | Latest Verified Date | Renewal Cadence / Trigger | Next Scheduled Review |
| :--- | :---: | :---: | :--- | :---: |
| **Security Code Review / Delta SCR** (`SECURITY-CODE-AUDIT.md`) | `@krgame00` | `2027-01-02` (Delta §13 local; baseline `4990525` / `v0.2.1`) | Every minor release or security-boundary PR | Next push / minor release |
| **3-Ecosystem Dependency Audit** (`ci.yml` + `CVE-2026-137940` exception) | `@krgame00` | `2027-01-01` (CI `53147247625`) | Every code push + monthly exception review | **`2027-02-01`** |
| **Backup & Restore Drill** (`restoreDrill.test.ts` + `test_restore_drill.py`) | `@krgame00` | `2027-01-01` | Every minor release & schema change | Next minor release |
| **Bounded Exceptions (`WA-F02`, `WA-F03`)** | `@krgame00` | `2026-12-31` | Hard max `30` days (renew or remediate) | **`2027-01-30`** |
| **Credential Rotation Tabletop (`docs/RUNBOOK.md` §6)** | `@krgame00` | `2027-01-01` | Semi-annual or post-incident | **`2027-07-01`** |
