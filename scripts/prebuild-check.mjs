import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { auditExtensionManifest } from './check-extension-globals.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const standaloneDir = path.join(projectRoot, '.next', 'standalone');

if (fs.existsSync(standaloneDir)) {
  try {
    const tmpName = path.join(projectRoot, '.next', `standalone_locktest_${Date.now()}`);
    fs.renameSync(standaloneDir, tmpName);
    fs.renameSync(tmpName, standaloneDir);
  } catch (err) {
    if (err && (err.code === 'EBUSY' || err.code === 'EPERM')) {
      console.error('\n❌ [Prebuild Guard] Build aborted: .next/standalone is currently locked by a running process (EBUSY).');
      console.error('   Running "next build" while the server or dev server is active causes Windows to lock files, which corrupts static assets.');
      console.error('   Please stop the running server on port 3000 before running "npm run build".\n');
      process.exit(1);
    }
  }

  // Preserve the last known good standalone artifact outside .next/ because
  // Next.js `cleanDistDir: true` wipes subdirectories inside .next/ during build.
  // sync-standalone-assets.mjs promotes this staging copy into .next/standalone.prev (OPS-F03).
  const skipPrevSnapshot =
    process.env.CI === 'true' || process.env.SUPERK_SKIP_STANDALONE_PREV === '1';
  if (!skipPrevSnapshot && fs.existsSync(path.join(standaloneDir, 'server.js'))) {
    const runtimeDir = path.join(projectRoot, '.superk-runtime');
    const stagedPrevDir = path.join(runtimeDir, 'standalone.prev.staging');
    try {
      fs.mkdirSync(runtimeDir, { recursive: true });
      if (fs.existsSync(stagedPrevDir)) {
        fs.rmSync(stagedPrevDir, { recursive: true, force: true });
      }
      fs.cpSync(standaloneDir, stagedPrevDir, { recursive: true });
      console.log('[Prebuild] Staged .next/standalone -> .superk-runtime/standalone.prev.staging for rollback');
    } catch (err) {
      console.warn(
        '[Prebuild] Warning: failed to stage standalone rollback snapshot:',
        err instanceof Error ? err.message : String(err),
      );
    }
  }
}

const extensionDir = path.join(projectRoot, 'chrome-extension');
if (fs.existsSync(path.join(extensionDir, 'manifest.json'))) {
  const report = auditExtensionManifest(extensionDir);
  if (!report.ok) {
    console.error('\n❌ [Prebuild Guard] Chrome extension shared-global / syntax audit failed:');
    for (const m of report.missingFiles) console.error(`   Missing: ${m}`);
    for (const s of report.syntaxErrors) console.error(`   Syntax [${s.file}]: ${s.message}`);
    for (const c of report.collisions) {
      console.error(`   Collision [${c.group}] (${c.kind}): ${c.identifier} in ${c.files.join(' <-> ')}`);
    }
    process.exit(1);
  }
}
