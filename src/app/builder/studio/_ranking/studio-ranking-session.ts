import { preserveMeasurement } from "../../../../shared/score-measurement";
import type { RankedModel, RankingDataset } from "../../../../shared/ranking";
import type { LeaderboardStoreState, StoredLeaderboard } from "../../leaderboard-store";
import { applyRankingColors, applyRankingEdit, type RankingEdit } from "../../ranking-edit";
import { captureRemovedEndpoints, type RankingEdit as UndoStep } from "../../leaderboard-undo";
import type { Recovery } from "./studio-small-recovery";
import { appendPendingEdit } from "./studio-ranking-history";
import { changesCoveredColor, sameRankingValue } from "../../ranking-merge";

export type RankingTextEdit = Partial<Pick<RankingDataset, "title" | "metric" | "costLabel" | "source" | "studioSubtitle">>;
type DatasetField = keyof RankingDataset;

export interface StudioRankingDraft extends RankingEdit {
  recovery?: Recovery;
  originalBoard: StoredLeaderboard;
  steps: readonly UndoStep[];
}

export type RankingSave =
  | { status: "saving"; draft: StudioRankingDraft }
  | { status: "failed"; draft: StudioRankingDraft; message: string };

export type RankingSaves = ReadonlyMap<string, RankingSave>;
export type RankingSaveAction = RankingSave
  | { status: "clear"; draft: StudioRankingDraft }
  | { status: "restore"; draft: StudioRankingDraft; message: string };

/** A late lock callback belongs to the exact submitted draft, even after a retry or board switch. */
export function updateRankingSaves(saves: RankingSaves, action: RankingSaveAction): RankingSaves {
  const { boardId } = action.draft;
  if (action.status === "restore") {
    // An explicit open starts a review, not a queued write or a late completion.
    if (saves.has(boardId)) return saves;
    return new Map(saves).set(boardId, { ...action, status: "failed" });
  }
  if (action.status !== "saving" && saves.get(boardId)?.draft !== action.draft) return saves;
  const next = new Map(saves);
  if (action.status === "clear") next.delete(boardId);
  else next.set(boardId, action);
  return next;
}

export function editStudioRanking(
  board: StoredLeaderboard, saves: RankingSaves, patch: Partial<RankingDataset>,
): StudioRankingDraft {
  const save = saves.get(board.id);
  const previous = save?.draft;
  const current = previous?.dataset ?? board.dataset;
  const dataset = Object.keys(patch).length ? { ...current, ...patch } : current;
  // A failed transaction wrote no intermediate state. Reconcile its corrected result against the original base.
  const steps = save?.status === "failed"
    ? appendPendingEdit([], { before: save.draft.base, after: dataset })
    : appendPendingEdit(previous?.steps ?? [], { before: current, after: dataset });
  return {
    boardId: board.id,
    base: previous?.base ?? board.dataset,
    dataset,
    originalBoard: previous?.originalBoard ?? board,
    colors: previous?.colors,
    steps,
  };
}

/** A failed change can refresh the directory to a newer board. Never put that
 * board's new overlay on top of the author's own underlay in the rescue file.
 * Compare with the author's base (not the peer's latest colors): unrelated
 * changes must not trigger this fallback. */
export function protectsPendingColors(draft: StudioRankingDraft, latest: StoredLeaderboard): boolean {
  return draft.boardId === latest.id && changesCoveredColor({
    ...draft.originalBoard, dataset: draft.base, studioPresentation: latest.studioPresentation,
  }, draft.dataset);
}

export function editProviderColor(
  board: StoredLeaderboard, saves: RankingSaves, provider: string, color: string,
): StudioRankingDraft {
  const next = editStudioRanking(board, saves, {});
  const base = next.colors?.base ?? board.customColors;
  const draft = { ...(next.colors?.draft ?? base), [provider]: color };
  return { ...next, colors: { base, draft } };
}

/** Replay each command against the locked state. Only the completed transaction reaches storage. */
export function applyStudioDraft(
  previous: LeaderboardStoreState, draft: StudioRankingDraft, nowIso: string,
): { state: LeaderboardStoreState; edits: readonly UndoStep[] } {
  const id = draft.boardId;
  const original = previous.boards.find(board => board.id === id);
  if (!original) throw new Error("编辑的榜单已删除。请将未保存稿另存为副本。");
  let state = draft.colors ? applyRankingColors(previous, original, draft.colors, nowIso) : previous;
  if (sameRankingValue(draft.base, draft.dataset)) return { state, edits: [] };
  let board = original;
  const edits: UndoStep[] = [];
  for (const step of draft.steps) {
    const applied = applyRankingEdit(state, { boardId: id, base: step.before, dataset: step.after }, nowIso);
    const next = applied.state.boards.find(item => item.id === id);
    if (!next) throw new Error("保存结果中缺少已编辑的榜单。");
    if (sameRankingValue(board.dataset, next.dataset)) continue;
    edits.push(...captureRemovedEndpoints([{ before: board.dataset, after: next.dataset }], board.generationArrow));
    state = applied.state;
    board = next;
  }
  if (changesCoveredColor(original, board.dataset)) {
    throw new Error("该行已被作品样式覆盖，本次修改未保存。请先下载未保存稿或另存副本，再核对最新样式。");
  }
  return { state, edits };
}

/** Input can resume between the lock callback and the completion of its promise. */
export function afterCommittedDraft(pending: StudioRankingDraft, committed: StudioRankingDraft): StudioRankingDraft {
  const completed = new Set(committed.steps);
  const rest = pending.steps.filter(step => !completed.has(step));
  const steps = rest.map((step, index) => index ? step : { ...step, before: committed.dataset });
  const colors = pending.colors && pending.colors !== committed.colors
    ? { base: committed.colors?.draft ?? pending.colors.base, draft: pending.colors.draft }
    : undefined;
  return { ...pending, base: committed.dataset, colors, steps };
}

/** The write may include newer edits. Confirm that this request's changes were included, not superseded. */
export function includesRankingChanges(before: RankingDataset, requested: RankingDataset, written: RankingDataset): boolean {
  if (requested === written) return true;
  if (before.models !== requested.models) {
    const existing = new Set(before.models.map(row => row.rowId));
    const imported = requested.models.flatMap(row => row.rowId && !existing.has(row.rowId) ? [row.rowId] : []);
    if (imported.length) {
      // A committed paste remains applied when a later command edits, reorders or removes some of its rows.
      const present = new Set(written.models.map(row => row.rowId));
      return imported.some(id => present.has(id));
    }
  }
  const fields = Object.keys({ ...before, ...requested }) as DatasetField[];
  return fields.every(field => sameRankingValue(before[field], requested[field]) ||
    sameRankingValue(requested[field], written[field]));
}

export function editRankingRow(
  dataset: RankingDataset, rowId: string, patch: Partial<Omit<RankedModel, "rowId">>,
): RankedModel[] {
  if (!dataset.models.some(row => row.rowId === rowId)) throw new Error("要编辑的模型行已移除。");
  return dataset.models.map(row => row.rowId === rowId
    ? preserveMeasurement(row, { ...row, ...patch }, dataset)
    : row);
}

export function removeRankingRow(dataset: RankingDataset, rowId: string): RankedModel[] {
  const remaining = dataset.models.filter(row => row.rowId !== rowId);
  if (remaining.length === dataset.models.length) throw new Error("要删除的模型行已移除。");
  if (!remaining.length) throw new Error("榜单至少保留 1 条数据。");
  return remaining;
}
