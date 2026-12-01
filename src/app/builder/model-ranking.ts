import { getCustomProvider } from "./custom-logos";
import { findCatalogProvider } from "./provider-catalog";

export interface RankedModel {
  name: string;
  provider: string;
  score: number;
  cost: number | null;
  publicApi: boolean | null;
  featured?: boolean;
  ci?: number;
  votes?: number;
}

export interface RankingDataset {
  title: string;
  metric: string;
  source: string;
  sourceUrl: string;
  costLabel?: string;
  models: RankedModel[];
}

export type CostedModel = RankedModel & { cost: number };

type JsonValue = string | number | boolean | null | JsonObject | JsonValue[];
interface JsonObject {
  [key: string]: JsonValue | undefined;
}

const extraProviders = new Map([
  ["Alibaba", ["#FF7018", "alibaba.svg"]],
  ["Tencent", ["#5CB9FF", "tencent.svg"]],
  ["InclusionAI", ["#4FB5FF", "inclusionai.jpg"]],
  ["Thinking Machines", ["#676767", "thinking-machines.svg"]],
  ["Xiaomi", ["#FF6900", "xiaomi.svg"]],
  ["Reflection", ["#195428", "reflection.svg"]],
  ["NVIDIA", ["#76B900", "nvidia.svg"]],
  ["Mistral", ["#F32E02", "mistral.svg"]],
  ["Microsoft AI", ["#4252aa", "microsoft-ai.svg"]],
  ["KlingAI", ["#6e4192", "kling.svg"]],
  ["Institute of Foundation Models", ["#475569", "ifm.svg"]],
]);

const builderColors: Record<string, string> = {
  Anthropic: "#CC785C", OpenAI: "#1F1F1F", Google: "#34A853", DeepSeek: "#2243E6",
  "Moonshot AI": "#047AFE", "Z AI": "#1C7FF8",
};

const providerAliases = new Map([
  ["Kimi", "Moonshot AI"],
  ["SpaceXAI", "xAI"],
  ["Z.ai", "Z AI"],
]);

const palette = ["#336b90", "#a25155", "#497642", "#78519e", "#9a601f", "#2a7772"];
const scoreFormatter = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 3 });
const costFormatter = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 4 });

export function providerBrand(provider: string) {
  const custom = getCustomProvider(provider);
  const extra = extraProviders.get(provider);
  if (extra) {
    return {
      color: custom ? custom.color : extra[0],
      logo: custom?.logo ?? `/img/builder-providers/${extra[1]}`,
    };
  }

  const canonical = providerAliases.get(provider) ?? provider;
  const catalog = findCatalogProvider(canonical);
  if (catalog) {
    return {
      color: custom?.color ?? builderColors[canonical] ?? catalog.color,
      logo: custom?.logo ?? (catalog.logoFile ? `/img/builder-providers/${catalog.logoFile}` : null),
    };
  }

  if (custom) return { color: custom.color, logo: custom.logo ?? null };

  const index = Array.from(provider).reduce((sum, char) => sum + (char.codePointAt(0) ?? 0), 0);
  return { color: palette[index % palette.length], logo: null };
}

export function providerMonogram(provider: string): string {
  const words = provider.trim().split(/\s+/);
  const characters = words.length > 1
    ? [Array.from(words[0])[0], Array.from(words[words.length - 1])[0]]
    : Array.from(provider).slice(0, 2);
  return characters.join("").toUpperCase();
}

export function formatScore(score: number): string {
  return scoreFormatter.format(score);
}

export function formatCost(cost: number | null): string {
  return cost === null ? "—" : `$${costFormatter.format(cost)}`;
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

export function readDataset(text: string): RankingDataset {
  const input: JsonValue = JSON.parse(text.replace(/^\uFEFF/, ""));
  const { title, metric, source, sourceUrl, costLabel, models } = requireObject(input, "榜单");
  if (!Array.isArray(models) || models.length < 1 || models.length > 500) {
    throw new RangeError("models 必须包含 1 到 500 条模型。");
  }

  const url = requireText(sourceUrl, "sourceUrl", 2048);
  if (url !== "#" && !/^https?:\/\//i.test(url)) {
    throw new TypeError("sourceUrl 必须是 HTTP(S) 地址。没有链接时请填 #。");
  }
  if (url !== "#") new URL(url);

  const parsedCostLabel = costLabel === undefined ? undefined : requireText(costLabel, "costLabel", 60);

  return {
    title: requireText(title, "title", 100),
    metric: requireText(metric, "metric", 50),
    source: requireText(source, "source", 160),
    sourceUrl: url,
    ...(parsedCostLabel === undefined ? {} : { costLabel: parsedCostLabel }),
    models: models.map((value, index) => {
      const field = `models[${index}]`;
      const row = requireObject(value, field);
      if (row.publicApi !== null && typeof row.publicApi !== "boolean") {
        throw new TypeError(`${field}.publicApi 必须是 true、false 或 null。`);
      }
      if (row.featured !== undefined && typeof row.featured !== "boolean") {
        throw new TypeError(`${field}.featured 必须是布尔值。`);
      }
      const ci = row.ci === undefined ? undefined : requireNumber(row.ci, `${field}.ci`, 0);
      if (ci !== undefined && ci > 1e6) {
        throw new RangeError(`${field}.ci 必须小于或等于 1,000,000。`);
      }
      const votes = row.votes === undefined ? undefined : requireNumber(row.votes, `${field}.votes`, 0);
      if (votes !== undefined && !Number.isInteger(votes)) {
        throw new TypeError(`${field}.votes 必须是非负整数。`);
      }
      return {
        name: requireText(row.name, `${field}.name`, 120),
        provider: requireText(row.provider, `${field}.provider`, 60),
        score: requireNumber(row.score, `${field}.score`, -1e9),
        cost: row.cost === null || row.cost === 0 ? row.cost : requireNumber(row.cost, `${field}.cost`, 1e-6),
        publicApi: row.publicApi,
        ...(row.featured === undefined ? {} : { featured: row.featured }),
        ...(ci === undefined ? {} : { ci }),
        ...(votes === undefined ? {} : { votes }),
      };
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

export function positiveCostModels(models: RankedModel[]): CostedModel[] {
  return models.filter((row): row is CostedModel => row.cost !== null && row.cost > 0);
}

export function paretoFrontier(models: CostedModel[]): CostedModel[] {
  const byCost = [...models].sort((a, b) => a.cost - b.cost || b.score - a.score);
  const frontier: CostedModel[] = [];
  for (const model of byCost) {
    if (model.score > (frontier.at(-1)?.score ?? -Infinity)) frontier.push(model);
  }
  return frontier;
}
