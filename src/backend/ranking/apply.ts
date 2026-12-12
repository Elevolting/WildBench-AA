import { readDataset, secondaryMeasure, type RankingDataset, type SortDirection } from "../../shared/ranking";
import { retainMeasurement } from "../../shared/score-measurement";
import { isGenericCostLabel, normalizeColumnLabel } from "../../shared/ranking-columns";
import type { ParsedTableResult } from "./types";

function secondaryAxisKey(label: string): string {
  const name = label.trim().normalize("NFKC");
  const qualifier = /\(([^()]+)\)$/.exec(name);
  const rate = qualifier?.[1].match(/^([^/]+)\/(.+)$/);
  const rateMeasure = rate ? secondaryMeasure(rate[1].trim()) : null;
  const isCurrencyRate = rateMeasure?.kind === "currency";
  const measure = isCurrencyRate ? rateMeasure : secondaryMeasure(name);
  const definition = qualifier ? name.slice(0, qualifier.index) : measure.kind === "currency" ? "" : name;
  const denominator = isCurrencyRate && rate ? ` per ${rate[2].trim()}` : "";
  const axis = normalizeColumnLabel(definition
    .replace(/成本|价格|费用|\b(?:cost|price)\b/gi, measure.kind === "currency" ? "" : "cost")
    .concat(denominator)
    .replace(/每(?:个)?任务|\bper[\s-]+task\b|\bper\s+任务/gi, "pertask")
    .replace(/每(?:一)?百万|\bper[\s-]+(?:1m|million)\b|\bper\s+百万/gi, "permillion"));
  const unit = normalizeColumnLabel(measure.unit)
    .replace(/^(?:分钟|min|minutes?)$/, "min")
    .replace(/^(?:秒|s|sec|seconds?)$/, "s")
    .replace(/^(?:毫秒|ms|milliseconds?)$/, "ms");
  return JSON.stringify([axis, measure.kind, unit]);
}

export function pastedLeaderboard(
  dataset: RankingDataset, parsed: ParsedTableResult, mode: "replace" | "append", mappedDirection: SortDirection | null,
): RankingDataset {
  const currentDirection = dataset.sortDirection ?? "desc";
  if (mode === "append" && parsed.metric && normalizeColumnLabel(parsed.metric) !== normalizeColumnLabel(dataset.metric)) {
    throw new Error(`源分数列「${parsed.metric}」与当前指标「${dataset.metric}」不同。请使用覆盖导入，或改用同指标的源数据。`);
  }
  if (mode === "append" && parsed.sourceDirection && parsed.sourceDirection !== currentDirection) {
    throw new Error("源分数方向与当前榜相反。请核对两份数据的优选方向，或使用覆盖导入。");
  }
  const currentCostLabel = dataset.costLabel ?? "每任务成本（USD）";
  if (mode === "append" && parsed.costLabel && !isGenericCostLabel(parsed.costLabel) &&
    parsed.models.some(({ cost }) => cost !== null)) {
    const sourceCostLabel = parsed.defaultExportCostLabel ? "每任务成本（USD）" : parsed.costLabel;
    if (secondaryAxisKey(sourceCostLabel) !== secondaryAxisKey(currentCostLabel) &&
      secondaryAxisKey(parsed.costLabel) !== secondaryAxisKey(currentCostLabel)) {
      throw new Error(`源副指标「${parsed.costLabel}」与当前副指标「${currentCostLabel}」的单位或计量口径不同或无法确认。请使用覆盖导入，或移除源副指标列后只追加分数。`);
    }
  }
  const mappedReplacement = mode === "replace" && parsed.mappedScore;
  const chooseDirection = mode === "replace" && pasteNeedsDirection(parsed, dataset.metric);
  if (chooseDirection && mappedDirection === null) throw new Error("请选择新指标的优选方向，再覆盖导入。");
  const replacementDirection = mode === "replace" ? parsed.sourceDirection ?? (chooseDirection ? mappedDirection : null) : null;
  const mixedSource = "原榜数据与用户导入数据";
  const importSource = "用户导入数据";
  const models = mode === "replace" ? parsed.models : [
    ...(dataset.source === mixedSource && dataset.sourceUrl === "#" ? dataset.models :
      dataset.models.map(row => retainMeasurement(row, dataset.source, dataset.sourceUrl))),
    ...parsed.models.map(row => retainMeasurement(row, importSource, "#")),
  ];
  const next = {
    ...dataset,
    ...(mode === "replace" && parsed.metric ? { metric: parsed.metric } : {}),
    ...(mode === "replace" && parsed.costLabel ? { costLabel: parsed.costLabel } : {}),
    ...(replacementDirection ? { sortDirection: replacementDirection, displayOrder: undefined } : {}),
    ...(mappedReplacement ? { costLabel: parsed.costLabel ?? "副指标" } : {}),
    models,
    title: mode === "replace" && dataset.sourceUrl !== "#" ? "自定义榜单" : dataset.title,
    source: mode === "replace" ? importSource : mixedSource,
    sourceUrl: "#",
  };
  const oldPreview = dataset.studioPreview;
  const metricChanged = normalizeColumnLabel(next.metric) !== normalizeColumnLabel(dataset.metric);
  const costLabel = (value: string | undefined) => normalizeColumnLabel(value ?? "每任务成本（USD）");
  const costAxisChanged = costLabel(next.costLabel) !== costLabel(dataset.costLabel);
  const result = oldPreview && (metricChanged || costAxisChanged) ? {
    ...next,
    studioPreview: { view: oldPreview.view, ...(metricChanged ? {} : { scoreSuffix: oldPreview.scoreSuffix }) },
  } : next;
  readDataset(JSON.stringify(result));
  return result;
}

export function pasteNeedsDirection(parsed: ParsedTableResult, currentMetric: string): boolean {
  if (parsed.sourceDirection) return false;
  return Boolean(parsed.mappedScore || (parsed.legacyScoreColumn && parsed.metric &&
    normalizeColumnLabel(parsed.metric) !== normalizeColumnLabel(currentMetric)));
}
