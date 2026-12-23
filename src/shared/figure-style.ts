import { readFigureFrame, type FigureFrame } from "./figure-frame";

/** Work-local paint, typography and paper. Never attach a preset name or mutable library reference to a work. */
export type FigureFont = "aa" | "editorial" | "sans";
export type FigureLine = "auto" | "solid" | "dashed" | "dotted";
export type FigurePoint = "auto" | "circle" | "square" | "diamond";
export interface FigureRowColor {
  id: string;
  color: string;
}
export interface FigureSeries {
  id: string;
  color?: string;
  lineStyle?: FigureLine;
  pointShape?: FigurePoint;
}
export interface FigureStyle {
  version: 1;
  /** An independent paper snapshot, never a color-preset channel. */
  frame?: FigureFrame;
  /** Only these per-ID overrides are active. Do not replace the existing
   * theme, palette, type, geometry or other series with a preset. */
  localOnly?: true;
  /** Only the named global fields have been edited on a legacy work.
   * Omitted on a complete preset or a style from before sparse edits. */
  applied?: readonly FigureChannel[];
  background: string;
  text: string;
  grid: string;
  accent: string;
  positive: string;
  neutral: string;
  negative: string;
  distribution: string;
  palette: readonly string[];
  font: FigureFont;
  fontSize: number;
  fontWeight: 400 | 500 | 600 | 700;
  barWidth: number;
  radius: number;
  spacing: number;
  lineStyle: FigureLine;
  pointShape: FigurePoint;
  labelPosition: "auto" | "top" | "inside";
  legend: "top" | "bottom" | "hidden";
  rowColors?: readonly FigureRowColor[];
  series?: readonly FigureSeries[];
}

export type FigureChannel = Exclude<keyof FigureStyle, "version" | "rowColors" | "series" | "localOnly" | "applied" | "frame">;

export const figureLimits = {
  fontSize: [10, 32], barWidth: [4, 48], radius: [0, 24], spacing: [0, 32],
  palette: [1, 24], rowColors: [0, 500], series: [0, 500],
} as const;

const classic: FigureStyle = {
  version: 1, background: "#ffffff", text: "#111214", grid: "#e5e7eb", accent: "#8842fd",
  positive: "#166534", neutral: "#6b7078", negative: "#991b1b", distribution: "#8842fd",
  palette: ["#7540da", "#148476", "#ce562d", "#2860cf", "#9b3873", "#68762d"],
  font: "aa", fontSize: 14, fontWeight: 500, barWidth: 8, radius: 2, spacing: 8,
  lineStyle: "auto", pointShape: "auto", labelPosition: "auto", legend: "top",
};

const channels = Object.keys(classic).filter(key => key !== "version") as FigureChannel[];

export const figurePresets: readonly { id: string; name: string; style: Readonly<FigureStyle> }[] = [
  { id: "classic", name: "AA 经典", style: classic },
  { id: "soft", name: "柔和低饱和", style: {
    ...classic, background: "#fbfaf8", text: "#363e48", grid: "#deddd8", accent: "#746892",
    positive: "#356f63", neutral: "#656471", negative: "#925165", distribution: "#8879a6",
    palette: ["#79689e", "#378273", "#b45852", "#477e9d", "#876278", "#836633"],
    font: "editorial", barWidth: 10, radius: 5, spacing: 10,
  } },
  { id: "contrast", name: "高对比", style: {
    ...classic, text: "#111318", grid: "#a8aebe", accent: "#4a1aab",
    positive: "#006542", neutral: "#394259", negative: "#ae1f30", distribution: "#5426b9",
    palette: ["#441ca4", "#006950", "#ac271e", "#154ab3", "#a31466", "#734b10"],
    font: "sans", fontSize: 16, fontWeight: 700, barWidth: 12, radius: 0, spacing: 12,
  } },
  { id: "accessible", name: "色觉友好", style: {
    ...classic, grid: "#d6dce3", accent: "#006da5",
    positive: "#006da5", neutral: "#505461", negative: "#a44100", distribution: "#007b68",
    palette: ["#0072b2", "#ce5a00", "#00795c", "#a04e86", "#795612", "#394150"],
    font: "sans", fontWeight: 600, barWidth: 11, radius: 3,
  } },
];

function invalid(field: string): never {
  throw new TypeError(`作品的图表样式「${field}」无效，请检查样式版本和字段范围。`);
}

function record(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some(key => !keys.includes(key))) invalid("字段");
  return value as Record<string, unknown>;
}

function color(value: unknown): string {
  return typeof value === "string" && /^#[a-f\d]{6}$/i.test(value) ? value : invalid("颜色");
}

function choice<const T extends string | number>(value: unknown, choices: readonly T[], name: string): T {
  return choices.find(item => item === value) ?? invalid(name);
}

function within(value: number, key: keyof typeof figureLimits) {
  const [min, max] = figureLimits[key];
  return Number.isInteger(value) && value >= min && value <= max ? value : invalid(key);
}

