import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultMatrixAppearance, type MatrixDraft } from "../src/shared/matrix-document";
import { readExcelRectangle } from "../src/shared/delimited-table";
import { applyMatrixRectPreview, matrixRectPreview } from "../src/shared/matrix-rect-paste";

function table(): MatrixDraft {
  return {
    presetId: "custom-saved", rowIds: ["row-a", "row-b", "row-c"],
    columnIds: ["score", "speed"], weights: [60, 40], sortByWeighted: false,
    appearance: defaultMatrixAppearance,
    spec: {
      kind: "matrix", title: "打分表", source: "合成数据", description: "", referenceUrl: "#",
      measures: [
        { label: "成绩", format: "number", better: "higher", reversed: false, scale: "linear" },
        { label: "耗时", format: "number", better: "lower", reversed: true, scale: "linear", unit: "ms" },
      ],
      rows: [
        { name: "同名", provider: "A", group: "A", values: [70, 300] },
        { name: "同名", provider: "A", group: "A", values: [80, 200] },
        { name: "第三项", provider: "A", group: "A", values: [60, 120] },
      ],
    },
  };
}
const origin = { rowId: "row-a", columnId: "score" };
test("rectangle updates only changed measurement flags for duplicate names, zero and missing values", () => {
  const publicMeasurements = ["row-a", "row-b"].flatMap(rowId => ["score", "speed"].map(columnId => ({
    rowId, columnId, sourceUrl: "https://example.org/data", dataset: "Synthetic", datasetVersion: "v1", handEdited: false,
  })));
  const draft = { ...table(), publicMeasurements };
  const preview = matrixRectPreview(draft, origin, "70\t0\n\t200");
  const changed = applyMatrixRectPreview(draft, preview);
  assert.deepEqual(changed.spec.rows.map(r => r.values), [[70, 0], [null, 200], [60, 120]]);
  assert.deepEqual(changed.publicMeasurements?.map(entry => entry.handEdited), [false, true, true, false]);
  assert.ok(publicMeasurements.every(entry => !entry.handEdited));
  assert.equal(changed.spec.rows[2], draft.spec.rows[2]);
});
test("Excel CRLF, quoted cells and a blank row preserve the paste geometry", () => {
  const input = "\uFEFF\"0\"\t80\r\n\t\r\n73\t\r\n";
  assert.deepEqual(readExcelRectangle(input).map(row => row.cells), [["0", "80"], ["", ""], ["73", ""]]);
  const draft = table();
  const preview = matrixRectPreview(draft, origin, input);
  assert.deepEqual(preview.errors, []);
  assert.equal(preview.cells.length, 6);
  const applied = applyMatrixRectPreview(draft, preview);
  assert.deepEqual(applied.spec.rows.map(row => row.values), [[0, 80], [null, null], [73, null]]);
  assert.deepEqual(applied.rowIds, draft.rowIds);
  assert.equal(applied.spec.measures, draft.spec.measures);
  assert.deepEqual(draft.spec.rows[0].values, [70, 300]);
});

test("bad values name the input row/column and ragged data cannot implicitly erase a cell", () => {
  const draft = table();
  const preview = matrixRectPreview(draft, origin, "82e\t90\n0");
  assert.match(preview.errors[0], /第 1 行、第 1 列（同名 \/ 成绩）/);
  assert.match(preview.errors[1], /第 2 行只有 1 列/);
  assert(preview.cells.some(cell => cell.value === 0 && !cell.error));
  assert.throws(() => applyMatrixRectPreview(draft, preview), /先更正/);
  assert.deepEqual(draft.spec.rows[1].values, [80, 200]);
  assert.throws(() => matrixRectPreview(draft, { ...origin, columnId: "speed" }, "12\t34"), /超出/);
});

test("current visible order can be different from stored order; stale cells reject the entire batch", () => {
  const draft = table();
  const preview = matrixRectPreview(draft, { ...origin, rowId: "row-b" }, "99\n88", ["row-b", "row-a"]);
  const result = applyMatrixRectPreview(draft, preview);
  assert.deepEqual(result.spec.rows.map(row => row.values), [[88, 300], [99, 200], [60, 120]]);
  result.spec.rows[1].values[0] = 81;
  assert.throws(() => applyMatrixRectPreview(result, preview), /重新预览/);
  const noop = matrixRectPreview(draft, origin, "70\t300");
  assert.equal(applyMatrixRectPreview(draft, noop), draft);
});
