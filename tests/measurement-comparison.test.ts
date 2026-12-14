import assert from "node:assert/strict";
import { test } from "node:test";
import { measurementComparison, measurementHistoryRows, measurementSourcePath } from "../src/app/builder/_overview/measurement-comparison";
import type { PublishedModel } from "../src/app/builder/_overview/ranking-overview-data";
import { readDataset, type RankedModel, type RankingDataset } from "../src/shared/ranking";
import { manualSource, preserveMeasurement } from "../src/shared/score-measurement";

function record(id: string, date: string, score: number, version: string) {
  return {
    rowId: id, name: "Amber v" + version + " (max)", provider: "Lab", publicApi: null,
    endpoint: "ocr", serviceTier: "standard", score, cost: score === 0 ? 0 : null,
    originalMeasurement: {
      score, cost: score === 0 ? 0 : null, source: "Lab A", sourceUrl: "#",
      evaluation: { dataset: "Books", datasetVersion: "1.5", task: "页面准确率", sampleCount: 40,
        date, modelVersion: version, reasoningEffort: "max", seed: 0, sampleRef: "page",
        tools: [{ id: "scan", version: "2", mode: "local" }] },
    },
  };
}

const early = record("a", "2026-01-01", 0, "2.1");
const late = record("b", "2026-01-03", 64.25, "2.2");
function fixture(...models: RankedModel[]) {
  const dataset: RankingDataset = readDataset(JSON.stringify({
    title: "合成", source: "Lab", sourceUrl: "#", metric: "准确率", sortDirection: "desc", models,
  }));
  const rows: PublishedModel[] = dataset.models.map((row, sourceIndex) => ({
    ...row, sourceIndex, selectionKey: "key-" + sourceIndex, color: "#334455",
  }));
  return { dataset, rows, result: measurementComparison(dataset, rows, rows[0], rows[1]) };
}

test("the earlier date stays first, not first clicked, higher score, or first in the file", () => {
  const { rows, dataset, result } = fixture(late, early);
  assert.ok(result);
  const before = JSON.stringify({ rows, dataset });
  const reordered = measurementComparison(dataset, [...rows].reverse(), rows[1], rows[0]);
  assert.deepEqual(result, reordered);
  assert.deepEqual(result.reasons, []);
  assert.deepEqual([result.earlier.rowId, result.later.rowId, result.scoreDelta, result.better], ["a", "b", 64.25, "higher"]);
  assert.deepEqual([result.earlier.originalMeasurement.cost, result.later.originalMeasurement.cost], [0, null]);
  assert.equal(JSON.stringify({ rows, dataset }), before);
  const time = fixture(record("a", "2026-01-01", 80, "2.1"), record("b", "2026-01-02", 60, "2.1"));
  const lower = measurementComparison({ ...time.dataset, metric: "毫秒", sortDirection: "asc" }, time.rows, time.rows[0], time.rows[1]);
  assert.deepEqual([lower?.scoreDelta, lower?.better], [-20, "lower"]);
  assert.equal(fixture(early, record("b", "2026-01-02", 0, "2.1")).result?.scoreDelta, 0);
});

test("different OCR definitions retain both original values, definitions and sources, not a delta", () => {
  const newer = record("fresh", "2026-05-05", 87, "2.1");
  newer.originalMeasurement.source = "Lab B";
  newer.originalMeasurement.evaluation.datasetVersion = "1.6";
  newer.originalMeasurement.evaluation.task = "字符与版面准确率";
  const { result } = fixture(newer, early);
  assert.ok(result);
  assert.equal(result.scoreDelta, null);
  assert.match(result.reasons.join(" "), /数据集版本.*评测任务.*来源/);
  assert.deepEqual([result.earlier, result.later].map(({ originalMeasurement: m }) =>
    [m.score, m.source, m.evaluation.task, m.evaluation.datasetVersion]), [
    [0, "Lab A", "页面准确率", "1.5"], [87, "Lab B", "字符与版面准确率", "1.6"],
  ]);
});

