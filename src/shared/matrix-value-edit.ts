import type { MetricRow } from "./charts/chart-spec";
import type { MatrixDraft } from "./matrix-document";

export function measurementAt(draft: MatrixDraft, row: number, column: number) {
  const rowId = draft.rowIds?.[row], columnId = draft.columnIds?.[column];
  return draft.publicMeasurements?.find(entry => entry.rowId === rowId && entry.columnId === columnId);
}

type CellState = { value: number | null; handEdited: boolean };

/** A receipt, an undo or a manual edit replaces the value and its declaration together. */
export function replaceMatrixCell(draft: MatrixDraft, row: number, column: number, next: CellState): MatrixDraft {
  const record = draft.spec.rows[row];
  if (!record || !draft.spec.measures[column] || column >= record.values.length) {
    throw new RangeError("找不到目标矩阵行列，请重新选择。");
  }
  const citation = measurementAt(draft, row, column);
  const changed = record.values[column] !== next.value;
  if (!changed && (!citation || citation.handEdited === next.handEdited)) return draft;
  const values = record.values.with(column, next.value);
  const rows = draft.spec.rows.with(row, { ...record, values });
  const publicMeasurements = citation && citation.handEdited !== next.handEdited
    ? draft.publicMeasurements?.map(item => item === citation ? { ...item, handEdited: next.handEdited } : item)
    : draft.publicMeasurements;
  return {
    ...draft, spec: { ...draft.spec, rows },
    ...(publicMeasurements && { publicMeasurements }),
  };
}

export function editMatrixCell(draft: MatrixDraft, row: number, column: number, value: number | null) {
  if (draft.spec.rows[row]?.values[column] === value) return draft;
  return replaceMatrixCell(draft, row, column, { value, handEdited: true });
}

/** Apply same-axis row edits in one pass. Pasting a value unchanged does not amend its citation. */
export function editMatrixRows(draft: MatrixDraft, rows: MetricRow[]): MatrixDraft {
  const spec = { ...draft.spec, rows };
  if (!draft.publicMeasurements?.length) return { ...draft, spec };
  const rowIndex = new Map(draft.rowIds?.map((id, i) => [id, i]));
  const columnIndex = new Map(draft.columnIds?.map((id, i) => [id, i]));
  const publicMeasurements = draft.publicMeasurements.map(entry => {
    const row = rowIndex.get(entry.rowId), column = columnIndex.get(entry.columnId);
    if (row === undefined || column === undefined || !rows[row] || column >= rows[row].values.length) {
      throw new RangeError("公开出处对应的行列已变化，请重新核对。");
    }
    return !entry.handEdited && rows[row].values[column] !== draft.spec.rows[row].values[column]
      ? { ...entry, handEdited: true } : entry;
  });
  return { ...draft, spec, publicMeasurements };
}
