import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { readChartDocument, serializeChartDocument } from "../src/shared/charts/chart-document";
import { planProtectedPairedMatrix, readProtectedPairedMatrix, serializeProtectedPairedMatrix } from "../src/shared/charts/paired-matrix-copy";
import { preparePairedPlan } from "../src/shared/charts/paired-plan";
import { assertProtectedPairedUpdate, pairedChartSteps, planProtectedPairedChartCreation, projectPublicPairedDocument,
  readProtectedPairedDocument, serializeProtectedPairedDocument, verifyNewProtectedPairedChartSync } from "../src/shared/charts/protected-paired-document";

const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const original = { id: "synthetic-private-gallery", version: 4, library: "synthetic-private-library" };
const source = { id: "synthetic-private-matrix", version: 9, library: original.library };
const origin = { left: "private-column-0", right: "private-column-1", rows: ["private-row-0", "private-row-1"] };
const native = {
  kind: "paired", title: "同名配对", description: "作者文本原样保留", source: "原公开出处", referenceUrl: "#",
  measures: ["本轮", "上轮"].map(label => ({
    label, unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true, comparisonGroup: "同一公开实测口径",
  })),
  rows: [
    { name: "同名", provider: "合成", group: "甲", publicApi: null, sourceObservation: 11, values: [0, null] },
    { name: "同名", provider: "合成", group: "乙", publicApi: false, sourceObservation: 10, values: [3, 0] },
  ],
};

function fixture() {
  const base = planProtectedPairedMatrix(JSON.stringify(native), original, [1, 0], (axis, i) => "private-" + axis + "-" + i);
  const matrix = structuredClone(base);
  // Distinguish original Gallery record order, active Studio physical order,
  // chosen click order, and the observation metadata.
  matrix.draft.rowIds!.reverse();
  matrix.draft.spec.rows.reverse();
  matrix.draft.columnIds!.reverse();
  matrix.draft.spec.measures.reverse();
  for (const row of matrix.draft.spec.rows) row.values.reverse();
  matrix.draft.spec.rows[0].values[1] = 0.123456789;
  return { ...source, trashed: false, body: { id: source.id, kind: "matrix", document: serializeProtectedPairedMatrix(matrix) } };
}

test("native paired reverse retains current raw left/right on stable same-name rows and exports only the public native spec", () => {
  const actual = fixture();
  const plan = planProtectedPairedChartCreation(original.library, actual, origin, hash);
  const chosenOtherOrder = planProtectedPairedChartCreation(original.library, actual, { ...origin, rows: [...origin.rows].reverse() }, hash);
  assert.deepEqual(chosenOtherOrder, plan);
  assert.deepEqual(verifyNewProtectedPairedChartSync(original.library, actual, plan, hash), plan);
  const cold = readProtectedPairedDocument(plan.body.document);
  assert.equal(serializeProtectedPairedDocument(cold), plan.body.document);
  assert.equal(cold.privateOrigin.matrix.rawSha256, hash(new TextEncoder().encode(actual.body.document)));
  assert.deepEqual(cold.privateOrigin.originalGallery, original);
  assert.deepEqual(cold.privateOrigin.sourceColumns, { left: origin.left, right: origin.right });
  assert.deepEqual(cold.privateOrigin.rows.map(row => [row.sourceRowId, row.originalIndex]), [["private-row-1", 1], ["private-row-0", 0]]);
  assert.deepEqual(cold.document.spec.rows.map(row => row.targetRowId), cold.privateOrigin.rows.map(row => row.targetRowId));
  assert.throws(() => readChartDocument(plan.body.document), /kind/);
  const ordinary = projectPublicPairedDocument(cold);
  const out = serializeChartDocument(ordinary);
  for (const marker of ["privateOrigin", "sourceColumns", "originalIndex", "targetRowId", "synthetic-private", "private-column", "private-row", plan.id, cold.privateOrigin.matrix.rawSha256]) {
    assert.equal(out.includes(marker), false, marker);
  }
  assert.deepEqual(readChartDocument(out), ordinary);
  assert.equal(ordinary.spec.kind, "paired");
  if (ordinary.spec.kind !== "paired") throw new Error("invalid fixture kind");
  assert.deepEqual(ordinary.spec.rows.map(row => [row.name, row.group, row.sourceObservation, row.publicApi, row.values]), [
    ["同名", "乙", 10, false, [0.123456789, 0]], ["同名", "甲", 11, null, [0, null]],
  ]);
  assert.deepEqual(ordinary.spec.measures, native.measures);
  assert.equal(ordinary.spec.description, native.description);
  assert.equal(ordinary.spec.source, native.source);
  const a = planProtectedPairedChartCreation(original.library, actual, { ...origin, rows: [origin.rows[0]] }, hash);
  const b = planProtectedPairedChartCreation(original.library, actual, { ...origin, rows: [origin.rows[1]] }, hash);
  assert.notEqual(a.id, b.id);
});

test("reverse copy keeps the exact native document and stable row IDs across Web Crypto and Node", async () => {
  const matrix = fixture();
  const prepared = await preparePairedPlan(pairedChartSteps(original.library, matrix, origin), () => {});
  assert.deepEqual(verifyNewProtectedPairedChartSync(original.library, matrix, prepared, hash), prepared);
});

