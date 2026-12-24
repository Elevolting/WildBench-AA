import { hasParticipantBinding } from "../../../shared/score-measurement";
import type { RankedModel, RankingDataset } from "../../../shared/ranking";
import { historicalExample } from "../../../shared/catalog/ranking-snapshot-data";
import { LEADERBOARD_PRESETS } from "../../../shared/catalog/leaderboard-presets";
import type { RankingPair } from "./ranking-pair";

export const rankingPresets = [historicalExample, ...LEADERBOARD_PRESETS.map(item => item.dataset)];

export function builtinSnapshot(id: string): RankingDataset | undefined {
  return id === "default" ? historicalExample : LEADERBOARD_PRESETS.find(preset => preset.id === id)?.dataset;
}

function sameRanking(a: RankingDataset, b: RankingDataset): boolean {
  if (a.title !== b.title || a.source !== b.source || a.sourceUrl !== b.sourceUrl || a.metric !== b.metric ||
      a.costLabel !== b.costLabel || a.displayOrder !== b.displayOrder || (a.sortDirection ?? "desc") !== (b.sortDirection ?? "desc") ||
      a.models.length !== b.models.length || JSON.stringify(a.studioSubtitle) !== JSON.stringify(b.studioSubtitle)) return false;
  return a.models.every((row: RankedModel, i) => {
    const ref: RankedModel = b.models[i];
    return row.name === ref.name && row.provider === ref.provider && row.score === ref.score && row.cost === ref.cost &&
      row.publicApi === ref.publicApi && row.ci === ref.ci && row.votes === ref.votes && row.featured === ref.featured &&
      !row.hidden && row.customColor === ref.customColor && row.visualLabel === ref.visualLabel && row.endpoint === ref.endpoint &&
      row.serviceTier === ref.serviceTier && row.taskMinutes === ref.taskMinutes &&
      JSON.stringify(row.originalIdentity) === JSON.stringify(ref.originalIdentity) &&
      JSON.stringify(row.originalMeasurement) === JSON.stringify(ref.originalMeasurement);
  });
}

export function snapshotId(dataset: RankingDataset): string | undefined {
  if (dataset.models.some(hasParticipantBinding)) return undefined;
  if (sameRanking(dataset, historicalExample)) return "default";
  return LEADERBOARD_PRESETS.find(preset => sameRanking(dataset, preset.dataset))?.id;
}

// A position in a snapshot is not a model identity. Ambiguous rows remain locally selectable
// but cannot become share targets. Old positional links therefore fail closed.
export function snapshotKeys(models: readonly RankedModel[]) {
  const keys = models.map(row => "model:" + JSON.stringify([row.provider, row.name, row.endpoint ?? "", row.serviceTier ?? ""]));
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const key of keys) {
    if (seen.has(key)) duplicates.add(key);
    seen.add(key);
  }
  return keys.map((key, i) => duplicates.has(key) ? "ambiguous:" + i : key);
}

/** Only publish identifiers belonging to the selected built-in dataset. */
export function rankingShareLink(location: string, snapshot: string, pair: RankingPair, rowKeys: readonly string[], models?: readonly RankedModel[]): string {
  if (models?.some(hasParticipantBinding)) throw new RangeError("内置分享链接不能保留参评配置。请导出完整可编辑 JSON。");
  const url = new URL(location);
  const params = new URLSearchParams();
  for (const name of ["q", "budget", "minutes", "vendor", "api", "tier", "top", "scope", "source", "tab", "order", "xscale", "baseline", "labels"]) {
    const value = url.searchParams.get(name);
    if (value) params.set(name, value);
  }
  params.set("snapshot", snapshot);
  const identities = models && snapshotKeys(models);
  for (const side of ["left", "right"] as const) {
    const key = pair[side];
    if (!key) continue;
    const index = rowKeys.indexOf(key);
    if (index < 0) throw new RangeError("已选的对比项已从榜单移除，请重新选择后再分享。");
    const identity = identities?.[index];
    if (identities && !identity?.startsWith("model:")) throw new RangeError("厂商、名称和档位不能唯一识别此模型，请下载 JSON。");
    params.set(`snapshot-${snapshot}-${side}`, identity ?? `snapshot-${index}`);
  }
  url.hash = "";
  url.search = params.toString();
  return url.href;
}
