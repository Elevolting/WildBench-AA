import { paints, seriesPaint, validFigureOverrideId, type FigureStyle } from "../../../shared/figure-style";
import { distinguishSeries, modelSeriesStyle } from "./series-identity";
import { markContrast } from "./chart-bar-fill";
import { figureRows, figureInk } from "../figure-paint";
import type { ChartSpec, MetricRow } from "../../../shared/charts/chart-spec";
import { chartDefinitions } from "../../../shared/charts/chart-definitions";

// Legacy chart rows have no permanent row IDs. Keep slots stable across value
// changes, visibility, sorting and selection; identical identities share a slot.
export function metricKey(row: MetricRow, category = false) {
  return category ? JSON.stringify(row.group) : JSON.stringify([row.provider, row.name, row.group]);
}

// Many templates use the provider as their group. Show it once in the
// picker while keeping the complete identity for bindings and sorting.
export function metricLabel(row: MetricRow) {
  return [row.name, row.provider, row.group !== row.provider && row.group].filter(Boolean).join(" · ");
}

export function metricPalette(style: FigureStyle, rows: readonly MetricRow[], category = false) {
  const keys = rows.map(row => metricKey(row, category));
  const { colors } = figureRows(style, keys);
  return keys.map(key => colors.get(key)!);
}

/** Match the exact keys used by metricPalette/benchmark colors. These
 * labels are hints for a palette slot, never a row binding or stored ID. */
export function metricSlots(source: {
  rows: readonly MetricRow[]; measures: readonly { label: string }[];
  selection?: readonly number[]; kind: string;
}, byMeasure: boolean) {
  if (source.kind === "group" && byMeasure) {
    return source.measures.map(({ label }) => ({ id: label, label, paletteRole: "基准" as const, paletteOnly: true }));
  }
  const selected = source.kind !== "benchmark-editions" && source.selection && new Set(source.selection);
  const category = source.kind === "category";
  const entries = new Map<string, { label: string; visible: boolean }>();
  source.rows.forEach((row, index) => {
    const id = metricKey(row, category);
    const visible = source.kind === "benchmark-editions" ? !row.hidden : !selected || selected.has(index);
    const previous = entries.get(id);
    if (previous) { previous.visible ||= visible; return; }
    const label = category ? row.group || "未分组" : metricLabel(row);
    entries.set(id, { label, visible });
  });
  return [...entries].map(([id, { label, visible }]) => ({
    id, label: visible ? label : label + "（未显示）", paletteOnly: true,
    paletteRole: category ? "类别" as const : "模型" as const,
  }));
}

/** Hiding a neighbor must not reassign a repeated-color series' automatic
 * line or point. Solve collisions on the complete authored roster, then
 * project the result. Without a custom palette keep the old visible groups. */
export function radarSeries(rows: readonly MetricRow[], colors: readonly string[], selection?: readonly number[], style?: FigureStyle) {
  const palette = paints(style, "palette");
  const overrides = new Set(style?.series?.filter(item => item.color).map(item => item.id));
  const needsEdge = paints(style, "background") && colors.some(color => markEdge(style, color));
  const anchored = palette || overrides.size > 0 || needsEdge;
  const visible = !anchored && selection ? selection.map(index => rows[index]) : rows;
  const keys = rows.map(row => metricKey(row));
  const slots = style && new Map([...new Set(keys)].sort().map((id, index) => [id, index]));
  const assigned = distinguishSeries(visible.map((row, i) => {
    const siblings = visible.filter(item => item.provider === row.provider).map(item => item.name);
    const choiceKey = metricKey(row);
    const original = { ...modelSeriesStyle(row.name, siblings), color: colors[!anchored && selection ? selection[i] : i] };
    const paint = style ? seriesPaint(style, choiceKey, keys, original, slots) : original;
    return { label: row.name, choiceKey, provider: row.provider, ...paint,
      edge: palette || paints(style, "background") || overrides.has(choiceKey) ? markEdge(style, paint.color) : undefined };
  }), style, true);
  return anchored && selection ? selection.map(index => assigned[index]) : assigned;
}

/** These palette-only charts reserve distinct source names even while
 * comparing just two models. A series with a matching name must not be
 * treated as a provider, nor should either create a per-series override. */
