import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { classifyTernaryMatrixRows, makeTernaryMatrixCopy, projectTernaryMatrixToGallery, verifyNewTernaryMatrixCopySync }
  from "../src/shared/charts/ternary-matrix-copy";
import { readMatrixFile, serializeMatrixFile } from "../src/shared/matrix-document";
import { normalizeDocument } from "../src/shared/work-items";

const axis = { unit: "Token", componentOf: "总 Token", format: "number", scale: "linear", better: "higher", reversed: false };
const row = { name: "同名", provider: "同厂", group: "同组" };
const spec = {
  kind: "ternary", title: "原三元图", description: "作者写的原说明。占比与实际Token分开。", source: "合成原出处", referenceUrl: "#",
  measures: [{ ...axis, label: "输入" }, { ...axis, label: "输出" }, { ...axis, label: "推理" }],
  rows: [
    { ...row, values: [0, 0, 0], publicApi: false },
    { ...row, values: [0, null, 0] },
    { ...row, values: [2, 3, 5], publicApi: null },
    { ...row, values: [4, 6, 10] },
    { ...row, values: [Number.MIN_VALUE, 1e15, 0] },
    { ...row, values: [0, 7, 0], hidden: true },
  ],
  selection: [4, 1, 3, 0, 2, 5],
  valuesEdited: true,
};
const head = { library: "private-ternary-library", id: "private-native-ternary-source", version: 17,
  raw: "\uFEFF" + JSON.stringify(spec, null, 2) + "\n" };
const hash = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

test("ternary Matrix v1 cold read preserves native raw composition, declared units, and separate zero/Missing/positive plot states", async () => {
  const candidate = await makeTernaryMatrixCopy(head, [3, 1, 2, 0, 4]);
  const bytes = serializeMatrixFile(candidate.draft);
  assert.equal(JSON.parse(bytes).version, 1);
  const cold = readMatrixFile(normalizeDocument("matrix", bytes));
  assert.deepEqual(cold, candidate.draft);
  assert.deepEqual(candidate.source.originalIndices, [0, 1, 2, 3, 4]);
  assert.deepEqual(cold.spec.measures.map(c => [c.label, c.unit, c.componentOf, c.scale]),
    [["输入", "Token", "总 Token", "linear"], ["输出", "Token", "总 Token", "linear"], ["推理", "Token", "总 Token", "linear"]]);
  assert.equal(cold.spec.valuesEdited, true);
  assert.deepEqual(cold.weights, [0, 0, 0]);
  assert.equal(cold.spec.rows[0].name, cold.spec.rows[1].name);
  assert.notEqual(cold.rowIds![0], cold.rowIds![1]);
  assert.deepEqual(cold.spec.rows.map(r => r.values), spec.rows.slice(0, 5).map(r => r.values));
  const chart = classifyTernaryMatrixRows(cold);
  assert.deepEqual(chart.map(r => r.status), ["zero-total", "missing", "plottable", "plottable", "plottable"]);
  assert.deepEqual(chart[0], { rowId: cold.rowIds![0], status: "zero-total", total: 0, raw: [0, 0, 0] });
  assert.deepEqual(chart[1], { rowId: cold.rowIds![1], status: "missing", raw: [0, null, 0] });
  assert.equal(chart[2].status, "plottable");
  assert.equal(chart[3].status, "plottable");
  assert.equal(chart[4].status, "plottable");
  if (chart[2].status === "plottable" && chart[3].status === "plottable" && chart[4].status === "plottable") {
    assert.deepEqual(chart[2].shares, [0.2, 0.3, 0.5]);
    assert.deepEqual(chart[3].shares, chart[2].shares); // Coincident plot, distinct originals.
    assert.deepEqual([chart[2].total, chart[3].total], [10, 20]);
    assert.notEqual(chart[2].rowId, chart[3].rowId);
    assert.deepEqual(chart[4].belowNumericResolution, [true, false, false]);
    assert.equal(chart[4].raw[0], Number.MIN_VALUE);
    assert.equal(chart[4].raw[2], 0);
  }
  const pub = projectTernaryMatrixToGallery(cold);
  assert.deepEqual(pub.rows.map(r => r.values), cold.spec.rows.map(r => r.values));
  const json = JSON.stringify(pub);
  for (const forbidden of [head.id, head.library, "shares", "rawSha256", ...cold.rowIds!, ...cold.columnIds!]) {
    assert.ok(!json.includes(forbidden), forbidden);
  }
  assert.equal(serializeMatrixFile(cold), bytes);
  assert.equal(Object.hasOwn(readMatrixFile(JSON.stringify({ ...JSON.parse(bytes), originalSource: candidate.source })), "originalSource"), false);
});

