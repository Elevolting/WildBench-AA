import assert from "node:assert/strict";
import { test } from "node:test";
import type { PublishedModel } from "../src/app/builder/_overview/ranking-overview-data";
import { tierComparison } from "../src/app/builder/_overview/tier-comparison";
import type { RankedModel, RankingDataset } from "../src/shared/ranking";
import { preserveMeasurement } from "../src/shared/score-measurement";

const evidence = {
  modelVersion: "2.1", dataset: "QA", datasetVersion: "2", date: "2026-05-22", task: "读图", sampleCount: 40,
  seed: 0, sampleRef: "seed-a", tools: [{ id: "calc", version: "1.0", mode: "local" }],
};

function model(tier: "low" | "max", score: number, cost: number | null): RankedModel {
  return {
    rowId: "opaque-" + tier, name: "Quartz v2.1 (" + tier + ")", provider: "Lab", publicApi: null,
    endpoint: tier + "-endpoint", serviceTier: "basic", score, cost,
    originalMeasurement: { source: "QA", sourceUrl: "#", score, cost, evaluation: { ...evidence, reasoningEffort: tier } },
  };
}

const low = model("low", 80, 0);
const max = model("max", 90, 0.375);

function fixture(...models: RankedModel[]) {
  const dataset: RankingDataset = { title: "结果", metric: "质量分", costLabel: "每任务成本（USD）",
    sortDirection: "desc", source: "QA", sourceUrl: "#", models };
  const rows: PublishedModel[] = models.map((row, sourceIndex) => ({
    ...row, sourceIndex, color: "#000000", selectionKey: "key-" + sourceIndex,
  }));
  return { dataset, rows, result: tierComparison(dataset, rows, rows[0]) };
}

test("an exact pair keeps endpoint IDs, uses raw max minus low in either order, and does not mutate the publication", () => {
  const { dataset, rows, result } = fixture(low, max);
  const original = JSON.stringify({ dataset, rows });
  assert.deepEqual(result, {
    state: "ok", scoreDelta: 10, better: "higher", costLabel: dataset.costLabel, costDelta: 0.375,
    low: { rowId: low.rowId, endpoint: low.endpoint, score: 80, cost: 0 },
    max: { rowId: max.rowId, endpoint: max.endpoint, score: 90, cost: 0.375 },
  });
  assert.deepEqual(tierComparison(dataset, [...rows].reverse(), rows[1]), result);
  assert.equal(JSON.stringify({ dataset, rows }), original);
  const time = fixture(model("low", 37, null), model("max", 12, 0));
  const lower = tierComparison({ ...time.dataset, metric: "分钟", sortDirection: "asc" }, time.rows, time.rows[1]);
  assert.ok(lower.state === "ok");
  assert.deepEqual([lower.scoreDelta, lower.better, lower.costDelta], [-25, "lower", null]);
});

test("only a board cost with an explicit currency and denominator supports a cost difference", () => {
  const { dataset, rows } = fixture(low, max);
  for (const costLabel of [undefined, "USD", "ms/task", "Tokens"]) {
    const result = tierComparison({ ...dataset, costLabel }, rows, rows[0]);
    assert.ok(result.state === "ok");
    assert.equal(result.costLabel, null);
    assert.equal(result.costDelta, null);
  }
  const perToken = tierComparison({ ...dataset, costLabel: "CNY/1M Tokens" }, rows, rows[0]);
  assert.ok(perToken.state === "ok");
  assert.equal(perToken.costLabel, "CNY/1M Tokens");
});

