import { useState } from "react";
import { useMatrixRemovalRecovery } from "../../matrix-recovery";
import { useUnsavedWarning } from "../../use-unsaved-warning";

interface MatrixPasteDraft {
  text: string;
  open: boolean;
  keepMeasures: boolean;
}

const emptyPaste: MatrixPasteDraft = { text: "", open: false, keepMeasures: true };

export function useMatrixPasteDrafts(joined = false) {
  const [drafts, setDrafts] = useState<ReadonlyMap<string | null, MatrixPasteDraft>>(() => new Map());
  const dirty = [...drafts.values()].some(draft => draft.text.trim().length > 0);
  useUnsavedWarning(dirty);
  useMatrixRemovalRecovery(id => Boolean(drafts.get(id)?.text.trim()), joined);

  function read(id: string | null) {
    return drafts.get(id) ?? emptyPaste;
  }

  function change(id: string | null, patch: Partial<MatrixPasteDraft>) {
    setDrafts(current => new Map(current).set(id, { ...(current.get(id) ?? emptyPaste), ...patch }));
  }

  function finish(id: string | null, submitted: MatrixPasteDraft) {
    setDrafts(current => {
      if (current.get(id) !== submitted) return current;
      const next = new Map(current);
      next.delete(id);
      return next;
    });
  }

  function transfer(source: string, target: string) {
    setDrafts(current => {
      const draft = current.get(source);
      if (!draft) return current;
      const next = new Map(current);
      next.delete(source);
      return next.set(target, draft);
    });
  }

  return { dirty, read, change, finish, transfer };
}
