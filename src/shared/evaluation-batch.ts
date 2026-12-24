import type { EvaluationMapping } from "./evaluation-import";
import type { Quantity, QuantityReview, QuantitySettings } from "./evaluation-quantities";

export const evaluationBatchRoute = "/evaluation-batches";
export type EvaluationField = "score" | "cost" | "latencyMs";
export interface EvaluationChoice {
  rowId: string;
  field: EvaluationField;
  override?: boolean;
}
export interface EvaluationTarget {
  review: QuantityReview;
  mapping: EvaluationMapping;
  settings: QuantitySettings;
  format: "csv" | "json";
  fileDigest: string;
  conversionConfirmed: boolean;
  accept: EvaluationChoice[];
}
export interface EvaluationBatch {
  library: string;
  batchId: string;
  targets: EvaluationTarget[];
}
export interface EvaluationUndo {
  library: string;
  operationId: string;
  baseVersion: number;
}
export interface EvaluationCell {
  rowId: string;
  endpoint: string;
  effort: string;
  line: number;
  field: EvaluationField;
  source: string;
  // null means that there is no preceding independent measurement. It
  // never encodes "not evaluated", "missing" or a measured numeric zero.
  before: Quantity | null;
  incoming: Quantity | null;
  original?: Quantity;
  accepted: boolean;
  projected: boolean;
  reason: "applied" | "recorded" | "keep" | "unchanged" | "addition" | "conflict" | "reverted";
}
export interface EvaluationTargetReceipt {
  id: string;
  baseVersion: number;
  acceptedVersion: number | null;
  fileDigest: string;
  format: "csv" | "json";
  mapping: EvaluationMapping;
  settings: QuantitySettings;
  cells: EvaluationCell[];
}
export interface EvaluationReceipt {
  batchId: string;
  kind: "import" | "undo";
  undoOf?: string;
  /** Present only on new reversals; legacy sealed receipts lack this marker. */
  undoBinding?: "participant-v1";
  createdAt: string;
  requestDigest: string;
  targets: EvaluationTargetReceipt[];
}
export interface EvaluationUndoPreview {
  batchId: string;
  id: string;
  baseVersion: number;
  cells: EvaluationCell[];
  undone: boolean;
}

// Same preimage on client and server. Bind an undo to its route, not just the
// version; exclude only the operation nonce so an exact retry can rediscover
// the original receipt even when a new nonce was generated.
export function evaluationRequestText(input: EvaluationBatch | EvaluationUndo, undoOf?: string, id?: string) {
  const value = "targets" in input ? { library: input.library, targets: input.targets } :
    { library: input.library, baseVersion: input.baseVersion, undoOf, id };
  return JSON.stringify(value, (_, item) => item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
}
