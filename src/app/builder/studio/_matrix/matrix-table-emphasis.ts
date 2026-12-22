import { isScoreMeasure, type ChartMeasure, type MetricChartSpec } from "../../../../shared/charts/chart-spec";
import {
  figureColumnVisualOrder, figureVisibleColumnIndices, nativeMatrixFigureColumnKey, type FigureFrame,
} from "../../../../shared/figure-frame";
import type { MatrixPresentation } from "../../../../shared/matrix-presentation";
import { normalizeColumn } from "../../../../shared/matrix-scoring";
import { columnLeaders } from "../../markdown-export";

type CellStyle = MatrixPresentation["cellStyle"];

export function matrixTableColumns(measures: readonly ChartMeasure[], ids?: readonly string[], frame?: FigureFrame) {
  const keys = measures.map((measure, index) => nativeMatrixFigureColumnKey(ids?.[index], measure));
  const byKey = new Map(frame?.rankColumns?.map(item => [item.key, item]));
  const options = keys.map(key => key ? byKey.get(key) : undefined);
  const included = new Set(figureVisibleColumnIndices(options));
  const visible = figureColumnVisualOrder(keys, frame?.rankOrder).filter(index => included.has(index));
  return { keys, options, visible };
}

/** Relative cues belong only to evaluation scores, including scores with a
 * zero aggregate weight. Metadata can still have authored color and format. */
export function matrixTableCellCues(spec: MetricChartSpec, style: CellStyle) {
  return spec.measures.map((measure, index) => spec.kind === "cumulative" || !isScoreMeasure(measure) ? undefined : ({
    leaders: style === "heatmap" ? undefined : columnLeaders(spec.rows, index, measure.better),
    normalized: style === "academic" ? undefined : normalizeColumn(spec.rows, index, measure.better),
  }));
}

export function matrixTableLegend(style: CellStyle, visibleMeasures: readonly ChartMeasure[], sourceKind?: MetricChartSpec["kind"]): string {
  if (sourceKind === "cumulative") return "经验累计分布原值 · 不标优劣 · 缺测不计分母";
  if (!visibleMeasures.length) return "数值表 · 模型排榜工作台";
  if (!visibleMeasures.some(isScoreMeasure)) return "统计列不标优劣 · 模型排榜工作台";
  const cue = style === "heatmap" ? "计分列内热力色阶（越深越优）"
    : style === "bars" ? "计分列内归一化数据条（按模型配色）"
    : "计分列粗体高亮为最优，下划线为次优";
  return cue + (visibleMeasures.every(isScoreMeasure) ? "" : " · 统计列不标优劣") + " · 模型排榜工作台";
}
