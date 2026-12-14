import { joinedBoard } from "./studio-small-recovery";
import { useProviderLogoWrites } from "../../use-provider-logo-writes";
import { useRef, useState } from "react";
import type { RankingDataset } from "../../../../shared/ranking";
import { browserLeaderboards, type LeaderboardStorage } from "../../leaderboard-storage";
import { useBoardCommands, useRankingBoards, type StoreUpdate, type StoreWrite } from "../../_leaderboards/use-ranking-boards";
import { useStudioRankingSaves } from "./studio-ranking-saves";
import { useRankingUndo } from "../../use-ranking-undo";

export function useStudioRankingEditor(example: RankingDataset, storage: LeaderboardStorage = browserLeaderboards) {
  const { store, activeBoard: storedBoard } = useRankingBoards(example, storage);
  const boardId = storedBoard.id;
  const logoWrites = useProviderLogoWrites();
  const [error, setError] = useState("");
  const writes = useRef(new Map<string, Set<StoreWrite>>());
  const undo = useRankingUndo(boardId, updateStore);
  const {
    saves, recoveries, recover, currentDataset, patchDataset, editText, flushText, setProviderColor, retry, discard, pendingWrite, flushAll, draftFor, hasUnsavedData,
  } = useStudioRankingSaves(example, storedBoard, undo.record, setError, storage);
  const activeSave = saves.get(boardId);
  const activeBoard = activeSave?.draft.colors ? { ...storedBoard, customColors: activeSave.draft.colors.draft } : storedBoard;
  const dataset = activeSave?.draft.dataset ?? activeBoard.dataset;

  function numberScope() {
    const session = joinedBoard(storage, boardId);
    if (session) return { library: session.library, kind: "ranking" as const, id: boardId, version: session.current.version };
  }

  function write(id: string, update: StoreUpdate, onFailure: (message: string) => void): StoreWrite {
    const waiting = writes.current.get(id) ?? new Set<StoreWrite>();
    const result = storage.update(example, update).catch(issue => {
      onFailure(issue instanceof Error ? issue.message : String(issue));
      return null;
    });
    waiting.add(result);
    writes.current.set(id, waiting);
    return result.finally(() => {
      waiting.delete(result);
      if (!waiting.size) writes.current.delete(id);
    });
  }

  function updateStore(update: StoreUpdate): StoreWrite {
    setError("");
    return write(boardId, update, setError);
  }

  function writesFor(id: string): StoreWrite[] {
    const other = [...(writes.current.get(id) ?? [])];
    const data = pendingWrite(id);
    return data ? [...other, data] : other;
  }

  function pendingSaves(): Promise<boolean>[] {
    const outstanding = [...writes.current.values()].flatMap(group => [...group].map(job => job.then(state => state !== null)));
    return [...logoWrites.pendingSaves(), ...flushAll(), ...outstanding, ...commands.pendingChange(), ...undo.pendingChange()];
  }

  function rowExists(id: string, rowId: string) {
    const saved = storage.load(example, "").boards.find(board => board.id === id);
    if (!saved) return false;
    const draft = draftFor(id);
    if (draft && !draft.base.models.some(row => row.rowId === rowId)) {
      return draft.dataset.models.some(row => row.rowId === rowId);
    }
    return saved.dataset.models.some(row => row.rowId === rowId);
  }

  const commands = useBoardCommands(example, store, update => {
    flushText();
    return updateStore(update);
  });

  function duplicateRanking() {
    flushText();
    const pending = writesFor(boardId);
    return pending.length ? commands.duplicateAfter(pending) : commands.duplicateRanking();
  }

  return {
    ...commands, numberScope, duplicateRanking, logoWrites, store, activeBoard, dataset, currentDataset, saves, recoveries, recover, activeSave, error, setError, undo,
    patchDataset, editText, flushText, retry, discard, rowExists, setProviderColor, writesFor, pendingSaves, hasUnsavedData,
    hasPendingWrites: () => writes.current.size > 0 || logoWrites.pendingSaves().length > 0 ||
      commands.changingBoard || undo.pendingChange().length > 0,
    latestStore: () => storage.load(example, ""),
    write,
  };
}

export type StudioRankingEditor = ReturnType<typeof useStudioRankingEditor>;
