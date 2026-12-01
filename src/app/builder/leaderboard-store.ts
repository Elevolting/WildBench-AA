import { readDataset, type RankedModel, type RankingDataset } from "./model-ranking";
import { PROVIDER_CATALOG } from "./provider-catalog";

export interface StoredLeaderboard {
  id: string;
  updatedAt: string;
  dataset: RankingDataset;
  customColors: Record<string, string>;
}

export interface LeaderboardStoreState {
  activeId: string;
  boards: StoredLeaderboard[];
}

export interface ParsedTableResult {
  models: RankedModel[];
  warnings: string[];
}

export const LEADERBOARD_STORAGE_KEY = "aa-builder-leaderboards-v2";

export const KNOWN_PROVIDERS: readonly string[] = PROVIDER_CATALOG.map((entry) => entry.name);

function nextBoardId(existing: readonly StoredLeaderboard[], prefix: string): string {
  const taken = new Set(existing.map((board) => board.id));
  let suffix = existing.length + 1;
  let candidate = `${prefix}-${suffix}`;
  while (taken.has(candidate)) {
    suffix += 1;
    candidate = `${prefix}-${suffix}`;
  }
  return candidate;
}

function sanitizeColors(input: unknown): Record<string, string> {
  if (input === null || typeof input !== "object" || Array.isArray(input)) return {};
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(input)) {
    if (typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value.trim())) {
      result[key] = value.trim();
    }
  }
  return result;
}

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

function sanitizeDraftDataset(raw: unknown, fallback: RankingDataset): RankingDataset | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (!Array.isArray(record.models) || !record.models.length) return null;
  const sanitizedModels = record.models
    .filter((item): item is Record<string, unknown> => item !== null && typeof item === "object" && !Array.isArray(item))
    .map((item, idx) => ({
      ...item,
      name: typeof item.name === "string" && item.name.trim() ? item.name.trim() : `模型 ${idx + 1}`,
      provider: typeof item.provider === "string" && item.provider.trim() ? item.provider.trim() : "未标厂商",
      score: typeof item.score === "number" && Number.isFinite(item.score) ? Math.max(-1e9, Math.min(1e9, item.score)) : 0,
    }));
  if (!sanitizedModels.length) return null;
  const candidate = {
    ...record,
    title: typeof record.title === "string" && record.title.trim() ? record.title.trim() : fallback.title,
    metric: typeof record.metric === "string" && record.metric.trim() ? record.metric.trim() : fallback.metric,
    source: typeof record.source === "string" && record.source.trim() ? record.source.trim() : "自定义榜单",
    models: sanitizedModels,
  };
  return readDataset(JSON.stringify(candidate));
}

export function loadLeaderboardStore(example: RankingDataset, nowIso: string): LeaderboardStoreState {
  const fallback: LeaderboardStoreState = {
    activeId: "default-example",
    boards: [{ id: "default-example", updatedAt: nowIso, dataset: example, customColors: {} }],
  };
  if (typeof window === "undefined") return fallback;

  try {
    const raw = window.localStorage.getItem(LEADERBOARD_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return fallback;
    const record = parsed as Record<string, unknown>;
    if (!Array.isArray(record.boards) || !record.boards.length) return fallback;

    const validBoards: StoredLeaderboard[] = [];
    for (const item of record.boards) {
      if (item === null || typeof item !== "object" || Array.isArray(item)) continue;
      const entry = item as Record<string, unknown>;
      if (typeof entry.id !== "string" || !entry.id.trim()) continue;
      try {
        const dataset = sanitizeDraftDataset(entry.dataset, example);
        if (!dataset) continue;
        validBoards.push({
          id: entry.id.trim(),
          updatedAt: typeof entry.updatedAt === "string" ? entry.updatedAt : nowIso,
          dataset,
          customColors: sanitizeColors(entry.customColors),
        });
      } catch {
        continue;
      }
    }
    if (!validBoards.length) return fallback;

    const activeId =
      typeof record.activeId === "string" && validBoards.some((board) => board.id === record.activeId)
        ? record.activeId
        : validBoards[0].id;
    return { activeId, boards: validBoards };
  } catch {
    return fallback;
  }
}

export function saveLeaderboardStore(state: LeaderboardStoreState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LEADERBOARD_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or private mode failures.
  }
}

