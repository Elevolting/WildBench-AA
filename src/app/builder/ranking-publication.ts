import { compareMetric, type RankedModel, type RankingDataset } from "../../shared/ranking";
import { taskUnit } from "../../shared/ranking-measures";
import { hasIdentityChange, hasMeasurementEdit, manualSource, mixedSource } from "../../shared/score-measurement";
import { rankingPresets } from "./_leaderboards/ranking-snapshot";

export type PublicationScope = "visible" | "all";

export type RankingSort = "score-desc" | "score-asc" | "cost-asc" | "cost-desc";

export function rankingOrder(dataset: RankingDataset, order: string | null): RankingSort | null {
  if (order === "score-desc" || order === "score-asc" || order === "cost-asc" || order === "cost-desc") return order;
  return dataset.displayOrder === "manual" ? null : `score-${dataset.sortDirection ?? "desc"}`;
}

/** Preserve small terms lost while adding scores of very different magnitudes. */
export function meanScore(rows: readonly RankedModel[]): number {
  if (!rows.length) throw new RangeError("没有可计算均值的模型。");
  let sum = 0;
  let remainder = 0;
  for (const { score } of rows) {
    const next = sum + score;
    remainder += Math.abs(sum) >= Math.abs(score) ? sum - next + score : score - next + sum;
    sum = next;
  }
  return (sum + remainder) / rows.length;
}

/** Scope and metric priority determine membership. A table sort only reorders that selection. */
export function selectRankingPublication<T extends RankedModel>(
  rows: readonly T[], dataset: Pick<RankingDataset, "sortDirection" | "displayOrder">, scope: PublicationScope, selection: string,
): { orderedRows: T[]; displayModels: T[] } {
  const orderedRows = rows.filter(row => scope === "all" || !row.hidden);
  if (dataset.displayOrder !== "manual") {
    orderedRows.sort((a, b) => compareMetric(a.score, b.score, dataset.sortDirection ?? "desc"));
  }
  const count = Number(selection);
  const displayModels = selection === "featured" ? orderedRows.filter(row => row.featured) :
    Number.isSafeInteger(count) && count > 0 ? orderedRows.slice(0, count) : orderedRows;
  return { orderedRows, displayModels };
}

export function orderPublishedRows<T extends RankedModel>(
  rows: readonly T[], order: RankingSort, secondary: (row: T) => number | null,
): T[] {
  const direction = order.endsWith("-asc") ? "asc" : "desc";
  if (order.startsWith("score-")) return [...rows].sort((a, b) => compareMetric(a.score, b.score, direction));
  return rows.map(row => ({ row, value: secondary(row) })).sort((a, b) => {
    if (a.value === null) return b.value === null ? 0 : 1;
    if (b.value === null) return -1;
    return compareMetric(a.value, b.value, direction);
  }).map(({ row }) => row);
}

export function publicationOrderLabel(dataset: RankingDataset): string {
  if (dataset.displayOrder === "manual") return "手动顺序";
  return dataset.sortDirection === "asc" ? "数值从低到高" : "得分从高到低";
}

export function metricDirectionCaption(dataset: RankingDataset): string {
  if (dataset.sortDirection !== "asc") return "分数越高越好";
  const unit = taskUnit(dataset.metric);
  if (unit === "USD") return "每任务成本越低越好";
  if (unit) return "每任务耗时越短越好";
  if (/延迟|latency|TTFT/i.test(dataset.metric)) return "延迟越低越好";
  if (/耗时|用时|时间|time per task/i.test(dataset.metric)) return "耗时越短越好";
  return "数值越低越好";
}

export function publicationOrderCaption(dataset: RankingDataset, order: RankingSort | null): string {
  if (order === null) return "按手动顺序展示";
  if (order === `score-${dataset.sortDirection ?? "desc"}`) return "";
  const field = order.startsWith("cost-") ? dataset.costLabel ?? "每任务成本（USD）" : dataset.metric;
  return `按${field}${order.endsWith("-asc") ? "升序" : "降序"}展示`;
}

function isManual(row: RankedModel): boolean {
  return row.originalMeasurement?.source === manualSource && row.originalMeasurement.sourceUrl === "#";
}

/** Narrow a generated attribution only when every selected row can prove the same origin. */
export function publicationAttribution(dataset: RankingDataset, rows: readonly RankedModel[]) {
  const first = rows[0]?.originalMeasurement;
  const mixed = dataset.source === mixedSource && dataset.sourceUrl === "#";
  const manualSelection = first?.source === manualSource && rankingPresets.some(preset =>
    preset.source === dataset.source && preset.sourceUrl === dataset.sourceUrl);
  if (first && (mixed || manualSelection) && rows.every(row =>
    row.originalMeasurement?.source === first.source && row.originalMeasurement.sourceUrl === first.sourceUrl)) {
    return { source: first.source, sourceUrl: first.sourceUrl };
  }
  return { source: dataset.source, sourceUrl: dataset.sourceUrl };
}

export function publicationSource(dataset: RankingDataset, rows: readonly RankedModel[]): string {
  const { source } = publicationAttribution(dataset, rows);
  return [
    source,
    rows.some(isManual) && !rows.every(isManual) && "含手动录入",
    rows.some(hasIdentityChange) && "模型或服务配置已变更",
    rows.some(hasMeasurementEdit) && "基于原始数据修改",
  ].filter(Boolean).join(" · ");
}