test("one changed protocol field, an edit, or same-day uncertainty vetoes the difference", () => {
  const measurement = late.originalMeasurement;
  const config = measurement.evaluation;
  const variants: RankedModel[] = [
    { ...late, provider: "Other" }, { ...late, name: "Amber Pro v2.2 (max)" }, { ...late, name: "Amber v2.0 (max)" },
    { ...late, endpoint: "other" }, { ...late, endpoint: undefined }, { ...late, serviceTier: "priority" },
    { ...late, originalMeasurement: { ...measurement, sourceUrl: "https://example.invalid/alternate" } },
    { ...late, originalMeasurement: { ...measurement, source: manualSource } },
    preserveMeasurement(late, { ...late, score: 1 }, measurement),
    preserveMeasurement(late, { ...late, name: "Amber Prime" }, measurement),
  ];
  for (const field of [{ date: early.originalMeasurement.evaluation.date }, { dataset: "Sheet" },
    { datasetVersion: "1.6" }, { task: "另一任务" }, { sampleCount: 41 }, { reasoningEffort: "low" },
    { reasoningEffort: undefined }, { seed: undefined }, { sampleRef: "other" },
    { tools: [{ id: "scan", version: "3", mode: "local" }] }]) {
    variants.push({ ...late, originalMeasurement: { ...measurement, evaluation: { ...config, ...field } } });
  }
  for (const candidate of variants) {
    const { result } = fixture(early, candidate);
    assert.ok(result && result.reasons.length > 0);
    assert.equal(result.scoreDelta, null);
    assert.equal(result.later.originalMeasurement.score, 64.25);
  }
});

test("no hidden, filtered, duplicated, missing, stale or similarly named replacement is selected", () => {
  const { dataset, rows } = fixture(late, early, { ...late, rowId: "same" }, { ...late, rowId: "legacy", originalMeasurement: undefined });
  const [a, b, same, legacy] = rows;
  assert.deepEqual(measurementHistoryRows(dataset, rows), [a, b, same]);
  assert.equal(measurementComparison(dataset, rows, a, a), null);
  assert.equal(measurementComparison(dataset, [b, same], b, a), null);
  assert.equal(measurementComparison(dataset, rows, a, legacy), null);
  assert.equal(measurementComparison(dataset, rows, a, { ...b }), null);
  assert.equal(measurementComparison(dataset, [...rows, { ...a }], a, b), null);
  assert.equal(fixture(early, { ...late, hidden: true }).result, null);
  assert.equal(fixture(early, { ...late, rowId: undefined }).result, null);
  const wrong = { ...a, sourceIndex: same.sourceIndex };
  assert.equal(measurementComparison(dataset, [b, wrong], b, wrong), null);
  const replaced = { ...dataset, models: [{ ...late, score: 31 }, early, same, legacy] };
  assert.equal(measurementComparison(replaced, rows, a, b), null);
});

test("source citations retain distinct paths, hide private URL parts and never weaken the original comparison", () => {
  const url = "https://reader:private@example.invalid/ocr/alpha?run=7#part";
  assert.equal(measurementSourcePath(url), "https://example.invalid/ocr/alpha");
  for (const unsupported of ["#", "not a URL", "file:///test", "data:text/plain,example"]) {
    assert.equal(measurementSourcePath(unsupported), null);
  }
  const a = record("first", "2026-01-01", 5, "2.1");
  const b = record("next", "2026-01-03", 7, "2.1");
  a.originalMeasurement.sourceUrl = url;
  b.originalMeasurement.sourceUrl = "https://example.invalid/ocr/beta";
  const differentPath = fixture(a, b).result;
  assert.deepEqual([differentPath?.sameDisplayOnly, differentPath?.scoreDelta], [false, null]);
  b.originalMeasurement.sourceUrl = "https://example.invalid/ocr/alpha?run=8";
  const masked = fixture(a, b).result;
  assert.deepEqual([masked?.sameDisplayOnly, masked?.scoreDelta], [true, null]);
  assert.equal(masked?.earlier.originalMeasurement.sourceUrl, url);
  b.originalMeasurement.sourceUrl = url;
  const same = fixture(a, b).result;
  assert.deepEqual([same?.sameDisplayOnly, same?.scoreDelta], [false, 2]);
});
