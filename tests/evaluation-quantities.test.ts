import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareEvaluationImport } from "../src/shared/evaluation-import";
import {
  conversionState, evaluationCostUnit, reviewEvaluationQuantities, type QuantitySettings,
} from "../src/shared/evaluation-quantities";
import type { RankedModel } from "../src/shared/ranking";

function model(rowId: string, endpoint: string, reasoningEffort: string): RankedModel {
  return { rowId, endpoint, name: "同名", provider: "模拟", score: 82, cost: 1, publicApi: true,
    originalMeasurement: { score: 82, cost: 1, source: "合成", sourceUrl: "#",
      evaluation: { modelVersion: "v2", reasoningEffort, dataset: "样例", datasetVersion: "1",
        task: "评测", date: "2026-12-10", sampleCount: 10 } } };
}

const models = [model("b", "B", "max"), model("a", "A", "max"), model("c", "A", "low")];
const target = { library: "lib1", id: "x", version: 3,
  dataset: { models, sortDirection: "desc" as const, costLabel: "每任务成本（USD）" } };
const mapping = { modelId: "id", endpoint: "api", effort: "mode", score: "q", latencyMs: "time", source: "ref" };
const settings = { scoreDirection: "high", latencyDirection: "low", latencyUnit: "s", scoreState: "state",
  cost: "price", costUnit: "USD/task", costDirection: "low" };
const input = [
  { id: "c", api: "A", mode: "low", q: 0, time: 0.12, ref: "x", state: "有效", price: 0 },
  { id: "b", api: "B", mode: "max", q: null, time: 0, ref: "y", state: "参评", price: null },
  { id: "a", api: "A", mode: "max", q: null, time: null, ref: "z", state: "未参评", price: 1.2 },
];
const csv = "id,api,mode,q,time,ref,state,price\nc,A,low,0,0.12,x,有效,0\nb,B,max,,0,y,参评,\na,A,max,,,z,未参评,1.2";
const table = prepareEvaluationImport("csv", csv);
function review(patch: QuantitySettings = {}, data = table, scope: Parameters<typeof reviewEvaluationQuantities>[3] = target) {
  return reviewEvaluationQuantities(data, mapping, { ...settings, ...patch }, scope);
}

test("equivalent shuffled inputs preserve zero, missing, and nonparticipation independently per metric", () => {
  const before = JSON.stringify([table, mapping, settings, target]);
  for (const sample of [table, prepareEvaluationImport("json", JSON.stringify(input))]) {
    const report = review({}, sample);
    assert.deepEqual(report.rows.map(({ rowId, score, latency, latencyMs, cost }) =>
      [rowId, score, latency, latencyMs, cost]), [
      ["c", { state: "measured", value: 0 }, { state: "measured", value: 0.12 }, { state: "measured", value: 120 }, { state: "measured", value: 0 }],
      ["b", { state: "missing" }, { state: "measured", value: 0 }, { state: "measured", value: 0 }, { state: "missing" }],
      ["a", { state: "not-evaluated" }, { state: "missing" }, { state: "missing" }, { state: "measured", value: 1.2 }],
    ]);
    assert.equal(report.conversions, 2);
  }
  assert.equal(JSON.stringify([table, mapping, settings, target]), before);
});

test("conversion approval belongs only to a single review, never another input, target or review attempt", () => {
  const first = review();
  assert.equal(conversionState(first), "pending");
  assert.equal(conversionState(first, first), "confirmed");
  for (const later of [review(), review({ scoreState: "" }),
    review({}, prepareEvaluationImport("csv", csv.replace("0.12", "0.8"))),
    ...[{ id: "y" }, { library: "lib2" }, { version: 4 }].map(p => review({}, table, { ...target, ...p }))]) {
    assert.equal(conversionState(later, first), "pending");
  }
  const ms = review({ latencyUnit: "ms" });
  assert.equal(conversionState(ms), "not-required");
  assert.deepEqual(ms.rows[0].latencyMs, { state: "measured", value: 0.12 });
});

