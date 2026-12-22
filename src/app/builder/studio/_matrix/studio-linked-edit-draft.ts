import { assertLinkedMatrixWorkSourceUnchanged, readLinkedMatrixWorkDocument, writeLinkedMatrixWorkDocument,
  type LinkedMatrixWorkDocument } from "../../../../shared/matrix-linked-work";
import { numericText, parseDecimalNumber } from "../../../../shared/ranking-number";
import type { ChartMeasure } from "../../../../shared/charts/chart-spec";

export type LinkedCoordinate = "x" | "y";

export interface LinkedCoordinateEdit {
  rowId: string;
  columnId: string;
  text: string;
}

export function linkedCoordinateValue(text: string, axis: ChartMeasure): number {
  const normalized = numericText(text);
  if (!normalized) throw new TypeError("原始坐标不能为空，不补零。");
  // Only a decimal in the registered source unit. A suffix must never trigger
  // a guessed conversion (including % and currency shorthand).
  const value = parseDecimalNumber(normalized);
  if (value === null || Math.abs(value) > 1e15 || Object.is(Number(normalized), -0)) {
    throw new TypeError("请按原单位输入有限数值（绝对值不超过 10¹⁵，不填单位或负零）。");
  }
  if (axis.scale === "log" && value < 1e-15) throw new TypeError("对数轴坐标须至少为 10⁻¹⁵。");
  return value;
}

type DisplayPoint = {
  rowId: string; name: string; provider: string; sourceObservation: number;
  x: number; y: number; samples: number | null; order: number | null;
};

export type LinkedEditGroup = { name: string; explicitOrder: boolean; points: DisplayPoint[] };

/** Match the native link semantics: grouping uses series, each ordered
 * series follows real authored order, and implicit groups follow raw order.
 * Current matrix row/column order is only a presentation concern. */
export function linkedEditGroups(document: LinkedMatrixWorkDocument): LinkedEditGroup[] {
  const { draft, linkage } = document;
  const { rowIds, columnIds } = draft;
  if (!rowIds || !columnIds) throw new TypeError("缺少稳定行列标识。");
  const rows = new Map(rowIds.map((id, index) => [id, draft.spec.rows[index]]));
  const positions = [linkage.columns.x, linkage.columns.y, linkage.columns.samples, linkage.columns.order]
    .map(id => columnIds.indexOf(id));
  if (positions.includes(-1) || new Set(positions).size !== 4) throw new TypeError("档位列角色无法核对。");
  const groups = new Map<string, DisplayPoint[]>();
  for (const record of [...linkage.rows].sort((a, b) => a.sourceObservation - b.sourceObservation)) {
    const row = rows.get(record.rowId);
    if (!row || row.hidden || row.sourceObservation !== record.sourceObservation) {
      throw new TypeError("档位来源行已变化或未完整显示。");
    }
    const [x, y, samples, order] = positions.map(column => row.values[column]);
    if (typeof x !== "number" || typeof y !== "number") throw new TypeError("原始坐标不可缺测。");
    const point = { rowId: record.rowId, name: row.name, provider: row.provider, sourceObservation: record.sourceObservation,
      x, y, samples, order };
    const group = groups.get(record.series);
    if (group) group.push(point); else groups.set(record.series, [point]);
  }
  return [...groups.entries()].map(([name, observed]) => {
    const explicitOrder = observed.every(point => point.order !== null);
    return { name, explicitOrder, points: explicitOrder ? [...observed].sort((a, b) => a.order! - b.order!) : observed };
  });
}

/** A complete, validated private document or no result. Only coordinate
 * values can change; this helper cannot remove or re-bind a point. */
export function applyLinkedCoordinateEdits(initialWire: string, edits: readonly LinkedCoordinateEdit[]): string {
  const initial = readLinkedMatrixWorkDocument(initialWire);
  const { draft, linkage } = initial;
  const rows = new Map(draft.rowIds!.map((id, index) => [id, index]));
  const columns = new Map(draft.columnIds!.map((id, index) => [id, index]));
  const replacements = new Map<number, Map<number, number>>();
  for (const edit of edits) {
    const role = edit.columnId === linkage.columns.x ? "x" : edit.columnId === linkage.columns.y ? "y" : undefined;
    const row = rows.get(edit.rowId), column = columns.get(edit.columnId);
    if (!role || row === undefined || column === undefined) throw new TypeError("只能按稳定行列修改原始 X 或 Y。");
    const values = replacements.get(row) ?? new Map<number, number>();
    if (values.has(column)) throw new TypeError("同一坐标不能在一次应用中重复改写。");
    values.set(column, linkedCoordinateValue(edit.text, linkage[role]));
    replacements.set(row, values);
  }
  const next: LinkedMatrixWorkDocument = { ...initial, draft: { ...draft, spec: {
    ...draft.spec, rows: draft.spec.rows.map((row, index) => {
      const updated = replacements.get(index);
      return updated ? { ...row, values: row.values.map((value, column) => updated.get(column) ?? value) } : row;
    }),
  } } };
  const wire = writeLinkedMatrixWorkDocument(next);
  assertLinkedMatrixWorkSourceUnchanged(initial, readLinkedMatrixWorkDocument(wire));
  return wire;
}
