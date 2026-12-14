import { evaluationBinding } from "./evaluation-record";
import type { RankingDataset } from "./ranking";

// A synchronous corruption check, not an authorization mechanism. Old records cannot
// furnish a PUT: only Studio's ordinary edit/merge + current library version check can.
export function fingerprint(value: string) {
  let result = 2166136261;
  for (let i = 0; i < value.length; i++) result = Math.imul(result ^ value.charCodeAt(i), 16777619);
  return (result >>> 0).toString(16);
}
export function context(dataset: RankingDataset, changes: readonly { row?: string; field: string }[]) {
  const cells = new Set(changes.map(change => change.row));
  const scores = changes.some(c => !c.row && c.field === "metric");
  const costs = changes.some(c => !c.row && c.field === "costLabel");
  const units = scores || costs || changes.some(c => c.row);
  // A heading edit must not relabel measurements changed since the original draft.
  // Fingerprint the affected column, not the board, and ignore display order.
  const rows = units ? dataset.models.filter(row => cells.has(row.rowId) ||
    (scores && row.score !== null) || (costs && row.cost !== null))
    .sort((a, b) => a.rowId! < b.rowId! ? -1 : a.rowId === b.rowId ? 0 : 1)
    .map(row => [row.rowId, cells.has(row.rowId) ? [row.name, row.provider, row.endpoint, row.serviceTier] : null,
      scores ? row.score : null, costs ? row.cost : null,
      // Older pending drafts must retain their exact pre-evaluation fingerprints.
      ...(row.originalMeasurement?.evaluation ? [evaluationBinding(row)] : [])]) : [];
  return fingerprint(JSON.stringify(units ? [dataset.metric, dataset.costLabel, dataset.sourceUrl, rows] : []));
}

export function validScoreRow(row: unknown): row is string {
  return typeof row === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(row);
}

// Do not turn a local excerpt into a vehicle for paths or source links.
export function validHistoricalMetric(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 50 && value.trim() === value &&
    !/(?:[a-z]:[\\/]|\\\\|(?:^|[\s"（(])\/[^/\s]+\/|file:|data:|https?:|Bearer |[?&](?:key|token|signature)=)/i.test(value) &&
    !Array.from(value).some(ch => ch.charCodeAt(0) < 32);
}
