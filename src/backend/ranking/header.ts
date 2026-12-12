import type { SortDirection } from "../../shared/ranking";
import { defaultTaskCostLabel } from "../../shared/ranking-measures";
import { parseNumeric, scoreNumberText } from "./number";
import type { ParsedTableResult, PasteScoreColumn, PasteScoreMappingNeeded } from "./types";
import { explicitMetricColumn, isGenericCostLabel, namedColumn, normalizeColumnLabel, type ColumnMap, type PasteColumn } from "../../shared/ranking-columns";

interface PasteHeader {
  map: ColumnMap;
  labels?: Pick<ParsedTableResult, "metric" | "costLabel">;
  rankedExport?: true;
  mappedScore?: true;
  sourceDirection?: SortDirection;
  legacyScoreColumn?: PasteScoreColumn;
}

export function detectHeader(cells: readonly string[], currentMetric: string, selectedScore: number | null): PasteHeader | PasteScoreMappingNeeded | null {
  const normalized = cells.map(normalizeColumnLabel);
  const legacyRankedLayout = cells.length === 5 && cells[0] === "排名" && cells[1] === "模型" && cells[2] === "厂商";
  const studioColumns = cells[0] === "模型" && cells[1] === "厂商" && cells[4] === "公开API";
  const currentStudioExport = studioColumns && cells.length === 8 &&
    cells[5] === "端点" && cells[6] === "服务档位" && cells[7] === "每任务耗时（分钟）";
  const studioExport = currentStudioExport || (studioColumns && cells.length === 5);
  const knownExport = legacyRankedLayout || studioExport;
  const explicitColumns = cells.map(explicitMetricColumn);
  const explicitScoreIndex = explicitColumns.findIndex((column) => column?.field === "score");
  const sourceDirection = explicitColumns[explicitScoreIndex]?.direction;
  const metric = normalizeColumnLabel(currentMetric);
  const fields = normalized.map((cell, index): PasteColumn | undefined =>
    explicitColumns[index]?.field ?? namedColumn(cells[index]) ??
    (!knownExport && explicitScoreIndex < 0 && cell && cell === metric ? "score" : undefined));

  const positionalScore = scoreNumberText(cells[2] ?? "").trim().replace(/^(?:US\$|\p{Sc})\s*/iu, "");
  if (!knownExport && (!fields.some(Boolean) ||
    (fields.filter(Boolean).length === 1 && (parseNumeric(positionalScore, "decimal-point") !== null ||
      parseNumeric(positionalScore, "decimal-comma") !== null)))) return null;

  const scoreIndex = legacyRankedLayout ? 3 : 2;
  const costIndex = legacyRankedLayout ? 4 : 3;
  const headerLabels = cells.map((label, index) => explicitColumns[index]?.label ?? label);
  if (knownExport && normalized[scoreIndex] && normalized[costIndex]) {
    if (normalized[scoreIndex] === normalized[costIndex]) {
      throw new Error(`表头第 ${scoreIndex + 1} 列与第 ${costIndex + 1} 列同名「${cells[scoreIndex]}」，请分别填写分数和成本的列名。`);
    }
    if (explicitScoreIndex < 0) {
      const scoreField = fields[scoreIndex];
      const costField = fields[costIndex];
      if ((scoreField === "cost" && costField === undefined) || (costField === "score" && scoreField === undefined)) {
        throw new Error(`无法确定表头第 ${scoreIndex + 1} 列「${cells[scoreIndex]}」与第 ${costIndex + 1} 列「${cells[costIndex]}」的分数及成本映射。请将两列分别明确命名为「分数」和「成本」。`);
      }
      // Infer only custom labels, preserving explicit field names and duplicate checks.
      if (scoreField === undefined) fields[scoreIndex] = "score";
      if (costField === undefined) fields[costIndex] = "cost";
    } else if (sourceDirection && !fields.includes("cost")) {
      // Earlier native exports left custom cost headings bare in these two slots.
      if (explicitScoreIndex === scoreIndex && fields[costIndex] === undefined) fields[costIndex] = "cost";
      if (explicitScoreIndex === costIndex && fields[scoreIndex] === undefined) fields[scoreIndex] = "cost";
    }
  }

  const map: ColumnMap = {
    name: -1, provider: -1, score: -1, cost: -1, publicApi: -1, featured: -1,
    endpoint: -1, serviceTier: -1, taskMinutes: -1, ci: -1, votes: -1,
  };
  for (const [index, field] of fields.entries()) {
    if (!field) continue;
    const previous = map[field];
    if (previous >= 0) {
      throw new Error(`表头第 ${previous + 1} 列「${cells[previous]}」与第 ${index + 1} 列「${cells[index]}」表示同一字段，请只保留一列。`);
    }
    map[field] = index;
  }
  const rankIndex = cells.indexOf("排名");
  const nativeRanked = cells.length >= 5 && rankIndex >= 0 && rankIndex === cells.lastIndexOf("排名") &&
    explicitScoreIndex >= 0 && map.name >= 0 && map.provider >= 0 && map.cost >= 0;
  const rankedExport = legacyRankedLayout || nativeRanked;
  const extraColumns = cells.flatMap((label, index) => !fields[index] && !(index === rankIndex && (nativeRanked || index === 0))
    ? [{ index, label }]
    : []);
  let mappedMetric: string | undefined;
  if (!knownExport && map.name >= 0 && map.provider >= 0 && map.score === -1 &&
    extraColumns.length && extraColumns.every(({ label }) => label)) {
    const prior = new Map<string, PasteScoreColumn>();
    for (const candidate of extraColumns) {
      const key = normalizeColumnLabel(candidate.label);
      const previous = prior.get(key);
      if (previous) {
        throw new Error(`表头第 ${previous.index + 1} 列和第 ${candidate.index + 1} 列同名「${candidate.label}」，请区分列名后再导入。`);
      }
      prior.set(key, candidate);
    }
    const selected = extraColumns.find(({ index }) => index === selectedScore);
    if (!selected) return { scoreColumns: extraColumns, sourceCostLabel: map.cost < 0 ? null : headerLabels[map.cost] };
    map.score = selected.index;
    mappedMetric = selected.label;
  }
  const missing = (["name", "provider", "score"] as const)
    .filter((field) => map[field] === -1)
    .map((field) => ({ name: "模型名", provider: "厂商", score: "分数" })[field]);
  if (missing.length) throw new Error(`表头缺少必填列「${missing.join("、")}」，请补齐后再导入。`);

  if (mappedMetric === undefined && extraColumns.length) {
    const extra = extraColumns.map(({ index, label }) => `第 ${index + 1} 列「${label || "空表头"}」`);
    throw new Error(`无法识别${extra.join("、")}，请修改表头或移除这些列。`);
  }
  const legacyDefault = (knownExport || nativeRanked) && cells[map.cost] === "成本(USD)";
  const sourceCostLabel = legacyDefault ? defaultTaskCostLabel : headerLabels[map.cost];
  const nativeMetric = knownExport || explicitScoreIndex >= 0;
  const costLabel = sourceCostLabel && (nativeMetric || explicitColumns[map.cost] || mappedMetric !== undefined || !isGenericCostLabel(sourceCostLabel))
    ? sourceCostLabel : undefined;
  const sourceMetric = explicitScoreIndex >= 0 || (knownExport && map.cost >= 0) ? headerLabels[map.score] : mappedMetric;
  return {
    map,
    labels: sourceMetric === undefined && costLabel === undefined ? undefined : { metric: sourceMetric, costLabel },
    ...(mappedMetric === undefined ? {} : { mappedScore: true }),
    ...(sourceDirection ? { sourceDirection } : {}),
    ...(nativeMetric && !sourceDirection ? { legacyScoreColumn: { index: map.score, label: headerLabels[map.score] } } : {}),
    ...(rankedExport ? { rankedExport: true } : {}),
  };
}
