import assert from "node:assert/strict";
import { test } from "node:test";
import { applyLinkedCoordinateEdits, linkedCoordinateValue, linkedEditGroups } from "../src/app/builder/studio/_matrix/studio-linked-edit-draft";
import type { ChartMeasure } from "../src/shared/charts/chart-spec";
import { makeLinkedMatrixWorkDocument, projectPublicLinkedMatrixWork, readLinkedMatrixWorkDocument, writeLinkedMatrixWorkDocument } from "../src/shared/matrix-linked-work";
import { readMatrixFile } from "../src/shared/matrix-document";

const p = { name: "同名", provider: "合成厂" };
const x: ChartMeasure = { label: "原横轴", unit: "毫秒", format: "number", scale: "linear", better: "lower", reversed: true };
const y: ChartMeasure = { label: "原纵轴", unit: "点", format: "number", scale: "linear", better: "higher", reversed: false };
const raw = JSON.stringify({ kind: "linked", title: "作者题名", description: "作者原文", source: "合成出处", referenceUrl: "#", x, y,
  points: [
    { ...p, series: "有顺序", x: 20, y: 2, samples: 0, order: 0 },
    { ...p, series: "原序", x: 9, y: 0 },
    { ...p, series: "有顺序", x: 20, y: 2, order: -2 },
    { ...p, series: "原序", x: 1, y: 0, samples: 0 },
  ],
});
const head = { library: "private-library", id: "private-source-linked", version: 8, raw };
const make = () => makeLinkedMatrixWorkDocument(head, [0, 1, 2, 3]);

test("linked editor follows native order while editing exact coordinates in a physically reordered private matrix", async () => {
  const before = await make();
  const reordered = structuredClone(before);
  const { draft } = reordered;
  const permutation = [3, 1, 2, 0];
  draft.rowIds!.reverse();
  draft.spec.rows.reverse();
  draft.columnIds = permutation.map(i => draft.columnIds![i]);
  draft.spec.measures = permutation.map(i => draft.spec.measures[i]);
  draft.spec.rows = draft.spec.rows.map(row => ({ ...row, values: permutation.map(i => row.values[i]) }));
  const initial = writeLinkedMatrixWorkDocument(reordered);
  const view = linkedEditGroups(readLinkedMatrixWorkDocument(initial));
  assert.deepEqual(view.map(group => [group.name, group.explicitOrder, group.points.map(p => [p.sourceObservation, p.samples, p.order])]),
    [["有顺序", true, [[3, null, -2], [1, 0, 0]]], ["原序", false, [[2, null, null], [4, 0, null]]]]);
  const b = before.linkage.rows.find(row => row.sourceObservation === 3)!;
  const a = before.linkage.rows.find(row => row.sourceObservation === 4)!;
  const result = applyLinkedCoordinateEdits(initial, [
    { rowId: b.rowId, columnId: before.linkage.columns.y, text: "5.25" },
    { rowId: a.rowId, columnId: before.linkage.columns.x, text: "0" },
  ]);
  const after = readLinkedMatrixWorkDocument(result);
  assert.deepEqual(after.linkage, before.linkage);
  assert.deepEqual(after.source, before.source);
  assert.equal(after.draft.spec.description, before.draft.spec.description);
  assert.throws(() => readMatrixFile(result), /不是 WildBench 矩阵作品/);
  assert.deepEqual(projectPublicLinkedMatrixWork(after).points.map(point => [point.x, point.y, point.samples, point.order]),
    [[20, 2, 0, 0], [9, 0, undefined, undefined], [20, 5.25, undefined, -2], [0, 0, 0, undefined]]);
  assert.equal(applyLinkedCoordinateEdits(initial, [{ rowId: b.rowId, columnId: before.linkage.columns.y, text: "2.00" }]), initial);
});

test("non-numeric, blank, guessed units, crossed stable identities and read-only linkage never reach a save payload", async () => {
  const original = await make();
  const initial = writeLinkedMatrixWorkDocument(original);
  const cell = { rowId: original.linkage.rows[0].rowId, columnId: original.linkage.columns.x, text: "3" };
  for (const text of ["", "1e999", "1e-900", "-0", "2ms", "4%", "1,234", "2000000000000000"]) {
    assert.throws(() => applyLinkedCoordinateEdits(initial, [{ ...cell, text }]));
  }
  assert.throws(() => linkedCoordinateValue("0", { ...x, scale: "log" }), /10⁻¹⁵/);
  assert.throws(() => applyLinkedCoordinateEdits(initial, [{ ...cell, rowId: "not-a-row" }]), /稳定行列/);
  assert.throws(() => applyLinkedCoordinateEdits(initial, [{ ...cell, columnId: original.linkage.columns.samples }]), /X 或 Y/);
  assert.throws(() => applyLinkedCoordinateEdits(initial, [{ ...cell, columnId: original.linkage.columns.order }]), /X 或 Y/);
  assert.throws(() => applyLinkedCoordinateEdits(initial, [cell, cell]), /重复改写/);
  assert.equal(writeLinkedMatrixWorkDocument(original), initial);
});
