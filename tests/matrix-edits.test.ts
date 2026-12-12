import assert from "node:assert/strict";
import { test } from "node:test";
import { reconcileSensitivity, selectWaterfallRow } from "../src/app/builder/studio/_matrix/matrix-chart-selections";
import { draftStorageKey, matrixDocumentOptions, matrixWorkId } from "../src/app/builder/studio/_matrix/matrix-directory";
import { mergeMatrixRow, withoutMeasure, withoutRow } from "../src/app/builder/studio/_matrix/matrix-edits";
import { matrixPublication, publishedMatrixMarkdown } from "../src/app/builder/studio/_matrix/matrix-publication";
import { matrixPosterLayout } from "../src/app/builder/studio/_matrix/matrix-poster-layout";
import { defaultMatrixPresentation, readMatrixPresentation, replacementPresentation } from "../src/app/builder/matrix-presentation";
import {
  defaultMatrixAppearance, parseMatrixCellEdit, prepareMatrixWrite, readMatrixFile, serializeMatrixDraft, serializeMatrixFile, type MatrixDraft,
} from "../src/app/builder/matrix-store";

const original: MatrixDraft = {
  presetId: "custom-saved",
  spec: {
    kind: "matrix", title: "对比表", referenceUrl: "#", description: "三列", source: "本机",
    measures: ["质量", "成本", "速度"].map(label => ({
      label, format: "number", better: "higher", scale: "linear", reversed: false,
    })),
    rows: [
      { name: "A", group: "A", provider: "Lab", values: [11, 0, null] },
      { name: "B", group: "B", provider: "Lab", values: [92, 3, 0], hidden: true },
      { name: "C", group: "C", provider: "Lab", values: [null, 4, 5.875] },
    ],
  },
  weights: [15, 25, 60], sortByWeighted: true, completeOnly: true,
  appearance: {
    ...defaultMatrixAppearance, protagonistIndex: 2, comparisonIndex: 1, overlayPair: { base: 0, enhanced: 2 },
    participation: { 0: [1], 2: [2, 0] }, rowColorOverrides: { "row-1": "#123456", "row-2": "#654321" },
    posterSettings: { ...defaultMatrixAppearance.posterSettings, overviewMetricIndex: 2 },
  },
  artwork: { logos: [], entries: [] }, presentation: defaultMatrixPresentation("poster"),
};

test("removing a model and a measure preserves scores, hidden rows, participation, colors and overlay targets", () => {
  const next = withoutMeasure(withoutRow(original, 0), 1);
  assert.deepEqual(next.spec.rows.map(row => row.values), [[92, 0], [null, 5.875]]);
  assert.equal(next.spec.rows[0].hidden, true);
  assert.deepEqual(next.weights, [15, 60]);
  assert.deepEqual(next.appearance.participation, { 0: [0], 1: [1] });
  assert.deepEqual(next.appearance.rowColorOverrides, { "row-0": "#123456", "row-1": "#654321" });
  assert.equal(next.appearance.protagonistIndex, 1);
  assert.equal(next.appearance.comparisonIndex, 0);
  assert.deepEqual(next.appearance.overlayPair, { base: 0, enhanced: 1 });
  assert.equal(next.appearance.posterSettings.overviewMetricIndex, 1);
  assert.equal(withoutMeasure(next, 1).appearance.overlayPair, undefined);
  assert.equal(withoutRow(next, 1).appearance.protagonistIndex, null);
  assert.deepEqual(original.spec.rows[0].values, [11, 0, null]);
  assert.deepEqual(original.appearance.participation, { 0: [1], 2: [2, 0] });
});

test("capsule edits distinguish unchanged, cleared and zero fields while preserving concurrent edits", () => {
  const latest = original.spec.rows[2];
  const next = mergeMatrixRow(latest, "C+", undefined, [0, null, undefined]);
  assert.deepEqual(next, { ...latest, name: "C+", values: [0, null, 5.875] });
  assert.equal(mergeMatrixRow(latest, undefined, "Studio", latest.values).group, "Studio");
  assert.throws(() => mergeMatrixRow(latest, undefined, undefined, [2]), RangeError);
  assert.deepEqual(latest.values, [null, 4, 5.875]);
});

test("project and recovery formats round trip and old unversioned rows regain their group", () => {
  for (const text of [serializeMatrixFile(original), serializeMatrixDraft(original)]) {
    const restored = readMatrixFile(text);
    assert.deepEqual(restored.appearance, original.appearance);
    assert.deepEqual(restored.presentation, original.presentation);
    assert.equal(restored.spec.rows[1].hidden, true);
    assert.deepEqual(restored.spec.rows[0].values, [11, 0, null]);
    assert.deepEqual(restored.weights, original.weights);
  }
  const legacy = readMatrixFile(JSON.stringify({ ...original.spec, rows: [{ ...original.spec.rows[0], group: "" }] }));
  assert.equal(legacy.spec.rows[0].group, "Lab");
  assert.equal(legacy.weights.length, 3);
  assert.throws(() => readMatrixFile(JSON.stringify({ ...original, version: 2 })), TypeError);
  assert.throws(() => readMatrixFile(JSON.stringify({ ...original, version: 1, type: "wildbench-matrix", artwork: undefined })), TypeError);
});

