import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { planBoxMatrixCopy, readBoxMatrixTransfer } from "../src/shared/charts/box-matrix-transfer";
import { readChartSpec, type BoxChartSpec } from "../src/shared/charts/chart-spec";
import { editableChartCopy } from "../src/shared/charts/editable-chart-copy";
import {
  assertBoxMatrixWriteUnchanged, readMatrixFile, serializeMatrixDraft, serializeMatrixFile, type MatrixDraft,
} from "../src/shared/matrix-document";
import { normalizeDocument, type Item } from "../src/shared/work-items";
import { createEditableCopy } from "../src/app/builder/chart-library/create-editable-copy";
import type { WorkSummary } from "../src/shared/work-library";
import { workRoutes } from "../src/backend/work-library/routes";
import type { SaveRequest, Snapshot, WorkStore } from "../src/backend/work-library/store";

const ids = ["whisker-low", "q1", "median", "q3", "whisker-high"];

function source(label: string, whiskerPercentiles?: readonly [number, number]): BoxChartSpec {
  const spec = readChartSpec(JSON.stringify({
    kind: "box", title: "合成箱线", description: "作者说明原文", source: "合成来源", referenceUrl: "#",
    measure: { label, unit: "毫秒", format: "number", better: "lower", scale: "linear", reversed: true },
    whiskerPercentiles,
    rows: [
      { name: "同名记录", provider: "合成厂", low: -3, q1: -1, median: 0, q3: 2, high: 3 },
      { name: "同名记录", provider: "合成厂", low: 1, q1: 2, median: 3, q3: 5, high: 5 },
    ],
  }));
  if (spec.kind !== "box") throw new Error("fixture");
  return spec;
}

test("exact P12.5 is stored apart from bounded labels without truncating a 50-character source", () => {
  const label = "甲".repeat(50);
  const previous = planBoxMatrixCopy(source(label, [15, 85]), ids);
  assert.equal(previous.separateSource, false);
  assert.equal(previous.table.measures[0].label.length, 60);
  const input = source(label, [12.5, 85]);
  const before = JSON.stringify(input);
  const plan = planBoxMatrixCopy(input, ids);
  assert.equal(plan.separateSource, true);
  assert.deepEqual(plan.table.measures.map(m => m.label), ["下须（P12.5）", "P25", "P50", "P75", "上须（P85）"]);
  assert.deepEqual(plan.transfer.sourceMeasure, input.measure);
  assert.equal(plan.transfer.sourceMeasure.label.length, 50);
  assert.deepEqual(plan.transfer.whiskerPercentiles, [12.5, 85]);
  assert.deepEqual(Object.values(plan.transfer.columnIds), ids);
  assert.deepEqual(plan.table.rows.map(r => [r.name, r.sourceObservation, ...r.values]),
    [["同名记录", 1, -3, -1, 0, 2, 3], ["同名记录", 2, 1, 2, 3, 5, 5]]);
  assert.ok(plan.table.measures.every(m => m.unit === "毫秒" && m.better === "lower" && m.reversed));
  assert.equal(plan.table.description, input.description);
  assert.equal(JSON.stringify(input), before);
});

test("stable metadata survives label edits and column reorder, without guessing either tail", () => {
  const { table, transfer } = planBoxMatrixCopy(source("甲".repeat(60), [12.5, 95.125]), ids);
  const columnIds = [...ids].reverse();
  const moved = {
    ...table, measures: [...table.measures].reverse().map((m, i) => ({ ...m, label: "自定义显示 " + i })),
    rows: table.rows.map(row => ({ ...row, values: [...row.values].reverse() })),
  };
  assert.deepEqual(readBoxMatrixTransfer(JSON.parse(JSON.stringify(transfer)), moved, columnIds), transfer);
  const plain = planBoxMatrixCopy(source("甲".repeat(60)), ids);
  assert.equal(Object.hasOwn(plain.transfer, "whiskerPercentiles"), false);
  assert.equal(plain.table.measures[0].label, "下须");
});

