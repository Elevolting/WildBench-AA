import { participantLabelScope } from "../../../shared/participant-display";
import { useMemo } from "react";
import { resolveModelColor } from "../color-palette";
import type { StoredLeaderboard } from "../leaderboard-store";
import { useModelColors } from "../model-colors";
import { scoreScale, serializeRankingProject } from "../model-ranking";
import { rankingColorSource, rankingProviderColors } from "../_leaderboards/ranking-artwork";
import { useRankingFile } from "../_leaderboards/ranking-project-file";
import { changeRankingQuery, currentTab, type BrowserTab } from "../ranking-browser-state";
import { rankingChartData } from "../_leaderboards/ranking-chart-data";
import { useRankingComparison } from "../_leaderboards/ranking-comparison";
import { overviewChartOptions, overviewData } from "./ranking-overview-data";
import { snapshotId, snapshotKeys } from "../_leaderboards/ranking-snapshot";

export function useOverviewPublication(
  localBoard: StoredLeaderboard, snapshot: StoredLeaderboard | undefined, query: URLSearchParams,
) {
  const activeTab = currentTab(query);
  const options = overviewChartOptions(query);
  const shared = snapshot?.dataset;
  const activeBoard = snapshot ?? localBoard;
  const dataset = activeBoard.dataset;
  const { customColors, artwork } = activeBoard;
  const exportFile = useRankingFile();
  const colorSource = useModelColors();
  const modelColorsError = colorSource.error;

  const sortDirection = dataset.sortDirection ?? "desc";
  const shareable = useMemo(() => Object.keys(customColors).length ? undefined : snapshotId(dataset),
    [customColors, dataset]);
  const pickPrefix = shared ? `snapshot-${activeBoard.id}` : activeBoard.id;
  const identities = useMemo(() => shared ? snapshotKeys(shared.models) : [], [shared]);
  const coloredRows = useMemo(() => participantLabelScope(dataset.models).map((model, index) => ({
    ...model, sourceIndex: index,
    selectionKey: shared ? identities[index] : model.rowId ?? `legacy-${index}`,
    color: model.customColor ?? resolveModelColor(
      { ...model, ...rankingColorSource(model, artwork, colorSource.colors, customColors[model.provider]) },
      index, "provider", {}, customColors, [], false,
    ),
  })), [dataset.models, shared, identities, colorSource, customColors, artwork]);
  const publication = useMemo(() => overviewData(dataset, coloredRows, query), [dataset, coloredRows, query]);
  const { sorted, activeTableSort, costed } = publication;
  const comparison = useRankingComparison(sorted.map(row => row.selectionKey), pickPrefix, query);
  const chart = rankingChartData({
    view: activeTab, models: sorted, comparison, costed, scale: options.xScaleMode,
    costLabel: dataset.costLabel ?? "每任务成本（USD）",
  });

  function setActiveTab(tab: BrowserTab) {
    changeRankingQuery({ tab: tab === "index" ? "" : tab });
  }

  function openComparison() {
    setActiveTab("compare");
    const tab = document.getElementById("tab-compare");
    tab?.focus({ preventScroll: true });
    tab?.scrollIntoView({ block: "center" });
  }

  function toggleSort(column: "score" | "cost") {
    const direction = activeTableSort === `${column}-asc` ? "desc" : activeTableSort === `${column}-desc` || column === "cost" ? "asc" : "desc";
    changeRankingQuery({ order: `${column}-${direction}` });
  }

  return {
    ...publication, ...options, activeBoard, activeTab, dataset, shared, query, sortDirection, customColors, shareable,
    providerColors: rankingProviderColors(artwork, customColors), serializeFile: shared ? serializeRankingProject : exportFile,
    modelColorsError, coloredRows, comparison, chart, toggleSort, openComparison, setActiveTab,
    labelMode: options.labelPreference ?? (costed.length <= 12 ? "all" as const : "frontier" as const),
    scorePosition: scoreScale(sorted.map(model => model.score)),
    blank: dataset.models.length === 0,
  };
}

export type OverviewPublication = ReturnType<typeof useOverviewPublication>;
