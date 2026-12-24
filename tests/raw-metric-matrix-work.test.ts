import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { rankCorrelation } from "../src/app/builder/sample-statistics";
import { rankCorrelationMatrixPairs } from "../src/shared/charts/rank-correlation-matrix-copy";
import { classifyTernaryMatrixRows } from "../src/shared/charts/ternary-matrix-copy";
import { assertRawMetricMatrixWorkUnchanged, editRawMetricMatrixWork, makeRawMetricMatrixWorkDocument, projectPublicRawMetricMatrixWork,
  readRawMetricMatrixWorkDocument, restoreRawMetricMatrixWork, verifyNewRawMetricMatrixWorkSync, writeRawMetricMatrixWorkDocument }
  from "../src/shared/charts/raw-metric-matrix-work";
import { readMatrixFile } from "../src/shared/matrix-document";
import { normalizeDocument, readPortable } from "../src/shared/work-items";

const axis = { format: "number", better: "higher", scale: "linear", reversed: false };
const count = { ...axis, unit: "Token", componentOf: "原始总量" };
const name = { name: "同名续段", provider: "同厂", group: "原组" };
const title = { title: "原作品", description: "原作者留存。", source: "合成原出处", referenceUrl: "#" };
const rank = {
  ...title, kind: "rank-correlation",
  measures: [
    { ...axis, label: "时延", unit: "ms", better: "lower", reversed: true },
    { ...axis, label: "准确度", unit: "分" },
    { ...axis, label: "样本", unit: "项", role: "sample-count" },
  ],
  rows: [
    { ...name, values: [0, 1, null], publicApi: false },
    { ...name, values: [0, 3, 0], publicApi: null, hidden: false },
    { ...name, values: [2, 1, 2] },
    { ...name, values: [5, null, 1] },
    { ...name, values: [6, 2, 3], hidden: true },
  ],
  selection: [2, 1, 0, 3, 4],
};
const ternary = {
  ...title, kind: "ternary", valuesEdited: true,
  measures: [{ ...count, label: "甲量" }, { ...count, label: "乙量" }, { ...count, label: "丙量" }],
  rows: [
    { ...name, values: [0, 0, 0] },
    { ...name, values: [0, null, 3] },
    { ...name, values: [2, 3, 5] },
    { ...name, values: [4, 6, 10] },
    { ...name, values: [1, 2, 3], hidden: true },
  ],
  selection: [3, 2, 1, 0, 4],
};
const origin = (kind: "rank-correlation" | "ternary") => ({ library: "private-statistics-library", id: "private-source-" + kind,
  version: 9, raw: "\uFEFF" + JSON.stringify(kind === "ternary" ? ternary : rank, null, 2) + "\n" });
const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

test("shared private rank/ternary wrapper cold reads exact source cohort, raw values and stable roles without ordinary fallback", async () => {
  for (const kind of ["rank-correlation", "ternary"] as const) {
    const head = origin(kind);
    const source = await makeRawMetricMatrixWorkDocument(kind, head, [1, 3, 2, 0]);
    const raw = writeRawMetricMatrixWorkDocument(source);
    const cold = readRawMetricMatrixWorkDocument(raw);
    assert.deepEqual(cold, source);
    assert.equal(writeRawMetricMatrixWorkDocument(cold), raw);
    assert.equal(cold.source.rawSha256, hash(Buffer.from(head.raw)));
    assert.equal(JSON.parse(raw).draft.version, 1);
    assert.equal(cold.draft.rowIds!.length, 4);
    assert.equal(new Set(cold.draft.rowIds).size, 4);
    assert.deepEqual(cold.rows.map(r => r.sourceIndex), kind === "ternary" ? [0, 1, 2, 3] : [2, 1, 0, 3]);
    assert.ok(cold.draft.spec.rows.every(r => r.hidden !== true));
    assert.doesNotThrow(() => verifyNewRawMetricMatrixWorkSync(cold, head, hash));
    for (const stale of [{ ...head, raw: head.raw + " " }, { ...head, id: "stale-source" },
      { ...head, version: 8 }, { ...head, library: "other" }]) {
      assert.throws(() => verifyNewRawMetricMatrixWorkSync(cold, stale, hash));
    }
    assert.throws(() => readMatrixFile(raw), /不是 WildBench 矩阵作品/);
    assert.throws(() => normalizeDocument("matrix", raw), /不是 WildBench 矩阵作品/);
    assert.throws(() => readPortable(JSON.stringify({ id: "portable", version: 1, body: { id: "portable", kind: "matrix", document: raw } })),
      /不是 WildBench 矩阵作品/);
    assert.throws(() => readRawMetricMatrixWorkDocument(JSON.stringify(JSON.parse(raw).draft)), /缺少必要字段/);
    await assert.rejects(makeRawMetricMatrixWorkDocument(kind, head, [4]), /隐藏|不可见/);

    const publicSpec = projectPublicRawMetricMatrixWork(cold);
    assert.equal(publicSpec.kind, kind);
    assert.deepEqual(publicSpec.rows.map(r => r.values), cold.rows.map(r => r.initialValues));
    const plain = JSON.stringify(publicSpec);
    for (const token of [head.library, head.id, "initialValues", "rawSha256", "shares", "rowIds", ...cold.columnIds, ...cold.draft.rowIds!]) {
      assert.ok(!plain.includes(token), token);
    }

    const reorder = structuredClone(cold);
    const slots = [2, 1, 0];
    reorder.draft.rowIds!.reverse();
    reorder.draft.spec.rows.reverse();
    reorder.draft.columnIds = slots.map(i => reorder.draft.columnIds![i]);
    reorder.draft.spec.measures = slots.map(i => reorder.draft.spec.measures[i]);
    reorder.draft.spec.rows = reorder.draft.spec.rows.map(r => ({ ...r, values: slots.map(i => r.values[i]) }));
    assert.equal(writeRawMetricMatrixWorkDocument(reorder), raw);

    const duplicate = raw.replace('"sourceIndex":', '"sourceInde\\u0078":19,"sourceIndex":');
    assert.throws(() => readRawMetricMatrixWorkDocument(duplicate), /重复字段/);
    const unsupported = JSON.parse(raw);
    unsupported.draft.derivedRanks = [[1, 2, 3]];
    assert.throws(() => readRawMetricMatrixWorkDocument(JSON.stringify(unsupported)), /无法无损保留/);
    const hidden = structuredClone(cold);
    hidden.draft.spec.rows[0].hidden = true;
    assert.throws(() => writeRawMetricMatrixWorkDocument(hidden), /隐藏/);
  }
});

