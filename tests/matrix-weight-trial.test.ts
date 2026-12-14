import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultMatrixPresentation } from "../src/app/builder/matrix-presentation";
import { defaultMatrixAppearance, exportMatrixCsv, readMatrixFile, serializeMatrixFile, type MatrixDraft } from "../src/app/builder/matrix-store";
import { matrixPublication, publishedMatrixMarkdown } from "../src/app/builder/studio/_matrix/matrix-publication";
import { matrixWeightTrial } from "../src/app/builder/studio/_matrix/matrix-weight-trial";

const presentation = defaultMatrixPresentation("weighted-bar");

function fixture(values: (number | null)[][] = [[90, 100], [80, 80], [70, 120], [60, 120]]): MatrixDraft {
  return {
    presetId: "custom-saved", weights: [50, 50], sortByWeighted: true, appearance: defaultMatrixAppearance,
    presentation, artwork: { entries: [], logos: [] }, columnIds: ["quality", "time"],
    rowIds: values.map((_, index) => "row-" + index),
    spec: {
      kind: "matrix", title: "双指标", description: "模拟权重", referenceUrl: "#", source: "合成",
      measures: [
        { label: "质量", format: "number", better: "higher", scale: "linear", reversed: false },
        { label: "耗时", format: "number", better: "lower", scale: "linear", reversed: false },
      ],
      rows: values.map((row, index) => ({ name: String.fromCharCode(65 + index), group: "QA", provider: "Lab", values: row })),
    },
  };
}

function source(draft: MatrixDraft) {
  const publication = matrixPublication(draft, presentation);
  const target = (index: number) => publication.weightedRows.find(row => row.originalIndex === index)!;
  return { draft, presentation, publication, target };
}

function exportsOf(draft: MatrixDraft) {
  const { previewSpec, effectiveWeights, publishedRows } = matrixPublication(draft, presentation);
  return [serializeMatrixFile(draft), exportMatrixCsv(previewSpec, effectiveWeights, publishedRows), publishedMatrixMarkdown(draft, presentation)];
}

function close(value: number | null, expected: number) {
  assert.ok(value !== null && Math.abs(value - expected) < 1e-10);
}

test("a one-weight trial explains both rank crossings over the entire publication without changing saved exports", () => {
  const draft = fixture();
  const input = source(draft);
  const before = exportsOf(draft);
  Object.freeze(draft.weights);
  const trial = matrixWeightTrial(input, 1, 20, [input.target(0), input.target(1)]);
  assert.ok(trial);
  const [a, b] = trial.items;
  assert.deepEqual([a.originalIndex, a.before.rank, a.after.rank, a.noLongerAhead, a.newlyAhead], [0, 2, 1, [1], []]);
  assert.deepEqual([b.originalIndex, b.before.rank, b.after.rank, b.noLongerAhead, b.newlyAhead], [1, 1, 2, [], [0]]);
  close(a.before.score, 75);
  close(a.after.score, 600 / 7);
  close(b.before.score, 250 / 3);
  close(b.after.score, 1600 / 21);
  close(a.after.columns[0].contribution, 500 / 7);
  close(a.after.columns[1].contribution, 100 / 7);
  for (const item of trial.items) {
    assert.deepEqual(item.after.columns.map(column => column.weight), [50, 20]);
    assert.equal(item.after.countedWeight, 70);
    close(item.after.columns.reduce((total, column) => total + (column.contribution ?? 0), 0), item.after.score!);
  }
  assert.deepEqual(exportsOf(draft), before);
  const restored = readMatrixFile(before[0]);
  assert.deepEqual(restored.weights, [50, 50]);
  assert.deepEqual(restored.rowIds, draft.rowIds);
  assert.deepEqual(restored.columnIds, draft.columnIds);
  assert.deepEqual(matrixPublication(restored, presentation).rankedRows.map(row => row.originalIndex), [1, 0, 2, 3]);
});

test("ties use competition ranks, not display order or row labels; hidden extremes never enter the trial", () => {
  const draft = fixture([[999, 1], [90, 100], [80, 80], [70, 120]]);
  draft.spec.rows[0].hidden = true;
  draft.spec.rows[2].name = draft.spec.rows[1].name;
  draft.sortByWeighted = false;
  const input = source(draft);
  const trial = matrixWeightTrial(input, 1, 20, [input.target(1), input.target(2)]);
  assert.ok(trial);
  const [b, c] = trial.items;
  assert.deepEqual([b.before.rank, b.after.rank, b.newlyAhead, c.before.rank, c.after.rank], [1, 2, [0], 3, 3]);
  assert.deepEqual(b.after.columns[0].range, { min: 70, max: 90 });
  assert.equal(draft.rowIds![input.publication.visibleIndices[b.originalIndex]], "row-2");
});

test("zero can reopen a valid zero or disable all scoring; a change in scoring mode is explicit", () => {
  const draft = fixture([[90, 100], [80, 80], [0, null], [null, 0]]);
  draft.completeOnly = true;
  const input = source(draft);
  const trial = matrixWeightTrial(input, 1, 0, [input.target(2), input.target(3)]);
  assert.ok(trial);
  assert.deepEqual([trial.normalizedBefore, trial.normalizedAfter], [true, false]);
  const [valid, absent] = trial.items;
  assert.deepEqual([valid.before.rank, valid.after.rank, valid.after.score, valid.after.columns[0].contribution], [null, 3, 0, 0]);
  assert.deepEqual([absent.after.rank, absent.after.score], [null, null]);
  const last = source({ ...draft, weights: [50, 0] });
  const disabled = matrixWeightTrial(last, 0, 0, [last.target(0)]);
  assert.ok(disabled);
  assert.deepEqual([disabled.items[0].after.score, disabled.items[0].after.rank], [null, null]);
});

test("invalid weights, metadata columns, stale selection or a replaced draft are never substituted", () => {
  const draft = fixture();
  const input = source(draft), target = input.target(0);
  for (const value of [-1, 101, Infinity, NaN]) assert.equal(matrixWeightTrial(input, 0, value, [target]), null);
  assert.equal(matrixWeightTrial(input, 2, 5, [target]), null);
  assert.equal(matrixWeightTrial(input, 1, 5, [target, target]), null);
  assert.equal(matrixWeightTrial(input, 1, 5, [source(draft).target(0)]), null);
  assert.equal(matrixWeightTrial({ ...input, draft: fixture() }, 1, 5, [target]), null);
  const meta = fixture();
  meta.spec.measures[1].role = "sample-count";
  const other = source(meta);
  assert.equal(matrixWeightTrial(other, 1, 5, [other.target(0)]), null);
});
