import assert from "node:assert/strict";
import { test } from "node:test";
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
