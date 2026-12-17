import type { RankingDataset } from "../../../../shared/ranking";
import type { RankingEdit, RankingRedo } from "../../leaderboard-undo";
import { sameRankingValue } from "../../ranking-merge";

export interface RankingHistory {
  edits: readonly RankingEdit[];
  available: number;
  future: readonly RankingRedo[];
  group: string | null;
  writtenAt: number;
  conflict: readonly RankingEdit[] | null;
}

export const emptyRankingHistory: RankingHistory = {
  edits: [], available: 0, future: [], group: null, writtenAt: 0, conflict: null,
};

/** Sharing a storage transaction does not combine separately committed cells into a single undo step. */
export function appendPendingEdit(steps: readonly RankingEdit[], edit: RankingEdit): readonly RankingEdit[] {
  if (sameRankingValue(edit.before, edit.after)) return steps;
  const last = steps.at(-1);
  // An unfinished required text field cannot be persisted as the destination of a later undo.
  if (last && (!last.after.title.trim() || !last.after.source.trim() || !last.after.metric.trim())) {
    return [...steps.slice(0, -1), { before: last.before, after: edit.after }];
  }
  const field = typingGroup(edit);
  if (!field || !last || typingGroup(last) !== field) return [...steps, edit];
  const previous = steps.slice(0, -1);
  return [...previous, { before: last.before, after: edit.after }];
}

function typingGroup({ before, after }: RankingEdit): string | null {
  const keys = Object.keys({ ...before, ...after }) as (keyof RankingDataset)[];
  const changed = keys.filter(key => !sameRankingValue(before[key], after[key]));
  if (changed.length !== 1) return null;
  const [field] = changed;
  if (["title", "metric", "source", "costLabel"].includes(field)) return field;
  if (field === "studioSubtitle") {
    const positions = (["primary", "secondary"] as const)
      .filter(position => !sameRankingValue(before.studioSubtitle?.[position], after.studioSubtitle?.[position]));
    if (positions.length === 1 && after.studioSubtitle?.[positions[0]]?.preset === "custom") {
      return `subtitle-${positions[0]}`;
    }
  }
  if (field !== "models" || before.models.length !== after.models.length) return null;
  const edited = after.models.filter((row, index) => row !== before.models[index]);
  if (edited.length !== 1) return null;
  const row = edited[0];
  const original = before.models.find(model => model.rowId === row.rowId);
  return original && sameRankingValue({ ...original, customColor: row.customColor }, row)
    ? `color-${row.rowId}` : null;
}

export function recordRankingHistory(history: RankingHistory, edit: RankingEdit, writtenAt: number): RankingHistory {
  if (sameRankingValue(edit.before, edit.after)) return history;
  const last = history.edits.at(-1);
  const group = typingGroup(edit);
  // Only consecutive typing in the same field may coalesce. An external write breaks reference equality.
  if (group && history.group === group && writtenAt - history.writtenAt <= 700 &&
      history.available > 0 && last?.after === edit.before) {
    if (sameRankingValue(last.before, edit.after)) return consumeRankingHistory(history, [last]);
    return {
      ...history, future: [], writtenAt, conflict: null,
      edits: [...history.edits.slice(0, -1), { before: last.before, after: edit.after }],
    };
  }
  return {
    edits: [...history.edits, edit], future: [], available: Math.min(20, history.available + 1),
    group, writtenAt, conflict: null,
  };
}

export function consumeRankingHistory(history: RankingHistory, completed: readonly RankingEdit[]): RankingHistory {
  const removed = new Set(completed);
  const retain = (edit: RankingEdit) => !removed.has(edit);
  const available = history.available ? history.edits.slice(-history.available).filter(retain).length : 0;
  return { ...emptyRankingHistory, edits: history.edits.filter(retain), available };
}

export function acknowledgeRankingUndo(history: RankingHistory, step: RankingRedo): RankingHistory {
  const next = consumeRankingHistory(history, [step.edit]);
  return { ...next, future: [...history.future.slice(-19), step] };
}

export function acknowledgeRankingRedo(history: RankingHistory, step: RankingRedo): RankingHistory {
  if (history.future.at(-1) !== step) return history;
  return { ...history, edits: [...history.edits, step.edit], available: Math.min(20, history.available + 1),
    future: history.future.slice(0, -1), group: null, writtenAt: 0, conflict: null };
}