export function nominalSlots(
  source: { kind: string; rows: readonly { provider: string }[] } |
          { kind: string; points: readonly { series: string }[] },
  choices: { first?: number; second?: number },
) {
  if ("points" in source) {
    if (source.kind !== "quarter") return;
    return [...new Set(source.points.map(point => point.series))].map(id => ({
      id, label: id, paletteOnly: true, paletteRole: "系列" as const,
    }));
  }
  if (!["paired", "baseline", "interval", "box", "personality-ranking", "trait-elo"].includes(source.kind)) return;
  const shown = source.kind === "trait-elo"
    ? new Set([source.rows[choices.first ?? 0]?.provider, source.rows[choices.second ?? 1]?.provider]) : undefined;
  return [...new Set(source.rows.map(row => row.provider))].map(id => ({
    id, label: shown && !shown.has(id) ? id + "（未显示）" : id, paletteOnly: true, paletteRole: "厂商" as const,
  }));
}

/** Preserve the original encoding: one swatch per provider, not per sorted row. */
export function providerPalette(style: FigureStyle | undefined, rows: readonly { provider: string }[]) {
  return style && paints(style, "palette") ? figureRows(style, rows.map(row => row.provider)).colors : undefined;
}

/** Current colors are an input, not a cache: the joined provider palette may change without changing the chart. */
export function galleryStyleSlots(spec: ChartSpec, groups: readonly { label: string; originalColor?: string }[] | undefined,
  radarColors: readonly string[] | undefined, byMeasure: boolean, choices: { first?: number; second?: number }) {
  const entries = groups ? groups.map(({ label, originalColor }) => ({ id: label, label, originalColor })) :
    spec.kind === "radar" ? spec.rows.map((row, i) => ({ id: metricKey(row), originalColor: radarColors?.[i], label: metricLabel(row) })) : undefined;
  const slots = "measures" in spec && spec.kind !== "radar" && chartDefinitions[spec.kind].palette
    ? metricSlots(spec, byMeasure) : nominalSlots(spec, choices);
  if (!entries) return slots;
  return [...new Map(entries.map(item => [item.id, item])).values()].map(item => ({
    ...item, paletteOnly: !validFigureOverrideId(item.id, "series"),
  }));
}

export function markEdge(style: FigureStyle | undefined, color: string) {
  return style && markContrast(color, style.background) < 3 ? figureInk(style, style.text) : undefined;
}

/** A lower-opacity segment may still use its own swatch as the edge.
 * An authored fill that itself blends into the canvas needs the ink instead. */
export function barOutline(swatch: string, surface: string, ink: string, tonal = false) {
  return markContrast(swatch, surface) < 3 ? ink : tonal ? swatch : undefined;
}

export function markRing(style: FigureStyle | undefined, color: string) {
  const edge = markEdge(style, color);
  return edge && `0 0 0 1px ${edge}`;
}

/** Same interpolation as CSS color-mix(in srgb); explicit hex lets us pick
 * legible text per cell and makes PNG output independent of CSS support. */
export function heatCell(style: FigureStyle, normalized: number) {
  const end = normalized <= 0.5 ? style.negative : style.positive;
  const weight = Math.min(1, Math.abs(normalized - 0.5) * 2);
  const background = "#" + [1, 3, 5].map(offset => {
    const channel = (hex: string) => parseInt(hex.slice(offset, offset + 2), 16);
    return Math.round(channel(style.neutral) * (1 - weight) + channel(end) * weight).toString(16).padStart(2, "0");
  }).join("");
  const color = figureInk({ ...style, background }, style.text);
  return { backgroundColor: background, color };
}

/** This maps the actual mark encoding, not the legacy provider-color selector. */
export function chartStyleMode(kind: import("../../../shared/charts/chart-spec").ChartSpec["kind"]) {
  switch (kind) {
    case "column": case "category": case "multiples": return "bars";
    case "scatter": case "frontier": return "scatter";
    case "linked": case "line": case "calibration": case "step": case "radar": return "series";
    case "heatmap": return "heatmap";
    case "rank-correlation": return "correlation";
    case "ternary": case "personality-tree": case "fingerprint": case "cumulative": case "histogram": case "bullet": case "area-bubble": case "band-line": return "ink";
    case "group": case "stack": case "share": case "matrix": case "benchmark-editions":
    case "paired": case "baseline": case "quarter": case "interval": case "box":
    case "personality-ranking": case "trait-elo": return "palette";
  }
}
