import { sameDocumentValue as sameRankingValue } from "../../shared/document-json";
import { defaultTaskCostLabel } from "../../shared/ranking-measures";
import { applyMeasurement } from "../../shared/score-measurement";
import type { RankedModel, RankingDataset } from "./model-ranking";

export { sameRankingValue };

function mergeValue<T>(base: T, draft: T, latest: T, label: string): T {
  if (sameRankingValue(base, draft)) return latest;
  if (sameRankingValue(base, latest) || sameRankingValue(draft, latest)) return draft;
  throw new Error(`${label}已在另一个标签页修改。本次输入已保留，可先下载未保存稿，再打开最新榜单核对。`);
}

export function mergeFields<T extends object>(base: T, draft: T, latest: T, label: string): T {
  const merged: T = { ...latest };
  const fields = new Set([...Object.keys(base), ...Object.keys(draft)] as (keyof T)[]);
  for (const field of fields) {
    const value = mergeValue(base[field], draft[field], latest[field], label);
    if (value === undefined) delete merged[field];
    else merged[field] = value;
  }
  return merged;
}

function indexedRows(rows: RankedModel[]): Map<string, RankedModel> {
  return new Map(rows.map(row => [JSON.stringify(row.rowId ?? [row.name, row.provider]), row]));
}

function mergeRows(base: RankedModel[], draft: RankedModel[], latest: RankedModel[]): RankedModel[] {
  if (base === draft) return latest;
  if (base === latest) return draft;
  const original = indexedRows(base);
  const edited = indexedRows(draft);
  const saved = indexedRows(latest);
  if (original.size !== base.length || edited.size !== draft.length || saved.size !== latest.length) {
    return mergeValue(base, draft, latest, "模型列表");
  }
  const order = mergeValue([...original.keys()], [...edited.keys()], [...saved.keys()], "模型顺序");
  // Removed rows are absent from the resulting order. Check for a competing edit before dropping them.
  for (const [key, row] of original) {
    if (!edited.has(key) || !saved.has(key)) mergeValue(row, edited.get(key), saved.get(key), `「${row.name}」`);
  }
  return order.map((key, index) => {
    const before = original.get(key);
    const change = edited.get(key);
    const current = saved.get(key);
    const label = `第 ${index + 1} 行`;
    if (before && change && current) {
      const merged = mergeFields(before, change, current, label);
      return merged.originalMeasurement ? applyMeasurement(merged, merged.originalMeasurement) : merged;
    }
    const row = mergeValue(before, change, current, label);
    if (!row) throw new Error(`${label}已删除，无法合并当前顺序。`);
    return row;
  });
}

function changedMeasurements(base: RankingDataset, edited: RankingDataset, field: "score" | "cost"): boolean {
  if (base.models === edited.models) return false;
  const previous = new Map(base.models.map(row => [row.rowId, row[field]]));
  return edited.models.some(row => {
    const original = previous.get(row.rowId);
    return original === undefined ? row[field] !== null : original !== row[field];
  });
}

/** A number entered under one heading cannot silently become a measurement of another metric. */
export function checkMeasurementContext(base: RankingDataset, edited: RankingDataset, latest: RankingDataset): void {
  if (base === latest || base === edited) return;
  for (const field of ["score", "cost"] as const) {
    const heading = (board: RankingDataset) =>
      (field === "score" ? board.metric : board.costLabel || defaultTaskCostLabel).trim().normalize("NFKC");
    const initial = heading(base);
    const draft = heading(edited);
    const current = heading(latest);
    if (draft === current) continue;
    if ((initial !== current && changedMeasurements(base, edited, field)) ||
      (initial !== draft && changedMeasurements(base, latest, field))) {
      throw new Error(`「${draft}」和「${current}」对应的数值不能直接合并。请先核对另一标签页中的指标和单位。`);
    }
  }
}

export function mergeLeaderboardDataset(base: RankingDataset, draft: RankingDataset, latest: RankingDataset): RankingDataset {
  checkMeasurementContext(base, draft, latest);
  const { models: baseModels, ...baseFields } = base;
  const { models: draftModels, ...draftFields } = draft;
  const { models: latestModels, ...latestFields } = latest;
  const fields = mergeFields(baseFields, draftFields, latestFields, "榜单信息");
  return { ...fields, models: mergeRows(baseModels, draftModels, latestModels) };
}

export function mergeLeaderboardColors(base: Record<string, string>, draft: Record<string, string>, latest: Record<string, string>): Record<string, string> {
  return mergeFields(base, draft, latest, "厂商颜色");
}
