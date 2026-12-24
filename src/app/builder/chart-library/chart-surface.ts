import { paints, paintValue, resolveFigure, type FigureStyle } from "../../../shared/figure-style";
import { activeFigurePaper } from "../../../shared/figure-frame";
import type { NativeObservationKind } from "../../../shared/charts/native-observation-order";
import type { NativeHistogramSvgStyle } from "../../../shared/charts/histogram-native-svg";
import type { ChartAppearance } from "../../../shared/charts/chart-document";
import type { ChartSpec } from "../../../shared/charts/chart-spec";
import { figureDark, figureInk } from "../figure-paint";
import { scopedFigure } from "../figure-scope";
import { markContrast } from "./chart-bar-fill";
import { chartStyleMode } from "./metric-paint";

// Match the existing .aaCard skins. An old chart has no author palette:
// provider colors are resolved by the renderer, not inferred from the preset.
const skins = {
  aa: { background: "#ffffff", text: "#111318", grid: "#e2e5ec", accent: "#7c3aed" },
  warm: { background: "#faf7f2", text: "#1c1917", grid: "#d6cfc2", accent: "#7c3aed" },
  dark: { background: "#0f172a", text: "#f8fafc", grid: "#334155", accent: "#7c3aed" },
  academic: { background: "#ffffff", text: "#111318", grid: "#111111", accent: "#111111" },
};

// Native missing cells have their own --control surface. A sparse text
// edit must leave that surface alone and be legible on it, not just paper.
// Custom sheets already use a contrast-checked control wash in figureCardStyle.
export function heatMissingInk(style?: FigureStyle) {
  if (!style || !paints(style, "text") || paints(style, "background")) return;
  const background = style.background === skins.warm.background ? "#f2ede3"
    : style.background === skins.dark.background ? "#1e293b" : "#f5f6fa";
  return figureInk({ ...style, background }, style.text);
}

// The native heat scale mixes paper with each reference and then
// interpolates those stops. Only the picker rounds stops to 8-bit hex.
function heatStops(surface: string) {
  function mix(color: string, amount: number) {
    return [1, 3, 5].map(offset => {
      const component = (hex: string) => parseInt(hex.slice(offset, offset + 2), 16);
      return component(surface) * (1 - amount) + component(color) * amount;
    });
  }
  return { positive: mix("#459957", .38), negative: mix("#d86e66", .34), neutral: mix("#b4ac64", .05) };
}

function rgbHex(values: number[], quantize: (v: number) => number) {
  return "#" + values.map(v => quantize(v).toString(16).padStart(2, "0")).join("");
}

export function heatDefaults(background: string) {
  const { positive, negative, neutral } = heatStops(background);
  return { positive: rgbHex(positive, Math.round), negative: rgbHex(negative, Math.round), neutral: rgbHex(neutral, Math.round) };
}

export function nativeHeatInk(style?: FigureStyle) {
  if (!style || !(paints(style, "background") || paints(style, "text"))) return;
  const { positive, negative, neutral } = heatStops(style.background);
  const { text } = style;
  return (value: number) => {
    const end = value <= .5 ? negative : positive;
    const amount = Math.abs(value - .5) * 2;
    const cell = neutral.map((start, i) => start + (end[i] - start) * amount);
    // Bound both the fractional CSS surface and its rasterized RGB. Early
    // rounding of the stops can incorrectly accept #747474 near the midpoint.
    const lower = rgbHex(cell, Math.floor);
    const upper = rgbHex(cell, Math.ceil);
    if (markContrast(text, lower) >= 4.5 && markContrast(text, upper) >= 4.5) return text;
    return markContrast("#000000", lower) >= 4.5 ? "#000000" : "#ffffff";
  };
}

/** The exported image must use the same background as the visible card. */
export function chartBackground(appearance: ChartAppearance) {
  const paper = appearance.figureStyle?.frame?.background;
  if (paper && paper !== "auto") return paper;
  return paintValue(appearance.figureStyle, "background") ?? skins[appearance.theme].background;
}

