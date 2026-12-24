import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { readChartDocument } from "../src/shared/charts/chart-document";
import { readChartSpec } from "../src/shared/charts/chart-spec";
import { assertProtectedLinkedUpdate, createProtectedLinkedDocument, projectPublicLinkedDocument,
  readProtectedLinkedDocument, serializeProtectedLinkedDocument, verifyNewProtectedLinkedDocumentSync }
  from "../src/shared/charts/protected-linked-document";
import { makeLinkedMatrixWorkDocument, writeLinkedMatrixWorkDocument } from "../src/shared/matrix-linked-work";
import { normalizeDocument, readPortable } from "../src/shared/work-items";

const library = "linked-private-workspace";
const point = { name: "同名原档位", provider: "同厂" };
const native = {
  kind: "linked", title: "作者的普通档位图", description: "仅样本和观测连线。保留标点！", source: "作者登记出处", referenceUrl: "#",
  x: { label: "原时延", unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true },
  y: { label: "原质量", unit: "分", format: "number", scale: "linear", better: "higher", reversed: false },
  seriesRole: "model", points: [
    { ...point, series: "明示", x: 3, y: 0, order: 0, samples: 0 },
    { ...point, series: "隐式", x: 9, y: 0 },
    { ...point, series: "明示", x: 3, y: 0, order: -2 },
    { ...point, series: "隐式", x: 1, y: 0, samples: 0 },
    { ...point, series: "隐式", x: 1, y: 0 }, // Identical name, series and coordinates, distinct source.
  ],
};
const nativeHead = { library, id: "authored-native-linked-source", version: 14, raw: "\uFEFF" + JSON.stringify(native) + "\n" };
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

async function fixture() {
  const matrix = await makeLinkedMatrixWorkDocument(nativeHead, [0, 1, 2, 3, 4]);
  const ids = [...matrix.draft.rowIds!];
  // The displayed row/column positions no longer match original ordinal or role.
  const slots = [3, 0, 2, 1];
  matrix.draft.rowIds!.reverse();
  matrix.draft.spec.rows.reverse();
  matrix.draft.columnIds = slots.map(i => matrix.draft.columnIds![i]);
  matrix.draft.spec.measures = slots.map(i => matrix.draft.spec.measures[i]);
  matrix.draft.spec.rows = matrix.draft.spec.rows.map(row => ({ ...row, values: slots.map(i => row.values[i]) }));
  const head = { library, id: "joined-linked-matrix-work", version: 7, raw: "\uFEFF" + writeLinkedMatrixWorkDocument(matrix) + "\n" };
  return { head, matrix, ids };
}

test("private native linked reverse uses exact current matrix bytes and whole stable original series, with no IDs in native visual", async () => {
  const { head, matrix, ids } = await fixture();
  const boxed = await createProtectedLinkedDocument(head, [ids[4], ids[0], ids[2], ids[1], ids[3]]);
  const bytes = serializeProtectedLinkedDocument(boxed);
  const cold = readProtectedLinkedDocument("\uFEFF" + bytes);
  assert.equal(serializeProtectedLinkedDocument(cold), bytes);
  assert.equal(serializeProtectedLinkedDocument(await createProtectedLinkedDocument(head, ids)), bytes);
  assert.deepEqual(cold.privateOrigin.source, { library, id: head.id, version: 7, rawSha256: hash(Buffer.from(head.raw)) });
  assert.deepEqual(cold.privateOrigin.nativeSource, { library, id: nativeHead.id, version: 14, rawSha256: matrix.source.rawSha256 });
  assert.deepEqual(cold.privateOrigin.sourceColumns, matrix.linkage.columns);
  assert.deepEqual(cold.privateOrigin.rows.map(row => [row.sourceRowId, row.sourceObservation, row.samples, row.order]),
    [[ids[0], 1, 0, 0], [ids[1], 2, null, null], [ids[2], 3, null, -2], [ids[3], 4, 0, null], [ids[4], 5, null, null]]);
  assert.equal(new Set(cold.privateOrigin.rows.map(row => row.targetPointId)).size, 5);
  assert.doesNotThrow(() => verifyNewProtectedLinkedDocumentSync(cold, head, hash));
  for (const changed of [{ ...head, raw: head.raw + " " }, { ...head, id: "another" },
    { ...head, version: 6 }, { ...head, library: "other-library" }]) {
    assert.throws(() => verifyNewProtectedLinkedDocumentSync(cold, changed, hash), /原字节已变化/);
  }
  const oneSeries = await createProtectedLinkedDocument(head, [ids[4], ids[3], ids[1]]);
  assert.doesNotThrow(() => verifyNewProtectedLinkedDocumentSync(oneSeries, head, hash));
  assert.deepEqual(projectPublicLinkedDocument(oneSeries).points.map(p => [p.x, p.y]), [[9, 0], [1, 0], [1, 0]]);
  await assert.rejects(createProtectedLinkedDocument(head, [ids[0], ids[1], ids[4]]), /完整系列/);
  await assert.rejects(createProtectedLinkedDocument(head, [ids[0], ids[0]]), /重复/);
  assert.throws(() => readChartDocument(bytes), /kind/);
  assert.throws(() => normalizeDocument("chart", bytes), /kind/);
  assert.throws(() => readPortable(JSON.stringify({ id: "private", version: 1, body: { id: "private", kind: "chart", document: bytes } })),
    /kind/);
  const visual = projectPublicLinkedDocument(cold);
  assert.deepEqual(visual, readChartSpec(JSON.stringify(native)));
  const json = JSON.stringify(visual);
  for (const mark of [library, head.id, nativeHead.id, ...ids, ...Object.values(matrix.linkage.columns),
    ...cold.privateOrigin.rows.map(row => row.targetPointId), "privateOrigin", "sourceObservation", "rawSha256", "targetPointId"]) {
    assert.ok(!json.includes(mark), mark);
  }
});

