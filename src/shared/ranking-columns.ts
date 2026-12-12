import type { SortDirection } from "./ranking";
import { quoteMeasure } from "./ranking-measures";

const columnPatterns = {
  name: /^(模型|模型名|模型名称|名称|model|modelname|name)$/,
  provider: /^(厂商|提供商|公司|provider|creator|lab|vendor)$/,
  score: /^(分数|得分|评分|指数|score|index|rating)$/,
  cost: /^(?:每任务)?(?:成本|价格|费用|cost|price|usd)(?:[(（][^)）]+[)）])?$/,
  publicApi: /^(api|公开api|publicapi|public_api|api状态)$/,
  featured: /^(精选|推荐|featured)$/,
  ci: /^(置信区间半宽|ci半宽|cihalfwidth)$/,
  votes: /^(票数|votes)$/,
  endpoint: /^(端点|endpoint)$/,
  serviceTier: /^(服务档位|servicetier|service_tier)$/,
  taskMinutes: /^(每任务耗时[（(]分钟[）)]|taskminutes|task_minutes)$/,
};

export type PasteColumn = keyof typeof columnPatterns;
export type ColumnMap = Record<PasteColumn, number>;

const pasteColumns = Object.keys(columnPatterns) as PasteColumn[];
export const positionalColumns: ColumnMap = {
  name: 0, provider: 1, score: 2, cost: 3, publicApi: 4, featured: 5,
  endpoint: -1, serviceTier: -1, taskMinutes: -1, ci: -1, votes: -1,
};

export function normalizeColumnLabel(label: string): string {
  return label.toLowerCase().replace(/\s+/g, "");
}

export function isGenericCostLabel(label: string): boolean {
  return /^(成本|价格|费用|cost|price)$/i.test(label.trim());
}

export function namedColumn(label: string): PasteColumn | undefined {
  const normalized = normalizeColumnLabel(label);
  const known = pasteColumns.find(field => columnPatterns[field].test(normalized));
  if (known) return known;
  const quote = quoteMeasure(label);
  if (quote?.denominator && (!/[（(]/.test(label) || /成本|价格|单价|报价|费用|\b(?:cost|price)\b/i.test(label))) return "cost";
  return undefined;
}

export function explicitMetricColumn(label: string): { field: "score" | "cost"; label: string; direction?: SortDirection } | null {
  const match = /^(分数|成本)(?:（数值越(低|高)越好）)?：([\s\S]+)$/.exec(label);
  if (!match || !match[3].trim() || (match[1] === "成本" && match[2])) return null;
  return {
    field: match[1] === "分数" ? "score" : "cost",
    label: match[3],
    ...(match[2] ? { direction: match[2] === "低" ? "asc" : "desc" } : {}),
  };
}

export function exportedRankingMetrics(metric: string, costLabel: string, direction: SortDirection): [string, string] {
  const costRole = namedColumn(costLabel);
  // The bare legacy heading was reserved for the old per-task default.
  const qualifyCost = costLabel === "成本(USD)" || costRole !== "cost" ||
    normalizeColumnLabel(metric) === normalizeColumnLabel(costLabel);
  return [`分数（数值越${direction === "asc" ? "低" : "高"}越好）：${metric}`, qualifyCost ? `成本：${costLabel}` : costLabel];
}
