import { isScoreMeasure, type ChartMeasure, type MetricRow, type ValueFormat } from "./charts/chart-spec";
import type { MatrixDraft } from "./matrix-document";
import type { MatrixPresentation } from "./matrix-presentation";

// Studio previews, CSV and saved publications use the same scoring path.
export interface WeightedRowResult {
  row: MetricRow;
  originalIndex: number;
  /** Current publication only: exact authored row and excluded column indices. */
  sourceRow?: MetricRow;
  notEntered?: readonly number[];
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

function weightedScorePlan(measures: readonly ChartMeasure[], weights: readonly number[], requireRegisteredUnit: boolean) {
  const active = measures.filter((m, i) => weights[i] > 0 && isScoreMeasure(m));
  const checkUnits = requireRegisteredUnit && active.length > 1;
  const unitNote = checkUnits && active.some(m => !m.unit) ? "有计分列未登记单位，不能认定为同单位；不做单位换算。"
    : checkUnits && active.some(m => m.unit !== active[0].unit) ? "计分列的登记单位不同，不直接相加，也不做单位换算。"
    : undefined;
  return { normalized: Boolean(unitNote) || active.some(m => m.format !== active[0].format || m.better === "lower"), unitNote };
}

export function usesNormalizedWeightedScore(measures: readonly ChartMeasure[], weights: readonly number[], requireRegisteredUnit = false): boolean {
  return weightedScorePlan(measures, weights, requireRegisteredUnit).normalized;
}

export function computeWeightedRanking(
  rows: readonly MetricRow[],
  measures: readonly ChartMeasure[],
  weights: readonly number[],
  sortByWeighted: boolean,
  completeOnly: boolean,
  useNormalized = usesNormalizedWeightedScore(measures, weights),
): WeightedRowResult[] {
  const positiveIndices = measures.flatMap((measure, index) => weights[index] > 0 && isScoreMeasure(measure) ? [index] : []);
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

/** The two older policies reproduce exact previously confirmed display orders for frozen reads only. */
export type MatrixScoringPolicy = "current" | "roster-v14" | "historical";
export function matrixPublication(draft: MatrixDraft, presentation: MatrixPresentation, policy: MatrixScoringPolicy = "current") {
  const { spec, sortByWeighted, weights } = draft;
  const completeOnly = draft.completeOnly === true;
  const visibleIndices = spec.rows.flatMap((row, index) => row.hidden ? [] : [index]);
  // In M19 combination works the explicit roster is an eligibility boundary.
  // Legacy pure matrices keep their historical chart-only roster semantics.
  // Retain the exact authored row for editable CSV; never rank a retained
  // value in a column that the combination did not enter.
  const combinationRoster = Boolean(draft.fixedSideOrigin || policy !== "historical" && (draft.gainOrigin || spec.rows.some(row => row.participant)));
  const exclusions = visibleIndices.map(index => combinationRoster ? spec.measures.flatMap((_, column) =>
    draft.appearance.participation[column]?.includes(index) === false ? [column] : []) : []);
  const previewSpec = { ...spec, rows: visibleIndices.map((index, position) => {
    const row = spec.rows[index], excluded = exclusions[position];
    return excluded.length ? { ...row, values: row.values.map((value, column) => excluded.includes(column) ? null : value) } : row;
  }) };
  const bindSource = (results: WeightedRowResult[]) => results.map(result => {
    const excluded = exclusions[result.originalIndex];
    return excluded.length ? { ...result, sourceRow: spec.rows[visibleIndices[result.originalIndex]], notEntered: excluded } : result;
  });
  const nativeRaw = spec.kind === "baseline" || spec.kind === "cumulative";
  const effectiveWeights = spec.measures.map((measure, index) => !nativeRaw && isScoreMeasure(measure) ? weights[index] : 0);
  const hasMetadata = spec.measures.some(measure => !isScoreMeasure(measure));
  const displayAverage = presentation.showAverage && !hasMetadata && !nativeRaw;
  const totalWeight = effectiveWeights.reduce((sum, weight) => sum + weight, 0);
  const { normalized: isNormalizedWeighted, unitNote } = weightedScorePlan(spec.measures, effectiveWeights, policy === "current" && combinationRoster);
  const weightedFormat: ValueFormat = isNormalizedWeighted ? "number"
    : spec.measures.find((_, index) => effectiveWeights[index] > 0)?.format ?? "number";
  const weightedRows = bindSource(computeWeightedRanking(previewSpec.rows, spec.measures, effectiveWeights, sortByWeighted, completeOnly, isNormalizedWeighted));
  const rankedRows = (sortByWeighted ? weightedRows
    : bindSource(computeWeightedRanking(previewSpec.rows, spec.measures, effectiveWeights, true, completeOnly, isNormalizedWeighted)))
    .filter(item => item.weightedScore !== null);
  const publishedRows = presentation.viewMode === "weighted-bar" && !nativeRaw ? rankedRows : weightedRows;
  return {
    visibleIndices, sourceRows: visibleIndices.map(index => spec.rows[index]), combinationRoster, previewSpec, effectiveWeights, hasMetadata, displayAverage, totalWeight, isNormalizedWeighted,
    weightedFormat, weightedRows, rankedRows, publishedRows, completeOnly, ...(unitNote ? { weightedUnitNote: unitNote } : {}),
  };
}
