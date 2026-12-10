import type { ChartMeasure, MetricChartSpec } from "./chart-library/chart-spec";
import type { MatrixOverlayPair } from "./matrix-store";
import { isScoreMeasure } from "./weighted-ranking";

const condition = /\s*[(（]\s*(?:pass@\d+|cons@\d+|(?:no|with(?:out)?) tools?|w\s*\/\s*(?:o\s*)?tools?|基础版?|增强版?|base|enhanced)\s*[)）]\s*$/i;

function comparisonGroup(measure: ChartMeasure): string {
  return (measure.comparisonGroup ?? measure.label.replace(condition, "")).trim().toLowerCase();
}

function unit(measure: ChartMeasure): string {
  if (measure.format !== "number") return measure.format;
  return measure.label.match(/[(（]\s*(k|tokens?\/s|tok\/s|ms|s|min|秒|分钟|毫秒|小时|tokens?|词元)\s*[)）]/i)?.[1].toLowerCase() ?? "";
}

export function gainIssue(measures: readonly ChartMeasure[], pair: MatrixOverlayPair): string | null {
  const base = measures[pair.base];
  const other = measures[pair.enhanced];
  if (!base || !other || pair.base === pair.enhanced) return "请选择两列不同的基础与增强结果。";
  if (![base, other].every(item => isScoreMeasure(item) && item.better === "higher" && item.scale === "linear" && item.format !== "date") ||
    base.format !== other.format || unit(base) !== unit(other)) return "增益图需要同一单位、越高越好的两列评测分数。";
  if (comparisonGroup(base) !== comparisonGroup(other)) return "请选择同一项评测的两种设置，或在列配置中填写相同的比较指标。";
  return null;
}

export function rawStackIssue(spec: MetricChartSpec, template: MetricChartSpec | undefined): string | null {
  const first = spec.measures[0];
  if (!spec.measures.every(isScoreMeasure)) return "区间上下界、样本量不能计入总分。请切换到区间图查看原始测量。";
  if (!first || spec.measures.length < 2 || first.format === "date" || spec.measures.some(m => m.format !== first.format || unit(m) !== unit(first)) ||
    spec.rows.some(row => row.values.some(value => value !== null && value < 0))) return "原始堆叠需要至少两项同单位的非负组成值。";
  const knownComponents = template?.kind === "stack" && template.measures.length === spec.measures.length &&
    template.measures.every((measure, index) => measure.label === spec.measures[index].label && measure.format === spec.measures[index].format);
  if (!knownComponents && !(first.componentOf && spec.measures.every(m => m.componentOf === first.componentOf))) {
    return "请在列配置中为各组成项填写相同的总量名称，例如回答与推理用量均属于输出 Token。";
  }
  return null;
}
