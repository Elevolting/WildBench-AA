import { parseRows } from "./delimited-table";
import { MODEL_LABEL_MAX_LENGTH } from "./model-label";
import { readDataset, readLeaderboardColors, type RankedModel, type RankingDataset } from "./model-ranking";
import { PROVIDER_CATALOG } from "./provider-catalog";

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

export interface ParsedTableResult {
  models: RankedModel[];
  warnings: string[];
  metric?: string;
  costLabel?: string;
}

export const LEADERBOARD_STORAGE_KEY = "aa-builder-leaderboards-v2";
const TAB_BOARD_KEY = "aa-builder-active-leaderboard";

export const KNOWN_PROVIDERS: readonly string[] = PROVIDER_CATALOG.map((entry) => entry.name);

export function createBlankDataset(title: string, metric: string): RankingDataset {
  return {
    title,
    metric,
    source: "自定义榜单",
    sourceUrl: "#",
    models: [
      { name: "Claude Fable 5.2 (max)", provider: "Anthropic", score: 65, cost: 26.54, publicApi: true, featured: true },
      { name: "GPT-6.2 Astra (max)", provider: "OpenAI", score: 62, cost: 4, publicApi: true, featured: true },
      { name: "Gemini 4 Neon (xhigh)", provider: "Google", score: 62, cost: 6.44, publicApi: true, featured: true },
    ],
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

function parseLeaderboardStore(example: RankingDataset, nowIso: string, raw: string | null): LeaderboardStoreState {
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

let cachedRaw: string | null = null;
let cachedState: LeaderboardStoreState | undefined;
const listeners = new Set<() => void>();

export function subscribeLeaderboardStore(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function loadLeaderboardStore(example: RankingDataset, nowIso: string): LeaderboardStoreState {
  try {
    const raw = window.localStorage.getItem(LEADERBOARD_STORAGE_KEY);
    const tabId = window.sessionStorage.getItem(TAB_BOARD_KEY);
    if (cachedState && !cachedState.readError && raw === cachedRaw && tabId === cachedState.activeId) return cachedState;
    const shared = parseLeaderboardStore(example, nowIso, raw);
    const activeId = tabId && shared.boards.some(board => board.id === tabId) ? tabId : shared.activeId;
    if (tabId !== activeId) window.sessionStorage.setItem(TAB_BOARD_KEY, activeId);
    cachedRaw = raw;
    cachedState = { ...shared, activeId };
  } catch (issue) {
    const detail = issue instanceof Error ? issue.message : String(issue);
    const readError = `无法读取本地榜单，当前无法保存。请检查浏览器存储权限。 ${detail}`;
    if (cachedState?.readError !== readError) {
      cachedState = { ...(cachedState ?? parseLeaderboardStore(example, nowIso, null)), readError };
    }
  }
  return cachedState;
}

function assertLeaderboardWritable(state: LeaderboardStoreState): void {
  if (state.readError) throw new Error(state.readError);
  if (state.recovery) throw new Error(`请先下载无法完整读取的原始榜单草稿。 ${state.recovery.reason}`);
}

function saveLeaderboardStore(state: LeaderboardStoreState): void {
  if (!state.boards.some(board => board.id === state.activeId)) throw new Error("所选榜单已删除，请重新选择。");
  for (const board of state.boards) {
    readDataset(JSON.stringify(board.dataset));
  }
  const raw = JSON.stringify(state);
  if (state.activeId !== cachedState?.activeId) window.sessionStorage.setItem(TAB_BOARD_KEY, state.activeId);
  window.localStorage.setItem(LEADERBOARD_STORAGE_KEY, raw);
  cachedRaw = raw;
  cachedState = state;
  listeners.forEach((listener) => listener());
}

export function updateLeaderboardStore(
  example: RankingDataset,
  updater: (previous: LeaderboardStoreState) => LeaderboardStoreState,
): Promise<LeaderboardStoreState> {
  if (!navigator.locks) return Promise.reject(new Error("浏览器未提供榜单写入锁。请通过 localhost 或 HTTPS 打开工作台。"));
  return navigator.locks.request(LEADERBOARD_STORAGE_KEY, () => {
    const current = loadLeaderboardStore(example, "");
    assertLeaderboardWritable(current);
    const next = updater(current);
    if (next !== current) saveLeaderboardStore(next);
    return next;
  });
}

function sameValue<T>(left: T, right: T): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function mergeValue<T>(base: T, draft: T, latest: T, label: string): T {
  if (sameValue(base, draft)) return latest;
  if (sameValue(base, latest) || sameValue(draft, latest)) return draft;
  throw new Error(`${label}已在另一个标签页修改。本次输入已保留，可先下载未保存稿，再打开最新榜单核对。`);
}

function mergeFields<T extends object>(base: T, draft: T, latest: T, label: string): T {
  const merged: T = { ...latest };
  const fields = new Set([...Object.keys(base), ...Object.keys(draft)] as (keyof T)[]);
  for (const field of fields) {
    const value = mergeValue(base[field], draft[field], latest[field], label);
    if (value === undefined) delete merged[field];
    else merged[field] = value;
  }
  return merged;
}

export function mergeLeaderboardDataset(base: RankingDataset, draft: RankingDataset, latest: RankingDataset): RankingDataset {
  const { models: baseModels, ...baseFields } = base;
  const { models: draftModels, ...draftFields } = draft;
  const { models: latestModels, ...latestFields } = latest;
  const fields = mergeFields(baseFields, draftFields, latestFields, "榜单信息");
  const identities = (models: RankedModel[]) => models.map(({ rowId, name, provider }) => rowId ?? [name, provider]);
  const indexedRows = (rows: RankedModel[]) => new Map(identities(rows).map((identity, index) => [JSON.stringify(identity), rows[index]]));
  const baseRows = indexedRows(baseModels);
  const draftRows = indexedRows(draftModels);
  const latestRows = indexedRows(latestModels);
  const canMergeRows = baseRows.size === baseModels.length && draftModels.length === baseModels.length && latestModels.length === baseModels.length
    && [...baseRows.keys()].every(key => draftRows.has(key) && latestRows.has(key));
  const order = canMergeRows && mergeValue([...baseRows.keys()], [...draftRows.keys()], [...latestRows.keys()], "模型顺序");
  const models = order
    ? order.map((key, index) => mergeFields(baseRows.get(key)!, draftRows.get(key)!, latestRows.get(key)!, `第 ${index + 1} 行`))
    : mergeValue(baseModels, draftModels, latestModels, "模型列表");
  return { ...fields, models };
}

export function mergeLeaderboardColors(base: Record<string, string>, draft: Record<string, string>, latest: Record<string, string>): Record<string, string> {
  return mergeFields(base, draft, latest, "厂商颜色");
}

export function pastedLeaderboard(dataset: RankingDataset, parsed: ParsedTableResult, mode: "replace" | "append"): RankingDataset {
  return {
    ...dataset,
    ...(mode === "replace" && parsed.metric ? { metric: parsed.metric } : {}),
    ...(mode === "replace" && parsed.costLabel ? { costLabel: parsed.costLabel } : {}),
    models: mode === "replace" ? parsed.models : [...dataset.models, ...parsed.models],
    title: mode === "replace" && dataset.sourceUrl !== "#" ? "自定义榜单" : dataset.title,
    source: mode === "replace" ? "用户导入数据" : "原榜数据与用户导入数据",
    sourceUrl: "#",
  };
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
  const copy: StoredLeaderboard = {
    id,
    updatedAt: nowIso,
    dataset: {
      ...source.dataset,
      title: `${source.dataset.title}（副本）`.slice(0, 100),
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

interface ColumnMap {
  name: number;
  provider: number;
  score: number;
  cost: number;
  publicApi: number;
  featured: number;
}

function detectHeader(cells: readonly string[]): ColumnMap | null {
  if (cells.length === 5 && cells[0] === "排名" && cells[1] === "模型" && cells[2] === "厂商") {
    return { name: 1, provider: 2, score: 3, cost: 4, publicApi: -1, featured: -1 };
  }
  // The Studio CSV uses fixed outer columns and editable metric labels.
  if (cells.length === 5 && cells[0] === "模型" && cells[1] === "厂商" && cells[4] === "公开API") {
    return { name: 0, provider: 1, score: 2, cost: 3, publicApi: 4, featured: -1 };
  }
  if (cells.length >= 3 && parseNumeric(cells[2] ?? "") !== null) return null;

  const lower = cells.map((cell) => cell.toLowerCase().replace(/\s+/g, ""));
  const find = (patterns: readonly RegExp[]): number =>
    lower.findIndex((cell) => patterns.some((pattern) => pattern.test(cell)));

  const name = find([/^(模型|模型名|模型名称|model|modelname|name)$/]);
  const provider = find([/^(厂商|提供商|公司|provider|creator|lab|vendor)$/]);
  const score = find([/^(分数|得分|评分|指数|score|index|rating)$/]);
  if (name === -1 && score === -1) return null;

  return {
    name: name >= 0 ? name : 0,
    provider: provider >= 0 ? provider : 1,
    score: score >= 0 ? score : 2,
    cost: find([/^(?:每任务)?(?:成本|价格|费用|cost|price|usd)(?:[(（][^)）]+[)）])?$/]),
    publicApi: find([/^(api|公开api|publicapi|public_api|api状态)$/]),
    featured: find([/^(精选|推荐|featured)$/]),
  };
}

function parseNumeric(raw: string): number | null {
  const cleaned = raw.replace(/^\$/, "").replace(/,/g, "").trim();
  if (!cleaned) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

function parsePublicApi(raw: string | undefined): boolean | null {
  if (!raw) return null;
  const value = raw.trim().toLowerCase();
  if (!value || value === "null" || value === "-" || value === "—" || value === "未标注") return null;
  if (["true", "1", "yes", "y", "是", "公开", "公开api"].includes(value)) return true;
  if (["false", "0", "no", "n", "否", "无", "无公开api"].includes(value)) return false;
  return null;
}

function parseFeatured(raw: string | undefined): boolean | undefined {
  if (!raw) return undefined;
  const value = raw.trim().toLowerCase();
  if (["true", "1", "yes", "y", "是", "精选"].includes(value)) return true;
  if (["false", "0", "no", "n", "否"].includes(value)) return false;
  return undefined;
}

export function parsePastedTable(rawText: string): ParsedTableResult {
  const rows = parseRows(rawText);
  if (!rows.length) throw new Error("粘贴内容为空，请粘贴至少 1 行模型数据。");
  const detectedHeader = detectHeader(rows[0]);
  const map: ColumnMap = detectedHeader ?? {
    name: 0,
    provider: 1,
    score: 2,
    cost: 3,
    publicApi: 4,
    featured: 5,
  };

  const startIndex = detectedHeader ? 1 : 0;
  if (detectedHeader) {
    const mapped = new Set(Object.values(detectedHeader));
    const extra = rows[0].filter((label, index) => !mapped.has(index) && !(index === 0 && label === "排名"));
    if (extra.length) throw new Error(`无法识别列「${extra.join("、")}」。请调整表头或移除多余列后再导入。`);
  }
  const models: RankedModel[] = [];
  const warnings: string[] = [];

  for (let index = startIndex; index < rows.length; index += 1) {
    const cells = rows[index];

    const name = (cells[map.name] ?? "").trim();
    const provider = (cells[map.provider] ?? "").trim() || "Custom";
    const rawScore = cells[map.score] ?? "";
    const score = parseNumeric(detectedHeader && rows[0][0] === "排名" ? rawScore.split(/\s*±|（\d+ 票）/)[0] : rawScore);

    if (!name || score === null) {
      warnings.push(`第 ${index + 1} 行格式不完整，已跳过。`);
      continue;
    }

    if (name.length > MODEL_LABEL_MAX_LENGTH) {
      throw new RangeError(`第 ${index + 1} 行模型名称及档位超过 ${MODEL_LABEL_MAX_LENGTH} 字符，请缩短后再导入。`);
    }
    const rawCost = map.cost >= 0 ? (cells[map.cost] ?? "").trim() : "";
    let cost: number | null = null;
    if (rawCost && !["-", "—", "null", "n/a", "na", "无"].includes(rawCost.toLowerCase())) {
      const parsedCost = parseNumeric(rawCost);
      if (parsedCost !== null && parsedCost >= 0) {
        cost = parsedCost;
      } else {
        warnings.push(`第 ${index + 1} 行成本无法识别，已留空。`);
      }
    }

    const publicApi = map.publicApi >= 0 ? parsePublicApi(cells[map.publicApi]) : null;
    const featured = map.featured >= 0 ? parseFeatured(cells[map.featured]) : undefined;

    models.push({
      name,
      provider: provider.slice(0, 60),
      score,
      cost,
      publicApi,
      ...(featured === undefined ? {} : { featured }),
    });
  }

  if (!models.length) {
    throw new Error("未能解析出有效模型行，请确认每行至少包含「模型名、厂商、分数」三列。");
  }

  const studioColumns = detectedHeader && (rows[0][0] === "排名" || (rows[0][0] === "模型" && rows[0][4] === "公开API"));
  return { models, warnings, ...(studioColumns ? { metric: rows[0][map.score], costLabel: rows[0][map.cost] } : {}) };
}
