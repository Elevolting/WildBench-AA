import type { RankingCreateIntent } from "../studio/ranking-create";
import type { RankingImport } from "../studio/ranking-import";
import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { RankingDataset, RankingProject } from "../../../shared/ranking";
import { browserLeaderboards, type LeaderboardStorage } from "../leaderboard-storage";
import { projectMenuLabels } from "../project-menu-labels";
import { useUnsavedWarning } from "../use-unsaved-warning";
import {
  createRankingCopy, createRankingProject, defaultLeaderboardStore, deleteBoard, duplicateBoard, restoreRemovedBoard, type RemovedBoard,
  type LeaderboardStoreState,
} from "../leaderboard-store";

export type StoreUpdate = (previous: LeaderboardStoreState) => LeaderboardStoreState;
export type StoreWrite = Promise<LeaderboardStoreState | null>;

export function draftCopy(sourceId: string, project: RankingProject) {
  return Object.assign((previous: LeaderboardStoreState) =>
    createRankingCopy(previous, project, crypto.randomUUID(), new Date().toISOString()),
  { rankingCreate: { action: "draft-copy" as const, sourceId, project } });
}

export function selectedBoard(store: LeaderboardStoreState) {
  const board = store.boards.find(item => item.id === store.activeId);
  if (!board) throw new Error("所选榜单已删除，请重新选择。");
  return board;
}

export function useRankingBoards(example: RankingDataset, storage: LeaderboardStorage = browserLeaderboards) {
  const serverSnapshot = useMemo(() => defaultLeaderboardStore(example, ""), [example]);
  const store = useSyncExternalStore(storage.subscribe, () => storage.load(example, ""), () => serverSnapshot);
  return { store, activeBoard: selectedBoard(store) };
}

export function useBoardCommands(
  example: RankingDataset, store: LeaderboardStoreState, commit: (update: StoreUpdate) => StoreWrite,
) {
  const activeBoard = selectedBoard(store);
  const [removed, setRemoved] = useState<(RemovedBoard & { label: string }) | null>(null);
  const pending = useRef<StoreWrite | null>(null);
  const [changingBoard, setChangingBoard] = useState(false);
  useUnsavedWarning(changingBoard);

  async function run(command: () => StoreWrite): StoreWrite {
    if (pending.current) return null;
    setChangingBoard(true);
    try {
      const job = command();
      pending.current = job;
      return await job;
    } finally {
      pending.current = null;
      setChangingBoard(false);
    }
  }

  function changeBoard(update: StoreUpdate) {
    return run(() => commit(update));
  }

  async function deleteRanking() {
    const index = store.boards.indexOf(activeBoard);
    const saved = await changeBoard(previous => deleteBoard(previous, activeBoard));
    if (saved) {
      const labels = projectMenuLabels(store.boards.map(board => board.dataset.title));
      setRemoved({ board: activeBoard, index, label: labels[index] });
    }
    return saved;
  }

  async function restoreRemoved() {
    if (!removed) return;
    const saved = await changeBoard(previous => restoreRemovedBoard(previous, removed));
    if (saved) setRemoved(null);
  }

  function duplicate(previous: LeaderboardStoreState) {
    return duplicateBoard(previous, activeBoard.id, crypto.randomUUID(), new Date().toISOString());
  }

  function createRanking(project: RankingProject | undefined, rankingImport?: RankingImport, action: "blank" | "preset" | "archive" = "preset") {
    // Preserve the ordinary queue and navigation guards. Never fall back to a
    // new board (or browser storage) for a pinned work-library operation.
    if (rankingImport) return changeBoard(Object.assign(() => {
      throw new Error("请重新加入原工作库后确认。");
    }, { rankingImport }));
    if (!project) throw new Error("未找到导入的榜单。");
    return changeBoard(Object.assign((previous: LeaderboardStoreState) =>
      createRankingProject(previous, project, crypto.randomUUID(), new Date().toISOString()),
    { rankingCreate: { action, project } }));
  }

  function switchRanking(id: string) {
    return changeBoard(previous => {
      if (!(previous.directory ?? previous.boards).some(board => board.id === id)) throw new Error("所选榜单已删除，请重新选择。");
      return previous.activeId === id ? previous : { ...previous, activeId: id };
    });
  }

  return {
    changingBoard,
    pendingChange: () => pending.current ? [pending.current.then(result => result !== null)] : [],
    switchRanking,
    createRanking,
    verifyCreation: (intent: RankingCreateIntent) => changeBoard(Object.assign(() => {
      throw new Error("请重新加入原工作库核对。");
    }, { rankingVerify: intent })),
    copyProject: (project: RankingProject, sourceId: string) => changeBoard(draftCopy(sourceId, project)),
    duplicateRanking: () => changeBoard(Object.assign(duplicate, { rankingCreate: { action: "duplicate" } })),
    duplicateAfter: (writes: readonly StoreWrite[]) => run(async () => {
      if ((await Promise.all(writes)).includes(null)) return null;
      return commit(Object.assign(duplicate, { rankingCreate: { action: "duplicate" } }));
    }),
    deleteRanking, removed, restoreRemoved, dismissRemoved: () => setRemoved(null),
    restoreExample: () => createRanking({ dataset: { ...example, title: ("示例 · " + example.title).slice(0, 100) }, customColors: {} }),
  };
}
