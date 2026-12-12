import {
  availableGenerationArrow, defaultPresentation, readRankingPresentation, type RankingPresentation, type GenerationArrow, type WatermarkPosition,
} from "../../../../shared/ranking-presentation";
import type { RankingProject, StudioPreview } from "../../../../shared/ranking";
import { disabledGenerationArrow, type LeaderboardStoreState, type StoredLeaderboard } from "../../leaderboard-store";
import { mergeFields, sameRankingValue } from "../../ranking-merge";

interface Appearance {
  presentation: RankingPresentation;
  watermarkPosition: WatermarkPosition;
  generationArrow: GenerationArrow;
  preview: StudioPreview;
}

export interface AppearanceDraft extends Appearance {
  board: StoredLeaderboard;
}

export function originalAppearance(board: StoredLeaderboard): AppearanceDraft {
  return {
    board,
    presentation: board.studioPresentation ?? defaultPresentation,
    watermarkPosition: board.watermarkPosition ?? "right",
    generationArrow: board.generationArrow ?? disabledGenerationArrow,
    preview: board.dataset.studioPreview ?? { view: "index" },
  };
}

export function appearanceProject(board: StoredLeaderboard, values: Appearance): RankingProject {
  const { preview } = values;
  const studioPreview = preview.view === "index" && preview.budgetLimit === undefined && !preview.scoreSuffix ? undefined : preview;
  return {
    dataset: sameRankingValue(board.dataset.studioPreview, studioPreview) ? board.dataset : { ...board.dataset, studioPreview },
    customColors: board.customColors,
    ...(board.artwork ? { artwork: board.artwork } : {}),
    studioPresentation: sameRankingValue(values.presentation, defaultPresentation) ? undefined : readRankingPresentation(values.presentation, board.dataset),
    generationArrow: sameRankingValue(values.generationArrow, disabledGenerationArrow) ? undefined :
      availableGenerationArrow(values.generationArrow, board.dataset),
    watermarkPosition: values.watermarkPosition === "right" ? undefined : values.watermarkPosition,
  };
}

function mergeAppearance(base: Appearance, draft: Appearance, current: Appearance): Appearance {
  const { position } = mergeFields({ position: base.watermarkPosition }, { position: draft.watermarkPosition },
    { position: current.watermarkPosition }, "水印位置");
  return {
    presentation: mergeFields(base.presentation, draft.presentation, current.presentation, "单榜外观"),
    preview: mergeFields(base.preview, draft.preview, current.preview, "预览视图"),
    generationArrow: mergeFields(base.generationArrow, draft.generationArrow, current.generationArrow, "代际箭头"),
    watermarkPosition: position,
  };
}

/** Advance only edits already submitted by this tab. The saved board can include independent changes from other tabs. */
export function afterCommittedAppearance(written: AppearanceDraft, pending: AppearanceDraft, saved: StoredLeaderboard): AppearanceDraft {
  // A numeric field committed meanwhile can carry an earlier reference or budget from when typing began.
  const baseline = written.board === pending.board ? written :
    mergeAppearance(originalAppearance(written.board), written, originalAppearance(pending.board));
  return { ...pending, board: { ...saved, ...appearanceProject(saved, baseline) } };
}

export function applyAppearance(
  store: LeaderboardStoreState, draft: AppearanceDraft, nowIso: string,
): LeaderboardStoreState {
  const target = store.boards.find(board => board.id === draft.board.id);
  if (!target) throw new Error("要设置外观的榜单已删除。请下载未保存稿或另存为副本。");
  const next = mergeAppearance(originalAppearance(draft.board), draft, originalAppearance(target));
  const project = appearanceProject(target, next);
  if (sameRankingValue(target, { ...target, ...project })) return store;
  return {
    ...store,
    boards: store.boards.map(board => board === target ? { ...board, ...project, updatedAt: nowIso } : board),
  };
}

export function presetPresentation(presetId: string): RankingPresentation | undefined {
  if (presetId === "aa-index-vs-tokens-202611") {
    return { ...defaultPresentation, connectEfforts: true, labelPreference: "all" };
  }
  if (presetId === "aa-time-per-task-202611") return { ...defaultPresentation, labelPosition: "top" };
  return undefined;
}
