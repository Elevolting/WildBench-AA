import assert from "node:assert/strict";
import { test } from "node:test";
import { matrixTableCellCues, matrixTableLegend } from "../src/app/builder/studio/_matrix/matrix-table-emphasis";
import { matrixToMarkdown } from "../src/app/builder/markdown-export";
import { cumulativeCounts } from "../src/app/builder/sample-statistics";
import { planEditableCumulativeMatrixCopy } from "../src/shared/charts/cumulative-matrix-copy";
import { projectMatrixToGallery } from "../src/shared/charts/matrix-chart-projection";
import { readChartSpec, type MetricChartSpec } from "../src/shared/charts/chart-spec";
import { readMatrixFile, serializeMatrixFile } from "../src/shared/matrix-document";
import { matrixPublication } from "../src/shared/matrix-scoring";
import { normalizeDocument } from "../src/shared/work-items";

const token = (kind: "row" | "column", index: number) => kind + "-synthetic-" + index;
const cumulative: MetricChartSpec = {
  kind: "cumulative", title: "累计原值", description: "作者原说明", source: "合成出处", referenceUrl: "#",
  measures: [{ label: "原轴名称", format: "number", unit: "ms", better: "lower", scale: "linear", reversed: true }],
  valuesEdited: true, selection: [2, 1, 4, 3, 0],
  rows: [
    { name: "同名", provider: "同厂", group: "分组", values: [0], sourceObservation: 12 },
    { name: "同名", provider: "同厂", group: "分组", values: [null], publicApi: null },
    { name: "同名", provider: "同厂", group: "分组", values: [0], publicApi: false },
    { name: "隐藏样本", provider: "同厂", group: "分组", values: [100], hidden: true },
    { name: "负观察", provider: "同厂", group: "分组", values: [-2] },
  ],
};

test("versioned work JSON retains cumulative meaning and the source's saved visible order, ties and 0 versus missing", () => {
  const before = JSON.stringify(cumulative);
  const plan = planEditableCumulativeMatrixCopy(cumulative, undefined, token);
  assert.deepEqual(plan.sourceIndices, [2, 1, 4, 0]);
  assert.deepEqual([plan.visibleSourceRows, plan.selectedMeasuredRows], [4, 3]);
  const canonical = normalizeDocument("matrix", serializeMatrixFile(plan.draft));
  const reopened = readMatrixFile(canonical);
  assert.deepEqual(reopened.rowIds, ["row-synthetic-2", "row-synthetic-1", "row-synthetic-4", "row-synthetic-0"]);
  assert.deepEqual(reopened.columnIds, ["column-synthetic-0"]);
  assert.deepEqual(reopened.spec.rows.map(row => row.values[0]), [0, null, -2, 0]);
  assert.deepEqual(reopened.spec.measures, cumulative.measures);
  assert.equal(reopened.spec.kind, "cumulative");
  assert.equal(reopened.spec.valuesEdited, true);
  assert.equal(reopened.spec.rows[0].publicApi, false);
  assert.equal(reopened.spec.rows[1].publicApi, null);
  assert.equal(reopened.spec.rows[3].sourceObservation, 12);
  assert.deepEqual([reopened.spec.title, reopened.spec.description, reopened.spec.source, reopened.spec.referenceUrl],
    [cumulative.title, cumulative.description, cumulative.source, cumulative.referenceUrl]);
  assert.deepEqual(reopened.weights, [0]);
  const publication = matrixPublication(reopened, reopened.presentation!);
  assert.equal(publication.displayAverage, false);
  assert.ok(publication.weightedRows.every(row => row.weightedScore === null));
  const nativeReadback = readChartSpec(JSON.stringify(reopened.spec));
  assert.equal(nativeReadback.kind, "cumulative");
  assert.deepEqual(cumulativeCounts(reopened.spec.rows.flatMap(({ values: [n] }) => n === null ? [] : [n])),
    [{ value: -2, count: 1 }, { value: 0, count: 3 }]);
  assert.equal(normalizeDocument("matrix", canonical), canonical);
  assert.equal(JSON.stringify(cumulative), before);
});

