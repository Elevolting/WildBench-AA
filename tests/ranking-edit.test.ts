import assert from "node:assert/strict";
import { test } from "node:test";
import example from "../src/shared/catalog/example.json";
import { defaultLeaderboardStore, duplicateBoard } from "../src/app/builder/leaderboard-store";
import { applyRankingEdit } from "../src/app/builder/ranking-edit";

const start = "2026-12-12T01:00:00.000Z";
const saved = "2026-12-12T01:01:00.000Z";

test("a delayed edit targets its original board after another tab activates a copy", () => {
  const initial = defaultLeaderboardStore(example, start);
  const boardId = initial.activeId;
  const base = initial.boards[0].dataset;
  const latest = duplicateBoard(initial, boardId, "copy", start);
  const unchangedCopy = structuredClone(latest.boards[1]);
  const dataset = { ...base, title: "Edited original" };
  const { state } = applyRankingEdit(latest, { boardId, base, dataset }, saved);
  assert.equal(state.activeId, "copy");
  assert.deepEqual(state.boards[1], unchangedCopy);
  assert.deepEqual(state.boards[0].dataset, dataset);
});

test("Studio merges a score by row ID after a concurrent reorder, rename, cost and color edit", () => {
  const initial = defaultLeaderboardStore(example, start);
  const { id: boardId, dataset: base, customColors } = initial.boards[0];
  const [first, ...rest] = base.models;
  assert.ok(first.rowId);
  const renamed = { ...first, name: "Updated model", cost: 12.34 };
  const colors = { [first.provider]: "#123456" };
  const latest = applyRankingEdit(initial, {
    boardId, base, dataset: { ...base, models: [...rest, renamed] },
    colors: { base: customColors, draft: colors },
  }, start).state;
  const dataset = { ...base, models: [{ ...first, score: 81 }, ...rest] };
  const { state, before } = applyRankingEdit(latest, { boardId, base, dataset }, saved);
  assert.deepEqual(before.models, [...rest, renamed]);
  assert.deepEqual(state.boards[0].dataset.models, [...rest, { ...renamed, score: 81 }]);
  assert.deepEqual(state.boards[0].customColors, colors);
});

test("competing score and provider color writes reject without changing either input", () => {
  const initial = defaultLeaderboardStore(example, start);
  const { id: boardId, dataset: base, customColors } = initial.boards[0];
  const [first, ...rest] = base.models;
  const scoreEdit = (score: number) => ({ boardId, base, dataset: { ...base, models: [{ ...first, score }, ...rest] } });
  const colorEdit = (color: string) => ({ base: customColors, draft: { [first.provider]: color } });
  const latest = applyRankingEdit(initial, { ...scoreEdit(79), colors: colorEdit("#123456") }, start).state;
  const score = scoreEdit(83);
  const color = { boardId, base, dataset: base, colors: colorEdit("#654321") };
  const snapshot = structuredClone({ latest, score, color });
  assert.throws(() => applyRankingEdit(latest, score, saved), /第 1 行已在另一个标签页修改/);
  assert.throws(() => applyRankingEdit(latest, color, saved), /厂商颜色已在另一个标签页修改/);
  assert.deepEqual({ latest, score, color }, snapshot);
});
