# Security Policy — SuperK Manga Translator

**Effective Date:** 2027-01-01  
**Security Owner:** `@krgame00` (`.github/CODEOWNERS`)

## 1. Supported Versions

| Version | Supported | Notes |
| :--- | :---: | :--- |
| **`0.2.x`** (`0.2.1`) | Yes | Active Local-First Studio (Next.js Standalone, Tauri v2, Docker) + Optional Single-User Personal Cloud |
| `< 0.2.0` | No | Legacy Electron packaging is deprecated (`ADR-0022`) |

## 2. Reporting a Vulnerability

- Report suspected security vulnerabilities privately via GitHub Security Advisories on `krgame00/SuperK` or directly to `@krgame00`.
- **Do not** include live API keys, `SUPERK_ACCESS_PASSWORD`, `SUPERK_CLEANER_SECRET`, or user images in public issues.
- **Triage & Response Target:** Initial acknowledgment within `48` hours; critical/P0 issues (`SSRF`, auth bypass, arbitrary file deletion/write) prioritized immediately.

## 3. Security Architecture Boundaries

- **Local-First Single-User Default:** Loopback-only (`127.0.0.1:3000` / `:8765`), Tauri v2 loopback ACL (`src-tauri/capabilities/default.json`), OS Credential Store (`keyring`) for Desktop `gemini_api_key`.
- **Secondary Client Secrets Disclosure:** Optional browser-mode keys (`superk:remote-cleaner-secret` and `superk:model-preference` `local.apiKey`) are stored in browser `localStorage` and excluded from `chrome.storage.sync`; treat shared machines accordingly.
- **Personal Cloud Mode (`SUPERK_DEPLOY_MODE=cloud`):** Protected by fail-closed HTTP Basic Auth / `x-superk-access-token` (`SUPERK_ACCESS_PASSWORD`), `SUPERK_ALLOWED_HOSTS`, `403` admin route blocking, anti-spoof rate limiting (`SUPERK_TRUST_PROXY_HEADERS=0` default), and fail-closed Modal `SUPERK_CLEANER_SECRET`.

## 4. Supply-Chain Governance & Model License Separation (`SEC-F03`)

- **Maintenance Cadence:** Monthly dependency audit review across Node.js (`npm audit --omit=dev`), Python (`pip-audit` on `requirements*.lock`), and Rust (`cargo audit` on `src-tauri/Cargo.lock`), plus automated CI enforcement on every code push.
- **Active Exception Register:**
  - `CVE-2026-137940` (`pillow==13.0.0`, `PIL.ImageMath` unreachable — 0 imports in `ocr-service/`): Owner `@krgame00` | **Next Review:** `2027-02-01` (remove ignore once upstream fix ships).
  - `GHSA-wp8c-jm64-5g84` (`parse5@8.0.1` via dev-only `jsdom@30.0.1` — unreachable in production): Owner `@krgame00` | **Next Review:** `2027-02-01`.
- **Model License Separation Notice:** SuperK source code is licensed under `MIT` (`LICENSE`). Baseline neural weights (`ctd.onnx`, `aot_folded.onnx` in `ocr-service/models/manifest.json`) are `GPL-3.0-only` and are downloaded separately at runtime by the user (`install_models.py` / Modal volume), not vendored into the MIT source repository. Before bundling GPL weights inside a redistributed binary installer, perform a dedicated license compliance review.

## 5. Security Evidence Renewal Schedule (`SEC-F05`)

| Evidence Artifact | Owner | Renewal Cadence / Trigger |
| :--- | :---: | :--- |
| **Security Code Review / Delta SCR (`SECURITY-CODE-AUDIT.md`)** | `@krgame00` | Every minor release or any PR touching `src/proxy.ts`, `lib/server/*`, `ocr-service/app/api*`, `src-tauri/`, or `chrome-extension/` |
| **3-Ecosystem Dependency Audit (CI `dependency-audit`)** | `@krgame00` | Every code push + monthly review of exception register (`Next Review: 2027-02-01`) |
| **Backup & Restore Drill (`restoreDrill.test.ts` + `test_restore_drill.py`)** | `@krgame00` | Every minor release and any schema migration (`jobs.db` / `.superk`) |
| **Emergency Credential Rotation SOP (`docs/RUNBOOK.md` §6)** | `@krgame00` | Semi-annual tabletop review + after any real or suspected leak |
| **Bounded P1 Exceptions (`docs/plans/release-plan-v0.2.md` §4)** | `@krgame00` | Hard maximum `30` days (`WA-F02`/`WA-F03` expire `2027-01-30`) |
