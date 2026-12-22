import assert from "node:assert/strict";
import { test } from "node:test";
import { editableChartCopy } from "../src/shared/charts/editable-chart-copy";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { defaultChartAppearance, readChartDocument, serializeChartDocument } from "../src/shared/charts/chart-document";
import { projectProtectedBoxToGallery } from "../src/shared/charts/matrix-box-projection";
import { createProtectedBoxDocument, projectPublicBoxDocument, readProtectedBoxDocument, serializeProtectedBoxDocument,
  type ProtectedBoxDocument } from "../src/shared/charts/protected-box-document";
import { framePresets } from "../src/shared/figure-frame";
import { figurePresets } from "../src/shared/figure-style";
import { readMatrixFile, serializeMatrixDraft } from "../src/shared/matrix-document";
import { normalizeDocument } from "../src/shared/work-items";

const origin = { library: "library-synthetic", id: "box-matrix-synthetic", version: 4 };

function cold(whiskers?: readonly [number, number]) {
  const box = readChartSpec(JSON.stringify({
    kind: "box", title: "合成箱线", description: "作者原文", source: "作者出处", referenceUrl: "#",
    measure: { label: "甲".repeat(50), unit: "ms", format: "number", better: "lower", scale: "linear", reversed: true },
    whiskerPercentiles: whiskers,
    rows: Array.from({ length: 2 }, () => ({ name: "同名", provider: "同厂", low: -1, q1: 0, median: 4, q3: 6, high: 6 })),
  }));
  if (box.kind !== "box") throw new Error("fixture");
  const { draft } = editableChartCopy(box, undefined, (kind, i) => kind + "-synthetic-" + i);
  return readMatrixFile(normalizeDocument("matrix", serializeMatrixDraft(draft)));
}

test("native five-number projection reads persisted original axis and exact tails, never editable column names", () => {
  const draft = cold([12.5, 85]);
  const before = serializeMatrixDraft(draft);
  const columnIds = [...draft.columnIds!].reverse();
  const rowIds = [...draft.rowIds!].reverse();
  const rows = [...draft.spec.rows].reverse().map((row, i) => ({
    ...row, values: [...row.values].reverse().map((n, j) => i === 0 && j === 2 ? 5 : n),
  }));
  const moved = {
    ...draft, rowIds, columnIds,
    spec: {
      ...draft.spec, rows, measures: [...draft.spec.measures].reverse().map((m, i) => ({ ...m, label: "任意列名 " + i })),
    },
  };
  const second = projectProtectedBoxToGallery(moved, origin, ["row-synthetic-1"]);
  assert.equal(second.spec.measure.label, "甲".repeat(50));
  assert.deepEqual(second.spec.measure, draft.boxTransfer?.sourceMeasure);
  assert.deepEqual(second.spec.whiskerPercentiles, [12.5, 85]);
  assert.deepEqual(second.spec.rows, [{ name: "同名", provider: "同厂", low: -1, q1: 0, median: 5, q3: 6, high: 6 }]);
  assert.equal(second.spec.description, "作者原文");
  assert.deepEqual(second.provenance.source, origin);
  assert.deepEqual(second.provenance.sourceColumns, draft.boxTransfer?.columnIds);
  assert.deepEqual(second.provenance.rows, [{ targetRowId: "box-row-1", sourceRowId: "row-synthetic-1",
    sourceObservation: 2, group: "箱线五数" }]);
  const bare = serializeChartDocument({ spec: second.spec, appearance: defaultChartAppearance });
  assert.equal(bare.includes(origin.library), false);
  assert.equal(bare.includes("row-synthetic-1"), false);
  assert.deepEqual(readChartDocument(bare).spec, second.spec);
  // A future protected envelope, unlike bare BoxSpec, must be refused by the old reader.
  assert.throws(() => readChartDocument(JSON.stringify({ spec: second.spec, boxMatrixOrigin: second.provenance })), /kind/);
  assert.equal(serializeMatrixDraft(draft), before);
});

test("identical native records keep distinct source identities and a canonical original roster", () => {
  const draft = cold([12.5, 85]);
  const a = projectProtectedBoxToGallery(draft, origin, ["row-synthetic-0"]);
  const b = projectProtectedBoxToGallery(draft, origin, ["row-synthetic-1"]);
  assert.deepEqual(a.spec, b.spec); // Native BoxSpec alone cannot recover which row was selected.
  assert.notDeepEqual(a.provenance.rows, b.provenance.rows);
  const both = projectProtectedBoxToGallery(draft, origin, ["row-synthetic-1", "row-synthetic-0"]);
  assert.deepEqual(both.provenance.rows.map(row => [row.targetRowId, row.sourceRowId]), [
    ["box-row-1", "row-synthetic-0"], ["box-row-2", "row-synthetic-1"],
  ]);
  assert.deepEqual(projectProtectedBoxToGallery(draft, origin, ["row-synthetic-0", "row-synthetic-1"]), both);
});

