import { isScoreMeasure, type ChartMeasure, type MetricChartSpec } from "./chart-spec";
import type { MatrixOverlayPair } from "../matrix-document";

const condition = /\s*[(（]\s*(?:pass@\d+|cons@\d+|(?:no|with(?:out)?) tools?|w\s*\/\s*(?:o\s*)?tools?|基础版?|增强版?|base|enhanced)\s*[)）]\s*$/i;

function comparisonGroup(measure: ChartMeasure): string {
  return (measure.comparisonGroup ?? measure.label.replace(condition, "")).trim().toLowerCase();
}

function canonicalUnit(value: string): string {
  const text=value.normalize("NFC").trim();
  switch(text.toLowerCase()) {
    case "ms": case "毫秒": return "ms";
    case "s": case "秒": return "s";
    case "min": case "分钟": return "min";
    case "token": case "tokens": case "词元": return "token";
    case "token/s": case "tokens/s": case "tok/s": return "token/s";
    default: return text;
  }
}

function unit(measure: ChartMeasure): string {
  if (measure.unit?.trim()) return canonicalUnit(measure.unit);
  if (measure.format !== "number") return measure.format;
  return canonicalUnit(measure.label.match(/[(（]\s*(k|tokens?\/s|tok\/s|ms|s|min|秒|分钟|毫秒|小时|tokens?|词元)\s*[)）]/i)?.[1] ?? "");
}

export function gainIssue(measures: readonly ChartMeasure[], pair: MatrixOverlayPair, combinationRoster = false): string | null {
  const base = measures[pair.base];
  const other = measures[pair.enhanced];
  if (!base || !other || pair.base === pair.enhanced) return "请选择两列不同的基础与增强结果。";
  // A numeric format, caption, or missing unit on both columns is not evidence that a typed row can be subtracted.
  if (combinationRoster && (!base.unit?.trim() || base.unit !== other.unit)) {
    return "组合行的两列须明确登记同一完整单位才计算差值；不从列名或数字格式推定，不换算。可在原始表格查看两列登记值。";
  }
  if (![base, other].every(item => isScoreMeasure(item) && item.better === "higher" && item.scale === "linear" && item.format !== "date") ||
    base.format !== other.format || unit(base) !== unit(other)) return "增益图需要同一单位、越高越好的两列评测分数。";
  if (comparisonGroup(base) !== comparisonGroup(other)) return "请选择同一项评测的两种设置，或在列配置中填写相同的比较指标。";
  return null;
}

export function rawStackIssue(spec: MetricChartSpec, template: MetricChartSpec | undefined,
  context?: "matrix-gallery-copy"): string | null {
  const first = spec.measures[0];
  if (!spec.measures.every(isScoreMeasure)) {
    return context === "matrix-gallery-copy"
      ? "区间上下界、样本量不能作为原始堆叠的组成项。可改选「基准小多图」复制原值列；不还原区间图或箱线图。"
      : "区间上下界、样本量不能计入总分。请切换到区间图查看原始测量。";
  }
  if (!first || spec.measures.length < 2 || first.format === "date" || spec.measures.some(m => m.format !== first.format || unit(m) !== unit(first)) ||
    spec.rows.some(row => row.values.some(value => value !== null && value < 0))) return "原始堆叠需要至少两项同单位的非负组成值。";
  const knownComponents = template?.kind === "stack" && template.measures.length === spec.measures.length &&
    template.measures.every((measure, index) => measure.label === spec.measures[index].label && measure.format === spec.measures[index].format);
  if (!knownComponents && !(first.componentOf && spec.measures.every(m => m.componentOf === first.componentOf))) {
    return "请在列配置中为各组成项填写相同的总量名称，例如回答与推理用量均属于输出 Token。";
  }
  return null;
}

/** Authoring-only check: historical works remain readable without invented
 * measurement metadata. A new or redefined composition is explicit. */
export function compositionAuthoringIssue(previous: MetricChartSpec | undefined, next: MetricChartSpec): string | null {
  if (next.kind !== "stack" && next.kind !== "share") return null;
  const first = next.measures[0];
  const key = ({ label, format, scale, unit, componentOf, role }: ChartMeasure) =>
    JSON.stringify([label, format, scale, unit, componentOf, role]);
  const sameDefinition = previous?.kind === next.kind && previous.rows.length > 0 &&
    previous.measures.length === next.measures.length && previous.measures.every((m, index)=>key(m)===key(next.measures[index]));
  if (sameDefinition) return null;
  if (!first || next.measures.some(m => !m.unit?.trim())) {
    return "请为每一项组成登记明确的单位，不从数字格式推断同量纲。";
  }
  return rawStackIssue(next, undefined);
}
