import { sameDocumentValue as sameRankingValue } from "../../shared/document-json";
import { defaultTaskCostLabel } from "../../shared/ranking-measures";
import { evaluationBinding } from "../../shared/evaluation-record";
import { applyMeasurement, sameMeasurementIdentity } from "../../shared/score-measurement";
import type { RankedModel, RankingDataset } from "./model-ranking";
import type { RankingProject } from "../../shared/ranking";

export { sameRankingValue };

/** Check the actual result of a Studio edit, not the row index or the stale page.
 * The overview is a different surface that explicitly renders the base colors. */
export function changedCoveredRows(current: RankingProject, proposal: RankingDataset): ReadonlySet<string> {
  const overrides = current.studioPresentation?.figureStyle?.rowColors;
  if (!overrides?.length || current.dataset.models === proposal.models) return new Set<string>();
  const covered = new Set(overrides.map(item => item.id));
  const bases = new Map(current.dataset.models.flatMap(row =>
    row.rowId && covered.has(row.rowId) ? [[row.rowId, row.customColor] as const] : []));
  return new Set(proposal.models.flatMap(row =>
    row.rowId && bases.has(row.rowId) && row.customColor !== bases.get(row.rowId) ? [row.rowId] : []));
}

export function changesCoveredColor(current: RankingProject, proposal: RankingDataset): boolean {
  return changedCoveredRows(current, proposal).size > 0;
}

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

function editedResult(before: RankedModel, next: RankedModel) {
  return before.score !== next.score || before.cost !== next.cost || before.taskMinutes !== next.taskMinutes ||
    !sameMeasurementIdentity(before, next);
}

// Guard both save and undo. An unrelated edit (e.g. row color) may still merge.
function checkEvaluations(base: RankedModel[], edited: RankedModel[], latest: RankedModel[]) {
  if (base === edited || base === latest) return;
  const groups = [base, edited, latest];
  if (!groups.some(rows => rows.some(row => row.originalMeasurement?.evaluation))) return;
  if (groups.some(rows => rows.some(row => row.originalMeasurement?.evaluation && !row.rowId))) {
    if (sameRankingValue(base, edited) || sameRankingValue(base, latest)) return;
    throw new Error("评测记录缺少固定行标识，不能合并并发修改。请先核对原榜。");
  }
  const ours = new Map(edited.map(row => [row.rowId, row]));
  const theirs = new Map(latest.map(row => [row.rowId, row]));
  for (const row of base) {
    const draft = ours.get(row.rowId), saved = theirs.get(row.rowId);
    if (!draft || !saved || !row.rowId) continue;
    const a = evaluationBinding(draft), b = evaluationBinding(saved);
    if (sameRankingValue(a, b)) continue;
    const initial = evaluationBinding(row);
    if ((editedResult(row, draft) && !sameRankingValue(initial, b)) ||
        (editedResult(row, saved) && !sameRankingValue(initial, a))) {
      throw new Error("原始评测记录已变更，不能把旧数值或配置套入新记录。请先核对原榜。");
    }
  }
}

/** A number entered under one heading cannot silently become a measurement of another metric. */
export function checkMeasurementContext(base: RankingDataset, edited: RankingDataset, latest: RankingDataset): void {
  if (base === latest || base === edited) return;
  checkEvaluations(base.models, edited.models, latest.models);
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
