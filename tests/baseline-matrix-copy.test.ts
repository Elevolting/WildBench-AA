import assert from "node:assert/strict";
import { test } from "node:test";
import { planEditableBaselineMatrixCopy, projectEditableBaselineToGallery } from "../src/shared/charts/baseline-matrix-copy";
import { projectMatrixToGallery } from "../src/shared/charts/matrix-chart-projection";
import { readChartSpec, type MetricChartSpec } from "../src/shared/charts/chart-spec";
import { readMatrixFile, serializeMatrixFile } from "../src/shared/matrix-document";
import { normalizeDocument } from "../src/shared/work-items";

const source: MetricChartSpec = {
  kind: "baseline", title: "参考线·合成", description: "作者原句", source: "原出处", referenceUrl: "#",
  reference: { label: "独立参考点", value: 0 },
  measures: [{ label: "时延", unit: "ms", format: "number", better: "lower", scale: "linear", reversed: true }],
  rows: [
    { name: "同名", provider: "合成", group: "原组", values: [0], sourceObservation: 1 },
    { name: "同名", provider: "合成", group: "原组", values: [null], sourceObservation: 2 },
    { name: "未选", provider: "合成", group: "原组", values: [4], hidden: true },
  ],
};
const token = (dim: "row" | "column", index: number) => dim + "-baseline-" + index;

test("native baseline reference zero, author text, exact axis and same names survive a versioned matrix work file", () => {
  const before = JSON.stringify(source);
  const plan = planEditableBaselineMatrixCopy(source, [1,0], token);
  assert.deepEqual(plan.sourceIndices, [0,1]);
  assert.equal(plan.selectionCount, 2); assert.equal(plan.excludedCount, 1);
  const raw = normalizeDocument("matrix", serializeMatrixFile(plan.draft));
  const read = readMatrixFile(raw);
  assert.equal(read.spec.kind, "baseline");
  assert.deepEqual(read.spec.reference, source.reference);
  assert.deepEqual(read.spec.measures, source.measures);
  assert.deepEqual(read.spec.rows.map(row => row.values[0]), [0,null]);
  assert.deepEqual(read.rowIds, ["row-baseline-0","row-baseline-1"]);
  assert.deepEqual(read.weights, [0]);
  assert.equal(read.spec.description, source.description);
  assert.equal(JSON.stringify(source), before);
});

test("dedicated reverse keeps the author reference and exact selected source record without inventing a model row", () => {
  const draft = planEditableBaselineMatrixCopy(source, undefined, token).draft;
  draft.spec.rows.reverse(); draft.rowIds!.reverse();
  const second = projectEditableBaselineToGallery(draft, ["row-baseline-1"], ["column-baseline-0"]);
  assert.equal(second.kind, "baseline"); assert.deepEqual(second.reference, source.reference);
  assert.deepEqual(second.rows.map(row => [row.sourceObservation, row.values[0]]), [[2,null]]);
  assert.deepEqual(readChartSpec(JSON.stringify(second)), second);
  assert.throws(() => projectEditableBaselineToGallery(draft, ["row-stale"], ["column-baseline-0"]), /稳定标识/);
});

test("unsafe reference or row loss cannot be mistaken for a raw matrix copy", () => {
  const lost = { ...source, reference: { ...source.reference!, value: -0 }};
  assert.throws(() => planEditableBaselineMatrixCopy(lost, undefined, token), /完整保留/);
  assert.throws(() => planEditableBaselineMatrixCopy(source, [2], token), /可见/);
  assert.throws(() => planEditableBaselineMatrixCopy(source, undefined, () => "same"), /稳定行列/);
  const invalid = { ...source, rows: source.rows.map((row, index) => index === 0 ? { ...row, unknown: 1 } : row) };
  assert.throws(() => planEditableBaselineMatrixCopy(invalid, undefined, token), /完整保留/);
});


test("ordinary reverse requires the matching native baseline kind rather than silently dropping the reference", () => {
  const draft = planEditableBaselineMatrixCopy(source, undefined, token).draft;
  const request = { rows: ["row-baseline-0"], columns: ["column-baseline-0"] };
  assert.throws(() => projectMatrixToGallery(draft, { ...request, kind: "column" }), /原生图型/);
  const final = projectMatrixToGallery(draft, { ...request, kind: "baseline" });
  assert.equal(final.spec.kind, "baseline");
  assert.deepEqual(final.spec.reference, source.reference);
  assert.deepEqual(final.spec.rows.map(row => row.values[0]), [0]);
});
