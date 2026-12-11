import { getCustomProvider } from "./custom-logos";
import { MODEL_LABEL_MAX_LENGTH } from "./model-label";
import { findCatalogProvider } from "./provider-catalog";
import { applyMeasurement, snapshotMeasurement, type SourceMeasurement } from "./score-measurement";

export const RANKING_TEXT_LIMITS = {
  provider: 60,
  endpoint: 120,
  serviceTier: 60,
} as const;
export const RANKING_MODEL_LIMIT = 500;

export interface RankedModel {
  rowId?: string;
  customColor?: string;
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
  endpoint?: string;
  serviceTier?: string;
  taskMinutes?: number;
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

const studioPreviewViews = ["index", "cost", "compare", "quadrant", "lollipop", "provider", "provider-distribution", "multi", "ci", "tier", "podium", "gap", "dot", "distribution", "budget"] as const;
const studioScoreSuffixes = ["", "%", " 分", " Elo", " tok/s", " ms"] as const;

export type StudioPreviewView = typeof studioPreviewViews[number];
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

type JsonValue = string | number | boolean | null | JsonObject | JsonValue[];
interface JsonObject {
  [key: string]: JsonValue | undefined;
}

const providerAliases = new Map([
  ["Z.ai", "Z AI"],
]);

const palette = ["#336b90", "#a25155", "#497642", "#78519e", "#9a601f", "#2a7772"];
const scoreFormatter = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 3 });
const smallScoreFormatter = new Intl.NumberFormat("zh-CN", { maximumSignificantDigits: 5, useGrouping: false });
const costFormatter = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 4 });
const currencyCodes = new Set(Intl.supportedValuesOf("currency"));

export function providerBrand(provider: string) {
  const custom = getCustomProvider(provider);
  const canonical = providerAliases.get(provider) ?? provider;
  const catalog = findCatalogProvider(canonical);
  if (catalog) {
    const logoFile = catalog.logoVariants?.find((variant) => variant.file === custom?.logoVariant)?.file ?? catalog.logoFile;
    return {
      color: custom?.color ?? catalog.color,
      colorSource: "provider" as const,
      logo: custom?.logo ?? (logoFile ? `/img/builder-providers/${logoFile}` : null),
    };
  }

  if (custom) return { color: custom.color, colorSource: "provider" as const, logo: custom.logo ?? null };

  const index = Array.from(provider).reduce((sum, char) => sum + (char.codePointAt(0) ?? 0), 0);
  return { color: palette[index % palette.length], colorSource: "generic" as const, logo: null };
}

export function providerMonogram(provider: string): string {
  const words = provider.trim().split(/\s+/);
  const characters = words.length > 1
    ? [Array.from(words[0])[0], Array.from(words[words.length - 1])[0]]
    : Array.from(provider).slice(0, 2);
  return characters.join("").toUpperCase();
}

export function formatScore(score: number): string {
  return score !== 0 && Math.abs(score) < 0.01 ? smallScoreFormatter.format(score) : scoreFormatter.format(score);
}

export function formatCost(cost: number | null): string {
  return cost === null ? "—" : `$${costFormatter.format(cost)}`;
}

export function secondaryMeasure(label: string | undefined): { kind: "currency" | "token" | "other"; unit: string } {
  // The final parenthetical unit is part of the saved axis label.
  const name = label?.trim() ?? "";
  const unit = name.match(/[（(]([^()（）]+)[）)]$/)?.[1].trim() ?? "";
  const explicitUnit = unit || name;
  if (!name || /^(?:USD|US\$|\$|美元)$/i.test(explicitUnit)) return { kind: "currency", unit: "USD" };
  if (explicitUnit === "€") return { kind: "currency", unit: "EUR" };
  if (explicitUnit === "£") return { kind: "currency", unit: "GBP" };
  if (explicitUnit === "人民币") return { kind: "currency", unit: "CNY" };
  if (currencyCodes.has(explicitUnit.toUpperCase())) return { kind: "currency", unit: explicitUnit.toUpperCase() };
  const tokenLabel = /\btokens?\b|词元/i.test(name) && !/价格|成本|费用|price|cost/i.test(name);
  if (/^(?:k\s*)?tokens?$|^千?词元$/i.test(unit) || tokenLabel && (!unit || /^k$/i.test(unit))) {
    return { kind: "token", unit: /^k|^千/i.test(unit) || /千词元/.test(name) ? "k Token" : "Token" };
  }
  return { kind: "other", unit };
}

export function isTokenVolume(label: string | undefined): boolean {
  return secondaryMeasure(label).kind === "token";
}

export function formatSecondaryValue(value: number | null, label: string | undefined): string {
  if (value === null) return "—";
  const { kind, unit } = secondaryMeasure(label);
  if (kind === "currency" && unit === "USD") return formatCost(value);
  if (unit === "k Token") return `${formatScore(value)}k`;
  return [formatScore(value), unit].filter(Boolean).join(" ");
}

export function formatSecondaryEfficiency(score: number, value: number | null, unit: string): string {
  if (value === null || value <= 0 || !unit) return "—";
  const efficiency = score / value;
  return Number.isFinite(efficiency) ? `${costFormatter.format(efficiency)} / ${unit}` : "—";
}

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
  const view = studioPreviewViews.find(option => option === fields.view);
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
  const input: JsonValue = JSON.parse(text.replace(/^\uFEFF/, ""));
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