test("manual matrix cells retain zero, precision and dates and reject malformed input", () => {
  assert.equal(parseMatrixCellEdit("0%", "percent"), 0);
  assert.equal(parseMatrixCellEdit("74.375%", "percent"), 74.375);
  assert.equal(parseMatrixCellEdit("$1,230.50", "usd"), 1230.5);
  assert.equal(parseMatrixCellEdit(" ", "number"), null);
  assert.equal(parseMatrixCellEdit("2024-02-29", "date"), Date.UTC(2024, 1, 29));
  assert.throws(() => parseMatrixCellEdit("2025-02-29", "date"), TypeError);
  assert.throws(() => parseMatrixCellEdit("1,23", "number"), TypeError);
});

test("a rejected edit cannot become the base of the next valid write", () => {
  const invalid = { ...original, spec: { ...original.spec, title: "" } };
  assert.throws(() => prepareMatrixWrite(invalid), TypeError);
  const saved = prepareMatrixWrite(withoutMeasure(original, 1));
  assert.deepEqual(readMatrixFile(saved.raw).weights, [15, 60]);
  assert.equal(saved.draft.spec.title, original.spec.title);
});

test("publication preserves the complete draft while filtering hidden and unscored weighted rows", () => {
  const table = matrixPublication(original, defaultMatrixPresentation("table"));
  assert.deepEqual(table.publishedRows.map(item => item.row.name), ["A", "C"]);
  const weighted = defaultMatrixPresentation("weighted-bar");
  assert.equal(matrixPublication(original, weighted).publishedRows.length, 0);
  const latest = { ...original, completeOnly: false, sortByWeighted: false, weights: [0, 100, 0] };
  const chart = matrixPublication(latest, weighted);
  assert.deepEqual(chart.publishedRows.map(item => [item.row.name, item.weightedScore]), [["C", 4], ["A", 0]]);
  const markdown = publishedMatrixMarkdown(latest, weighted);
  assert.ok(markdown.indexOf("| C | Lab |") < markdown.indexOf("| A | Lab |"));
  assert.match(markdown, /\| C \| Lab \| — \| \*\*4\*\*/);
  assert.match(markdown, /\| A \| Lab \| \*\*11\*\* \| 0 \|/);
  assert.doesNotMatch(markdown, /\| B \| Lab \|/);
  assert.equal(latest.spec.rows.length, 3);
  assert.equal(latest.spec.rows[1].hidden, true);
});

test("complete weighted publication uses only eligible rows for normalization and keeps raw table coverage", () => {
  const measures = original.spec.measures;
  const draft: MatrixDraft = {
    ...original, weights: [60, 40, 0], sortByWeighted: false,
    spec: {
      ...original.spec,
      measures: [measures[0], { ...measures[1], better: "lower" }, measures[2]],
      rows: [
        { name: "B", group: "B", provider: "Lab", values: [80, 2, null] },
        { name: "A", group: "A", provider: "Lab", values: [90, 4, 0] },
        { name: "C", group: "C", provider: "Lab", values: [100, null, 1] },
        { name: "D", group: "D", provider: "Lab", values: [null, 0, 1] },
      ],
    },
  };
  const weighted = defaultMatrixPresentation("weighted-bar");
  const scores = matrixPublication(draft, weighted);
  assert.deepEqual(scores.publishedRows.map(r => [r.row.name, r.weightedScore]), [["A", 60], ["B", 40]]);
  assert.deepEqual(scores.weightedRows.map(r => [r.originalIndex, r.measured, r.possible, r.weightedScore]),
    [[0, 2, 2, 40], [1, 2, 2, 60], [2, 1, 2, null], [3, 1, 2, null]]);
  const all = matrixPublication({ ...draft, completeOnly: false }, weighted);
  assert.deepEqual(all.weightedRows.map(r => r.weightedScore), [20, 30, 100, 100]);
  const equal = matrixPublication({ ...draft, spec: { ...draft.spec, rows: draft.spec.rows.slice(1) } }, weighted);
  assert.deepEqual(equal.publishedRows.map(r => r.weightedScore), [100]);
  const empty = matrixPublication({ ...draft, spec: { ...draft.spec, rows: draft.spec.rows.slice(2) } }, weighted);
  assert.deepEqual(empty.publishedRows, []);
  assert.deepEqual(matrixPublication({ ...draft, weights: [0, 0, 0] }, weighted).publishedRows, []);
});

