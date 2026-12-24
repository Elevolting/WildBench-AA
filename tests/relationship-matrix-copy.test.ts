import assert from "node:assert/strict";
import { test } from "node:test";
import { readChartSpec, type XYChartSpec } from "../src/shared/charts/chart-spec";
import { editableRelationshipRoster, planEditableRelationshipMatrixCopy } from "../src/shared/charts/relationship-matrix-copy";
import { readMatrixFile, serializeMatrixFile } from "../src/shared/matrix-document";

const identify = (axis: string, i: number) => axis + "-xy-" + i;
function fixture(kind: "scatter" | "frontier") {
  const clean = { name: "同名", provider: "合成", series: "同系列", x: 0, y: -2.125 };
  const spec = readChartSpec(JSON.stringify({
    kind, title: "作者原题", description: "作者原说明", source: "合成原出处", referenceUrl: "https://example.test/raw",
    x: { label: "测量", unit: "USD/task", comparisonGroup: "合成口径", format: "usd", scale: "linear", better: "lower", reversed: true },
    y: { label: "测量", unit: "点", componentOf: "总量", format: "number", scale: "linear", better: "higher", reversed: false },
    points: [clean, { ...clean, samples: 0 }, { ...clean, order: 0 }, clean, { ...clean, x: 7, y: 0 }],
  }));
  if (spec.kind !== "scatter" && spec.kind !== "frontier") throw new TypeError("fixture");
  return spec;
}

test("explicit mixed scatter/Pareto picks keep coincident rows, genuine zero, units and unrenumbered original observations", () => {
  for (const kind of ["scatter", "frontier"] as const) {
    const source = fixture(kind);
    const original = structuredClone(source);
    const roster = editableRelationshipRoster(source);
    assert.deepEqual(roster.map(r => [r.sourceIndex, r.sourceObservation, r.unavailable.map(u => u.field)]), [
      [0, 1, []], [1, 2, ["samples"]], [2, 3, ["order"]], [3, 4, []], [4, 5, []],
    ]);
    const picked = Object.freeze([3, 0, 4]);
    const plan = planEditableRelationshipMatrixCopy(source, picked, identify);
    assert.notEqual(plan.sourceIndices, picked);
    assert.deepEqual([plan.sourceIndices, plan.selectionCount, plan.excludedCount], [[3, 0, 4], 3, 2]);
    const cold = readMatrixFile(serializeMatrixFile(plan.draft));
    assert.deepEqual(cold.rowIds, ["row-xy-3", "row-xy-0", "row-xy-4"]);
    assert.deepEqual(cold.columnIds, ["column-xy-0", "column-xy-1"]);
    assert.deepEqual(cold.spec.rows.map(row => [row.name, row.provider, row.group, row.sourceObservation, row.values]), [
      ["同名", "合成", "同系列", 4, [0, -2.125]], ["同名", "合成", "同系列", 1, [0, -2.125]], ["同名", "合成", "同系列", 5, [7, 0]],
    ]);
    assert.deepEqual(cold.spec.measures, [{ ...source.x, label: "X · 测量" }, { ...source.y, label: "Y · 测量" }]);
    assert.deepEqual([cold.spec.title, cold.spec.description, cold.spec.source, cold.spec.referenceUrl],
      [source.title, source.description, source.source, source.referenceUrl]);
    assert.deepEqual(cold.weights, [0, 0]);
    assert.equal(cold.sortByWeighted, false);
    assert.equal(cold.presentation?.showObservationMetadata, true);
    assert.equal(cold.presentation?.showAverage, false);
    assert.deepEqual(source, original);
    assert.deepEqual([source.points[1].samples, source.points[2].order], [0, 0]);
  }
});

test("dropping selected samples, order or another source field is prohibited before allocating any IDs", () => {
  const source = fixture("scatter");
  const both = { ...source, points: [...source.points, { ...source.points[0], samples: 0, order: 0 }] };
  const original = structuredClone(both);
  let allocations = 0;
  const allocate = (axis: string, i: number) => { allocations++; return identify(axis, i); };
  for (const [pick, message] of [
    [[0, 1], /来源记录 2.*样本数/], [[2], /来源记录 3.*观测顺序/], [[5, 4], /来源记录 6.*样本数、观测顺序/],
    [[3, 3], /不重复/], [[999], /有效/], [new Array<number>(1), /有效/], [[], /明确选择/],
  ] as const) {
    assert.throws(() => planEditableRelationshipMatrixCopy(both, pick, allocate), message);
  }
  assert.equal(allocations, 0);
  assert.deepEqual(both, original);
  assert.throws(() => planEditableRelationshipMatrixCopy(both, undefined as unknown as number[], allocate), /明确选择/);
  assert.throws(() => planEditableRelationshipMatrixCopy(both, [4], () => "colliding-id"), /独立/);
});

test("large native source keeps observation 500, unrepresentable unselected rows remain, and invalid null is not reinterpreted", () => {
  const scatter = fixture("frontier");
  const clean = scatter.points[0];
  const source: XYChartSpec = { ...scatter, points: Array.from({ length: 500 }, () => ({ ...clean })) };
  source.points[1] = { ...clean, series: "组".repeat(71) };
  source.points[2] = { ...clean, x: -0 };
  const roster = editableRelationshipRoster(source);
  assert.deepEqual(roster.slice(0, 3).map(row => row.unavailable.map(issue => issue.field)), [[], ["series"], ["signedZero"]]);
  const plan = planEditableRelationshipMatrixCopy(source, [499], identify);
  assert.equal(plan.draft.spec.rows[0].sourceObservation, 500);
  assert.equal(plan.draft.rowIds?.[0], "row-xy-499");
  assert.equal(plan.excludedCount, 499);
  assert.equal(Object.is(source.points[2].x, -0), true);
  assert.throws(() => planEditableRelationshipMatrixCopy(source, [1], identify), /原系列名称/);
  assert.throws(() => planEditableRelationshipMatrixCopy(source, [2], identify), /负零/);
  assert.throws(() => planEditableRelationshipMatrixCopy(source, Array.from({ length: 201 }, (_, i) => i + 3), identify), /200/);
  const invalid = { ...source, points: [{ ...clean, y: null }] } as unknown as XYChartSpec;
  assert.throws(() => planEditableRelationshipMatrixCopy(invalid, [0], identify), /有限数字/);
});
