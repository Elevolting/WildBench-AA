import assert from "node:assert/strict";
import { test } from "node:test";
import sample from "../docs/examples/scoring-scheme.json";
import { defaultMatrixPresentation } from "../src/app/builder/matrix-presentation";
import { defaultMatrixAppearance, readMatrixFile, serializeMatrixFile, type MatrixDraft } from "../src/app/builder/matrix-store";
import { matrixPublication } from "../src/app/builder/studio/_matrix/matrix-publication";
import {
  applyMatrixScheme, createMatrixScheme, initialMatrixScheme, matchMatrixScheme, maxSchemeBytes, previewMatrixScheme,
  readMatrixScheme, serializeMatrixScheme,
} from "../src/app/builder/studio/_matrix/matrix-scheme";

const presentation = defaultMatrixPresentation("weighted-bar");
const scheme = readMatrixScheme(JSON.stringify(sample));

function fixture(): MatrixDraft {
  return {
    presetId: "custom-blank", weights: [30, 70], completeOnly: false, sortByWeighted: true,
    columnIds: ["quality", "time"], rowIds: ["private-a", "private-b", "private-c", "private-e", "private-hidden"],
    appearance: defaultMatrixAppearance, presentation, artwork: { entries: [], logos: [] },
    spec: {
      kind: "matrix", title: "Private draft", description: "Internal", source: "Original lab", referenceUrl: "#",
      measures: [
        { label: "质量", format: "number", unit: "points", better: "higher", scale: "linear", reversed: false },
        { label: "耗时", format: "number", unit: "ms", better: "higher", scale: "linear", reversed: false },
      ],
      rows: [[90, 100], [80, 80], [70, 120], [0, null], [999, 1]].map((values, index) => ({
        name: "ABCEH"[index], group: "Lab", provider: "Private", values, hidden: index === 4,
      })),
    },
  };
}

test("a named scheme contains only scoring dimensions and a fixed method, not observations or a board", () => {
  const draft = fixture(), original = serializeMatrixFile(draft);
  const made = createMatrixScheme(draft, "我的两个维度");
  assert.deepEqual(made.columns.map(c => [c.id, c.label, c.unit, c.weight]), [["quality", "质量", "points", 30], ["time", "耗时", "ms", 70]]);
  const serialized = serializeMatrixScheme(made);
  assert.deepEqual(readMatrixScheme(serialized), made);
  assert.doesNotMatch(serialized, /private|original lab|internal|values|rowIds|artwork|entries|appearance|source|presentation|range|999/i);
  made.columns[0].weight = 0;
  assert.equal(serializeMatrixFile(draft), original);
  assert.throws(() => readMatrixScheme(original));
  assert.throws(() => readMatrixFile(serialized));
});

test("a copied scheme uses the existing ranking population, shows coverage and never converts zero to missing", () => {
  const source = fixture();
  const bytes = serializeMatrixFile(source);
  Object.freeze(source.weights);
  source.spec.measures.forEach(m => Object.freeze(m));
  const preview = previewMatrixScheme(source, presentation, scheme);
  assert.deepEqual(preview.columns.map(c => [c.range, c.measured, c.possible, c.counted]), [
    [{ min: 70, max: 90 }, 4, 4, 3], [{ min: 80, max: 120 }, 3, 4, 3],
  ]);
  assert.deepEqual(preview.publication.weightedRows.map(r => [r.row.name, r.weightedScore, r.measured, r.possible]),
    [["A", 75, 2, 2], ["B", 75, 2, 2], ["C", 0, 2, 2], ["E", null, 1, 2]]);
  assert.equal(preview.publication.isNormalizedWeighted, true);
  const changed = readMatrixScheme(serializeMatrixScheme(scheme));
  changed.columns[1].weight = 20;
  const copy = applyMatrixScheme(source, changed);
  const restored = readMatrixFile(serializeMatrixFile(copy));
  assert.deepEqual(restored.columnIds, source.columnIds);
  assert.deepEqual(restored.rowIds, source.rowIds);
  assert.deepEqual(restored.spec.rows.map(row => row.values), source.spec.rows.map(row => row.values));
  assert.equal(restored.spec.rows[4].hidden, true);
  assert.equal(restored.spec.title, scheme.name);
  assert.deepEqual(restored.weights, [50, 20]);
  const published = matrixPublication(restored, presentation);
  assert.deepEqual(published.rankedRows.map(row => row.weightedScore), [600 / 7, 450 / 7, 0]);
  assert.equal(serializeMatrixFile(source), bytes);
  assert.deepEqual(readMatrixFile(bytes).weights, [30, 70]);
  assert.equal(matrixPublication(source, presentation).isNormalizedWeighted, false);
  const partial = previewMatrixScheme(source, presentation, { ...scheme, completeOnly: false });
  assert.deepEqual(partial.columns[0].range, { min: 0, max: 90 });
  assert.equal(partial.publication.weightedRows.find(r => r.row.name === "E")?.weightedScore, 0);
});

