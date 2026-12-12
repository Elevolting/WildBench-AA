import type { CostedModel, RankedModel, StudioPreviewView } from "../../../shared/ranking";
import { quoteMeasure } from "../../../shared/ranking-measures";

type Scale = "linear" | "log";

export interface CostPlot {
  scale: Scale;
  rows: CostedModel[];
  hiddenZeroCount: number;
  knownCount: number;
  total: number;
}

export interface BudgetData {
  measure: ReturnType<typeof quoteMeasure>;
  priced: CostedModel[];
  missing: number;
}

interface ChartInput {
  view: StudioPreviewView | "table";
  models: readonly RankedModel[];
  costed: CostedModel[];
  scale: Scale;
  costLabel: string;
  comparison: { leftIndex: number; rightIndex: number; canCompare: boolean };
  gapAnchorId?: string;
  multi?: { sourceRows: RankedModel[] };
}

/** A publication can contain more records than the current plot. Keep both scopes explicit. */
export function rankingChartData({ view, models, costed, scale, costLabel, comparison, multi, gapAnchorId }: ChartInput) {
  const points = scale === "linear" ? costed : costed.filter(model => model.cost > 0);
  const plot: CostPlot = {
    rows: points, scale, hiddenZeroCount: costed.length - points.length,
    knownCount: costed.length, total: models.length,
  };
  const budget: BudgetData = { measure: quoteMeasure(costLabel), priced: costed, missing: models.length - costed.length };

  function contributingRows(): readonly RankedModel[] {
    if (view === "cost" || view === "quadrant") return plot.rows;
    if (view === "budget") return budget.measure ? budget.priced : [];
    if (view === "gap" && gapAnchorId && !models.some(row => row.rowId === gapAnchorId)) return [];
    if (view === "compare") {
      if (!comparison.canCompare) return [];
      return [models[comparison.leftIndex], models[comparison.rightIndex]];
    }
    if (view === "multi") {
      if (!multi) throw new TypeError("缺少多模型对比的选择名单。");
      return multi.sourceRows;
    }
    return models;
  }

  const rows = contributingRows();
  return { plot, budget, rows, canExportImage: rows.length > 0 };
}

export function costPlotCount(plot: CostPlot) {
  return `已知 ${plot.knownCount} 项 · 入图 ${plot.rows.length} 项`;
}
