import assert from "node:assert/strict";
import { test } from "node:test";
import { readChartDocument, serializeChartDocument, defaultChartAppearance } from "../src/shared/charts/chart-document";
import { readMatrixFile } from "../src/shared/matrix-document";
import { assertLinkedMatrixWorkSourceUnchanged, makeLinkedMatrixWorkDocument, projectPublicLinkedMatrixWork,
  readLinkedMatrixWorkDocument, verifyNewLinkedMatrixWork, writeLinkedMatrixWorkDocument } from "../src/shared/matrix-linked-work";
import { normalizeDocument, readPortable } from "../src/shared/work-items";

const row = { name: "同名", provider: "同厂" };
const source = {
  kind: "linked", title: "原作者真题", description: "合成原文", source: "合成出处", referenceUrl: "#",
  x: { label: "原时延", unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true },
  y: { label: "原分数", unit: "分", format: "number", scale: "linear", better: "higher", reversed: false },
  points: [
    { ...row, series: "明示顺序", x: 40, y: 4, order: 0, samples: 0 },
    { ...row, series: "保持原序", x: 9, y: 0 },
    { ...row, series: "明示顺序", x: 1, y: 7, order: -2 },
    { ...row, series: "保持原序", x: 1, y: 0, samples: 0 },
  ],
};
const head = { library: "private-linked-library", id: "private-linked-origin", version: 3, raw: "\uFEFF" + JSON.stringify(source, null, 2) + "\n" };

test("new linked work exact-source proof binds raw UTF-8 bytes, complete original series and immutable identities", async () => {
  const plan = await makeLinkedMatrixWorkDocument(head, [3, 2, 1, 0]);
  const file = writeLinkedMatrixWorkDocument(plan);
  assert.match(plan.source.rawSha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(plan.source.originalIndices, [0, 1, 2, 3]);
  assert.deepEqual(await verifyNewLinkedMatrixWork(file, head), plan);
  assert.equal(writeLinkedMatrixWorkDocument(await makeLinkedMatrixWorkDocument(head, [0, 1, 2, 3])), file);
  for (const changed of [{ ...head, library: "other" }, { ...head, id: "different" }, { ...head, version: 4 }]) {
    await assert.rejects(() => verifyNewLinkedMatrixWork(file, changed), /库、作品或版本/);
  }
  await assert.rejects(() => verifyNewLinkedMatrixWork(file, { ...head, raw: head.raw + " " }), /原图字节/);
  await assert.rejects(() => makeLinkedMatrixWorkDocument(head, [0, 1, 3]), /完整连线系列/);
  const altered = structuredClone(plan);
  altered.draft.spec.rows[0].values[0] = 41;
  await assert.rejects(() => verifyNewLinkedMatrixWork(writeLinkedMatrixWorkDocument(altered), head), /初始坐标/);
  assert.doesNotThrow(() => assertLinkedMatrixWorkSourceUnchanged(plan, altered));
  const renamedAxis = structuredClone(plan);
  renamedAxis.linkage.x.label = "另一个原轴";
  assert.throws(() => assertLinkedMatrixWorkSourceUnchanged(plan, renamedAxis), /不能换绑/);
});

test("the private linked wrapper rejects ordinary readers; deliberate bare chart export contains only original chart data", async () => {
  const original = await makeLinkedMatrixWorkDocument(head, [0, 1, 2, 3]);
  const edited = structuredClone(original);
  edited.draft.rowIds?.reverse();
  edited.draft.spec.rows.reverse();
  const slots = [3, 0, 2, 1];
  const { draft } = edited;
  draft.columnIds = slots.map(i => draft.columnIds![i]);
  draft.spec.measures = slots.map(i => draft.spec.measures[i]);
  draft.spec.rows = draft.spec.rows.map(row => ({ ...row, values: slots.map(i => row.values[i]) }));
  const bytes = writeLinkedMatrixWorkDocument(edited);
  const cold = readLinkedMatrixWorkDocument(bytes);
  assert.doesNotThrow(() => assertLinkedMatrixWorkSourceUnchanged(original, cold));
  assert.throws(() => readMatrixFile(bytes), /不是 WildBench 矩阵作品/);
  assert.throws(() => normalizeDocument("matrix", bytes), /不是 WildBench 矩阵作品/);
  assert.throws(() => readPortable(JSON.stringify({ id: "work", version: 1, body: { id: "work", kind: "matrix", document: bytes } })),
    /不是 WildBench 矩阵作品/);
  const view = projectPublicLinkedMatrixWork(cold);
  const json = serializeChartDocument({ spec: view, appearance: defaultChartAppearance });
  assert.deepEqual(readChartDocument(json).spec, readChartDocument(head.raw).spec);
  assert.deepEqual(view.points.map(p => [p.series, p.x, p.y, p.samples, p.order]),
    [["明示顺序", 40, 4, 0, 0], ["保持原序", 9, 0, undefined, undefined],
      ["明示顺序", 1, 7, undefined, -2], ["保持原序", 1, 0, 0, undefined]]);
  for (const canary of [head.library, head.id, original.source.rawSha256, ...original.draft.rowIds!, ...original.draft.columnIds!,
    "linkage", "sourceObservation", "wildbench-linked-matrix-work"]) assert.ok(!json.includes(canary));
  const duplicate = bytes.replace('"rawSha256":', '"rawSha25\\u0036":"anything","rawSha256":');
  assert.throws(() => readLinkedMatrixWorkDocument(duplicate), /重复字段/);
  const unknown = JSON.parse(bytes);
  unknown.draft.spec.orphan = "不应静默丢弃";
  assert.throws(() => readLinkedMatrixWorkDocument(JSON.stringify(unknown)), /无法无损保存/);
  const mismatched = JSON.parse(bytes);
  mismatched.source.originalIndices[0] = 4;
  mismatched.source.originalIndices.sort((a: number, b: number) => a - b);
  assert.throws(() => readLinkedMatrixWorkDocument(JSON.stringify(mismatched)), /恢复绑定不一致/);
});
