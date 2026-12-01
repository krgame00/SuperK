#!/usr/bin/env node
/**
 * Pre-split shared-global collision & syntax guard for `chrome-extension/`.
 *
 * Chrome Manifest V3 loads content scripts and popup scripts sequentially into
 * a shared global scope without a bundler. Before splitting `policy.js`,
 * `content.js`, `server.js`, or `popup.js`, this guard verifies:
 *   1. Every referenced manifest/popup file exists on disk.
 *   2. Every `.js` file in `chrome-extension/` passes V8 syntax parsing (`node --check`).
 *   3. Every multi-file execution group (each `content_scripts` entry and `popup.html`
 *      `<script src="...">` chain) parses cleanly in a single shared V8 context AND
 *      has zero colliding top-level declarations (`const`/`let`/`var`/`function`/`class`)
 *      or conflicting `globalThis.<name> =` exports across distinct files.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

/**
 * Strip comments, string/template literals, and nested `{ ... }` block bodies
 * so only top-level statements remain for declaration scanning.
 */
function stripNestedBlocksAndComments(source) {
  let out = "";
  let i = 0;
  const n = source.length;
  let braceDepth = 0;

  while (i < n) {
    const ch = source[i];
    const next = source[i + 1];

    // Single-line comment
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < n && source[i] !== "\n") i++;
      if (braceDepth === 0) out += "\n";
      continue;
    }
    // Block comment
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < n && !(source[i] === "*" && source[i + 1] === "/")) {
        if (source[i] === "\n" && braceDepth === 0) out += "\n";
        i++;
      }
      i += 2;
      continue;
    }
    // String literals
    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      i++;
      while (i < n && source[i] !== quote) {
        if (source[i] === "\\") {
          i += 2;
          continue;
        }
        i++;
      }
      i++;
      if (braceDepth === 0) out += "''";
      continue;
    }
    if (ch === "{") {
      braceDepth++;
      if (braceDepth === 1) out += "{";
      i++;
      continue;
    }
    if (ch === "}") {
      if (braceDepth === 1) out += "}";
      braceDepth = Math.max(0, braceDepth - 1);
      i++;
      continue;
    }
    if (braceDepth === 0) {
      out += ch;
    }
    i++;
  }
  return out;
}

/**
 * Extract top-level `const`/`let`/`var`/`function`/`class` declarations and
 * top-level `globalThis.<name> =` / `window.<name> =` assignments from a script.
 */
