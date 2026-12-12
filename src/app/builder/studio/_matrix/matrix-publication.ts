import type { ValueFormat } from "../../chart-library/chart-spec";
import { matrixToMarkdown } from "../../markdown-export";
import type { MatrixPresentation } from "../../matrix-presentation";
import type { MatrixDraft } from "../../matrix-store";
import { computeWeightedRanking, isScoreMeasure, usesNormalizedWeightedScore } from "../../weighted-ranking";

export function matrixPublication(draft: MatrixDraft, presentation: MatrixPresentation) {
  const { spec, sortByWeighted, weights } = draft;
  const completeOnly = draft.completeOnly === true;
  const visibleIndices = spec.rows.flatMap((row, index) => row.hidden ? [] : [index]);
  const previewSpec = { ...spec, rows: visibleIndices.map(index => spec.rows[index]) };
  const effectiveWeights = spec.measures.map((measure, index) => isScoreMeasure(measure) ? weights[index] : 0);
  const hasMetadata = spec.measures.some(measure => !isScoreMeasure(measure));
  const displayAverage = presentation.showAverage && !hasMetadata;
  const totalWeight = effectiveWeights.reduce((sum, weight) => sum + weight, 0);
  const isNormalizedWeighted = usesNormalizedWeightedScore(spec.measures, effectiveWeights);
  const weightedFormat: ValueFormat = isNormalizedWeighted ? "number"
    : spec.measures.find((_, index) => effectiveWeights[index] > 0)?.format ?? "number";
  const weightedRows = computeWeightedRanking(previewSpec.rows, spec.measures, effectiveWeights, sortByWeighted, completeOnly);
  const rankedRows = (sortByWeighted ? weightedRows
    : computeWeightedRanking(previewSpec.rows, spec.measures, effectiveWeights, true, completeOnly))
    .filter(item => item.weightedScore !== null);
  const publishedRows = presentation.viewMode === "weighted-bar" ? rankedRows : weightedRows;
  return {
    visibleIndices, previewSpec, effectiveWeights, hasMetadata, displayAverage, totalWeight, isNormalizedWeighted,
    weightedFormat, weightedRows, rankedRows, publishedRows, completeOnly,
  };
}

export function publishedMatrixMarkdown(draft: MatrixDraft, presentation: MatrixPresentation): string {
  const { previewSpec, publishedRows, displayAverage, weightedFormat } = matrixPublication(draft, presentation);
  const exported = { ...previewSpec, rows: publishedRows.map(item => item.row) };
  return matrixToMarkdown(exported, publishedRows, displayAverage || presentation.viewMode === "weighted-bar", weightedFormat);
}