function number(value: unknown, key: keyof typeof figureLimits): number {
  return typeof value === "number" ? within(value, key) : invalid(key);
}

const line = (value: unknown) => choice(value, ["auto", "solid", "dashed", "dotted"], "线型");
const point = (value: unknown) => choice(value, ["auto", "circle", "square", "diamond"], "点形");
/** Style editor and decoder must agree on bindable IDs; measure UTF-16 as older files did. */
export function validFigureOverrideId(id: unknown, key: "rowColors" | "series"): id is string {
  return typeof id === "string" && id.length > 0 && id === id.trim() && id.length <= (key === "rowColors" ? 128 : 240) &&
    !Array.from(id).some(c => c.charCodeAt(0) < 32);
}

function overrides<T>(value: unknown, key: "rowColors" | "series", parse: (data: Record<string, unknown>, id: string) => T): T[] {
  if (!Array.isArray(value)) invalid(key);
  within(value.length, key);
  const seen = new Set<string>();
  return value.map(item => {
    const data = record(item, key === "rowColors" ? ["id", "color"] : ["id", "color", "lineStyle", "pointShape"]);
    const id = data.id;
    if (!validFigureOverrideId(id, key) || seen.has(id)) invalid(key);
    seen.add(id);
    return parse(data, id);
  });
}

/** Validate and copy. Absent style is represented by an omitted optional field, never by default injection. */
export function readFigureStyle(value: unknown): FigureStyle {
  const v = record(value, [...Object.keys(classic), "rowColors", "series", "localOnly", "applied", "frame"]);
  if ("localOnly" in v && v.localOnly !== undefined && v.localOnly !== true) invalid("覆盖范围");
  if (v.version !== 1) invalid("版本");
  if (!Array.isArray(v.palette)) invalid("色板");
  within(v.palette.length, "palette");
  const result: FigureStyle = {
    version: 1, background: color(v.background), text: color(v.text), grid: color(v.grid), accent: color(v.accent),
    positive: color(v.positive), neutral: color(v.neutral), negative: color(v.negative), distribution: color(v.distribution),
    palette: v.palette.map(color), font: choice(v.font, ["aa", "editorial", "sans"], "字体"),
    fontSize: number(v.fontSize, "fontSize"), fontWeight: choice(v.fontWeight, [400, 500, 600, 700], "字重"),
    barWidth: number(v.barWidth, "barWidth"), radius: number(v.radius, "radius"), spacing: number(v.spacing, "spacing"),
    lineStyle: line(v.lineStyle), pointShape: point(v.pointShape),
    labelPosition: choice(v.labelPosition, ["auto", "top", "inside"], "标签位置"),
    legend: choice(v.legend, ["top", "bottom", "hidden"], "图例"),
    ...(v.frame === undefined ? {} : { frame: readFigureFrame(v.frame) }),
    ...(v.rowColors === undefined ? {} : { rowColors: overrides(v.rowColors, "rowColors", (r, id) => ({ id, color: color(r.color) })) }),
    ...(v.series === undefined ? {} : { series: overrides(v.series, "series", (r, id) => {
      if (r.color === undefined && r.lineStyle === undefined && r.pointShape === undefined) invalid("系列");
      return {
        id, ...(r.color === undefined ? {} : { color: color(r.color) }),
        ...(r.lineStyle === undefined ? {} : { lineStyle: line(r.lineStyle) }),
        ...(r.pointShape === undefined ? {} : { pointShape: point(r.pointShape) }),
      };
    }) }),
  };
  if (v.applied !== undefined) {
    if (v.localOnly || !Array.isArray(v.applied) || (!v.applied.length && !result.frame) || v.applied.length > channels.length) invalid("指定字段");
    const fields = Array.from(v.applied, key => choice(key, channels, "指定字段"));
    if (new Set(fields).size !== fields.length) invalid("指定字段");
    result.applied = fields.sort();
  }
  if (v.localOnly || result.applied) {
    if (v.localOnly && !result.rowColors?.length && !result.series?.length) invalid("单项覆盖");
    // Require canonical, inert placeholder values for every global channel.
    // A file cannot smuggle a hidden palette into the next global edit.
    for (const key of channels) {
      if (result.applied?.includes(key)) continue;
      if (key === "palette" ? result.palette.length !== classic.palette.length ||
        result.palette.some((item, i) => item !== classic.palette[i]) : result[key] !== classic[key]) {
        invalid(v.localOnly ? "单项覆盖" : "未指定字段");
      }
    }
    if (v.localOnly) result.localOnly = true;
  }
  return result;
}

/** A work with a frame but no global paint uses the canonical inert AA
 * placeholders and an explicit empty channel list, never an AA recolor.
 * Removing the frame returns to the prior style shape, including absence. */
