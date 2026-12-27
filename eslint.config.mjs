import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["tests/**/*.{ts,tsx,js,jsx}"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/ban-ts-comment": "off",
      "@typescript-eslint/no-unsafe-function-type": "off",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Additional ignores:
    "node_modules/**",
    "ocr-service/**",
    "video-translator-app/**",
    "chrome-extension/policy.js",
    ".agents/**",
    ".worktrees/**",
    "scratch/**",
    "e2e/**",
    "src-tauri/target/**",
    // Vendored/minified static assets copied by scripts/copy-pdf-worker.mjs
    "public/pdf.worker.min.mjs",
  ]),
]);

export default eslintConfig;
