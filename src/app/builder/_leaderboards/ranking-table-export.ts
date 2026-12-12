import { csvCell } from "../../../shared/delimited-table";
import type { RankedModel, RankingDataset } from "../../../shared/ranking";
import { exportedRankingMetrics } from "../../../shared/ranking-columns";
import { defaultTaskCostLabel } from "../../../shared/ranking-measures";

export const serviceColumns = [
  ["publicApi", "公开API"], ["endpoint", "端点"], ["serviceTier", "服务档位"], ["taskMinutes", "每任务耗时（分钟）"],
] as const;
export const featuredColumn = ["featured", "精选"] as const;
const optionalColumns = [featuredColumn, ["ci", "置信区间半宽"], ["votes", "票数"]] as const;

export function rankingHeaders(dataset: RankingDataset) {
  const metrics = exportedRankingMetrics(dataset.metric, dataset.costLabel ?? defaultTaskCostLabel, dataset.sortDirection ?? "desc");
  return ["模型", "厂商", ...metrics];
}

export function rankingCsv(dataset: RankingDataset, models: readonly RankedModel[]): string {
  const columns = [...serviceColumns, ...optionalColumns.filter(([key]) => models.some(row => row[key] !== undefined))];
  const header = [...rankingHeaders(dataset), ...columns.map(([, label]) => label)];
  const rows = models.map(row => [
    row.name, row.provider, String(row.score), String(row.cost ?? ""),
    ...columns.map(([key]) => String(row[key] ?? "")),
  ]);
  return "\uFEFF" + [header, ...rows].map(row => row.map(csvCell).join(",")).join("\r\n");
}
