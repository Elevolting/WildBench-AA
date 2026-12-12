import type { PublishedView, RankingFile } from "../../../shared/ranking";
import { defaultPresentation } from "../../../shared/ranking-presentation";
import { assignLegacyRowIds } from "../leaderboard-store";
import { modelBrand } from "../model-brand";
import { selectArtwork } from "../matrix-artwork";
import { rankingPublishers } from "../_leaderboards/ranking-artwork";
import { publicationDataset, type PublishedModel, type overviewChartOptions } from "./ranking-overview-data";
import type { resolveRankingPair } from "../_leaderboards/ranking-pair";

type Publication = Pick<RankingFile, "dataset" | "customColors"> & ReturnType<typeof overviewChartOptions> & {
  activeBoard: Pick<RankingFile, "artwork">;
  activeTab: PublishedView;
  sorted: readonly PublishedModel[];
  chart: { canExportImage: boolean };
  comparison: ReturnType<typeof resolveRankingPair>;
};

export function publicationView({ activeTab, chart }: Pick<Publication, "activeTab" | "chart">): PublishedView {
  return chart.canExportImage ? activeTab : "table";
}

/** Freeze membership and order once. Never include the search query or references to excluded rows. */
export function rankingPublicationFile(view: Publication): RankingFile {
  const { sorted, comparison, customColors, xScaleMode, yBaselineMode, labelPreference } = view;
  const dataset = assignLegacyRowIds(publicationDataset(view.dataset, sorted));
  const providers = new Set(dataset.models.flatMap(model => [model.provider, modelBrand(model).colorProvider]));
  const colors = Object.fromEntries(Object.entries(customColors).filter(([provider]) => providers.has(provider)));
  const publishedView = publicationView(view);
  const left = dataset.models[comparison.leftIndex]?.rowId;
  const right = dataset.models[comparison.rightIndex]?.rowId;
  const includePair = comparison.hasPicks || publishedView === "compare";
  const pair = comparison.canCompare && includePair && left && right ? { left, right } : undefined;
  const { artwork } = view.activeBoard;
  const studioPreview: RankingFile["dataset"]["studioPreview"] = publishedView === "compare" || publishedView === "cost" ? { view: publishedView } : undefined;
  return {
    publishedView, customColors: colors,
    artwork: artwork ? selectArtwork(dataset.models, artwork, rankingPublishers) : undefined,
    dataset: { ...dataset, studioPreview },
    studioPresentation: {
      ...defaultPresentation, comparison: pair, xScaleMode, yBaselineMode, labelPreference,
      footerMode: view.showSource ? "show" : "export-hide",
    },
  };
}

export function publicationQuery(project: RankingFile, boardId: string): Record<string, string> {
  if (!project.publishedView || !project.studioPresentation) return {};
  const { comparison, xScaleMode, yBaselineMode, labelPreference, footerMode } = project.studioPresentation;
  return {
    tab: project.publishedView === "index" ? "" : project.publishedView,
    source: footerMode === "show" ? "" : "hide",
    xscale: xScaleMode === "linear" ? "linear" : "",
    baseline: yBaselineMode === "zero" ? "zero" : "",
    labels: labelPreference ?? "",
    [`${boardId}-left`]: comparison?.left ?? "",
    [`${boardId}-right`]: comparison?.right ?? "",
  };
}
