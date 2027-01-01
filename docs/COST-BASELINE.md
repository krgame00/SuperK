# SuperK Manga Translator — Cost Governance Baseline & Usage Accounting

**Effective Date:** 2027-01-01  
**Owner:** `@krgame00`  
**Currency / Time Zone:** `USD` (cloud bills) | `Asia/Bangkok (+07:00)` / `UTC` (logs & CI)

> **Policy:** Never assume `$0` when usage exports or dated rate sheets are missing — record `Unknown` until reconciled against redacted billing exports.

---

## 1. Built-In Cost Safeguards (`COST-F01`–`COST-F04`)

- **Tier 3 Paid-Only Auto Guard:** `getAutoFallbackImageModels()` (`lib/translation/imageModelChoices.ts`) excludes `gemini-4-carbon` and `gemini-3.1-pro-preview` from Auto fallback by default. Set `SUPERK_ALLOW_PAID_TIER_AUTO=1` (or select manually) only when explicitly opting into Tier 3 paid billing.
- **Zero-Token Key Validation:** `POST /api/translate/validate-key` uses free metadata discovery (`GET /v1beta/models` via `geminiCatalogManager.validateKey()`) instead of billable `generateContent`.
- **Serverless Timeout Parity:** `resolveCloudSafeBudgetMs()` (`lib/server/geminiDispatch.ts`, `lib/server/translationProviders.ts`) caps upstream AI request budgets to `55s` in Cloud Mode (`SUPERK_DEPLOY_MODE=cloud`) so Vercel `maxDuration: 60` does not discard already-billed upstream LLM responses.
- **Modal GPU Scaledown Window:** `ocr-service/modal_app.py` configures `SUPERK_MODAL_SCALEDOWN_SECONDS` (default `60s`, clamped `30..300s`) and caps `max_containers=1` with 24-hour cache sweeps.
- **Session Token Accumulator:** `lib/translation/sessionTokenUsage.ts` aggregates `calls`, `promptTokens`, `candidatesTokens`, `thoughtsTokens`, `cachedTokens`, `retryTokens`, and per-model totals, with `checkSessionTokenBudget()` for optional caps.
- **CI Runner Hygiene:** `.github/workflows/ci.yml` applies `paths-ignore` for `docs/**`, `**/*.md`, and `LICENSE` so docs-only commits do not consume `windows-latest` (2×) runner minutes.

---

## 2. Unit Economics Definitions (`COST05`)

- **Active Users (`U`):** Distinct users completing `>= 1` translated or cleaned page in the reporting period.
- **Successful Transactions (`T`):** Count of `POST /api/translate` `HTTP 200` valid-JSON responses in the same window.
- **Formulas:**
  - `Cost per Active User = Attributable Period Cost (USD) / U` (`N/A` if `U = 0` or bill absent)
  - `Cost per Translated Page = (AI Token Cost + Modal GPU Cost + Vercel Function Cost) / T` (`N/A` if `T = 0` or bill absent)
- **Shared Allocation Rule:** GitHub Actions CI minutes and Modal `models` volume (`~292 MB`) are tracked as fixed overhead separate from variable per-page cost.

---

## 3. Monthly Redacted Billing & Rate Sheet Log Template

*(Fill using redacted billing exports only — never paste account IDs, payment cards, or API keys.)*

| Period (YYYY-MM) | Service (`ACCT-*`) | Plan Tier | Pricing Effective Date | Measured Usage + Unit | Applicable Rate | Billed Cost (USD) | Pages Translated (`T`) | Notes / Anomalies |
| :--- | :--- | :--- | :---: | :--- | :--- | :---: | :---: | :--- |
| `YYYY-MM` | `ACCT-AI-BYOK` (Gemini) | Free / Paid | `YYYY-MM-DD` | `Unknown` | `Unknown` | `Unknown` | `Unknown` | Attach redacted console CSV |
| `YYYY-MM` | `ACCT-MODAL` (T4 + Vol) | Starter | `YYYY-MM-DD` | `Unknown` | `Unknown` | `Unknown` | `Unknown` | Reconcile against `$30` credit |
| `YYYY-MM` | `ACCT-VERCEL` | Hobby | `YYYY-MM-DD` | `Unknown` | `Unknown` | `Unknown` | `Unknown` | Distinguish Origin vs Edge GB |
| `YYYY-MM` | `ACCT-GITHUB` | Public / Private | `YYYY-MM-DD` | `Unknown` | `Unknown` | `Unknown` | `N/A` (Fixed) | Track `windows-latest` 2× minutes |
