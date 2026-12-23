import { test } from "node:test";
import { rankingToMarkdown } from "../src/app/builder/markdown-export";
import { retainMeasurement } from "../src/shared/score-measurement";
import type { BenchmarkParticipant } from "../src/shared/benchmark-participant";
import assert from "node:assert/strict";
import example from "../src/app/builder/example.json";
import { readLeaderboardBackup, serializeLeaderboardBackup, serializeRankingProject, type RankingDataset } from "../src/shared/ranking";
import { LEADERBOARD_PRESETS } from "../src/app/builder/leaderboard-presets";
import { rankingChartData } from "../src/app/builder/_leaderboards/ranking-chart-data";
import { publicationQuery, rankingPublicationFile, publicCombinationRankingFile } from "../src/app/builder/_overview/ranking-publication-file";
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

test("local public-named JSON blocks current and historical private participant bindings only in selected rows", () => {
  const participant = { schema:1 as const, id:"synthetic-pub", mode:"router" as const, displayName:"同名组合", members:[
    {kind:"harness" as const,catalogId:"H",name:"H",provider:"合成",role:"route" as const,version:"1",endpoint:"private-endpoint",configuration:"private-configuration",effort:null,serviceTier:null},
    {kind:"model" as const,catalogId:"A",name:"A",provider:"合成",role:"generate" as const,version:"1",endpoint:null,configuration:null,effort:"max",serviceTier:null} ] };
  const [a,b]=example.models;
  const dataset:RankingDataset={...example,models:[{...a,rowId:"visible-combo",participant},{...b,rowId:"legacy-plain"}]};
  function file(d:RankingDataset,pick:number[]) {
    const sorted=rowsOf(d).filter((_,i)=>pick.includes(i)), query=new URLSearchParams();
    return rankingPublicationFile({dataset:d,sorted,activeBoard:{},customColors:{},activeTab:"table",chart:{canExportImage:true},comparison:readRankingPair(sorted.map(r=>r.selectionKey),"local",query),...overviewChartOptions(query)});
  }
  assert.throws(()=>file(dataset,[0,1]),/私有端点和配置/);
  const historical:RankingDataset={...dataset,models:[{...dataset.models[0],participant:undefined,originalIdentity:{name:a.name,provider:a.provider,participant}},dataset.models[1]]};
  assert.throws(()=>file(historical,[0,1]),/历史绑定/);
  const text=serializeRankingProject(file(dataset,[1]));assert.doesNotMatch(text,/private-endpoint|private-configuration/);
  assert.deepEqual(readLeaderboardBackup(text).dataset.models.map(r=>r.rowId),["legacy-plain"]);
});

test("combination readonly public file maps same-name selected identities and excludes private configuration", () => {
  const make=(n:number):BenchmarkParticipant=>({schema:1,id:`private-id-${n}`,mode:"router",displayName:"同名",
    members:[{kind:"harness",catalogId:"private-catalog",name:"共享框架",provider:"合成",role:"route",version:"1",endpoint:`private-endpoint-${n}`,configuration:`private-config-${n}`,effort:null,serviceTier:null},
      {kind:"model",catalogId:"private-model",name:"A",provider:"合成",role:"generate",version:"2",endpoint:null,configuration:null,effort:"high",serviceTier:null}]});
  const [a]=example.models;
  const dataset:RankingDataset={...example,title:"合成",models:[0,1].map(i=>({...a,name:"同名",provider:"合成",rowId:`private-row-${i}`,endpoint:undefined,participant:make(i),score:[0,7][i],cost:i?null:0}))};
  const query=new URLSearchParams({"local-left":"private-row-0","local-right":"private-row-1"}),sorted=rowsOf(dataset).reverse();
  const view={dataset,sorted,activeBoard:{},customColors:{},activeTab:"compare" as const,chart:{canExportImage:true},comparison:readRankingPair(sorted.map(r=>r.selectionKey),"local",query),...overviewChartOptions(query)};
  const file=publicCombinationRankingFile(view),text=JSON.stringify(file);
  assert.deepEqual(file.rows.map(r=>[r.id,r.score,r.cost]),[["p2",7,null],["p1",0,0]]);
  assert.deepEqual(file.pk,{left:"p1",right:"p2"});
  assert.equal(file.rows[0].composition?.members[0].role,"route");
  assert.equal(file.rows[0].composition?.members[1].effort,"high");
  assert.match(file.rows[0].label,/同名方案 2/);assert.match(file.rows[1].label,/同名方案 1/);
  assert.doesNotMatch(text,/private-id|private-row|private-catalog|private-endpoint|private-config|sourceUrl|originalMeasurement/);
  assert.deepEqual(file.citations,[]);assert.equal(file.readOnly,true);
  const one=[sorted[1]],filtered=publicCombinationRankingFile({...view,sorted:one,comparison:readRankingPair(one.map(r=>r.selectionKey),"local",query)});
  assert.deepEqual(filtered.rows.map(r=>r.id),["p1"]);assert.equal(filtered.pk,null);
  const changed={...dataset,models:dataset.models.map((r,i)=>({...retainMeasurement({...r,score:[7,9][i]},"合成来源","#"),score:10}))};
  const notes=rankingToMarkdown(changed,[...changed.models].reverse()).split("\n").filter(l=>l.startsWith("- "));
  assert.match(notes[0],/同名方案 2.*原始分数 9/);assert.match(notes[1],/同名方案 1.*原始分数 7/);
  assert.doesNotMatch(notes.join("\n"),/private-endpoint|private-config|private-id/);
});
