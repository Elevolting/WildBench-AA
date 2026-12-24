import type { ReactNode } from "react";
import { chartTheme } from "./chart-theme";
import { paints, paintValue, type FigureStyle } from "../../shared/figure-style";
import { figureDark, figureInk } from "./figure-paint";
import type { GenerationEndpoints } from "./generation-arrow";
import type { ChartWatermarkOptions } from "./chart-sub-bar";
import { chartLabelsForObservations, type ChartLabel } from "./_leaderboards/ranking-chart-labels";
import { formatModelLabel, splitModelLabel } from "../../shared/catalog/model-label";
import { signedScoreAxis, type RankedModel, type SortDirection } from "./model-ranking";

export type ColumnModel = RankedModel & { color?: string; faded?: boolean; scoreNote?: string; sourceObservation?: number; galleryLabel?: string; galleryEditLabel?: string; galleryTargetKey?: string; galleryRosterLabel?: ChartLabel };
export interface ColumnAxis { maximum: number; ticks: number[] }

interface ScoreChartStyleOptions extends ChartWatermarkOptions {
  figureStyle?: FigureStyle;
  localOverrides?: boolean;
  orientation?: "vertical" | "horizontal";
  labelPosition?: "auto" | "top" | "inside";
  barRadius?: number;
  dark?: boolean;
  showGrid?: boolean;
  referenceLine?: { value: number; label: string } | null;
  highlightIds?: readonly string[];
  generationArrow?: GenerationEndpoints;
}

export interface ScoreChartProps {
  sample?: boolean;
  models: ColumnModel[];
  metric: string;
  costLabel?: string;
  selectedProvider: string | null;
  sortDirection?: SortDirection;
  plotId: string;
  formatLabel: (value: number) => string;
  valueAxis?: ColumnAxis;
  layout?: "category";
  customColors?: Record<string, string>;
  styleOptions?: ScoreChartStyleOptions;
  legend?: ReactNode;
  onMoveModel?: (from: string, to: string) => void;
  onActivateModel?: (id: string, trigger: Element, painted: string) => void;
}

function scoreDomain(scores: readonly number[], reference: number | undefined, valueAxis: ColumnAxis | undefined) {
  const low = scores.length ? Math.min(...scores, reference ?? Infinity) : 0;
  const high = scores.length ? Math.max(...scores, reference ?? -Infinity) : 1;
  if (!valueAxis && low > 200 && high > 0 && low / high > 0.7) {
    const spread = Math.max(10, high - low);
    return {
      lower: Math.max(0, Math.floor((low - spread * 0.45) / 50) * 50),
      upper: Math.ceil((high + spread * 0.22) / 25) * 25,
      ticks: undefined,
    };
  }
  const axis = signedScoreAxis(Math.min(0, low) * 1.12, high * 1.12, valueAxis);
  return { lower: axis.minimum, upper: axis.maximum, ticks: axis.ticks };
}

/** Both orientations share the exact visible values, highlighting, axis and label scope. */
export function scoreChartData({ models, styleOptions, formatLabel, valueAxis, selectedProvider }: ScoreChartProps) {
  const configuredArrow = styleOptions?.generationArrow;
  const arrow = configuredArrow && models.some(({ rowId }) => rowId === configuredArrow.from) &&
    models.some(({ rowId }) => rowId === configuredArrow.to) ? configuredArrow : undefined;
  const paint = styleOptions?.figureStyle;
  const textPaint = paints(paint, "background") || paints(paint, "text");
  const outlinePaint = paints(paint, "background") || paints(paint, "palette") || Boolean(paint?.rowColors?.length);
  const size = paintValue(paint, "fontSize");
  const weight = paintValue(paint, "fontWeight");
  const barWidth = paintValue(paint, "barWidth");
  const spacing = paintValue(paint, "spacing");
  const grid = paintValue(paint, "grid");
  const radius = paintValue(paint, "radius");
  const labelFit = size !== undefined || barWidth !== undefined || paints(paint, "labelPosition");
  const isDark = figureDark(paint, Boolean(styleOptions?.dark));
  const labelPosition = paintValue(paint, "labelPosition") ?? styleOptions?.labelPosition;
  const showGrid = styleOptions?.showGrid !== false;
  const barRadius = radius ?? styleOptions?.barRadius ?? 4;
  const refLine = styleOptions?.referenceLine ?? null;
  const highlightSet = new Set(styleOptions?.highlightIds ?? []);
  const hasHighlight = highlightSet.size > 0;
  const inkColor = paint && textPaint ? figureInk(paint, paint.text) : isDark ? "#f8fafc" : chartTheme.ink;
  const mutedColor = textPaint ? inkColor : isDark ? "#94a3b8" : chartTheme.tick.fill;
  const gridColor = grid ? grid : isDark ? "rgba(148, 163, 184, 0.16)" : chartTheme.grid;

  // Use the chart-only label while continuing to bind brands, source,
  // tooltips' measures, and all interactions to the original model row.
  const chartLabels = chartLabelsForObservations(models.map(model => model.visualLabel
    ? { ...model, name: formatModelLabel(model.visualLabel, splitModelLabel(model.name).effort) }
    : model)).map((item, index) => {
      const label = models[index].galleryLabel;
      if (!label) return models[index].galleryRosterLabel ?? item;
      const detail = models[index].sourceObservation === undefined ? "" : "原点 " + models[index].sourceObservation;
      const full = detail ? label + " · " + detail : label;
      return { name: label, detail, effort: "", full, compact: full };
    });
  const scores = models.map((model) => model.score);
  const values = models.map(model => formatLabel(model.score) + (model.scoreNote ?? ""));
  const longestLabel = Math.max(0, ...values.map(text => text.length));
  function appearance(model: ColumnModel, color: string) {
    const focused = !hasHighlight || highlightSet.has(model.rowId ?? "");
    const dimmed = !!(model.faded || (selectedProvider && selectedProvider !== model.provider));
    return { dimmed, focused, fill: focused ? color : isDark ? "#475569" : "#cbd5e1" };
  }
  return {
    ...scoreDomain(scores, refLine?.value, valueAxis), arrow, paint, outlinePaint, size, weight, barWidth, spacing,
    grid, radius, labelFit, isDark, labelPosition, showGrid, barRadius, refLine, hasHighlight, inkColor, mutedColor,
    gridColor, chartLabels, scores, values, longestLabel, appearance,
  };
}
