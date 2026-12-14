import { compareMetric, type RankedModel, type RankingDataset } from "./ranking";

export type PublicationScope = "visible" | "all";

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
