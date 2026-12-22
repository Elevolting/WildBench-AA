import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { readMatrixFile } from "../src/shared/matrix-document";
import { readPortable } from "../src/shared/work-items";
import { assertPersonalityRawBindingsUnchanged, assertPersonalityRawUpdate, makePersonalityRawMatrixWork, personalityRawPrivateView,
  projectPublicPersonalityRawSpec, readPersonalityRawMatrixWork, setPersonalityRawCell, verifyNewPersonalityRawMatrixWorkSync,
  writePersonalityRawMatrixWork, type PersonalityCopyChoice } from "../src/shared/charts/personality-raw-matrix-work";

const library = "source-personality-private-library";
const example = { name: "同名", provider: "同厂", group: "原池" };
const axis = { format: "number", better: "higher", scale: "linear", reversed: false };
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

function fixture(kind: "personality-tree" | "personality-ranking" | "fingerprint" | "trait-elo", weights?: number[]) {
  const count = kind === "personality-tree" ? 30 : 4;
  const measures = Array.from({ length: count }, (_, i) => ({ ...axis, label: "原特质 " + i,
    ...(kind === "trait-elo" && { unit: "Elo" }), ...(i === 1 && { role: "score" }) }));
  const rows = [
    { ...example, values: measures.map((_, i) => i === 1 ? null : i) },
    { ...example, values: measures.map((_, i) => i === 0 ? 0 : 12 - i), publicApi: false },
    { ...example, name: "第三同池", values: measures.map((_, i) => 100 + i) },
  ];
  const source = { kind, title: "原作者特质", description: "派生只是原值计算。", source: "合成说明", referenceUrl: "#",
    measures, rows, ...(weights === undefined ? {} : { weights }) };
  const head = { library, id: "private-source-" + kind, version: 5, raw: "\uFEFF" + JSON.stringify(source, null, 2) + "\n" };
  return { head, source };
}

test("tree freezes all 30 original traits and the complete input pool; missing and zero are not imputed", async () => {
  const { head, source } = fixture("personality-tree");
  const result = await makePersonalityRawMatrixWork(head, { kind: "pool" });
  const raw = writePersonalityRawMatrixWork(result);
  assert.equal(JSON.parse(raw).draft.version, 1);
  const cold = readPersonalityRawMatrixWork(raw);
  assert.deepEqual(cold, result);
  assert.equal(cold.draft.spec.measures.length, 30);
  assert.deepEqual(cold.draft.spec.rows.map(row => row.values), source.rows.map(row => row.values));
  assert.equal(cold.draft.spec.rows[0].values[0], 0);
  assert.equal(cold.draft.spec.rows[0].values[1], null);
  assert.deepEqual(personalityRawPrivateView(cold), { kind: "pool" });
  assert.doesNotThrow(() => verifyNewPersonalityRawMatrixWorkSync(cold, head, hash));
  assert.throws(() => readMatrixFile(raw), /不是 WildBench 矩阵作品/);
  assert.throws(() => readPortable(JSON.stringify({ id: "portable", version: 1, body: { id: "portable", kind: "matrix", document: raw } })),
    /不是 WildBench 矩阵作品/);
  await assert.rejects(makePersonalityRawMatrixWork({ ...head, raw: JSON.stringify({ ...source, measures: source.measures.slice(1),
    rows: source.rows.map(row => ({ ...row, values: row.values.slice(1) })) }) }, { kind: "pool" }), /30 个特质/);
  await assert.rejects(makePersonalityRawMatrixWork({ ...head, raw: JSON.stringify({ ...source,
    rows: source.rows.map((row, i) => ({ ...row, hidden: i === 1 })) }) }, { kind: "pool" }), /隐藏|完整/);
  await assert.rejects(makePersonalityRawMatrixWork({ ...head, raw: JSON.stringify({ ...source, selection: [0, 1] }) }, { kind: "pool" }),
    /无法无损保留/);
});

test("ranking preserves native signed weights separately from generic zero weights; absent and explicit zero are not defaulted", async () => {
  for (const weights of [[-2, 0, 1, 2], [0, 0, 0, 0], undefined]) {
    const { head } = fixture("personality-ranking", weights);
    const doc = await makePersonalityRawMatrixWork(head, { kind: "pool" });
    assert.deepEqual(doc.draft.spec.weights, weights);
    assert.deepEqual(doc.draft.weights, [0, 0, 0, 0]);
    assert.deepEqual(projectPublicPersonalityRawSpec(doc).weights, weights);
    assert.doesNotThrow(() => verifyNewPersonalityRawMatrixWorkSync(doc, head, hash));
    const tampered = structuredClone(doc);
    tampered.draft.spec.weights = [1, 1, 1, 1];
    assert.throws(() => verifyNewPersonalityRawMatrixWorkSync(tampered, head, hash), /原权重/);
    assert.throws(() => assertPersonalityRawBindingsUnchanged(doc, tampered), /原权重/);
  }
});

