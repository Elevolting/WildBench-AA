import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareEvaluationImport } from "../src/shared/evaluation-import";
import { reviewEvaluationQuantities, type EvaluationAdditions } from "../src/shared/evaluation-quantities";
import { previewEvaluationDiff } from "../src/shared/evaluation-diff";
import type { RankedModel } from "../src/shared/ranking";
import type { WorkSnapshot } from "../src/shared/work-library";

function model(rowId: string, endpoint: string, reasoningEffort: string, score: number, old = score): RankedModel {
  return { rowId, endpoint, name: "同名", provider: "合成", score, cost: 1, publicApi: true, taskMinutes: 5,
    originalMeasurement: { score: old, cost: 1, source: "原评测-" + rowId, sourceUrl: "#",
      evaluation: { modelVersion: "v2", reasoningEffort, dataset: "OCR", datasetVersion: "1",
        task: "合成", date: "2026-12-10", sampleCount: 10 } } };
}
const models = [model("bm", "B", "max", 0), model("am", "A", "max", 82, 81), model("al", "A", "low", 82)];
const work: WorkSnapshot = { id: "target", version: 7, body: {
  id: "target", updatedAt: "2026-12-10T00:00:00Z", customColors: {},
  dataset: { title: "同名", metric: "质量", source: "整榜", sourceUrl: "#", models, sortDirection: "desc", costLabel: "USD/task" },
} };
const mapping = { modelId: "id", endpoint: "api", effort: "tier", score: "q", latencyMs: "t", source: "ref" };
const settings = { scoreDirection: "high", latencyDirection: "low", latencyUnit: "s", scoreState: "st" };
const file = [
  { id: "al", api: "A", tier: "low", q: 85, t: 0.12, ref: "新一", st: "有效", price: 1 },
  { id: "bl", api: "B", tier: "low", q: 0, t: null, ref: "新二", st: "有效", price: 2 },
  { id: "am", api: "A", tier: "max", q: 85, t: 0, ref: "新三", st: "有效", price: 0 },
  { id: "bm", api: "B", tier: "max", q: 0, t: null, ref: "新四", st: "有效", price: 0 },
];
const scope = { library: "example", id: work.id, version: work.version };
const table = prepareEvaluationImport("json", JSON.stringify(file));
const addition = { rowId: "bl", endpoint: "B", effort: "low" };
const plan: EvaluationAdditions = { ...scope, table, mapping, rows: [addition] };
const target = { ...scope, dataset: work.body.dataset };
const make = () => reviewEvaluationQuantities(table, mapping, settings, target, plan);

test("explicit addition, 82 to 85, unchanged zero and conflict compare stable IDs and both sources without mutation", () => {
  const before = JSON.stringify([work, table, mapping, settings, plan]);
  const review = make();
  const result = previewEvaluationDiff(scope.library, work, review, review);
  assert.deepEqual(result.counts, { added: 1, changed: 1, unchanged: 1, conflict: 1 });
  assert.deepEqual(result.rows.map(r => [r.rowId, r.status, r.recordedSource, r.incomingSource, r.score.recorded,
    r.score.current, r.score.incoming.state === "measured" && r.score.incoming.value, r.score.defaultAction]), [
    ["al", "changed", "原评测-al", "新一", 82, 82, 85, "review"],
    ["bl", "added", undefined, "新二", undefined, undefined, 0, "review"],
    ["am", "conflict", "原评测-am", "新三", 81, 82, 85, "keep"],
    ["bm", "unchanged", "原评测-bm", "新四", 0, 0, 0, "keep"],
  ]);
  assert.equal(result.rows[0].recordedSourceUrl, "#");
  assert.ok(result.rows.every(r => r.cost === undefined));
  assert.deepEqual(result.rows[0].incomingLatencyMs, { state: "measured", value: 120 });
  const reordered = structuredClone(work);
  reordered.body.dataset.models.reverse();
  assert.deepEqual(previewEvaluationDiff(scope.library, reordered, review, review), result);
  assert.equal(JSON.stringify([work, table, mapping, settings, plan]), before);
});

