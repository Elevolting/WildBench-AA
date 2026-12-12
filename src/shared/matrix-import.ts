import { readChartSpec, type ChartMeasure, type MetricRow, type ValueFormat } from "./charts/chart-spec";

export type MatrixImportRequest = { rawText: string } & (
  | { measures: readonly ChartMeasure[]; weights: readonly number[] }
  | { measures?: never; weights?: never }
);

export interface ParsedMatrixResult {
  measures: ChartMeasure[];
  weights: number[];
  rows: MetricRow[];
  warnings: string[];
  retainedColumns: number;
}

export const importedMatrixInfo = {
  kind: "matrix",
  title: "自定义多指标模型对比表",
  description: "来自本次粘贴的数据。",
  source: "用户导入数据",
  referenceUrl: "#",
} as const;

export function validateMatrixColumnNames(labels: readonly string[], firstColumn: number): void {
  const seen = new Map<string, number>();
  labels.forEach((label, index) => {
    const name = label.trim();
    const column = firstColumn + index;
    if (!name) throw new TypeError(`第 ${column} 列缺少指标名。`);
    const first = seen.get(name);
    if (first !== undefined) throw new TypeError(`第 ${column} 列与第 ${first} 列的指标名「${name}」重复。`);
    seen.set(name, column);
  });
}

export function readWeights(weights: unknown, measures: readonly ChartMeasure[]): number[] {
  if (!Array.isArray(weights) || weights.length !== measures.length ||
      !weights.every((weight) => typeof weight === "number" && Number.isFinite(weight) && weight >= 0 && weight <= 100)) {
    throw new TypeError("草稿权重必须与指标列一一对应，取值为 0–100。");
  }
  return weights;
}

export function readMatrixImportResult(value: unknown): ParsedMatrixResult {
  if (!value || typeof value !== "object" || !("measures" in value) || !("rows" in value) || !("weights" in value) ||
      !("warnings" in value) || !Array.isArray(value.warnings) || !value.warnings.every(item => typeof item === "string") ||
      !("retainedColumns" in value) || typeof value.retainedColumns !== "number" || !Number.isInteger(value.retainedColumns)) {
    throw new TypeError("矩阵导入结果缺少必要字段或字段类型错误。");
  }
  const spec = readChartSpec(JSON.stringify({ ...importedMatrixInfo, measures: value.measures, rows: value.rows }));
  if (spec.kind !== "matrix") throw new TypeError("导入结果不是多指标表。");
  if (value.retainedColumns < 0 || value.retainedColumns > spec.measures.length) throw new RangeError("保留的指标列数超出表格范围。");
  return {
    measures: spec.measures, rows: spec.rows, weights: readWeights(value.weights, spec.measures),
    warnings: value.warnings, retainedColumns: value.retainedColumns,
  };
}

export const missingCell = /^(?:-|—|n\/a)?$/i;
export const isoDateCell = /^(?:\d{4}|[+-]\d{6})-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}\.\d{3}Z)?$/;

export function parseValue(text: string, format: ValueFormat): number | null {
  if (missingCell.test(text)) return null;
  if (format === "date" && isoDateCell.test(text)) {
    const value = Date.parse(text);
    return Number.isFinite(value) && (text.includes("T") ? new Date(value).toISOString() : new Date(value).toISOString().split("T")[0]) === text
      ? value : null;
  }
  const cleaned = text.replace(/[%$,]/g, "").trim();
  if (!cleaned) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

export const csvFormats = { number: "数值", usd: "美元", percent: "百分比", date: "日期" } as const;
export const csvRoles = { score: "计分", uncertainty: "区间", "sample-count": "样本数" } as const;