test("fingerprint explicit stable same-name choice is private; public native projection contains raw values, not z scores or private IDs", async () => {
  const { head, source } = fixture("fingerprint");
  const options: PersonalityCopyChoice = { kind: "fingerprint", originalIndex: 1 };
  const first = await makePersonalityRawMatrixWork(head, options);
  assert.deepEqual(personalityRawPrivateView(first), options);
  assert.notEqual(first.draft.rowIds![0], first.draft.rowIds![1]);
  await assert.rejects(makePersonalityRawMatrixWork(head, { kind: "pool" }), /指纹/);
  await assert.rejects(makePersonalityRawMatrixWork(head, { kind: "fingerprint", originalIndex: 3 }), /真实原样本/);
  const wire = writePersonalityRawMatrixWork(first);
  const edit = readPersonalityRawMatrixWork(setPersonalityRawCell(wire, first.draft.rowIds![1], first.draft.columnIds![0], null));
  assert.equal(edit.draft.spec.rows[1].values[0], null);
  assert.equal(edit.draft.spec.rows[0].values[0], 0);
  assert.equal(edit.locallyEdited, true);
  assert.doesNotThrow(() => assertPersonalityRawUpdate(first, edit));
  assert.throws(() => assertPersonalityRawUpdate(first, { ...edit, locallyEdited: false }), /编辑状态/);
  assert.throws(() => verifyNewPersonalityRawMatrixWorkSync(edit, head, hash), /完整原池/);
  const native = projectPublicPersonalityRawSpec(first);
  assert.deepEqual(native.rows.map(row => row.values), source.rows.map(row => row.values));
  const text = JSON.stringify(native);
  for (const key of [library, head.id, "view", "sourceRowId", "locallyEdited", "zScore", ...first.draft.rowIds!, ...first.draft.columnIds!]) {
    assert.ok(!text.includes(key), key);
  }
});

test("Elo keeps independent same-name sides, original Elo or null, and rejects false probability/role or stale exact source", async () => {
  const { head, source } = fixture("trait-elo");
  const pair = { kind: "trait-elo", originalFirst: 1, originalSecond: 0 } as const;
  const doc = await makePersonalityRawMatrixWork(head, pair);
  assert.deepEqual(personalityRawPrivateView(doc), pair);
  assert.deepEqual(projectPublicPersonalityRawSpec(doc).rows.map(row => row.values), source.rows.map(row => row.values));
  assert.doesNotThrow(() => verifyNewPersonalityRawMatrixWorkSync(doc, head, hash));
  await assert.rejects(makePersonalityRawMatrixWork(head, { ...pair, originalSecond: 1 }), /不同/);
  const swapped = await makePersonalityRawMatrixWork(head, { ...pair, originalFirst: 0, originalSecond: 1 });
  assert.throws(() => assertPersonalityRawBindingsUnchanged(doc, swapped), /已选原模型/);
  assert.throws(() => verifyNewPersonalityRawMatrixWorkSync(doc, { ...head, raw: head.raw + " " }, hash), /原字节/);
  assert.throws(() => verifyNewPersonalityRawMatrixWorkSync(doc, { ...head, version: 4 }, hash), /版本/);
  for (const measure of [{ format: "percent", unit: "%" }, { role: "sample-count" }, { unit: "ms" }, { better: "lower" }]) {
    await assert.rejects(makePersonalityRawMatrixWork({ ...head, raw: JSON.stringify({ ...source,
      measures: [{ ...source.measures[0], ...measure }, ...source.measures.slice(1)] }) }, pair), /原始数值|同口径原始 Elo/);
  }
  const duplicate = head.raw.replace('"title":', '"titl\\u0065":"another","title":');
  await assert.rejects(makePersonalityRawMatrixWork({ ...head, raw: duplicate }, pair), /重复字段/);
  await assert.rejects(makePersonalityRawMatrixWork({ ...head, raw: JSON.stringify({ ...source, estimatedWin: [0.75] }) }, pair),
    /无法无损保留/);
});
