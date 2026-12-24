import assert from "node:assert/strict";
import { test } from "node:test";
import { readMatrixImportResult } from "../src/shared/matrix-import";
import { importMatrix } from "../src/backend/matrix-import";

const nativeTable = [
  "模型,厂商,质量〔百分比·越高越好·计分·权重 75〕,成本〔美元·越低越好·计分·权重 25〕,加权综合分〔计算结果〕,已测/计分〔覆盖数〕",
  "Alpha,Lab,0,0,0,2/2",
  "Beta,Lab,90,—,90,1/2",
].join("\r\n");

test("native matrix CSV restores column metadata and excludes computed summaries", () => {
  const result = importMatrix({ rawText: nativeTable });
  assert.deepEqual(result.measures.map(m => [m.label, m.format, m.better, m.role]), [
    ["质量", "percent", "higher", "score"], ["成本", "usd", "lower", "score"],
  ]);
  assert.deepEqual(result.weights, [75, 25]);
  assert.deepEqual(result.rows.map(row => row.values), [[0, 0], [90, null]]);
  assert.deepEqual(result.warnings, []);
});

test("plain headers retain matching settings by name while native headers take precedence", () => {
  const { measures, weights } = importMatrix({ rawText: nativeTable });
  const result = importMatrix({ rawText: "模型,成本,质量〔数值·越低越好·计分·权重 0〕\nGamma,0,3", measures, weights });
  assert.equal(result.retainedColumns, 1);
  assert.deepEqual(result.measures[0], measures[1]);
  assert.equal(result.measures[1].better, "lower");
  assert.equal(result.measures[1].format, "number");
  assert.deepEqual(result.weights, [25, 0]);
});

test("invalid request fields, column definitions and weights fail before replacement", () => {
  const { measures } = importMatrix({ rawText: nativeTable });
  assert.throws(() => importMatrix({ rawText: 42 }), /rawText/);
  assert.throws(() => importMatrix({ rawText: nativeTable, measures }), /指标和权重/);
  assert.throws(() => importMatrix({ rawText: nativeTable, measures, weights: [50, 101] }), /权重/);
  assert.throws(() => importMatrix({ rawText: nativeTable, measures: [{}], weights: [0] }), /reversed/);
  assert.throws(() => importMatrix({ rawText: "模型,成本,成本\nAlpha,1,2" }), /重复/);
});

test("ordinary matrix CSV recognizes elapsed time but never silently treats an unknown direction as chosen", () => {
  for (const header of ["Time (ms)", "Time [s]", "时间（秒）", "时长（毫秒）", "耗时", "Duration", "Elapsed time"]) {
    const result = importMatrix({ rawText: "模型,得分,成本（USD）," + header + "\n甲,0,0.2,4\n乙,74.375,0," });
    assert.equal(result.reviewColumns, undefined, header);
    assert.deepEqual(result.measures.map(m => m.better), ["higher", "lower", "lower"]);
    assert.deepEqual(result.rows.map(row => row.values), [[0, 0.2, 4], [74.375, 0, null]]);
  }
  const result = importMatrix({ rawText: "Model,Score,Price (EUR),Time,Release Time,测试值\nA,7,€2,0,2026-06-07,3" });
  assert.equal(result.measures[1].better, "lower");
  assert.deepEqual(result.reviewColumns, [2, 3, 4]);
  assert.equal(result.measures[3].format, "date");
  assert.notEqual(result.measures[3].better, "lower");
});

test("review indices must be unique scoring columns; retained, native and statistical headers never need confirmation", () => {
  const table = "模型,甲〔数值·越低越好·计分·权重 25〕,乙〔数值·越高越好·区间·权重 0〕\nA,0,2";
  const native = importMatrix({ rawText: table });
  assert.equal(native.reviewColumns, undefined);
  const repeated = importMatrix({ rawText: "模型,甲,乙,丙\nA,0,2,4", measures: native.measures, weights: native.weights });
  assert.deepEqual(repeated.reviewColumns, [2]);
  assert.equal(repeated.measures[0].better, "lower");
  for (const reviewColumns of [[0, 0], [1], [-1], [2], [0.5], ["0"], null]) {
    assert.throws(() => readMatrixImportResult({ ...native, reviewColumns }), /计分列/);
  }
  assert.deepEqual(readMatrixImportResult(native), native);
});

test("a currency alone does not make profit or savings a lower-is-better cost", () => {
  const { measures, reviewColumns } = importMatrix({
    rawText: "Model,Profit (USD),Cost Savings (USD),成本节省（美元）,USD/任务,Cost (USD),Price (USD),价格（美元）,成本\nA,1,2,3,4,5,6,7,0",
  });
  assert.deepEqual(reviewColumns, [0, 1, 2, 3]);
  assert.deepEqual(measures.slice(4).map(m => m.better), ["lower", "lower", "lower", "lower"]);
});

test("a duration reduction or improvement is not itself a duration", () => {
  const result = importMatrix({
    rawText: "模型,Latency reduction (%),节省耗时（毫秒）,时长缩短（毫秒）,Duration improvement (s),延迟,Latency (ms),耗时（秒）\n甲,1,2,3,4,5,6,0",
  });
  assert.deepEqual(result.reviewColumns, [0, 1, 2, 3]);
  assert.deepEqual(result.measures.slice(4).map(m => m.better), ["lower", "lower", "lower"]);
});
