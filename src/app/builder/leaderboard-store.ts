import { exampleWorkId } from "../../shared/catalog/ranking-snapshot-data";
import { readDocumentJson, type JsonValue } from "../../shared/document-json";
import {
  readDatasetFields, readLeaderboardColors, readRankingProjectFields, withRankingDirection, type RankingDataset, type RankingProject,
} from "../../shared/ranking";
import { availableGenerationArrow, type GenerationArrow } from "../../shared/ranking-presentation";
import { sameRankingValue } from "./ranking-merge";

export type { GenerationArrow, WatermarkPosition } from "../../shared/ranking-presentation";

export const disabledGenerationArrow: Readonly<GenerationArrow> = { enabled: false, from: "", to: "" };

export function assignNewRowIds(dataset: RankingDataset): RankingDataset {
  if (dataset.models.every(({ rowId }) => rowId !== undefined)) return dataset;
  return { ...dataset, models: dataset.models.map((model) => model.rowId === undefined ? { ...model, rowId: crypto.randomUUID() } : model) };
}

export function assignLegacyRowIds(dataset: RankingDataset): RankingDataset {
  if (dataset.models.every(({ rowId }) => rowId !== undefined)) return dataset;
  const reserved = new Set(dataset.models.map(({ rowId }) => rowId));
  return {
    ...dataset,
    models: dataset.models.map((model, index) => {
      if (model.rowId !== undefined) return model;
      let rowId = `legacy-${index}`;
      while (reserved.has(rowId)) rowId = `_${rowId}`;
      return { ...model, rowId };
    }),
  };
}

export interface StoredLeaderboard extends RankingProject {
  id: string;
  updatedAt: string;
}

export interface LeaderboardRecovery {
  raw: string;
  reason: string;
  counts: { readable: number; damaged: number } | null;
}

export interface LeaderboardStoreState {
  directory?: readonly import("../../shared/work-library").WorkSummary[];
  activeId: string;
  boards: StoredLeaderboard[];
  recovery?: LeaderboardRecovery;
  readError?: string;
}

export function createBlankDataset(title: string, metric: string): RankingDataset {
  return {
    title,
    metric,
    sortDirection: "desc",
    source: "自定义榜单",
    sourceUrl: "#",
    models: [],
  };
}

function readStoredDataset(raw: JsonValue | undefined): RankingDataset {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) throw new TypeError("榜单数据必须是对象。");
  const costLabel = typeof raw.costLabel === "string" && raw.costLabel.trim() === "" ? undefined : raw.costLabel;
  return assignLegacyRowIds(readDatasetFields({ ...raw, costLabel }));
}

export function defaultLeaderboardStore(example: RankingDataset, nowIso: string): LeaderboardStoreState {
  const id = exampleWorkId(example);
  return {
    activeId: id,
    boards: [{ id, updatedAt: nowIso, dataset: assignLegacyRowIds(withRankingDirection(example)), customColors: {} }],
  };
}

/** Inspect a backup without substituting the example when no original work can be recovered. */
export function inspectLeaderboardArchive(record: JsonValue, nowIso: string) {
  if (record === null || typeof record !== "object" || Array.isArray(record)) {
    throw new TypeError("榜单存储必须是对象。");
  }
  if (!Array.isArray(record.boards) || !record.boards.length) {
    throw new TypeError("榜单存储缺少榜单列表。");
  }

  const validBoards: StoredLeaderboard[] = [];
  const damagedBoards: string[] = [];
  const seenIds = new Set<string>();
  for (const [index, entry] of record.boards.entries()) {
    try {
      if (entry === null || typeof entry !== "object" || Array.isArray(entry)) throw new TypeError("榜单条目必须是对象。");
      if (typeof entry.id !== "string" || !entry.id.trim()) throw new TypeError("榜单 ID 为空。");
      const id = entry.id.trim();
      if (seenIds.has(id)) throw new TypeError(`榜单 ID「${id}」重复。`);
      const dataset = readStoredDataset(entry.dataset);
      validBoards.push({
        id,
        updatedAt: typeof entry.updatedAt === "string" ? entry.updatedAt : nowIso,
        ...readRankingProjectFields(entry, dataset),
      });
      seenIds.add(id);
    } catch (issue) {
      damagedBoards.push(`第 ${index + 1} 张榜单：${issue instanceof Error ? issue.message : String(issue)}`);
    }
  }

  const preferred = validBoards.findIndex(board => board.id === record.activeId);
  return { boards: validBoards, issues: damagedBoards, selectedIndex: Math.max(0, preferred) };
}

export type LeaderboardArchive = ReturnType<typeof inspectLeaderboardArchive>;

export function parseLeaderboardStore(example: RankingDataset, nowIso: string, raw: string | null): LeaderboardStoreState {
  const fallback = defaultLeaderboardStore(example, nowIso);
  if (raw === null) return fallback;
  try {
    const record = readDocumentJson(raw);
    const { boards: validBoards, issues: damagedBoards, selectedIndex } = inspectLeaderboardArchive(record, nowIso);
    const boards = validBoards.length ? validBoards : fallback.boards;
    const activeId = boards[selectedIndex].id;
    const recovery = damagedBoards.length ? {
      raw, reason: damagedBoards.join("；"), counts: { readable: validBoards.length, damaged: damagedBoards.length },
    } : undefined;
    return { activeId, boards, recovery };
  } catch (issue) {
    return { ...fallback, recovery: { raw, reason: issue instanceof Error ? issue.message : String(issue), counts: null } };
  }
}

