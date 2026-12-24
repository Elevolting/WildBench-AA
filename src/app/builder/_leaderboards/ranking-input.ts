import { RANKING_MODEL_LIMIT } from "../../../shared/ranking-limits";
import { manualSource, retainMeasurement } from "../../../shared/score-measurement";
import { catalogDisplayName, catalogPublisherLabel, hasRankingModel } from "../../../shared/catalog/catalog-display-name";
import type { LeaderboardStoreState, StoredLeaderboard } from "../leaderboard-store";
import type { ModelPreset } from "../../../shared/catalog/model-preset-entries";
import { defaultTaskCostLabel } from "../../../shared/ranking-measures";
import { axisCurrency, currencyNumberText, decimalNumberPattern, numericText, parseNumeric, scoreNumberText } from "../../../shared/ranking-number";

export type RankingNumberField = "score" | "cost";

export function parseRankingInput(
  field: RankingNumberField, text: string, costLabel: string | undefined,
): { value: number | null } | { error: string } {
  if (!text.trim()) return field === "cost" ? { value: null } : { error: "请填写有效分数。" };
  const secondaryLabel = costLabel?.trim() || defaultTaskCostLabel;
  let normalized: string;
  try {
    normalized = field === "score"
      ? currencyNumberText(scoreNumberText(text), null, "分数", "")
      : currencyNumberText(text, axisCurrency(secondaryLabel), secondaryLabel, "");
  } catch (issue) {
    if (!(issue instanceof Error)) throw issue;
    return { error: issue.message };
  }
  const value = parseNumeric(normalized, "decimal-point");
  if (value === null) {
    if (decimalNumberPattern.test(numericText(normalized))) return { error: "超出可表示的数值范围，请核对指数。" };
    return { error: "请输入有效数字，例如 74.375 或 1,234.56。" };
  }
  if (field === "cost" && ((value !== 0 && value < 1e-6) || value > 1e9)) {
    return { error: `${secondaryLabel}可填 0，或 0.000001 到 10 亿之间的数字。` };
  }
  if (Math.abs(value) > 1e9) return { error: "分数须为 −10 亿到 10 亿之间的数字。" };
  return { value };
}

export function presetTarget(board: Pick<StoredLeaderboard, "id" | "dataset">) {
  return { id: board.id, title: board.dataset.title, metric: board.dataset.metric };
}

export type PresetTarget = ReturnType<typeof presetTarget>;

/** Check the target and row set together inside the leaderboard write lock. */
export function appendPresetModel(state: LeaderboardStoreState, target: PresetTarget, model: ModelPreset, score: number) {
  const current = state.boards.find(board => board.id === target.id);
  if (!current) throw new Error(`「${target.title}」已删除。请先保留输入，再重新选择榜单。`);
  if (state.activeId !== target.id || current.dataset.metric !== target.metric || current.dataset.title !== target.title) {
    throw new Error("目标榜单或评分指标已变化。请先保留输入，重新确认目标榜单和评分指标。");
  }
  const { models } = current.dataset;
  const name = catalogDisplayName(model);
  const provider = catalogPublisherLabel(model);
  if (hasRankingModel(models, { name, provider })) throw new Error(`「${name}」已在当前单榜。请修改已有分数。`);
  if (models.length >= RANKING_MODEL_LIMIT) throw new RangeError(`单榜最多容纳 ${RANKING_MODEL_LIMIT} 行，请先移除不需要的模型。`);
  const row = retainMeasurement({ name, provider, score, cost: null, publicApi: null, featured: true }, manualSource, "#");
  return { ...current.dataset, models: [...models, row] };
}
