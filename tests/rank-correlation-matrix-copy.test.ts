import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { rankCorrelation } from "../src/app/builder/sample-statistics";
import { readMatrixFile, serializeMatrixFile } from "../src/shared/matrix-document";
import { normalizeDocument } from "../src/shared/work-items";
import { makeRankCorrelationMatrixCopy, projectRankCorrelationMatrixToGallery, rankCorrelationMatrixPairs,
  verifyNewRankCorrelationMatrixCopySync } from "../src/shared/charts/rank-correlation-matrix-copy";

const axis = { format: "number", better: "higher", scale: "linear", reversed: false };
const same = { name: "同名", provider: "同厂", group: "正式观察" };
const spec = {
  kind: "rank-correlation", title: "原作者的秩相关", description: "仅比较真实共同样本；不替换原值", source: "合成作者出处", referenceUrl: "#",
  measures: [{ ...axis, label: "延迟", unit: "ms", better: "lower", reversed: true },
    { ...axis, label: "质量", unit: "分" }, { ...axis, label: "样本数", unit: "项", role: "sample-count" }],
  rows: [
    { ...same, values: [0, 10, null], publicApi: false }, { ...same, values: [0, 12, 0], publicApi: null },
    { ...same, name: "缺质量", values: [3, null, 0] },
    { ...same, name: "另一观测", values: [5, 8, 0] },
    { ...same, name: "并列质量", values: [2, 8, null] },
    { ...same, name: "不可见", values: [0, 7, 1], hidden: true },
  ],
  selection: [4, 1, 3, 0, 2, 5], valuesEdited: true,
};
const head = { library: "private-correlation-library", id: "private-native-statistics-source", version: 13,
  raw: "\uFEFF" + JSON.stringify(spec, null, 2) + "\n" };
const hash = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

test("rank-correlation Matrix v1 cold read retains native raw metrics, original scope, distinct same names and real pair counts", async () => {
  const plan = await makeRankCorrelationMatrixCopy(head, [0, 1, 2, 3, 4]);
  const raw = serializeMatrixFile(plan.draft);
  assert.equal(JSON.parse(raw).version, 1);
  const cold = readMatrixFile(normalizeDocument("matrix", raw));
  assert.deepEqual(cold, plan.draft);
  assert.equal(cold.spec.kind, "rank-correlation");
  assert.deepEqual(cold.spec.measures, plan.draft.spec.measures);
  assert.equal(cold.spec.measures[2].role, "sample-count");
  assert.equal(cold.spec.measures[0].better, "lower");
  assert.equal(cold.spec.measures[0].unit, "ms");
  assert.equal(cold.spec.valuesEdited, true);
  assert.deepEqual(cold.weights, [0, 0, 0]);
  assert.deepEqual(plan.source.selectedIndices, [4, 1, 3, 0, 2]);
  assert.deepEqual(cold.spec.rows.map(row => row.values), [[2, 8, null], [0, 12, 0], [5, 8, 0], [0, 10, null], [3, null, 0]]);
  assert.equal(cold.spec.rows[1].name, cold.spec.rows[3].name);
  assert.notEqual(cold.rowIds![1], cold.rowIds![3]);
  assert.deepEqual([cold.spec.rows[1].publicApi, cold.spec.rows[3].publicApi], [null, false]);
  const pairs = rankCorrelationMatrixPairs(cold);
  assert.deepEqual(pairs.map(pair => [pair.visibleCount, pair.commonCount]), [[5, 4], [5, 3], [5, 2]]);
  assert.deepEqual(pairs[0].observations, [
    { rowId: cold.rowIds![0], left: -2, right: 8 }, { rowId: cold.rowIds![1], left: 0, right: 12 },
    { rowId: cold.rowIds![2], left: -5, right: 8 }, { rowId: cold.rowIds![3], left: 0, right: 10 },
  ]);
  assert.ok(Math.abs(rankCorrelation(pairs[0].observations)! - 8 / 9) < 1e-12);
  assert.equal(rankCorrelation(pairs[1].observations), null); // Constant observed column, not zero correlation.
  assert.equal(rankCorrelation(pairs[2].observations), null); // 2 common, not 3 or the whole roster.
  const publicFile = JSON.stringify(projectRankCorrelationMatrixToGallery(cold));
  assert.equal(JSON.parse(publicFile).kind, "rank-correlation");
  assert.deepEqual(JSON.parse(publicFile).rows.map((row: { values: unknown }) => row.values), cold.spec.rows.map(row => row.values));
  for (const marker of [head.library, head.id, "rawSha256", "rowBindings", "observations", ...cold.rowIds!, ...cold.columnIds!]) {
    assert.ok(!publicFile.includes(marker), marker);
  }
  assert.equal(serializeMatrixFile(cold), raw);
  const mistaken = JSON.parse(raw);
  mistaken.sourceProof = plan.source;
  assert.equal(Object.hasOwn(readMatrixFile(JSON.stringify(mistaken)), "sourceProof"), false);
});

test("rank-correlation stable exact-source proof refuses stale, subset fraud, guesses, and cold projection of derived metrics", async () => {
  const plan = await makeRankCorrelationMatrixCopy(head, [0, 1, 2, 3, 4]);
  assert.doesNotThrow(() => verifyNewRankCorrelationMatrixCopySync(plan, head, hash));
  assert.deepEqual(await makeRankCorrelationMatrixCopy(head, [4, 3, 2, 1, 0]), plan);
  for (const changed of [{ ...head, raw: head.raw + " " }, { ...head, id: "new-source" },
    { ...head, version: 14 }, { ...head, library: "other-lib" }]) {
    assert.throws(() => verifyNewRankCorrelationMatrixCopySync(plan, changed, hash), /字节已变化/);
  }
  const spoof = structuredClone(plan);
  [spoof.rowBindings[1].rowId, spoof.rowBindings[3].rowId] = [spoof.rowBindings[3].rowId, spoof.rowBindings[1].rowId];
  assert.throws(() => verifyNewRankCorrelationMatrixCopySync(spoof, head, hash), /稳定行列/);
  const wrong = structuredClone(plan);
  wrong.draft.spec.rows[1].values[0] = 0.5;
  assert.throws(() => verifyNewRankCorrelationMatrixCopySync(wrong, head, hash), /初始原样本/);
  const normalized = structuredClone(plan.draft);
  normalized.spec.kind = "matrix";
  assert.throws(() => projectRankCorrelationMatrixToGallery(normalized), /秩相关图型/);
  await assert.rejects(makeRankCorrelationMatrixCopy(head, [5]), /不可见/);
  await assert.rejects(makeRankCorrelationMatrixCopy(head, [1, 1]), /重复/);
  await assert.rejects(makeRankCorrelationMatrixCopy(head, []), /明确选择/);
  await assert.rejects(makeRankCorrelationMatrixCopy({ ...head, raw: head.raw.replace('"title":', '"titl\\u0065":"别名","title":') }, [0]),
    /重复字段/);
  await assert.rejects(makeRankCorrelationMatrixCopy({ ...head, raw: JSON.stringify({ ...spec, derivedRanks: [1, 2] }) }, [0]),
    /无法无损保留/);
  await assert.rejects(makeRankCorrelationMatrixCopy({ ...head, raw: JSON.stringify({ ...spec,
    libraryAppearance: { theme: "dark", labelPosition: "auto", paletteMode: "provider" } }) }, [0]), /作者外观/);
});