test("one endpoint and zero baselines keep absolute deltas in both opening orders, never mixing cost denominators", () => {
  const { dataset, rows } = fixture({ ...model("low", 0, 0), endpoint: "shared" }, { ...max, endpoint: "shared" });
  const check = (costLabel: string) => {
    const source = { ...dataset, costLabel };
    const result = tierComparison(source, rows, rows[0]);
    assert.deepEqual(tierComparison(source, [...rows].reverse(), rows[1]), result);
    assert.ok(result.state === "ok");
    assert.deepEqual([result.scoreDelta, result.low.cost, result.max.cost], [90, 0, 0.375]);
    return result;
  };
  for (const label of ["USD/task", "USD/1M Tokens", "报价（EUR/1M Tokens）", "每百万 Token 单价（USD）", "每任务成本（USD）"]) {
    const result = check(label);
    assert.deepEqual([result.costLabel, result.costDelta], [label, 0.375]);
  }
  for (const label of ["USD/task + USD/1M Tokens", "USD/task | USD/1M tokens", "美元 / 任务 和 美元 / 1M tokens",
    "USD/task 或 1M tokens", "USD/task 与 USD/1M Tokens", "每任务成本（USD/1M Tokens）", "每百万 Token 或每任务成本（USD）",
    "USD/task per token", "USD/token、任务", "USD/1M Tokens / task", "USD/task（USD/task）"]) {
    const result = check(label);
    assert.equal(result.costLabel, null, label);
    assert.equal(result.costDelta, null, label);
  }
});

test("hidden, filtered or unrelated rows never substitute for a missing tier; duplicates do not win by position", () => {
  const { dataset, rows } = fixture(low, max);
  assert.deepEqual(tierComparison(dataset, [rows[1]], rows[1]), { state: "missing", missing: "low" });
  assert.deepEqual(fixture(low, { ...max, hidden: true }).result, { state: "missing", missing: "max" });
  assert.deepEqual(fixture(low, { ...max, provider: "Else" }).result, { state: "missing", missing: "max" });
  assert.deepEqual(fixture(low, { ...max, name: "Other v2.1 (max)" }).result, { state: "missing", missing: "max" });
  assert.equal(fixture(low, max, { ...max, rowId: "max-other", endpoint: "other" }).result.state, "ambiguous");
  assert.equal(fixture(low, max, { ...low, rowId: "low-other" }).result.state, "ambiguous");
});

test("a label or a service tier is not an original reasoning level; stale, contradictory and hand-edited records do not compare", () => {
  const { dataset, rows } = fixture(low, max);
  const origin = low.originalMeasurement!;
  const absent = { ...origin, evaluation: { ...origin.evaluation!, reasoningEffort: undefined } };
  assert.equal(fixture({ ...low, serviceTier: "low", originalMeasurement: absent }, max).result.state, "unverified");
  assert.equal(fixture({ ...low, name: "Quartz v2.1 (max)" }, max).result.state, "unverified");
  assert.equal(fixture(low, { ...max, endpoint: undefined }).result.state, "unverified");
  assert.equal(fixture(low, { ...max, rowId: undefined }).result.state, "unverified");
  assert.equal(tierComparison(dataset, rows, { ...rows[0] }).state, "unverified");
  assert.equal(tierComparison({ ...dataset, models: [max, low] }, rows, rows[0]).state, "unverified");
  assert.equal(fixture(low, { ...max, score: 0 }).result.state, "edited");
  assert.equal(fixture(low, preserveMeasurement(max, { ...max, endpoint: "new" }, dataset)).result.state, "edited");
});

test("different measurement protocols, dates, tools or cohorts must not produce a false gain", () => {
  const origin = max.originalMeasurement!;
  const record = origin.evaluation!;
  for (const patch of [
    { dataset: "QB" }, { datasetVersion: "1" }, { task: "识字" }, { date: "2026-04-07" }, { sampleCount: 41 },
    { seed: undefined }, { seed: 1 }, { sampleRef: "seed-b" }, { tools: [{ ...evidence.tools[0], mode: "cloud" }] },
  ]) {
    const result = fixture(low, { ...max, originalMeasurement: { ...origin, evaluation: { ...record, ...patch } } }).result;
    assert.deepEqual(result, { state: "mismatch" });
  }
  assert.equal(fixture(low, { ...max, serviceTier: "vip" }).result.state, "mismatch");
  assert.equal(fixture(low, { ...max, originalMeasurement: { ...origin, source: "Lab-B" } }).result.state, "mismatch");
  assert.equal(fixture(low, { ...max, originalMeasurement: { ...origin, sourceUrl: "https://example.invalid" } }).result.state, "mismatch");
});
