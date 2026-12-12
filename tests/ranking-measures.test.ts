import assert from "node:assert/strict";
import { test } from "node:test";
import example from "../src/app/builder/example.json";
import { LEADERBOARD_PRESETS } from "../src/app/builder/leaderboard-presets";
import { rankingToMarkdown } from "../src/app/builder/markdown-export";
import { rankingFilter, taskMeasures } from "../src/app/builder/_leaderboards/ranking-filters-data";
import { importRanking } from "../src/backend/ranking/import";
import { secondaryMeasure, type RankingDataset } from "../src/shared/ranking";
import { exportedRankingMetrics } from "../src/shared/ranking-columns";
import { defaultTaskCostLabel, quoteMeasure } from "../src/shared/ranking-measures";
import { axisCurrency } from "../src/shared/ranking-number";

const row = { ...example.models[0], cost: 4 };
const custom: RankingDataset = { ...example, sourceUrl: "#", models: [row] };

function paste(rawText: string, mode: "replace" | "append"): RankingDataset {
  const result = importRanking({
    rawText, format: "decimal-point", mode, dataset: custom, draftCount: 1, selectedScore: null, direction: null,
  });
  assert.equal(result.kind, "ready");
  return result.dataset;
}

test("the USD task budget accepts explicit task quotes and rejects unrelated prices and token rates", () => {
  const query = new URLSearchParams("budget=4");
  for (const costLabel of ["USD/任务", "美元／任务", "Cost per task (USD)", "报价（USD/task）", "USD per task",
    "每个任务成本（美元）", "每任务平均成本（USD）", "每任务参考成本（USD）", "AA 智能指数每任务成本（USD）"]) {
    assert.equal(rankingFilter({ ...custom, costLabel }, query)(row), true, costLabel);
    assert.equal(axisCurrency(costLabel), "USD", costLabel);
  }
  for (const costLabel of ["美元", "成本(USD)", "参考售价（USD）", "任务模型每百万 Token 价格（USD）",
    "multitask benchmark price (USD)", "每任务输出 Token (k)", "USD/1M Tokens", "USD/task group", "EUR/task", "每任务成本（人民币）"]) {
    assert.equal(rankingFilter({ ...custom, costLabel }, query)(row), false, costLabel);
  }
  assert.deepEqual(secondaryMeasure("USD/1M Tokens"), { kind: "currency", unit: "USD" });
  assert.deepEqual(quoteMeasure("报价（EUR/1M Tokens）"), { currency: "EUR", denominator: "1M Tokens" });
  assert.equal(secondaryMeasure("每任务输出 Token (k)").kind, "token");
  assert.equal(quoteMeasure("每任务输出 Token (k)"), null);
});

test("only explicit per-task durations convert to minutes, with row data taking priority", () => {
  for (const [metric, score] of [
    ["分钟 / 任务", 2], ["每任务耗时（分钟）", 2], ["Time per Task (min)", 2],
    ["seconds per task", 120], ["耗时（ms/任务）", 120000], ["小时/任务", 1 / 30],
  ] as const) {
    const dataset = { ...custom, metric };
    assert.equal(taskMeasures({ ...row, score }, dataset).minutes, 2, metric);
    assert.equal(taskMeasures({ ...row, score, taskMinutes: 5 }, dataset).minutes, 5, metric);
  }
  const mixed = { ...custom, metric: "USD/任务", costLabel: "耗时（秒/任务）" };
  assert.deepEqual(taskMeasures({ ...row, score: 4, cost: 120 }, mixed), { cost: 4, costSource: "row", minutes: 2 });
  assert.equal(taskMeasures({ ...row, cost: null }, mixed).minutes, null);
  for (const metric of ["分钟 / 任务组", "任务数", "延迟 (ms)", "minutes per task suite"]) {
    assert.equal(taskMeasures(row, { ...custom, metric }).minutes, null, metric);
  }
});

test("the AA task snapshot is never attributed to an independent endpoint or service tier", () => {
  const time = LEADERBOARD_PRESETS.find(item => item.id === "aa-time-per-task-202611")!.dataset;
  const beam = time.models.find(item => item.name === "Beam 1.0")!;
  assert.equal(taskMeasures(beam, time).costSource, "snapshot");
  assert.equal(rankingFilter(time, new URLSearchParams("budget=0.30"))(beam), true);
  assert.equal(taskMeasures({ ...beam, endpoint: "fast" }, time).cost, null);
  assert.equal(taskMeasures({ ...beam, serviceTier: "专用" }, time).costSource, null);
  assert.equal(taskMeasures({ ...beam, cost: 6 }, time).costSource, "row");
});

test("old native exports recover task prices while explicitly named generic prices stay generic", () => {
  const header = ["模型", "厂商", ...exportedRankingMetrics(custom.metric, defaultTaskCostLabel, "desc"), "公开API"].join("\t");
  const raw = header + "\nA\tLab\t87\t4\t";
  const legacy = raw.replace(defaultTaskCostLabel, "成本(USD)");
  const oldMarkdown = [
    "| 排名 | 模型 | 厂商 | 分数（数值越高越好）：测试分数 | 成本(USD) |",
    "| ---: | :--- | :--- | ---: | ---: |",
    "| **#1** | A | Lab | 87 | 4 |",
  ].join("\n");
  for (const text of [raw, legacy, oldMarkdown, rankingToMarkdown(custom, custom.models).replace(defaultTaskCostLabel, "成本(USD)")]) {
    const restored = paste(text, "replace");
    assert.equal(restored.costLabel, defaultTaskCostLabel);
    assert.equal(taskMeasures(restored.models[0], restored).cost, 4);
  }
  const generic = paste("模型\t厂商\t分数\t成本(USD)\nA\tLab\t87\t4", "replace");
  assert.equal(taskMeasures(generic.models[0], generic).cost, null);
  const roundTrip = paste(rankingToMarkdown(generic, generic.models), "replace");
  assert.equal(roundTrip.costLabel, "成本(USD)");
  assert.equal(taskMeasures(roundTrip.models[0], roundTrip).cost, null);
});

test("a pasted rate must match both the currency and the original denominator", () => {
  const table = "模型\t厂商\t分数\tUSD/任务\nA\tLab\t87\t$4";
  assert.equal(paste(table, "append").models.at(-1)?.cost, 4);
  assert.throws(() => paste(table.replace("USD/任务", "USD/1M Tokens"), "append"), /计量口径/);
  assert.throws(() => paste(table.replace("USD/任务", "EUR/任务"), "replace"), /USD.*EUR/);
});
