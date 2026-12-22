import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { createEditableCopy } from "../src/app/builder/chart-library/create-editable-copy";
import { readChartDocument, serializeChartDocument } from "../src/shared/charts/chart-document";
import { planProtectedRelationshipDocument, projectPublicRelationshipDocument, readProtectedRelationshipDocument,
  serializeProtectedRelationshipDocument, verifyNewProtectedRelationshipDocument, type CleanRelationshipHistory }
  from "../src/shared/charts/protected-relationship-document";
import { readMatrixFile, serializeMatrixFile } from "../src/shared/matrix-document";
import type { Item } from "../src/shared/work-items";
import type { WorkSummary } from "../src/shared/work-library";

const library = "private-xy-library", id = "private-original-xy";
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const figure = (kind: "scatter" | "frontier") => ({
  kind, title: "同名原值关系", description: "作者说明（只存原话）", source: "合成出处", referenceUrl: "#", seriesRole: "model",
  x: { label: "同名轴", unit: "USD/task", format: "usd", scale: "linear", better: "lower", reversed: true },
  y: { label: "同名轴", unit: "ms", format: "number", scale: "linear", better: "higher", reversed: false },
  points: [
    { name: "同名", provider: "合成", series: "甲", x: 0, y: 0 },
    { name: "同名", provider: "合成", series: "乙", x: 0, y: 0 },
    { name: "同名", provider: "合成", series: "甲", x: 1, y: 4 },
    { name: "同名", provider: "合成", series: "乙", x: 3, y: 1 }, // dominated, and still a real observation
  ],
});

async function historicalCopy(original: unknown, chosen: number[] | null = null) {
  const native: Item = { id, version: 6, body: { id, kind: "chart", document: "\uFEFF" + JSON.stringify(original, null, 2) + "\n" } };
  const known = new Map<string, Item>([[native.id, native]]);
  const operations = new Map<string, string>();
  // This is the actual ordinary Gallery action with only the work-library
  // ports injected. The test does not fabricate the legacy initial digest.
  const real = await createEditableCopy({ library, item: native, ...(chosen === null ? {} : { selection: chosen }) }, () => true, {
    library: () => library,
    list: async () => [...known.values()].map(item => ({
      id: item.id, version: item.version, kind: item.body.kind, count: 2, title: "合成", trashed: false, updatedAt: "", lastOpened: null,
    } satisfies WorkSummary)),
    read: async key => { const item = known.get(key); assert.ok(item); return item; },
    async save(target, document, options) {
      assert.ok(options?.operationId, "the real action supplies an immutable original operation");
      const saved = { ...target, version: 1, body: { ...target.body, document } };
      known.set(saved.id, saved);
      operations.set(saved.id, options.operationId);
      return saved;
    },
    digest: async raw => raw === null ? null : hash(new TextEncoder().encode(raw)),
  });
  const saved = known.get(real.id)!;
  const gallery = { library, id: native.id, version: native.version, raw: native.body.document };
  const matrixV1 = { library, id: saved.id, version: 1 as const, raw: saved.body.document, operationId: operations.get(saved.id)! };
  const history: CleanRelationshipHistory = { gallery, matrixV1, activeMatrix: { ...matrixV1, trashed: false }, creationSelection: chosen };
  const draft = readMatrixFile(matrixV1.raw);
  const selection = { x: draft.columnIds![0], y: draft.columnIds![1], rows: [...draft.rowIds!] };
  return { history, draft, selection };
}

test("historically proven native scatter and Pareto retain both separate axes, same-name coincident rows, zero and dominated raw records", async () => {
  for (const kind of ["scatter", "frontier"] as const) {
    const original = figure(kind), { history, draft, selection } = await historicalCopy(original);
    assert.equal(draft.spec.kind, "matrix");
    assert.deepEqual(draft.weights, [0, 0]);
    assert.deepEqual(draft.spec.measures.map(m => m.label), ["X · 同名轴", "Y · 同名轴"]);
    const reversedClickOrder = { ...selection, rows: [...selection.rows].reverse() };
    const plan = planProtectedRelationshipDocument(history, reversedClickOrder, hash);
    assert.deepEqual(plan, planProtectedRelationshipDocument(history, selection, hash));
    assert.doesNotThrow(() => verifyNewProtectedRelationshipDocument(plan, history, hash));
    const exact = serializeProtectedRelationshipDocument(plan);
    const cold = readProtectedRelationshipDocument(exact);
    assert.equal(serializeProtectedRelationshipDocument(cold), exact);
    assert.throws(() => readChartDocument(exact), /kind/);
    const plain = serializeChartDocument(projectPublicRelationshipDocument(cold));
    const reopened = readChartDocument(plain).spec;
    assert.equal(reopened.kind, kind);
    if (reopened.kind !== "scatter" && reopened.kind !== "frontier") assert.fail("expected native coordinates");
    assert.deepEqual(reopened.x, original.x);
    assert.deepEqual(reopened.y, original.y);
    assert.equal(reopened.seriesRole, "model");
    assert.deepEqual(reopened.points.map(({ series, x, y }) => [series, x, y]), [["甲", 0, 0], ["乙", 0, 0], ["甲", 1, 4], ["乙", 3, 1]]);
    assert.deepEqual(cold.privateOrigin.points.map(row => [row.sourceRowId, row.originalObservation]),
      selection.rows.map((row, i) => [row, i + 1]));
    for (const mark of [history.gallery.id, history.matrixV1.id, history.matrixV1.operationId, selection.x,
      selection.rows[0], "privateOrigin", "targetPointId", "rawSha256", "weights", "score"]) assert.equal(plain.includes(mark), false, mark);
  }
});

