import { useRef, useState } from "react";
import type { RankingUndo } from "./studio/sample-library";
import { createRankingProject, type LeaderboardStoreState } from "./leaderboard-store";
import { previewBoardUndo, type RankingEdit } from "./leaderboard-undo";
import { warnUntilSaved } from "./use-unsaved-warning";
import {
  consumeRankingHistory, emptyRankingHistory, recordRankingHistory, type RankingHistory,
} from "./studio/_ranking/studio-ranking-history";

interface UndoRequest {
  boardId: string;
  edits: readonly RankingEdit[];
}

type UpdateStore = (update: (state: LeaderboardStoreState) => LeaderboardStoreState) => Promise<LeaderboardStoreState | null>;

export function useRankingUndo(boardId: string, updateStore: UpdateStore) {
  const [histories, setHistories] = useState<ReadonlyMap<string, RankingHistory>>(() => new Map());
  const [unconfirmed, setUnconfirmed] = useState<ReadonlyMap<RankingEdit, RankingUndo>>(() => new Map());
  const [newer, setNewer] = useState<string>();
  const [applying, setApplying] = useState(false);
  const pending = useRef<Promise<boolean> | null>(null);
  const history = histories.get(boardId) ?? emptyRankingHistory;

  function update(id: string, change: (previous: RankingHistory) => RankingHistory) {
    setHistories(current => new Map(current).set(id, change(current.get(id) ?? emptyRankingHistory)));
  }

  function record(id: string, edits: readonly RankingEdit[]) {
    setNewer(undefined);
    const at = Date.now();
    update(id, previous => edits.reduce((history, edit) => recordRankingHistory(history, edit, at), previous));
  }

  function consume(request: UndoRequest) {
    update(request.boardId, previous => consumeRankingHistory(previous, request.edits));
  }

  // A successful storage read can still leave a conflicting undo for the user to resolve.
  function run(operation: () => Promise<boolean>) {
    if (pending.current) return;
    // The header awaits this exact promise before checking for unrelated
    // drafts. A layout-effect cleanup can lag behind its successful receipt
    // and incorrectly veto the queued navigation.
    const stopWarning = warnUntilSaved();
    setApplying(true);
    pending.current = operation().finally(() => {
      pending.current = null;
      stopWarning();
      setApplying(false);
    });
    return pending.current;
  }

  function apply(request: UndoRequest, single = false) {
    if (!request.edits.length || (!single && request.edits.some(edit => unconfirmed.has(edit)))) return;
    return run(async () => {
      let blocked = false;
      const edit = request.edits[0];
      const rankingUndo: RankingUndo = { id: request.boardId, attempt: unconfirmed.get(edit)?.attempt };
      const restore = (state: LeaderboardStoreState) => {
        const board = state.boards.find(item => item.id === request.boardId);
        if (!board) throw new Error("无法撤销，该榜单已被删除。");
        const preview = previewBoardUndo(request.edits, board);
        blocked = preview.conflict;
        if (blocked) return state;
        const restored = { ...preview.value, updatedAt: new Date().toISOString() };
        return { ...state, boards: state.boards.map(item => item.id === board.id ? restored : item) };
      };
      const saved = await updateStore(single ? Object.assign(restore, { rankingUndo }) : restore);
      if (single) {
        setNewer(rankingUndo.newer ? request.boardId : undefined);
        setUnconfirmed(previous => {
          const next = new Map(previous);
          if (!saved && rankingUndo.attempt) next.set(edit, rankingUndo);
          else next.delete(edit);
          return next;
        });
      }
      if (!saved) return false;
      blocked ||= Boolean(rankingUndo.unproven);
      if (blocked) update(request.boardId, previous => ({ ...previous, group: null, conflict: request.edits }));
      else consume(request);
      return !blocked;
    });
  }

  function saveCopy() {
    if (!history.conflict) return;
    const conflict = { boardId, edits: history.conflict };
    return run(async () => {
      const fork = (state: LeaderboardStoreState) => {
        const board = state.boards.find(item => item.id === conflict.boardId);
        if (!board) throw new Error("无法另存撤销版本，原榜单已被删除。");
        const proposal = previewBoardUndo(conflict.edits, board).value;
        const title = proposal.dataset.title.slice(0, 94).replace(/[\uD800-\uDBFF]$/u, "") + "（撤销副本）";
        const copy = { ...proposal, dataset: { ...proposal.dataset, title } };
        return createRankingProject(state, copy, crypto.randomUUID(), new Date().toISOString());
      };
      const saved = await updateStore(Object.assign(fork, { rankingUndoCopy: true }));
      if (saved) consume(conflict);
      return saved !== null;
    });
  }

  return {
    count: history.available,
    verify: history.edits.some(edit => unconfirmed.has(edit)),
    newer: newer === boardId,
    canRevert: history.edits.length > 0,
    conflict: Boolean(history.conflict),
    applying,
    pendingChange: () => pending.current ? [pending.current] : [],
    record,
    undo: () => apply({ boardId, edits: history.available ? history.edits.slice(-1) : [] }, true),
    revertAll: () => apply({ boardId, edits: history.edits }),
    saveCopy,
    keepCurrent: () => update(boardId, previous => ({ ...previous, conflict: null })),
  };
}
