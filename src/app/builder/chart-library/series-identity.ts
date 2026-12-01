import { seriesColor } from "./chart-spec";

export function modelSeriesStyle(name: string, siblingNames: string[]): { dash: string; symbol: "circle" | "square" | "diamond" } {
  const index = [...new Set(siblingNames)].sort().indexOf(name);
  const dashes = ["solid", "7 4", "2 3", "9 3 2 3"];
  const symbols = ["circle", "square", "diamond"] as const;
  return { dash: dashes[Math.max(0, index) % dashes.length], symbol: symbols[Math.max(0, index) % symbols.length] };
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
