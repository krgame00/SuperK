// @vitest-environment node
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FIXED_IMAGE_MODELS,
  PAID_ONLY_IMAGE_MODELS,
  getAutoFallbackImageModels,
} from "@/lib/translation/imageModelChoices";
import {
  checkSessionTokenBudget,
  getSessionTokenUsageSnapshot,
  recordSessionTokenUsage,
  resetSessionTokenUsage,
} from "@/lib/translation/sessionTokenUsage";
import {
  CLOUD_SERVERLESS_BUDGET_CAP_MS,
  resolveCloudSafeBudgetMs,
} from "@/lib/server/geminiDispatch";

const repoRoot = process.cwd();
const readRepo = (rel: string) => readFileSync(path.join(repoRoot, rel), "utf8");

describe("Cost & Security Controls Governance Remediation (COST-F01..F04 & SEC-F01..F05)", () => {
  beforeEach(() => {
    resetSessionTokenUsage(1_700_000_000_000);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("COST-F01: Auto fallback excludes Tier 3 paid-only models by default and honors explicit opt-in", () => {
    vi.stubEnv("SUPERK_ALLOW_PAID_TIER_AUTO", "");
    const defaultAuto = getAutoFallbackImageModels();
    for (const paidModel of PAID_ONLY_IMAGE_MODELS) {
      expect(defaultAuto).not.toContain(paidModel);
      expect(FIXED_IMAGE_MODELS).toContain(paidModel);
    }

    expect(getAutoFallbackImageModels({ allowPaidTier: true })).toEqual([...FIXED_IMAGE_MODELS]);

    vi.stubEnv("SUPERK_ALLOW_PAID_TIER_AUTO", "1");
    expect(getAutoFallbackImageModels()).toEqual([...FIXED_IMAGE_MODELS]);
  });

  it("COST-F02: sessionTokenUsage aggregates prompt/candidate/thought/cached/retry tokens per model and checks soft budget", () => {
    recordSessionTokenUsage(
      {
        model: "gemini-3.5-flash-lite",
        usageMetadata: {
          promptTokenCount: 1200,
          candidatesTokenCount: 300,
          thoughtsTokenCount: 50,
          cachedContentTokenCount: 400,
          retryTokenCount: 150,
          totalTokenCount: 1550,
        },
      },
      1_700_000_010_000,
    );
    recordSessionTokenUsage(
      {
        model: "gemini-3.8-flash",
        usageMetadata: {
          promptTokenCount: 800,
          candidatesTokenCount: 200,
        },
      },
      1_700_000_020_000,
    );

    const snap = getSessionTokenUsageSnapshot();
    expect(snap.calls).toBe(2);
    expect(snap.promptTokens).toBe(2000);
    expect(snap.candidatesTokens).toBe(500);
    expect(snap.thoughtsTokens).toBe(50);
    expect(snap.cachedTokens).toBe(400);
    expect(snap.retryTokens).toBe(150);
    expect(snap.totalTokens).toBe(2550);
    expect(snap.byModel["gemini-3.5-flash-lite"].calls).toBe(1);
    expect(snap.byModel["gemini-3.8-flash"].totalTokens).toBe(1000);

    expect(checkSessionTokenBudget(5000)).toEqual({
      exceeded: false,
      totalTokens: 2550,
      remainingTokens: 2450,
    });
    expect(checkSessionTokenBudget(2500).exceeded).toBe(true);
  });

  it("COST-F03: resolveCloudSafeBudgetMs caps upstream budgets under Vercel 60s maxDuration and Modal scaledown is configurable", () => {
    vi.stubEnv("SUPERK_DEPLOY_MODE", "");
    expect(resolveCloudSafeBudgetMs(120_000)).toBe(120_000);
    expect(resolveCloudSafeBudgetMs(400_000)).toBe(400_000);

    vi.stubEnv("SUPERK_DEPLOY_MODE", "cloud");
    expect(resolveCloudSafeBudgetMs(120_000)).toBe(CLOUD_SERVERLESS_BUDGET_CAP_MS);
    expect(resolveCloudSafeBudgetMs(400_000)).toBe(CLOUD_SERVERLESS_BUDGET_CAP_MS);
    expect(CLOUD_SERVERLESS_BUDGET_CAP_MS).toBeLessThan(60_000);

    const modalApp = readRepo("ocr-service/modal_app.py");
    expect(modalApp).toContain("SUPERK_MODAL_SCALEDOWN_SECONDS");
    expect(modalApp).toContain("scaledown_window=MODAL_SCALEDOWN_SECONDS");
  });

  it("COST-F04 & SEC-F03: CI ignores docs-only commits while preserving workflow_dispatch and tracks CVE-2026-137940 review date", () => {
    const ci = readRepo(".github/workflows/ci.yml");
    expect(ci).toContain("paths-ignore:");
    expect(ci).toContain('"docs/**"');
    expect(ci).toContain('"**/*.md"');
    expect(ci).toContain("workflow_dispatch:");
    expect(ci).toContain("CVE-2026-137940");
    expect(ci).toContain("Next Review: 2027-02-01");
  });

  it("SEC-F01..SEC-F05 & COST-F02: SECURITY.md, COST-BASELINE.md, RUNBOOK §6 rotation playbook, and Release Sign-Off/Renewal Schedule exist", () => {
    expect(existsSync(path.join(repoRoot, "SECURITY.md"))).toBe(true);
    const securityMd = readRepo("SECURITY.md");
    expect(securityMd).toContain("GPL-3.0-only");
    expect(securityMd).toContain("CVE-2026-137940");
    expect(securityMd).toContain("Security Evidence Renewal Schedule");

    expect(existsSync(path.join(repoRoot, "docs/COST-BASELINE.md"))).toBe(true);
    const costBaseline = readRepo("docs/COST-BASELINE.md");
    expect(costBaseline).toContain("Cost per Translated Page");
    expect(costBaseline).toContain("SUPERK_ALLOW_PAID_TIER_AUTO");

    const runbook = readRepo("docs/RUNBOOK.md");
    expect(runbook).toContain("Emergency Credential Rotation");
    expect(runbook).toContain("SUPERK_ACCESS_PASSWORD");
    expect(runbook).toContain("SUPERK_CLEANER_SECRET");
    expect(runbook).toContain("GEMINI_API_KEY");
    expect(runbook).toContain("SUPERK_PAIRING_TOKEN");
    expect(runbook).toContain("Verified Revocation");

    const releasePlan = readRepo("docs/plans/release-plan-v0.2.md");
    expect(releasePlan).toContain("4990525");
    expect(releasePlan).toContain("53147247625");
    expect(releasePlan).toContain("Evidence Renewal Schedule");
  });
});
