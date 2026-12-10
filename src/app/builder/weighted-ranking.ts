import type { ChartMeasure, MetricRow } from "./chart-library/chart-spec";
import type { RankedModel } from "./model-ranking";

export interface WeightedRowResult {
  row: MetricRow;
  originalIndex: number;
  weightedScore: number | null;
  measured: number;
  possible: number;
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
  const active = measures.filter((measure, index) => weights[index] > 0 && isScoreMeasure(measure));
  return active.some(measure => measure.format !== active[0].format || measure.better === "lower");
}

export function isScoreMeasure(measure: ChartMeasure): boolean {
  return measure.role === undefined || measure.role === "score";
}

export function defaultMeasureWeights(measures: readonly ChartMeasure[]): number[] {
  return measures.map(measure => isScoreMeasure(measure) ? 50 : 0);
}

export function computeWeightedRanking(
  rows: readonly MetricRow[],
  measures: readonly ChartMeasure[],
  weights: readonly number[],
  sortByWeighted: boolean,
  completeOnly: boolean,
): WeightedRowResult[] {
  const positiveIndices = measures.flatMap((measure, index) => weights[index] > 0 && isScoreMeasure(measure) ? [index] : []);
  const useNormalized = usesNormalizedWeightedScore(measures, weights);
  const normalized = useNormalized ? measures.map((measure, index) => normalizeColumn(rows, index, measure.better)) : [];
  const results = rows.map((row, originalIndex): WeightedRowResult => {
    let sum = 0;
    let totalWeight = 0;
    let count = 0;
    let singleValue = 0;
    for (const index of positiveIndices) {
      const value = useNormalized ? normalized[index][originalIndex] : row.values[index];
      if (value == null) continue;
      singleValue = useNormalized ? value * 100 : value;
      sum += singleValue * weights[index];
      totalWeight += weights[index];
      count++;
    }
    return {
      row,
      originalIndex,
      weightedScore: totalWeight > 0 && (!completeOnly || count === positiveIndices.length) ? (count === 1 ? singleValue : sum / totalWeight) : null,
      measured: count,
      possible: positiveIndices.length,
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
