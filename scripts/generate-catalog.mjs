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
  "src/shared/catalog/model-preset-catalog.ts", "src/shared/catalog/provider-catalog.ts",
], { cwd: root, stdio: "inherit" });

const { MODEL_CATEGORIES } = require("../build/catalog/shared/catalog/model-preset-catalog.js");
const { findCatalogProvider } = require("../build/catalog/shared/catalog/provider-catalog.js");
const { releasePresets } = require("../build/catalog/shared/catalog/charts/release-presets.js");
const historicalResults = require("../src/shared/catalog/historical-model-library-data.json");
const { baseRepos, entries, intermediateSources } = require("../src/shared/catalog/historical-model-lineage-data.json");

const providerGroups = MODEL_CATEGORIES.map(({ id, models }) => ({
  id,
  providers: [...new Set(models.flatMap(({ provider }) => {
    const entry = findCatalogProvider(provider);
    return entry ? [entry.name] : [];
  }))],
}));
const revisions = new Map(historicalResults.map(({ repo, revision }) => [repo.toLowerCase(), revision]));
const historicalRepos = [...revisions.keys()];

// Both projections use this run's repository order, never a previous catalog index.
for (const [repo, entry] of Object.entries(entries)) {
  if (!revisions.has(repo) || revisions.get(repo) !== entry.revision) {
    throw new Error(`Lineage revision does not match the historical catalog for ${repo}.`);
  }
  for (const { base, hops } of entry.bases) {
    if (!Number.isInteger(base) || !baseRepos[base]) throw new RangeError(`Invalid base index ${base} for ${repo}.`);
    for (const index of hops ?? []) {
      if (!Number.isInteger(index) || !intermediateSources[index]) throw new RangeError(`Invalid lineage hop ${index} for ${repo}.`);
    }
  }
}
const records = historicalRepos.map(repo => entries[repo]);
const lineage = {
  baseRepos,
  entries: records.map(entry => entry ? { revision: entry.revision, bases: entry.bases.map(item => item.base) } : null),
};
const details = {
  intermediateSources,
  entries: records.map(entry => {
    if (!entry) return null;
    const hops = entry.bases.some(item => item.hops?.length) ? entry.bases.map(item => item.hops ?? null) : undefined;
    return entry.sourceRepo || hops ? { sourceRepo: entry.sourceRepo, hops } : null;
  }),
};

mkdirSync(output, { recursive: true });
writeFileSync(new URL("catalog-index.json", output), JSON.stringify({ providerGroups, historicalRepos, lineage }));
writeFileSync(new URL("model-lineage-details.json", output), JSON.stringify(details));

// Preserve first-match priority for presets with identical column labels.
const presetMeasures = releasePresets.flatMap(({ spec }) => "measures" in spec ? [spec.measures] : []);
mkdirSync(measuresOutput, { recursive: true });
writeFileSync(new URL("preset-measures.json", measuresOutput), JSON.stringify(presetMeasures));
