import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("../", import.meta.url));
const measuresOutput = new URL("../src/shared/generated/", import.meta.url);
const output = new URL("../src/app/builder/generated/", import.meta.url);

// Compile only the source catalog graph. The web build checks the full application.
execFileSync(process.execPath, [
  require.resolve("typescript/bin/tsc"), "--noCheck", "--target", "es2022", "--module", "commonjs",
  "--resolveJsonModule", "--esModuleInterop", "--rootDir", "src", "--outDir", "build/catalog",
  "src/app/builder/model-preset-catalog.ts", "src/app/builder/provider-catalog.ts",
], { cwd: root, stdio: "inherit" });

const { MODEL_CATEGORIES } = require("../build/catalog/app/builder/model-preset-catalog.js");
const { findCatalogProvider } = require("../build/catalog/app/builder/provider-catalog.js");
const { releasePresets } = require("../build/catalog/app/builder/chart-library/release-presets.js");
const historicalResults = require("../src/app/builder/historical-model-library-data.json");

const providerGroups = MODEL_CATEGORIES.map(({ id, models }) => ({
  id,
  providers: [...new Set(models.flatMap(({ provider }) => {
    const entry = findCatalogProvider(provider);
    return entry ? [entry.name] : [];
  }))],
}));
const historicalRepos = [...new Set(historicalResults.map(({ repo }) => repo.toLowerCase()))];

mkdirSync(output, { recursive: true });
writeFileSync(new URL("catalog-index.json", output), JSON.stringify({ providerGroups, historicalRepos }));

// Preserve first-match priority for presets with identical column labels.
const presetMeasures = releasePresets.flatMap(({ spec }) => "measures" in spec ? [spec.measures] : []);
mkdirSync(measuresOutput, { recursive: true });
writeFileSync(new URL("preset-measures.json", measuresOutput), JSON.stringify(presetMeasures));