test("tagged linked points remain independent and readonly bindings withstand reorder, malformed input and tampered source proofs", async () => {
  const { head, matrix, ids } = await fixture();
  const initial = await createProtectedLinkedDocument(head, ids);
  const changed = structuredClone(initial);
  changed.document.points[4].x = 2;
  changed.document.points.reverse();
  changed.privateOrigin.rows.reverse();
  const wire = serializeProtectedLinkedDocument(changed);
  assert.doesNotThrow(() => assertProtectedLinkedUpdate(initial, readProtectedLinkedDocument(wire)));
  assert.deepEqual(projectPublicLinkedDocument(changed).points.map(p => [p.x, p.y, p.samples, p.order]),
    [[3, 0, 0, 0], [9, 0, undefined, undefined], [3, 0, undefined, -2], [1, 0, 0, undefined], [2, 0, undefined, undefined]]);
  assert.throws(() => verifyNewProtectedLinkedDocumentSync(changed, head, hash), /初值/);

  const reorderTamper = structuredClone(initial);
  [reorderTamper.privateOrigin.rows[3].sourceRowId, reorderTamper.privateOrigin.rows[4].sourceRowId] =
    [reorderTamper.privateOrigin.rows[4].sourceRowId, reorderTamper.privateOrigin.rows[3].sourceRowId];
  assert.deepEqual(projectPublicLinkedDocument(reorderTamper), projectPublicLinkedDocument(initial));
  assert.throws(() => assertProtectedLinkedUpdate(initial, reorderTamper), /不能改写/);
  assert.throws(() => verifyNewProtectedLinkedDocumentSync(reorderTamper, head, hash), /稳定来源/);
  const partial = structuredClone(initial);
  const removed = partial.privateOrigin.rows.pop()!;
  partial.document.points = partial.document.points.filter(p => p.targetPointId !== removed.targetPointId);
  assert.doesNotThrow(() => readProtectedLinkedDocument(serializeProtectedLinkedDocument(partial)));
  assert.throws(() => verifyNewProtectedLinkedDocumentSync(partial, head, hash), /完整系列/);
  const editedSamples = structuredClone(initial);
  editedSamples.privateOrigin.rows[0].samples = null;
  assert.throws(() => assertProtectedLinkedUpdate(initial, editedSamples), /不能改写/);
  const inventedOrder = structuredClone(initial);
  inventedOrder.privateOrigin.rows[1].order = 0;
  assert.throws(() => serializeProtectedLinkedDocument(inventedOrder), /档位顺序须完整/);
  const negativeZero = structuredClone(initial);
  negativeZero.document.points[1].y = -0;
  assert.throws(() => serializeProtectedLinkedDocument(negativeZero), /负零/);
  const duplicated = wire.replace('"targetPointId":', '"targetPointI\\u0064":"another","targetPointId":');
  assert.throws(() => readProtectedLinkedDocument(duplicated), /重复字段/);

  const leaked = JSON.parse(wire);
  leaked.document.points[0].sourceRowId = ids[0];
  assert.throws(() => readProtectedLinkedDocument(JSON.stringify(leaked)), /未知字段/);
  leaked.document.points[0] = JSON.parse(wire).document.points[0];
  leaked.document.libraryAppearance = { theme: "dark" };
  assert.throws(() => readProtectedLinkedDocument(JSON.stringify(leaked)), /未知字段/);

  matrix.draft.spec.rows[0].publicApi = false;
  await assert.rejects(createProtectedLinkedDocument({ ...head, raw: writeLinkedMatrixWorkDocument(matrix) }, ids),
    /不能在原生档位图无损保留/);
  delete matrix.draft.spec.rows[0].publicApi;
  matrix.draft.appearance.paletteMode = "distinct";
  await assert.rejects(createProtectedLinkedDocument({ ...head, raw: writeLinkedMatrixWorkDocument(matrix) }, ids),
    /不能在原生档位图无损保留/);
});
