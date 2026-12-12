import type { RankedModel, RankingDataset } from "./model-ranking";

function sameValue<T>(left: T, right: T): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function mergeValue<T>(base: T, draft: T, latest: T, label: string): T {
  if (sameValue(base, draft)) return latest;
  if (sameValue(base, latest) || sameValue(draft, latest)) return draft;
  throw new Error(`${label}已在另一个标签页修改。本次输入已保留，可先下载未保存稿，再打开最新榜单核对。`);
}

function mergeFields<T extends object>(base: T, draft: T, latest: T, label: string): T {
  const merged: T = { ...latest };
  const fields = new Set([...Object.keys(base), ...Object.keys(draft)] as (keyof T)[]);
  for (const field of fields) {
    const value = mergeValue(base[field], draft[field], latest[field], label);
    if (value === undefined) delete merged[field];
    else merged[field] = value;
  }
  return merged;
}

export function mergeLeaderboardDataset(base: RankingDataset, draft: RankingDataset, latest: RankingDataset): RankingDataset {
  const { models: baseModels, ...baseFields } = base;
  const { models: draftModels, ...draftFields } = draft;
  const { models: latestModels, ...latestFields } = latest;
  const fields = mergeFields(baseFields, draftFields, latestFields, "榜单信息");
  const identities = (models: RankedModel[]) => models.map(({ rowId, name, provider }) => rowId ?? [name, provider]);
  const indexedRows = (rows: RankedModel[]) => new Map(identities(rows).map((identity, index) => [JSON.stringify(identity), rows[index]]));
  const baseRows = indexedRows(baseModels);
  const draftRows = indexedRows(draftModels);
  const latestRows = indexedRows(latestModels);
  const canMergeRows = baseRows.size === baseModels.length && draftModels.length === baseModels.length && latestModels.length === baseModels.length
    && [...baseRows.keys()].every(key => draftRows.has(key) && latestRows.has(key));
  const order = canMergeRows && mergeValue([...baseRows.keys()], [...draftRows.keys()], [...latestRows.keys()], "模型顺序");
  const models = order
    ? order.map((key, index) => mergeFields(baseRows.get(key)!, draftRows.get(key)!, latestRows.get(key)!, `第 ${index + 1} 行`))
    : mergeValue(baseModels, draftModels, latestModels, "模型列表");
  return { ...fields, models };
}

export function mergeLeaderboardColors(base: Record<string, string>, draft: Record<string, string>, latest: Record<string, string>): Record<string, string> {
  return mergeFields(base, draft, latest, "厂商颜色");
}