export function chartDefaults({ theme, labelPosition }: ChartAppearance, kind?: ChartSpec["kind"]): Partial<FigureStyle> {
  const defaults = { ...skins[theme], labelPosition, fontSize: 13, fontWeight: 500 as const };
  // These older plots have their own branch/curve colors, independent of
  // the heading accent. Show the plotted value in the inspector and keep
  // it intact when only the paper changes.
  if (kind === "personality-tree") return { ...defaults, accent: "#755096" };
  if (kind === "cumulative") return { ...defaults, accent: "#5480aa" };
  if (kind === "heatmap") return { ...defaults, ...heatDefaults(defaults.background) };
  if (kind === "rank-correlation") return { ...defaults, positive: "#5480aa", negative: "#b57745" };
  return defaults;
}

/** Native SVG/PDF data pages have an opaque paper. Resolve ink on that actual
 * paper, never on a hidden swatch or on an assumed transparent PNG matte. */
export function nativeVectorPaper(appearance: ChartAppearance, kind: NativeObservationKind): NativeHistogramSvgStyle {
  const paper = chartBackground(appearance), style = appearance.figureStyle;
  const defaults = chartDefaults(appearance, kind), frame = activeFigurePaper(style?.frame);
  const requested = paintValue(style, "text") ?? defaults.text ?? "#111318";
  return {
    paper, text: style ? figureInk({ ...style, background: paper, text: requested }, requested) : requested,
    accent: paintValue(style, "accent") ?? "#7c3aed", grid: defaults.grid ?? "#c8cbd3",
    showTitle: frame?.title !== "hidden", showSubtitle: frame?.subtitle !== "hidden", showSource: frame?.source !== "hidden",
  };
}

/** Renaming a source removes its old key from the drawing, not the document.
 * Use every authored key (including temporarily hidden series), never the
 * current selection or a label guessed from another row. */
export function liveSeries(style: FigureStyle | undefined, roster?: readonly string[]) {
  if (!style?.series?.length || !roster) return style;
  const present = new Set(roster);
  const series = style.series.filter(item => present.has(item.id));
  if (series.length === style.series.length) return style;
  if (!series.length && style.localOnly) return undefined;
  return { ...style, series: series.length ? series : undefined };
}

// Chart rows in the legacy library have no stable IDs. Ignore bindings
// from Studio rows, but preserve every original field in the saved file.
export function chartPaintScope(kind: ChartSpec["kind"], style?: FigureStyle) {
  return scopedFigure(chartStyleMode(kind), style, false);
}

export function chartPalette(kind: ChartSpec["kind"], source?: FigureStyle) {
  const style = chartPaintScope(kind, source);
  const mode = chartStyleMode(kind);
  if (mode === "ink") return paints(style, "accent");
  if (mode === "heatmap" || mode === "correlation") {
    return paints(style, "positive") || paints(style, "negative") || (mode === "heatmap" && paints(style, "neutral"));
  }
  return paints(style, "palette") || !!style?.series?.some(entry => entry.color);
}

// Pass a view (never a document) to glyphs. A partial font, grid, or
// background adjustment must not enable a palette on unrelated marks.
export function chartArtwork(kind: ChartSpec["kind"], settings?: ChartAppearance) {
  const style = chartPaintScope(kind, settings?.figureStyle);
  if (settings && style?.localOnly) return { ...style, ...chartDefaults(settings, kind) };
  if (!settings || !style?.applied) return style;
  const mode = chartStyleMode(kind);
  // Provide the canvas to low-contrast outlines even when the author kept
  // the original palette. Never infer an authored palette from this object.
  const paperAware = mode === "palette" || mode === "correlation" || mode === "heatmap"
    || kind === "personality-tree" || kind === "cumulative";
  const paper = paperAware && paints(style, "background");
  const cellText = mode === "heatmap" && paints(style, "text");
  const track = kind === "benchmark-editions" && paints(style, "grid");
  if (mode === "bars" || mode === "series" || mode === "scatter" || paper || cellText || track || chartPalette(kind, style)) {
    const defaults = chartDefaults(settings, kind);
    // Custom paper selects the matching AA light/dark frame. This chart's
    // miniature bars sit on --line rather than on the page itself.
    if (kind === "benchmark-editions" && paper) defaults.grid = skins[figureDark(style) ? "dark" : "aa"].grid;
    if (kind === "heatmap" && paints(style, "background")) Object.assign(defaults, heatDefaults(style.background));
    return resolveFigure(style, defaults);
  }
  return undefined;
}
