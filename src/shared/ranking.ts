import { readBenchmarkParticipant, readParticipantField, type BenchmarkParticipant } from "./benchmark-participant";
import { MODEL_LABEL_MAX_LENGTH, RANKING_TEXT_LIMITS, RANKING_MODEL_LIMIT } from "./ranking-limits";
import { readDocumentJson, type JsonObject, type JsonValue } from "./document-json";
import { readModelArtwork, type ModelArtwork } from "./model-artwork";
import { readRankingOptions, type RankingOptions } from "./ranking-presentation";
import { readEvaluationRecord, type HistoryEvaluationChecks } from "./evaluation-record";
import { applyMeasurement, type MeasurementIdentity, type SourceMeasurement } from "./score-measurement";
import { readLegacyImageMeasurements } from "./image-arena";

export { MODEL_LABEL_MAX_LENGTH, RANKING_TEXT_LIMITS, RANKING_MODEL_LIMIT } from "./ranking-limits";

export interface RankedModel {
  participant?: BenchmarkParticipant;
  rowId?: string;
  customColor?: string;
  visualLabel?: string;
  hidden?: boolean;
  name: string;
  provider: string;
  score: number;
  cost: number | null;
  publicApi: boolean | null;
  featured?: boolean;
  ci?: number;
  votes?: number;
  originalMeasurement?: SourceMeasurement;
  originalIdentity?: MeasurementIdentity;
  endpoint?: string;
  serviceTier?: string;
  /** null is an explicitly unavailable/cleared task duration; undefined is a legacy unspecified field. */
  taskMinutes?: number | null;
}

export interface RankingDataset {
  title: string;
  metric: string;
  source: string;
  sourceUrl: string;
  costLabel?: string;
  sortDirection?: SortDirection;
  displayOrder?: "manual";
  studioSubtitle?: StudioSubtitle;
  studioPreview?: StudioPreview;
  models: RankedModel[];
}

export const RANKING_CHART_LABEL_LIMIT = 64;

export const rankingViews = [
  ["index", "排名柱图"], ["cost", "成本前沿散点"], ["compare", "双模型 PK"],
  ["quadrant", "性价比四象限"], ["lollipop", "棒棒糖排名"], ["provider", "厂商汇总"],
  ["provider-distribution", "厂商得分点阵"], ["multi", "多模型对比"], ["ci", "CI 误差棒"],
  ["tier", "S/A/B/C 梯队榜"], ["podium", "Top-3 领奖台"], ["gap", "距榜首差距"],
  ["dot", "极简圆点榜"], ["distribution", "得分分布"], ["budget", "预算覆盖"],
] as const;
const studioScoreSuffixes = ["", "%", " 分", " Elo", " tok/s", " ms"] as const;

export type StudioPreviewView = typeof rankingViews[number][0];
export type StudioScoreSuffix = typeof studioScoreSuffixes[number];

export interface StudioPreview {
  view: StudioPreviewView;
  budgetLimit?: number;
  scoreSuffix?: StudioScoreSuffix;
}

export const STUDIO_SUBTITLE_PRESETS = ["auto", "metric", "count-zh", "count-en", "source", "highlight", "custom", "hidden"] as const;
export const STUDIO_SUBTITLE_TEXT_LIMIT = 160;

export type StudioSubtitlePreset = (typeof STUDIO_SUBTITLE_PRESETS)[number];
export type StudioSubtitlePosition = "primary" | "secondary";

interface StudioSubtitlePart {
  preset: StudioSubtitlePreset;
  text?: string;
}

export type StudioSubtitle = Partial<Record<StudioSubtitlePosition, StudioSubtitlePart>>;

export type CostedModel = RankedModel & { cost: number };
export type SortDirection = "asc" | "desc";

export function compareMetric(a: number, b: number, direction: SortDirection): number {
  return direction === "asc" ? a - b : b - a;
}

export function competitionRanks(models: readonly RankedModel[], direction: SortDirection): ReadonlyMap<number, number> {
  const scores = models.map(({ score }) => score).sort((a, b) => compareMetric(a, b, direction));
  const ranks = new Map<number, number>();
  scores.forEach((score, index) => {
    if (!ranks.has(score)) ranks.set(score, index + 1);
  });
  return ranks;
}