test("protected projection rejects legacy label guesses, any cell citations and stale or hidden identities", () => {
  const draft = cold([12.5, 85]);
  const selected = ["row-synthetic-0"];
  const short = cold([15, 85]);
  assert.equal(short.boxTransfer, undefined);
  assert.throws(() => projectProtectedBoxToGallery(short, origin, selected), /可变列名/);
  assert.throws(() => projectProtectedBoxToGallery({ ...draft, publicMeasurements: [] }, origin, selected), /逐格出处/);
  assert.throws(() => projectProtectedBoxToGallery(draft, { ...origin, version: 0 }, selected), /版本/);
  assert.throws(() => projectProtectedBoxToGallery(draft, origin, ["row-synthetic-0", "row-synthetic-0"]), /不重复/);
  assert.throws(() => projectProtectedBoxToGallery(draft, origin, ["not-on-source"]), /已变化/);
  assert.throws(() => projectProtectedBoxToGallery({
    ...draft, spec: { ...draft.spec, rows: [{ ...draft.spec.rows[0], hidden: true }, draft.spec.rows[1]] },
  }, origin, selected), /隐藏项/);
});

test("private native box cold read follows durable tags, not positions or identical labels", () => {
  const draft = cold([12.5, 85]);
  const source = { ...draft, spec: { ...draft.spec, rows: draft.spec.rows.map((row, i) => ({
    ...row, group: i ? "原组乙" : "原组甲", publicApi: i ? null : false,
    values: row.values.map((v, j) => i && j === 2 ? 5 : v),
  })) } };
  const before = serializeMatrixDraft(source);
  const appearance = { ...defaultChartAppearance, theme: "dark" as const, showRegisteredAxisUnits: true as const };
  const initial = createProtectedBoxDocument(source, origin, ["row-synthetic-1", "row-synthetic-0"], appearance);
  const moved = { ...initial, document: { ...initial.document, spec: { ...initial.document.spec,
    rows: [...initial.document.spec.rows].reverse() } } };
  const bytes = serializeProtectedBoxDocument(moved);
  const reopened = readProtectedBoxDocument(bytes);
  assert.deepEqual(reopened, moved);
  assert.equal(serializeProtectedBoxDocument(reopened), bytes);
  const byTarget = new Map(reopened.privateOrigin.rows.map(row => [row.targetRowId, row]));
  assert.deepEqual(reopened.document.spec.rows.map(({ targetRowId, value }) => {
    const row = byTarget.get(targetRowId)!;
    return [targetRowId, row.sourceRowId, row.sourceObservation, row.group, row.publicApi, value.median];
  }), [
    ["box-row-2", "row-synthetic-1", 2, "原组乙", null, 5],
    ["box-row-1", "row-synthetic-0", 1, "原组甲", false, 4],
  ]);
  assert.deepEqual(reopened.document.spec.whiskerPercentiles, [12.5, 85]);
  assert.deepEqual(reopened.document.spec.measure, draft.boxTransfer?.sourceMeasure);
  assert.equal(serializeMatrixDraft(source), before);
});

test("legacy chart readers refuse the private envelope while public output has no source binding", () => {
  const draft = cold([12.5, 85]);
  const privateBox = createProtectedBoxDocument(draft, origin, ["row-synthetic-1"], {
    ...defaultChartAppearance, showRegisteredAxisUnits: true, figureStyle: figurePresets[0].style,
  });
  const bytes = serializeProtectedBoxDocument(privateBox);
  const wire = JSON.parse(bytes);
  assert.deepEqual(Object.keys(wire), ["type", "version", "document", "privateOrigin"]);
  assert.equal(wire.document.spec.rows[0].targetRowId, "box-row-1");
  assert.throws(() => readChartDocument(bytes), /kind/);
  assert.throws(() => normalizeDocument("chart", bytes), /kind/);
  const projected = projectPublicBoxDocument(readProtectedBoxDocument(bytes));
  const portable = serializeChartDocument(projected);
  for (const hidden of ["privateOrigin", "targetRowId", "sourceRowId", "sourceObservation", origin.library, origin.id,
    "row-synthetic-1", "box-row-1", ...Object.values(draft.boxTransfer!.columnIds)]) {
    assert.equal(portable.includes(hidden), false, hidden);
  }
  assert.deepEqual(projected.spec.rows, [
    { name: "同名", provider: "同厂", low: -1, q1: 0, median: 4, q3: 6, high: 6 },
  ]);
  assert.deepEqual(readChartDocument(portable), projected);
  assert.equal(projected.appearance.showRegisteredAxisUnits, true);
  const other = createProtectedBoxDocument(draft, origin, ["row-synthetic-0"], projected.appearance);
  assert.equal(serializeChartDocument(projectPublicBoxDocument(other)), portable);
  assert.notEqual(serializeProtectedBoxDocument(other), bytes);
  assert.throws(() => readProtectedBoxDocument(portable), /私有箱线草案/);
  projected.spec.rows[0].median = 3;
  assert.equal(privateBox.document.spec.rows[0].value.median, 4);
});

