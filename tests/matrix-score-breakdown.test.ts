import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultMatrixPresentation } from "../src/app/builder/matrix-presentation";
import { defaultMatrixAppearance, type MatrixDraft } from "../src/shared/matrix-document";
import { matrixPublication } from "../src/app/builder/studio/_matrix/matrix-publication";
import { matrixScoreBreakdown } from "../src/app/builder/studio/_matrix/matrix-score-breakdown";

const presentation = defaultMatrixPresentation("weighted-bar");

function fixture(values: (number | null)[][]): MatrixDraft {
  return {
    presetId: "custom-saved", weights: [50, 50], sortByWeighted: true, appearance: defaultMatrixAppearance,
    spec: {
      kind: "matrix", title: "双指标", referenceUrl: "#", description: "等权", source: "合成样例",
      measures: [
        { label: "质量", format: "number", better: "higher", scale: "linear", reversed: false },
        { label: "耗时", format: "number", better: "lower", scale: "linear", reversed: false },
      ],
      rows: values.map((row, index) => ({ name: String.fromCharCode(65 + index), provider: "Lab", group: "Lab", values: row })),
    },
  };
}

function explain(publication: ReturnType<typeof matrixPublication>, index: number) {
  const result = publication.weightedRows.find(item => item.originalIndex === index);
  assert.ok(result);
  const detail = matrixScoreBreakdown(publication, result);
  assert.ok(detail);
  const contributions = detail.columns.flatMap(column => column.contribution === null ? [] : [column.contribution]);
  if (result.weightedScore === null) assert.deepEqual(contributions, []);
  else assert.ok(Math.abs(contributions.reduce((sum, value) => sum + value, 0) - result.weightedScore) < 1e-10);
  return { ...detail, result };
}

test("the expanded score uses the original publication range, even when another row changes the order", () => {
  const abc = [[90, 100], [80, 80], [70, 120]];
  const before = matrixPublication(fixture(abc), presentation);
  assert.deepEqual(before.rankedRows.map(row => row.weightedScore), [75, 75, 0]);
  assert.deepEqual(explain(before, 0).columns.map(column => column.contribution), [50, 25]);
  const first = explain(before, 1);
  assert.deepEqual(first.columns.map(column => column.contribution), [25, 50]);
  assert.deepEqual(first.columns[0].range, { min: 70, max: 90 });

  const after = matrixPublication(fixture([...abc, [60, 120]]), presentation);
  const snapshot = JSON.stringify(after);
  assert.equal(after.rankedRows[0].originalIndex, 1);
  assert.equal(explain(after, 0).result.weightedScore, 75);
  const next = explain(after, 1);
  assert.deepEqual(next.columns.map(column => column.range), [{ min: 60, max: 90 }, { min: 80, max: 120 }]);
  assert.deepEqual(next.columns.map(column => column.raw), [80, 80]);
  assert.ok(Math.abs(next.columns[0].contribution! - 100 / 3) < 1e-10);
  assert.equal(next.columns[1].contribution, 50);
  assert.ok(Math.abs(next.result.weightedScore! - 250 / 3) < 1e-10);
  assert.equal(matrixScoreBreakdown(after, first.result), null);
  assert.equal(matrixScoreBreakdown(after, { ...next.result }), null);
  assert.equal(JSON.stringify(after), snapshot);
});

test("valid zero and missing differ; hidden rows and incomplete-only exclusions never widen a range", () => {
  const draft = fixture([[0, 80], [-100, 900], [null, 0], [200, null], [0, null], [100, 120], [null, null]]);
  draft.spec.rows[1].hidden = true;
  draft.appearance = { ...draft.appearance, participation: { 0: [0, 5] } };
  const all = matrixPublication(draft, presentation);
  assert.deepEqual(explain(all, 0).columns.map(column => column.range), [{ min: 0, max: 200 }, { min: 0, max: 120 }]);
  const partial = explain(all, 1);
  assert.equal(all.visibleIndices[partial.result.originalIndex], 2);
  assert.deepEqual(partial.columns.map(column => column.state), ["missing", "scored"]);
  assert.deepEqual(partial.columns.map(column => column.contribution), [null, 100]);
  assert.equal(partial.countedWeight, 50);
  assert.equal(explain(all, 3).columns[0].contribution, 0);
  assert.equal(explain(all, 5).countedWeight, 0);

  const only = matrixPublication({ ...draft, completeOnly: true }, presentation);
  const skipped = explain(only, 1);
  assert.deepEqual(skipped.columns.map(column => column.range), [{ min: 0, max: 100 }, { min: 80, max: 120 }]);
  assert.deepEqual(skipped.columns.map(column => column.state), ["missing", "incomplete"]);
  assert.deepEqual([skipped.result.measured, skipped.result.possible, skipped.countedWeight], [1, 2, 0]);
  assert.equal(skipped.columns[1].raw, 0);
  assert.equal(explain(only, 0).result.weightedScore, 50);
});

test("same-format higher scores stay raw, while metadata and zero weight have no contribution", () => {
  const draft = fixture([[0, 80, 222, 5], [50, 20, 1, 2]]);
  draft.sortByWeighted = false;
  const measures = draft.spec.measures;
  measures[1] = { ...measures[1], better: "higher" };
  measures.push({ ...measures[0], label: "样本数", role: "sample-count" }, { ...measures[1], label: "费用", better: "lower" });
  draft.weights = [70, 30, 50, 0];
  const publication = matrixPublication(draft, presentation);
  const first = explain(publication, 0);
  assert.deepEqual(first.columns.map(column => column.state), ["scored", "scored", "metadata", "zero-weight"]);
  assert.deepEqual(first.columns.map(column => column.contribution), [0, 24, null, null]);
  assert.ok(first.columns.every(column => column.normalized === null && column.range === null));
  assert.equal(first.countedWeight, 100);
  assert.equal(first.result.weightedScore, 24);
});

test("constant normalized columns inherit full credit; an empty column never manufactures a range", () => {
  const publication = matrixPublication(fixture([[7, null], [7, null]]), presentation);
  const { columns } = explain(publication, 0);
  assert.deepEqual(columns.map(column => column.range), [{ min: 7, max: 7 }, null]);
  assert.deepEqual(columns.map(column => column.normalized), [100, null]);
  assert.deepEqual(columns.map(column => column.contribution), [100, null]);
});

test("a single measured metric uses the exact raw value, not a weight multiply/divide round-trip", () => {
  const draft = fixture([[0.1, null], [5, 9]]);
  draft.spec.measures[1].better = "higher";
  draft.weights = [3, 97];
  const partial = explain(matrixPublication(draft, presentation), 0);
  assert.equal(partial.countedWeight, 3);
  assert.equal(partial.result.weightedScore, 0.1);
  assert.equal(partial.columns[0].contribution, partial.result.weightedScore);
});