test("new source proof rejects unrelated, stale, whitespace-changed, removed, swapped and lossy sources or tampered creation", () => {
  const actual = fixture();
  const plan = planProtectedPairedChartCreation(original.library, actual, origin, hash);
  assert.throws(() => verifyNewProtectedPairedChartSync(original.library, { ...actual, version: 10 }, plan, hash), /原矩阵版本/);
  assert.throws(() => verifyNewProtectedPairedChartSync(original.library, {
    ...actual, body: { ...actual.body, document: " " + actual.body.document },
  }, plan, hash), /原矩阵版本/);
  assert.throws(() => verifyNewProtectedPairedChartSync(original.library, { ...actual, trashed: true }, plan, hash), /活动/);
  assert.throws(() => planProtectedPairedChartCreation("other", actual, origin, hash), /同一工作库/);
  assert.throws(() => planProtectedPairedChartCreation(original.library, actual,
    { ...origin, left: origin.right, right: origin.left }, hash), /原左右端/);
  assert.throws(() => planProtectedPairedChartCreation(original.library, actual,
    { ...origin, rows: ["removed-row"] }, hash), /来源行/);
  const matrix = readProtectedPairedMatrix(actual.body.document);
  matrix.draft.appearance = { ...matrix.draft.appearance, rowColorOverrides: { "row-0": "#aabbcc" } };
  assert.throws(() => planProtectedPairedChartCreation(original.library, {
    ...actual, body: { ...actual.body, document: serializeProtectedPairedMatrix(matrix) },
  }, origin, hash), /无法在原生配对图保真/);
  const edited = readProtectedPairedDocument(plan.body.document);
  edited.document.spec.rows[0].value.values[1] = 1;
  const editedCreation = { ...plan, body: { ...plan.body, document: serializeProtectedPairedDocument(edited) } };
  assert.throws(() => verifyNewProtectedPairedChartSync(original.library, actual, editedCreation, hash), /当前原值/);
  const publicOnly = serializeChartDocument(projectPublicPairedDocument(edited));
  assert.throws(() => planProtectedPairedChartCreation(original.library, {
    ...actual, body: { ...actual.body, document: publicOnly },
  }, origin, hash), /受保护配对草案|缺少必需字段/);
});

test("native paired update edits only raw cells; public origin cannot be rebound and the wire rejects loss", () => {
  const create = planProtectedPairedChartCreation(original.library, fixture(), origin, hash);
  const before = readProtectedPairedDocument(create.body.document);
  const changed = structuredClone(before);
  changed.document.spec.rows[0].value.values[0] = null;
  changed.document.spec.rows[1].value.values[1] = 0;
  const cold = readProtectedPairedDocument(serializeProtectedPairedDocument(changed));
  assert.doesNotThrow(() => assertProtectedPairedUpdate(before, cold));
  assert.doesNotThrow(() => assertProtectedPairedUpdate(cold, before)); // append the exact acknowledged before-image
  assert.deepEqual(cold.document.spec.rows.map(row => row.value.values), [[null, 0], [0, 0]]);
  assert.deepEqual(cold.privateOrigin, before.privateOrigin);

  const rebound = structuredClone(cold);
  [rebound.privateOrigin.rows[0].sourceRowId, rebound.privateOrigin.rows[1].sourceRowId] =
    [rebound.privateOrigin.rows[1].sourceRowId, rebound.privateOrigin.rows[0].sourceRowId];
  assert.throws(() => assertProtectedPairedUpdate(before, rebound), /不能改写/);
  const reordered = structuredClone(cold);
  reordered.document.spec.rows.reverse();
  assert.throws(() => assertProtectedPairedUpdate(before, reordered), /不能改写/);
  const swapped = structuredClone(cold);
  swapped.document.spec.measures.reverse();
  assert.throws(() => assertProtectedPairedUpdate(before, swapped), /不能改写/);
  const author = structuredClone(cold);
  author.document.spec.description += "不同作者";
  assert.throws(() => assertProtectedPairedUpdate(before, author), /作者内容/);
  const diffUnit = structuredClone(cold);
  diffUnit.document.spec.measures[1].unit = "USD/task";
  assert.throws(() => serializeProtectedPairedDocument(diffUnit), /已登记单位/);
  const missing = structuredClone(cold);
  missing.privateOrigin.rows.pop();
  assert.throws(() => serializeProtectedPairedDocument(missing), /漏掉/);
  const unknown = structuredClone(cold);
  Object.assign(unknown.document.spec.rows[0].value, { unknownSavedSource: "不能静默丢失" });
  assert.throws(() => serializeProtectedPairedDocument(unknown), /原样保存/);
  const negzero = structuredClone(cold);
  negzero.document.spec.rows[0].value.values[0] = -0;
  assert.throws(() => serializeProtectedPairedDocument(negzero), /负零/);
  const replay = create.body.document.replace('"rawSha256":', '"rawSh\\u0061256": "' + "a".repeat(64) + '", "rawSha256":');
  assert.notEqual(replay, create.body.document);
  assert.throws(() => readProtectedPairedDocument(replay), /重复字段/);
});