test("shared raw-cell editor reconciles zero/null and native derivations; undo only exact same binding and baseline", async () => {
  const head = origin("rank-correlation");
  const plan = await makeRawMetricMatrixWorkDocument("rank-correlation", head, [0, 1, 2, 3]);
  const wire = writeRawMetricMatrixWorkDocument(plan);
  const target = plan.rows.find(r => r.sourceIndex === 1)!.rowId;
  const untouched = plan.rows.find(r => r.sourceIndex === 0)!.rowId;
  const [first, , third] = plan.columnIds;
  assert.equal(editRawMetricMatrixWork(wire, [{ rowId: target, columnId: first, value: 0 }]), wire);
  const afterWire = editRawMetricMatrixWork(wire, [{ rowId: target, columnId: first, value: null },
    { rowId: untouched, columnId: third, value: 0 }]);
  const edited = readRawMetricMatrixWorkDocument(afterWire);
  assert.deepEqual(edited.rows, plan.rows);
  assert.deepEqual(edited.source, plan.source);
  assert.equal(edited.draft.spec.valuesEdited, true);
  assert.deepEqual(edited.draft.spec.rows.find((_, i) => edited.rows[i].rowId === target)?.values, [null, 3, 0]);
  assert.deepEqual(edited.draft.spec.rows.find((_, i) => edited.rows[i].rowId === untouched)?.values, [0, 1, 0]);
  const samePair = rankCorrelationMatrixPairs(edited.draft)[0];
  assert.equal(samePair.commonCount, 2); // No imputation or carry.
  assert.equal(rankCorrelation(samePair.observations), null);
  assert.doesNotThrow(() => assertRawMetricMatrixWorkUnchanged(plan, edited));
  assert.throws(() => verifyNewRawMetricMatrixWorkSync(edited, head, hash), /逐格一致/);
  assert.equal(restoreRawMetricMatrixWork(afterWire, wire), wire);
  assert.equal(projectPublicRawMetricMatrixWork(readRawMetricMatrixWorkDocument(restoreRawMetricMatrixWork(afterWire, wire))).valuesEdited, undefined);
  assert.throws(() => editRawMetricMatrixWork(wire, [{ rowId: target, columnId: first, value: -0 }]), /合法数值/);
  assert.throws(() => editRawMetricMatrixWork(wire, [{ rowId: target, columnId: "rank-derived", value: 1 }]), /稳定标识/);
  assert.throws(() => editRawMetricMatrixWork(wire, [{ rowId: target, columnId: first, value: 0 },
    { rowId: target, columnId: first, value: null }]), /重复/);
  const counterfeit = structuredClone(edited);
  delete counterfeit.draft.spec.valuesEdited;
  assert.throws(() => writeRawMetricMatrixWorkDocument(counterfeit), /提示/);
  const swapped = structuredClone(plan);
  [swapped.rows[0].sourceIndex, swapped.rows[1].sourceIndex] = [swapped.rows[1].sourceIndex, swapped.rows[0].sourceIndex];
  assert.throws(() => assertRawMetricMatrixWorkUnchanged(plan, swapped), /不能更改/);
  assert.throws(() => restoreRawMetricMatrixWork(afterWire, writeRawMetricMatrixWorkDocument(swapped)), /不能更改/);

  const comp = await makeRawMetricMatrixWorkDocument("ternary", origin("ternary"), [0, 1, 2, 3]);
  const compWire = writeRawMetricMatrixWorkDocument(comp);
  const firstRow = comp.rows[0].rowId;
  assert.equal(classifyTernaryMatrixRows(comp.draft)[0].status, "zero-total");
  assert.equal(classifyTernaryMatrixRows(comp.draft)[1].status, "missing");
  const plotted = editRawMetricMatrixWork(compWire, [{ rowId: firstRow, columnId: comp.columnIds[1], value: 4 }]);
  const proj = projectPublicRawMetricMatrixWork(readRawMetricMatrixWorkDocument(plotted));
  assert.deepEqual(proj.rows[0].values, [0, 4, 0]);
  assert.equal(classifyTernaryMatrixRows(readRawMetricMatrixWorkDocument(plotted).draft)[0].status, "plottable");
  assert.equal(restoreRawMetricMatrixWork(plotted, compWire), compWire);
  assert.equal(projectPublicRawMetricMatrixWork(readRawMetricMatrixWorkDocument(compWire)).valuesEdited, true); // Author's original flag.
  assert.throws(() => editRawMetricMatrixWork(compWire, [{ rowId: firstRow, columnId: comp.columnIds[0], value: -1 }]), /不能为负/);
  assert.throws(() => restoreRawMetricMatrixWork(plotted, wire), /不能更改/);
});
