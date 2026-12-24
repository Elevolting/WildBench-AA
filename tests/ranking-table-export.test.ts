import { test } from "node:test";
import assert from "node:assert/strict";
import { importRanking } from "../src/backend/ranking/import";
import example from "../src/shared/catalog/example.json";
import { rankingToMarkdown } from "../src/app/builder/markdown-export";
import { rankingCsv } from "../src/app/builder/_leaderboards/ranking-table-export";
import type { RankingDataset } from "../src/shared/ranking";

const source: RankingDataset = {
  ...example, metric: "每任务耗时（分钟）", sortDirection: "asc", costLabel: "USD/任务",
  models: [
    { name: "GPT-6.2 Astra (max)", provider: "OpenAI", score: 62, cost: 4, publicApi: true,
      endpoint: "standard-v2", serviceTier: "标准", taskMinutes: 17, featured: true, ci: 0.125, votes: 12 },
    { name: "GPT-6.2 Astra (max)", provider: "OpenAI", score: 62.375, cost: 0, publicApi: false,
      endpoint: "fast|v2", serviceTier: "加速", taskMinutes: 0, featured: false, ci: 0, votes: 0 },
    { name: "Custom, <A>", provider: "Lab", score: 0, cost: null, publicApi: null },
  ],
};

function reimport(rawText: string) {
  const result = importRanking({
    rawText, format: "decimal-comma", mode: "replace", dataset: example, draftCount: example.models.length,
    selectedScore: null, direction: null,
  });
  assert.equal(result.kind, "ready");
  return result.dataset;
}

test("ranked Markdown and CSV retain service columns, annotation zeros and missing values", () => {
  const { models, sortDirection, costLabel, metric } = source;
  for (const raw of [rankingToMarkdown(source, models), rankingCsv(source, models)]) {
    const parsed = reimport(raw);
    assert.equal(parsed.sortDirection, sortDirection);
    assert.equal(parsed.costLabel, costLabel);
    assert.equal(parsed.metric, metric);
    assert.deepEqual(parsed.models, models);
  }
});

test("the original CSV columns stay in place and optional fields only appear when populated", () => {
  const basic = rankingCsv(source, source.models.slice(2)).split("\r\n")[0];
  const extended = rankingCsv(source, source.models).split("\r\n")[0];
  assert.ok(basic.endsWith(",公开API,端点,服务档位,每任务耗时（分钟）"));
  assert.equal(extended, basic + ",精选,置信区间半宽,票数");
  assert.doesNotMatch(rankingToMarkdown(source, source.models.slice(2)), /公开API|服务档位|精选/);
});

test("conflicting confidence intervals in the same row are rejected explicitly", () => {
  const raw = "排名,模型,厂商,分数（数值越高越好）：得分,成本,置信区间半宽\n1,A,Lab,65 ± 1,4,2";
  assert.throws(() => reimport(raw), /第 2 行第 6 列.*重复填写.*置信区间半宽/);
});


test("portable task duration distinguishes explicitly missing from absent and a true zero", () => {
  const models: RankingDataset["models"] = [
    {...source.models[0], taskMinutes: null}, source.models[1], source.models[2],
  ];
  for (const raw of [rankingToMarkdown(source, models), rankingCsv(source, models)]) {
    const parsed = reimport(raw);
    assert.deepEqual(parsed.models, models);
  }
  const allMissing = [{...source.models[2], taskMinutes:null}];
  for (const raw of [rankingToMarkdown(source, allMissing), rankingCsv(source, allMissing)]) {
    assert.match(raw, /每任务耗时（分钟）/);
    assert.equal(reimport(raw).models[0].taskMinutes, null);
  }
});
