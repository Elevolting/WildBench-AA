import assert from "node:assert/strict";
import { test } from "node:test";
import { planEditableIntervalMatrixCopy } from "../src/shared/charts/interval-matrix-copy";
import { editableChartCopy } from "../src/shared/charts/editable-chart-copy";
import { readChartSpec, type IntervalChartSpec } from "../src/shared/charts/chart-spec";
import { readIntervalMatrixCodec, readMatrixFile, serializeIntervalMatrixCodec, type IntervalMatrixCodec } from "../src/shared/matrix-document";
import { normalizeDocument } from "../src/shared/work-items";

const token = (kind: "row" | "column", index: number) => kind + "-synthetic-" + index;
const roles = ["low", "value", "high", "samples"] as const;

function native(): IntervalChartSpec {
  const input = readChartSpec(JSON.stringify({
    kind: "interval", title: "合成名次区间", description: "作者原文，不拼接名次和导出时间", source: "合成出处", referenceUrl: "#",
    measure: { label: "甲".repeat(60), unit: "ms", format: "number", better: "lower", scale: "linear", reversed: true },
    rows: [
      { name: "同名", provider: "同厂", low: -2, value: 0, high: 2, samples: 0, rankRange: "并列 2–4" },
      { name: "同名", provider: "同厂", low: 1, value: 2, high: 8, samples: null, rankRange: "第5-7（开放）" },
    ],
  }));
  if (input.kind !== "interval") throw new Error("fixture");
  return input;
}

function entries({ draft, intervalTransfer }: IntervalMatrixCodec) {
  const byRow = new Map(intervalTransfer.rankRanges.map(row => [row.rowId, row.text]));
  return draft.spec.rows.map((row, i) => {
    const id = draft.rowIds![i];
    return [id, row.sourceObservation, row.name, row.provider, byRow.get(id),
      ...roles.map(role => row.values[draft.columnIds!.indexOf(intervalTransfer.columnIds[role])])];
  });
}

test("native interval planning keeps exact source measure, original ranks and same-name 0 versus missing", () => {
  const source = native(), before = JSON.stringify(source);
  const { payload, sourceIndices } = planEditableIntervalMatrixCopy(source, [1, 0], token);
  assert.deepEqual(sourceIndices, [0, 1]);
  assert.deepEqual(payload.intervalTransfer.sourceMeasure, source.measure);
  assert.equal(payload.intervalTransfer.sourceMeasure.label.length, 60);
  assert.deepEqual(payload.draft.spec.measures.map(m => m.label), ["区间下界", "区间主值", "区间上界", "样本数"]);
  assert.equal(payload.draft.spec.description, source.description);
  assert.equal(payload.draft.spec.source, source.source);
  assert.equal(payload.draft.spec.referenceUrl, source.referenceUrl);
  assert.equal(payload.draft.weights.some(value => value !== 0), false);
  assert.equal(payload.draft.sortByWeighted, false);
  assert.deepEqual(entries(payload), [
    ["row-synthetic-0", 1, "同名", "同厂", "并列 2–4", -2, 0, 2, 0],
    ["row-synthetic-1", 2, "同名", "同厂", "第5-7（开放）", 1, 2, 8, null],
  ]);
  const forward = serializeIntervalMatrixCodec(planEditableIntervalMatrixCopy(source, [0, 1], token).payload, true);
  assert.equal(serializeIntervalMatrixCodec(payload, true), forward);
  assert.equal(JSON.stringify(source), before);
});

test("exact second record, row/column moves and numeric revisions survive explicit v3 read back", () => {
  const source = native();
  const one = planEditableIntervalMatrixCopy(source, [1], token);
  assert.deepEqual(one.sourceIndices, [1]);
  assert.deepEqual(entries(readIntervalMatrixCodec(serializeIntervalMatrixCodec(one.payload, true))), [
    ["row-synthetic-1", 2, "同名", "同厂", "第5-7（开放）", 1, 2, 8, null],
  ]);
  const before = planEditableIntervalMatrixCopy(source, undefined, token).payload;
  const original = serializeIntervalMatrixCodec(before, true);
  const moved = {
    ...before,
    draft: { ...before.draft, rowIds: [...before.draft.rowIds!].reverse(), columnIds: [...before.draft.columnIds!].reverse(),
      spec: { ...before.draft.spec,
        measures: [...before.draft.spec.measures].reverse().map((m, i) => ({ ...m, label: "可编辑列名 " + i })),
        rows: [...before.draft.spec.rows].reverse().map((row, i) => ({
          ...row, values: [...row.values].reverse().map((value, j) => i === 0 && j === 2 ? 3 : value),
        })),
      },
    },
  };
  const edited = readIntervalMatrixCodec(serializeIntervalMatrixCodec(moved, true));
  assert.deepEqual(entries(edited), [
    ["row-synthetic-1", 2, "同名", "同厂", "第5-7（开放）", 1, 3, 8, null],
    ["row-synthetic-0", 1, "同名", "同厂", "并列 2–4", -2, 0, 2, 0],
  ]);
  assert.equal(serializeIntervalMatrixCodec(readIntervalMatrixCodec(original), true), original);
  const file = serializeIntervalMatrixCodec(edited, true);
  assert.throws(() => readMatrixFile(file), /不支持区间矩阵/);
  assert.throws(() => normalizeDocument("matrix", file), /不支持区间矩阵/);
  assert.throws(() => editableChartCopy(source, [1], token), /没有安全的矩阵列映射/);
});

test("interval plan refuses stale selection, conflicting IDs, invalid samples and values that would disappear", () => {
  const source = native();
  for (const selection of [[], [0, 0], [-1], [2], [0.5], new Array<number>(1)]) {
    assert.throws(() => planEditableIntervalMatrixCopy(source, selection, token), /有效、不重复/);
  }
  assert.throws(() => planEditableIntervalMatrixCopy(source, [0], () => "identical"), /稳定行列标识/);
  assert.throws(() => planEditableIntervalMatrixCopy(source, [0], (kind, i) => kind === "row" ? ":" : token(kind, i)), /稳定行列标识/);
  assert.throws(() => planEditableIntervalMatrixCopy({ ...source, measure: { ...source.measure, format: "date" } }, [0], token), /数值区间图/);
  assert.throws(() => planEditableIntervalMatrixCopy({ ...source, rows: [
    { ...source.rows[0], samples: Number.POSITIVE_INFINITY }, source.rows[1],
  ] }, [0], token), /samples.*无法无损保留/);
  assert.throws(() => planEditableIntervalMatrixCopy({ ...source, rows: [
    { ...source.rows[0], value: -0 }, source.rows[1],
  ] }, [0], token), /value.*无法无损保留/);
  assert.throws(() => planEditableIntervalMatrixCopy({ ...source, rows: [
    { ...source.rows[0], low: 1 }, source.rows[1],
  ] }, [0], token), /低值 ≤ 均值 ≤ 高值/);
  const mixed = { ...source, publicMeasurements: [] };
  assert.throws(() => planEditableIntervalMatrixCopy(mixed, [0], token), /publicMeasurements.*无法无损保留/);
});
