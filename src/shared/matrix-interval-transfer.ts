import { readChartMeasures, type ChartMeasure, type MetricChartSpec } from "./charts/chart-spec";
import { sameDocumentValue, type JsonObject } from "./document-json";
import { validId } from "./work-library";

const roles = ["low", "value", "high", "samples"] as const;
type IntervalRole = typeof roles[number];

export interface MatrixIntervalTransfer {
  sourceMeasure: ChartMeasure;
  columnIds: Record<IntervalRole, string>;
  rankRanges: { rowId: string; text: string }[];
}

function exactRecord(value: unknown, fields: readonly string[], label: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).length !== fields.length || !fields.every(key => Object.hasOwn(value, key))) {
    throw new TypeError(label + "缺少字段或含有未知字段。");
  }
  return value as Record<string, unknown>;
}

function axisIdentity(m: ChartMeasure) {
  return [m.format, m.unit, m.scale, m.better, m.reversed, m.comparisonGroup, m.componentOf];
}

function stableIds(ids: readonly string[] | undefined, count: number): ids is readonly string[] {
  return !!ids && ids.length === count && new Set(ids).size === count && ids.every(validId);
}

const measurement = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 1e15;

/** Allow only added defaults and object-key ordering, not loss of a supplied value. */
export function requireIntervalProjection(input: unknown, projected: unknown, path: string): void {
  const fail = (field: string): never => { throw new TypeError(`区间草案字段 ${field} 无法无损保留。`); };
  if (input === null || typeof input !== "object") {
    if (!Object.is(input, projected)) fail(path);
    return;
  }
  if (Array.isArray(input)) {
    if (!Array.isArray(projected) || input.length !== projected.length || Object.keys(input).length !== input.length) return fail(path);
    for (let i = 0; i < input.length; i++) {
      const at = `${path}[${i}]`;
      if (!Object.hasOwn(input, i) || input[i] === undefined || !Object.hasOwn(projected, i)) fail(at);
      requireIntervalProjection(input[i], projected[i], at);
    }
    return;
  }
  if (projected === null || typeof projected !== "object" || Array.isArray(projected)) return fail(path);
  const fields = projected as Record<string, unknown>;
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) continue; // optional object fields absent from JSON
    const at = path ? `${path}.${key}` : key;
    if (!Object.hasOwn(fields, key)) fail(at);
    requireIntervalProjection(value, fields[key], at);
  }
}

/** Opt-in interval metadata; no inference from a column name, display order or rank string. */
export function readMatrixIntervalTransfer(input: unknown, spec: MetricChartSpec,
  rowIds?: readonly string[], columnIds?: readonly string[]): MatrixIntervalTransfer {
  if (spec.kind !== "matrix" || spec.measures.length !== roles.length ||
      !stableIds(rowIds, spec.rows.length) || !stableIds(columnIds, spec.measures.length)) {
    throw new TypeError("区间草案需要四列及唯一的稳定行列标识。");
  }
  const raw = exactRecord(input, ["sourceMeasure", "columnIds", "rankRanges"], "区间字段");
  if (raw.sourceMeasure === null || typeof raw.sourceMeasure !== "object" || Array.isArray(raw.sourceMeasure)) {
    throw new TypeError("缺少原区间指标。");
  }
  const [sourceMeasure] = readChartMeasures([raw.sourceMeasure as JsonObject], 1);
  if (sourceMeasure.format === "date" || !sameDocumentValue<unknown>(sourceMeasure, raw.sourceMeasure)) {
    throw new TypeError("原区间指标必须是完整的规范数值定义。");
  }
  const rows = new Set(rowIds);
  const columns = new Set(columnIds);
  const mapping = exactRecord(raw.columnIds, roles, "区间列映射");
  function field(role: IntervalRole): string {
    const id = mapping[role];
    if (!validId(id) || !columns.has(id)) throw new TypeError("区间列映射引用了不存在的列。");
    return id;
  }
  const ids = { low: field("low"), value: field("value"), high: field("high"), samples: field("samples") };
  if (new Set(Object.values(ids)).size !== roles.length) throw new TypeError("区间列映射不能重复使用一列。");
  const positions = roles.map(role => columnIds.indexOf(ids[role]));
  const [low, estimate, high, count] = positions.map(index => spec.measures[index]);
  if ([low, estimate, high].some(m => !sameDocumentValue(axisIdentity(m), axisIdentity(sourceMeasure))) ||
      low.role !== "uncertainty" || estimate.role !== sourceMeasure.role || high.role !== "uncertainty" ||
      count.role !== "sample-count" || count.format !== "number" || count.scale !== "linear" ||
      count.better !== "higher" || count.reversed || count.unit !== undefined ||
      count.comparisonGroup !== undefined || count.componentOf !== undefined) {
    throw new TypeError("区间列的单位、坐标定义或用途与原指标不符。");
  }
  for (const [i, row] of spec.rows.entries()) {
    const [a, b, c, n] = positions.map(index => row.values[index]);
    if (!measurement(a) || !measurement(b) || !measurement(c) || a > b || b > c || (sourceMeasure.scale === "log" && a < 1e-15)) {
      throw new TypeError(`区间来源行 ${rowIds[i]} 的低值、主值、高值无效或次序不符。`);
    }
    if (n !== null && (!measurement(n) || !Number.isInteger(n) || n < 0)) {
      throw new TypeError(`区间来源行 ${rowIds[i]} 的样本数须为非负整数或 null。`);
    }
  }
  if (!Array.isArray(raw.rankRanges) || raw.rankRanges.length !== rowIds.length) {
    throw new TypeError("每个区间来源行须有一条原名次区间。");
  }
  const seen = new Set<string>();
  const rankRanges = Array.from(raw.rankRanges, entry => {
    const { rowId, text } = exactRecord(entry, ["rowId", "text"], "原名次区间");
    if (!validId(rowId) || !rows.has(rowId) || seen.has(rowId) ||
        typeof text !== "string" || !text || text.trim() !== text || text.length > 32) {
      throw new TypeError("原名次区间包含无效文本或无效、重复的行标识。");
    }
    seen.add(rowId);
    return { rowId, text };
  }).sort((a, b) => a.rowId < b.rowId ? -1 : a.rowId > b.rowId ? 1 : 0);
  return { sourceMeasure, columnIds: ids, rankRanges };
}