test("private box read and write both reject broken, repeated, or silently lost bindings", () => {
  const base = createProtectedBoxDocument(cold([12.5, 85]), origin, ["row-synthetic-0", "row-synthetic-1"]);
  const reject = (modify: (wire: ProtectedBoxDocument) => void, error: RegExp) => {
    const mutated = JSON.parse(serializeProtectedBoxDocument(base)) as ProtectedBoxDocument;
    modify(mutated);
    assert.throws(() => readProtectedBoxDocument(JSON.stringify(mutated)), error);
    assert.throws(() => serializeProtectedBoxDocument(mutated), error);
  };
  reject(w => { w.document.spec.rows[1].targetRowId = w.document.spec.rows[0].targetRowId; }, /目标行.*重复/);
  reject(w => { w.privateOrigin.rows[1].sourceRowId = w.privateOrigin.rows[0].sourceRowId; }, /一一对应/);
  reject(w => { w.privateOrigin.rows[1].targetRowId = "missing-target"; }, /一一对应/);
  reject(w => { w.privateOrigin.rows.pop(); }, /缺少来源行/);
  reject(w => { w.privateOrigin.sourceColumns.q3 = w.privateOrigin.sourceColumns.q1; }, /来源列不能重复/);
  reject(w => { w.privateOrigin.source.version = 1.25; }, /来源版本/);
  reject(w => { w.privateOrigin.rows[0].sourceObservation = 0; }, /来源记录序号/);
  reject(w => { Object.assign(w, { kind: "box", publicMeasurements: [] }); }, /未知字段/);
  reject(w => { Object.assign(w.document.spec.rows[0].value, { sourceRowId: "conflicting" }); }, /无法无损保存/);
  reject(w => { Object.assign(w.document.spec.measure, { omitted: "unexpected" }); }, /无法无损保存/);
  reject(w => { w.document.spec.rows[0].value.median = 7; }, /五个分位值/);
  reject(w => { w.document.spec.rows[0].value.q1 = null!; }, /有限数字/);
  for (const q1 of [Number.NEGATIVE_INFINITY, NaN, -0]) {
    const mutated = structuredClone(base);
    mutated.document.spec.rows[0].value.q1 = q1;
    assert.throws(() => serializeProtectedBoxDocument(mutated), /非有限数或负零/);
  }
  assert.throws(() => createProtectedBoxDocument(cold([12.5, 85]), origin, ["row-synthetic-1"], {
    ...defaultChartAppearance, figureStyle: { ...figurePresets[0].style,
      rowColors: [{ id: "row-synthetic-1", color: "#c01356" }] },
  }), /绑定到原行、列或系列/);
  assert.throws(() => createProtectedBoxDocument(cold([12.5, 85]), origin, ["row-synthetic-1"], {
    ...defaultChartAppearance, figureStyle: { ...figurePresets[0].style, frame: {
      ...framePresets[0].frame, layouts: { "1:1": { ...framePresets[0].frame, ratio: "1:1",
        rowEmphasis: [{ key: "row-synthetic-1", bold: true }] } },
    } },
  }), /绑定到原行、列或系列/);
  const draft = cold([12.5, 85]);
  const negativeZero = { ...draft, spec: { ...draft.spec, rows: draft.spec.rows.map((row, i) => ({
    ...row, values: row.values.map((v, j) => i === 0 && j === 1 ? -0 : v),
  })) } };
  assert.throws(() => createProtectedBoxDocument(negativeZero, origin, ["row-synthetic-0"]), /非有限数或负零/);
  assert.doesNotThrow(() => createProtectedBoxDocument(negativeZero, origin, ["row-synthetic-1"]));
  const negativeZeroWire = serializeProtectedBoxDocument(base).replace('"q1": 0', '"q1": -0');
  assert.throws(() => readProtectedBoxDocument(negativeZeroWire), /非有限数或负零/);
});

test("private JSON rejects escape-equivalent duplicate keys but allows author text and key reordering", () => {
  const privateBox = createProtectedBoxDocument(cold([12.5, 85]), origin, ["row-synthetic-0"]);
  privateBox.document.spec.description = '作者原文：含 "median": 6 与 {原值}，不做字段解析';
  const bytes = serializeProtectedBoxDocument(privateBox);
  const duplicate = bytes.replace('"median": 4', '"median": 5, "me\\u0064ian": 4');
  assert.notEqual(duplicate, bytes);
  assert.throws(() => readProtectedBoxDocument(duplicate), /重复字段/);
  const swapped = Object.fromEntries(Object.entries(JSON.parse(bytes)).reverse());
  assert.deepEqual(readProtectedBoxDocument("\uFEFF" + JSON.stringify(swapped)), privateBox);
});