export function withFigureFrame(style: FigureStyle | undefined, frame: FigureFrame | undefined): FigureStyle | undefined {
  if (frame !== undefined) {
    return readFigureStyle({ ...(style ?? { ...classic, applied: [] }), frame });
  }
  if (!style?.frame) return style;
  const next = readFigureStyle(style);
  delete next.frame;
  if (next.applied?.length === 0) {
    if (!next.rowColors?.length && !next.series?.length) return;
    delete next.applied;
    next.localOnly = true;
  }
  return next;
}

/** Do not read an inert placeholder as an authored value. */
export function paints(style: FigureStyle | undefined, key: FigureChannel): boolean {
  return Boolean(style && !style.localOnly && (!style.applied || style.applied.includes(key)));
}

export function paintValue<K extends FigureChannel>(style: FigureStyle | undefined, key: K): FigureStyle[K] | undefined {
  return style && paints(style, key) ? style[key] : undefined;
}

export type FigureLayoutKey = "fontSize" | "barWidth" | "radius" | "spacing";

/** Removing an override is not assigning the AA preset's placeholder.
 * Even on a full preset, only the chosen channel returns to the chart. */
export function resetFigureChannel(style: FigureStyle | undefined, key: FigureChannel): FigureStyle | undefined {
  if (!style || !paints(style, key)) return style;
  const applied = (style.applied ?? channels).filter(field => field !== key).sort();
  const next: FigureStyle = { ...style, [key]: classic[key] };
  if (applied.length) return { ...next, applied };
  if (!style.rowColors?.length && !style.series?.length) return withFigureFrame(undefined, style.frame);
  delete next.applied;
  return { ...next, localOnly: true };
}

/** Rendering copy only. Derive defaults from the current work, never save
 * the resolved view back into the document or the browser's preset list. */
export function resolveFigure(style: FigureStyle | undefined, defaults: Partial<FigureStyle>): FigureStyle | undefined {
  if (!style?.applied?.length) return activeFigure(style);
  const view = { ...style };
  for (const key of channels) {
    if (paints(style, key) || defaults[key] === undefined) continue;
    Object.assign(view, { [key]: defaults[key] });
  }
  return view;
}

/** Use this only for global rendering and the controls governing it. The full
 * style, including local-only overrides, remains in each work and receipt. */
export function activeFigure(style?: FigureStyle): FigureStyle | undefined {
  return style?.localOnly || style?.applied?.length === 0 ? undefined : style;
}

export function figureFields(value: object): { figureStyle?: FigureStyle } {
  return "figureStyle" in value && value.figureStyle !== undefined ? { figureStyle: readFigureStyle(value.figureStyle) } : {};
}

/** Named presets may be reused on unrelated works: never cross-apply a coincident row ID. */
export function reusableStyle(style: FigureStyle): FigureStyle {
  const snapshot = readFigureStyle(style);
  if (snapshot.applied?.length === 0) throw new TypeError("仅调整了外框，请在外框面板另存。");
  if (snapshot.localOnly) throw new TypeError("当前只有单项覆盖。调整整图样式后再另存为预设。");
  delete snapshot.frame;
  delete snapshot.rowColors;
  delete snapshot.series;
  return snapshot;
}

/** An expressly chosen full preset replaces all global fields. A named
 * partial preset only touches its list. The destination owns its row IDs. */
export function mergePreset(source: FigureStyle | undefined, preset: FigureStyle): FigureStyle {
  const applied = reusableStyle(preset);
  const destination = source && readFigureStyle(source);
  const merged = { ...destination, ...applied };
  delete merged.localOnly;
  delete merged.applied;
  if (applied.applied) {
    const current = destination ?? classic;
    for (const key of channels) {
      if (!paints(applied, key)) Object.assign(merged, { [key]: current[key] });
    }
    if (!destination || destination.localOnly || destination.applied) {
      merged.applied = [...new Set([...(destination?.applied ?? []), ...applied.applied])].sort();
    }
  }
  return readFigureStyle(merged);
}

/** Legend and data geometry share the same stable key and precedence. Avoid switches when rows are reordered. */
export function seriesPaint(style: FigureStyle, id: string, keys: readonly string[], fallback: {
  color?: string; dash: string; symbol: "circle" | "square" | "diamond";
}, slotById?: ReadonlyMap<string, number>) {
  const selected = style.series?.find(item => item.id === id);
  // Whole-chart callers supply the unique, sorted roster's slots once.
  // Single-editor swatches can still resolve one target without caching.
  const slot = slotById?.get(id) ?? Math.max(0, [...new Set(keys)].sort().indexOf(id));
  const lineStyle = selected?.lineStyle ?? style.lineStyle;
  const pointShape = selected?.pointShape ?? style.pointShape;
  return {
    color: selected?.color ?? (!paints(style, "palette") ? fallback.color : undefined) ?? style.palette[slot % style.palette.length],
    symbol: pointShape === "auto" ? fallback.symbol : pointShape,
    dash: lineStyle === "auto" ? fallback.dash : lineStyle === "solid" ? "solid" : lineStyle === "dashed" ? "7 4" : "2 3",
  };
}
