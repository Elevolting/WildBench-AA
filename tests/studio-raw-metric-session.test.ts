import assert from "node:assert/strict";
import { test } from "node:test";
import { readChartDocument } from "../src/shared/charts/chart-document";
import { editRawMetricMatrixWork, makeRawMetricMatrixWorkDocument, readRawMetricMatrixWorkDocument, restoreRawMetricMatrixWork,
  writeRawMetricMatrixWorkDocument } from "../src/shared/charts/raw-metric-matrix-work";
import { acceptRawMetricRevision, rawMetricDownload, rawMetricStudioSession, verifyRawMetricExportHead }
  from "../src/app/builder/studio/_matrix/studio-raw-metric-session";
import type { Item } from "../src/shared/work-items";

test("Studio holds exact protected base, restores confirmed edits and produces distinct full/private vs native public JSON", async () => {
  const library = "studio-original-private-library", sourceId = "actual-source-id";
  const id = "raw-metric-work-demo";
  const axis = { unit: "个", componentOf: "原总量", format: "number", scale: "linear", better: "higher", reversed: false };
  const raw = JSON.stringify({ kind: "ternary", title: "合成构成图", description: "原作者", source: "合成来源", referenceUrl: "#",
    measures: [{ ...axis, label: "甲" }, { ...axis, label: "乙" }, { ...axis, label: "丙" }],
    rows: [
      { name: "同名", provider: "甲", group: "原组", values: [0, null, 3] },
      { name: "同名", provider: "甲", group: "原组", values: [0, 0, 0] },
    ] });
  const doc = await makeRawMetricMatrixWorkDocument("ternary", { library, id: sourceId, version: 2, raw }, [0, 1]);
  const first = writeRawMetricMatrixWorkDocument(doc);
  const start: Item = { id, version: 1, body: { id, kind: "matrix", document: first } };
  const base = rawMetricStudioSession(start, library, id);
  const second = editRawMetricMatrixWork(first, [{ rowId: doc.rows[0].rowId, columnId: doc.columnIds[1], value: 0 }]);
  const saved: Item = { id, version: 2, body: { ...start.body, document: second } };
  const session = acceptRawMetricRevision(base, saved, second, "edit");
  assert.deepEqual(session.undo, [first]);
  const privateCopy = rawMetricDownload(session, "private");
  assert.equal(privateCopy.document, second);
  assert.match(privateCopy.fileName, /v2-private\.json$/);
  assert.equal(readRawMetricMatrixWorkDocument(privateCopy.document).draft.spec.rows[0].values[1], 0);
  const visual = rawMetricDownload(session, "public");
  assert.match(visual.fileName, /v2-chart\.json$/);
  const spec = readChartDocument(visual.document).spec;
  assert.equal(spec.kind, "ternary");
  if (spec.kind !== "ternary") assert.fail("native");
  assert.deepEqual(spec.rows.map(r => r.values), [[0, 0, 3], [0, 0, 0]]);
  for (const marker of [library, sourceId, "rawSha256", "initialValues", ...doc.columnIds, ...doc.draft.rowIds!]) {
    assert.ok(!visual.document.includes(marker), marker);
  }
  assert.throws(() => readRawMetricMatrixWorkDocument(visual.document), /缺少必要字段/);
  assert.throws(() => acceptRawMetricRevision(base, saved, first, "edit"), /不一致/);
  assert.throws(() => verifyRawMetricExportHead(session, start), /已变化/);
  assert.throws(() => verifyRawMetricExportHead(session, { ...saved, body: { ...saved.body, document: first } }), /已变化/);
  assert.doesNotThrow(() => verifyRawMetricExportHead(session, saved));

  const restoredWire = restoreRawMetricMatrixWork(saved.body.document, session.undo[0]);
  const restored = acceptRawMetricRevision(session, { ...start, version: 3 }, restoredWire, "undo");
  assert.equal(restored.item.body.document, first);
  assert.deepEqual(restored.undo, []);
  assert.equal(restored.document.draft.spec.rows[0].values[1], null);
});
