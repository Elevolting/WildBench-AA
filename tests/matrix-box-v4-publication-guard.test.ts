import assert from "node:assert/strict";
import { test } from "node:test";
import { editableChartCopy } from "../src/shared/charts/editable-chart-copy";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { serializeMatrixDraft, serializeMatrixFile, type MatrixDraft } from "../src/shared/matrix-document";
import { normalizeDocument } from "../src/shared/work-items";
import { publishMatrixDocument, recomputePublication } from "../src/shared/matrix-publication-snapshot";

test("publication rejects protected v4 even with a separate scored column, and still opens legacy snapshots", () => {
  const source = readChartSpec(JSON.stringify({
    kind: "box", title: "合成箱线", description: "作者原话", source: "合成来源", referenceUrl: "#",
    measure: { label: "时".repeat(50), unit: "ms", format: "number", better: "lower", scale: "linear", reversed: true },
    rows: [{ name: "合成", provider: "样例", low: -3, q1: -2, median: 0, q3: 2, high: 6 }],
    whiskerPercentiles: [12.5, 85],
  }));
  const { draft: copied } = editableChartCopy(source, [0], (kind, i) => kind + "-id-" + i);
  const score = { label: "独立质量", format: "number", better: "higher", scale: "linear", reversed: false } as const;
  const draft: MatrixDraft = {
    ...copied, columnIds: [...copied.columnIds!, "score-id"], weights: [...copied.weights, 100],
    spec: { ...copied.spec, measures: [...copied.spec.measures, score],
      rows: copied.spec.rows.map(row => ({ ...row, values: [...row.values, 72] })) },
  };
  const protectedFile = serializeMatrixFile(draft);
  assert.equal(JSON.parse(protectedFile).version, 4);
  assert.throws(() => publishMatrixDocument(protectedFile), /箱线原指标与尾须口径.*可编辑矩阵 JSON/);
  const { boxTransfer: _boxTransfer, ...legacy } = draft;
  assert.ok(_boxTransfer);
  const ordinary = (value: MatrixDraft) => normalizeDocument("matrix", serializeMatrixDraft(value));
  const legacyV1 = publishMatrixDocument(ordinary(legacy));
  assert.equal(legacyV1.schema, 1);
  const legacyV2 = publishMatrixDocument(ordinary({
    ...legacy, publicMeasurements: [{ rowId: copied.rowIds![0], columnId: "score-id", dataset: "合成资料",
      datasetVersion: "v1", sourceUrl: "https://example.org/data/v1", handEdited: false }],
  }));
  assert.equal(legacyV2.schema, 2);
  for (const snapshot of [legacyV1, legacyV2]) {
    assert.deepEqual(recomputePublication(snapshot), snapshot.rows.map(row => row.weightedScore));
  }
});
