import type { chartSurfaceTokens } from "../../chart-theme";
import { formatValue, type ChartMeasure, type MetricChartSpec } from "../../../../shared/charts/chart-spec";
import type { FigureStyle } from "../../../../shared/figure-style";

export interface MatrixViewProps {
  figureStyle?: FigureStyle;
  spec: MetricChartSpec;
  dark: boolean;
  rowColors?: readonly string[];
}

export interface ComparisonProps extends MatrixViewProps {
  rowColors: readonly string[];
  protagonistIndex: number | null;
  comparisonIndex?: number | null;
}

export const controlStyle = (tokens: ReturnType<typeof chartSurfaceTokens>) => ({
  border: `1px solid ${tokens.border}`,
  background: tokens.surface,
  color: tokens.ink,
  borderRadius: 6,
  fontSize: 12,
});

export function modelOrder(spec: MetricChartSpec, protagonist: number | null): number[] {
  const indices = spec.rows.map((_, index) => index);
  return protagonist !== null && spec.rows[protagonist]
    ? [protagonist, ...indices.filter(index => index !== protagonist)]
    : indices;
}

export function numericUnit(measure: ChartMeasure): string {
  if (measure.format !== "number") return "";
  if (measure.unit) return measure.unit;
  return measure.label.match(/[（(]\s*(tok\/s|tokens?\/s|ms|s|秒|毫秒)\s*[)）]/i)?.[1] ?? "";
}

export function nativeValue(value: number | null, measure: ChartMeasure): string {
  if (value === null) return "—";
  const unit = numericUnit(measure);
  return formatValue(value, measure.format) + (unit ? ` ${unit}` : "");
}
