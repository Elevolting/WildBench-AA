import assert from "node:assert/strict";
import { test } from "node:test";
import example from "../src/shared/catalog/example.json";
import { defaultLeaderboardStore } from "../src/app/builder/leaderboard-store";
import { rankingChartData } from "../src/app/builder/_leaderboards/ranking-chart-data";
import { afterCommittedAppearance, applyAppearance, originalAppearance } from "../src/app/builder/studio/_ranking/ranking-appearance";
import { knownCostModels, readLeaderboardBackup, serializeRankingProject } from "../src/shared/ranking";
import { defaultPresentation, readRankingPresentation } from "../src/shared/ranking-presentation";

const iso = "2026-12-12T05:03:00.000Z";
const store = defaultLeaderboardStore(example, iso);
const board = store.boards[0];
const { dataset } = board;
const [first, second] = dataset.models;
const left = first.rowId!;
const right = second.rowId!;

test("presentation round-trips the chosen charts and row IDs while legacy files remain editable", () => {
  const presentation = {
    ...defaultPresentation, gapAnchorId: right, tierMode: "rank", providerSort: "avgScore",
    multiSelection: [right, left], comparison: { left, right }, highlightIds: [left],
  } as const;
  const json = serializeRankingProject({ ...board, studioPresentation: presentation });
  const restored = readLeaderboardBackup(json);
  assert.deepEqual(restored.studioPresentation, presentation);
  assert.equal(readLeaderboardBackup(JSON.stringify(example)).studioPresentation, undefined);
  const { highlightIds, ...old } = presentation;
  const migrated = readRankingPresentation({ ...old, highlightNames: [first.name] }, dataset);
  assert.deepEqual(migrated.highlightIds, highlightIds);
});

test("chart IDs must be unambiguous and a missing anchor blocks only image publication", () => {
  for (const patch of [
    { gapAnchorId: " " }, { gapAnchorId: 5 }, { multiSelection: [left, left] }, { multiSelection: [left, " "] },
    { highlightIds: [right, right] }, { tierMode: "ranking" }, { providerSort: "unsupported" },
  ]) {
    assert.throws(() => readRankingPresentation({ ...defaultPresentation, ...patch }, dataset), TypeError);
  }
  const input = {
    models: [first], gapAnchorId: right, costed: knownCostModels([first]), costLabel: "每任务成本（USD）",
    comparison: { leftIndex: 0, rightIndex: -1, canCompare: false }, scale: "linear" as const,
  };
  assert.equal(rankingChartData({ ...input, view: "gap" }).canExportImage, false);
  assert.equal(rankingChartData({ ...input, view: "index" }).canExportImage, true);
  assert.equal(rankingChartData({ ...input, view: "gap", gapAnchorId: left }).canExportImage, true);
});

test("concurrent appearance edits merge distinct fields and reject incompatible anchor changes", () => {
  const base = originalAppearance(board);
  const anchored = applyAppearance(store, { ...base, presentation: { ...base.presentation, gapAnchorId: left } }, iso);
  const result = applyAppearance(anchored, { ...base, presentation: { ...base.presentation, tierMode: "rank" } }, iso);
  assert.equal(result.boards[0].studioPresentation?.gapAnchorId, left);
  assert.equal(result.boards[0].studioPresentation?.tierMode, "rank");
  assert.throws(() => applyAppearance(result, { ...base, presentation: { ...base.presentation, gapAnchorId: right } }, iso), /另一个标签页/);
  assert.equal(store.boards[0].studioPresentation, undefined);
});

test("typing during an appearance write cannot roll back a theme or preview merged from another tab", () => {
  const base = originalAppearance(board);
  const remote = applyAppearance(store, {
    ...base, presentation: { ...base.presentation, theme: "dark" }, watermarkPosition: "left",
    preview: { view: "cost" }, generationArrow: { enabled: true, from: left, to: right },
  }, iso);
  const writing = { ...base, presentation: { ...base.presentation, watermarkText: "首次输入" } };
  const saved = applyAppearance(remote, writing, iso);
  const pending = { ...writing, presentation: { ...writing.presentation, watermarkText: "后续输入" } };
  const continued = afterCommittedAppearance(writing, pending, saved.boards[0]);
  const result = applyAppearance(saved, continued, iso).boards[0];
  assert.equal(result.studioPresentation?.watermarkText, "后续输入");
  assert.equal(result.studioPresentation?.theme, "dark");
  assert.equal(result.watermarkPosition, "left");
  assert.deepEqual(result.dataset.studioPreview, { view: "cost" });
  assert.deepEqual(result.generationArrow, remote.boards[0].generationArrow);
  const conflict = afterCommittedAppearance(writing, {
    ...pending, presentation: { ...pending.presentation, theme: "warm" },
  }, saved.boards[0]);
  assert.throws(() => applyAppearance(saved, conflict, iso), /另一个标签页/);
  assert.equal(saved.boards[0].studioPresentation?.watermarkText, "首次输入");
});

test("a pending number keeps the original value observed before the preceding write", () => {
  const base = originalAppearance(board);
  const remote = applyAppearance(store, {
    ...base, presentation: { ...base.presentation, referenceValue: 88 }, preview: { view: "budget", budgetLimit: 8 },
  }, iso);
  const observed = originalAppearance(remote.boards[0]);
  const writing = { ...observed, presentation: { ...observed.presentation, watermarkText: "首次输入" } };
  const saved = applyAppearance(remote, writing, iso);
  const reference = afterCommittedAppearance(writing, {
    ...writing,
    board: { ...writing.board, studioPresentation: { ...observed.presentation, referenceValue: 11 } },
    presentation: { ...writing.presentation, referenceValue: 22 },
  }, saved.boards[0]);
  const budget = afterCommittedAppearance(writing, {
    ...writing,
    board: { ...writing.board, dataset: { ...writing.board.dataset, studioPreview: { ...observed.preview, budgetLimit: 2 } } },
    preview: { ...writing.preview, budgetLimit: 4 },
  }, saved.boards[0]);
  assert.throws(() => applyAppearance(saved, reference, iso), /另一个标签页/);
  assert.throws(() => applyAppearance(saved, budget, iso), /另一个标签页/);
});
