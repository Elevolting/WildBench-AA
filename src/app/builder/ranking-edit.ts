import { updateBoardCustomColors, updateBoardDataset, type LeaderboardStoreState, type StoredLeaderboard } from "./leaderboard-store";
import type { RankingDataset } from "./model-ranking";
import { mergeLeaderboardColors, mergeLeaderboardDataset, sameRankingValue } from "./ranking-merge";

export type RankingEdit = {
  boardId: string;
  base: RankingDataset;
  dataset: RankingDataset;
  colors?: ColorEdit;
};

type ColorEdit = {
  base: Record<string, string>;
  draft: Record<string, string>;
};

export function applyRankingColors(
  state: LeaderboardStoreState, target: StoredLeaderboard, edit: ColorEdit, nowIso: string,
): LeaderboardStoreState {
  const colors = mergeLeaderboardColors(edit.base, edit.draft, target.customColors);
  return sameRankingValue(colors, target.customColors) ? state : updateBoardCustomColors(state, target.id, colors, nowIso);
}

export function applyRankingEdit(
  latest: LeaderboardStoreState,
  edit: RankingEdit,
  nowIso: string,
): { state: LeaderboardStoreState; before: RankingDataset } {
  const target = latest.boards.find(board => board.id === edit.boardId);
  if (!target) throw new Error("编辑的榜单已删除。请先下载未保存稿，再导入为新榜单。");
  const before = target.dataset;
  const dataset = mergeLeaderboardDataset(edit.base, edit.dataset, before);
  const updated = updateBoardDataset(latest, edit.boardId, dataset, nowIso);
  return { state: edit.colors ? applyRankingColors(updated, target, edit.colors, nowIso) : updated, before };
}
