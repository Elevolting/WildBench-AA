import { sameDocumentValue } from "../../../../shared/document-json";
import { competitionRanks } from "../../../../shared/ranking";
import type { MatrixPresentation } from "../../../../shared/matrix-presentation";
import type { MatrixDraft } from "../../matrix-store";
import { isScoreMeasure, toWeightedRankedModels, type WeightedRowResult } from "../../weighted-ranking";
import { matrixPublication } from "./matrix-publication";
import { matrixScoreBreakdown } from "./matrix-score-breakdown";

type Publication = ReturnType<typeof matrixPublication>;
interface Source {
  draft: MatrixDraft;
  presentation: MatrixPresentation;
  publication: Publication;
}

function summarize(publication: Publication) {
  const ranks = competitionRanks(toWeightedRankedModels(publication.rankedRows), "desc");
  return (target: WeightedRowResult) => {
    const parts = matrixScoreBreakdown(publication, target);
    if (!parts) return null;
    const score = target.weightedScore;
    return { ...parts, score, rank: score === null ? null : ranks.get(score) ?? null };
  };
}

// With competition ranks, exactly rank - 1 rows precede a tie group.
function ahead(publication: Publication, rank: number) {
  return new Set(publication.rankedRows.slice(0, rank - 1).map(item => item.originalIndex));
}

// Reuse the full publication, including hidden and incomplete-row rules.
// The trial never returns a draft or touches a saved weight, chart or export.
export function matrixWeightTrial({ draft, presentation, publication }: Source, index: number, weight: number,
    targets: readonly WeightedRowResult[]) {
  const { measures } = draft.spec;
  if (!Number.isInteger(index) || !measures[index] || !isScoreMeasure(measures[index]) ||
      !Number.isFinite(weight) || weight < 0 || weight > 100 ||
      !targets.length || targets.length > 2 || new Set(targets).size !== targets.length ||
      targets.some(item => !publication.weightedRows.includes(item))) return null;
  if (measures !== publication.previewSpec.measures || draft.weights.length !== measures.length || (draft.completeOnly === true) !== publication.completeOnly ||
      measures.some((measure, i) => isScoreMeasure(measure) && draft.weights[i] !== publication.effectiveWeights[i])) return null;

  const weights = draft.weights.map((original, i) => i === index ? weight : original);
  const trial = matrixPublication({ ...draft, weights }, presentation);
  if (trial.visibleIndices.length !== publication.visibleIndices.length ||
      trial.visibleIndices.some((source, i) => publication.visibleIndices[i] !== source ||
        trial.sourceRows[i] !== publication.sourceRows[i] ||
        !sameDocumentValue(trial.previewSpec.rows[i],publication.previewSpec.rows[i]))) return null;

  const currentSummary = summarize(publication), trialSummary = summarize(trial);
  const items = [];
  for (const target of targets) {
    const { originalIndex } = target;
    const counterpart = trial.weightedRows.find(item => item.originalIndex === originalIndex);
    if (!counterpart || (counterpart.sourceRow ?? counterpart.row) !== (target.sourceRow ?? target.row) ||
        !sameDocumentValue(counterpart.row,target.row) || !sameDocumentValue(counterpart.notEntered ?? [],target.notEntered ?? [])) return null;
    const before = currentSummary(target), after = trialSummary(counterpart);
    if (!before || !after) return null;
    const oldRank = before.rank, newRank = after.rank;
    const ranked = oldRank !== null && newRank !== null;
    const previous = ranked ? ahead(publication, oldRank) : new Set<number>();
    const next = ranked ? ahead(trial, newRank) : new Set<number>();
    items.push({
      originalIndex, before, after,
      noLongerAhead: [...previous].filter(row => !next.has(row)),
      newlyAhead: [...next].filter(row => !previous.has(row)),
    });
  }
  return { normalizedBefore: publication.isNormalizedWeighted, normalizedAfter: trial.isNormalizedWeighted, items };
}
