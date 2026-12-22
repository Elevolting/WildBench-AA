import assert from "node:assert/strict";
import { test } from "node:test";
import { inspectRawMetricCopy, prepareRawMetricCopyConfirmation, prepareRawMetricEditorInputs, previewRawMetricCopy,
  readRawMetricEditorModel } from "../src/app/builder/raw-metric-matrix-browser-model";
import { projectPublicRawMetricMatrixWork, readRawMetricMatrixWorkDocument } from "../src/shared/charts/raw-metric-matrix-work";
import type { Item } from "../src/shared/work-items";

const library = "raw-private-library";
const axis = { format: "number", better: "higher", reversed: false, scale: "linear", unit: "原单位" };
const common = { ...axis, componentOf: "原总量" };
const same = { name: "同名", provider: "合成厂", group: "组别" };
function item(kind: "rank-correlation" | "ternary", extra: object = {}): Item {
  const id = "raw-test-" + kind;
  return { id, version: 5, body: { id, kind: "chart", document: JSON.stringify({
    kind, title: "合成原图", description: "只读原作者说明。", source: "原出处", referenceUrl: "#",
    measures: kind === "ternary" ? [{ ...common, label: "甲" }, { ...common, label: "乙" }, { ...common, label: "丙" }] :
      [{ ...axis, label: "延迟", better: "lower", unit: "ms" }, { ...axis, label: "质量" }, { ...axis, label: "共同量" }],
    rows: kind === "ternary" ? [
      { ...same, values: [0, 0, 0] }, { ...same, values: [0, null, 3] }, { ...same, values: [2, 3, 5] },
      { ...same, values: [4, 6, 10], hidden: true },
    ] : [
      { ...same, values: [0, 7, null] }, { ...same, values: [0, 9, 0] }, { ...same, values: [2, null, 0] },
      { ...same, values: [4, 8, 0] }, { ...same, values: [3, 12, 3], hidden: true },
    ],
    selection: kind === "ternary" ? [2, 1, 0, 3] : [3, 1, 0, 2, 4], ...extra,
  }) } };
}

test("copy roster keeps native order and exact visible original rows, and calls no artificial coefficient or share a measurement", async () => {
  const rank = inspectRawMetricCopy(library, item("rank-correlation"));
  assert.deepEqual(rank.visible, [3, 1, 0, 2]);
  assert.equal(rank.excluded, 1);
  assert.equal(rank.spec.rows[0].name, rank.spec.rows[1].name);
  assert.equal(previewRawMetricCopy(rank, []), null);
  const different = previewRawMetricCopy(rank, [0, 1])!;
  assert.equal(different.computed.kind, "rank-correlation");
  if (different.computed.kind === "rank-correlation") {
    assert.deepEqual(different.computed.pairs.map(p => [p.commonCount, p.rho, p.reason]),
      [[2, null, "insufficient"], [1, null, "insufficient"], [1, null, "insufficient"]]);
  }
  assert.throws(() => previewRawMetricCopy(rank, [4]), /隐藏/);
  await assert.rejects(prepareRawMetricCopyConfirmation(rank, [1, 1]), /重复/);
  const accepted = await prepareRawMetricCopyConfirmation(rank, [0, 1]);
  assert.deepEqual(accepted.originalIndices, [1, 0]);
  assert.equal(accepted.item.version, 5);
  const approved = readRawMetricMatrixWorkDocument(accepted.privateWire);
  assert.deepEqual(approved.draft.spec.rows.map(row => row.values), [[0, 9, 0], [0, 7, null]]);
  const tampered = inspectRawMetricCopy(library, item("rank-correlation", { extraRankCache: [1, 2] }));
  await assert.rejects(prepareRawMetricCopyConfirmation(tampered, [0]), /无法无损保留/);

  const ternary = inspectRawMetricCopy(library, item("ternary"));
  assert.deepEqual(ternary.visible, [0, 1, 2]); // Native original order, not checkbox order.
  const whole = previewRawMetricCopy(ternary, [2, 1, 0])!;
  if (whole.computed.kind !== "ternary") assert.fail("ternary expected");
  assert.deepEqual(whole.computed.rows.map(r => r.status), ["zero-total", "missing", "plottable"]);
  assert.deepEqual(whole.computed.rows.map(r => r.raw), [[0, 0, 0], [0, null, 3], [2, 3, 5]]);
  const onlyUnplottable = await prepareRawMetricCopyConfirmation(ternary, [1, 0]);
  const preserved = readRawMetricMatrixWorkDocument(onlyUnplottable.privateWire);
  assert.deepEqual(preserved.draft.spec.rows.map(row => row.values), [[0, 0, 0], [0, null, 3]]);
});

test("raw browser edit model can target one same-name stable cell and explicitly choose 0 or missing with no axes or derived edits", async () => {
  const prepared = await prepareRawMetricCopyConfirmation(inspectRawMetricCopy(library, item("ternary")), [0, 1, 2]);
  const before = readRawMetricEditorModel(prepared.privateWire);
  const [zero, missing, measured] = before.rows;
  assert.equal(zero.name, missing.name);
  assert.notEqual(zero.id, missing.id);
  assert.deepEqual(before.rows.map(r => r.sourceOrdinal), [1, 2, 3]);
  assert.equal(before.columns[0].axis.componentOf, "原总量");
  const [first, second] = before.columns;
  assert.deepEqual(prepareRawMetricEditorInputs(prepared.privateWire,
    [{ rowId: zero.id, columnId: first.id, input: { kind: "number", text: "０.００" } }]), { kind: "unchanged" });
  for (const text of ["", " ", "-0", "3%", "2 原单位", "-1", "1e-999"]) {
    assert.equal(prepareRawMetricEditorInputs(prepared.privateWire,
      [{ rowId: missing.id, columnId: first.id, input: { kind: "number", text } }]).kind, "invalid", text);
  }
  assert.equal(prepareRawMetricEditorInputs(prepared.privateWire,
    [{ rowId: measured.id, columnId: "derived-share", input: { kind: "number", text: "50" } }]).kind, "invalid");
  const result = prepareRawMetricEditorInputs(prepared.privateWire, [
    { rowId: missing.id, columnId: second.id, input: { kind: "number", text: "0" } },
    { rowId: measured.id, columnId: first.id, input: { kind: "missing" } },
  ]);
  if (result.kind !== "ready") assert.fail(JSON.stringify(result));
  const after = readRawMetricEditorModel(result.wire);
  assert.deepEqual(after.rows.map(r => r.raw), [[0, 0, 0], [0, 0, 3], [null, 3, 5]]);
  if (after.derived.kind !== "ternary") assert.fail("ternary expected");
  assert.deepEqual(after.derived.rows.map(r => r.status), ["zero-total", "plottable", "missing"]);
  assert.equal(after.description, before.description);
  const publicText = JSON.stringify(projectPublicRawMetricMatrixWork(readRawMetricMatrixWorkDocument(result.wire)));
  assert.ok(!publicText.includes("shares") && !publicText.includes(measured.id) && !publicText.includes("privateWire"));
});
