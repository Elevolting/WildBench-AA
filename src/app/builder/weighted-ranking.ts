import type { WeightedRowResult } from "../../shared/matrix-scoring";
import type { RankedModel } from "./model-ranking";

export { isScoreMeasure } from "../../shared/charts/chart-spec";
export { defaultMeasureWeights } from "../../shared/matrix-import";
export { computeWeightedRanking, normalizeColumn, usesNormalizedWeightedScore, type WeightedRowResult } from "../../shared/matrix-scoring";

export function toWeightedRankedModels(results: readonly WeightedRowResult[]): RankedModel[] {
  return results.flatMap(({ row, weightedScore }) => weightedScore === null ? [] : [{
    name: row.name,
    provider: row.provider,
    score: weightedScore,
    cost: null,
    publicApi: row.publicApi ?? null,
  }]);
}
