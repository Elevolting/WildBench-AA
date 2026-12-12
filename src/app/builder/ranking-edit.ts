import { updateBoardCustomColors, updateBoardDataset, type LeaderboardStoreState } from "./leaderboard-store";
import type { RankingDataset } from "./model-ranking";
import { mergeLeaderboardColors, mergeLeaderboardDataset } from "./ranking-merge";

export type RankingEdit = {
  boardId: string;
  base: RankingDataset;
  dataset: RankingDataset;
};

type ColorEdit = {
  base: Record<string, string>;
  draft: Record<string, string>;
};

export function applyRankingEdit(
  latest: LeaderboardStoreState,
  edit: RankingEdit & { colors?: ColorEdit },
  nowIso: string,
): { state: LeaderboardStoreState; before: RankingDataset } {
  const target = latest.boards.find(board => board.id === edit.boardId);
  if (!target) throw new Error("编辑的榜单已删除。请先下载未保存稿，再导入为新榜单。");
  const before = target.dataset;
  const dataset = mergeLeaderboardDataset(edit.base, edit.dataset, before);
  const updated = updateBoardDataset(latest, edit.boardId, dataset, nowIso);
  if (!edit.colors) return { state: updated, before };
  const colors = mergeLeaderboardColors(edit.colors.base, edit.colors.draft, target.customColors);
  return { state: updateBoardCustomColors(updated, edit.boardId, colors, nowIso), before };
}
