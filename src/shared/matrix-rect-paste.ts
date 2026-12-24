import { readExcelRectangle } from "./delimited-table";
import { parseMatrixCellEdit } from "./matrix-import";
import { editMatrixRows } from "./matrix-value-edit";
import type { MatrixDraft } from "./matrix-document";

export interface MatrixPasteCell {
  rowId: string;
  columnId: string;
  rowLabel: string;
  columnLabel: string;
  unit?: string;
  hidden: boolean;
  format: MatrixDraft["spec"]["measures"][number]["format"];
  row: number;
  column: number;
  text: string;
  previous: number | null;
  value: number | null;
  error?: string;
}
export interface MatrixRectPreview {
  cells: MatrixPasteCell[];
  height: number;
  width: number;
  errors: string[];
}

export function matrixRectPreview(
  draft: MatrixDraft,
  origin: { rowId: string; columnId: string },
  text: string,
  rowOrder: readonly string[] = draft.rowIds ?? [],
): MatrixRectPreview {
  const { rowIds, columnIds } = draft;
  const startRow = rowOrder.indexOf(origin.rowId);
  const startCol = columnIds?.indexOf(origin.columnId) ?? -1;
  if (!rowIds || !columnIds || startRow < 0 || startCol < 0 ||
      new Set(rowOrder).size !== rowOrder.length ||
      !rowOrder.every(id => rowIds.includes(id))) {
    throw new TypeError("起始单元格不在当前可见数据表中。");
  }
  const records = readExcelRectangle(text);
  if (records.length === 0) throw new TypeError("没有可粘贴的内容。");
  const width = records.reduce((max, record) => Math.max(max, record.cells.length), 0);
  if (records.length > 1000 || width > 50 || records.length * width > 2000) {
    throw new RangeError("单次最多粘贴 1000 行、50 列、2000 格，请分段。");
  }
  if (startRow + records.length > rowOrder.length || startCol + width > columnIds.length) {
    throw new RangeError("粘贴区域超出当前数据表，不会截断或自动增加行列。");
  }
  const rowPositions = new Map(rowIds.map((id, i) => [id, i]));
  const errors: string[] = [];
  const cells: MatrixPasteCell[] = [];
  records.forEach((record, y) => {
    if (record.cells.length !== width) errors.push(`粘贴第 ${record.firstLine} 行只有 ${record.cells.length} 列，应有 ${width} 列；缺列不是清空。`);
    const rowId = rowOrder[startRow + y];
    const row = draft.spec.rows[rowPositions.get(rowId)!];
    record.cells.forEach((value, x) => {
      const column = startCol + x;
      const measure = draft.spec.measures[column];
      const base = {
        rowId, columnId: columnIds[column], rowLabel: row.name, columnLabel: measure.label, format: measure.format,
        unit: measure.unit, hidden: Boolean(row.hidden),
        row: record.firstLine, column: x + 1, text: value, previous: row.values[column] ?? null,
      };
      try {
        cells.push({ ...base, value: parseMatrixCellEdit(value, measure.format) });
      } catch (cause) {
        const error = cause instanceof Error ? cause.message : String(cause);
        cells.push({ ...base, value: null, error });
        errors.push(`粘贴第 ${record.firstLine} 行、第 ${x + 1} 列（${row.name} / ${measure.label}）：${error}`);
      }
    });
  });
  return { cells, height: records.length, width, errors };
}

/** All cells are compared before producing a single new draft. There are no writes here. */
export function applyMatrixRectPreview(draft: MatrixDraft, preview: MatrixRectPreview): MatrixDraft {
  if (preview.errors.length) throw new TypeError("先更正预览中的输入。");
  const rowMap = new Map(draft.rowIds?.map((id, i) => [id, i]));
  const colMap = new Map(draft.columnIds?.map((id, i) => [id, i]));
  const changed = new Map<number, (number | null)[]>();
  for (const entry of preview.cells) {
    const r = rowMap.get(entry.rowId);
    const c = colMap.get(entry.columnId);
    const row = r === undefined ? null : draft.spec.rows[r];
    const measure = c === undefined ? null : draft.spec.measures[c];
    if (!row || !measure || r === undefined || c === undefined ||
        row.name !== entry.rowLabel || measure.label !== entry.columnLabel || measure.format !== entry.format ||
        measure.unit !== entry.unit || Boolean(row.hidden) !== entry.hidden ||
        row.values[c] !== entry.previous) throw new Error("表格在确认前发生变化，请重新预览。");
    if (entry.value === entry.previous) continue;
    const values = changed.get(r) ?? [...row.values];
    values[c] = entry.value;
    changed.set(r, values);
  }
  if (!changed.size) return draft;
  return editMatrixRows(draft, draft.spec.rows.map((row, r) => {
    const values = changed.get(r);
    return values ? { ...row, values } : row;
  }));
}