test("ternary source proof refuses inferred unit, non-linear, negative, unselected, and projected-ratio originals", async () => {
  const candidate = await makeTernaryMatrixCopy(head, [0, 1, 2, 3]);
  assert.doesNotThrow(() => verifyNewTernaryMatrixCopySync(candidate, head, hash));
  assert.deepEqual(await makeTernaryMatrixCopy(head, [3, 2, 0, 1]), candidate);
  for (const stale of [{ ...head, raw: head.raw + " " }, { ...head, version: 18 }, { ...head, library: "other" }, { ...head, id: "other" }]) {
    assert.throws(() => verifyNewTernaryMatrixCopySync(candidate, stale, hash), /原字节不一致/);
  }
  const ratio = structuredClone(candidate);
  ratio.draft.spec.rows[2].values = [20, 30, 50];
  assert.throws(() => verifyNewTernaryMatrixCopySync(ratio, head, hash), /原始三个组成/);
  const wrongKind = structuredClone(candidate.draft);
  wrongKind.spec.kind = "matrix";
  assert.throws(() => projectTernaryMatrixToGallery(wrongKind), /原图类型/);
  const wrongBinding = structuredClone(candidate);
  [wrongBinding.originalRows[0].rowId, wrongBinding.originalRows[1].rowId] =
    [wrongBinding.originalRows[1].rowId, wrongBinding.originalRows[0].rowId];
  assert.throws(() => verifyNewTernaryMatrixCopySync(wrongBinding, head, hash), /行列绑定/);
  await assert.rejects(makeTernaryMatrixCopy(head, [5]), /隐藏/);
  await assert.rejects(makeTernaryMatrixCopy(head, [0, 0]), /重复/);
  await assert.rejects(makeTernaryMatrixCopy({ ...head, raw: JSON.stringify({ ...spec, measures: spec.measures.slice(0, 2) }) }, [0]), /恰好三个/);
  for (const measure of [{ unit: "不同单位" }, { componentOf: "不同总量" }, { scale: "log" }, { unit: undefined }]) {
    await assert.rejects(makeTernaryMatrixCopy({ ...head, raw: JSON.stringify({ ...spec,
      measures: [{ ...spec.measures[0], ...measure }, ...spec.measures.slice(1)] }) }, [0]), /同一单位/);
  }
  await assert.rejects(makeTernaryMatrixCopy({ ...head, raw: JSON.stringify({ ...spec,
    rows: [{ ...spec.rows[0], values: [-1, 0, 0] }, ...spec.rows.slice(1)] }) }, [0]), /非负数/);
  await assert.rejects(makeTernaryMatrixCopy({ ...head, raw: head.raw.replace('"unit":', '"un\\u0069t":"bad","unit":') }, [0]), /重复字段/);

  // Explicitly authored percentage units are raw numbers, never replaced by newly derived shares.
  const percents = { ...spec, measures: spec.measures.map(m => ({ ...m, unit: "%", format: "percent" })) };
  const percent = await makeTernaryMatrixCopy({ ...head, raw: JSON.stringify(percents) }, [3]);
  assert.deepEqual(projectTernaryMatrixToGallery(percent.draft).rows[0].values, [4, 6, 10]);
  assert.deepEqual(classifyTernaryMatrixRows(percent.draft)[0], { rowId: percent.draft.rowIds![0], status: "plottable",
    total: 20, raw: [4, 6, 10], shares: [0.2, 0.3, 0.5], belowNumericResolution: [false, false, false] });
});