export function knownCostModels(models: readonly RankedModel[]): CostedModel[] {
  return models.filter((row): row is CostedModel => row.cost !== null);
}

export { secondaryMeasure } from "./ranking-measures";

function requireObject(value: JsonValue | undefined, field: string): JsonObject {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${field} 必须是对象。`);
  }
  return value;
}

function requireText(value: JsonValue | undefined, field: string, limit: number): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > limit) {
    throw new TypeError(`${field} 必须填写 1 到 ${limit} 个字符。`);
  }
  return value.trim();
}

function requireNumber(value: JsonValue | undefined, field: string, minimum: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < minimum || value > 1e9) {
    throw new RangeError(`${field} 必须是 ${minimum} 到 1,000,000,000 之间的数字。`);
  }
  return value;
}

function readStudioSubtitlePart(value: JsonValue | undefined, position: StudioSubtitlePosition): StudioSubtitlePart | undefined {
  if (value === undefined) return undefined;
  const field = `studioSubtitle.${position}`;
  const { preset, text } = requireObject(value, field);
  const parsedPreset = STUDIO_SUBTITLE_PRESETS.find((option) => option === preset);
  if (parsedPreset === undefined) throw new TypeError(`${field}.preset 不是有效的副标题预设。`);
  if (text !== undefined && (typeof text !== "string" || text.length > STUDIO_SUBTITLE_TEXT_LIMIT)) {
    throw new TypeError(`${field}.text 必须是最多 ${STUDIO_SUBTITLE_TEXT_LIMIT} 个字符的文本。`);
  }
  return { preset: parsedPreset, ...(text === undefined ? {} : { text }) };
}

function readStudioSubtitle(value: JsonValue | undefined): StudioSubtitle | undefined {
  if (value === undefined) return undefined;
  const { primary, secondary } = requireObject(value, "studioSubtitle");
  const parsedPrimary = readStudioSubtitlePart(primary, "primary");
  const parsedSecondary = readStudioSubtitlePart(secondary, "secondary");
  return {
    ...(parsedPrimary === undefined ? {} : { primary: parsedPrimary }),
    ...(parsedSecondary === undefined ? {} : { secondary: parsedSecondary }),
  };
}

function readStudioPreview(value: JsonValue | undefined): StudioPreview | undefined {
  if (value === undefined) return undefined;
  const fields = requireObject(value, "studioPreview");
  const view = rankingViews.find(([id]) => id === fields.view)?.[0];
  if (!view) throw new TypeError("studioPreview.view 须为已有的单榜视图。");
  const scoreSuffix = studioScoreSuffixes.find(option => option === fields.scoreSuffix);
  if (fields.scoreSuffix !== undefined && scoreSuffix === undefined) throw new TypeError("studioPreview.scoreSuffix 须为已有的分数单位后缀。");
  const { budgetLimit } = fields;
  if (budgetLimit !== undefined && (typeof budgetLimit !== "number" || !Number.isFinite(budgetLimit) || budgetLimit < 0)) {
    throw new RangeError("studioPreview.budgetLimit 须为非负有限数字。");
  }
  return { view, ...(budgetLimit === undefined ? {} : { budgetLimit }), ...(scoreSuffix ? { scoreSuffix } : {}) };
}

export function readDataset(text: string): RankingDataset {
  const input = readDocumentJson(text);
  return readDatasetFields(requireObject(input, "榜单"));
}

export function readLeaderboardColors(input: unknown): Record<string, string> {
  if (input === undefined) return {};
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("榜单配色必须是厂商与颜色的映射。");
  }
  return Object.fromEntries(Object.entries(input).map(([provider, value]) => {
    if (typeof value !== "string" || !/^#[0-9a-fA-F]{6}$/.test(value.trim())) {
      throw new TypeError(`厂商「${provider}」的配色必须为六位十六进制颜色。`);
    }
    return [provider, value.trim()];
  }));
}

export interface RankingProject extends RankingOptions {
  dataset: RankingDataset;
  customColors: Record<string, string>;
  artwork?: ModelArtwork;
}

export function readRankingProjectFields(record: object, dataset: RankingDataset): RankingProject {
  const customColors = readLeaderboardColors("customColors" in record ? record.customColors : undefined);
  const artwork = "artwork" in record && record.artwork !== undefined ? readModelArtwork(record.artwork) : undefined;
  return { dataset, customColors, ...(artwork?.entries.length ? { artwork } : {}), ...readRankingOptions(record, dataset) };
}

export type PublishedView = "index" | "cost" | "compare" | "table";

// The overview tab is a file opening instruction, never a persisted board preference.
export interface RankingFile extends RankingProject {
  publishedView?: PublishedView;
}

export function readRankingFileFields(record: JsonObject): RankingFile {
  const project = readRankingProjectFields(record, readDatasetFields(record));
  const { publishedView } = record;
  if (publishedView === undefined) return project;
  if (publishedView !== "index" && publishedView !== "cost" && publishedView !== "compare" && publishedView !== "table") {
    throw new TypeError("发布文件中的总览视图无效。");
  }
  const presentation = project.studioPresentation;
  if (!presentation || presentation.topN !== 0 || project.dataset.models.some(row => row.hidden)) {
    throw new TypeError("发布文件应包含图表设置和完整的可见名单，不能再筛选 Top N。");
  }
  const studioView = project.dataset.studioPreview?.view ?? "index";
  if (studioView !== (publishedView === "table" ? "index" : publishedView) || project.dataset.displayOrder !== "manual") {
    throw new TypeError("发布文件的视图或名单顺序与作品设置不一致。请从总览重新导出。");
  }
  const pair = presentation.comparison;
  if (publishedView === "compare" && !pair) throw new TypeError("发布的 PK 缺少对比对象。");
  if (pair && ![pair.left, pair.right].every(id => id && project.dataset.models.some(row => row.rowId === id))) {
    throw new TypeError("PK 包含不在发布名单中的模型。请核对行 ID。");
  }
  return { ...project, publishedView };
}

export function readLeaderboardBackup(text: string): RankingFile {
  return readRankingFileFields(requireObject(readDocumentJson(text), "榜单"));
}

function defaultSortDirection(title: string, metric: string): SortDirection {
  const legacyLowMetric =
    (title === "AA 任务耗时榜 (Time per Task · 分钟)" && metric === "分钟 / 任务") ||
    (title === "前沿模型首 Token 延迟" && metric === "TTFT (秒)");
  return legacyLowMetric ? "asc" : "desc";
}

export function withRankingDirection(dataset: RankingDataset): RankingDataset {
  if (dataset.sortDirection !== undefined) return dataset;
  return { ...dataset, sortDirection: defaultSortDirection(dataset.title, dataset.metric) };
}

export function serializeLeaderboardBackup(dataset: RankingDataset, customColors: Record<string, string>): string {
  return serializeRankingProject({ dataset, customColors });
}

/** Retain the legacy top-level dataset shape. Local document IDs and timestamps stay in the browser. */
export function serializeRankingProject(project: RankingFile): string {
  const { dataset, customColors, artwork } = project;
  // A move can append displayOrder to the live object while a reopened or
  // restored board may read it before models. Export the same manual order
  // in the same position, regardless of how the local object was obtained.
  const { displayOrder, ...ranked } = withRankingDirection(dataset);
  return JSON.stringify({
    ...ranked,
    ...(displayOrder ? { displayOrder } : {}),
    ...(project.publishedView ? { publishedView: project.publishedView } : {}),
    ...(Object.keys(customColors).length ? { customColors } : {}),
    ...(artwork?.entries.length ? { artwork } : {}),
    ...readRankingOptions(project, dataset),
  }, null, 2);
}

function readIdentity(row: JsonObject, field: string, roster?: Map<string,string>): MeasurementIdentity {
  return {
    ...(row.participant === undefined ? {} : roster ? readParticipantField(row.participant, `${field}.participant`, roster) :
      {participant:readBenchmarkParticipant(row.participant, `${field}.participant`)}),
    name: requireText(row.name, `${field}.name`, MODEL_LABEL_MAX_LENGTH),
    provider: requireText(row.provider, `${field}.provider`, RANKING_TEXT_LIMITS.provider),
    ...(row.endpoint === undefined ? {} : { endpoint: requireText(row.endpoint, `${field}.endpoint`, RANKING_TEXT_LIMITS.endpoint) }),
    ...(row.serviceTier === undefined ? {} : { serviceTier: requireText(row.serviceTier, `${field}.serviceTier`, RANKING_TEXT_LIMITS.serviceTier) }),
  };
}

function readMeasurement(value: JsonValue, field: string, checks?: HistoryEvaluationChecks): SourceMeasurement {
  const raw = requireObject(value, field);
  const sourceUrl = requireText(raw.sourceUrl, `${field}.sourceUrl`, 2048);
  if (sourceUrl !== "#" && !/^https?:\/\//i.test(sourceUrl)) throw new TypeError(`${field}.sourceUrl 必须是 HTTP(S) 地址或 #。`);
  const origin: SourceMeasurement = {
    ...(raw.participant === undefined ? {} : {participant:readBenchmarkParticipant(raw.participant, `${field}.participant`)}),
    score: requireNumber(raw.score, `${field}.score`, -1e9),
    cost: raw.cost === null || raw.cost === 0 ? raw.cost : requireNumber(raw.cost, `${field}.cost`, 1e-6),
    source: requireText(raw.source, `${field}.source`, 160), sourceUrl,
  };
  for (const key of ["estimate", "low", "high", "ci", "votes"] as const) {
    if (raw[key] !== undefined) origin[key] = requireNumber(raw[key], `${field}.${key}`, key === "ci" || key === "votes" ? 0 : -1e9);
  }
  if ((origin.low === undefined) !== (origin.high === undefined) ||
    (origin.low !== undefined && origin.high !== undefined && origin.low > origin.high)) {
    throw new RangeError(`${field} 的区间须同时包含有序上下界。`);
  }
  if (origin.votes !== undefined && !Number.isInteger(origin.votes)) throw new TypeError(`${field}.votes 必须为整数。`);
  if (raw.evaluation !== undefined) {
    const path = field + ".evaluation";
    origin.evaluation = checks ? checks.read(raw.evaluation, path) : readEvaluationRecord(raw.evaluation, path);
  }
  return origin;
}

