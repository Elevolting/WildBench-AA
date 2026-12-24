import { planMatrixFill } from "../../../../shared/matrix-fill-plan";
import { readExcelRectangle } from "../../../../shared/delimited-table";
import { preserveMeasurement } from "../../../../shared/score-measurement";
import type { RankedModel, RankingDataset } from "../../../../shared/ranking";
import { parseRankingInput, type RankingNumberField } from "../../_leaderboards/ranking-input";
import { sameRankingValue } from "../../ranking-merge";

const fields: readonly RankingNumberField[] = ["score", "cost"];
type Context = Pick<RankingDataset, "title" | "metric" | "costLabel" | "source" | "sourceUrl">;
type Cell = { row: number; column: number; rowId: string; name: string; provider: string;
  hidden: boolean; field: RankingNumberField; text: string; before: number | null; value?: number | null; issue?: string };
export type RankingRectangle = { context: Context; origin: { rowId: string; field: RankingNumberField };
  rowOrder: readonly string[]; cells: readonly Cell[]; shapeIssues: readonly string[] };

function context({ title, metric, costLabel, source, sourceUrl }: RankingDataset): Context {
  return { title, metric, costLabel, source, sourceUrl };
}
function rowOrder(dataset: RankingDataset): string[] {
  const ids = dataset.models.map(row => row.rowId);
  if (ids.some(id => !id) || new Set(ids).size !== ids.length) throw new Error("请先在工作库保存稳定的模型行。");
  return ids as string[];
}
export function validateRankingRectangleCell(dataset: Context, cell: Cell, nextText: string): Cell {
  const result = parseRankingInput(cell.field, nextText, dataset.costLabel);
  const { issue: oldIssue, value: oldValue, ...base } = cell;
  void oldIssue; void oldValue;
  return "error" in result ? { ...base, text: nextText, issue: result.error } : { ...base, text: nextText, value: result.value };
}
export function previewRankingRectangle(dataset: RankingDataset, origin: RankingRectangle["origin"], text: string): RankingRectangle {
  const ids = rowOrder(dataset);
  const start = ids.indexOf(origin.rowId), first = fields.indexOf(origin.field);
  if (start < 0 || first < 0) throw new Error("起始格已离开当前批量表格。");
  const rows = readExcelRectangle(text);
  const width = rows.reduce((max, row) => Math.max(max, row.cells.length), 0);
  if (!rows.length || !width) throw new Error("没有可粘贴的数值格。");
  if (rows.length > 1000 || start + rows.length > ids.length || first + width > fields.length) {
    throw new Error("矩形范围超出当前模型行或分数／副轴列；不会自动新增、截断或写入。");
  }
  const shapeIssues = rows.flatMap(row => row.cells.length !== width
    ? [`剪贴板第 ${row.firstLine} 行缺列；缺列不是清空。`] : []);
  const bound = context(dataset);
  const cells = rows.flatMap((record, y) => {
    const { name, provider, hidden } = dataset.models[start + y];
    return record.cells.map((text, x) => {
      const field = fields[first + x];
      return validateRankingRectangleCell(bound, { row: record.firstLine, column: x + 1, rowId: ids[start + y],
        name, provider, hidden: Boolean(hidden), field, text, before: dataset.models[start + y][field] }, text);
    });
  });
  return { context: bound, origin, rowOrder: ids, cells, shapeIssues };
}

/** Run after identifying the exact work and head in the persisted write path. */
export function applyRankingRectangle(dataset: RankingDataset, preview: RankingRectangle): RankedModel[] {
  if (preview.shapeIssues.length || preview.cells.some(cell => cell.issue || cell.value === undefined)) {
    throw new Error("请先修正预览的错误格，未写入任何内容。");
  }
  const stale = "榜单、模型顺序或目标数值已变化，请重新预览；没有覆盖最新数据。";
  if (!sameRankingValue(context(dataset), preview.context) || !sameRankingValue(rowOrder(dataset), preview.rowOrder)) {
    throw new Error(stale);
  }
  const indexed = new Map(dataset.models.map(row => [row.rowId, row]));
  const edits = new Map<string, Partial<Pick<RankedModel, RankingNumberField>>>();
  for (const cell of preview.cells) {
    const row = indexed.get(cell.rowId), value = cell.value;
    if (!row || row.name !== cell.name || row.provider !== cell.provider ||
      Boolean(row.hidden) !== cell.hidden || row[cell.field] !== cell.before) throw new Error(stale);
    const patch = edits.get(cell.rowId) ?? {};
    if (!Object.is(cell.before, value)) {
      if (cell.field === "score" && typeof value === "number") patch.score = value;
      else if (cell.field === "cost" && value !== undefined) patch.cost = value;
    }
    if (Object.keys(patch).length) edits.set(cell.rowId, patch);
  }
  return dataset.models.map(row => {
    const patch = row.rowId ? edits.get(row.rowId) : undefined;
    return patch ? preserveMeasurement(row, { ...row, ...patch }, dataset) : row;
  });
}

/** Build the same stable-ID preview used by atomic paste; never generate a clipboard string. */
export function previewRankingFill(dataset: RankingDataset, origin: RankingRectangle["origin"],
  through: string, mode: "copy" | "increment"): RankingRectangle {
  const ids = rowOrder(dataset), at = ids.indexOf(origin.rowId);
  const end = ids.indexOf(through);
  if (at < 0 || end <= at || (mode === "increment" && at < 1)) {
    throw new Error("请选择同列下方终点。递增还需要起点上方一个数值。");
  }
  const field = origin.field;
  const band = dataset.models.map((row, index) => ({ row: ids[index], value: row[field] }));
  const plan = planMatrixFill({ column: field, unit: field === "cost" ? dataset.costLabel : undefined, format: "number",
    better: field === "cost" || dataset.sortDirection === "asc" ? "lower" : "higher" }, band,
    mode === "copy" ? [origin.rowId] : [ids[at - 1], origin.rowId], through, mode);
  const bound = context(dataset);
  const cells = plan.destinations.map((cell, index) => {
    const { name, provider, hidden } = dataset.models[at + index + 1];
    return validateRankingRectangleCell(bound, {
      rowId: cell.row, field, name, provider, hidden: Boolean(hidden), row: at + index + 2, column: fields.indexOf(field) + 1,
      text: cell.next === null ? "" : String(cell.next), before: cell.value,
    }, cell.next === null ? "" : String(cell.next));
  });
  return { context: bound, origin, rowOrder: ids, cells, shapeIssues: [] };
}
