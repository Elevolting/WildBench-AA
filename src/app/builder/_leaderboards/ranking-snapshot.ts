import type { RankedModel, RankingDataset } from "../../../shared/ranking";
import defaultExample from "../example.json";
import { LEADERBOARD_PRESETS } from "../leaderboard-presets";
import type { RankingPair } from "./ranking-pair";

export const rankingPresets = [defaultExample, ...LEADERBOARD_PRESETS.map(item => item.dataset)];

export function builtinSnapshot(id: string, example: RankingDataset): RankingDataset | undefined {
  return id === "default" ? example : LEADERBOARD_PRESETS.find(preset => preset.id === id)?.dataset;
}

function sameRanking(a: RankingDataset, b: RankingDataset): boolean {
  if (a.title !== b.title || a.source !== b.source || a.sourceUrl !== b.sourceUrl || a.metric !== b.metric ||
      a.costLabel !== b.costLabel || a.displayOrder !== b.displayOrder || (a.sortDirection ?? "desc") !== (b.sortDirection ?? "desc") ||
      a.models.length !== b.models.length || JSON.stringify(a.studioSubtitle) !== JSON.stringify(b.studioSubtitle)) return false;
  return a.models.every((row: RankedModel, i) => {
    const ref: RankedModel = b.models[i];
    return row.name === ref.name && row.provider === ref.provider && row.score === ref.score && row.cost === ref.cost &&
      row.publicApi === ref.publicApi && row.ci === ref.ci && row.votes === ref.votes && row.featured === ref.featured &&
      !row.hidden && row.customColor === ref.customColor && row.endpoint === ref.endpoint &&
      row.serviceTier === ref.serviceTier && row.taskMinutes === ref.taskMinutes &&
      JSON.stringify(row.originalIdentity) === JSON.stringify(ref.originalIdentity) &&
      JSON.stringify(row.originalMeasurement) === JSON.stringify(ref.originalMeasurement);
  });
}

export function snapshotId(dataset: RankingDataset, example: RankingDataset): string | undefined {
  if (sameRanking(dataset, example)) return "default";
  return LEADERBOARD_PRESETS.find(preset => sameRanking(dataset, preset.dataset))?.id;
}

/** Only publish identifiers belonging to the selected built-in dataset. */
export function rankingShareLink(location: string, snapshot: string, pair: RankingPair, rowKeys: readonly string[]): string {
  const url = new URL(location);
  const params = new URLSearchParams();
  for (const name of ["q", "budget", "minutes", "vendor", "api", "tier", "top", "scope", "source", "tab", "order", "xscale", "baseline", "labels"]) {
    const value = url.searchParams.get(name);
    if (value) params.set(name, value);
  }
  params.set("snapshot", snapshot);
  for (const side of ["left", "right"] as const) {
    const key = pair[side];
    if (!key) continue;
    const index = rowKeys.indexOf(key);
    if (index < 0) throw new RangeError("已选的对比项已从榜单移除，请重新选择后再分享。");
    params.set(`snapshot-${snapshot}-${side}`, `snapshot-${index}`);
  }
  url.hash = "";
  url.search = params.toString();
  return url.href;
}
