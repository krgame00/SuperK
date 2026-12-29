# SuperK Manga Translator — Production Operations & Incident Runbook

**Effective Date:** 2026-12-29  
**Owner:** `@krgame00` (`.github/CODEOWNERS`)  
**Scope:** Local Windows Studio (Standalone / Tauri v2), Docker Compose, and Personal Cloud Mode (Vercel + Modal GPU T4)

---

## 1. Recovery Objectives (RTO / RPO) & Backup Policy

| Persistent Store | Target RPO | Target RTO | Backup Mechanism |
| :--- | :---: | :---: | :--- |
| **Local Project Session (IndexedDB + `saved_projects/`)** | `<= 30s` (autosave + rolling backup) | `< 5 min` | Atomic rolling `.superk` snapshots (3 generations). Chapters `<= 6 MB` save full images; chapters `> 6 MB` automatically fall back to `metadata-only` `.superk` (pages, bubbles, pronouns, cleaning metadata). |
| **Personal Cloud Project Session (Browser IndexedDB)** | User manual export interval | `< 5 min` (from `.superk`) | Server disk backup disabled (`403`) by design; UI alerts user once to export `.superk` manually. |
| **OCR SQLite (`jobs.db`) + Disk Assets** | Ephemeral job cache (24h retention) | `< 2 min` | Corrupt `jobs.db` is auto-quarantined to `jobs.db.corrupt-<stamp>`; client restores active jobs via `POST /v1/jobs/restore`. |
| **Docker Compose Volumes** | Persistent across container recreates | `< 3 min` | Named volumes: `superk_saved_projects`, `superk_ocr_cache`, `superk_ocr_models`. |

---

## 2. Health Checks & Recommended Monitoring

- **Web Frontend:** `GET http://127.0.0.1:3000/` (Local) or `GET https://<vercel-domain>/` (Cloud: expect `401` unauthenticated, `200` with Basic Auth).
- **OCR Service:** `GET http://127.0.0.1:8765/health` and `GET /v1/health` (expect `200 {"status":"ok"}`).
- **Model/GPU Readiness:** `GET /v1/models/status` (pass `x-superk-cleaner-secret` when configured).
- **Local Watchdog:** `scripts/production-watchdog.ps1` supervises `:3000` and `:8765`, logging to `.superk-runtime/watchdog-*.log` and alerting via Windows popup + `.superk-runtime/watchdog-gave-up.txt` if 5 restarts occur within 10 minutes.
- **Cloud Uptime Monitor (Recommended):** Configure an external HTTP monitor (e.g., UptimeRobot / Better Stack) every 5 minutes against Modal `GET /health` and Vercel `GET /`.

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
3. **Recovery (`jobs.db`):** Restart `ocr-service`; `JobSqliteStore` automatically quarantines `jobs.db.corrupt-*` and initializes a fresh WAL `user_version = 1` DB.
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
- **Modal:** Run `modal app rollback superk-ocr-service` (or deploy previous tagged commit; `jobs.db` v1 and `models_volume` remain backwards-compatible).
- **Docker Compose:** `git checkout <prev-tag> && docker compose up -d --build` (named volumes preserve `saved_projects`, `.cache`, and `models`).
