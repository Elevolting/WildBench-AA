import { useRef, useState } from "react";
import type { RankingUndo } from "./studio/sample-library";
import { createRankingProject, type LeaderboardStoreState } from "./leaderboard-store";
import { captureRankingRedo, previewBoardRedo, previewBoardUndo, type RankingEdit, type RankingRedo } from "./leaderboard-undo";
import { warnUntilSaved } from "./use-unsaved-warning";
import {
  acknowledgeRankingRedo, acknowledgeRankingUndo, consumeRankingHistory, emptyRankingHistory, recordRankingHistory, type RankingHistory,
} from "./studio/_ranking/studio-ranking-history";

interface UndoRequest {
  boardId: string;
  edits: readonly RankingEdit[];
}

type UpdateStore = (update: (state: LeaderboardStoreState) => LeaderboardStoreState) => Promise<LeaderboardStoreState | null>;

export function useRankingUndo(boardId: string, updateStore: UpdateStore) {
  const [histories, setHistories] = useState<ReadonlyMap<string, RankingHistory>>(() => new Map());
  const [unconfirmed, setUnconfirmed] = useState<ReadonlyMap<RankingEdit, { intent: RankingUndo; inverted?: RankingRedo }>>(() => new Map());
  const [redoAttempts, setRedoAttempts] = useState<ReadonlyMap<RankingRedo, RankingUndo>>(() => new Map());
  const [redoNotice, setRedoNotice] = useState<{ board: string; text: string }>();
  const [newer, setNewer] = useState<string>();
  const [applying, setApplying] = useState(false);
  const pending = useRef<Promise<boolean> | null>(null);
  const history = histories.get(boardId) ?? emptyRankingHistory;

  function update(id: string, change: (previous: RankingHistory) => RankingHistory) {
    setHistories(current => new Map(current).set(id, change(current.get(id) ?? emptyRankingHistory)));
  }

  function record(id: string, edits: readonly RankingEdit[]) {
    setNewer(undefined);
    setRedoNotice(undefined);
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
    setRedoNotice(undefined);
    return run(async () => {
      let blocked = false;
      const edit = request.edits[0];
      let inverted = unconfirmed.get(edit)?.inverted;
      const rankingUndo: RankingUndo = { id: request.boardId, attempt: unconfirmed.get(edit)?.intent.attempt };
      const restore = (state: LeaderboardStoreState) => {
        const board = state.boards.find(item => item.id === request.boardId);
        if (!board) throw new Error("无法撤销，该榜单已被删除。");
        const preview = previewBoardUndo(request.edits, board);
        blocked = preview.conflict;
        if (blocked) return state;
        const restored = { ...preview.value, updatedAt: new Date().toISOString() };
        if (single) inverted = captureRankingRedo(edit, board, restored);
        return { ...state, boards: state.boards.map(item => item.id === board.id ? restored : item) };
      };
      const saved = await updateStore(single ? Object.assign(restore, { rankingUndo }) : restore);
      if (single) {
        setNewer(rankingUndo.newer ? request.boardId : undefined);
        setUnconfirmed(previous => {
          const next = new Map(previous);
          if (!saved && rankingUndo.attempt) next.set(edit, { intent: rankingUndo, inverted });
          else next.delete(edit);
          return next;
        });
      }
      if (!saved) return false;
      blocked ||= Boolean(rankingUndo.unproven);
      if (blocked) update(request.boardId, previous => ({ ...previous, group: null, conflict: request.edits }));
      else if (inverted && !rankingUndo.newer) {
        const step = inverted;
        update(request.boardId, previous => acknowledgeRankingUndo(previous, step));
      } else consume(request);
      return !blocked;
    });
  }

  function redo() {
    const step = history.future.at(-1);
    if (!step || history.conflict) return;
    return run(async () => {
      const intent: RankingUndo = { id: boardId, attempt: redoAttempts.get(step)?.attempt };
      let blocked = false;
      const restore = (state: LeaderboardStoreState) => {
        const board = state.boards.find(item => item.id === boardId);
        if (!board) throw new Error("无法重做，该榜单已被删除。");
        const preview = previewBoardRedo(step, board);
        blocked = preview.conflict;
        if (blocked) return state;
        const restored = { ...preview.value, updatedAt: new Date().toISOString() };
        return { ...state, boards: state.boards.map(item => item.id === boardId ? restored : item) };
      };
      const saved = await updateStore(Object.assign(restore, { rankingUndo: intent }));
      setRedoAttempts(previous => {
        const next = new Map(previous);
        if (!saved && intent.attempt) next.set(step, intent);
        else next.delete(step);
        return next;
      });
      if (!saved) return false;
      if (blocked || intent.unproven) {
        setRedoNotice({ board: boardId, text: "榜单已被其他页面修改，重做未执行；当前数据已保留。" });
        return false;
      }
      update(boardId, previous => acknowledgeRankingRedo(previous, step));
      setRedoNotice({ board: boardId, text: intent.newer ? "已核实重做，当前榜单还有更新，已保留最新版本。" : "" });
      return true;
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
    verify: history.edits.some(edit => unconfirmed.has(edit)) || history.future.some(step => redoAttempts.has(step)),
    redoCount: history.future.length,
    redoVerify: history.future.some(step => redoAttempts.has(step)),
    redoNotice: redoNotice?.board === boardId ? redoNotice.text : undefined,
    redo,
    newer: newer === boardId,
    canRevert: history.edits.length > 0,
    conflict: Boolean(history.conflict),
    applying,
    pendingChange: () => pending.current ? [pending.current] : [],
    record,
    undo: () => { if (!history.future.some(step => redoAttempts.has(step))) return apply({ boardId, edits: history.available ? history.edits.slice(-1) : [] }, true); },
    revertAll: () => apply({ boardId, edits: history.edits }),
    saveCopy,
    keepCurrent: () => update(boardId, previous => ({ ...previous, conflict: null })),
  };
}
