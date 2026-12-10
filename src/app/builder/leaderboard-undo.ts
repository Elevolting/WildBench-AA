import type { RankedModel, RankingDataset, StudioSubtitle } from "./model-ranking";

export interface RankingEdit {
  before: RankingDataset;
  after: RankingDataset;
}

interface UndoResult<T> {
  value: T;
  conflict: boolean;
}

function equal<T>(a: T, b: T): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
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
  const same = (a: T | undefined, b: T | undefined) =>
    a === b || Boolean(a && b && fieldsOf(a, b).every(key => equal(a[key], b[key])));
  if (same(before, after)) return { value: latest, conflict: false };
  return { value: before, conflict: !same(latest, before) && !same(latest, after) };
}

function indexRows(rows: RankedModel[]): Map<string, RankedModel> {
  const result = new Map<string, RankedModel>();
  for (const row of rows) {
    if (!row.rowId || result.has(row.rowId)) throw new Error("无法撤销，已保存榜单中的模型行缺少唯一 ID。");
    result.set(row.rowId, row);
  }
  return result;
}

function undoRows(before: RankedModel[], after: RankedModel[], latest: RankedModel[]): UndoResult<RankedModel[]> {
  const original = indexRows(before);
  const written = indexRows(after);
  const current = indexRows(latest);
  const rows = new Map(current);
  let conflict = false;
  for (const id of new Set([...original.keys(), ...written.keys()])) {
    const result = undoMember(original.get(id), written.get(id), current.get(id));
    if (result.value) rows.set(id, result.value);
    else rows.delete(id);
    conflict ||= result.conflict;
  }
  if (rows.size === 0) return { value: before, conflict: true };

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
  const originalOrder = [...original.keys()];
  for (const [index, id] of originalOrder.entries()) {
    if (!rows.has(id) || current.has(id)) continue;
    const left = originalOrder.slice(0, index).findLast(key => order.includes(key));
    const right = originalOrder.slice(index + 1).find(key => order.includes(key));
    const position = left ? order.indexOf(left) + 1 : right ? order.indexOf(right) : order.length;
    order.splice(position, 0, id);
  }
  return { value: order.map(id => rows.get(id)!), conflict };
}

function undoEdit({ before, after }: RankingEdit, latest: RankingDataset): UndoResult<RankingDataset> {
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
