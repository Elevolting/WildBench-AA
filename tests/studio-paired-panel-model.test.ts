import assert from "node:assert/strict";
import { test } from "node:test";
import { pairedPanelLayout, preparePairedPanelEdit, stagePairedInput } from "../src/app/builder/studio/_matrix/studio-paired-panel-model";
import { planProtectedPairedMatrix, readProtectedPairedMatrix, serializeProtectedPairedMatrix } from "../src/shared/charts/paired-matrix-copy";

function original() {
  const initial = planProtectedPairedMatrix(JSON.stringify({
    kind: "paired", title: "合成", description: "勿改作者原文", source: "合成出处", referenceUrl: "#",
    measures: ["旧版", "新版"].map(label => ({
      label, format: "number", unit: "ms", better: "lower", reversed: true, scale: "linear", comparisonGroup: "同一实测协议",
    })),
    rows: [
      { name: "同名", provider: "同厂", group: "甲组", sourceObservation: 21, values: [0, null] },
      { name: "同名", provider: "同厂", group: "乙组", sourceObservation: 42, values: [1.23456789, 0] },
    ],
  }), { library: "synth-lib", id: "synth-work", version: 4 }, [0, 1], (kind, i) => kind + "-synth-" + i);
  initial.draft.rowIds!.reverse();
  initial.draft.spec.rows.reverse();
  initial.draft.columnIds!.reverse();
  initial.draft.spec.measures.reverse();
  initial.draft.spec.rows.forEach(row => row.values.reverse());
  return readProtectedPairedMatrix(serializeProtectedPairedMatrix(initial));
}

test("editable pair uses original sides by stable IDs despite permuted columns and same-name rows; zero and missing do not merge", () => {
  const value = original(), before = serializeProtectedPairedMatrix(value);
  const { rows, sides } = pairedPanelLayout(value);
  assert.deepEqual(sides.map(side => [side.label, side.index, side.measure.unit, side.measure.better, side.measure.reversed]),
    [["左端", 1, "ms", "lower", true], ["右端", 0, "ms", "lower", true]]);
  assert.deepEqual(rows.map(({ origin, row }) => [origin.sourceIndex, row.group, row.sourceObservation]),
    [[1, "乙组", 42], [0, "甲组", 21]]);
  let inputs = stagePairedInput(new Map(), rows[0].id, sides[0].columnId, "", 1.23456789);
  inputs = stagePairedInput(inputs, rows[1].id, sides[1].columnId, "０", null);
  const edited = preparePairedPanelEdit(value, inputs);
  assert.equal(edited.kind, "ready");
  if (edited.kind !== "ready") return;
  assert.deepEqual(edited.next.draft.spec.rows.map(row => row.values), [[0, null], [0, 0]]);
  assert.deepEqual(edited.next.privateOrigin, value.privateOrigin);
  assert.equal(edited.next.draft.spec.description, "勿改作者原文");
  const wire = serializeProtectedPairedMatrix(edited.next);
  assert.deepEqual(readProtectedPairedMatrix(wire), edited.next);
  assert.equal(serializeProtectedPairedMatrix(value), before);
});

test("blank is the only missing marker; malformed, unit-suffixed, underflow and signed zero never trigger an edit", () => {
  const value = original(), { rows, sides } = pairedPanelLayout(value);
  const rowId = rows[0].id, columnId = sides[1].columnId;
  for (const invalid of ["−0", "－０.００", "-0e10", "NaN", "Infinity", "1e-999", "1e30", "-", "5ms", "30%", "1.2.3"]) {
    const result = preparePairedPanelEdit(value, new Map([[rowId, new Map([[columnId, invalid]])]]));
    assert.equal(result.kind, "invalid", invalid);
    if (result.kind === "invalid") assert.deepEqual([result.rowId, result.columnId], [rowId, columnId]);
  }
  assert.equal(preparePairedPanelEdit(value, new Map([[rowId, new Map([[columnId, "00"]])]])).kind, "unchanged");
  assert.equal(preparePairedPanelEdit(value, new Map([["stale-row", new Map([[columnId, "0"]])]])).kind, "invalid");
  assert.equal(preparePairedPanelEdit(value, new Map([[rowId, new Map([["stale-column", "0"]])]])).kind, "invalid");
  const cancelled = stagePairedInput(stagePairedInput(new Map(), rowId, columnId, "8", 0), rowId, columnId, "0", 0);
  assert.equal(cancelled.size, 0);
});
