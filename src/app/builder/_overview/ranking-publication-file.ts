import { participantNameFor } from "../../../shared/participant-display";
import { competitionRanks } from "../../../shared/ranking";
import { defaultTaskCostLabel } from "../../../shared/ranking-measures";
import { hasParticipantBinding } from "../../../shared/score-measurement";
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
  if (dataset.models.some(hasParticipantBinding)) {
    throw new TypeError("当前发布范围含参评配置或其历史绑定，旧发布 JSON 无法安全剥离私有端点和配置。请使用明确的本地完整备份，不要公开分享完整文件。");
  }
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

/** A local, read-only publication projection. Do not use it for editing, restoring,
 * server publication, or importing a verified evaluation. The public format has no
 * private configuration or original measurement slots; references are opt-in elsewhere. */
export function publicCombinationRankingFile(view: Publication) {
  const {sorted, dataset, comparison} = view;
  const selected = publicationDataset(dataset, sorted).models;
  if (!selected.some(hasParticipantBinding)) throw new TypeError("当前名单没有参评配置，请使用普通发布文件。");
  const displayName = participantNameFor(dataset.models);
  const ids = sorted.map(row => "p" + (row.sourceIndex + 1));
  if(new Set(ids).size !== ids.length) throw new TypeError("发布名单有重复记录，请重新选择。");
  const direction = dataset.sortDirection ?? "desc", ranks = competitionRanks(selected,direction);
  const rows = selected.map((row, index) => ({
    id: ids[index], name: row.name, label: row.participant ? displayName(row) : row.name,
    provider: row.provider,
    composition: row.participant ? {mode:row.participant.mode,displayName:row.participant.displayName,
      members:row.participant.members.map(m=>({kind:m.kind,name:m.name,role:m.role,version:m.version,
        effort:m.effort,serviceTier:m.serviceTier}))} : null,
    historicalBindingWithheld: !row.participant && hasParticipantBinding(row),
    score:row.score, cost:row.cost, rank:ranks.get(row.score),
  }));
  const left=ids[comparison.leftIndex],right=ids[comparison.rightIndex];
  const pk=comparison.canCompare&&(comparison.hasPicks||publicationView(view)==="compare")&&left&&right&&left!==right ? {left,right}:null;
  return {type:"wildbench-public-ranking" as const,version:1 as const,readOnly:true as const,
    title:dataset.title,metric:{label:dataset.metric,better:direction==="asc"?"lower":"higher"},
    secondaryMetric:{label:dataset.costLabel??defaultTaskCostLabel},
    valueStatus:"作者登记值；未独立核验" as const,rows,pk,citations:[]};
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
