import assert from "node:assert/strict";
import { test } from "node:test";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { planEditableLinkedMatrixCopy, reconstructLinkedMatrixCandidate } from "../src/shared/charts/linked-matrix-copy";
import { readMatrixFile, serializeMatrixFile } from "../src/shared/matrix-document";

const id = (axis: string, index: number) => axis + "-linked-" + index;
const same = { name: "同名", provider: "同厂" };
const original = {
  kind: "linked", title: "作者原题", description: "作者原说明", source: "合成原出处", referenceUrl: "#", seriesRole: "model",
  x: { label: "原指标名相同", unit: "ms", scale: "linear", format: "number", better: "lower", reversed: true },
  y: { label: "原指标名相同", unit: "分", scale: "linear", format: "number", better: "higher", reversed: false },
  points: [
    { ...same, series: "显式系列", x: 40, y: 3, order: 0, samples: 0 },
    { ...same, series: "显式系列", x: 10, y: 0, order: -2 },
    { ...same, series: "显式系列", x: 10, y: 0, order: 2, samples: 7 },
    { ...same, series: "原序系列", x: 9, y: 0 },
    { ...same, series: "原序系列", x: 1, y: 2, samples: 0 },
  ],
};
const raw = JSON.stringify(original);

test("native connected scatter survives a cold Matrix round trip with both order modes, same coordinates, zeros and absence", () => {
  const candidate = planEditableLinkedMatrixCopy(raw, [4, 2, 0, 1, 3], id);
  assert.deepEqual(candidate.draft.spec.rows.map(row => [row.sourceObservation, ...row.values]),
    [[1, 40, 3, 0, 0], [2, 10, 0, null, -2], [3, 10, 0, 7, 2], [4, 9, 0, null, null], [5, 1, 2, 0, null]]);
  assert.deepEqual(candidate.draft.rowIds, [0, 1, 2, 3, 4].map(i => id("row", i)));
  assert.deepEqual(candidate.draft.weights, [0, 0, 0, 0]);
  assert.equal(candidate.draft.presentation?.showAverage, false);
  const { draft } = candidate;
  const columns = [3, 1, 2, 0];
  draft.columnIds = columns.map(i => draft.columnIds![i]);
  draft.spec.measures = columns.map(i => draft.spec.measures[i]);
  draft.spec.rows = draft.spec.rows.map(row => ({ ...row, values: columns.map(i => row.values[i]) })).reverse();
  draft.rowIds?.reverse();
  candidate.draft = readMatrixFile(serializeMatrixFile(draft));
  assert.deepEqual(reconstructLinkedMatrixCandidate(candidate), readChartSpec(raw));
  assert.equal(JSON.stringify(original), raw);
});

test("partial series, invalid roles/order/identity and collapsed raw fields do not turn into a different connected chart", () => {
  assert.throws(() => planEditableLinkedMatrixCopy(raw, [0, 2, 3, 4], id), /改变连接/);
  const only = planEditableLinkedMatrixCopy(raw, [4, 3], id);
  const restored = reconstructLinkedMatrixCandidate(only);
  assert.deepEqual(restored.points.map(p => [p.x, p.order, p.samples]), [[9, undefined, undefined], [1, undefined, 0]]);
  const forged = structuredClone(only);
  forged.linkage.columns.x = forged.linkage.columns.y;
  assert.throws(() => reconstructLinkedMatrixCandidate(forged), /原始列角色/);
  const hidden = structuredClone(only);
  hidden.draft.spec.rows[1].hidden = true;
  assert.throws(() => reconstructLinkedMatrixCandidate(hidden), /档位身份/);
  const invalidOrder = planEditableLinkedMatrixCopy(raw, [0, 1, 2], id);
  invalidOrder.draft.spec.rows[1].values[3] = 0;
  assert.throws(() => reconstructLinkedMatrixCandidate(invalidOrder), /档位顺序须完整且唯一/);
  assert.throws(() => planEditableLinkedMatrixCopy(raw.replace('"order":0', '"order":0,"ord\\u0065r":0'), [3, 4], id), /重复字段/);
  assert.throws(() => planEditableLinkedMatrixCopy(JSON.stringify({ ...original, seriesIdentityExtra: "不丢" }), [3, 4], id), /无法无损识别/);
});
