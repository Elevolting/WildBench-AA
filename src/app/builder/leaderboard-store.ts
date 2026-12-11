import { parseRowsWithLocation } from "./delimited-table";
import { MODEL_LABEL_MAX_LENGTH } from "./model-label";
import { RANKING_TEXT_LIMITS, readDataset, readLeaderboardColors, secondaryMeasure, type RankedModel, type RankingDataset, type SortDirection, type StudioPreview } from "./model-ranking";
import { PROVIDER_CATALOG } from "./provider-catalog";
import { retainMeasurement } from "./score-measurement";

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
  skippedRows: string[];
  unparsedFields: string[];
  metric?: string;
  costLabel?: string;
  mappedScore?: true;
  defaultExportCostLabel?: true;
  sourceDirection?: SortDirection;
  legacyScoreColumn?: PasteScoreColumn;
}

export interface PasteScoreColumn {
  index: number;
  label: string;
}

interface PasteScoreMappingNeeded {
  scoreColumns: PasteScoreColumn[];
  sourceCostLabel: string | null;
}

export function formatPasteReport({ models, skippedRows, unparsedFields, sourceDirection }: ParsedTableResult): string {
  return [`导入 ${models.length} 行，跳过 ${skippedRows.length} 行，${unparsedFields.length} 个字段未解析。`,
    ...(sourceDirection ? ["已按原生表头对应的导出数字格式读取（小数点，无千位分隔）。"] : []),
    ...skippedRows, ...unparsedFields].join(" ");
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

export function pastedLeaderboard(
  dataset: RankingDataset, parsed: ParsedTableResult, mode: "replace" | "append", mappedDirection: SortDirection | null,
): RankingDataset {
  const currentDirection = dataset.sortDirection ?? "desc";
  if (mode === "append" && parsed.metric && normalizeColumnLabel(parsed.metric) !== normalizeColumnLabel(dataset.metric)) {
    throw new Error(`源分数列「${parsed.metric}」与当前指标「${dataset.metric}」不同。请使用覆盖导入，或改用同指标的源数据。`);
  }
  if (mode === "append" && parsed.sourceDirection && parsed.sourceDirection !== currentDirection) {
    throw new Error("源分数方向与当前榜相反。请核对两份数据的优选方向，或使用覆盖导入。");
  }
  const currentCostLabel = dataset.costLabel ?? "每任务成本（USD）";
  if (mode === "append" && parsed.costLabel && !isGenericCostLabel(parsed.costLabel) &&
    parsed.models.some(({ cost }) => cost !== null)) {
    const sourceCostLabel = parsed.defaultExportCostLabel ? "每任务成本（USD）" : parsed.costLabel;
    if (secondaryAxisKey(sourceCostLabel) !== secondaryAxisKey(currentCostLabel) &&
      secondaryAxisKey(parsed.costLabel) !== secondaryAxisKey(currentCostLabel)) {
      throw new Error(`源副指标「${parsed.costLabel}」与当前副指标「${currentCostLabel}」的单位或计量口径不同或无法确认。请使用覆盖导入，或移除源副指标列后只追加分数。`);
    }
  }
  const mappedReplacement = mode === "replace" && parsed.mappedScore;
  const chooseDirection = mode === "replace" && pasteNeedsDirection(parsed, dataset.metric);
  if (chooseDirection && mappedDirection === null) throw new Error("请选择新指标的优选方向，再覆盖导入。");
  const replacementDirection = mode === "replace" ? parsed.sourceDirection ?? (chooseDirection ? mappedDirection : null) : null;
  const mixedSource = "原榜数据与用户导入数据";
  const importSource = "用户导入数据";
  const models = mode === "replace" ? parsed.models : [
    ...(dataset.source === mixedSource && dataset.sourceUrl === "#" ? dataset.models :
      dataset.models.map(row => retainMeasurement(row, dataset.source, dataset.sourceUrl))),
    ...parsed.models.map(row => retainMeasurement(row, importSource, "#")),
  ];
  const next = {
    ...dataset,
    ...(mode === "replace" && parsed.metric ? { metric: parsed.metric } : {}),
    ...(mode === "replace" && parsed.costLabel ? { costLabel: parsed.costLabel } : {}),
    ...(replacementDirection ? { sortDirection: replacementDirection, displayOrder: undefined } : {}),
    ...(mappedReplacement ? { costLabel: parsed.costLabel ?? "副指标" } : {}),
    models,
    title: mode === "replace" && dataset.sourceUrl !== "#" ? "自定义榜单" : dataset.title,
    source: mode === "replace" ? importSource : mixedSource,
    sourceUrl: "#",
  };
  const oldPreview = dataset.studioPreview;
  const metricChanged = normalizeColumnLabel(next.metric) !== normalizeColumnLabel(dataset.metric);
  const costLabel = (value: string | undefined) => normalizeColumnLabel(value ?? "每任务成本（USD）");
  const costAxisChanged = costLabel(next.costLabel) !== costLabel(dataset.costLabel);
  const result = oldPreview && (metricChanged || costAxisChanged) ? {
    ...next,
    studioPreview: { view: oldPreview.view, ...(metricChanged ? {} : { scoreSuffix: oldPreview.scoreSuffix }) },
  } : next;
  readDataset(JSON.stringify(result));
  return result;
}

export function pasteNeedsDirection(parsed: ParsedTableResult, currentMetric: string): boolean {
  if (parsed.sourceDirection) return false;
  return Boolean(parsed.mappedScore || (parsed.legacyScoreColumn && parsed.metric &&
    normalizeColumnLabel(parsed.metric) !== normalizeColumnLabel(currentMetric)));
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

const columnPatterns = {
  name: /^(模型|模型名|模型名称|名称|model|modelname|name)$/,
  provider: /^(厂商|提供商|公司|provider|creator|lab|vendor)$/,
  score: /^(分数|得分|评分|指数|score|index|rating)$/,
  cost: /^(?:每任务)?(?:成本|价格|费用|cost|price|usd)(?:[(（][^)）]+[)）])?$/,
  publicApi: /^(api|公开api|publicapi|public_api|api状态)$/,
  featured: /^(精选|推荐|featured)$/,
  endpoint: /^(端点|endpoint)$/,
  serviceTier: /^(服务档位|servicetier|service_tier)$/,
  taskMinutes: /^(每任务耗时[（(]分钟[）)]|taskminutes|task_minutes)$/,
};

type PasteColumn = keyof typeof columnPatterns;
type ColumnMap = Record<PasteColumn, number>;

const pasteColumns = Object.keys(columnPatterns) as PasteColumn[];
const positionalColumns: ColumnMap = {
  name: 0, provider: 1, score: 2, cost: 3, publicApi: 4, featured: 5,
  endpoint: -1, serviceTier: -1, taskMinutes: -1,
};

interface PasteHeader {
  map: ColumnMap;
  labels?: Pick<ParsedTableResult, "metric" | "costLabel">;
  rankedExport?: true;
  mappedScore?: true;
  defaultExportCostLabel?: true;
  sourceDirection?: SortDirection;
  legacyScoreColumn?: PasteScoreColumn;
}

export type PasteNumberFormat = "decimal-point" | "decimal-comma";

function scoreNumberText(raw: string): string {
  return /^([+-]?[\d.,]+(?:e[+-]?\d+)?)\s*[%％]$/i.exec(raw.trim())?.[1] ?? raw;
}

function normalizeColumnLabel(label: string): string {
  return label.toLowerCase().replace(/\s+/g, "");
}

function isGenericCostLabel(label: string): boolean {
  return /^(成本|价格|费用|cost|price)$/i.test(label.trim());
}

function secondaryAxisKey(label: string): string {
  const name = label.trim().normalize("NFKC");
  const qualifier = /\(([^()]+)\)$/.exec(name);
  const rate = qualifier?.[1].match(/^([^/]+)\/(.+)$/);
  const rateMeasure = rate ? secondaryMeasure(rate[1].trim()) : null;
  const isCurrencyRate = rateMeasure?.kind === "currency";
  const measure = isCurrencyRate ? rateMeasure : secondaryMeasure(name);
  const definition = qualifier ? name.slice(0, qualifier.index) : measure.kind === "currency" ? "" : name;
  const denominator = isCurrencyRate && rate ? ` per ${rate[2].trim()}` : "";
  const axis = normalizeColumnLabel(definition
    .replace(/成本|价格|费用|\b(?:cost|price)\b/gi, measure.kind === "currency" ? "" : "cost")
    .concat(denominator)
    .replace(/每(?:个)?任务|\bper[\s-]+task\b|\bper\s+任务/gi, "pertask")
    .replace(/每(?:一)?百万|\bper[\s-]+(?:1m|million)\b|\bper\s+百万/gi, "permillion"));
  const unit = normalizeColumnLabel(measure.unit)
    .replace(/^(?:分钟|min|minutes?)$/, "min")
    .replace(/^(?:秒|s|sec|seconds?)$/, "s")
    .replace(/^(?:毫秒|ms|milliseconds?)$/, "ms");
  return JSON.stringify([axis, measure.kind, unit]);
}

function namedColumn(label: string): PasteColumn | undefined {
  const normalized = normalizeColumnLabel(label);
  return pasteColumns.find(field => columnPatterns[field].test(normalized));
}

function explicitMetricColumn(label: string): { field: "score" | "cost"; label: string; direction?: SortDirection } | null {
  const match = /^(分数|成本)(?:（数值越(低|高)越好）)?：([\s\S]+)$/.exec(label);
  if (!match || !match[3].trim() || (match[1] === "成本" && match[2])) return null;
  return {
    field: match[1] === "分数" ? "score" : "cost",
    label: match[3],
    ...(match[2] ? { direction: match[2] === "低" ? "asc" : "desc" } : {}),
  };
}

export function exportedRankingMetrics(metric: string, costLabel: string, direction: SortDirection): [string, string] {
  const costRole = namedColumn(costLabel);
  const qualifyCost = costRole !== "cost" ||
    normalizeColumnLabel(metric) === normalizeColumnLabel(costLabel);
  return [`分数（数值越${direction === "asc" ? "低" : "高"}越好）：${metric}`, qualifyCost ? `成本：${costLabel}` : costLabel];
}

function detectHeader(cells: readonly string[], currentMetric: string, selectedScore: number | null): PasteHeader | PasteScoreMappingNeeded | null {
  const normalized = cells.map(normalizeColumnLabel);
  const legacyRankedLayout = cells.length === 5 && cells[0] === "排名" && cells[1] === "模型" && cells[2] === "厂商";
  const studioColumns = cells[0] === "模型" && cells[1] === "厂商" && cells[4] === "公开API";
  const currentStudioExport = studioColumns && cells.length === 8 &&
    cells[5] === "端点" && cells[6] === "服务档位" && cells[7] === "每任务耗时（分钟）";
  const studioExport = currentStudioExport || (studioColumns && cells.length === 5);
  const knownExport = legacyRankedLayout || studioExport;
  const explicitColumns = cells.map(explicitMetricColumn);
  const explicitScoreIndex = explicitColumns.findIndex((column) => column?.field === "score");
  const sourceDirection = explicitColumns[explicitScoreIndex]?.direction;
  const metric = normalizeColumnLabel(currentMetric);
  const fields = normalized.map((cell, index): PasteColumn | undefined =>
    explicitColumns[index]?.field ?? namedColumn(cells[index]) ??
    (!knownExport && explicitScoreIndex < 0 && cell && cell === metric ? "score" : undefined));

  const positionalScore = scoreNumberText(cells[2] ?? "").trim().replace(/^(?:US\$|\p{Sc})\s*/iu, "");
  if (!knownExport && (!fields.some(Boolean) ||
    (fields.filter(Boolean).length === 1 && (parseNumeric(positionalScore, "decimal-point") !== null ||
      parseNumeric(positionalScore, "decimal-comma") !== null)))) return null;

  const scoreIndex = legacyRankedLayout ? 3 : 2;
  const costIndex = legacyRankedLayout ? 4 : 3;
  const headerLabels = cells.map((label, index) => explicitColumns[index]?.label ?? label);
  if (knownExport && normalized[scoreIndex] && normalized[costIndex]) {
    if (normalized[scoreIndex] === normalized[costIndex]) {
      throw new Error(`表头第 ${scoreIndex + 1} 列与第 ${costIndex + 1} 列同名「${cells[scoreIndex]}」，请分别填写分数和成本的列名。`);
    }
    if (explicitScoreIndex < 0) {
      const scoreField = fields[scoreIndex];
      const costField = fields[costIndex];
      if ((scoreField === "cost" && costField === undefined) || (costField === "score" && scoreField === undefined)) {
        throw new Error(`无法确定表头第 ${scoreIndex + 1} 列「${cells[scoreIndex]}」与第 ${costIndex + 1} 列「${cells[costIndex]}」的分数及成本映射。请将两列分别明确命名为「分数」和「成本」。`);
      }
      // Infer only custom labels, preserving explicit field names and duplicate checks.
      if (scoreField === undefined) fields[scoreIndex] = "score";
      if (costField === undefined) fields[costIndex] = "cost";
    } else if (sourceDirection && !fields.includes("cost")) {
      // Earlier native exports left custom cost headings bare in these two slots.
      if (explicitScoreIndex === scoreIndex && fields[costIndex] === undefined) fields[costIndex] = "cost";
      if (explicitScoreIndex === costIndex && fields[scoreIndex] === undefined) fields[scoreIndex] = "cost";
    }
  }

  const map: ColumnMap = {
    name: -1, provider: -1, score: -1, cost: -1, publicApi: -1, featured: -1,
    endpoint: -1, serviceTier: -1, taskMinutes: -1,
  };
  for (const [index, field] of fields.entries()) {
    if (!field) continue;
    const previous = map[field];
    if (previous >= 0) {
      throw new Error(`表头第 ${previous + 1} 列「${cells[previous]}」与第 ${index + 1} 列「${cells[index]}」表示同一字段，请只保留一列。`);
    }
    map[field] = index;
  }
  const rankIndex = cells.indexOf("排名");
  const nativeRanked = cells.length === 5 && rankIndex >= 0 && rankIndex === cells.lastIndexOf("排名") &&
    explicitScoreIndex >= 0 && map.name >= 0 && map.provider >= 0 && map.cost >= 0;
  const rankedExport = legacyRankedLayout || nativeRanked;
  const extraColumns = cells.flatMap((label, index) => !fields[index] && !(index === rankIndex && (nativeRanked || index === 0))
    ? [{ index, label }]
    : []);
  let mappedMetric: string | undefined;
  if (!knownExport && map.name >= 0 && map.provider >= 0 && map.score === -1 &&
    extraColumns.length && extraColumns.every(({ label }) => label)) {
    const prior = new Map<string, PasteScoreColumn>();
    for (const candidate of extraColumns) {
      const key = normalizeColumnLabel(candidate.label);
      const previous = prior.get(key);
      if (previous) {
        throw new Error(`表头第 ${previous.index + 1} 列和第 ${candidate.index + 1} 列同名「${candidate.label}」，请区分列名后再导入。`);
      }
      prior.set(key, candidate);
    }
    const selected = extraColumns.find(({ index }) => index === selectedScore);
    if (!selected) return { scoreColumns: extraColumns, sourceCostLabel: map.cost < 0 ? null : headerLabels[map.cost] };
    map.score = selected.index;
    mappedMetric = selected.label;
  }
  const missing = (["name", "provider", "score"] as const)
    .filter((field) => map[field] === -1)
    .map((field) => ({ name: "模型名", provider: "厂商", score: "分数" })[field]);
  if (missing.length) throw new Error(`表头缺少必填列「${missing.join("、")}」，请补齐后再导入。`);

  if (mappedMetric === undefined && extraColumns.length) {
    const extra = extraColumns.map(({ index, label }) => `第 ${index + 1} 列「${label || "空表头"}」`);
    throw new Error(`无法识别${extra.join("、")}，请修改表头或移除这些列。`);
  }
  const sourceCostLabel = map.cost < 0 ? undefined : headerLabels[map.cost];
  const nativeMetric = knownExport || explicitScoreIndex >= 0;
  const costLabel = sourceCostLabel && (nativeMetric || explicitColumns[map.cost] || mappedMetric !== undefined || !isGenericCostLabel(sourceCostLabel))
    ? sourceCostLabel : undefined;
  const sourceMetric = explicitScoreIndex >= 0 || (knownExport && map.cost >= 0) ? headerLabels[map.score] : mappedMetric;
  return {
    map,
    labels: sourceMetric === undefined && costLabel === undefined ? undefined : { metric: sourceMetric, costLabel },
    ...(mappedMetric === undefined ? {} : { mappedScore: true }),
    ...(nativeMetric && sourceCostLabel === "成本(USD)" ? { defaultExportCostLabel: true } : {}),
    ...(sourceDirection ? { sourceDirection } : {}),
    ...(nativeMetric && !sourceDirection ? { legacyScoreColumn: { index: map.score, label: headerLabels[map.score] } } : {}),
    ...(rankedExport ? { rankedExport: true } : {}),
  };
}

const decimalNumberPattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

function parseNumeric(raw: string, format: PasteNumberFormat): number | null {
  const text = raw.trim();
  const local = format === "decimal-point" ? text : text.replace(/[.,]/g, (separator) => separator === "," ? "." : ",");
  const grouped = /^[+-]?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/;
  if (!decimalNumberPattern.test(local) && !grouped.test(local)) return null;
  const normalized = local.replace(/,/g, "");
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

function axisCurrency(label: string): string | null {
  const normalized = label.trim().normalize("NFKC");
  if (!normalized) return null;
  const currency = secondaryMeasure(normalized);
  if (currency.kind === "currency") return currency.unit;
  const rateUnit = /\(([^()/]+)\/[^()]+\)$/.exec(normalized)?.[1].trim();
  if (!rateUnit) return null;
  const rateCurrency = secondaryMeasure(rateUnit);
  return rateCurrency.kind === "currency" ? rateCurrency.unit : null;
}

function currencyNumberText(raw: string, expectedCurrency: string | null, location: string, model: string): string {
  if (!/\p{Sc}/u.test(raw)) return raw;
  const prefix = /^(?:US\$|\p{Sc})/iu.exec(raw.trim())?.[0] ?? "";
  const symbol = prefix?.normalize("NFKC").toUpperCase();
  const currency = symbol === "$" || symbol === "US$" ? "USD" : symbol === "€" ? "EUR" : symbol === "£" ? "GBP" : null;
  const context = `${location}的「${raw}」${model}`;
  if (expectedCurrency === null) throw new Error(`${context}所在字段未声明货币单位，请核对后删除货币符号。`);
  if (currency === null) throw new Error(`${context}中的货币符号不明确。该字段使用 ${expectedCurrency}，请核对币种后填写数值。`);
  if (currency !== expectedCurrency) {
    throw new Error(`${context}的货币符号表示 ${currency}，与字段单位 ${expectedCurrency} 不符。请按源数据修正符号或表头。`);
  }
  const numberText = raw.trim().slice(prefix.length).trim();
  if (!numberText || /\p{Sc}/u.test(numberText)) throw new Error(`${context}需要完整的金额数字。`);
  return numberText;
}

function parsePasteNumber(raw: string, text: string, format: PasteNumberFormat, location: string, model: string): number | null {
  if (/[%％]/.test(text)) return null;
  const value = parseNumeric(text, format);
  const alternate = format === "decimal-point" ? "decimal-comma" : "decimal-point";
  if (value === null && parseNumeric(text, alternate) !== null) {
    const formatLabel = alternate === "decimal-comma" ? "小数逗号" : "小数点";
    throw new Error(`${location}的「${raw}」${model}与所选数字格式不符，请选择「${formatLabel}」或改写该数值。`);
  }
  if (value === null && /\d[,.]|[,.]\d/.test(text)) {
    throw new Error(`${location}的「${raw}」${model}格式无效，请检查小数符号和千位分隔。`);
  }
  return value;
}

function readNativePasteNumber(raw: string, text: string, location: string, model: string): number {
  const value = Number(text);
  if (!decimalNumberPattern.test(text.trim()) || !Number.isFinite(value)) {
    throw new SyntaxError(`${location}的「${raw}」${model}不符合原生导出数字格式，请使用小数点并移除千位分隔。`);
  }
  return value;
}

function parsePublicApi(raw: string | undefined): boolean | null | undefined {
  if (!raw) return null;
  const value = raw.trim().toLowerCase();
  if (["", "null", "-", "—", "未标注", "未知", "unknown"].includes(value)) return null;
  if (["true", "1", "yes", "y", "是", "公开", "公开api"].includes(value)) return true;
  if (["false", "0", "no", "n", "否", "无", "无公开api"].includes(value)) return false;
  return undefined;
}

function parseFeatured(raw: string | undefined): boolean | undefined {
  if (!raw) return undefined;
  const value = raw.trim().toLowerCase();
  if (["true", "1", "yes", "y", "是", "精选"].includes(value)) return true;
  if (["false", "0", "no", "n", "否"].includes(value)) return false;
  return undefined;
}

const missingNumbers = new Set(["", "-", "—", "null", "n/a", "na", "无"]);

export function parsePastedTable(
  rawText: string, format: PasteNumberFormat, currentMetric: string, selectedScore: number | null, currentCostLabel: string | undefined,
): ParsedTableResult | PasteScoreMappingNeeded {
  const rows = parseRowsWithLocation(rawText);
  if (!rows.length) throw new Error("粘贴内容为空，请粘贴至少 1 行模型数据。");
  const header = rows[0].cells;
  const detectedHeader = detectHeader(header, currentMetric, selectedScore);
  if (detectedHeader && "scoreColumns" in detectedHeader) {
    if (rows.length === 1) throw new Error("未能解析出有效模型行，请确认表头下方有模型数据。");
    return detectedHeader;
  }
  const map = detectedHeader?.map ?? positionalColumns;
  const scoreLabel = detectedHeader?.labels?.metric ??
    (detectedHeader && /^(?:指数|评分|index|rating)$/i.test(header[map.score]) ? header[map.score] : currentMetric);
  const scoreCurrency = axisCurrency(scoreLabel);
  const costCurrency = axisCurrency(detectedHeader?.labels?.costLabel ?? currentCostLabel ?? "每任务成本（USD）");
  const nativeFormat = detectedHeader?.sourceDirection !== undefined;
  const readNumber = nativeFormat ? readNativePasteNumber :
    (raw: string, text: string, location: string, model: string) => parsePasteNumber(raw, text, format, location, model);
  const readAnnotation = nativeFormat ? readNativePasteNumber :
    (_raw: string, text: string) => parseNumeric(text, format);

  const startIndex = detectedHeader ? 1 : 0;
  const columnCount = detectedHeader ? header.length : 6;
  const models: RankedModel[] = [];
  const skippedRows: string[] = [];
  const unparsedFields: string[] = [];

  for (let index = startIndex; index < rows.length; index += 1) {
    const { cells, firstLine, lastLine } = rows[index];
    const row = firstLine === lastLine ? String(firstLine) : `${firstLine}–${lastLine}`;
    const name = cells[map.name] ?? "";
    const model = name ? `（模型「${name.replace(/\s+/g, " ")}」）` : "";
    if (cells.length > columnCount) {
      throw new Error(`第 ${row} 行第 ${columnCount + 1} 列起有多余数据「${cells[columnCount]}」${model}。CSV 中含逗号的单元格请加双引号，也可粘贴制表符分隔的表格。`);
    }

    const label = (column: number, fallback: string) => detectedHeader ? header[column] : fallback;
    const location = (column: number, fallback: string) => `第 ${row} 行第 ${column + 1} 列「${label(column, fallback)}」`;
    const scoreCell = cells[map.score] ?? "";
    const [, rawScore = scoreCell, rawCi, rawVotes] = detectedHeader?.rankedExport
      ? /^(.*?)(?:\s*±\s*(.+?))?(?:\s*（\s*(.+?)\s*票\s*）)?$/.exec(scoreCell) ?? []
      : [];
    const scoreLocation = location(map.score, "分数");
    const scoreText = currencyNumberText(scoreNumberText(rawScore), scoreCurrency, scoreLocation, model);
    const score = readNumber(scoreCell, scoreText, scoreLocation, model);
    if (!name || score === null) {
      skippedRows.push(!name
        ? `第 ${row} 行第 ${map.name + 1} 列缺少模型名，已跳过该行。`
        : `${location(map.score, "分数")}需要有效数字（原文「${scoreCell}」）${model}，已跳过该行。`);
      continue;
    }

    if (name.length > MODEL_LABEL_MAX_LENGTH) {
      throw new RangeError(`第 ${row} 行第 ${map.name + 1} 列模型名称及档位超过 ${MODEL_LABEL_MAX_LENGTH} 字符，请缩短后再导入。`);
    }
    const boundedText = (field: keyof typeof RANKING_TEXT_LIMITS, fallback: string): string | undefined => {
      const value = cells[map[field]];
      const limit = RANKING_TEXT_LIMITS[field];
      if (value && value.length > limit) {
        throw new RangeError(`${location(map[field], fallback)}${model}有 ${value.length} 字符，上限为 ${limit}。请缩短后再导入。`);
      }
      return value;
    };
    const provider = boundedText("provider", "厂商") || "Custom";
    const endpoint = boundedText("endpoint", "端点");
    const serviceTier = boundedText("serviceTier", "服务档位");
    const optionalNumber = (column: number, fallback: string, currency: string | null): number | null => {
      const raw = cells[column] ?? "";
      if (missingNumbers.has(raw.toLowerCase())) return null;
      const heading = label(column, fallback);
      const fieldLocation = location(column, fallback);
      const numberText = currencyNumberText(raw, currency, fieldLocation, model);
      const value = readNumber(raw, numberText, fieldLocation, model);
      if (value !== null && value >= 0) return value;
      unparsedFields.push(`第 ${row} 行（${name}）第 ${column + 1} 列「${heading}」需要非负数字（原文「${raw}」），已留空。`);
      return null;
    };
    const cost = optionalNumber(map.cost, "成本", costCurrency);
    const taskMinutes = optionalNumber(map.taskMinutes, "每任务耗时（分钟）", null);
    const publicApi = parsePublicApi(cells[map.publicApi]);
    if (publicApi === undefined) {
      unparsedFields.push(`第 ${row} 行（${name}）第 ${map.publicApi + 1} 列「${label(map.publicApi, "公开API")}」无法识别「${cells[map.publicApi]}」，已标为未知。可填写 true、false 或留空。`);
    }
    const featured = parseFeatured(cells[map.featured]);
    const ciLocation = `${scoreLocation}的置信区间半宽`;
    const votesLocation = `${scoreLocation}的票数`;
    const ci = rawCi === undefined ? null : readAnnotation(rawCi,
      currencyNumberText(rawCi, scoreCurrency, ciLocation, model)
        .replace(/(?:%|\s+(?:分|Elo|tok\/s|ms))$/i, ""), ciLocation, model);
    const votes = rawVotes === undefined ? null : readAnnotation(rawVotes,
      currencyNumberText(rawVotes, null, votesLocation, model), votesLocation, model);
    const validCi = ci !== null && ci >= 0 && ci <= 1e6;
    const validVotes = votes !== null && votes >= 0 && votes <= 1e9 && Number.isInteger(votes);
    if (rawCi !== undefined && !validCi) {
      unparsedFields.push(`第 ${row} 行（${name}）第 ${map.score + 1} 列的置信区间半宽「${rawCi}」无法识别，已留空。`);
    }
    if (rawVotes !== undefined && !validVotes) {
      unparsedFields.push(`第 ${row} 行（${name}）第 ${map.score + 1} 列的票数「${rawVotes}」须为 0 到 1,000,000,000 之间的整数，已留空。`);
    }

    models.push({
      name,
      provider,
      score,
      cost,
      publicApi: publicApi ?? null,
      ...(validCi ? { ci } : {}),
      ...(validVotes ? { votes } : {}),
      ...(endpoint ? { endpoint } : {}),
      ...(serviceTier ? { serviceTier } : {}),
      ...(taskMinutes !== null ? { taskMinutes } : {}),
      ...(featured === undefined ? {} : { featured }),
    });
  }

  if (!models.length) {
    throw new Error(skippedRows[0] ?? "未能解析出有效模型行，请确认表头下方有模型数据。");
  }

  return { models, skippedRows, unparsedFields, ...detectedHeader?.labels,
    ...(detectedHeader?.mappedScore ? { mappedScore: true } : {}),
    ...(detectedHeader?.defaultExportCostLabel ? { defaultExportCostLabel: true } : {}),
    ...(detectedHeader?.sourceDirection ? { sourceDirection: detectedHeader.sourceDirection } : {}),
    ...(detectedHeader?.legacyScoreColumn ? { legacyScoreColumn: detectedHeader.legacyScoreColumn } : {}) };
}
