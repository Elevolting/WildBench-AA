import assert from "node:assert/strict";
import { test } from "node:test";
import { appendPresetModel, presetTarget } from "../src/app/builder/_leaderboards/ranking-input";
import { defaultLeaderboardStore, deleteBoard, duplicateBoard, updateBoardDataset } from "../src/app/builder/leaderboard-store";
import example from "../src/shared/catalog/example.json";
import { MODEL_CATEGORIES } from "../src/shared/catalog/model-preset-catalog";
import { manualSource } from "../src/shared/score-measurement";

const now = "2026-12-12T08:00:00.000Z";
const state = defaultLeaderboardStore(example, now);
const board = state.boards[0];
const target = presetTarget(board);
const card = MODEL_CATEGORIES.flatMap(section => section.models).find(model => model.id === "university-10001")!;

test("a preset score keeps its own measurement and is checked against the latest rows", () => {
  const dataset = appendPresetModel(state, target, card, 74.375);
  assert.equal(dataset.models.length, board.dataset.models.length + 1);
  assert.deepEqual(dataset.models.at(-1)?.originalMeasurement,
    { score: 74.375, cost: null, source: manualSource, sourceUrl: "#" });
  const saved = updateBoardDataset(state, target.id, dataset, now);
  assert.throws(() => appendPresetModel(saved, target, card, 0), /已在当前单榜/);
});

test("a score cannot be redirected after a metric change, board switch or deletion", () => {
  const changed = updateBoardDataset(state, target.id, { ...board.dataset, metric: "首答延迟（ms）" }, now);
  assert.throws(() => appendPresetModel(changed, target, card, 0), /评分指标已变化/);
  const switched = duplicateBoard(state, target.id, "copy", now);
  assert.throws(() => appendPresetModel(switched, target, card, 0), /目标榜单/);
  const copy = switched.boards.find(item => item.id === switched.activeId)!;
  const removed = deleteBoard(switched, copy);
  assert.throws(() => appendPresetModel(removed, presetTarget(copy), card, 0), /已删除/);
});
