import assert from "node:assert/strict";
import { test } from "node:test";
import { chartDefinitions, chartFamilies, selectableRowIndices, supportsModelSelection } from "../src/shared/charts/chart-definitions";
import { chartKinds, readChartSpec, tracksEditedValues } from "../src/app/builder/chart-library/chart-spec";
import { chartExamples } from "../src/app/builder/chart-library/examples";

test("each registered kind has one navigation entry and one built-in example", () => {
  const expected = Object.keys(chartDefinitions).sort();
  assert.deepEqual([...chartKinds].sort(), expected);
  assert.deepEqual(chartFamilies.flatMap(family => family.kinds).sort(), expected);
  assert.deepEqual(chartExamples.map(({ spec }) => spec.kind).sort(), expected);
});

test("all built-in charts survive JSON import and re-export", () => {
  for (const { id, spec } of chartExamples) {
    const parsed = readChartSpec(JSON.stringify(spec));
    assert.equal(parsed.kind, spec.kind, id);
    assert.deepEqual(readChartSpec(JSON.stringify(parsed)), parsed, id);
  }
});

test("hidden rows retain original selection indices and edited values survive import", () => {
  const visibleOnly = ["ternary", "cumulative", "rank-correlation"];
  for (const { spec } of chartExamples) {
    if (!("measures" in spec)) continue;
    const { kind } = spec;
    const edited = visibleOnly.includes(kind) || kind === "benchmark-editions";
    const parsed = readChartSpec(JSON.stringify({ ...spec, valuesEdited: true }));
    assert.equal(tracksEditedValues(kind), edited, kind);
    assert.equal("valuesEdited" in parsed && parsed.valuesEdited === true, edited, kind);
    if (visibleOnly.includes(kind) || kind === "column") assert.ok(supportsModelSelection(spec), kind);
    if (!supportsModelSelection(spec)) continue;

    const rows = spec.rows.slice(0, 3).map((row, i) => ({ ...row, hidden: i === 1 }));
    const selected = readChartSpec(JSON.stringify({ ...spec, rows, selection: [2, 0] }));
    assert.ok(supportsModelSelection(selected), kind);
    assert.deepEqual(selectableRowIndices(selected), visibleOnly.includes(kind) ? [0, 2] : [0, 1, 2], kind);
    assert.deepEqual(selected.selection, [2, 0], kind);
    for (const selection of [[0, 0], [-1], [rows.length], [0.5]]) {
      assert.throws(() => readChartSpec(JSON.stringify({ ...spec, rows, selection })), RangeError, kind);
    }
  }
});
