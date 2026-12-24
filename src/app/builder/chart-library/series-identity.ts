import { paints, type FigureStyle } from "../../../shared/figure-style";
import { seriesColor } from "../../../shared/charts/chart-spec";

const dashes = ["solid", "7 4", "2 3", "9 3 2 3"];
const symbols = ["circle", "square", "diamond"] as const;

export function modelSeriesStyle(name: string, siblingNames: string[]): { dash: string; symbol: "circle" | "square" | "diamond" } {
  const index = [...new Set(siblingNames)].sort().indexOf(name);
  return ordinalSeriesStyle(index);
}

export function ordinalSeriesStyle(index:number):{dash:string;symbol:typeof symbols[number]}{
  return {dash:dashes[Math.max(0,index)%dashes.length],symbol:symbols[Math.max(0,index)%symbols.length]};
}

export function statisticalColor(name: string): string {
  let hash = 0;
  for (const character of name) hash = (hash * 31 + character.codePointAt(0)!) >>> 0;
  return seriesColor(hash);
}

// Measured from the AA Trends cost-per-task threshold legend on 2026-11-30.
const progressIndexColors = new Map([
  ["Progress Index ≥ 260", "#4CC35F"],
  ["Progress Index ≥ 280", "#ED1372"],
  ["Progress Index ≥ 300", "#A78BFA"],
  ["Progress Index ≥ 320", "#7C70DD"],
  ["Progress Index ≥ 340", "#1E1B4B"],
]);

export function progressThresholdColor(series: string): string | undefined {
  return progressIndexColors.get(series);
}

type PaintedSeries = {
  edge?: string;
  label: string;
  choiceKey?: string;
  paintKey?: string;
  color: string;
  symbol: typeof symbols[number];
  dash?: string;
};

/** A short custom palette can give unrelated vendors identical marks.
 * Keep the chosen colors and all explicit shapes/lines. Allocate only
 * automatic channels, in identity order, never based on the visible rank. */
export function distinguishSeries<T extends PaintedSeries>(items: T[], style: FigureStyle | undefined, linked: boolean): T[] {
  const palette = paints(style, "palette");
  // A paper-only edit may require the same outline for two previously
  // identical vendor colors. Only outlined marks are eligible for a new
  // automatic cue. Unaffected or explicitly drawn marks stay untouched.
  const paper = paints(style, "background");
  if (!style || (!palette && !paper && !style.series?.some(item => item.color))) return items;
  const overrides = new Map(style.series?.map(item => [item.id, item]));
  const result = [...items];
  const occupied = new Map<string, Set<string>>();
  const slots = items.map((item, index) => {
    const id = item.choiceKey ?? item.label;
    const override = overrides.get(item.paintKey ?? id);
    const owned = palette || !!override?.color || (paper && !!item.edge);
    const line = linked && owned && (override?.lineStyle ?? style.lineStyle) === "auto";
    const point = owned && (override?.pointShape ?? style.pointShape) === "auto";
    return { id, item, index, line, point, freedom: Number(line) + Number(point) };
  });
  // Lock untouched series first, then honor any manual choice before
  // assigning the remaining available shape/dash combinations.
  slots.sort((a, b) => a.freedom - b.freedom || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const { item, index, line, point } of slots) {
    const color = item.color.toLowerCase();
    const used = occupied.get(color) ?? new Set<string>();
    occupied.set(color, used);
    const signature = (dash: string | undefined, symbol: string) => (linked ? dash ?? "solid" : "") + ":" + symbol;
    const original = signature(item.dash, item.symbol);
    if (!used.has(original)) { used.add(original); continue; }
    if (!line && !point) continue;
    // 4 and 3 are coprime, so a single loop traverses all twelve pairs.
    for (let i = 0; i < dashes.length * symbols.length; i++) {
      const dash = line ? dashes[i % dashes.length] : item.dash;
      const symbol = point ? symbols[i % symbols.length] : item.symbol;
      const key = signature(dash, symbol);
      if (used.has(key)) continue;
      used.add(key);
      result[index] = { ...item, symbol, dash };
      break;
    }
  }
  return result;
}
