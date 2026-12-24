import type { RankedModel, RankingDataset, StudioSubtitle } from "./model-ranking";
import type { StoredLeaderboard } from "./leaderboard-store";
import { availableGenerationArrow, type GenerationArrow } from "../../shared/ranking-presentation";
import { applyMeasurement, hasIdentityChange, hasMeasurementEdit } from "../../shared/score-measurement";
import { changedCoveredRows, checkMeasurementContext, sameRankingValue as equal } from "./ranking-merge";

export interface RankingEdit {
  before: RankingDataset;
  after: RankingDataset;
  removedEndpoints?: Pick<GenerationArrow, "from" | "to">;
}

interface UndoResult<T> {
  value: T;
  conflict: boolean;
}

function fieldsOf<T extends object>(a: T, b: T): (keyof T)[] {
  return Object.keys({ ...a, ...b }) as (keyof T)[];
}

function undoFields<T extends object>(before: T, after: T, latest: T): UndoResult<T> {
  const value = { ...latest };
  let conflict = false;
  for (const key of fieldsOf(before, after)) {
    if (equal(before[key], after[key])) continue;
    if (!equal(latest[key], after[key]) && !equal(latest[key], before[key])) conflict = true;
    if (before[key] === undefined) delete value[key];
    else value[key] = before[key];
  }
  return { value, conflict };
}

function undoMember<T extends object>(before: T | undefined, after: T | undefined, latest: T | undefined): UndoResult<T | undefined> {
  if (before && after && latest) return undoFields(before, after, latest);
  if (equal(before, after)) return { value: latest, conflict: false };
  return { value: before, conflict: !equal(latest, before) && !equal(latest, after) };
}

function indexRows(rows: RankedModel[]): Map<string, RankedModel> {
  const result = new Map<string, RankedModel>();
  for (const row of rows) {
    if (!row.rowId || result.has(row.rowId)) throw new Error("无法撤销，已保存榜单中的模型行缺少唯一 ID。");
    result.set(row.rowId, row);
  }
  return result;
}

function undoRow(before: RankedModel | undefined, after: RankedModel | undefined, latest: RankedModel | undefined) {
  const result = undoMember(before, after, latest);
  const origin = result.value?.originalMeasurement ?? latest?.originalMeasurement;
  // Another tab may still rely on the origin first recorded by this edit.
  if (result.value && origin) {
    const identity = result.value.originalIdentity ?? latest?.originalIdentity;
    const current = applyMeasurement(identity ? { ...result.value, originalIdentity: identity } : result.value, origin);
    if (result.value.originalMeasurement || hasMeasurementEdit(current) || hasIdentityChange(current)) {
      return { ...result, value: current };
    }
  }
  return result;
}

/** Restore each removed run beside the nearest surviving predecessor, preserving unrelated insertions. */
function restorePositions(order: readonly string[], original: Iterable<string>, restored: ReadonlyMap<string, RankedModel>): string[] {
  const retained = new Set(order);
  const prefix: string[] = [];
  const followers = new Map<string, string[]>();
  let anchor: string | undefined;
  let first: string | undefined;
  for (const id of original) {
    if (retained.has(id)) {
      first ??= id;
      anchor = id;
    } else if (restored.has(id)) {
      if (anchor === undefined) prefix.push(id);
      else {
        const group = followers.get(anchor);
        if (group) group.push(id);
        else followers.set(anchor, [id]);
      }
    }
  }
  if (first === undefined) return [...order, ...prefix];
  const result: string[] = [];
  for (const id of order) {
    if (id === first) result.push(...prefix);
    result.push(id);
    const group = followers.get(id);
    if (group) result.push(...group);
  }
  return result;
}

function undoRows(before: RankedModel[], after: RankedModel[], latest: RankedModel[]): UndoResult<RankedModel[]> {
  if (before === after) return { value: latest, conflict: false };
  let conflict = false;
  // Most cell edits keep the same row order. Only reconcile the records this edit touched.
  if (before.length === after.length && before.length === latest.length &&
      before.every((row, i) => row.rowId && row.rowId === after[i].rowId && row.rowId === latest[i].rowId)) {
    const value = latest.map((row, i) => {
      if (before[i] === after[i]) return row;
      const result = undoRow(before[i], after[i], row);
      conflict ||= result.conflict;
      return result.value!;
    });
    return { value, conflict };
  }
  const original = indexRows(before);
  const written = indexRows(after);
  const current = indexRows(latest);
  const rows = new Map(current);
  for (const id of new Set([...original.keys(), ...written.keys()])) {
    if (original.get(id) === written.get(id)) continue;
    const result = undoRow(original.get(id), written.get(id), current.get(id));
    if (result.value) rows.set(id, result.value);
    else rows.delete(id);
    conflict ||= result.conflict;
  }
  if (rows.size === 0 && original.size > 0) return { value: before, conflict: true };

  const shared = (id: string) => original.has(id) && written.has(id) && current.has(id);
  const oldOrder = [...original.keys()].filter(shared);
  const writtenOrder = [...written.keys()].filter(shared);
  let order = [...current.keys()].filter(id => rows.has(id));
  if (!equal(oldOrder, writtenOrder)) {
    const currentOrder = order.filter(shared);
    conflict ||= !equal(currentOrder, writtenOrder) && !equal(currentOrder, oldOrder);
    let next = 0;
    order = order.map(id => shared(id) ? oldOrder[next++] : id);
  }
  if (rows.size !== order.length) order = restorePositions(order, original.keys(), rows);
  return { value: order.map(id => rows.get(id)!), conflict };
}

