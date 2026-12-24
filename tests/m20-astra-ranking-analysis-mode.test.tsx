import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReactNode } from "react";
import ReactDOM from "react-dom";
import { renderToStaticMarkup } from "react-dom/server";
import { readDataset, type RankingDataset } from "../src/shared/ranking";
import { currentExample } from "../src/shared/catalog/ranking-snapshot-data";
import { ModelAnalysisCard } from "../src/app/builder/_overview/model-analysis-card";

test("single OpenAI Astra 6.3 persistent is a run mode; the existing fixed pair and raw labels do not change", t => {
  // Server test has no portal host. Exercise the actual dialog subtree; no mounted browser is claimed.
  const prior = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body: {} } });
  t.after(() => { if (prior) Object.defineProperty(globalThis, "document", prior); else Reflect.deleteProperty(globalThis, "document"); });
  t.mock.method(ReactDOM, "createPortal", (children: ReactNode) => children);
  function paper(dataset: RankingDataset, index: number) {
    const rows = dataset.models.map((row, sourceIndex) => ({ ...row, sourceIndex, color: "#663399", selectionKey: "key-" + sourceIndex }));
    const model = rows[index], selection = { dataset, model, trigger: {} as HTMLButtonElement };
    return renderToStaticMarkup(<ModelAnalysisCard selection={selection} dataset={dataset} rows={rows} ranks={new Map()} dismiss={() => {}} />);
  }
  const dated = currentExample.models.findIndex(row => row.name === "GPT-6.3 Astra (persistent)" && row.provider === "OpenAI");
  assert.ok(dated >= 0);
  const before = JSON.stringify(currentExample);
  assert.match(paper(currentExample, dated), /<dt>运行模式<\/dt><dd id="builder-analysis-effort">persistent<\/dd>/);
  assert.equal(JSON.stringify(currentExample), before);

  function row(name: string, provider: string, setting: string, index: number) {
    return { rowId: "synthetic-" + index, name, provider, endpoint: "local", score: 0, cost: null, publicApi: null,
      originalMeasurement: { score: 0, cost: null, source: "synthetic", sourceUrl: "#", evaluation: { modelVersion: "test", dataset: "fixture",
        datasetVersion: "one", task: "synthetic", date: "2026-01-01", sampleCount: 1, reasoningEffort: setting } } };
  }
  const d = readDataset(JSON.stringify({ title: "fixture", metric: "分", source: "synthetic", sourceUrl: "#", models: [
    row("gpt-6.3-astra · 档位：persistent", "OpenAI", "persistent", 1),
    row("GPT-6.3 Astra (low)", "OpenAI", "low", 2), row("GPT-6.3 Astra (max)", "OpenAI", "max", 3),
    row("GPT-6.3 Astra (persistent)", "Other", "persistent", 4),
    row("GPT-6.3 Astra Pro · 档位：persistent", "OpenAI", "persistent", 5),
    { ...row("Synthetic (max)", "Other", "persistent", 6), originalIdentity: { name: "Astra 6.3 (persistent)", provider: "OpenAI", endpoint: "local" } },
  ] }));
  const raw = JSON.stringify(d), persistent = paper(d, 0);
  assert.match(persistent, /原测运行模式/); assert.match(persistent, /不参加 low 与 max 的固定档位对照/);
  assert.doesNotMatch(persistent, /id="builder-tier-(low|max|comparison)"/);
  for (const index of [1, 2]) { const html = paper(d, index); assert.match(html, /原测推理档位/); assert.match(html, /id="builder-tier-heading"/); }
  for (const index of [3, 4]) assert.doesNotMatch(paper(d, index), /运行模式/);
  const renamed = paper(d, 5); assert.match(renamed, /原测运行模式/); assert.match(renamed, /推理档位<\/dt><dd id="builder-analysis-effort">max/);
  assert.equal(JSON.stringify(d), raw);
});
