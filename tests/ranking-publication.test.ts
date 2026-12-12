import { test } from "node:test";
import assert from "node:assert/strict";
import example from "../src/app/builder/example.json";
import { readLeaderboardBackup, serializeLeaderboardBackup, serializeRankingProject, type RankingDataset } from "../src/shared/ranking";
import { LEADERBOARD_PRESETS } from "../src/app/builder/leaderboard-presets";
import { rankingChartData } from "../src/app/builder/_leaderboards/ranking-chart-data";
import { publicationQuery, rankingPublicationFile } from "../src/app/builder/_overview/ranking-publication-file";
import { changeRankingPair, chooseRankingSide, readRankingPair } from "../src/app/builder/_leaderboards/ranking-pair";
import { overviewChartOptions, overviewData, publicationDataset } from "../src/app/builder/_overview/ranking-overview-data";
import { rankingShareLink } from "../src/app/builder/_leaderboards/ranking-snapshot";
import { meanScore, metricDirectionCaption, publicationOrderCaption, selectRankingPublication } from "../src/app/builder/ranking-publication";
import { rankingFilter, taskMeasures } from "../src/app/builder/_leaderboards/ranking-filters-data";

function rowsOf(dataset: RankingDataset) {
  return dataset.models.map((model, sourceIndex) => ({
    ...model, sourceIndex, color: "#123456", selectionKey: model.rowId ?? "legacy-" + sourceIndex,
  }));
}

test("an explicit all-rows publication reopens without hiding rows or mutating the editable original", () => {
  const [first, ...rest] = example.models;
  const dataset = { ...example, models: [{ ...first, hidden: true }, ...rest] };
  const before = structuredClone(dataset);
  const source = rowsOf(dataset);
  assert.equal(overviewData(dataset, source, new URLSearchParams()).sorted.length, 30);
  const { sorted } = overviewData(dataset, source, new URLSearchParams("scope=all"));
  const publication = publicationDataset(dataset, sorted);
  const restored = readLeaderboardBackup(serializeLeaderboardBackup(publication, {})).dataset;
  const next = selectRankingPublication(restored.models, restored, "visible", "all");
  assert.deepEqual(next.displayModels.map(row => row.name), sorted.map(row => row.name));
  assert.equal(restored.models.length, 31);
  assert.equal(restored.displayOrder, "manual");
  assert.equal("selectionKey" in publication.models[0], false);
  assert.equal("color" in publication.models[0], false);
  assert.deepEqual(dataset, before);
});

test("Top N takes eligible models in manual order before sorting the selected table", () => {
  const dataset: RankingDataset = { ...example, displayOrder: "manual", models: [...example.models].reverse() };
  const rows = rowsOf(dataset);
  const view = overviewData(dataset, rows, new URLSearchParams("top=5&order=cost-asc"));
  assert.deepEqual(view.sorted.map(row => row.name), rows.slice(0, 5).sort((a, b) =>
    (a.cost ?? Infinity) - (b.cost ?? Infinity)).map(row => row.name));
  assert.deepEqual(rows.map(row => row.name), dataset.models.map(row => row.name));
  assert.deepEqual(publicationDataset(dataset, view.sorted).models.map(row => row.score), view.sorted.map(row => row.score));
});

test("time rankings retain a measured zero and use the actual per-task USD amount when provided", () => {
  const time = LEADERBOARD_PRESETS.find(preset => preset.id === "aa-time-per-task-202611")!.dataset;
  const zeroBudget = new URLSearchParams("budget=0");
  const free = overviewData(time, rowsOf(time), zeroBudget);
  assert.ok(free.sorted.length > 0);
  assert.ok(free.sorted.every(row => taskMeasures(row, time).cost === 0));
  const edited = { ...time.models[0], cost: 0 };
  assert.equal(rankingFilter(time, zeroBudget)(edited), true);
  const custom = { ...time, sourceUrl: "#", metric: "分钟 / 任务" };
  assert.equal(rankingFilter(custom, zeroBudget)({ ...edited, cost: null }), false);
  assert.equal(rankingFilter({ ...custom, costLabel: "每百万 Token 单价（USD）" }, zeroBudget)(edited), false);
  assert.equal(rankingFilter(custom, new URLSearchParams("minutes=0"))({ ...edited, score: 0 }), true);
});

