import { formatCost, formatSecondaryValue, type RankedModel, type RankingDataset } from "../model-ranking";
import type { taskMeasures } from "../_leaderboards/ranking-filters-data";

interface QuoteProps {
  model: RankedModel;
  dataset: RankingDataset;
  measures: ReturnType<typeof taskMeasures>;
}

/** Snapshot prices explain budget matches without replacing missing measurements in the project. */
export function TaskQuote({ model, dataset, measures }: QuoteProps) {
  if (measures.costSource === "snapshot" && measures.cost !== null) {
    return <span data-testid="task-snapshot-quote" title={`原榜未填价格。预算筛选使用 AA 快照每任务 ${measures.cost} 美元。`}>
      {formatCost(measures.cost)} <small>AA 2026-11 快照价</small>
    </span>;
  }
  return <>{formatSecondaryValue(model.cost, dataset.costLabel)}</>;
}
