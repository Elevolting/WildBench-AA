import { compareMetric, type RankedModel, type RankingDataset } from "./model-ranking";
import { hasMeasurementEdit } from "../../shared/score-measurement";

export type PublicationScope = "visible" | "all";

export function publicationRows<T extends RankedModel>(
  rows: readonly T[], dataset: RankingDataset, scope: PublicationScope, selection: string,
): T[] {
  const eligible = rows.filter(row => (scope === "all" || !row.hidden) && (selection !== "featured" || row.featured));
  if (dataset.displayOrder !== "manual") {
    eligible.sort((left, right) => compareMetric(left.score, right.score, dataset.sortDirection ?? "desc"));
  }
  const count = Number(selection);
  return Number.isSafeInteger(count) && count > 0 ? eligible.slice(0, count) : eligible;
}

export function publicationOrderLabel(dataset: RankingDataset): string {
  if (dataset.displayOrder === "manual") return "手动顺序";
  return dataset.sortDirection === "asc" ? "数值从低到高" : "得分从高到低";
}

export function metricDirectionCaption(dataset: RankingDataset): string {
  if (dataset.sortDirection !== "asc") return "分数越高越好";
  return /分钟|耗时|延迟|latency|time per task/i.test(dataset.metric) ? "每任务耗时越短越好" : "数值越低越好";
}

export function publicationSource(dataset: RankingDataset, rows: readonly RankedModel[]): string {
  return rows.some(hasMeasurementEdit) ? `${dataset.source} · 基于原始数据修改` : dataset.source;
}
