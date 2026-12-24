import { readFigureStyle, type FigureStyle } from "../../../shared/figure-style";
import type { ChartDocument } from "../../../shared/charts/chart-document";

// The scalar intent has a unique spelling, including when restoring defaults.
// No work document, series values, assets or personal preset names are stored.
export function styleKey(value?: FigureStyle): string {
  return value === undefined ? "null" : JSON.stringify(readFigureStyle(value));
}

export function styleValue(text: string): FigureStyle | undefined {
  return text === "null" ? undefined : readFigureStyle(JSON.parse(text));
}

export function validStyleKey(text: unknown): text is string {
  if (typeof text !== "string") return false;
  try { return styleKey(styleValue(text)) === text; }
  catch { return false; }
}

export function withFigure<T extends ChartDocument>(card: T, text: string): T {
  const style = styleValue(text);
  const appearance = { ...card.appearance };
  if (style) appearance.figureStyle = style;
  else delete appearance.figureStyle;
  return { ...card, appearance };
}