/** The example displayed for an unreadable store must never replace the original contents. */
export function readableLeaderboards(current: LeaderboardStoreState, expectedRaw: string): LeaderboardStoreState {
  if (current.readError) throw new Error(current.readError);
  if (!current.recovery || current.recovery.raw !== expectedRaw) {
    throw new Error("本地榜单已变化，请核对最新内容后再恢复。");
  }
  const counts = current.recovery.counts;
  if (!counts || !counts.damaged || !counts.readable || counts.readable !== current.boards.length) {
    throw new Error("没有可直接恢复的榜单，原件已保留。请下载原件核对数据。");
  }
  return { activeId: current.activeId, boards: current.boards };
}

export function createBoard(
  state: LeaderboardStoreState,
  dataset: RankingDataset,
  id: string,
  nowIso: string,
): LeaderboardStoreState {
  return createRankingProject(state, { dataset, customColors: {} }, id, nowIso);
}

export function createRankingProject(
  state: LeaderboardStoreState, project: RankingProject, id: string, nowIso: string,
): LeaderboardStoreState {
  const dataset = assignNewRowIds(withRankingDirection(project.dataset));
  const board: StoredLeaderboard = {
    id, updatedAt: nowIso, ...readRankingProjectFields(project, dataset),
  };
  return { activeId: id, boards: [...state.boards, board] };
}

export function duplicateBoard(
  state: LeaderboardStoreState,
  sourceId: string,
  id: string,
  nowIso: string,
): LeaderboardStoreState {
  const source = state.boards.find((board) => board.id === sourceId);
  if (!source) throw new Error("要复制的榜单已删除。");
  return createRankingCopy(state, source, id, nowIso);
}

export function createRankingCopy(
  state: LeaderboardStoreState, source: RankingProject, id: string, nowIso: string,
): LeaderboardStoreState {
  if (!source.dataset.title.trim()) throw new Error("请先填写榜单标题，再另存副本。");
  const occupiedTitles = new Set(state.directory
    ? state.directory.map(item => item.title.trim().normalize())
    : state.boards.map(board => board.dataset.title.trim().normalize()));
  let number = 1;
  let title: string;
  do {
    const suffix = number === 1 ? "（副本）" : `（副本 ${number}）`;
    const prefix = source.dataset.title.trim().slice(0, 100 - suffix.length).replace(/[\uD800-\uDBFF]$/u, "");
    title = prefix + suffix;
    number += 1;
  } while (occupiedTitles.has(title.normalize()));
  const dataset = { ...source.dataset, title, models: source.dataset.models.map(model => ({ ...model })) };
  return createRankingProject(state, { ...source, dataset }, id, nowIso);
}

export function updateBoardDataset(
  state: LeaderboardStoreState,
  boardId: string,
  dataset: RankingDataset,
  nowIso: string,
): LeaderboardStoreState {
  if (!state.boards.some(board => board.id === boardId)) throw new Error("要编辑的榜单已删除。");
  const nextDataset = assignNewRowIds(withRankingDirection(dataset));
  return {
    activeId: state.activeId,
    boards: state.boards.map((board) => board.id !== boardId ? board : {
      ...board,
      dataset: nextDataset,
      updatedAt: nowIso,
      generationArrow: board.generationArrow && availableGenerationArrow(board.generationArrow, nextDataset),
    }),
  };
}

export function updateBoardCustomColors(
  state: LeaderboardStoreState,
  boardId: string,
  customColors: Record<string, string>,
  nowIso: string,
): LeaderboardStoreState {
  if (!state.boards.some(board => board.id === boardId)) throw new Error("要设置配色的榜单已删除。");
  return {
    activeId: state.activeId,
    boards: state.boards.map((board) =>
      board.id === boardId ? { ...board, customColors: readLeaderboardColors(customColors), updatedAt: nowIso } : board,
    ),
  };
}

/** Compare the clicked board with the current locked snapshot before removing it. */
export function deleteBoard(state: LeaderboardStoreState, expected: StoredLeaderboard): LeaderboardStoreState {
  const target = state.boards.find(board => board.id === expected.id);
  if (!target) throw new Error("该榜单已在另一个标签页删除。");
  if (state.boards.length < 2) throw new Error("仅剩一张榜单，已保留当前作品。");
  if (state.activeId !== target.id || !sameRankingValue(target, expected)) {
    throw new Error("榜单已变化，请核对最新内容后再删除。");
  }
  const remaining = state.boards.filter(board => board.id !== target.id);
  return { activeId: remaining[0].id, boards: remaining };
}


export interface RemovedBoard {
  board: StoredLeaderboard;
  index: number;
}

export function restoreRemovedBoard(state: LeaderboardStoreState, { board, index }: RemovedBoard): LeaderboardStoreState {
  if (state.boards.some(current => current.id === board.id)) throw new Error("该榜单已存在，请先在作品列表中核对。");
  return {
    activeId: board.id,
    boards: [...state.boards.slice(0, index), board, ...state.boards.slice(index)],
  };
}
