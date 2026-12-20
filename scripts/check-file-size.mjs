import fs from "node:fs";
import path from "node:path";

const MAX_LINES = 600;
const DIRS = ["lib", "hooks", "components", "src", "ocr-service/app"];
const EXTS = new Set([".ts", ".tsx", ".py"]);

let checked = 0;
const violations = [];

function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "__pycache__" || entry.name === "node_modules") continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(fullPath);
      continue;
    }
    if (!EXTS.has(path.extname(entry.name))) continue;
    checked += 1;
    const lines = fs.readFileSync(fullPath, "utf8").split(/\r?\n/).length;
    if (lines >= MAX_LINES) {
      violations.push({ file: fullPath, lines });
    }
  }
}

for (const dir of DIRS) {
  walk(dir);
}

if (violations.length > 0) {
  console.error(`Source file size guard failed (>= ${MAX_LINES} lines):`);
  for (const v of violations.sort((a, b) => b.lines - a.lines)) {
    console.error(`  ${v.lines} lines  ${v.file}`);
  }
  process.exit(1);
}

console.log(`Source file size guard passed: ${checked} files checked (< ${MAX_LINES} lines).`);
