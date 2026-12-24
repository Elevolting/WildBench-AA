import { compareMetric, competitionRanks, knownCostModels, type RankedModel, type RankingDataset } from "../../../shared/ranking";
import { RANKING_MODEL_LIMIT } from "../../../shared/ranking-limits";
import { displayedSecondary, invalidLimits, rankingQuery, serviceLabel } from "../_leaderboards/ranking-filters-data";
import { orderPublishedRows, publicationAttribution, rankingOrder, selectRankingPublication, type PublicationScope } from "../ranking-publication";

export interface PublishedModel extends RankedModel {
  color: string;
  selectionKey: string;
  sourceIndex: number;
}

const commonCounts = [5, 12, 20];

function publicationCount(query: URLSearchParams) {
  const raw = query.get("top");
  if (!raw || raw === "all" || raw === "0" || raw === "featured") {
    return { value: raw === "featured" ? raw : "all", choices: commonCounts, error: null };
  }
  const count = Number(raw);
  if (!/^[1-9]\d*$/.test(raw) || count > RANKING_MODEL_LIMIT) {
    return { value: "invalid", choices: commonCounts, error: `Top N 应为 1 到 ${RANKING_MODEL_LIMIT} 之间的整数，请重新选择发布数量。` };
  }
  const choices = commonCounts.includes(count) ? commonCounts : [...commonCounts, count].sort((a, b) => a - b);
  return { value: raw, choices, error: null };
}

export function overviewChartOptions(query: URLSearchParams) {
  const labels = query.get("labels");
  return {
    xScaleMode: query.get("xscale") === "linear" ? "linear" : "log",
    yBaselineMode: query.get("baseline") === "zero" ? "zero" : "auto",
    labelPreference: labels === "none" || labels === "frontier" || labels === "all" ? labels : null,
    showSource: query.get("source") !== "hide",
  } as const;
}

export function overviewData(dataset: RankingDataset, rows: PublishedModel[], query: URLSearchParams) {
  const direction = dataset.sortDirection ?? "desc";
  const scope: PublicationScope = query.get("scope") === "all" ? "all" : "visible";
  const { value: chartSelection, choices: topChoices, error } = publicationCount(query);
  const selectionError = error ?? invalidLimits(query);
  const previewRows = scope === "all" ? rows : rows.filter(row => !row.hidden);
  const { match, measure } = rankingQuery(dataset, query, serviceLabel);
  const matched = previewRows.filter(match);
  const { displayModels } = selectRankingPublication(matched, dataset, scope, chartSelection);
  const explicitSort = query.get("order");
  const activeTableSort = rankingOrder(dataset, explicitSort);
  const changedOrder = activeTableSort !== rankingOrder(dataset, null);
  const sorted = selectionError ? [] : changedOrder && activeTableSort
    ? orderPublishedRows(displayModels, activeTableSort, row => displayedSecondary(row, measure(row)))
    : displayModels;
  const best = sorted.reduce<PublishedModel | undefined>((leader, row) =>
    !leader || compareMetric(row.score, leader.score, direction) < 0 ? row : leader, undefined);
  const costed = knownCostModels(sorted);
  const cheapest = costed.reduce<(typeof costed)[number] | null>(
    (lowest, row) => lowest === null || row.cost < lowest.cost ? row : lowest, null);

  return {
    scope, chartSelection, topChoices, selectionError, activeTableSort, changedOrder, previewRows, sorted, best, costed, cheapest,
    matchedCount: matched.length, featuredCount: matched.filter(row => row.featured).length,
    ranks: competitionRanks(sorted, direction), providers: [...new Set(sorted.map(model => model.provider))],
  };
}

/** A publication is a visible, ordered copy. The editable source retains all visibility flags. */
export function publicationDataset(dataset: RankingDataset, rows: readonly PublishedModel[]): RankingDataset {
  const models = rows.map(({ sourceIndex, rowId }) => {
    const source = dataset.models[sourceIndex];
    if (!source || source.rowId !== rowId) throw new RangeError("发布名单已过期，请重新选择模型。");
    const model = { ...source };
    delete model.hidden;
    return model;
  });
  return { ...dataset, ...publicationAttribution(dataset, models), studioPreview: undefined, displayOrder: "manual", models };
}