test("comparison identities survive filtering and can't occupy both sides", () => {
  const keys = rowsOf(example).map(row => row.selectionKey);
  const left = keys[1], right = keys[30];
  const selection = new URLSearchParams({ "board-left": left, "board-right": right });
  const pair = readRankingPair(keys, "board", selection);
  assert.equal(pair.canCompare, true);
  assert.deepEqual(chooseRankingSide(pair, "right", left), { left: right, right: left });
  assert.deepEqual(chooseRankingSide(pair, "left", left), { left: "", right });
  assert.deepEqual(changeRankingPair(keys, pair, 1, 1), { left: right, right: left });
  const visible = keys.filter(key => key !== left);
  const filtered = readRankingPair(visible, "board", selection);
  assert.equal(filtered.canCompare, false);
  assert.equal(filtered.leftIndex, -1);
  assert.deepEqual(changeRankingPair(visible, filtered, -1, 0), { left, right: keys[0] });
  const restored = readRankingPair([...keys].reverse(), "board", selection);
  assert.equal(restored.leftIndex, 29);
  assert.equal(restored.rightIndex, 0);
  assert.equal(readRankingPair(keys, "board", new URLSearchParams("board-left=legacy-1&board-right=legacy-1")).canCompare, false);
});

test("shared URLs translate local row keys and only carry presentation and filter fields", () => {
  const keys = rowsOf(example).map(row => row.selectionKey);
  const href = rankingShareLink("http://localhost:31111/builder?tab=compare&budget=4&old-left=other&x=secret",
    "default", { left: keys[1], right: keys[30] }, keys);
  const query = new URL(href).searchParams;
  assert.equal(query.get("snapshot-default-left"), "snapshot-1");
  assert.equal(query.get("snapshot-default-right"), "snapshot-30");
  assert.equal(query.get("budget"), "4");
  assert.equal(query.get("tab"), "compare");
  assert.equal(query.has("x") || query.has("old-left"), false);
});


test("custom Top N counts remain selectable and invalid query values cannot silently produce a publication", () => {
  const rows = rowsOf(example);
  const exact = overviewData(example, rows, new URLSearchParams("top=2"));
  assert.deepEqual(exact.topChoices, [2, 5, 12, 20]);
  assert.equal(exact.chartSelection, "2");
  assert.equal(exact.sorted.length, 2);
  for (const query of ["top=1.5", "top=0x10", "top=501", "budget=1e-999", "minutes=-1", "budget=0b10"]) {
    const invalid = overviewData(example, rows, new URLSearchParams(query));
    assert.ok(invalid.selectionError, query);
    assert.deepEqual(invalid.sorted, [], query);
  }
  assert.equal(overviewData(example, rows, new URLSearchParams("top=0")).sorted.length, rows.length);
});

test("explicit scatter axes and labels survive sharing without local state or hash fragments", () => {
  const url = new URL(rankingShareLink(
    "http://localhost:31111/builder?tab=cost&xscale=linear&baseline=zero&labels=none&source=hide&local=board#draft",
    "default", { left: "", right: "" }, [],
  ));
  assert.equal(url.hash, "");
  assert.equal(url.searchParams.has("local"), false);
  assert.deepEqual(overviewChartOptions(url.searchParams), {
    xScaleMode: "linear", yBaselineMode: "zero", labelPreference: "none", showSource: false,
  });
});

test("a reference uses only the displayed scores and preserves small values across cancellation", () => {
  const rows = [1e9, 3e-7, -1e9].map((score, index) => ({ ...example.models[index], score }));
  assert.equal(meanScore(rows), 1e-7);
  assert.equal(meanScore([...rows].reverse()), 1e-7);
  assert.throws(() => meanScore([]), RangeError);
});