test("box transfer rejects foreign, duplicate and mismatched columns, invalid tails and unknown metadata", () => {
  const { table, transfer } = planBoxMatrixCopy(source("甲".repeat(60), [12.5, 95]), ids);
  assert.throws(() => readBoxMatrixTransfer({ ...transfer, columnIds: { ...transfer.columnIds, low: "foreign" } }, table, ids), /缺失的列/);
  assert.throws(() => readBoxMatrixTransfer({ ...transfer, columnIds: { ...transfer.columnIds, low: "q1" } }, table, ids), /同一列/);
  assert.throws(() => readBoxMatrixTransfer({ ...transfer, whiskerPercentiles: [12.5, 69] }, table, ids), /尾须/);
  assert.throws(() => readBoxMatrixTransfer({ ...transfer, whiskerPercentiles: undefined }, table, ids), /尾须/);
  assert.throws(() => readBoxMatrixTransfer({ ...transfer, sourceMeasure: { ...transfer.sourceMeasure, hiddenClaim: "冲突" } }, table, ids), /未知字段/);
  assert.throws(() => readBoxMatrixTransfer({ ...transfer, rankRange: "不属于箱线" }, table, ids), /未知字段/);
  assert.throws(() => readBoxMatrixTransfer(transfer, {
    ...table, measures: [{ ...table.measures[0], unit: "秒" }, ...table.measures.slice(1)],
  }, ids), /原单位/);
  const input = source("甲".repeat(60), [12.5, 95]);
  assert.throws(() => planBoxMatrixCopy({ ...input, rows: [{ ...input.rows[0], median: 100 }] }, ids), /五数次序/);
  // Typed foreign inputs still need runtime validation before stringify can coerce them.
  assert.throws(() => planBoxMatrixCopy({ ...input, rows: [{ ...input.rows[0], median: null as unknown as number }] }, ids), /原图第 1 行「P50」.*有限数字/);
  assert.throws(() => planBoxMatrixCopy({ ...input, rows: [{ ...input.rows[0], high: Infinity }] }, ids), /原图第 1 行「上须」.*有限数字/);
  assert.throws(() => planBoxMatrixCopy({ ...input, rows: [{ ...input.rows[0], high: 1e16 }] }, ids), /原图第 1 行「上须」.*有限数字/);
  assert.throws(() => readBoxMatrixTransfer(transfer, { ...table,
    rows: [{ ...table.rows[0], values: [-3, -1, null, 2, 3] }, table.rows[1]],
  }, ids, ["a", "b"]), /矩阵第 1 行（a）「P50」.*有限数字/);
  assert.throws(() => readBoxMatrixTransfer(transfer, { ...table,
    rows: [{ ...table.rows[0], values: [-3, 2, 0, 2, 3] }, table.rows[1]],
  }, ids, ["a", "b"]), /矩阵第 1 行（a）五数次序.*P25.*P50/);
});

function copiedBoxDraft() {
  return editableChartCopy(source("甲".repeat(50), [12.5, 85]), [0], (field, i) => field + "-copy-" + i).draft;
}

function changeMedian(draft: MatrixDraft, value: number | null): MatrixDraft {
  const columnId = draft.boxTransfer?.columnIds.median;
  return { ...draft, spec: { ...draft.spec, rows: draft.spec.rows.map(row => ({ ...row,
    values: row.values.map((n, i) => draft.columnIds?.[i] === columnId ? value : n),
  })) } };
}

test("normal copy encoding preserves a single long-label P12.5 row, v4 cold reload and explicit numeric edits", () => {
  const draft = copiedBoxDraft();
  const raw = normalizeDocument("matrix", serializeMatrixDraft(draft));
  assert.equal(JSON.parse(raw).version, 4);
  assert.equal(normalizeDocument("matrix", raw), raw);
  const opened = readMatrixFile(raw);
  assert.equal(opened.boxTransfer?.sourceMeasure.label, "甲".repeat(50));
  assert.deepEqual(opened.boxTransfer?.whiskerPercentiles, [12.5, 85]);
  assert.deepEqual(opened.boxTransfer, draft.boxTransfer);
  assert.deepEqual(opened.rowIds, ["row-copy-0"]);
  assert.deepEqual(opened.spec.rows.map(row => row.values), [[-3, -1, 0, 2, 3]]);
  const edited = readMatrixFile(serializeMatrixFile(changeMedian(opened, 0.375)));
  const editRaw = serializeMatrixFile(edited);
  assertBoxMatrixWriteUnchanged(raw, editRaw);
  assert.equal(readMatrixFile(editRaw).spec.rows[0].values[2], 0.375);
  assert.deepEqual(edited.boxTransfer, opened.boxTransfer);
  // The existing history replay restores the whole old document, not a guessed rank or a merged row.
  assertBoxMatrixWriteUnchanged(editRaw, raw);
  assert.equal(readMatrixFile(raw).spec.rows[0].values[2], 0);
  assert.throws(() => serializeMatrixDraft(changeMedian(opened, null)), /矩阵第 1 行（row-copy-0）「P50」/);
  assert.throws(() => serializeMatrixDraft(changeMedian(opened, 100)), /矩阵第 1 行（row-copy-0）五数次序/);
});