test("column permutations bind by exact ID, not labels, positions or matching formats", () => {
  const reordered = fixture();
  reordered.spec.measures.reverse();
  reordered.weights.reverse();
  reordered.columnIds?.reverse();
  for (const row of reordered.spec.rows) row.values.reverse();
  assert.deepEqual(matchMatrixScheme(reordered, scheme).columns.map(c => c.id), ["time", "quality"]);
  const copy = previewMatrixScheme(reordered, presentation, scheme);
  assert.deepEqual(copy.draft.spec.measures.map(m => m.better), ["lower", "higher"]);
  assert.deepEqual(copy.publication.rankedRows.map(r => r.weightedScore), [75, 75, 0]);
  for (const patch of [{ label: "质量改名" }, { unit: "s" }, { format: "percent" as const },
    { role: "sample-count" as const }, { comparisonGroup: "other" }, { componentOf: "sum" }]) {
    const changed = fixture();
    Object.assign(changed.spec.measures[1], patch);
    assert.throws(() => applyMatrixScheme(changed, scheme));
  }
  for (const columnIds of [undefined, ["quality"], ["quality", "fake"], ["time", "quality"], ["quality", "quality"]]) {
    const changed = { ...fixture(), columnIds };
    const bytes = serializeMatrixFile(changed);
    assert.throws(() => applyMatrixScheme(changed, scheme));
    assert.equal(serializeMatrixFile(changed), bytes);
  }
});

test("metadata cannot be turned into a score; zero weight excludes a dimension without changing its role", () => {
  const draft = fixture();
  draft.spec.measures[1].role = "sample-count";
  draft.weights[1] = 0;
  const named = createMatrixScheme(draft, "有统计列");
  const preview = previewMatrixScheme(draft, presentation, named);
  assert.deepEqual(preview.columns.map(c => [c.counted, c.range]), [[4, { min: 0, max: 90 }], [0, null]]);
  assert.equal(preview.publication.isNormalizedWeighted, false);
  named.columns[1].better = "lower";
  assert.throws(() => applyMatrixScheme(draft, named));
  named.columns[1].weight = 1;
  assert.throws(() => serializeMatrixScheme(named));
  const zero = readMatrixScheme(serializeMatrixScheme(scheme));
  zero.columns[1].weight = 0;
  const only = previewMatrixScheme(fixture(), presentation, zero);
  assert.deepEqual(only.publication.rankedRows.map(r => r.weightedScore), [90, 80, 70, 0]);
  assert.equal(only.columns[1].range, null);
});

test("unknown formats, unsupported methods, repeated fields and malformed or nonpositive weights fail closed", () => {
  const [a, b] = scheme.columns;
  const invalid = (patch: object) => assert.throws(() => readMatrixScheme(JSON.stringify({ ...scheme, ...patch })));
  for (const patch of [{ version: 2 }, { type: "wildbench-matrix" }, { method: "average" },
    { name: " " }, { name: "https://example.invalid" }, { completeOnly: "yes" }, { rows: [] }, { columns: [] },
    { columns: [a, a] }, { columns: [a, { ...b, label: a.label }] }, { columns: [{ ...a, weight: 0 }] }]) invalid(patch);
  for (const field of [{ weight: -1 }, { weight: 100.1 }, { weight: "50" }, { weight: null },
    { id: "" }, { id: "../1" }, { format: "date" }, { format: "seconds" }, { role: "metadata" },
    { better: "low" }, { unit: undefined }, { rows: [] }]) invalid({ columns: [a, { ...b, ...field }] });
  const raw = JSON.stringify(scheme);
  assert.throws(() => readMatrixScheme(raw.replace('"version":1', '"version":2,"version":1')));
  assert.throws(() => readMatrixScheme(raw.replace('"weight":50', '"wei\\u0067ht":0,"weight":50')));
  assert.throws(() => readMatrixScheme(raw.replace('"weight":50', '"weight":1e-999')));
  assert.throws(() => readMatrixScheme(raw.padEnd(maxSchemeBytes + 1)));
  assert.throws(() => serializeMatrixScheme({ ...scheme, columns: [a, { ...b, weight: NaN }] }));
});

test("a zeroed draft opens unchanged for editing; every final operation still needs a real positive choice", () => {
  const source = fixture();
  source.weights = [0, 0];
  const draft = readMatrixFile(serializeMatrixFile(source));
  const bytes = serializeMatrixFile(draft);
  const starter = initialMatrixScheme(draft, "零权重原稿");
  assert.deepEqual(starter.columns.map(c => c.weight), [0, 0]);
  assert.throws(() => createMatrixScheme(draft, starter.name), /正权重/);
  assert.throws(() => serializeMatrixScheme(starter), /正权重/);
  assert.throws(() => readMatrixScheme(JSON.stringify(starter)), /正权重/);
  assert.throws(() => matchMatrixScheme(draft, starter), /正权重/);
  assert.throws(() => applyMatrixScheme(draft, starter), /正权重/);
  assert.throws(() => previewMatrixScheme(draft, presentation, starter), /正权重/);
  assert.throws(() => initialMatrixScheme(draft, " "));
  assert.throws(() => initialMatrixScheme({ ...draft, columnIds: undefined }, starter.name));
  assert.throws(() => initialMatrixScheme({ ...draft, weights: [-1, 0] }, starter.name));
  starter.columns[0].weight = 37.5;
  const restored = readMatrixScheme(serializeMatrixScheme(starter));
  const preview = previewMatrixScheme(draft, presentation, restored);
  assert.deepEqual(preview.draft.weights, [37.5, 0]);
  assert.deepEqual(preview.publication.rankedRows.map(r => r.weightedScore), [90, 80, 70, 0]);
  assert.equal(serializeMatrixFile(draft), bytes);
});
