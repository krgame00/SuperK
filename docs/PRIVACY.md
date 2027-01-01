# SuperK Manga Translator — Privacy & Data Governance Baseline

**Effective Date:** 2027-01-01  
**Policy Owner:** `@krgame00` (`.github/CODEOWNERS`)  
**Software License:** MIT License (`LICENSE`)  
**Scope:** Local-First Windows Studio (Next.js Standalone / Tauri v2), Self-Hosted Docker Compose, Chrome Extension MV3, and Optional Single-User Personal Cloud Mode (Vercel + Modal GPU T4).

> **Note:** This document describes technical data flows, storage boundaries, retention, and deletion controls implemented in SuperK. It is an engineering governance baseline—not legal advice or formal PDPA/GDPR certification. Anyone deploying SuperK beyond personal/household use is the Data Controller responsible for applicable legal review (e.g., Thailand PDPA B.E. 2562).

---

## 1. Zero-Tracking & Local-First Principles

- **No Cookies & No Analytics SDKs:** SuperK sets zero tracking cookies and bundles zero third-party analytics, advertising, or session-replay SDKs.
- **Self-Hosted Fonts & Disabled Telemetry:** Google Fonts are self-hosted via `next/font/google` at build time, and Next.js telemetry is disabled (`NEXT_TELEMETRY_DISABLED=1`).
- **Explicit Consent Controls:** Desktop batch-completion notifications are **off by default** (`superk:desktop-notifications = "0"`). Withdrawing consent immediately stops both Web `Notification` and desktop IPC delivery and records `{ policyVersion, purpose, granted, updatedAt, withdrawnAt }` in `superk:desktop-notifications-consent`.

---

## 2. Data Inventory, Storage Locations & Retention

| Category | Primary & Secondary Stores | Retention / Disposal |
| :--- | :--- | :--- |
| **Manga Images & Cleaned Assets** | Browser IndexedDB (`SuperKMangaTranslatorDB`), OCR disk cache (`.cache/jobs/<id>/` + SQLite `jobs.db` v3), local rolling snapshots (`saved_projects/auto-backup-*.superk`, max 3), Extension cache (`chrome.storage.local`, max 20 pages) | IDB & OCR project jobs: deleted on workspace clear (`DELETE /v1/projects/{projectId}`); Ephemeral OCR jobs & Modal Volume: `24h` sweep; Rolling disk backups: `DELETE /api/system/project-backup` removes `auto-backup-*` (never touches manual `.superk` exports); Extension cache: `7`-day TTL + popup **Clear Cache** button |
| **Translated Text, Glossary, Pronouns & Story Context** | IndexedDB `project_session`, scoped `localStorage` (`superk:story-context*`, `manga_glossary*`, `superk:pronoun-matrix*`) | Cleared on workspace reset (`handleClearAllPages`); included in portable `.superk` exports (`exportPortableProjectBundle`) |
| **Credentials & Tokens (BYOK)** | Tauri Desktop: OS Credential Store (`keyring`) for `gemini_api_key`; Web mode & optional remote cleaner secret / local engine key: `localStorage`; Extension secrets (`pairingToken`, `cloudAccessToken`, `apiKey`): strictly `chrome.storage.local` (never `chrome.storage.sync`); Server pairing token: `24h` TTL (rotatable via `POST /api/extension/pair`); `superk-gemini-state.json`: SHA-256 12-hex key hashes only | Removed immediately when cleared in Settings or uninstalled |
| **Non-Secret Extension Preferences** | `chrome.storage.sync` (`translationMode`, `serverUrl`, `targetLang`, `modelPreference`, `allowPreviewModels`, `cleanMode`) | Synced by Chrome user profile (contains zero secrets) |
| **Operational & Diagnostic Logs** | Client `superk_system_logs` (`7`-day TTL, max 100 stored), Server `logs/server.log` (`10 MB × 2` rotation), Runtime `.superk-runtime/*.log` (15 files max) | Redacted via `lib/logger/sanitize.ts` (API keys, Bearer/Basic headers, `*Token`/`*Secret`/`*Password`, emails, user home paths, sensitive URL query parameters, base64 data URLs); clearable via `DELETE /api/system/logs` and System Logs UI |

---

## 3. External Data Processors (User-Initiated Only)

External transfers occur **only** when the user explicitly triggers translation, quality review, story summarization, mask review, or configures a remote cleaner:

| Processor | Data Sent | Guidance for Sensitive Content |
| :--- | :--- | :--- |
| **Google Gemini API** (`generativelanguage.googleapis.com`) | Page/crop images, OCR/dialogue text, glossary, story summary | Use a **Paid API billing tier** when translating confidential/sensitive material so Google API terms exclude prompts/images from model training |
| **OpenAI-Compatible Providers** (Ollama local, LM Studio local, OpenRouter, Groq, Mistral, NVIDIA NIM, custom proxy) | Page images & translation prompts (only when selected by user) | Prefer local loopback engines (Ollama / LM Studio) for strictly offline translation |
| **Modal / Colab Remote Cleaner** (optional) | Manga page images & masks (only when configured) | Modal sets `SUPERK_MODAL_PROJECT_RETENTION_HOURS=24` and requires `SUPERK_CLEANER_SECRET` (fail-closed) |
| **Vercel** (optional Personal Cloud Mode) | Proxied HTTP requests & transient execution logs | Protected by `SUPERK_ACCESS_PASSWORD` (fail-closed) and `SUPERK_ALLOWED_HOSTS`; disk backups & system log routes return `403` |

---

## 4. User Data Rights Controls (Portability & Erasure)

- **Portable Export (`.superk`):** Export full or metadata-only JSON (`superk-project-v1`) including pages, translated bubbles, target identities, cleaning metadata, scoped pronoun matrix, glossary, and story context.
- **Erasure ("Clear Workspace"):** Clears IndexedDB (`project_session`, `assets`, `cleaning_results`), image layers, scoped `storyContext`/`glossary`/`pronounMatrix` keys, OCR project cache (`DELETE /v1/projects/{id}`), and managed rolling disk backups (`DELETE /api/system/project-backup`).
- **Extension Cache & Logs Erasure:** Use **"ล้างแคชภาพที่แปลแล้ว"** in the Chrome Extension popup and **"ล้าง Log"** in System Logs (`DELETE /api/system/logs`).
