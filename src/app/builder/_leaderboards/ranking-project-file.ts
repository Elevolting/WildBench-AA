import { readDocumentJson } from "../../../shared/document-json";
import { inspectLeaderboardArchive, type LeaderboardArchive } from "../leaderboard-store";
import { readRankingFileFields, serializeRankingProject, type RankingFile } from "../../../shared/ranking";
import { checkArtworkImages, collectMatrixArtwork, selectArtwork } from "../matrix-artwork";
import { rankingPublishers } from "./ranking-artwork";
import { modelColorOverride, useModelColors } from "../model-colors";

export function readRankingFile(text: string): LeaderboardArchive | RankingFile {
  const record = readDocumentJson(text);
  if (!record || typeof record !== "object" || Array.isArray(record)) throw new TypeError("文件应包含一张榜单或榜单库原件。");
  if ("boards" in record && !("models" in record)) {
    const archive = inspectLeaderboardArchive(record, "");
    if (!archive.boards.length) throw new TypeError(`原件中没有可读取的榜单。${archive.issues[0]}`);
    return archive;
  }
  return readRankingFileFields(record);
}

export async function prepareRankingImport({ artwork, ...project }: RankingFile): Promise<RankingFile> {
  if (!artwork) return project;
  const selected = selectArtwork(project.dataset.models, artwork, rankingPublishers);
  if (!selected.entries.length) return project;
  await checkArtworkImages(selected);
  return { ...project, artwork: selected };
}

export function useRankingFile() {
  const { colors } = useModelColors();
  return (project: RankingFile): string => {
    const artwork = collectMatrixArtwork(project.dataset.models, project.artwork,
      model => model.name ? modelColorOverride(model, colors) : undefined, rankingPublishers);
    return serializeRankingProject({ ...project, artwork });
  };
}
