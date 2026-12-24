import type { OfflineAnnotation, OfflineReview } from "./offline-review";

export interface ReviewRow {
  rowId: string;
  label: string;
  status: "ready" | "missing" | "changed";
}

export interface ReviewState {
  library: string;
  id: string;
  kind: "ranking" | "matrix";
  version: number;
  digest: string;
  head: number;
  rows: ReviewRow[];
  accepted: (OfflineAnnotation & { revision: number })[];
}

export interface ReviewChoice extends OfflineAnnotation {
  label: string;
  status: ReviewRow["status"] | "accepted" | "conflict" | "unknown";
}

// A public digest is a content identity, not an internal work ID. The caller
// first selects a specific work and publication, even for identical copies.
// A changed score is not itself a changed row: accepting a note never sets it.
export function planReview(state: ReviewState, file: OfflineReview): ReviewChoice[] {
  if (state.version !== file.version || state.digest !== file.snapshotSha256) {
    throw new TypeError("批注的发布版本或快照摘要与当前选择不符，请核对作品和快照。");
  }
  const rows = new Map(state.rows.map(row => [row.rowId, row]));
  const previous = new Map(state.accepted.map(note => [note.id, note]));
  return file.annotations.map(note => {
    const row = rows.get(note.rowId);
    const prior = previous.get(note.id);
    const status = prior ? (prior.rowId === note.rowId && prior.text === note.text ? "accepted" : "conflict")
      : row?.status ?? "unknown";
    return { ...note, label: row?.label ?? note.rowId, status };
  });
}
