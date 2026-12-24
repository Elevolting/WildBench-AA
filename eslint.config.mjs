import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const ui = ["react", "react/**", "react-dom", "react-dom/**", "next", "next/**", "**/app/**"];
const server = ["node:*", "hono", "hono/**", "@hono/**", "@modelcontextprotocol/**", "playwright-core", "**/backend/**", "**/cli/**"];

function restrictImports(files, patterns) {
  return { files, rules: { "no-restricted-imports": ["error", { patterns }] } };
}

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  restrictImports(["src/app/**/*.{ts,tsx}"], server),
  restrictImports(["src/backend/**/*.ts", "src/cli/**/*.ts"], ui),
  restrictImports(["src/shared/**/*.ts"], [...ui, ...server]),
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