export function readLeaderboardBackup(text: string): { dataset: RankingDataset; customColors: Record<string, string> } {
  const input: JsonValue = JSON.parse(text.replace(/^\uFEFF/, ""));
  const record = requireObject(input, "榜单");
  return { dataset: readDatasetFields(record), customColors: readLeaderboardColors(record.customColors) };
}

export function serializeLeaderboardBackup(dataset: RankingDataset, customColors: Record<string, string>): string {
  const backup = Object.keys(customColors).length ? { ...dataset, customColors } : dataset;
  return JSON.stringify(backup, null, 2);
}

function readMeasurement(value: JsonValue, field: string): SourceMeasurement {
  const raw = requireObject(value, field);
  const sourceUrl = requireText(raw.sourceUrl, `${field}.sourceUrl`, 2048);
  if (sourceUrl !== "#" && !/^https?:\/\//i.test(sourceUrl)) throw new TypeError(`${field}.sourceUrl 必须是 HTTP(S) 地址或 #。`);
  const origin: SourceMeasurement = {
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
  return origin;
}

function readDatasetFields({ title, metric, source, sourceUrl, costLabel, sortDirection, displayOrder, studioSubtitle, studioPreview, models }: JsonObject): RankingDataset {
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
  const legacyLowMetric =
    (parsedTitle === "AA 任务耗时榜 (Time per Task · 分钟)" && parsedMetric === "分钟 / 任务") ||
    (parsedTitle === "前沿模型首 Token 延迟" && parsedMetric === "TTFT (秒)");

  const rowIds = new Set<string>();
  return {
    title: parsedTitle,
    metric: parsedMetric,
    source: requireText(source, "source", 160),
    sourceUrl: url,
    ...(parsedCostLabel === undefined ? {} : { costLabel: parsedCostLabel }),
    ...(parsedStudioSubtitle === undefined ? {} : { studioSubtitle: parsedStudioSubtitle }),
    ...(parsedStudioPreview === undefined ? {} : { studioPreview: parsedStudioPreview }),
    ...(displayOrder === undefined ? {} : { displayOrder }),
    sortDirection: sortDirection ?? (legacyLowMetric ? "asc" : "desc"),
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
        name: requireText(row.name, `${field}.name`, MODEL_LABEL_MAX_LENGTH),
        provider: requireText(row.provider, `${field}.provider`, RANKING_TEXT_LIMITS.provider),
        score: requireNumber(row.score, `${field}.score`, -1e9),
        cost: row.cost === null || row.cost === 0 ? row.cost : requireNumber(row.cost, `${field}.cost`, 1e-6),
        publicApi: row.publicApi,
        ...(row.endpoint === undefined ? {} : { endpoint: requireText(row.endpoint, `${field}.endpoint`, RANKING_TEXT_LIMITS.endpoint) }),
        ...(row.serviceTier === undefined ? {} : { serviceTier: requireText(row.serviceTier, `${field}.serviceTier`, RANKING_TEXT_LIMITS.serviceTier) }),
        ...(row.taskMinutes === undefined ? {} : { taskMinutes: requireNumber(row.taskMinutes, `${field}.taskMinutes`, 0) }),
        ...(row.hidden === undefined ? {} : { hidden: row.hidden }),
        ...(row.featured === undefined ? {} : { featured: row.featured }),
        ...(ci === undefined ? {} : { ci }),
        ...(votes === undefined ? {} : { votes }),
      };
      const original = row.originalMeasurement === undefined
        ? snapshotMeasurement(model, requireText(source, "source", 160), url)
        : readMeasurement(row.originalMeasurement, `${field}.originalMeasurement`);
      return original ? applyMeasurement(model, original) : model;
    }),
  };
}

export function scoreScale(values: readonly number[]): (value: number) => number {
  const low = Math.min(0, ...values);
  const span = Math.max(0, ...values) - low || 1;
  return value => (value - low) / span * 100;
}

export function scoreAxis(highest: number): { maximum: number; ticks: number[] } {
  const peak = Math.max(0.001, highest || 1);
  const interval = peak / 7;
  const scale = 10 ** Math.floor(Math.log10(interval));
  const step = ([1, 2, 2.5, 5, 10].find((factor) => factor * scale >= interval) ?? 10) * scale;
  const steps = Math.ceil(peak / step);
  const ticks = Array.from({ length: steps + 1 }, (_, index) => Number((index * step).toPrecision(12)));
  return { maximum: ticks[ticks.length - 1], ticks };
}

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

export function paretoFrontier(models: readonly CostedModel[], scoreDirection: SortDirection, costDirection: SortDirection): CostedModel[] {
  const byCost = [...models].sort((a, b) => compareMetric(a.cost, b.cost, costDirection) || compareMetric(a.score, b.score, scoreDirection));
  const frontier: CostedModel[] = [];
  for (const model of byCost) {
    const leader = frontier.at(-1);
    if (!leader || compareMetric(model.score, leader.score, scoreDirection) < 0
      || (model.score === leader.score && model.cost === leader.cost)) frontier.push(model);
  }
  return frontier;
}
