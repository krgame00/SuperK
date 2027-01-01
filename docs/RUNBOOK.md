# SuperK Manga Translator — Production Operations & Incident Runbook

**Effective Date:** 2027-01-01  
**Owner:** `@krgame00` (`.github/CODEOWNERS`)  
**Scope:** Local Windows Studio (Standalone / Tauri v2), Docker Compose, and Personal Cloud Mode (Vercel + Modal GPU T4)

---

## 1. Recovery Objectives (RTO / RPO), SLI/SLO Targets & Backup Policy

| Persistent Store | Target RPO | Target RTO | Backup Mechanism |
| :--- | :---: | :---: | :--- |
| **Local Project Session (IndexedDB + `saved_projects/`)** | `<= 30s` (autosave + rolling backup) | `< 5 min` | Atomic rolling `.superk` snapshots (3 generations). Chapters `<= 6 MB` save full images; chapters `> 6 MB` automatically fall back to `metadata-only` `.superk` (pages, bubbles, pronouns, cleaning metadata). |
| **Personal Cloud Project Session (Browser IndexedDB)** | User manual export interval | `< 5 min` (from `.superk`) | Server disk backup disabled (`403`) by design; UI alerts user once to export `.superk` manually. |
| **OCR SQLite (`jobs.db` v3) + Disk Assets** | Ephemeral job cache (24h retention) | `< 2 min` | Corrupt `jobs.db` is auto-quarantined to `jobs.db.corrupt-<stamp>` and re-initialized at `user_version = 3` (with durable `idempotency_key`); client restores active jobs via `POST /v1/jobs/restore`. |
| **Docker Compose Volumes** | Persistent across container recreates | `< 3 min` | Named volumes: `superk_saved_projects`, `superk_ocr_cache`, `superk_ocr_models`. |

### Service Level Indicators (SLI) & Objectives (SLO) *(Internal Objectives — No External SLA)*

| Journey | SLI Formula (Exclusions) | Internal SLO (28-Day Window) | Error Budget Policy |
| :--- | :--- | :---: | :--- |
| **OCR Cleaning (`POST /v1/jobs`)** | `succeeded within <= 60s` / `all valid jobs` *(excl. `400`/`413`/`415`/`499` user cancel)* | **99.0%** (Local) / **98.0%** (Personal Cloud) | Pause feature changes and investigate OCR worker/GPU logs if budget exhausted |
| **AI Translation (`POST /api/translate`)** | `HTTP 200 valid target-script JSON` / `all valid requests` *(excl. `400` invalid input, `429` user key quota, `499` cancel)* | **98.5%** | Review Gemini router fallback health & prompt validator logs |
| **OCR Readiness (`GET /v1/ready`)** | `HTTP 200 ready=true` / `all readiness probes` | **99.5%** (Local) / **99.0%** (Personal Cloud) | Investigate SQLite health, queue saturation (`active_jobs >= max_queued_jobs`), or GPU suspension |

---

## 2. Health Checks, Readiness & Recommended Monitoring

- **Web Frontend:** `GET http://127.0.0.1:3000/` (Local) or `GET https://<vercel-domain>/` (Cloud: expect `401` unauthenticated, `200` with Basic Auth).
- **OCR Liveness:** `GET http://127.0.0.1:8765/health` and `GET /v1/health` (expect `200 {"status":"ok"}`).
- **OCR Readiness:** `GET http://127.0.0.1:8765/v1/ready` (checks SQLite `SELECT 1` + queue capacity; returns `200` when ready or `503` with `Retry-After: 5` when DB fails or queue is saturated).
- **Model/GPU & Saturation Status:** `GET /v1/models/status` (pass `x-superk-cleaner-secret` when configured; exposes `active_jobs`, `max_queued_jobs`, `neural_breaker_open`, `parity_warnings`).
- **Local Watchdog:** `scripts/production-watchdog.ps1` supervises `:3000` and `:8765`, logging to `.superk-runtime/watchdog-*.log` and alerting via Windows popup + `.superk-runtime/watchdog-gave-up.txt` (plus optional `SUPERK_WATCHDOG_WEBHOOK_URL` JSON POST) if 5 restarts occur within 10 minutes.
- **Cloud Uptime Monitor (Recommended):** Configure an external HTTP monitor (e.g., UptimeRobot / Better Stack) every 5 minutes against Modal `GET /v1/ready` (or `/health`) and Vercel `GET /`.

