import { matchEvaluationRows } from "./evaluation-match";
import { conversionState, evaluationCostUnit, type Quantity, type QuantityReview } from "./evaluation-quantities";
import type { RankedModel } from "./ranking";
import { manualSource } from "./score-measurement";
import type { WorkSnapshot } from "./work-library";

export type EvaluationChange = "added" | "changed" | "unchanged" | "conflict";

function cell(model: RankedModel | undefined, field: "score" | "cost", incoming: Quantity) {
  const original = model?.originalMeasurement;
  const current = model?.[field];
  const recorded = original?.[field];
  const manual = !!model && (!original || original.source === manualSource || current !== recorded);
  const equal = incoming.state === "measured" ? incoming.value === current :
    incoming.state === "missing" && current === null;
  const status: EvaluationChange = !model ? "added" : equal ? "unchanged" : manual ? "conflict" : "changed";
  // No approval is implied. A different manually edited value defaults to keep.
  return { recorded, current, incoming: { ...incoming }, manual, status,
    defaultAction: status === "conflict" || status === "unchanged" ? "keep" as const : "review" as const };
}

// Compare only the values actually represented by a ranking. New rows have no
// earlier value; missing and not-evaluated are proposals, never coerced to zero.
// No request, revision, decision or mutation is produced by this projection.
export function previewEvaluationDiff(library: string, work: WorkSnapshot,
  review: QuantityReview, acknowledged?: QuantityReview) {
  const { dataset } = work.body;
  if (!library || library !== review.library || work.id !== review.id || work.body.id !== work.id ||
      work.version !== review.version || dataset.sortDirection !== "desc" ||
      (review.costUnit && review.costUnit !== evaluationCostUnit(dataset.costLabel))) {
    throw new TypeError("工作库、目标版本或计分口径已变，请重新核对。");
  }
  if (conversionState(review, acknowledged) === "pending") throw new TypeError("请先确认本次耗时换算。");

  const models = new Map(dataset.models.map(row => [row.rowId, row]));
  const matches = matchEvaluationRows(review.rows.map(row => ({
    modelId: row.rowId, endpoint: row.endpoint, effort: row.effort,
  })), dataset.models);
  const seen = new Set<string>();
  const counts: Record<EvaluationChange, number> = { added: 0, changed: 0, unchanged: 0, conflict: 0 };
  const rows = review.rows.map((row, index) => {
    if (seen.has(row.rowId) || !row.endpoint || !row.effort ||
        matches[index].status !== (row.addition ? "unknown-model" : "matched")) {
      throw new TypeError("第 " + row.line + " 行的身份已变，请重新匹配。");
    }
    seen.add(row.rowId);
    const model = models.get(row.rowId);
    const recorded = model?.originalMeasurement;
    const score = cell(model, "score", row.score);
    const cost = row.cost && cell(model, "cost", row.cost);
    const changes = [score.status, cost?.status];
    const status: EvaluationChange = !model ? "added" : changes.includes("conflict") ? "conflict" :
      changes.includes("changed") ? "changed" : "unchanged";
    counts[status]++;
    return {
      line: row.line, rowId: row.rowId, endpoint: row.endpoint, effort: row.effort, status,
      name: model?.name, provider: model?.provider, modelVersion: recorded?.evaluation?.modelVersion,
      recordedSource: recorded?.source, recordedSourceUrl: recorded?.sourceUrl, incomingSource: row.source,
      score, cost,
      // taskMinutes is a different metric. A numeric time in a file is not
      // evidence of a comparable historic latency on this ranking.
      incomingLatencyMs: { ...row.latencyMs },
    };
  });
  return { library, id: work.id, version: work.version, costUnit: review.costUnit, rows, counts };
}

export type EvaluationDiff = ReturnType<typeof previewEvaluationDiff>;