export function readDatasetFields({ title, metric, source, sourceUrl, costLabel, sortDirection, displayOrder, studioSubtitle, studioPreview, models }: JsonObject, checks?: HistoryEvaluationChecks): RankingDataset {
  if (!Array.isArray(models) || models.length > RANKING_MODEL_LIMIT) {
    throw new RangeError(`models 必须是最多包含 ${RANKING_MODEL_LIMIT} 条模型的数组。`);
  }

  const url = requireText(sourceUrl, "sourceUrl", 2048);
  if (url !== "#" && !/^https?:\/\//i.test(url)) {
    throw new TypeError("sourceUrl 必须是 HTTP(S) 地址。没有链接时请填 #。");
  }
  if (url !== "#") new URL(url);

  const parsedCostLabel = costLabel === undefined ? undefined : requireText(costLabel, "costLabel", 60);
  const parsedStudioSubtitle = readStudioSubtitle(studioSubtitle);
  const parsedStudioPreview = readStudioPreview(studioPreview);
  if (sortDirection !== undefined && sortDirection !== "asc" && sortDirection !== "desc") {
    throw new TypeError("sortDirection 必须是 asc（越低越好）或 desc（越高越好）。");
  }
  if (displayOrder !== undefined && displayOrder !== "manual") throw new TypeError("displayOrder 必须为 manual 或省略。");
  const parsedTitle = requireText(title, "title", 100);
  const parsedMetric = requireText(metric, "metric", 50);
  const rowIds = new Set<string>();
  const participants = new Map<string,string>();
  return readLegacyImageMeasurements({
    title: parsedTitle,
    metric: parsedMetric,
    source: requireText(source, "source", 160),
    sourceUrl: url,
    ...(parsedCostLabel === undefined ? {} : { costLabel: parsedCostLabel }),
    ...(parsedStudioSubtitle === undefined ? {} : { studioSubtitle: parsedStudioSubtitle }),
    ...(parsedStudioPreview === undefined ? {} : { studioPreview: parsedStudioPreview }),
    ...(displayOrder === undefined ? {} : { displayOrder }),
    sortDirection: sortDirection ?? defaultSortDirection(parsedTitle, parsedMetric),
    models: models.map((value, index) => {
      const field = `models[${index}]`;
      const row = requireObject(value, field);
      const rowId = row.rowId === undefined ? undefined : requireText(row.rowId, `${field}.rowId`, 80);
      if (rowId !== undefined) {
        if (rowIds.has(rowId)) throw new TypeError(`${field}.rowId 重复。`);
        rowIds.add(rowId);
      }
      if (row.publicApi !== null && typeof row.publicApi !== "boolean") {
        throw new TypeError(`${field}.publicApi 必须是 true、false 或 null。`);
      }
      if (row.featured !== undefined && typeof row.featured !== "boolean") {
        throw new TypeError(`${field}.featured 必须是布尔值。`);
      }
      if (row.hidden !== undefined && typeof row.hidden !== "boolean") {
        throw new TypeError(`${field}.hidden 必须是布尔值。`);
      }
      const customColor = row.customColor;
      if (customColor !== undefined && (typeof customColor !== "string" || !/^#[\da-f]{6}$/i.test(customColor))) {
        throw new TypeError(`${field}.customColor 必须是六位十六进制颜色，例如 #2563EB。`);
      }
      const ci = row.ci === undefined ? undefined : requireNumber(row.ci, `${field}.ci`, 0);
      if (ci !== undefined && ci > 1e6) {
        throw new RangeError(`${field}.ci 必须小于或等于 1,000,000。`);
      }
      const votes = row.votes === undefined ? undefined : requireNumber(row.votes, `${field}.votes`, 0);
      if (votes !== undefined && !Number.isInteger(votes)) {
        throw new TypeError(`${field}.votes 必须是非负整数。`);
      }
      const model: RankedModel = {
        ...(rowId === undefined ? {} : { rowId }),
        ...(customColor === undefined ? {} : { customColor }),
        ...(row.visualLabel === undefined ? {} : {
          visualLabel: requireText(row.visualLabel, `${field}.visualLabel`, RANKING_CHART_LABEL_LIMIT),
        }),
        ...readIdentity(row, field, participants),
        score: requireNumber(row.score, `${field}.score`, -1e9),
        cost: row.cost === null || row.cost === 0 ? row.cost : requireNumber(row.cost, `${field}.cost`, 1e-6),
        publicApi: row.publicApi,
        ...(row.taskMinutes === undefined ? {} : { taskMinutes: row.taskMinutes === null ? null : requireNumber(row.taskMinutes, `${field}.taskMinutes`, 0) }),
        ...(row.hidden === undefined ? {} : { hidden: row.hidden }),
        ...(row.featured === undefined ? {} : { featured: row.featured }),
        ...(ci === undefined ? {} : { ci }),
        ...(votes === undefined ? {} : { votes }),
      };
      if (model.participant && !row.originalMeasurement && (model.ci !== undefined || model.votes !== undefined)) {
        throw new TypeError(field + " 的参评项置信度或票数须随明确绑定的原测记录提供。");
      }
      if (row.originalIdentity !== undefined) {
        const key = `${field}.originalIdentity`;
        model.originalIdentity = readIdentity(requireObject(row.originalIdentity, key), key);
        if (row.originalMeasurement === undefined) throw new TypeError(`${key} 缺少对应的原始测量记录。`);
      }
      return row.originalMeasurement === undefined ? model :
        applyMeasurement(model, readMeasurement(row.originalMeasurement, `${field}.originalMeasurement`, checks));
    }),
  });
}
