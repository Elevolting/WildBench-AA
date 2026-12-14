import { isScoreMeasure, normalizeColumn, type WeightedRowResult } from "../../weighted-ranking";
import type { matrixPublication } from "./matrix-publication";

type ColumnState = "scored" | "missing" | "metadata" | "zero-weight" | "incomplete";

// Explain an existing result, never rank the selected row or a comparison subset again.
export function matrixScoreBreakdown(publication: ReturnType<typeof matrixPublication>, target: WeightedRowResult) {
  const { weightedRows, previewSpec, effectiveWeights, isNormalizedWeighted, completeOnly } = publication;
  if (!weightedRows.includes(target) || previewSpec.rows[target.originalIndex] !== target.row) return null;

  const domain = completeOnly ? weightedRows.filter(item => item.measured === item.possible) : weightedRows;
  const rows = domain.map(item => item.row);
  const position = domain.indexOf(target);
  const countedWeight = target.weightedScore === null ? 0 : effectiveWeights.reduce((total, weight, index) =>
    weight > 0 && target.row.values[index] != null ? total + weight : total, 0);

  const columns = previewSpec.measures.map((measure, index) => {
    const raw = target.row.values[index] ?? null;
    const weight = effectiveWeights[index];
    const state: ColumnState = !isScoreMeasure(measure) ? "metadata"
      : !(weight > 0) ? "zero-weight"
      : raw === null ? "missing"
      : target.weightedScore === null ? "incomplete" : "scored";

    let range: { min: number; max: number } | null = null;
    let normalized: number | null = null;
    if (isNormalizedWeighted && weight > 0) {
      for (const row of rows) {
        const value = row.values[index];
        if (value == null) continue;
        if (!range) range = { min: value, max: value };
        else {
          range.min = Math.min(range.min, value);
          range.max = Math.max(range.max, value);
        }
      }
      if (state === "scored") {
        const fraction = normalizeColumn(rows, index, measure.better)[position];
        if (fraction != null) normalized = fraction * 100;
      }
    }
    const value = isNormalizedWeighted ? normalized : raw;
    const contribution = state !== "scored" || value == null ? null
      : target.measured === 1 ? value : value * weight / countedWeight;
    return { index, raw, weight, state, range, normalized, contribution };
  });
  return { countedWeight, columns };
}
