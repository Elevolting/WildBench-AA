import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { planProtectedPairedMatrix, serializeProtectedPairedMatrix } from "../src/shared/charts/paired-matrix-copy";
import { planProtectedPairedChartCreation, readProtectedPairedDocument } from "../src/shared/charts/protected-paired-document";
import { prepareNativePairedDraft } from "../src/app/builder/chart-library/protected-native-paired-editor-model";

const library = "synth-protected-native";
const raw = JSON.stringify({ kind: "paired", title: "保护同名", description: "作者内容", source: "原出处", referenceUrl: "#",
  measures: ["前", "后"].map(label => ({ label, format: "number", scale: "linear", better: "lower", reversed: true,
    unit: "ms", comparisonGroup: "同一实测口径" })),
  rows: [
    { name: "同名", provider: "合成", group: "组甲", values: [0, null] },
    { name: "同名", provider: "合成", group: "组乙", values: [2, 0] },
  ] });
const matrix = planProtectedPairedMatrix(raw, { library, id: "synth-native-gallery", version: 5 }, [0, 1],
  (kind, index) => kind + "-synth-native-" + index);
const sourceId = "synth-matrix";
const planned = planProtectedPairedChartCreation(library, { library, id: sourceId, version: 7, trashed: false,
  body: { id: sourceId, kind: "matrix", document: serializeProtectedPairedMatrix(matrix) } },
{ left: "column-synth-native-0", right: "column-synth-native-1", rows: ["row-synth-native-0", "row-synth-native-1"] },
bytes => createHash("sha256").update(bytes).digest("hex"));
const snapshot = readProtectedPairedDocument(planned.body.document);
const { privateOrigin: { sourceColumns: { left, right } } } = snapshot;
const [a, b] = snapshot.document.spec.rows;
const edit = (row: string, col: string, value: string) => new Map([[row, new Map([[col, value]])]]);

test("paired native editor model retains 0 vs blank, exact source and raw precision on the second same-name row", () => {
  assert.deepEqual(prepareNativePairedDraft(snapshot, edit(a.targetRowId, left, "0.0")), { kind: "unchanged" });
  const result = prepareNativePairedDraft(snapshot, new Map([[b.targetRowId, new Map([[left, "0.123456789"], [right, ""]])]]));
  assert.equal(result.kind, "ready");
  if (result.kind !== "ready") throw new Error("unexpected test result");
  const cold = readProtectedPairedDocument(result.document);
  assert.deepEqual(cold.privateOrigin, snapshot.privateOrigin);
  assert.equal(cold.document.spec.description, "作者内容");
  assert.deepEqual(cold.document.spec.rows.map(({ value }) => [value.group, value.values]), [
    ["组甲", [0, null]], ["组乙", [0.123456789, null]],
  ]);
});

test("native pair model refuses unknown row, arbitrary side, unit suffix, negative zero, underflow and invalid strength", () => {
  for (const invalid of ["-0", "-0.00", "NaN", "1ms", "1e-999", "1000000000000001"]) {
    const result = prepareNativePairedDraft(snapshot, edit(b.targetRowId, right, invalid));
    assert.equal(result.kind, "invalid", invalid);
  }
  assert.equal(prepareNativePairedDraft(snapshot, edit("other-target", left, "7")).kind, "invalid");
  assert.equal(prepareNativePairedDraft(snapshot, edit(a.targetRowId, "other-column", "7")).kind, "invalid");
});
