import assert from "node:assert/strict";
import { test } from "node:test";
import { readDataset, type RankedModel } from "../src/shared/ranking";
import { modelAnalysisIdentity } from "../src/app/builder/_overview/model-analysis-identity";

test("published row identity stays with the selected result after reordering", () => {
  const { models } = readDataset(JSON.stringify({
    title: "Synthetic identity", metric: "质量", source: "QA", sourceUrl: "#",
    models: [
      { rowId: "a", name: "Indigo v2.1 (max)", provider: "Lab", endpoint: "east-11", serviceTier: "标准", score: 0, cost: null, publicApi: true },
      { rowId: "b", name: "Indigo v2.1 (low)", provider: "Lab", endpoint: "west-07", serviceTier: "加速", score: 81.375, cost: 0, publicApi: true },
      { rowId: "c", name: "Indigo v2.1 (max)", provider: "Lab", endpoint: "edge-13", score: 15, cost: 2, publicApi: false },
    ],
  }));
  const raw = JSON.stringify(models);
  const [a, b, c] = models;
  const actual = [c, b, a].map(row => modelAnalysisIdentity(Object.freeze(row)));
  assert.deepEqual(actual, [
    { name: "Indigo v2.1", version: "v2.1", effort: "max", endpoint: "edge-13", serviceTier: null },
    { name: "Indigo v2.1", version: "v2.1", effort: "low", endpoint: "west-07", serviceTier: "加速" },
    { name: "Indigo v2.1", version: "v2.1", effort: "max", endpoint: "east-11", serviceTier: "标准" },
  ]);
  assert.equal(JSON.stringify(models), raw);
});

test("service level, endpoints and previous identity are not evidence for a version or effort", () => {
  const current: RankedModel = {
    name: "Indigo 7B", provider: "Lab", score: 0, cost: null, publicApi: null,
    endpoint: "runtime-v9.4", serviceTier: "low",
    originalIdentity: { name: "Indigo v8 (max)", provider: "Lab", endpoint: "retired" },
    originalMeasurement: { source: "QA", sourceUrl: "#", score: 7, cost: 0 },
  };
  assert.deepEqual(modelAnalysisIdentity(current), {
    name: "Indigo 7B", version: null, effort: null, endpoint: "runtime-v9.4", serviceTier: "low",
  });
  assert.deepEqual(modelAnalysisIdentity({ name: "Indigo" }), {
    name: "Indigo", version: null, effort: null, endpoint: null, serviceTier: null,
  });
});

test("preserves explicit release spelling and custom effort without parsing edition names", () => {
  for (const [name, version, effort] of [
    ["星河（版本：2.7） （low）", "2.7", "low"],
    ["Indigo Version V3.1-rc.2 · 档位：深思 v9", "V3.1-rc.2", "深思 v9"],
    ["Orchid-V3.2 (thinking)", "V3.2", "thinking"],
    ["Indigo 6.3 Astra (max)", null, "max"],
    ["Indigo (2026-02-01)", null, null],
    ["Indigo v1 vs v2", null, null],
  ] as const) {
    const value = modelAnalysisIdentity({ name });
    assert.equal(value.version, version, name);
    assert.equal(value.effort, effort, name);
  }
});
