import { appendRankingParticipant, type ParticipantAdd } from "../../../../shared/participant-add";
import { joinedBoard } from "./studio-small-recovery";
import { useProviderLogoWrites } from "../../use-provider-logo-writes";
import { useRef, useState } from "react";
import type { RankingDataset } from "../../../../shared/ranking";
import { browserLeaderboards, type LeaderboardStorage } from "../../leaderboard-storage";
import { useBoardCommands, useRankingBoards, type StoreUpdate, type StoreWrite } from "../../_leaderboards/use-ranking-boards";
import { useStudioRankingSaves } from "./studio-ranking-saves";
import type { RankingUndo } from "../sample-library";
import { captureRemovedEndpoints, type RankingEdit } from "../../leaderboard-undo";
import { updateBoardDataset } from "../../leaderboard-store";
import { sameDocumentValue } from "../../../../shared/document-json";
import { applyRankingRectangle, type RankingRectangle } from "./studio-ranking-rectangle";
import { applyRankingRelativeChange, type RankingRelativeRow } from "./studio-ranking-relative-row";
import { useRankingUndo } from "../../use-ranking-undo";

export interface ScopedRankingWrite<Proposal> {
  target: { library: string; id: string; version: number };
  preview?: Proposal;
  receipt?: RankingUndo;
  edit?: RankingEdit;
}

export type RankingRectangleWrite = ScopedRankingWrite<RankingRectangle>;
export type RankingRelativeRowWrite = ScopedRankingWrite<RankingRelativeRow>;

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

  async function commitRows<Proposal>(step: Proposal, action: ScopedRankingWrite<Proposal>,
    transform: (dataset: RankingDataset, proposal: Proposal) => RankingDataset) {
    const session = numberScope(), wanted = action.target;
    if (!session || session.library !== wanted.library || session.id !== wanted.id || boardId !== wanted.id) {
      throw new Error("工作库或作品不同。请回到原榜单重新预览。");
    }
    if (action.receipt?.attempt && action.preview !== step) {
      throw new Error("上次保存回执仍待核对。请核对原预览，不要在回执不明时另改目标。");
    }
    if (!action.receipt?.attempt && (session.version !== wanted.version || writesFor(boardId).length || hasUnsavedData())) {
      throw new Error("榜单版本或待保存数据已变化。请先保存或放弃原编辑，再重新打开操作。");
    }
    if (!action.receipt?.attempt) {
      const current = currentDataset();
      if (sameDocumentValue(transform(current, step), current)) {
        return "unchanged" as const;
      }
    }
    action.preview = step;
    const intent = action.receipt ??= { id: wanted.id, strictBaseVersion: wanted.version };
    setError("");
    let failed = "";
    const result = await write(wanted.id, Object.assign((state: Parameters<StoreUpdate>[0]) => {
      const current = state.boards.find(item => item.id === wanted.id);
      if (state.activeId !== wanted.id || !current) throw new Error("只能批量覆盖已确认的原榜单。");
      const next = transform(current.dataset, step);
      const stateAfter = updateBoardDataset(state, wanted.id, next, new Date().toISOString());
      const savedBoard = stateAfter.boards.find(item => item.id === wanted.id);
      if (!savedBoard) throw new Error("原榜单已不可用，此操作没有写入。");
      action.edit = captureRemovedEndpoints([{ before: current.dataset, after: savedBoard.dataset }], current.generationArrow)[0];
      return stateAfter;
    }, { rankingUndo: intent }), message => { failed = message; });
    if (!result || intent.unproven || !action.edit) {
      throw new Error(failed || "没有核实到本次覆盖回执，未登记新的历史动作。");
    }
    undo.record(wanted.id, [action.edit]);
    return "saved" as const;
  }

  function commitRectangle(step: RankingRectangle, action: RankingRectangleWrite) {
    return commitRows(step, action, (dataset, rectangle) => ({ ...dataset, models: applyRankingRectangle(dataset, rectangle) }));
  }

  function commitParticipantAdd(step:ParticipantAdd,action:ScopedRankingWrite<ParticipantAdd>,sameOwner:()=>boolean) {
    return commitRows(step,action,(dataset,op)=>{
      if(!sameOwner())throw new Error("原榜单或工作库已切换，未添加参评配置。");
      return appendRankingParticipant(dataset,op);
    });
  }

  function commitRelativeRow(step: RankingRelativeRow, action: RankingRelativeRowWrite) {
    return commitRows(step, action, applyRankingRelativeChange);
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
    ...commands, numberScope, commitRectangle, commitRelativeRow, commitParticipantAdd, duplicateRanking, logoWrites, store, activeBoard, dataset, currentDataset, saves, recoveries, recover, activeSave, error, setError, undo,
    patchDataset, editText, flushText, retry, discard, rowExists, setProviderColor, writesFor, pendingSaves, hasUnsavedData,
    hasPendingWrites: () => writes.current.size > 0 || logoWrites.pendingSaves().length > 0 ||
      commands.changingBoard || undo.pendingChange().length > 0,
    latestStore: () => storage.load(example, ""),
    write,
  };
}

export type StudioRankingEditor = ReturnType<typeof useStudioRankingEditor>;