test("a declaration only covers its exact new triple in the same file, mapping, library, work and version", () => {
  const run = (selection?: EvaluationAdditions) => reviewEvaluationQuantities(table, mapping, settings, target, selection);
  assert.throws(() => run());
  for (const patch of [{ rows: [addition, addition] }, { rows: [addition, { rowId: "al", endpoint: "A", effort: "low" }] },
    { rows: [{ ...addition, effort: "max" }] }, { rows: [{ ...addition, endpoint: "A" }] }, { library: "other" },
    { id: "sibling" }, { version: 8 }, { table: structuredClone(table) }, { mapping: { ...mapping } }]) {
    assert.throws(() => run({ ...plan, ...patch }));
  }
  for (const patch of [{ api: "Unknown" }, { tier: "ultra" }]) {
    const altered = { ...file[1], ...patch };
    const sample = prepareEvaluationImport("json", JSON.stringify([altered]));
    assert.throws(() => reviewEvaluationQuantities(sample, mapping, settings, target, { ...plan, table: sample,
      rows: [{ rowId: altered.id, endpoint: altered.api, effort: altered.tier }] }));
  }
  const duplicate = prepareEvaluationImport("json", JSON.stringify([...file, file[1]]));
  assert.throws(() => reviewEvaluationQuantities(duplicate, mapping, settings, target, { ...plan, table: duplicate }));
  const wrong = prepareEvaluationImport("json", JSON.stringify([{ ...file[0], api: "Z" }, ...file.slice(1)]));
  assert.throws(() => reviewEvaluationQuantities(wrong, mapping, settings, target,
    { ...plan, table: wrong, rows: [addition, { rowId: "al", endpoint: "Z", effort: "low" }] }));
});

test("stale work, replacement identity, unconfirmed conversion or another acknowledgment cannot authorize a diff", () => {
  const review = make();
  assert.throws(() => previewEvaluationDiff(scope.library, work, review), /换算/);
  assert.throws(() => previewEvaluationDiff(scope.library, work, review, make()), /换算/);
  assert.throws(() => previewEvaluationDiff("other", work, review, review));
  for (const patch of [{ id: "other" }, { version: 8 }]) {
    assert.throws(() => previewEvaluationDiff(scope.library, { ...work, ...patch }, review, review));
  }
  const stale = structuredClone(work);
  stale.body.dataset.models[0].endpoint = "C";
  assert.throws(() => previewEvaluationDiff(scope.library, stale, review, review), /身份/);
});

test("score and price conflicts are independent; missing and not evaluated remain distinct proposals", () => {
  const local = structuredClone(work);
  local.body.dataset.models[0].cost = 2;
  const sample = prepareEvaluationImport("json", JSON.stringify(file.map((item, index) => index < 2 ?
    { ...item, q: null, st: index === 0 ? "缺测" : "未参评" } : item)));
  const review = reviewEvaluationQuantities(sample, mapping,
    { ...settings, cost: "price", costDirection: "low", costUnit: "USD/task" },
    { ...scope, dataset: local.body.dataset }, { ...plan, table: sample });
  const { rows } = previewEvaluationDiff(scope.library, local, review, review);
  assert.deepEqual(rows.map(r => [r.score.incoming.state, r.score.status, r.cost?.status]), [
    ["missing", "changed", "unchanged"], ["not-evaluated", "added", "added"],
    ["measured", "conflict", "changed"], ["measured", "unchanged", "conflict"],
  ]);
  assert.equal(rows[3].cost?.defaultAction, "keep");
  assert.equal(rows[2].cost?.defaultAction, "review");
  assert.equal(rows[0].score.current, 82);
  assert.equal(rows[0].score.incoming.state, "missing");
});
