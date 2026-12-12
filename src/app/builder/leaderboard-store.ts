import { readDataset, readLeaderboardColors, type RankingDataset, type StudioPreview } from "../../shared/ranking";

export type WatermarkPosition = "left" | "center" | "right";

export interface GenerationArrow {
  enabled: boolean;
  from: string;
  to: string;
}

export const disabledGenerationArrow: Readonly<GenerationArrow> = { enabled: false, from: "", to: "" };

function availableGenerationArrow(arrow: GenerationArrow, dataset: RankingDataset): GenerationArrow {
  const rowIds = new Set(dataset.models.map(({ rowId }) => rowId));
  const from = rowIds.has(arrow.from) ? arrow.from : "";
  const to = arrow.to !== from && rowIds.has(arrow.to) ? arrow.to : "";
  return { ...arrow, from, to };
}

function readGenerationArrow(value: unknown, dataset: RankingDataset): GenerationArrow | undefined {
  if (value === undefined) return undefined;
  if (value === null || typeof value !== "object" ||
    !("enabled" in value) || typeof value.enabled !== "boolean" ||
    !("from" in value) || typeof value.from !== "string" ||
    !("to" in value) || typeof value.to !== "string") {
    throw new TypeError("代际箭头必须包含开关、旧版行 ID 和新版行 ID。");
  }
  return availableGenerationArrow({ enabled: value.enabled, from: value.from, to: value.to }, dataset);
}

function assignNewRowIds(dataset: RankingDataset): RankingDataset {
  if (dataset.models.every(({ rowId }) => rowId !== undefined)) return dataset;
  return { ...dataset, models: dataset.models.map((model) => model.rowId === undefined ? { ...model, rowId: crypto.randomUUID() } : model) };
}

function assignLegacyRowIds(dataset: RankingDataset): RankingDataset {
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

function parseWatermarkPosition(value: unknown): WatermarkPosition | undefined {
  if (value === undefined || value === "left" || value === "center" || value === "right") return value;
  throw new TypeError("水印位置必须为左侧、居中或右侧。");
}

export interface StoredLeaderboard {
  id: string;
  updatedAt: string;
  dataset: RankingDataset;
  customColors: Record<string, string>;
  watermarkPosition?: WatermarkPosition;
  generationArrow?: GenerationArrow;
}

export interface LeaderboardStoreState {
  activeId: string;
  boards: StoredLeaderboard[];
  recovery?: { raw: string; reason: string };
  readError?: string;
}

export function createBlankDataset(title: string, metric: string): RankingDataset {
  return {
    title,
    metric,
    source: "自定义榜单",
    sourceUrl: "#",
    models: [],
  };
}

function readStoredDataset(raw: unknown): RankingDataset {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) throw new TypeError("榜单数据必须是对象。");
  const record = raw as Record<string, unknown>;
  const costLabel = typeof record.costLabel === "string" && record.costLabel.trim() === "" ? undefined : record.costLabel;
  return assignLegacyRowIds(readDataset(JSON.stringify({ ...record, costLabel })));
}

export function defaultLeaderboardStore(example: RankingDataset, nowIso: string): LeaderboardStoreState {
  return {
    activeId: "default-example",
    boards: [{ id: "default-example", updatedAt: nowIso, dataset: assignLegacyRowIds(example), customColors: {} }],
  };
}

export function parseLeaderboardStore(example: RankingDataset, nowIso: string, raw: string | null): LeaderboardStoreState {
  const fallback = defaultLeaderboardStore(example, nowIso);
  if (raw === null) return fallback;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new TypeError("榜单存储必须是对象。");
    }
    const record = parsed as Record<string, unknown>;
    if (!Array.isArray(record.boards) || !record.boards.length) {
      throw new TypeError("榜单存储缺少榜单列表。");
    }

    const validBoards: StoredLeaderboard[] = [];
    const damagedBoards: string[] = [];
    const seenIds = new Set<string>();
    for (const [index, item] of record.boards.entries()) {
      try {
        if (item === null || typeof item !== "object" || Array.isArray(item)) throw new TypeError("榜单条目必须是对象。");
        const entry = item as Record<string, unknown>;
        if (typeof entry.id !== "string" || !entry.id.trim()) throw new TypeError("榜单 ID 为空。");
        const id = entry.id.trim();
        if (seenIds.has(id)) throw new TypeError(`榜单 ID「${id}」重复。`);
        seenIds.add(id);
        const dataset = readStoredDataset(entry.dataset);
        validBoards.push({
          id,
          updatedAt: typeof entry.updatedAt === "string" ? entry.updatedAt : nowIso,
          dataset,
          customColors: readLeaderboardColors(entry.customColors),
          watermarkPosition: parseWatermarkPosition(entry.watermarkPosition),
          generationArrow: readGenerationArrow(entry.generationArrow, dataset),
        });
      } catch (issue) {
        damagedBoards.push(`第 ${index + 1} 张榜单：${issue instanceof Error ? issue.message : String(issue)}`);
      }
    }

    const boards = validBoards.length ? validBoards : fallback.boards;
    const activeId = typeof record.activeId === "string" && boards.some((board) => board.id === record.activeId)
      ? record.activeId
      : boards[0].id;
    const recovery = damagedBoards.length ? { raw, reason: damagedBoards.join("；") } : undefined;
    return { activeId, boards, recovery };
  } catch (issue) {
    return { ...fallback, recovery: { raw, reason: issue instanceof Error ? issue.message : String(issue) } };
  }
}

