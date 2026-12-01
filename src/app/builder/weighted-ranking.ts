import type { ChartMeasure, MetricRow } from "./chart-library/chart-spec";
import type { RankedModel } from "./model-ranking";

export interface WeightedRowResult {
  row: MetricRow;
  originalIndex: number;
  weightedScore: number | null;
  coverage: number;
}

export function normalizeColumn(rows: readonly MetricRow[], colIndex: number, better: "higher" | "lower"): (number | null)[] {
  const values = rows.map(row => row.values[colIndex] ?? null);
  const valid = values.filter((value): value is number => value !== null);
  if (valid.length === 0) return values;
  const min = Math.min(...valid);
  const max = Math.max(...valid);
  return values.map(value => {
    if (value === null) return null;
    if (min === max) return 1;
    return better === "higher" ? (value - min) / (max - min) : (max - value) / (max - min);
  });
}

export function usesNormalizedWeightedScore(measures: readonly ChartMeasure[], weights: readonly number[]): boolean {
  return measures.some(measure => measure.format !== measures[0].format)
    || measures.some((measure, index) => weights[index] > 0 && measure.better === "lower");
}

export function computeWeightedRanking(
  rows: readonly MetricRow[],
  measures: readonly ChartMeasure[],
  weights: readonly number[],
  sortByWeighted: boolean,
): WeightedRowResult[] {
  const positiveIndices = measures.flatMap((_, index) => weights[index] > 0 ? [index] : []);
  const useNormalized = usesNormalizedWeightedScore(measures, weights);
  const normalized = useNormalized ? measures.map((measure, index) => normalizeColumn(rows, index, measure.better)) : [];
  const results = rows.map((row, originalIndex): WeightedRowResult => {
    let sum = 0;
    let totalWeight = 0;
    let count = 0;
    for (const index of positiveIndices) {
      const value = useNormalized ? normalized[index][originalIndex] : row.values[index];
      if (value == null) continue;
      sum += (useNormalized ? value * 100 : value) * weights[index];
      totalWeight += weights[index];
      count++;
    }
    return {
      row,
      originalIndex,
      weightedScore: totalWeight > 0 ? Math.round(sum / totalWeight * 100) / 100 : null,
      coverage: positiveIndices.length > 0 ? count / positiveIndices.length : 0,
    };
  });
  if (!sortByWeighted) return results;
  return results.sort((a, b) => {
    if (a.weightedScore === null) return b.weightedScore === null ? a.originalIndex - b.originalIndex : 1;
    if (b.weightedScore === null) return -1;
    return b.weightedScore - a.weightedScore || a.originalIndex - b.originalIndex;
  });
}

export function toWeightedRankedModels(results: readonly WeightedRowResult[]): RankedModel[] {
  return results.flatMap(({ row, weightedScore }) => weightedScore === null ? [] : [{
    name: row.name,
    provider: row.provider,
    score: weightedScore,
    cost: null,
    publicApi: row.publicApi ?? null,
  }]);
}
