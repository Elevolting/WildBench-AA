import { entryHeader, entryModelHeader } from "../../../shared/participant-table";
import { hasIdentityChange } from "../../../shared/score-measurement";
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
  const typed=models.some(r=>r.participant || r.originalIdentity?.participant || r.originalMeasurement?.participant);
  if (typed && models.some(r=>(r.participant || r.originalIdentity?.participant || r.originalMeasurement?.participant) &&
      (!r.participant || hasIdentityChange(r) || r.ci!==undefined || r.votes!==undefined))) {
    throw new TypeError("所选参评项含待核原身份、置信度或票数；请导出完整可编辑 JSON，未生成可能错归测量的 CSV。");
  }
  const columns = [...serviceColumns, ...optionalColumns.filter(([key]) => models.some(row => row[key] !== undefined))];
  const header = [...rankingHeaders(dataset), ...columns.map(([, label]) => label)];
  if (typed) {header[0]=entryModelHeader("ranking");header.push(entryHeader);}
  const rows = models.map(row => [
    row.name, row.provider, String(row.score), String(row.cost ?? ""),
    ...columns.map(([key]) => key === "taskMinutes" && row[key] === null ? "—" : String(row[key] ?? "")),
    ...(typed ? [JSON.stringify({rowId:row.rowId??null,participant:row.participant??null})] : []),
  ]);
  return "\uFEFF" + [header, ...rows].map(row => row.map(csvCell).join(",")).join("\r\n");
}
