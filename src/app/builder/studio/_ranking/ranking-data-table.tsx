import { competitionRanks, rankingViews, type RankingDataset } from "../../../../shared/ranking";
import { participantNameFor } from "../../../../shared/participant-display";
import { ChartDataDisclosure, ChartDataTable } from "../../chart-data-table";
import { metricDirectionCaption } from "../../ranking-publication";
import type { StudioPublication } from "./use-studio-publication";

export function RankingDataTable({ dataset, publication }: { dataset: RankingDataset; publication: StudioPublication }) {
  const { chartRows, sortDirection, costLabel, scoreSuffix, previewTab } = publication;
  const ranks = competitionRanks(chartRows, sortDirection);
  const frequency = new Map<number, number>();
  for (const { score } of chartRows) frequency.set(score, (frequency.get(score) ?? 0) + 1);
  const name = participantNameFor(dataset.models);
  const title = rankingViews.find(([key]) => key === previewTab)?.[1];
  return <ChartDataTable caption={`${title} · 当前图表 ${chartRows.length} 项 · ${metricDirectionCaption(dataset)}`}
    columns={["模型 / 配置", dataset.metric, "名次", "厂商", costLabel, "API", "误差范围", "票数"]}
    rows={chartRows.map(row => [
      name(row), String(row.score) + scoreSuffix, (frequency.get(row.score) === 1 ? "" : "并列第 ") + ranks.get(row.score),
      row.provider, row.cost === null ? "缺测" : String(row.cost),
      row.publicApi === null ? "未知" : row.publicApi ? "公开" : "未公开",
      row.ci === undefined ? "未提供" : "±" + row.ci, row.votes === undefined ? "未提供" : String(row.votes),
    ])} />;
}

export function RankingData({ dataset, publication }: { dataset: RankingDataset; publication: StudioPublication }) {
  return <ChartDataDisclosure id="studio-ranking-data" title={dataset.title} source={publication.source}>
    <RankingDataTable dataset={dataset} publication={publication} />
  </ChartDataDisclosure>;
}