---

## 3. Incident Response Playbooks

### Incident A: OCR Sidecar Hang / `503 Service Unavailable`
1. **First Symptom:** Cleaning jobs stay queued or return `503` / timeout.
2. **Triage:**
   - Local: Check `SystemLogsModal` or `.superk-runtime/ocr-error-*.log`; probe `curl http://127.0.0.1:8765/health`.
   - Cloud (Modal): Check `modal app logs superk-ocr-service`; note `max_containers=1` serializes concurrent jobs.
3. **Recovery:**
   - Desktop (Tauri): Click **กู้คืน Cleaner** (`desktop_restart_ocr`).
   - Local Standalone: Run `powershell -ExecutionPolicy Bypass -File scripts/stop-services.ps1` then `scripts/start-production.ps1`.
   - Docker: `docker compose restart backend`.
   - Modal: Re-deploy or rollback via `modal app rollback superk-ocr-service`.
4. **Verification:** `GET /health` returns `200 {"status":"ok"}` and a 1-page test clean completes cleanly.

### Incident B: Gemini Translation `429 Quota Exceeded` or `5xx`
1. **First Symptom:** Translation banner shows quota cooldown or upstream error.
2. **Triage:** Check error code (`QUOTA_EXCEEDED`, `MODEL_UNAVAILABLE`, `SAFETY_BLOCKED`) in `TranslationDiagnosticModal` and server logs (`logs/`).
3. **Recovery:**
   - Add backup Gemini API keys (up to 10 keys) in Settings for automatic key rotation.
   - Wait for cooldown countdown and click targeted retry for the failed page group.
   - Confirm `SUPERK_GEMINI_IMAGE_ROUTER` remains on verified `"fixed"` (`requestGemini()`) baseline.
4. **Verification:** Translate 1 test page and confirm Thai output renders without fallback errors.

### Incident C: Browser IndexedDB Wiped or Corrupted `jobs.db`
1. **First Symptom:** Workspace opens empty after browser data reset or OCR startup reports SQLite error.
2. **Recovery (Project Session):**
   - Local: Click restore from latest rolling snapshot (`GET /api/system/project-backup?latest=1` from `saved_projects/auto-backup-*.superk`) or import a manual `.superk` file.
   - Note: If the latest snapshot is `metadata-only` (`> 6 MB` volume), re-import original page images to restore image pixels alongside recovered translations.
3. **Recovery (`jobs.db`):** Restart `ocr-service`; `JobSqliteStore` automatically quarantines `jobs.db.corrupt-*` and initializes a fresh WAL `user_version = 3` DB.
4. **Verification:** Reload page, confirm bubble count and page order match pre-incident state.

---

## 4. Coordinated Deployment & Rollback SOP

### Deployment Order
1. **Backend (`ocr-service` / Modal / Docker)** first (additive `/v1/*` compatible, verified by `test_openapi_contract.py`).
2. **Frontend (Vercel / Local Standalone)** second after backend `/health` is `200`.
3. **Desktop (Tauri v2) & Chrome Extension** last (preserve 1-release additive compatibility per `ADR-0022`).

### Fast Rollback Procedures
- **Local Standalone (`< 30s`):** Run `powershell -ExecutionPolicy Bypass -File scripts/rollback-production.ps1` to swap `.next/standalone.prev` back into `.next/standalone` and restart.
- **Vercel:** Re-assign production alias to the previous immutable Deployment ID in Vercel Dashboard.
- **Modal:** Run `modal app rollback superk-ocr-service` (or deploy previous tagged commit; `jobs.db` v3 additive columns and `models_volume` remain backwards-compatible).
- **Docker Compose:** `git checkout <prev-tag> && docker compose up -d --build` (named volumes preserve `saved_projects`, `.cache`, and `models`).

