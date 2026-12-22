import { numericText, parseNumeric } from "../../../../shared/ranking-number";
import { assertProtectedPairedMatrixOriginUnchanged, readProtectedPairedMatrix, serializeProtectedPairedMatrix,
  type ProtectedPairedMatrix } from "../../../../shared/charts/paired-matrix-copy";

export type PairedInputs = ReadonlyMap<string, ReadonlyMap<string, string>>;
export type PairedEditResult =
  | { kind: "ready"; next: ProtectedPairedMatrix }
  | { kind: "unchanged" }
  | { kind: "invalid"; message: string; rowId?: string; columnId?: string };

export function pairedPanelLayout(snapshot: ProtectedPairedMatrix) {
  const { draft, privateOrigin } = snapshot;
  const side = (role: "left" | "right", label: string) => {
    const mapped = privateOrigin.sides[role];
    const index = draft.columnIds?.indexOf(mapped.columnId) ?? -1;
    if (index < 0) throw new TypeError("原配对端点已不在作品中。");
    return { ...mapped, label, index };
  };
  const sides = [side("left", "左端"), side("right", "右端")] as const;
  const originalRows = new Map(privateOrigin.rows.map(row => [row.rowId, row]));
  const rows = draft.spec.rows.map((row, i) => {
    const id = draft.rowIds?.[i];
    const origin = id && originalRows.get(id);
    if (!id || !origin) throw new TypeError("当前配对表缺少原行绑定。");
    return { row, id, origin };
  });
  return { rows, sides };
}

export function pairedInputText(value: number | null): string {
  return value === null ? "" : String(value);
}

export function stagePairedInput(inputs: PairedInputs, rowId: string, columnId: string, text: string,
  original: number | null): PairedInputs {
  const next = new Map(inputs), cells = new Map(next.get(rowId));
  if (text === pairedInputText(original)) cells.delete(columnId);
  else cells.set(columnId, text);
  if (cells.size) next.set(rowId, cells);
  else next.delete(rowId);
  return next;
}

/** Edit only original, unscaled numbers. Clearing a field is an explicit
 * missing value; typing 0 is a real measured zero. No unit conversion.
 */
export function preparePairedPanelEdit(snapshot: ProtectedPairedMatrix, inputs: PairedInputs): PairedEditResult {
  const { rows, sides } = pairedPanelLayout(snapshot);
  const rowIds = new Set(rows.map(row => row.id)), columnIds = new Set(sides.map(side => side.columnId));
  for (const [rowId, columns] of inputs) {
    if (!rowIds.has(rowId) || [...columns.keys()].some(columnId => !columnIds.has(columnId))) {
      return { kind: "invalid", message: "待保存的原行或左右端已变化，请重新打开；未保存。" };
    }
  }

  const nextRows = [...snapshot.draft.spec.rows];
  let changed = false;
  for (const [i, { id, row, origin }] of rows.entries()) {
    const edits = inputs.get(id);
    if (!edits?.size) continue;
    const values = [...row.values];
    for (const side of sides) {
      const text = edits.get(side.columnId);
      if (text === undefined) continue;
      const raw = numericText(text);
      const value = raw === "" ? null : parseNumeric(raw, "decimal-point");
      if (raw !== "" && (value === null || Math.abs(value) > 1e15 || (value === 0 && raw.startsWith("-")))) {
        return { kind: "invalid", rowId: id, columnId: side.columnId,
          message: `原图库第 ${origin.sourceIndex + 1} 条的${side.label}须为绝对值不超过 10¹⁵ 的有效原数，不能填写负零；留空表示缺测。` };
      }
      if (!Object.is(value, values[side.index])) changed = true;
      values[side.index] = value;
    }
    nextRows[i] = { ...row, values };
  }
  if (!changed) return { kind: "unchanged" };
  const next = readProtectedPairedMatrix(serializeProtectedPairedMatrix({
    ...snapshot, draft: { ...snapshot.draft, spec: { ...snapshot.draft.spec, rows: nextRows } },
  }));
  assertProtectedPairedMatrixOriginUnchanged(snapshot, next);
  return { kind: "ready", next };
}
