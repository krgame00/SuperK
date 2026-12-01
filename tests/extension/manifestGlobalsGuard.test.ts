import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { auditExtensionManifest } from "../../scripts/check-extension-globals.mjs";

const tempDirs: string[] = [];

function createTempExtension(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "superk-ext-guard-"));
  tempDirs.push(dir);
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), content, "utf8");
  }
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("chrome-extension pre-split shared-global collision guard", () => {
  it("verifies live chrome-extension/ has 0 missing files, 0 syntax errors, and 0 shared-global collisions", () => {
    const extDir = join(process.cwd(), "chrome-extension");
    const report = auditExtensionManifest(extDir);

    expect(report.missingFiles).toEqual([]);
    expect(report.syntaxErrors).toEqual([]);
    expect(report.collisions).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.jsFilesChecked).toContain("policy.js");
    expect(report.jsFilesChecked).toContain("content.js");
  });

  it("catches cross-file top-level const redeclaration across sequential content_scripts", () => {
    const dir = createTempExtension({
      "manifest.json": JSON.stringify({
        manifest_version: 3,
        name: "Test",
        version: "1.0.0",
        content_scripts: [{ matches: ["https://*/*"], js: ["a.js", "b.js"] }],
      }),
      "a.js": "const SHARED_LIMIT = 10;\n",
      "b.js": "const SHARED_LIMIT = 20;\n",
    });

    const report = auditExtensionManifest(dir);
    expect(report.ok).toBe(false);
    expect(
      report.collisions.some(
        (c: { kind: string; identifier: string }) =>
          c.kind === "top-level-declaration" && c.identifier === "SHARED_LIMIT",
      ),
    ).toBe(true);
  });

  it("catches silent cross-file function overwrite across sequential content_scripts", () => {
    const dir = createTempExtension({
      "manifest.json": JSON.stringify({
        manifest_version: 3,
        name: "Test",
        version: "1.0.0",
        content_scripts: [{ matches: ["https://*/*"], js: ["a.js", "b.js"] }],
      }),
      "a.js": "function helper() { return 1; }\n",
      "b.js": "function helper() { return 2; }\n",
    });

    const report = auditExtensionManifest(dir);
    expect(report.ok).toBe(false);
    expect(
      report.collisions.some(
        (c: { kind: string; identifier: string }) =>
          c.kind === "top-level-declaration" && c.identifier === "helper",
      ),
    ).toBe(true);
  });

  it("catches conflicting globalThis exports across popup.html scripts", () => {
    const dir = createTempExtension({
      "manifest.json": JSON.stringify({
        manifest_version: 3,
        name: "Test",
        version: "1.0.0",
        action: { default_popup: "popup.html" },
      }),
      "popup.html": '<script src="one.js"></script><script src="two.js"></script>',
      "one.js": "(() => { globalThis.SuperKPolicy = { a: 1 }; })();\n",
      "two.js": "(() => { globalThis.SuperKPolicy = { b: 2 }; })();\n",
    });

    const report = auditExtensionManifest(dir);
    expect(report.ok).toBe(false);
    expect(
      report.collisions.some(
        (c: { kind: string; identifier: string }) =>
          c.kind === "global-export" && c.identifier === "SuperKPolicy",
      ),
    ).toBe(true);
  });
});
