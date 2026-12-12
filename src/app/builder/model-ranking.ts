import { getCustomProvider } from "./custom-logos";
import { findCatalogProvider } from "./provider-catalog";
import { secondaryMeasure, type CostedModel, type RankedModel, type SortDirection } from "../../shared/ranking";
export * from "../../shared/ranking";

const providerAliases = new Map([
  ["Z.ai", "Z AI"],
]);

const palette = ["#336b90", "#a25155", "#497642", "#78519e", "#9a601f", "#2a7772"];
const scoreFormatter = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 3 });
const smallScoreFormatter = new Intl.NumberFormat("zh-CN", { maximumSignificantDigits: 5, useGrouping: false });
const costFormatter = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 4 });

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