test("poster layout joins independent overlay rosters and preserves zero, missing values and model ranks", () => {
  const spec = { ...original.spec, rows: original.spec.rows.map(row => ({ ...row, hidden: false })) };
  const input = {
    spec, protagonistIndex: 2, participation: { 0: [0, 1], 1: [0, 2], 2: [] },
    overlayPair: { base: 0, enhanced: 1 },
    posterSettings: { ...original.appearance.posterSettings, overviewMetricIndex: 1, stackOverlays: true },
  };
  const poster = matrixPosterLayout({ ...input, posterSettings: { ...input.posterSettings, facetBy: "benchmark" } });
  assert.equal(poster.overview, 0);
  assert.deepEqual(poster.panels.map(panel => panel.members), [[2, 0, 1], []]);
  assert.deepEqual([...poster.panels[0].scores.values()], [
    { base: null, enhanced: 4 }, { base: 11, enhanced: 0 }, { base: 92, enhanced: null },
  ]);
  assert.equal(poster.panels[0].max, 92);
  const models = matrixPosterLayout({ ...input, posterSettings: { ...input.posterSettings, facetBy: "model" } });
  assert.equal(models.overview, null);
  assert.deepEqual(models.ranksByCol, [[92, 11], [4, 0], []]);
  assert.deepEqual(models.normalizedCols[1], [0, null, 1]);
});

test("matrix menu labels disambiguate copies without renaming drafts or colliding with a real suffix", () => {
  const documents = [
    { id: "work-a", title: "表" }, { id: "work-b", title: "表" }, { id: "work-c", title: "表（副本）" },
  ];
  const labels = matrixDocumentOptions(documents, { id: "work-d", title: "表" });
  assert.deepEqual(labels.map(item => item.title), ["主对比表", "表", "表（副本 2）", "表（副本）", "表（副本 3）"]);
  assert.equal(documents[1].title, "表");
  assert.equal(matrixWorkId(draftStorageKey("work-b")), "work-b");
  assert.equal(matrixWorkId(draftStorageKey(null)), null);
  assert.equal(matrixWorkId(draftStorageKey("preset")), null);
  assert.equal(matrixWorkId("unrelated:work-b"), null);
});

test("chart selections round trip independently of visibility and reject invalid source indices", () => {
  const legacy = readMatrixFile(serializeMatrixDraft(original));
  assert.deepEqual(legacy.appearance, original.appearance);
  const appearance = { ...original.appearance, waterfallPair: [1, 2] as const, baselineIndex: 2, radarRows: [1, 2] };
  const draft = { ...original, appearance };
  assert.deepEqual(readMatrixFile(serializeMatrixFile(draft)).appearance, appearance);
  const shifted = withoutRow(draft, 0);
  assert.deepEqual(shifted.appearance.waterfallPair, [0, 1]);
  assert.deepEqual(shifted.appearance.radarRows, [0, 1]);
  assert.equal(shifted.appearance.baselineIndex, 1);
  const removed = readMatrixFile(serializeMatrixDraft(withoutRow(shifted, 1)));
  assert.deepEqual(removed.appearance.waterfallPair, [0, null]);
  assert.equal(removed.appearance.baselineIndex, null);
  assert.deepEqual(removed.appearance.radarRows, [0]);
  assert.deepEqual(selectWaterfallRow([1, 2], 1, 1), [2, 1]);
  for (const patch of [{ waterfallPair: [1, 1] }, { waterfallPair: [2, 3] }, { baselineIndex: -1 },
    { radarRows: [0, 0] }, { radarRows: [0, 4] }]) {
    assert.throws(() => readMatrixFile(JSON.stringify({ ...original, version: 1, appearance: { ...appearance, ...patch } })), TypeError);
  }
});

test("chart selections reconcile unavailable metrics once without rebinding to a reused name", () => {
  const presentation = { ...defaultMatrixPresentation("weight-sensitivity"),
    sensitivity: { metricA: "速度", metricB: "成本", weightA: 72 } };
  const measures = original.spec.measures.slice(0, 2);
  const resolved = reconcileSensitivity(presentation, measures);
  assert.deepEqual(resolved.sensitivity, { metricA: "质量", metricB: "成本", weightA: 72 });
  assert.equal(reconcileSensitivity(resolved, original.spec.measures), resolved);
  assert.equal(reconcileSensitivity(presentation, measures.slice(0, 1)).sensitivity, undefined);
  const migrated = readMatrixFile(serializeMatrixDraft({ ...withoutMeasure(original, 2), presentation }));
  assert.deepEqual(migrated.presentation, resolved);
});

test("matrix plot options preserve explicit choices, reject unsupported modes and reset on replacement", () => {
  const legacy = { ...defaultMatrixPresentation("raw-stack"), theme: "warm" as const };
  const options = {
    rawStackOrder: "asc", benchmarkScale: "raw", benchmarkSort: "desc",
    breakdownMode: "share", overlaySort: "gain",
  } as const;
  const presentation = { ...legacy, ...options };
  assert.deepEqual(readMatrixPresentation(legacy), legacy);
  assert.deepEqual(readMatrixFile(serializeMatrixFile({ ...original, presentation })).presentation, presentation);
  for (const key of Object.keys(options)) {
    assert.throws(() => readMatrixPresentation({ ...presentation, [key]: "invalid" }), TypeError);
  }
  assert.deepEqual(replacementPresentation(presentation, "poster"), { ...legacy, viewMode: "poster" });
});
