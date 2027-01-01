// @vitest-environment node
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = process.cwd();
const readRepo = (rel: string) => readFileSync(path.join(repoRoot, rel), "utf8");

describe("DevOps Audit Remediation Guards (OPS-F01..OPS-F06)", () => {
  it("OPS-F01: pins Node runtime compatibility, .nvmrc, version parity across manifests, and build-meta.json generation", () => {
    const pkg = JSON.parse(readRepo("package.json")) as {
      version: string;
      engines?: { node?: string };
    };
    const lock = JSON.parse(readRepo("package-lock.json")) as {
      version: string;
      packages: { ""?: { version?: string } };
    };
    const tauriConf = JSON.parse(readRepo("src-tauri/tauri.conf.json")) as { version: string };
    const cargoToml = readRepo("src-tauri/Cargo.toml");

    expect(pkg.version).not.toBe("0.2.0");
    expect(lock.version).toBe(pkg.version);
    expect(lock.packages[""]?.version).toBe(pkg.version);
    expect(tauriConf.version).toBe(pkg.version);
    expect(cargoToml).toContain(`version = "${pkg.version}"`);

    expect(pkg.engines?.node).toBeTruthy();
    expect(existsSync(path.join(repoRoot, ".nvmrc"))).toBe(true);
    expect(readRepo(".nvmrc").trim()).toBe("22");

    const syncScript = readRepo("scripts/sync-standalone-assets.mjs");
    expect(syncScript).toContain("build-meta.json");
  });

  it("OPS-F03: prebuild-check stages standalone.prev outside .next, sync promotes it, and Docker/Compose probe /v1/ready", () => {
    const prebuild = readRepo("scripts/prebuild-check.mjs");
    expect(prebuild).toContain("standalone.prev.staging");
    const syncScript = readRepo("scripts/sync-standalone-assets.mjs");
    expect(syncScript).toContain("standalone.prev");
    const rollbackScript = readRepo("scripts/rollback-production.ps1");
    expect(rollbackScript).toContain("standalone.prev.staging");

    const compose = readRepo("docker-compose.yml");
    expect(compose).toContain("/v1/ready");
    expect(compose).toContain("mem_limit:");
    expect(compose).toContain("restart: unless-stopped");

    const ocrDockerfile = readRepo("ocr-service/Dockerfile");
    expect(ocrDockerfile).toContain("/v1/ready");
  });

  it("OPS-F04: frontend Dockerfile uses a multi-stage standalone runtime build", () => {
    const dockerfile = readRepo("Dockerfile");
    const fromLines = dockerfile.split(/\r?\n/).filter((line) => /^FROM\s+/i.test(line.trim()));
    expect(fromLines.length).toBeGreaterThanOrEqual(2);
    expect(dockerfile).toContain("COPY --from=builder");
    expect(dockerfile).toContain('CMD ["node", "server.js"]');
  });

  it("OPS-F05: CI workflow enforces permissions, concurrency, pinned tools, and push-and-verify uses git add -u", () => {
    const ci = readRepo(".github/workflows/ci.yml");
    expect(ci).toMatch(/^permissions:\s*\r?\n\s+contents:\s*read/m);
    expect(ci).toMatch(/^concurrency:/m);
    expect(ci).toMatch(/mypy==\d+\.\d+\.\d+/);
    expect(ci).toMatch(/pip-audit==\d+\.\d+\.\d+/);
    expect(ci).toContain("build-meta.json");
    // Ensure GitHub Actions target Node 24-native major releases (no Node 20 deprecation warnings)
    expect(ci).not.toMatch(/actions\/(?:checkout|setup-node|upload-artifact)@v4\b/);
    expect(ci).not.toMatch(/actions\/setup-python@v5\b/);
    expect(ci).toContain("actions/checkout@v7");
    expect(ci).toContain("actions/setup-node@v7");
    expect(ci).toContain("actions/setup-python@v7");
    expect(ci).toContain("actions/upload-artifact@v7");

    const pushScript = readRepo("scripts/push-and-verify.ps1");
    expect(pushScript).not.toContain("git add -A");
    expect(pushScript).toContain("git add -u");
  });

  it("OPS-F06: vercel.json configures API maxDuration and .env.example covers all runtime env vars", () => {
    const vercel = JSON.parse(readRepo("vercel.json")) as {
      framework?: string;
      functions?: Record<string, { maxDuration?: number }>;
    };
    expect(vercel.framework).toBe("nextjs");
    expect(vercel.functions?.["src/app/api/translate/route.ts"]?.maxDuration).toBeGreaterThanOrEqual(60);
    expect(vercel.functions?.["src/app/api/clean/[...path]/route.ts"]?.maxDuration).toBeGreaterThanOrEqual(60);

    const envExample = readRepo(".env.example");
    for (const key of [
      "SUPERK_PROJECT_ROOT",
      "SUPERK_FORCE_CPU",
      "SUPERK_JOB_RETENTION_HOURS",
      "SUPERK_PROJECT_RETENTION_HOURS",
      "SUPERK_JOB_TIMEOUT_MINUTES",
      "SUPERK_MODEL_IDLE_TIMEOUT_SECONDS",
      "SUPERK_MODAL_PROJECT_RETENTION_HOURS",
      "SUPERK_WATCHDOG_WEBHOOK_URL",
    ]) {
      expect(envExample, `.env.example missing ${key}`).toContain(key);
    }
  });
});
