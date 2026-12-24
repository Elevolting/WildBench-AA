import type { useBatchPartials } from "./studio-matrix-batch-table";
import type { useMatrixDocuments } from "./studio-matrix-documents";
import type { MatrixSession } from "./studio-matrix-session";

type Origin = { library: string; id: string; version: number };
export type MatrixEditorState = ReturnType<typeof matrixEditorState>;

/** Distinguish an editable draft, a publishable snapshot and a verified work for derived copies. */
export function matrixEditorState(session: MatrixSession, docs: ReturnType<typeof useMatrixDocuments>,
    partials: ReturnType<typeof useBatchPartials>) {
  const { joined, draftId, saved, saveStatus, cellFiles, recovery, review, cells, conflict } = session;
  const { creating, pastePending, missing, removed, paste, directionReview, restoringDraft } = docs;
  const { spec, intervalTransfer } = saved.draft;
  const rawOnly = !!intervalTransfer || spec.kind === "baseline" || spec.kind === "cumulative";
  const switching = !!joined && (creating || saveStatus.state === "saving" || pastePending);
  const intervalReceipt = joined?.pendingIntervalReceipt;
  const unavailable = Boolean(missing || removed || saved.issue);
  const blocked = switching || unavailable || saveStatus.state !== "saved";
  const hasInput = partials.hasDraft || !!paste.text.trim();
  const unpublished = Boolean(joined && (switching || intervalReceipt || recovery.files.length ||
    cellFiles.length || saveStatus.state === "failed" || paste.text.trim()));
  const styleBlocked = unpublished || unavailable || conflict || partials.hasDraft;
  const canDerive = Boolean(joined?.version && joined.id === draftId && saved.raw && !styleBlocked &&
    !cells.unmatched.length && !cells.issue && !review && !restoringDraft && !directionReview &&
    !paste.text && saveStatus.state === "saved");

  const origin = joined && { library: joined.library, id: joined.id, version: joined.version };
  function matches(source: Origin) {
    return !!joined && joined.library === source.library && joined.id === source.id && draftId === source.id &&
      joined.version === source.version && session.currentDraft() === saved.draft;
  }
  return {
    session, docs, partials, rawOnly, switching, intervalReceipt, blocked, hasInput,
    unpublished, styleBlocked, canDerive, origin, matches,
  };
}