---

## 5. Fair-Use Rate Limits & Lockout Recovery Policy (`PD-01` / `BL-F05`)

- **Default Limits:**
  - `/api/translate`, `/api/translation-review`: `60` req/min per client key (override via `SUPERK_AI_RATE_LIMIT_MAX` / `SUPERK_AI_RATE_LIMIT_WINDOW_MS`)
  - `/api/mask-review`, `/api/translate/models`, `/api/translate/local-models`, `/api/translate/validate-key`: `30` req/min
  - `/api/story-summary`: `20` req/min
  - Cloud Mode Auth (`src/proxy.ts`): `20` failed attempts per `5`-minute sliding window (`429 AUTH_RATE_LIMITED` + `Retry-After`)
- **Trusted Proxy Rule:** Client identity uses `x-vercel-forwarded-for` / `cf-connecting-ip` / rightmost `x-forwarded-for`. `x-real-ip` is ignored unless `SUPERK_TRUST_PROXY_HEADERS=1` is set on self-hosted reverse proxies.
- **Reviewer & False-Block Recovery:** `@krgame00` owns rate-limit review. If a legitimate single-user burst hits `429`, wait for the `Retry-After` seconds header (max `60s` for AI routes, `300s` for auth lockout), or restart the local Next.js server / raise `SUPERK_AI_RATE_LIMIT_MAX` in `.env.local` for large chapters.

---

## 6. Security Incident, Emergency Credential Rotation & Closure Checklist (`SEC-F02`, `SEC-F04`)

### Incident D: Suspected Credential Leak or Unauthorized Access
1. **Immediate Forensic Preservation (Before Restart/Rotation):**
   - Copy `logs/server.log` and `logs/server.log.1` (and `.superk-runtime/*.log`) to a timestamped offline folder before the 20 MB rotation overwrites evidence.
2. **Emergency Credential Rotation Order:**
   - **`SUPERK_ACCESS_PASSWORD` (Cloud Auth):** Rotate in Vercel Environment Variables, trigger an immediate redeploy, then update `cloudAccessToken` in Chrome Extension local storage.
   - **`SUPERK_CLEANER_SECRET` (Modal <-> Vercel Bridge):** Update Modal secret (`modal secret create --force superk-cleaner-secret SUPERK_CLEANER_SECRET=<new>`), redeploy Modal, then immediately update `SUPERK_CLEANER_SECRET` in Vercel and redeploy (and revoke any leaked Colab tunnel).
   - **`GEMINI_API_KEY` / OpenAI-Compatible Keys:** Revoke compromised keys immediately in Google AI Studio / provider console, issue replacements, and update `.env.local` / Tauri OS Credential Store / Vercel env vars.
   - **`SUPERK_PAIRING_TOKEN` (Chrome Extension Bridge):** Rotate live via `POST /api/extension/pair` (`127.0.0.1:3000`, Local-only) or restart Next.js, then re-pair the extension popup.
3. **Verified Revocation & Incident Closure Criteria (Mandatory Before Closing Ticket):**
   - Confirm old `SUPERK_ACCESS_PASSWORD` returns **`HTTP 401`** on Cloud `/`.
   - Confirm old `SUPERK_CLEANER_SECRET` returns **`HTTP 401`** on Modal `/v1/models/status`.
   - Confirm old `SUPERK_PAIRING_TOKEN` returns **`HTTP 401`** on `/api/extension/settings`.
   - Confirm old `GEMINI_API_KEY` is deleted in provider console and returns `401`/`403` on `POST /api/translate/validate-key`.
   - Record root cause, timeline, and follow-up actions in `docs/postmortems/YYYY-MM-DD-<incident>.md`.
