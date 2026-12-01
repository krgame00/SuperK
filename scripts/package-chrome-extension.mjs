import './build-extension-policy.mjs';
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { auditExtensionManifest } from './check-extension-globals.mjs';

const source = new URL('../chrome-extension/', import.meta.url);
const report = auditExtensionManifest(fileURLToPath(source));
if (!report.ok) {
  console.error('[package-chrome-extension] Extension manifest/globals audit failed:');
  for (const m of report.missingFiles) console.error(`  Missing: ${m}`);
  for (const s of report.syntaxErrors) console.error(`  Syntax [${s.file}]: ${s.message}`);
  for (const c of report.collisions) {
    console.error(`  Collision [${c.group}] (${c.kind}): ${c.identifier} in ${c.files.join(' <-> ')}`);
  }
  process.exit(1);
}

const zip = new JSZip();
// Explicit allowlist: never include app environment files or local credentials.
const files = ['manifest.json', 'background.js', 'server.js', 'policy.js', 'content-ui-helpers.js', 'content.js', 'content.css', 'popup.html', 'popup.js', 'README.md'];
for (const icon of await readdir(new URL('icons/', source))) {
  if (icon.endsWith('.png')) files.push(`icons/${icon}`);
}
for (const file of files) zip.file(file, await readFile(new URL(file, source)));
const output = new URL('../dist/superk-chrome-extension.zip', import.meta.url);
await mkdir(new URL('../dist/', import.meta.url), { recursive: true });
await writeFile(output, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
console.log(fileURLToPath(output));