test("current raw edits retain stable axes/rows through order changes, reject null selection and lock original semantics", async () => {
  const original = figure("frontier");
  const { history, draft, selection } = await historicalCopy(original, [0, 1, 3]);
  const selected = { ...selection, rows: [selection.rows[2], selection.rows[0]] };
  const changed = structuredClone(draft);
  changed.rowIds!.reverse(); changed.spec.rows.reverse();
  changed.columnIds!.reverse(); changed.spec.measures.reverse();
  for (const row of changed.spec.rows) row.values.reverse();
  changed.spec.rows[0].values[1] = 7.123456789; // original X despite viewed column reversal
  history.activeMatrix.version = 2;
  history.activeMatrix.raw = serializeMatrixFile(changed);
  const doc = planProtectedRelationshipDocument(history, selected, hash);
  assert.deepEqual(doc.privateOrigin.points.map(row => row.originalObservation), [1, 4]);
  assert.deepEqual(projectPublicRelationshipDocument(doc).spec.points.map(({ x, y }) => [x, y]), [[0, 0], [7.123456789, 1]]);
  changed.spec.rows[0].values[1] = null;
  history.activeMatrix.raw = serializeMatrixFile(changed);
  assert.throws(() => planProtectedRelationshipDocument(history, selected, hash), /缺测 X\/Y/);
  assert.equal(planProtectedRelationshipDocument(history, { ...selection, rows: [selection.rows[0]] }, hash).document.spec.points.length, 1);
  assert.throws(() => planProtectedRelationshipDocument(history, { ...selected, x: selection.y, y: selection.x }, hash), /不能交换/);
  changed.spec.rows[0].group = "误换组";
  history.activeMatrix.raw = serializeMatrixFile(changed);
  assert.throws(() => planProtectedRelationshipDocument(history, selected, hash), /重绑|改写/);
});

test("no guessed units, no fabricated old Matrix receipt, no mixed origin or appearance discarded", async () => {
  const original = figure("scatter");
  const unitless = { ...original, x: { ...original.x, unit: undefined }, y: { ...original.y, unit: undefined } };
  // Runtime port serializes missing as absent, just like the source file.
  const { history, selection } = await historicalCopy(unitless);
  const doc = planProtectedRelationshipDocument(history, selection, hash);
  const visual = projectPublicRelationshipDocument(doc).spec;
  assert.equal(visual.x.unit, undefined);
  assert.equal(visual.y.unit, undefined);
  assert.equal(visual.x.reversed, true);
  assert.equal(visual.y.better, "higher");

  assert.throws(() => planProtectedRelationshipDocument({
    ...history, matrixV1: { ...history.matrixV1, operationId: "guessed-operation" },
  }, selection, hash), /真实初建正文/);
  assert.throws(() => planProtectedRelationshipDocument({
    ...history, activeMatrix: { ...history.activeMatrix, raw: " " + history.activeMatrix.raw },
  }, selection, hash), /同一矩阵 v1/);
  assert.throws(() => planProtectedRelationshipDocument({
    ...history, activeMatrix: { ...history.activeMatrix, library: "elsewhere" },
  }, selection, hash), /同库原图历史/);
  assert.throws(() => planProtectedRelationshipDocument({
    ...history, gallery: { ...history.gallery, raw: JSON.stringify({ ...unitless, points: [{ ...unitless.points[0], samples: 0 }, ...unitless.points.slice(1)] }) },
  }, selection, hash), /样本数/);
  assert.throws(() => planProtectedRelationshipDocument({
    ...history, gallery: { ...history.gallery, raw: JSON.stringify({ ...unitless, libraryAppearance: { theme: "dark" } }) },
  }, selection, hash), /字段/);
  assert.throws(() => verifyNewProtectedRelationshipDocument(doc, {
    ...history, gallery: { ...history.gallery, raw: history.gallery.raw + " " },
  }, hash), /字节/);
  const wire = serializeProtectedRelationshipDocument(doc);
  const repeated = wire.replace('"originalObservation": 1', '"originalObserv\\u0061tion": 1, "originalObservation": 1');
  assert.notEqual(wire, repeated);
  assert.throws(() => readProtectedRelationshipDocument(repeated), /重复字段/);
});