test("an explicit cumulative subset follows saved order and keeps a missing selected row", () => {
  const a = planEditableCumulativeMatrixCopy(cumulative, [1, 2], token);
  const b = planEditableCumulativeMatrixCopy(cumulative, [2, 1], token);
  assert.deepEqual(a.sourceIndices, [2, 1]);
  assert.deepEqual([a.visibleSourceRows, a.selectedMeasuredRows], [4, 1]);
  assert.deepEqual(a.draft.spec.rows.map(row => row.values[0]), [0, null]);
  assert.deepEqual(a.draft.rowIds, ["row-synthetic-2", "row-synthetic-1"]);
  assert.equal(serializeMatrixFile(a.draft), serializeMatrixFile(b.draft));
  for (const selection of [[3], [1, 1], [-1], [], new Array<number>(1)]) {
    assert.throws(() => planEditableCumulativeMatrixCopy(cumulative, selection, token), /不重复的可见/);
  }
  const noMeasured = planEditableCumulativeMatrixCopy(cumulative, [1], token);
  assert.equal(noMeasured.selectedMeasuredRows, 0);
  assert.deepEqual(noMeasured.draft.spec.rows.map(row => row.values[0]), [null]);
});

test("cumulative planning refuses date or would-be-lossy source fields and ID aliases before a write path", () => {
  const date = { ...cumulative, measures: [{ ...cumulative.measures[0], format: "date" as const }] };
  assert.throws(() => planEditableCumulativeMatrixCopy(date, undefined, token), /数值累计分布/);
  const lost = { ...cumulative, rows: cumulative.rows.map((row, index) => index === 2 ? { ...row, externalN: 0 } : row) };
  assert.throws(() => planEditableCumulativeMatrixCopy(lost, undefined, token), /无法无损保留/);
  const negativeZero = structuredClone(cumulative);
  negativeZero.rows[2].values[0] = -0;
  assert.throws(() => planEditableCumulativeMatrixCopy(negativeZero, undefined, token), /无法无损保留/);
  assert.throws(() => planEditableCumulativeMatrixCopy(cumulative, undefined, () => "same"), /稳定行列/);
});


test("reverse ECDF stays a native empirical sample projection and forbids an unrelated column target", () => {
  const plan = planEditableCumulativeMatrixCopy(cumulative, undefined, token);
  const draft = plan.draft;
  const request = { rows: [draft.rowIds![0], draft.rowIds![1], draft.rowIds![3]], columns: draft.columnIds! };
  assert.throws(() => projectMatrixToGallery(draft, { ...request, kind: "column" }), /原生图型/);
  const out = projectMatrixToGallery(draft, { ...request, kind: "cumulative" });
  assert.equal(out.spec.kind, "cumulative");
  assert.deepEqual(out.spec.rows.map(row=>row.values[0]), [0,null,0]);
  assert.deepEqual(cumulativeCounts(out.spec.rows.flatMap(({values:[n]})=>n===null?[]:[n])), [{value:0,count:2}]);
});


test("a cumulative source cannot advertise higher/lower rank or weighted composite even if a stale draft sets a weight", () => {
  const plan = planEditableCumulativeMatrixCopy(cumulative, undefined, token);
  const draft = { ...plan.draft, weights: [100] };
  const presentation = { ...draft.presentation!, showAverage: true, viewMode: "weighted-bar" as const };
  const output = matrixPublication(draft, presentation);
  assert.deepEqual(output.effectiveWeights, [0]);
  assert.equal(output.displayAverage, false);
  assert.equal(output.publishedRows.length, 4);
  assert.ok(output.publishedRows.every(row => row.weightedScore === null));
  assert.deepEqual(matrixTableCellCues(output.previewSpec,"academic"), [undefined]);
  assert.match(matrixTableLegend("academic", output.previewSpec.measures, "cumulative"), /不标优劣/);
  const md=matrixToMarkdown(output.previewSpec,output.publishedRows,true,output.weightedFormat);
  assert.match(md,/有效观测 3\/4/); assert.doesNotMatch(md,/加权综合分|\*\*0\*\*/);
});