export function createBoard(
  state: LeaderboardStoreState,
  dataset: RankingDataset,
  id: string,
  nowIso: string,
): LeaderboardStoreState {
  const nextBoard: StoredLeaderboard = { id, updatedAt: nowIso, dataset: assignNewRowIds(dataset), customColors: {} };
  return {
    activeId: id,
    boards: [...state.boards, nextBoard],
  };
}

export function duplicateBoard(
  state: LeaderboardStoreState,
  sourceId: string,
  id: string,
  nowIso: string,
): LeaderboardStoreState {
  const source = state.boards.find((board) => board.id === sourceId);
  if (!source) throw new Error("要复制的榜单已删除。");
  const occupiedTitles = new Set(state.boards.map(board => board.dataset.title.trim().normalize()));
  let number = 1;
  let title: string;
  do {
    const suffix = number === 1 ? "（副本）" : `（副本 ${number}）`;
    const prefix = source.dataset.title.trim().slice(0, 100 - suffix.length).replace(/[\uD800-\uDBFF]$/u, "");
    title = prefix + suffix;
    number += 1;
  } while (occupiedTitles.has(title.normalize()));
  const copy: StoredLeaderboard = {
    id,
    updatedAt: nowIso,
    dataset: {
      ...source.dataset,
      title,
      models: source.dataset.models.map((model) => ({ ...model })),
    },
    customColors: { ...source.customColors },
    watermarkPosition: source.watermarkPosition,
    generationArrow: source.generationArrow,
  };
  return {
    activeId: id,
    boards: [...state.boards, copy],
  };
}

export function updateBoardDataset(
  state: LeaderboardStoreState,
  boardId: string,
  dataset: RankingDataset,
  nowIso: string,
): LeaderboardStoreState {
  const nextDataset = assignNewRowIds(dataset);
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

export function updateBoardStudioPreview(
  state: LeaderboardStoreState,
  boardId: string,
  patch: Partial<StudioPreview>,
  nowIso: string,
): LeaderboardStoreState {
  const board = state.boards.find(item => item.id === boardId);
  if (!board) throw new Error("要保存预览设置的榜单已删除。");

  const before: StudioPreview = board.dataset.studioPreview ?? { view: "index" };
  const next = { ...before, ...patch };
  if (before.view === next.view && before.budgetLimit === next.budgetLimit && before.scoreSuffix === next.scoreSuffix) return state;
  const studioPreview = next.view === "index" && next.budgetLimit === undefined && !next.scoreSuffix ? undefined : next;
  return {
    ...state,
    boards: state.boards.map(item => item.id === boardId
      ? { ...item, updatedAt: nowIso, dataset: { ...item.dataset, studioPreview } }
      : item),
  };
}

export function updateBoardGenerationArrow(
  state: LeaderboardStoreState,
  boardId: string,
  patch: Partial<GenerationArrow>,
  nowIso: string,
): LeaderboardStoreState {
  if (!state.boards.some((board) => board.id === boardId)) throw new Error("要设置代际箭头的榜单已删除。");
  return {
    activeId: state.activeId,
    boards: state.boards.map((board) => board.id !== boardId ? board : {
      ...board,
      updatedAt: nowIso,
      generationArrow: availableGenerationArrow({ ...(board.generationArrow ?? disabledGenerationArrow), ...patch }, board.dataset),
    }),
  };
}

export function updateBoardCustomColors(
  state: LeaderboardStoreState,
  boardId: string,
  customColors: Record<string, string>,
  nowIso: string,
): LeaderboardStoreState {
  return {
    activeId: state.activeId,
    boards: state.boards.map((board) =>
      board.id === boardId ? { ...board, customColors: readLeaderboardColors(customColors), updatedAt: nowIso } : board,
    ),
  };
}

export function updateBoardWatermarkPosition(
  state: LeaderboardStoreState,
  boardId: string,
  watermarkPosition: WatermarkPosition,
  nowIso: string,
): LeaderboardStoreState {
  return {
    activeId: state.activeId,
    boards: state.boards.map((board) =>
      board.id === boardId ? { ...board, watermarkPosition, updatedAt: nowIso } : board,
    ),
  };
}

export function deleteBoard(
  state: LeaderboardStoreState,
  boardId: string,
  fallbackExample: RankingDataset,
  nowIso: string,
): LeaderboardStoreState {
  const remaining = state.boards.filter((board) => board.id !== boardId);
  if (!remaining.length) {
    return defaultLeaderboardStore(fallbackExample, nowIso);
  }
  const activeId = state.activeId === boardId ? remaining[0].id : state.activeId;
  return { activeId, boards: remaining };
}
