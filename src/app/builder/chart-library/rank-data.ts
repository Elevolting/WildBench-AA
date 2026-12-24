import { figureColumnVisualOrder, figureRankColumnKey, figureRankColumnOptions, figureVisibleColumnIndices,
  type FigureFrame, type FigureRankColumn } from "../../../shared/figure-frame";
import type { MetricChartSpec } from "../../../shared/charts/chart-spec";

export interface Rank {
  rank: number;
  offset: number;
  tied: number;
}

export function ranksFor(spec: Pick<MetricChartSpec, "measures" | "rows">): Map<number, Rank>[] {
  return spec.measures.map((measure, column) => {
    const scored = spec.rows.flatMap((row, index) => {
      const value = row.values[column];
      return value === null ? [] : [{ index, value }];
    }).sort((a, b) => (measure.better === "higher" ? b.value - a.value : a.value - b.value));
    const ranks = new Map<number, Rank>();
    let start = 0;
    while (start < scored.length) {
      let end = start + 1;
      while (end < scored.length && scored[end].value === scored[start].value) end += 1;
      const count = end - start;
      for (let index = start; index < end; index += 1) {
        ranks.set(scored[index].index, {
          rank: start + 1,
          offset: count === 1 ? 0 : (index - start) / (count - 1) - 0.5,
          tied: count,
        });
      }
      start = end;
    }
    return ranks;
  });
}

export function orderedBy(ranks: Map<number, Rank>, count: number): number[] {
  return Array.from({ length: count }, (_, i) => i).sort((a, b) =>
    (ranks.get(a)?.rank ?? Infinity) - (ranks.get(b)?.rank ?? Infinity),
  );
}

export function rankColumns(spec: Pick<MetricChartSpec, "measures">, formats: FigureRankColumn[] | undefined, columnOrder: readonly string[] | undefined, order: number) {
  const keys = spec.measures.map(figureRankColumnKey);
  const options = figureRankColumnOptions(keys, formats);
  const included = new Set(figureVisibleColumnIndices(options));
  const visible = figureColumnVisualOrder(keys, columnOrder).filter(index => included.has(index));
  const effectiveOrder = visible.includes(order) ? order : visible[0] ?? 0;
  return { keys, options, visible, effectiveOrder };
}

export function rankViewMode(paper: Pick<FigureFrame, "table" | "tableType" | "rankColumns" | "rankOrder" | "rankTint" | "tableDecoration" | "rowEmphasis"> | undefined) {
  return paper?.table || paper?.tableType || paper?.rankColumns?.length || paper?.rankOrder || paper?.rankTint ||
    paper?.tableDecoration || paper?.rowEmphasis ? "table" : "lines";
}
