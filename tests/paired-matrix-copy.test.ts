import assert from "node:assert/strict";
import { test } from "node:test";
import { readMatrixFile, serializeMatrixFile } from "../src/shared/matrix-document";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { assertProtectedPairedMatrixOriginUnchanged, planProtectedPairedMatrix, projectProtectedPairedToGallery,
  readProtectedPairedMatrix, serializeProtectedPairedMatrix } from "../src/shared/charts/paired-matrix-copy";

const source = { library: "paired-private-synthetic", id: "gallery-pair", version: 8 };
const matrix = { library: source.library, id: "studio-pair", version: 2 };
const fixture = {
  kind: "paired", title: "合成原配对", description: "原作者说明", source: "合成出处", referenceUrl: "#",
  measures: ["旧版本", "新版本"].map(label => ({
    label, unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true, comparisonGroup: "同一测试版本/口径",
  })),
  rows: [
    { name: "同名", provider: "同厂", group: "组甲", sourceObservation: 1, publicApi: null, values: [0, null] },
    { name: "同名", provider: "同厂", group: "组乙", sourceObservation: 2, publicApi: false, values: [1.123456789, 0] },
    { name: "隐藏", provider: "同厂", group: "不选", hidden: true, values: [9, 9] },
  ],
};
const identity = (axis: "row" | "column", index: number) => `synth-${axis}-${index}`;
const plan = () => planProtectedPairedMatrix(JSON.stringify(fixture), source, [1, 0], identity);

test("legacy Matrix v1 cold read preserves paired kind and raw IDs but drops role/origin; its reader refuses the separate envelope", () => {
  const draft = plan();
  const bare = JSON.parse(serializeMatrixFile(draft.draft));
  assert.equal(bare.version, 1);
  const reopenedBare = readMatrixFile(JSON.stringify({ ...bare, privateOrigin: draft.privateOrigin }));
  assert.equal(reopenedBare.spec.kind, "paired");
  assert.deepEqual(reopenedBare.columnIds, ["synth-column-0", "synth-column-1"]);
  assert.deepEqual(reopenedBare.rowIds, ["synth-row-0", "synth-row-1"]);
  assert.deepEqual(reopenedBare.spec.rows.map(row => row.values), [[0, null], [1.123456789, 0]]);
  assert.equal("privateOrigin" in reopenedBare, false);
  const exact = serializeProtectedPairedMatrix(draft);
  assert.throws(() => readMatrixFile(exact), /不是 WildBench 矩阵/);
  assert.throws(() => readChartSpec(exact), /kind/);
  assert.equal(serializeProtectedPairedMatrix(readProtectedPairedMatrix(exact)), exact);
  assert.throws(() => readProtectedPairedMatrix(exact.replace(/("values": \[\s*)0,/, "$1-0,")), /负零/);
});

test("paired round trip retains explicit left/right roles and deep row origins through stored row/column reorder and legal raw edit", () => {
  const picked = plan(), reordered = structuredClone(picked);
  assert.deepEqual(picked.privateOrigin.rows.map(item => item.sourceIndex), [0, 1]); // click order not source order
  reordered.draft.rowIds!.reverse();
  reordered.draft.spec.rows.reverse();
  reordered.draft.columnIds!.reverse();
  reordered.draft.spec.measures.reverse();
  for (const row of reordered.draft.spec.rows) row.values.reverse();
  reordered.draft.spec.rows[0].values[1] = 2.987654321; // actual left, now at offset 1
  assert.doesNotThrow(() => assertProtectedPairedMatrixOriginUnchanged(picked, reordered));
  const cold = readProtectedPairedMatrix(serializeProtectedPairedMatrix(reordered));
  const side = { left: "synth-column-0", right: "synth-column-1", rows: ["synth-row-0", "synth-row-1"] };
  const projected = projectProtectedPairedToGallery(cold, matrix, side);
  assert.deepEqual(projected.spec.measures, fixture.measures);
  assert.deepEqual(projected.spec.rows.map(row => [row.values, row.sourceObservation, row.publicApi]),
    [[[2.987654321, 0], 2, false], [[0, null], 1, null]]);
  assert.deepEqual(projected.provenance.rows, [{ rowId: "synth-row-1", originalIndex: 1 }, { rowId: "synth-row-0", originalIndex: 0 }]);
  assert.deepEqual(projected.provenance.originalGallery, source);
  assert.deepEqual(projected.provenance.sourceColumns, { left: side.left, right: side.right });
  assert.deepEqual(cold.draft.weights, [0, 0]);
  assert.equal(cold.draft.presentation?.showAverage, false);
  assert.throws(() => projectProtectedPairedToGallery(cold, matrix, { ...side, left: side.right, right: side.left }), /核对原左右端/);
  assert.throws(() => projectProtectedPairedToGallery(cold, matrix, { ...side, rows: ["undefined-row"] }), /稳定配对来源行/);
  assert.throws(() => projectProtectedPairedToGallery(cold, { ...matrix, library: "other" }, side), /同一工作库/);
});

test("paired planning explicitly fails closed on old unknown units, different scopes, hidden indices and unsupported source fields", () => {
  for (const measure of [
    { unit: undefined }, { unit: "USD/task" }, { comparisonGroup: undefined }, { comparisonGroup: "另一口径" },
    { format: "percent" }, { reversed: false }, { better: "higher" }, { scale: "log" },
  ]) {
    const next = structuredClone(fixture);
    Object.assign(next.measures[1], measure);
    assert.throws(() => planProtectedPairedMatrix(JSON.stringify(next), source, [0], identity));
  }
  const stray = structuredClone(fixture);
  Object.assign(stray.rows[0], { unsupportedObservation: "不要丢" });
  assert.throws(() => planProtectedPairedMatrix(JSON.stringify(stray), source, [0], identity), /未知字段/);
  assert.throws(() => planProtectedPairedMatrix(JSON.stringify(fixture).replace('"unit":"ms"', '"un\\u0069t":"ms","unit":"ms"'), source, [0], identity), /重复字段/);
  assert.throws(() => planProtectedPairedMatrix(JSON.stringify(fixture).replace('"values":[0,null]', '"values":[-0,null]'), source, [0], identity), /负零/);
  assert.throws(() => planProtectedPairedMatrix(JSON.stringify(fixture), source, [2], identity), /可见配对/);
  assert.throws(() => planProtectedPairedMatrix(JSON.stringify({ ...fixture, libraryAppearance: { theme: "dark" } }), source, [0], identity), /外观/);
  const draft = plan(), falseAxis = structuredClone(draft);
  falseAxis.draft.spec.measures[0].label = "另一列名";
  assert.throws(() => serializeProtectedPairedMatrix(falseAxis), /左右列|指标定义/);
  const changedAuthor = structuredClone(draft);
  changedAuthor.draft.spec.description = "非原作者新说明";
  assert.throws(() => serializeProtectedPairedMatrix(changedAuthor), /作者说明/);
  const rebound = structuredClone(draft);
  rebound.privateOrigin.source.version++;
  assert.throws(() => assertProtectedPairedMatrixOriginUnchanged(draft, rebound), /不能重绑/);
});
