import { isScoreMeasure, type ChartMeasure, type MetricRow, type ValueFormat } from "./charts/chart-spec";
import type { MatrixDraft } from "./matrix-document";
import type { MatrixPresentation } from "./matrix-presentation";

// Studio previews, CSV and saved publications use the same scoring path.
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

export function computeWeightedRanking(
  rows: readonly MetricRow[],
  measures: readonly ChartMeasure[],
  weights: readonly number[],
  sortByWeighted: boolean,
  completeOnly: boolean,
): WeightedRowResult[] {
  const positiveIndices = measures.flatMap((measure, index) => weights[index] > 0 && isScoreMeasure(measure) ? [index] : []);
  const useNormalized = usesNormalizedWeightedScore(measures, weights);
  const possible = positiveIndices.length;
  const measured = rows.map(row => positiveIndices.reduce((count, index) => count + Number(row.values[index] != null), 0));
  // Preserve table indices and raw coverage while excluding incomplete rows from the scoring range.
  const scoringRows = completeOnly && useNormalized
    ? rows.map((row, index) => measured[index] === possible ? row : { ...row, values: [] })
    : rows;
  const normalized = useNormalized ? measures.map((measure, index) => normalizeColumn(scoringRows, index, measure.better)) : [];
  const results = rows.map((row, originalIndex): WeightedRowResult => {
    const count = measured[originalIndex];
    const record = { row, originalIndex, measured: count, possible };
    if (!count || (completeOnly && count !== possible)) return { ...record, weightedScore: null };
    let sum = 0;
    let totalWeight = 0;
    let singleValue = 0;
    for (const index of positiveIndices) {
      const value = useNormalized ? normalized[index][originalIndex] : row.values[index];
      if (value == null) continue;
      singleValue = useNormalized ? value * 100 : value;
      sum += singleValue * weights[index];
      totalWeight += weights[index];
    }
    return {
      ...record,
      weightedScore: count === 1 ? singleValue : sum / totalWeight,
    };
  });
  if (!sortByWeighted) return results;
  return results.sort((a, b) => {
    if (a.weightedScore === null) return b.weightedScore === null ? a.originalIndex - b.originalIndex : 1;
    if (b.weightedScore === null) return -1;
    return b.weightedScore - a.weightedScore || a.originalIndex - b.originalIndex;
  });
}

export function matrixPublication(draft: MatrixDraft, presentation: MatrixPresentation) {
  const { spec, sortByWeighted, weights } = draft;
  const completeOnly = draft.completeOnly === true;
  const visibleIndices = spec.rows.flatMap((row, index) => row.hidden ? [] : [index]);
  const previewSpec = { ...spec, rows: visibleIndices.map(index => spec.rows[index]) };
  const nativeRaw = spec.kind === "baseline" || spec.kind === "cumulative";
  const effectiveWeights = spec.measures.map((measure, index) => !nativeRaw && isScoreMeasure(measure) ? weights[index] : 0);
  const hasMetadata = spec.measures.some(measure => !isScoreMeasure(measure));
  const displayAverage = presentation.showAverage && !hasMetadata && !nativeRaw;
  const totalWeight = effectiveWeights.reduce((sum, weight) => sum + weight, 0);
  const isNormalizedWeighted = usesNormalizedWeightedScore(spec.measures, effectiveWeights);
  const weightedFormat: ValueFormat = isNormalizedWeighted ? "number"
    : spec.measures.find((_, index) => effectiveWeights[index] > 0)?.format ?? "number";
  const weightedRows = computeWeightedRanking(previewSpec.rows, spec.measures, effectiveWeights, sortByWeighted, completeOnly);
  const rankedRows = (sortByWeighted ? weightedRows
    : computeWeightedRanking(previewSpec.rows, spec.measures, effectiveWeights, true, completeOnly))
    .filter(item => item.weightedScore !== null);
  const publishedRows = presentation.viewMode === "weighted-bar" && !nativeRaw ? rankedRows : weightedRows;
  return {
    visibleIndices, previewSpec, effectiveWeights, hasMetadata, displayAverage, totalWeight, isNormalizedWeighted,
    weightedFormat, weightedRows, rankedRows, publishedRows, completeOnly,
  };
}
