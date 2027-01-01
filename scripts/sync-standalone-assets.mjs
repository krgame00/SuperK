import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const standaloneDir = path.join(projectRoot, '.next', 'standalone');
if (fs.existsSync(standaloneDir)) {
  const publicSrc = path.join(projectRoot, 'public');
  const publicDest = path.join(standaloneDir, 'public');
  if (fs.existsSync(publicSrc)) {
    fs.cpSync(publicSrc, publicDest, { recursive: true });
    console.log('[Assets] Synced public -> .next/standalone/public');
  }

  const staticSrc = path.join(projectRoot, '.next', 'static');
  const staticDest = path.join(standaloneDir, '.next', 'static');
  if (fs.existsSync(staticSrc)) {
    fs.mkdirSync(path.dirname(staticDest), { recursive: true });
    fs.cpSync(staticSrc, staticDest, { recursive: true });
    console.log('[Assets] Synced .next/static -> .next/standalone/.next/static');
  }

  const serverJsPath = path.join(standaloneDir, 'server.js');
  if (fs.existsSync(serverJsPath)) {
    const skipEnvCopy =
      process.env.CI === 'true' || process.env.SUPERK_SKIP_STANDALONE_ENV_COPY === '1';
    if (!skipEnvCopy) {
      for (const envFile of ['.env', '.env.local']) {
        const srcEnv = path.join(projectRoot, envFile);
        const destEnv = path.join(standaloneDir, envFile);
        if (fs.existsSync(srcEnv)) {
          fs.copyFileSync(srcEnv, destEnv);
          console.log(`[Env] Synced ${envFile} -> .next/standalone/${envFile}`);
        }
      }
    }
    let serverContent = fs.readFileSync(serverJsPath, 'utf8');
    if (!serverContent.includes('loadEnvConfig')) {
      const envInject = "\ntry { const { loadEnvConfig } = require('@next/env'); loadEnvConfig(__dirname); } catch (e) { console.error('Failed to load env:', e); }\n";
      serverContent = serverContent.replace("const path = require('path')", "const path = require('path')" + envInject);
      fs.writeFileSync(serverJsPath, serverContent, 'utf8');
      console.log('[Env] Injected loadEnvConfig into .next/standalone/server.js');
    }

    // Write build provenance metadata (OPS-F01) so running standalone/Docker artifacts
    // can be traced directly to their git revision, Next.js BUILD_ID, and Node runtime.
    let version = '0.0.0';
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
      if (typeof pkg.version === 'string' && pkg.version) version = pkg.version;
    } catch {
      // keep fallback version
    }
    let buildId = 'unknown';
    try {
      const rawBuildId = fs.readFileSync(path.join(projectRoot, '.next', 'BUILD_ID'), 'utf8').trim();
      if (rawBuildId) buildId = rawBuildId;
    } catch {
      // keep fallback buildId
    }
    let gitSha = (process.env.GITHUB_SHA || process.env.VERCEL_GIT_COMMIT_SHA || '').trim();
    if (!gitSha) {
      try {
        gitSha = execFileSync('git', ['rev-parse', 'HEAD'], {
          cwd: projectRoot,
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        }).trim();
      } catch {
        gitSha = 'unknown';
      }
    }
    const buildMeta = {
      version,
      gitSha,
      buildId,
      nodeVersion: process.version,
      builtAt: new Date().toISOString(),
    };
    fs.writeFileSync(
      path.join(standaloneDir, 'build-meta.json'),
      JSON.stringify(buildMeta, null, 2) + '\n',
      'utf8',
    );
    console.log(`[Provenance] Wrote .next/standalone/build-meta.json (v${version}, buildId=${buildId})`);
  }

  // Promote staged pre-build rollback snapshot into .next/standalone.prev after Next.js
  // cleanDistDir finishes so rollback-production.ps1 always has a surviving previous build.
  const stagedPrevDir = path.join(projectRoot, '.superk-runtime', 'standalone.prev.staging');
  const prevStandaloneDir = path.join(projectRoot, '.next', 'standalone.prev');
  if (fs.existsSync(path.join(stagedPrevDir, 'server.js'))) {
    try {
      if (fs.existsSync(prevStandaloneDir)) {
        fs.rmSync(prevStandaloneDir, { recursive: true, force: true });
      }
      fs.cpSync(stagedPrevDir, prevStandaloneDir, { recursive: true });
      fs.rmSync(stagedPrevDir, { recursive: true, force: true });
      console.log('[Rollback] Promoted .superk-runtime/standalone.prev.staging -> .next/standalone.prev');
    } catch (err) {
      console.warn(
        '[Rollback] Warning: failed to promote standalone.prev:',
        err instanceof Error ? err.message : String(err),
      );
    }
  }
}