export function createBoard(
  state: LeaderboardStoreState,
  dataset: RankingDataset,
  nowIso: string,
): LeaderboardStoreState {
  const id = nextBoardId(state.boards, "board");
  const nextBoard: StoredLeaderboard = { id, updatedAt: nowIso, dataset, customColors: {} };
  return {
    activeId: id,
    boards: [...state.boards, nextBoard],
  };
}

export function duplicateBoard(
  state: LeaderboardStoreState,
  sourceId: string,
  nowIso: string,
): LeaderboardStoreState {
  const source = state.boards.find((board) => board.id === sourceId) ?? state.boards[0];
  const id = nextBoardId(state.boards, "board");
  const copy: StoredLeaderboard = {
    id,
    updatedAt: nowIso,
    dataset: {
      ...source.dataset,
      title: `${source.dataset.title}（副本）`.slice(0, 100),
      models: source.dataset.models.map((model) => ({ ...model })),
    },
    customColors: { ...source.customColors },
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
  return {
    activeId: state.activeId,
    boards: state.boards.map((board) =>
      board.id === boardId ? { ...board, dataset, updatedAt: nowIso } : board,
    ),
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
      board.id === boardId ? { ...board, customColors: sanitizeColors(customColors), updatedAt: nowIso } : board,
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
    return {
      activeId: "default-example",
      boards: [{ id: "default-example", updatedAt: nowIso, dataset: fallbackExample, customColors: {} }],
    };
  }
  const activeId = state.activeId === boardId ? remaining[0].id : state.activeId;
  return { activeId, boards: remaining };
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let index = 0; index < line.length; index += 1) {
    const ch = line[index];
    if (ch === '"') {
      if (inQuotes && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function splitRow(line: string, delimiter: "tab" | "pipe" | "comma"): string[] {
  if (delimiter === "tab") return line.split("\t").map((cell) => cell.trim());
  if (delimiter === "pipe") {
    const trimmed = line.replace(/^\|/, "").replace(/\|$/, "");
    return trimmed.split("|").map((cell) => cell.trim());
  }
  return splitCsvLine(line);
}

function detectDelimiter(lines: readonly string[]): "tab" | "pipe" | "comma" {
  const sample = lines[0] ?? "";
  if (sample.includes("\t")) return "tab";
  if (sample.includes("|")) return "pipe";
  return "comma";
}

function isMarkdownDivider(cells: readonly string[]): boolean {
  return cells.length > 0 && cells.every((cell) => /^:?-{2,}:?$/.test(cell));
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
  // Never treat a row as a header if any cell after the first two looks like a numeric score.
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
    cost: find([/^(成本|价格|费用|cost|price|usd)$/]),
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
  const lines = rawText
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (!lines.length) {
    throw new Error("粘贴内容为空，请粘贴至少 1 行模型数据。");
  }

  const delimiter = detectDelimiter(lines);
  const firstCells = splitRow(lines[0], delimiter);
  const detectedHeader = detectHeader(firstCells);
  const map: ColumnMap = detectedHeader ?? {
    name: 0,
    provider: 1,
    score: 2,
    cost: 3,
    publicApi: 4,
    featured: 5,
  };

  const startIndex = detectedHeader ? 1 : 0;
  const models: RankedModel[] = [];
  const warnings: string[] = [];

  for (let index = startIndex; index < lines.length; index += 1) {
    const cells = splitRow(lines[index], delimiter);
    if (delimiter === "pipe" && isMarkdownDivider(cells)) continue;

    const name = (cells[map.name] ?? "").trim();
    const provider = (cells[map.provider] ?? "").trim() || "Custom";
    const score = parseNumeric(cells[map.score] ?? "");

    if (!name || score === null) {
      warnings.push(`第 ${index + 1} 行格式不完整，已跳过。`);
      continue;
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
      name: name.slice(0, 120),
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

  return { models, warnings };
}
