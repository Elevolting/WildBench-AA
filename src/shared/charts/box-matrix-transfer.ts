import { boxStatisticColumns } from "./box-columns";
import { readChartMeasures, readChartSpec, type BoxChartSpec, type ChartMeasure, type MetricChartSpec } from "./chart-spec";
import { sameDocumentValue, type JsonObject } from "../document-json";
import { validId } from "../work-library";

const keys = ["low", "q1", "median", "q3", "high"] as const;
type BoxNumber = typeof keys[number];
const fieldLabel: Record<BoxNumber, string> = { low: "下须", q1: "P25", median: "P50", q3: "P75", high: "上须" };

function requireFiveNumbers(values: readonly unknown[], axis: ChartMeasure, location: string): void {
  const exact = keys.map((key, i) => {
    const value = values[i];
    if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > 1e15) {
      throw new TypeError(`${location}「${fieldLabel[key]}」须为非缺测、绝对值不超过 10¹⁵ 的有限数字。`);
    }
    return value;
  });
  if (axis.scale === "log" && exact[0] < 1e-15) throw new TypeError(`${location}「下须」不满足对数轴下限 10⁻¹⁵。`);
  for (let i = 1; i < exact.length; i++) {
    if (exact[i - 1] > exact[i]) {
      throw new TypeError(`${location}五数次序无效：「${fieldLabel[keys[i - 1]]}」不能大于「${fieldLabel[keys[i]]}」。`);
    }
  }
}

export interface BoxMatrixTransfer {
  sourceMeasure: ChartMeasure;
  whiskerPercentiles?: readonly [number, number];
  columnIds: Record<BoxNumber, string>;
}

function record(input: unknown, required: readonly string[], optional: readonly string[] = []): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      !required.every(key => Object.hasOwn(input, key)) ||
      Object.keys(input).some(key => !required.includes(key) && !optional.includes(key))) {
    throw new TypeError("箱线来源定义缺少字段或含未知字段。");
  }
  return input as Record<string, unknown>;
}

function measureIdentity(measure: ChartMeasure) {
  return [measure.format, measure.unit, measure.better, measure.scale, measure.reversed, measure.comparisonGroup, measure.componentOf];
}

function sourceAxis(input: unknown): ChartMeasure {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("缺少箱线的原指标定义。");
  const [measure] = readChartMeasures([input as JsonObject], 1);
  if (!sameDocumentValue<unknown>(measure, input) || measure.format === "date" || measure.comparisonGroup || measure.componentOf) {
    throw new TypeError("箱线日期、未知字段或指标关系定义不能无损复制。原图未更改。");
  }
  return measure;
}

function percentiles(input: unknown): readonly [number, number] {
  if (!Array.isArray(input) || input.length !== 2 ||
      !input.every(n => typeof n === "number" && Number.isFinite(n)) ||
      !(typeof input[0] === "number" && input[0] >= 0 && input[0] <= 25) ||
      !(typeof input[1] === "number" && input[1] >= 75 && input[1] <= 100)) {
    throw new TypeError("箱线尾须必须是原始的两个分位数，下须 0–25，上须 75–100。");
  }
  return [input[0], input[1]];
}

/** Protected source metadata is bound to stable columns, not to editable labels. */
export function readBoxMatrixTransfer(input: unknown, table: MetricChartSpec,
  tableColumns: readonly string[] | undefined, rowIds?: readonly string[]): BoxMatrixTransfer {
  if (table.kind !== "matrix" || !tableColumns || tableColumns.length !== table.measures.length ||
      new Set(tableColumns).size !== tableColumns.length || !Array.from(tableColumns).every(validId)) {
    throw new TypeError("箱线五数表缺少稳定列标识。");
  }
  const raw = record(input, ["sourceMeasure", "columnIds"], ["whiskerPercentiles"]);
  const sourceMeasure = sourceAxis(raw.sourceMeasure);
  const whisker = Object.hasOwn(raw, "whiskerPercentiles") ? percentiles(raw.whiskerPercentiles) : undefined;
  const mapping = record(raw.columnIds, keys);
  function id(key: BoxNumber): string {
    const value = mapping[key];
    if (!validId(value)) throw new TypeError("箱线五数来源存在无效列标识。");
    return value;
  }
  const columnIds = { low: id("low"), q1: id("q1"), median: id("median"), q3: id("q3"), high: id("high") };
  if (new Set(Object.values(columnIds)).size !== keys.length) throw new TypeError("五个箱线字段不能使用同一列。");
  for (const key of keys) {
    const column = table.measures[tableColumns.indexOf(columnIds[key])];
    if (!column) throw new TypeError("箱线来源引用了已缺失的列。");
    if (!sameDocumentValue(measureIdentity(column), measureIdentity(sourceMeasure)) ||
        column.role !== (key === "median" ? sourceMeasure.role : "uncertainty")) {
      throw new TypeError("箱线五数列的原单位、方向、尺度或用途不一致。");
    }
  }
  const positions = keys.map(key => tableColumns.indexOf(columnIds[key]));
  for (const [i, row] of table.rows.entries()) {
    const location = `矩阵第 ${i + 1} 行${rowIds?.[i] ? `（${rowIds[i]}）` : ""}`;
    requireFiveNumbers(positions.map(position => row.values[position]), sourceMeasure, location);
  }
  return { sourceMeasure, ...(whisker && { whiskerPercentiles: whisker }), columnIds };
}

/** No persistence: a caller must preserve transfer metadata before exposing a short-label copy. */
export function planBoxMatrixCopy(spec: BoxChartSpec, columnIds: readonly string[]) {
  const sourceMeasure = sourceAxis(spec.measure);
  const whisker = spec.whiskerPercentiles === undefined ? undefined : percentiles(spec.whiskerPercentiles);
  for (const [i, row] of spec.rows.entries()) {
    requireFiveNumbers(keys.map(key => row[key]), sourceMeasure, `原图第 ${i + 1} 行`);
  }
  const columns = boxStatisticColumns(whisker);
  const statistics = columns.map(({ label }) => label);
  const combined = statistics.map(statistic => sourceMeasure.label + " · " + statistic);
  // Keep the ordinary measure-label limit. In the protected format the full source
  // survives separately, even if the user later edits a displayed column label.
  const separateSource = combined.some(label => label.length > 60);
  const table = readChartSpec(JSON.stringify({
    kind: "matrix", title: spec.title, description: spec.description, source: spec.source, referenceUrl: spec.referenceUrl,
    measures: columns.map(({ key }, i) => ({
      ...sourceMeasure, label: (separateSource ? statistics : combined)[i],
      ...(key !== "median" ? { role: "uncertainty" } : {}),
    })),
    rows: spec.rows.map((row, index) => ({
      name: row.name, provider: row.provider, group: "箱线五数", sourceObservation: index + 1,
      values: columns.map(({ key }) => row[key]),
    })),
  }));
  if (table.kind !== "matrix") throw new TypeError("无法构建可编辑箱线五数表。");
  const transfer = readBoxMatrixTransfer({
    sourceMeasure, ...(whisker && { whiskerPercentiles: whisker }),
    columnIds: Object.fromEntries(columns.map(({ key }, i) => [key, columnIds[i]])),
  }, table, columnIds);
  return { table, transfer, separateSource };
}
