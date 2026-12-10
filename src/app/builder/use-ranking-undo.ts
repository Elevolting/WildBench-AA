import { useRef, useState } from "react";
import { duplicateBoard, updateBoardDataset, type LeaderboardStoreState } from "./leaderboard-store";
import { previewRankingUndo, type RankingEdit } from "./leaderboard-undo";

interface History {
  edits: RankingEdit[];
  available: number;
}

interface UndoRequest {
  boardId: string;
  edits: RankingEdit[];
}

const empty: History = { edits: [], available: 0 };

type UpdateStore = (update: (state: LeaderboardStoreState) => LeaderboardStoreState) => Promise<LeaderboardStoreState | null>;

export function useRankingUndo(boardId: string, updateStore: UpdateStore) {
  const [histories, setHistories] = useState<Record<string, History>>({});
  const [conflict, setConflict] = useState<UndoRequest | null>(null);
  const lastWrite = useRef({ id: "", at: 0 });
  const busy = useRef(false);
  const history = histories[boardId] ?? empty;

  function breakGroup() {
    lastWrite.current = { id: "", at: 0 };
  }

  function record(id: string, edit: RankingEdit) {
    const at = Date.now();
    const group = lastWrite.current.id === id && at - lastWrite.current.at <= 700;
    lastWrite.current = { id, at };
    setConflict(current => current?.boardId === id ? null : current);
    setHistories(current => {
      const previous = current[id] ?? empty;
      const last = previous.edits.at(-1);
      // An intervening external write starts a separate undo step.
      const next = group && previous.available > 0 && last?.after === edit.before
        ? { edits: [...previous.edits.slice(0, -1), { before: last.before, after: edit.after }], available: previous.available }
        : { edits: [...previous.edits, edit], available: Math.min(20, previous.available + 1) };
      return { ...current, [id]: next };
    });
  }

  function consume(request: UndoRequest) {
    setHistories(current => {
      const previous = current[request.boardId] ?? empty;
      const removed = new Set(request.edits);
      const edits = previous.edits.filter(edit => !removed.has(edit));
      const available = previous.available === 0 ? 0 : previous.edits.slice(-previous.available).filter(edit => !removed.has(edit)).length;
      return { ...current, [request.boardId]: { edits, available } };
    });
    setConflict(null);
  }

  async function apply(request: UndoRequest) {
    if (!request.edits.length || busy.current) return;
    busy.current = true;
    breakGroup();
    let blocked = false;
    try {
      const saved = await updateStore(state => {
        const board = state.boards.find(item => item.id === request.boardId);
        if (!board) throw new Error("无法撤销，该榜单已被删除。");
        const preview = previewRankingUndo(request.edits, board.dataset);
        blocked = preview.conflict;
        if (blocked) return state;
        return updateBoardDataset(state, board.id, preview.value, new Date().toISOString());
      });
      if (saved && blocked) setConflict(request);
      else if (saved) consume(request);
    } finally {
      busy.current = false;
    }
  }

  async function saveCopy() {
    if (!conflict || conflict.boardId !== boardId || busy.current) return;
    busy.current = true;
    try {
      const saved = await updateStore(state => {
        const board = state.boards.find(item => item.id === conflict.boardId);
        if (!board) throw new Error("无法另存撤销版本，原榜单已被删除。");
        const proposal = previewRankingUndo(conflict.edits, board.dataset).value;
        const now = new Date().toISOString();
        const copy = duplicateBoard(state, board.id, crypto.randomUUID(), now);
        const title = proposal.title.slice(0, 94) + "（撤销副本）";
        return updateBoardDataset(copy, copy.activeId, { ...proposal, title }, now);
      });
      if (saved) consume(conflict);
    } finally {
      busy.current = false;
    }
  }

  return {
    count: history.available,
    canRevert: history.edits.length > 0,
    conflict: conflict?.boardId === boardId,
    record,
    breakGroup,
    undo: () => apply({ boardId, edits: history.available ? history.edits.slice(-1) : [] }),
    revertAll: () => apply({ boardId, edits: history.edits }),
    saveCopy,
    keepCurrent: () => setConflict(null),
  };
}