test("fail closed on unknown direction, mismatched currency or denominator and stale identity", () => {
  for (const patch of [{ scoreDirection: "" }, { scoreDirection: "low" }, { latencyDirection: "high" },
    { latencyDirection: "" }, { costDirection: "high" }, { costDirection: "" }]) {
    assert.throws(() => review(patch), /方向/);
  }
  for (const unit of ["USD/1M Tokens", "EUR/task", "USD", ""]) assert.throws(() => review({ costUnit: unit }), /分母/);
  const dataset = target.dataset;
  for (const costLabel of ["USD", "成本（USD）", "USD/1m Tokens", "USD/1M Tokens", "每任务成本（USD/1M Tokens）", "EUR/task"]) {
    assert.throws(() => review({}, table, { ...target, dataset: { ...dataset, costLabel } }), /分母/);
  }
  assert.equal(evaluationCostUnit("成本（USD/1M Tokens）"), "USD/1M Tokens");
  assert.equal(evaluationCostUnit("USD/task"), "USD/task");
  assert.equal(review({ costUnit: "USD/1M Tokens" }, table,
    { ...target, dataset: { ...dataset, costLabel: "USD/1M Tokens" } }).costUnit, "USD/1M Tokens");
  for (const sortDirection of ["asc", undefined] as const) {
    assert.throws(() => review({}, table, { ...target, dataset: { ...dataset, sortDirection } }), /高分优先/);
  }
  assert.throws(() => review({}, prepareEvaluationImport("csv", csv.replace(",A,low", ",B,low"))), /未匹配/);
  assert.throws(() => review({ latencyUnit: "min" }), /原单位/);
});

test("unmapped optional cost is absent, never mistaken for null; missing cells and duplicate mappings fail", () => {
  const partial = review({ cost: "", costUnit: "", costDirection: "" });
  assert.ok(partial.rows.every(row => row.cost === undefined));
  assert.throws(() => review({ scoreState: "q" }), /重复映射/);
  assert.throws(() => review({ costState: "state" }), /重复映射/);
  assert.throws(() => review({ scoreState: "unknown" }), /找不到/);
  for (const field of ["q", "state", "price"]) {
    const json = JSON.stringify(input.map((item, i) => i === 1 ? { ...item, [field]: undefined } : item));
    assert.throws(() => review({}, prepareEvaluationImport("json", json)), /第 2 行.*缺列/);
  }
  assert.throws(() => review({}, prepareEvaluationImport("csv", csv.slice(0, csv.lastIndexOf(",")))), /第 4 行第 8 列.*缺列/);
});

test("a zero with conflicting status or a malformed cost cannot silently turn into an empty value", () => {
  for (const state of ["缺测", "未参评", "", "unknown"]) {
    assert.throws(() => review({}, prepareEvaluationImport("csv", csv.replace("有效", state))), /第 2 行.*状态|第 2 行.*数值/);
  }
  assert.throws(() => review({}, prepareEvaluationImport("csv", csv.replace("未参评", "有效"))), /第 4 行.*数值/);
  for (const value of ["-1", "1e", "1e-444", "false", "42%"]) {
    assert.throws(() => review({}, prepareEvaluationImport("csv", csv.replace("1.2", value))), /成本数值/);
  }
});

test("decimal conversion handles exponent notation, avoids display noise, and rejects post-conversion range overflow", () => {
  for (const [input, value] of [["1.001", 1001], ["2e-7", 0.0002], ["1e12", 1e15]] as const) {
    const report = review({}, prepareEvaluationImport("csv", csv.replace("0.12", input)));
    assert.deepEqual(report.rows[0].latencyMs, { state: "measured", value });
  }
  assert.throws(() => review({}, prepareEvaluationImport("csv", csv.replace("0.12", "1e13"))), /第 2 行.*超出/);
});