test("the price sort uses the quoted snapshot but the publication keeps missing measurements intact", () => {
  const time = LEADERBOARD_PRESETS.find(preset => preset.id === "aa-time-per-task-202611")!.dataset;
  const overview = overviewData(time, rowsOf(time), new URLSearchParams("budget=0.3&order=cost-asc"));
  assert.equal(overview.changedOrder, true);
  const costs = overview.sorted.map(row => taskMeasures(row, time).cost);
  assert.equal(costs[0], 0);
  assert.deepEqual(costs, [...costs].sort((a, b) => Number(a) - Number(b)));
  assert.ok(publicationDataset(time, overview.sorted).models.every(model => model.cost === null));
  assert.equal(metricDirectionCaption(time), "每任务耗时越短越好");
  assert.equal(metricDirectionCaption({ ...time, metric: "TTFT (秒)" }), "延迟越低越好");
  assert.equal(publicationOrderCaption(time, "score-asc"), "");
  assert.equal(publicationOrderCaption(time, null), "按手动顺序展示");
});

test("a publication reopens the same PK pair in the exported order without leaking a query or hidden row", () => {
  const query = new URLSearchParams("top=5&order=cost-asc&labels=none&source=hide&private=do-not-export");
  const { sorted } = overviewData(example, rowsOf(example), query);
  const keys = sorted.map(row => row.selectionKey);
  const ranking = { activeBoard: {}, customColors: { "absent-provider": "#336699" }, activeTab: "compare",
    dataset: example, sorted, ...overviewChartOptions(query) } as const;
  const pair = new URLSearchParams({ "local-left": keys[3], "local-right": keys[2] });
  const comparison = readRankingPair(keys, "local", pair);
  const preview = { view: ranking.activeTab, models: sorted, costed: [], scale: "log" as const, costLabel: "每任务成本（USD）" };
  const file = rankingPublicationFile({ ...ranking, comparison, chart: rankingChartData({ ...preview, comparison }) });
  const text = serializeRankingProject(file);
  assert.doesNotMatch(text, /absent-provider|do-not-export|local-left/);
  const restored = readLeaderboardBackup(text);
  const publishedKeys = restored.dataset.models.map(row => row.rowId!);
  const options = new URLSearchParams(publicationQuery(restored, "copy"));
  const reopened = readRankingPair(publishedKeys, "copy", options);
  assert.deepEqual([reopened.leftIndex, reopened.rightIndex], [3, 2]);
  assert.deepEqual(restored.dataset.models.map(row => row.name), sorted.map(row => row.name));
  assert.equal(options.get("tab"), "compare");
  assert.equal(options.get("source"), "hide");
  assert.equal(options.get("labels"), "none");
  assert.equal(options.get("top"), null);
  const missing = readRankingPair(keys, "local", new URLSearchParams({
    "local-left": "unpublished-row", "local-right": keys[2],
  }));
  const withoutPair = rankingPublicationFile({
    ...ranking, comparison: missing, chart: rankingChartData({ ...preview, comparison: missing }),
  });
  assert.equal(withoutPair.publishedView, "table");
  assert.equal(withoutPair.studioPresentation?.comparison, undefined);
  assert.doesNotMatch(serializeRankingProject(withoutPair), /unpublished-row/);
  assert.throws(() => readLeaderboardBackup(serializeRankingProject({ ...withoutPair, publishedView: "compare" })), /视图/);
  assert.throws(() => readLeaderboardBackup(serializeRankingProject({
    ...file, dataset: { ...file.dataset, models: file.dataset.models.slice(0, 3) },
  })), /PK/);
});

test("a log chart with zero prices only offers the ordered table for publication", () => {
  const dataset = { ...example, models: example.models.slice(0, 2).map(model => ({ ...model, cost: 0 })) };
  const sorted = rowsOf(dataset);
  const query = new URLSearchParams();
  const comparison = readRankingPair(sorted.map(row => row.selectionKey), "local", query);
  const chart = rankingChartData({ view: "cost", models: sorted, costed: dataset.models, scale: "log",
    costLabel: "每任务成本（USD）", comparison });
  const file = rankingPublicationFile({ activeBoard: {}, customColors: {}, activeTab: "cost",
    dataset, sorted, comparison, chart, ...overviewChartOptions(query) });
  const restored = readLeaderboardBackup(serializeRankingProject(file));
  assert.equal(restored.publishedView, "table");
  assert.deepEqual(restored.dataset.models.map(row => row.cost), [0, 0]);
});