test("v4 readers fail closed on wrong versions, mixed provenance, tampered metadata and lost fields", () => {
  const draft = copiedBoxDraft();
  const raw = serializeMatrixDraft(draft);
  assert.throws(() => readMatrixFile(JSON.stringify({ ...JSON.parse(raw), version: 1 })), /版本不符/);
  assert.throws(() => readMatrixFile(JSON.stringify({ ...JSON.parse(raw), boxTransfer: undefined })), /版本不符/);
  assert.throws(() => readMatrixFile(JSON.stringify({ ...JSON.parse(raw), version: 3 })), /不支持区间矩阵/);
  assert.throws(() => serializeMatrixDraft({ ...draft, publicMeasurements: [] }), /公开出处/);
  assert.throws(() => readMatrixFile(JSON.stringify({ ...JSON.parse(raw), publicMeasurements: [] })), /公开出处/);
  assert.throws(() => readMatrixFile(raw.replace('"boxTransfer":', '"box\\u0054ransfer":null,"boxTransfer":')), /重复字段/);
  const wrong = JSON.parse(raw);
  wrong.spec.rows[0].values[2] = null;
  assert.throws(() => readMatrixFile(JSON.stringify(wrong)), /矩阵第 1 行（row-copy-0）「P50」/);
  const unknown = JSON.parse(raw);
  unknown.spec.rows[0].pretendWhisker = 15;
  assert.throws(() => readMatrixFile(JSON.stringify(unknown)), /不能无损保留/);

  const short = editableChartCopy(source("甲".repeat(50), [15, 85]), [0], (field, i) => field + "-copy-" + i).draft;
  assert.equal(short.boxTransfer, undefined);
  assert.equal(JSON.parse(serializeMatrixDraft(short)).version, 1);
  assert.equal(JSON.parse(serializeMatrixDraft({ ...short, publicMeasurements: [] })).version, 2);
});

test("real matrix PUT route keeps protected source through edits and refuses a whole-table downgrade", async () => {
  const id = "synthetic-box-copy";
  let head: Snapshot | undefined, writes = 0;
  const store = {
    get: () => head,
    save: ({ body, baseVersion }: SaveRequest) => {
      assert.equal(baseVersion, head?.version ?? 0);
      writes++;
      return head = { id, version: baseVersion + 1, body };
    },
  };
  const app = workRoutes(store as unknown as WorkStore, "items");
  const send = (document: string) => app.request("http://127.0.0.1/" + id, {
    method: "PUT",
    headers: { "Content-Type": "application/json", "X-WildBench-Sample": "1" },
    body: JSON.stringify({ baseVersion: head?.version ?? 0, operationId: "op-" + (head?.version ?? 0),
      body: { id, kind: "matrix", document } }),
  });

  const original = normalizeDocument("matrix", serializeMatrixDraft(copiedBoxDraft()));
  assert.equal((await send(original)).status, 200);
  const opened = readMatrixFile(original);
  const edited = normalizeDocument("matrix", serializeMatrixDraft(changeMedian(opened, 0.375)));
  assert.equal((await send(edited)).status, 200);
  const { boxTransfer, ...legacy } = opened;
  assert.ok(boxTransfer);
  for (const attempted of [
    normalizeDocument("matrix", serializeMatrixDraft(legacy)),
    normalizeDocument("matrix", serializeMatrixDraft({ ...opened, boxTransfer: { ...boxTransfer, whiskerPercentiles: [15, 85] } })),
  ]) {
    const response = await send(attempted);
    assert.equal(response.status, 409);
    assert.equal((await response.json() as { error: string }).error, "BOX_SOURCE_CONFLICT");
    assert.equal(head?.body.document, edited);
    assert.equal(writes, 2);
  }
  assert.equal((await send(original)).status, 200);
  assert.equal(head?.body.document, original);
  assert.equal(head?.version, 3);
  assert.equal(writes, 3);
});

test("ordinary Gallery copy saves a separate protected P12.5 work once and reads the exact receipt", async () => {
  const original: Item = { id: "source-box", version: 2, body: {
    id: "source-box", kind: "chart", document: JSON.stringify(source("甲".repeat(50), [12.5, 85])),
  } };
  const items = new Map([[original.id, original]]);
  const originalDocument = original.body.document;
  let saves = 0;
  const result = await createEditableCopy({ item: original, library: "synth-lib", selection: [0] }, () => true, {
    library: () => "synth-lib",
    list: async (): Promise<WorkSummary[]> => [...items.values()].map(item => ({
      id: item.id, kind: item.body.kind, version: item.version, title: "合成",
      count: 1, updatedAt: "2026-12-22", lastOpened: null, trashed: false,
    })),
    read: async id => {
      const item = items.get(id);
      if (!item) throw new Error("missing synthetic work");
      return item;
    },
    save: async (item, document) => {
      saves++;
      assert.notEqual(item.id, original.id);
      assert.equal(item.version, 0);
      const saved = { ...item, version: 1, body: { ...item.body, document } };
      items.set(item.id, saved);
      return saved;
    },
    digest: async raw => raw === null ? null : createHash("sha256").update(raw).digest("hex"),
  });

  assert.equal(result.version, 1);
  assert.equal(saves, 1);
  assert.equal(items.get(original.id)?.body.document, originalDocument);
  const draft = readMatrixFile(items.get(result.id)!.body.document);
  assert.equal(draft.boxTransfer?.sourceMeasure.label, "甲".repeat(50));
  assert.deepEqual(draft.boxTransfer?.whiskerPercentiles, [12.5, 85]);
  assert.deepEqual(draft.spec.rows[0].values, [-3, -1, 0, 2, 3]);
  assert.equal(draft.spec.rows.length, 1);
});