function undoEdit({ before, after }: RankingEdit, latest: RankingDataset): UndoResult<RankingDataset> {
  // Exact immutable snapshots can be restored directly until the first concurrent edit.
  if (latest === after) return { value: before, conflict: false };
  checkMeasurementContext(after, before, latest);
  const { models: originalRows, studioSubtitle: originalSubs, ...originalMeta } = before;
  const { models: writtenRows, studioSubtitle: writtenSubs, ...writtenMeta } = after;
  const { models, studioSubtitle, ...metadata } = latest;
  const meta = undoFields(originalMeta, writtenMeta, metadata);
  const rows = undoRows(originalRows, writtenRows, models);
  const subs: StudioSubtitle = {};
  let conflict = rows.conflict || meta.conflict;
  for (const position of ["primary", "secondary"] as const) {
    const part = undoMember(originalSubs?.[position], writtenSubs?.[position], studioSubtitle?.[position]);
    if (part.value) subs[position] = part.value;
    conflict ||= part.conflict;
  }
  const value = { ...meta.value, models: rows.value, ...(Object.keys(subs).length ? { studioSubtitle: subs } : {}) };
  return { value, conflict };
}

/** Apply only this tab's writes, from newest to oldest, on the latest saved board. */
export function previewRankingUndo(edits: readonly RankingEdit[], latest: RankingDataset): UndoResult<RankingDataset> {
  return edits.reduceRight<UndoResult<RankingDataset>>((previous, edit) => {
    const next = undoEdit(edit, previous.value);
    return { value: next.value, conflict: previous.conflict || next.conflict };
  }, { value: latest, conflict: false });
}

/** Record only arrow endpoints that were cleared by removing their rows. */
export function captureRemovedEndpoints(edits: readonly RankingEdit[], arrow: GenerationArrow | undefined): readonly RankingEdit[] {
  if (!arrow || !(arrow.from || arrow.to)) return edits;
  return edits.map(edit => {
    if (edit.before.models === edit.after.models) return edit;
    const retained = availableGenerationArrow(arrow, edit.after);
    const from = retained.from ? "" : arrow.from;
    const to = retained.to ? "" : arrow.to;
    return from || to ? { ...edit, removedEndpoints: { from, to } } : edit;
  });
}

export function previewBoardUndo(edits: readonly RankingEdit[], board: StoredLeaderboard): UndoResult<StoredLeaderboard> {
  const { value: dataset, conflict: stale } = previewRankingUndo(edits, board.dataset);
  const covered = changedCoveredRows(board, dataset);
  const conflict = stale || covered.size > 0;
  const proposal = { ...board, dataset };
  const appearance = board.studioPresentation;
  const style = appearance?.figureStyle;
  if (covered.size && appearance && style?.rowColors) {
    // Always a conflict: this proposal is available ONLY to an explicit copy.
    // Reveal the undo target, without clearing another row's own override.
    const rows = style.rowColors.filter(item => !covered.has(item.id));
    const figureStyle = style.localOnly && !rows.length && !style.series?.length
      ? undefined : { ...style, rowColors: rows.length ? rows : undefined };
    proposal.studioPresentation = { ...appearance, figureStyle };
  }
  const current = board.generationArrow;
  if (!current) return { value: proposal, conflict };
  const retained = availableGenerationArrow(current, dataset);
  // Never remove a newly selected endpoint just because its row was added in our earlier edit.
  const removesSelection = retained.from !== current.from || retained.to !== current.to;
  const generationArrow = edits.reduceRight((arrow, edit) => {
    const removed = edit.removedEndpoints;
    if (!removed) return arrow;
    const from = arrow.from || (removed.from !== arrow.to ? removed.from : "");
    const to = arrow.to || (removed.to !== from ? removed.to : "");
    return availableGenerationArrow({ ...arrow, from, to }, dataset);
  }, retained);
  return { value: { ...proposal, generationArrow }, conflict: conflict || removesSelection };
}

type RedoBody = Pick<StoredLeaderboard, "dataset" | "generationArrow">;
export interface RankingRedo {
  edit: RankingEdit;
  from: RedoBody;
  to: RedoBody;
}

export function captureRankingRedo(edit: RankingEdit, beforeUndo: StoredLeaderboard, afterUndo: StoredLeaderboard): RankingRedo {
  const take = ({ dataset, generationArrow }: StoredLeaderboard): RedoBody => ({ dataset, generationArrow });
  return { edit, from: take(afterUndo), to: take(beforeUndo) };
}

/** Redo cannot infer which concurrent changes are safe. An exact content match
 * makes restoration scoped to data + the recorded arrow; all other artwork stays. */
export function previewBoardRedo(step: RankingRedo, current: StoredLeaderboard): UndoResult<StoredLeaderboard> {
  const { dataset, generationArrow } = current;
  const targetRows = new Set(step.to.dataset.models.map(row => row.rowId));
  const removesCovered = current.studioPresentation?.figureStyle?.rowColors?.some(item =>
    !targetRows.has(item.id) && dataset.models.some(row => row.rowId === item.id));
  if (removesCovered || !equal(dataset, step.from.dataset) || !equal(generationArrow, step.from.generationArrow) ||
      changedCoveredRows(current, step.to.dataset).size > 0) return { value: current, conflict: true };
  const value = { ...current, dataset: step.to.dataset };
  if (step.to.generationArrow === undefined) delete value.generationArrow;
  else value.generationArrow = step.to.generationArrow;
  return { value, conflict: false };
}