export function extractTopLevelDeclarations(source) {
  const topLevel = stripNestedBlocksAndComments(source);
  const declarations = new Set();

  const patterns = [
    /(?:^|[;\n])\s*(?:const|let|var)\s+([A-Za-z_$][\w$]*)\b/g,
    /(?:^|[;\n])\s*(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(/g,
    /(?:^|[;\n])\s*class\s+([A-Za-z_$][\w$]*)\b/g,
  ];
  for (const regex of patterns) {
    let match;
    while ((match = regex.exec(topLevel)) !== null) {
      declarations.add(match[1]);
    }
  }

  // Also detect top-level globalThis.<prop> = ... or window.<prop> = ... exports
  // (skipping internal load-guard flags starting with `__`).
  const globalExports = new Set();
  const globalAssign = /(?:^|[;{\n])\s*(?:globalThis|window)\.([A-Za-z_$][\w$]*)\s*=(?!=)/g;
  let gm;
  while ((gm = globalAssign.exec(source)) !== null) {
    if (!gm[1].startsWith("__")) {
      globalExports.add(gm[1]);
    }
  }

  return {
    declarations: Array.from(declarations).sort(),
    globalExports: Array.from(globalExports).sort(),
  };
}

/**
 * Extract local `<script src="...">` paths from an HTML file in load order.
 */
export function extractPopupScripts(html) {
  const scripts = [];
  const regex = /<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi;
  let match;
  while ((match = regex.exec(html)) !== null) {
    const src = match[1].trim();
    if (!/^https?:\/\//i.test(src)) {
      scripts.push(src);
    }
  }
  return scripts;
}

/**
 * Collect all execution groups and referenced files from `manifest.json`.
 */
export function collectExecutionGroups(extensionDir) {
  const manifestPath = join(extensionDir, "manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));

  const referencedFiles = new Set();
  const groups = [];

  if (manifest.background?.service_worker) {
    const sw = manifest.background.service_worker;
    referencedFiles.add(sw);
    groups.push({ name: "background.service_worker", scripts: [sw] });
  }

  if (Array.isArray(manifest.content_scripts)) {
    manifest.content_scripts.forEach((entry, idx) => {
      const world = entry.world ?? "ISOLATED";
      const jsFiles = Array.isArray(entry.js) ? entry.js : [];
      const cssFiles = Array.isArray(entry.css) ? entry.css : [];
      jsFiles.forEach((f) => referencedFiles.add(f));
      cssFiles.forEach((f) => referencedFiles.add(f));
      if (jsFiles.length > 0) {
        groups.push({
          name: `content_scripts[${idx}] (${world})`,
          scripts: jsFiles,
        });
      }
    });
  }

  if (manifest.action?.default_popup) {
    const popupFile = manifest.action.default_popup;
    referencedFiles.add(popupFile);
    const popupPath = join(extensionDir, popupFile);
    if (existsSync(popupPath)) {
      const html = readFileSync(popupPath, "utf8");
      const popupScripts = extractPopupScripts(html);
      popupScripts.forEach((f) => referencedFiles.add(f));
      if (popupScripts.length > 0) {
        groups.push({
          name: `action.default_popup (${popupFile})`,
          scripts: popupScripts,
        });
      }
    }
  }

  if (Array.isArray(manifest.web_accessible_resources)) {
    for (const entry of manifest.web_accessible_resources) {
      if (Array.isArray(entry.resources)) {
        entry.resources.forEach((f) => referencedFiles.add(f));
      }
    }
  }

  return {
    manifest,
    referencedFiles: Array.from(referencedFiles).sort(),
    groups,
  };
}

/**
 * Audit an extension directory for missing files, JS syntax errors, and
 * shared-global collisions across sequential manifest/popup script loads.
 */
export function auditExtensionManifest(extensionDir, options = {}) {
  const { runNodeCheck = false } = options;
  const { referencedFiles, groups } = collectExecutionGroups(extensionDir);

  const missingFiles = referencedFiles.filter(
    (rel) => !existsSync(join(extensionDir, rel)),
  );

  // Check syntax of every `.js` file in extensionDir
  const jsFiles = readdirSync(extensionDir)
    .filter((name) => extname(name) === ".js")
    .sort();
  const syntaxErrors = [];
  const sourcesByFile = new Map();

  for (const rel of jsFiles) {
    const abs = join(extensionDir, rel);
    const code = readFileSync(abs, "utf8");
    sourcesByFile.set(rel, code);
    try {
      new vm.Script(code, { filename: rel });
      if (runNodeCheck) {
        execFileSync(process.execPath, ["--check", abs], { stdio: "pipe" });
      }
    } catch (error) {
      syntaxErrors.push({
        file: rel,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  // Check shared-global collisions within each execution group
  const collisions = [];
  for (const group of groups) {
    const existingScripts = group.scripts.filter((rel) =>
      existsSync(join(extensionDir, rel)),
    );
    if (existingScripts.length < 2) continue;

    // 1. V8 combined-scope lexical collision check (catches duplicate const/let/class)
    const combined = existingScripts
      .map((rel) => {
        const code = sourcesByFile.get(rel) ?? readFileSync(join(extensionDir, rel), "utf8");
        return `\n;// --- ${rel} ---\n${code}\n;`;
      })
      .join("\n");
    try {
      new vm.Script(combined, { filename: `${group.name}:combined` });
    } catch (error) {
      collisions.push({
        group: group.name,
        kind: "v8-combined-parse",
        identifier: "(lexical)",
        files: existingScripts,
        message: error instanceof Error ? error.message : String(error),
      });
    }

    // 2. Top-level declaration & globalThis export overlap across distinct files
    const declOwners = new Map();
    const globalOwners = new Map();

    for (const rel of existingScripts) {
      const code = sourcesByFile.get(rel) ?? readFileSync(join(extensionDir, rel), "utf8");
      const { declarations, globalExports } = extractTopLevelDeclarations(code);
      for (const name of declarations) {
        if (!declOwners.has(name)) declOwners.set(name, []);
        declOwners.get(name).push(rel);
      }
      for (const name of globalExports) {
        if (!globalOwners.has(name)) globalOwners.set(name, []);
        globalOwners.get(name).push(rel);
      }
    }

    for (const [name, files] of declOwners.entries()) {
      if (files.length > 1) {
        collisions.push({
          group: group.name,
          kind: "top-level-declaration",
          identifier: name,
          files,
          message: `Top-level identifier "${name}" is declared in multiple scripts: ${files.join(", ")}`,
        });
      }
    }
    for (const [name, files] of globalOwners.entries()) {
      if (files.length > 1) {
        collisions.push({
          group: group.name,
          kind: "global-export",
          identifier: name,
          files,
          message: `Global property "${name}" is assigned in multiple scripts: ${files.join(", ")}`,
        });
      }
    }
  }

  return {
    ok: missingFiles.length === 0 && syntaxErrors.length === 0 && collisions.length === 0,
    jsFilesChecked: jsFiles,
    groups,
    missingFiles,
    syntaxErrors,
    collisions,
  };
}

const isCli =
  process.argv[1] &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isCli) {
  const targetDir = resolve(process.argv[2] ?? "chrome-extension");
  const report = auditExtensionManifest(targetDir, { runNodeCheck: true });

  console.log(
    `[check-extension-globals] Checked ${report.jsFilesChecked.length} JS files and ${report.groups.length} manifest execution groups in ${targetDir}`,
  );
  for (const g of report.groups) {
    console.log(`  - ${g.name}: ${g.scripts.join(" -> ")}`);
  }

  if (!report.ok) {
    for (const f of report.missingFiles) {
      console.error(`  [MISSING] ${f}`);
    }
    for (const err of report.syntaxErrors) {
      console.error(`  [SYNTAX] ${err.file}: ${err.message}`);
    }
    for (const col of report.collisions) {
      console.error(`  [COLLISION] ${col.group} (${col.kind}): ${col.message}`);
    }
    process.exit(1);
  }
  console.log("[check-extension-globals] PASS — 0 missing files, 0 syntax errors, 0 shared-global collisions.");
}
