/** Immutable, work-local paper settings. No preset ID, library data, model
 * name, attribution text or score can cross the frame-preset boundary. */
export const tableDensityPresets = [
  { id: "micro", label: "极致紧凑", rowHeight: 24, fontSize: 11, paddingY: 2, gap: 1, logo: 14 },
  { id: "compact", label: "紧凑", rowHeight: 32, fontSize: 12, paddingY: 4, gap: 2, logo: 16 },
  { id: "aa", label: "AA 标准", rowHeight: 44, fontSize: 13, paddingY: 8, gap: 3, logo: 20 },
  { id: "comfortable", label: "舒适", rowHeight: 56, fontSize: 15, paddingY: 12, gap: 5, logo: 24 },
  { id: "poster", label: "海报展示", rowHeight: 72, fontSize: 18, paddingY: 16, gap: 8, logo: 32 },
] as const;

export interface FigureTable {
  density: typeof tableDensityPresets[number]["id"];
  rowHeight: number;
  headerHeight: number;
  fontSize: number;
  lineHeight: number;
  paddingY: number;
  paddingX: number;
  gap: number;
  rankGap: number;
  logo: number;
}

export const figureTypeRoles = ["title", "header", "model", "rank", "value"] as const;
export type FigureTypeRole = typeof figureTypeRoles[number];
export const figureTypeWeights = [400, 500, 600, 700, 800] as const;
export type FigureTypeStyle = { size?: number; weight?: typeof figureTypeWeights[number] };
export type FigureTypeScale = Partial<Record<FigureTypeRole, FigureTypeStyle>>;
export function validFigureTypeSize(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 10 && value <= 42;
}
export function readFigureType(value: unknown): FigureTypeScale {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid("表格字样");
  const raw = value as Record<string, unknown>;
  if (!Object.keys(raw).length || Object.keys(raw).some(key => !figureTypeRoles.includes(key as FigureTypeRole))) invalid("表格字样角色");
  const result: FigureTypeScale = {};
  for (const role of figureTypeRoles) {
    if (!Object.prototype.hasOwnProperty.call(raw, role)) continue;
    const item = raw[role];
    if (!item || typeof item !== "object" || Array.isArray(item)) invalid("表格字样参数");
    const spec = item as Record<string, unknown>;
    if (!Object.keys(spec).length || Object.keys(spec).some(k => k !== "size" && k !== "weight")) invalid("表格字样参数");
    if (spec.size !== undefined && !validFigureTypeSize(spec.size)) invalid("表格字号");
    if (spec.weight !== undefined && !figureTypeWeights.includes(spec.weight as typeof figureTypeWeights[number])) invalid("表格字重");
    result[role] = { ...(spec.size === undefined ? {} : { size: spec.size as number }),
      ...(spec.weight === undefined ? {} : { weight: spec.weight as typeof figureTypeWeights[number] }) };
  }
  return result;
}

export const tableNumberLimits = {
  rowHeight: [18, 240], headerHeight: [18, 360], fontSize: [10, 36],
  lineHeight: [12, 64], paddingY: [0, 38], paddingX: [0, 38], gap: [0, 20],
  rankGap: [0, 36], logo: [12, 64],
} as const;
type TableNumber = keyof typeof tableNumberLimits;
export function figureTablePreset(density: FigureTable["density"]): FigureTable {
  const p = tableDensityPresets.find(item => item.id === density)!;
  return { density, rowHeight: p.rowHeight, headerHeight: p.rowHeight, fontSize: p.fontSize,
    lineHeight: Math.ceil(p.fontSize * 1.35), paddingY: p.paddingY, paddingX: 8,
    gap: p.gap, rankGap: 0, logo: p.logo };
}
export function validTableNumber(key: TableNumber, value: unknown): value is number {
  const [min, max] = tableNumberLimits[key];
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

/** Bind presentation to a compatible measure, not the visible column order. */
export interface FigureRankColumn {
  key: string;
  alias?: string;
  headerGroup?: string;
  width?: number;
  digits?: number;
  showUnit?: true;
  hidden?: true;
  content?: "rank" | "score";
  align?: "start" | "center" | "end" | "decimal";
  vertical?: "top" | "middle" | "bottom";
}
/** Group adjacent visible metrics only. Moving a column can split a group,
 * but must never move its underlying metric or combine across an intervening column. */
export function figureHeaderGroupRuns(columns: readonly (FigureRankColumn | undefined)[]) {
  if (!columns.some(column => column?.headerGroup)) return [];
  const runs: { label?: string; span: number }[] = [];
  for (const column of columns) {
    const label = column?.headerGroup;
    const previous = runs.at(-1);
    if (label && previous?.label === label) previous.span++;
    else runs.push(label ? { label, span: 1 } : { span: 1 });
  }
  return runs;
}

/** A stale/imported layout must never produce an empty score table. Return raw
 * indices so display options cannot change the data, weights, or column IDs. */
export function figureVisibleColumnIndices(columns: readonly ({ hidden?: true } | undefined)[]): number[] {
  const indices = columns.map((_, i) => i);
  const visible = indices.filter(i => !columns[i]?.hidden);
  return visible.length ? visible : indices;
}
/** Gallery v1 has semantic column keys rather than persistent UUIDs.
 * An imported or previously unique key must not affect two matching columns. */
export function figureRankColumnOptions(keys: readonly string[], columns?: readonly FigureRankColumn[]): (FigureRankColumn | undefined)[] {
  const seen = new Set<string>(), ambiguous = new Set<string>();
  for (const key of keys) {
    if (seen.has(key)) ambiguous.add(key);
    seen.add(key);
  }
  const byKey = new Map(columns?.map(column => [column.key, column]));
  return keys.map(key => ambiguous.has(key) ? undefined : byKey.get(key));
}
/** The author can move unambiguous visual columns only. Newly available or
 * ambiguous columns are appended in their original order, never substituted. */
export function figureColumnVisualOrder(keys: readonly (string | undefined)[], order: readonly string[] = []): number[] {
  const all = keys.map((_, index) => index);
  if (!order.length) return all;
  const byKey = new Map<string, number | null>();
  keys.forEach((key, index) => { if (key) byKey.set(key, byKey.has(key) ? null : index); });
  const moved = [...new Set(order)].flatMap(key => {
    const position = byKey.get(key);
    return typeof position === "number" ? [position] : [];
  });
  const seen = new Set(moved);
  return [...moved, ...all.filter(index => !seen.has(index))];
}
/** Split the already-formatted label, never parse, scale or round the
 * underlying score. Preserve grouping, sign, currency and percent literally. */
export function figureDecimalParts(label: string): [string, string] | undefined {
  if (label.length > 32) return;
  const match = /^(\$?[+\-−]?[0-9][0-9,]*)(\.[0-9]+)?(%)?$/.exec(label);
  if (match) return [match[1], (match[2] ?? "") + (match[3] ?? "")];
}

export function figureDecimalTail(labels: Iterable<string>) {
  let width = 0;
  for (const label of labels) width = Math.max(width, figureDecimalParts(label)?.[1].length ?? 0);
  return width;
}

type RankMeasure = {
  label: string; unit?: string; format: string; better: string; scale: string;
  reversed: boolean; comparisonGroup?: string; componentOf?: string; role?: string;
};
export function figureRankColumnKey(measure: RankMeasure) {
  return JSON.stringify([measure.label, measure.unit ?? null, measure.format, measure.better,
    measure.scale, measure.reversed, measure.comparisonGroup ?? null, measure.componentOf ?? null, measure.role ?? null]);
}
export function nativeMatrixFigureColumnKey(id: string | undefined, measure: RankMeasure): string | undefined {
  // Legacy drafts without minted column IDs do not get index-based bindings.
  return id ? JSON.stringify(["studio", id, figureRankColumnKey(measure)]) : undefined;
}
/** Paste can preserve an explicitly written unit in the original label rather
 * than populate the optional unit field. Use only recognized terminal labels
 * for display; never infer a numerical conversion or add saved metadata. */
export function nativeMatrixFigureUnit(measure: Pick<RankMeasure, "label" | "unit">): string | undefined {
  return measure.unit || /[（(](ms|s|μs|µs|毫秒|秒|分钟|小时|%|USD)[）)]$/iu.exec(measure.label.trim())?.[1];
}
/** Don't print a supplemental unit twice when the visible name already
 * ends in exactly that unit. The authored name and measurement stay intact. */
export function figureHeaderUnit(label: string, unit: string | undefined): string | undefined {
  if (!unit) return undefined;
  const suffix = /\(([^()]*)\)$/.exec(label.normalize("NFKC").trim())?.[1].trim();
  return suffix === unit.normalize("NFKC").trim() ? undefined : unit;
}

/** Caption for an explicitly registered native chart axis. Never infer a unit or convert values. */
export function nativeAxisCaption(measure: {label:string; unit?:string}): string {
  const {label,unit}=measure;
  if (!figureHeaderUnit(label,unit)) return label;
  // Parentheses can also be a qualifier (e.g. 阶段一), not another unit.
  return /[）)]$/u.test(label.trimEnd()) ? label+" · 登记单位："+unit : label+"（"+unit+"）";
}

export const rankColumnWidthRange = [64, 360] as const;
export function validRankColumnWidth(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) &&
    value >= rankColumnWidthRange[0] && value <= rankColumnWidthRange[1];
}
export function portableFigureFrame(frame: FigureFrame): FigureFrame {
  const { rankColumns: _columns, rankOrder: _order, layouts: _layouts, rowEmphasis: _rows, ...copy } = frame;
  void _columns; void _order; void _layouts; void _rows;
  return copy;
}

/** Work-local typography and ink; never copy row IDs into a reusable preset. */
export type FigureRowEmphasis = { key: string; bold?: true; outline?: true; highlight?: true };
export function nativeFigureTableRowKey(id?: string): string | undefined {
  return id ? JSON.stringify(["studio", id]) : undefined;
}
export function galleryFigureTableRowKey(row: { name: string; provider: string }): string {
  return JSON.stringify(["gallery", row.provider, row.name]);
}

export function figureEmphasisForRows(keys: readonly (string | undefined)[], entries: readonly FigureRowEmphasis[] | undefined) {
  const counts = new Map<string, number>();
  for (const key of keys) if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  return new Map((entries ?? []).filter(row => counts.get(row.key) === 1).map(row => [row.key, row]));
}

export type FigureTableDecoration = {
  rules?: "none" | "rows" | "columns" | "both";
  weight?: number;
  dash?: "solid" | "dashed";
  radius?: number;
  striped?: true;
  groupFill?: string;
};

export type FigureRankTint = { mode: "off" } | { mode: "scale" | "top"; color: string };
export const figureLayoutSlots = ["16:9", "1:1", "9:16"] as const;
export type FigureLayoutSlot = typeof figureLayoutSlots[number];
export type FigureLayout = Omit<FigureFrame, "layouts">;
export type FigureLayouts = Partial<Record<FigureLayoutSlot, FigureLayout>>;

export interface FigureFrame {
  /** Work-local fixed-ratio alternatives. The top-level frame is the last
   * explicitly applied one; an editor preview must not swap it on disk. */
  layouts?: FigureLayouts;
  version: 1;
  layout: "aa" | "compact" | "report" | "poster";
  ratio: "auto" | "16:9" | "1:1" | "9:16";
  /** Width of the authored content before changing the paper aspect. No editor zoom. */
  aspectInkWidth?: number;
  /** Logical height of a chart with a single tagged plot, when available. */
  aspectPlotHeight?: number;
  /** Intentional tight paper; preserve authored padding and do not crop to a fixed ratio. */
  trimExtraPaper?: true;
  /** An authored single-plot size on the original canvas, without selecting tight paper. */
  naturalPlotSize?: true;
  title: "normal" | "large" | "small" | "hidden";
  subtitle: "normal" | "small" | "hidden";
  watermark: "top" | "bottom" | "hidden";
  source: "top" | "bottom" | "hidden";
  legend: "auto" | "top" | "bottom" | "hidden";
  padding: number;
  /** Minimum only. 0 lets the plot determine its own height. */
  plotHeight: number;
  borderWidth: number;
  borderColor: string;
  radius: number;
  /** "auto" follows the work's paint, never the interface theme. */
  background: string;
  gap: number;
  table?: FigureTable;
  tableType?: FigureTypeScale;
  tableDecoration?: FigureTableDecoration;
  rowEmphasis?: FigureRowEmphasis[];
  rankColumns?: FigureRankColumn[];
  rankOrder?: string[];
  /** Opt in only for newly authored table layouts with no active paper frame. */
  tableOnly?: true;
  rankTint?: FigureRankTint;
}

export const figureAspectInkRange = [160, 4096] as const;
export const figureAspectPlotHeightRange = [80, 2000] as const;

export const frameLimits = {
  padding: [0, 96], plotHeight: [0, 1200], borderWidth: [0, 12], radius: [0, 64], gap: [0, 64],
} as const;

const aa: FigureFrame = {
  version: 1, layout: "aa", ratio: "auto", title: "normal", subtitle: "normal",
  watermark: "top", source: "bottom", legend: "auto", padding: 24, plotHeight: 0,
  borderWidth: 0, borderColor: "#e2e5ec", radius: 0, background: "auto", gap: 14,
};

export const framePresets: readonly { id: FigureFrame["layout"]; name: string; frame: Readonly<FigureFrame> }[] = [
  { id: "aa", name: "AA 原版", frame: aa },
  { id: "compact", name: "紧凑榜单", frame: {
    ...aa, layout: "compact", title: "small", subtitle: "small", watermark: "bottom", padding: 12, gap: 6,
  } },
  { id: "report", name: "横屏报告", frame: {
    ...aa, layout: "report", ratio: "16:9", subtitle: "small", legend: "top", padding: 20,
    borderWidth: 1, gap: 10,
  } },
  { id: "poster", name: "竖版海报", frame: {
    ...aa, layout: "poster", ratio: "9:16", title: "large", watermark: "bottom",
    legend: "bottom", padding: 32, plotHeight: 360, gap: 24,
  } },
];

function invalid(key: string): never {
  throw new TypeError(`作品的图表外框「${key}」无效，请检查外框版本和参数范围。`);
}

function choice<const T extends string>(value: unknown, choices: readonly T[], name: string): T {
  return choices.find(option => option === value) ?? invalid(name);
}

function amount(value: unknown, field: keyof typeof frameLimits) {
  const [min, max] = frameLimits[field];
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : invalid(field);
}

function color(value: unknown): string {
  return typeof value === "string" && /^#[A-Fa-f0-9]{6}$/.test(value) ? value : invalid("颜色");
}

/** Reject partial or over-specified frames instead of silently changing the
 * meaning of an existing work on read. Copy in canonical key order. */
function readFigureTable(value: unknown): FigureTable {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid("表格");
  const raw = value as Record<string, unknown>;
  const keys = Object.keys(tableNumberLimits) as TableNumber[];
  if (Object.keys(raw).length !== keys.length + 1 ||
      !keys.every(key => Object.prototype.hasOwnProperty.call(raw, key) && validTableNumber(key, raw[key]))) invalid("表格参数");
  const density = choice(raw.density, tableDensityPresets.map(item => item.id), "表格密度");
  return { density, ...Object.fromEntries(keys.map(key => [key, raw[key]])) } as FigureTable;
}

function readRowEmphasis(value: unknown): FigureRowEmphasis[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 200) invalid("行强调");
  const keys = new Set<string>();
  return value.map(row => {
    if (!row || typeof row !== "object" || Array.isArray(row) ||
        Object.keys(row).some(key => !["key", "bold", "outline", "highlight"].includes(key))) invalid("行强调");
    const { key, bold, outline, highlight } = row as Record<string, unknown>;
    if (typeof key !== "string" || !key || key.length > 512 || keys.has(key) ||
        [bold, outline, highlight].every(flag => flag === undefined) ||
        [bold, outline, highlight].some(flag => flag !== undefined && flag !== true)) invalid("行强调");
    keys.add(key);
    return { key, ...(bold ? { bold: true as const } : {}), ...(outline ? { outline: true as const } : {}),
      ...(highlight ? { highlight: true as const } : {}) };
  });
}

function readTableDecoration(value: unknown): FigureTableDecoration {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid("表格线与底色");
  const v = value as Record<string, unknown>;
  const keys = Object.keys(v);
  if (!keys.length || keys.some(key => !["rules", "weight", "dash", "radius", "striped", "groupFill"].includes(key))) invalid("表格线与底色");
  const rules = v.rules === undefined ? undefined : choice(v.rules, ["none", "rows", "columns", "both"], "格线方向");
  const bounded = (input: unknown, min: number, max: number, label: string) =>
    typeof input === "number" && Number.isInteger(input) && input >= min && input <= max ? input : invalid(label);
  if ((!rules || rules === "none") && (v.weight !== undefined || v.dash !== undefined)) invalid("格线粗细与线型");
  if (v.striped !== undefined && v.striped !== true) invalid("表格隔行底色");
  const parsed: FigureTableDecoration = {
    ...(rules === undefined ? {} : { rules }),
    ...(v.weight === undefined ? {} : { weight: bounded(v.weight, 1, 4, "格线粗细") }),
    ...(v.dash === undefined ? {} : { dash: choice(v.dash, ["solid", "dashed"], "格线线型") }),
    ...(v.radius === undefined ? {} : { radius: bounded(v.radius, 0, 16, "单元格圆角") }),
    ...(v.striped === true ? { striped: true as const } : {}),
    ...(v.groupFill === undefined ? {} : { groupFill: color(v.groupFill) }),
  };
  if (Object.keys(parsed).length !== keys.length) invalid("表格线与底色");
  return parsed;
}

function readRankColumns(value: unknown): FigureRankColumn[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 64) invalid("数值列");
  const seen = new Set<string>();
  return value.map(entry => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry) ||
        Object.keys(entry).some(key => !["key", "alias", "headerGroup", "width", "digits", "showUnit", "hidden", "content", "align", "vertical"].includes(key))) invalid("数值列参数");
    const { key, alias, headerGroup, width, digits, showUnit, hidden, content, align, vertical } = entry as Record<string, unknown>;
    if (typeof key !== "string" || !key || key.length > 900 || seen.has(key)) invalid("数值列身份");
    if (alias !== undefined && (typeof alias !== "string" || alias.trim() !== alias || !alias || alias.length > 32)) invalid("表头简称");
    if (headerGroup !== undefined && (typeof headerGroup !== "string" || !headerGroup || headerGroup.trim() !== headerGroup || headerGroup.length > 32)) invalid("分组表头");
    if (width !== undefined && !validRankColumnWidth(width)) invalid("列宽");
    if (digits !== undefined && (typeof digits !== "number" || !Number.isInteger(digits) || digits < 0 || digits > 8)) invalid("小数位");
    if (hidden !== undefined && hidden !== true) invalid("隐藏数值列");
    if (showUnit !== undefined && showUnit !== true) invalid("显示单位");
    if (content !== undefined && content !== "rank" && content !== "score") invalid("列显示内容");
    const h = align === undefined ? undefined : choice(align, ["start", "center", "end", "decimal"], "横向对齐");
    const v = vertical === undefined ? undefined : choice(vertical, ["top", "middle", "bottom"], "纵向对齐");
    if ([alias, headerGroup, width, digits, showUnit, hidden, content, h, v].every(value => value === undefined)) invalid("空数值列");
    seen.add(key);
    return { key, ...(alias === undefined ? {} : { alias }), ...(headerGroup === undefined ? {} : { headerGroup }), ...(width === undefined ? {} : { width }), ...(digits === undefined ? {} : { digits }),
      ...(showUnit === true ? { showUnit: true as const } : {}), ...(hidden === true ? { hidden: true as const } : {}), ...(content ? { content } : {}), ...(h ? { align: h } : {}), ...(v ? { vertical: v } : {}) };
  });
}

function readRankTint(value: unknown): FigureRankTint {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid("排名色阶");
  const v = value as Record<string, unknown>;
  const mode = choice(v.mode, ["off", "scale", "top"], "排名色阶");
  if (mode === "off" && Object.keys(v).length === 1) return { mode };
  if (mode !== "off" && Object.keys(v).length === 2) return { mode, color: color(v.color) };
  return invalid("排名色阶");
}

function readRankOrder(value: unknown): string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 64 ||
      value.some(key => typeof key !== "string" || !key || key.length > 900) ||
      new Set(value).size !== value.length) invalid("表格列序");
  return [...value];
}

export function activeFigurePaper(frame: FigureFrame | undefined): FigureFrame | undefined {
  return frame?.tableOnly ? undefined : frame;
}

/** Transfer the table-related choices to unframed artwork without inheriting
 * paper styles. Empty table-only state is equivalent to an original work. */
export function unframedTable(frame: FigureFrame): FigureFrame | undefined {
  const { table, tableType, tableDecoration, rowEmphasis, rankColumns, rankOrder, rankTint } = frame;
  if (!table && !tableType && !tableDecoration && !rowEmphasis && !rankColumns && !rankOrder && !rankTint) return undefined;
  return { ...aa, ...(table ? { table } : {}), ...(tableType ? { tableType } : {}), ...(tableDecoration ? { tableDecoration } : {}), ...(rowEmphasis ? { rowEmphasis } : {}), ...(rankColumns ? { rankColumns } : {}),
    ...(rankOrder ? { rankOrder } : {}), tableOnly: true, ...(rankTint ? { rankTint } : {}) };
}

export function figureLayoutSnapshot(frame: FigureFrame): FigureLayout {
  const { layouts, ...snapshot } = frame;
  void layouts;
  return snapshot;
}

function readFigureLayouts(value: unknown): FigureLayouts {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid("作品版式");
  const entries = Object.entries(value);
  if (!entries.length || entries.length > figureLayoutSlots.length) invalid("作品版式");
  const result: FigureLayouts = {};
  for (const [key, entry] of entries) {
    const ratio = choice(key, figureLayoutSlots, "作品版式比例");
    const frame = readFigureFrame(entry, false);
    if (frame.ratio !== ratio || frame.tableOnly || frame.trimExtraPaper) invalid("作品版式比例");
    result[ratio] = frame;
  }
  return result;
}

/** Update one fixed-ratio slot only on an explicit save. Take siblings from
 * the current work, never from a draft or a personal preset. */
export function updateFigureLayouts(
  current: FigureFrame | undefined, draft: FigureFrame | undefined, slot?: FigureLayoutSlot,
): FigureFrame | undefined {
  const snapshot = draft && figureLayoutSnapshot(draft);
  const layouts = current?.layouts;
  if (slot !== undefined) {
    if (!snapshot || snapshot.ratio !== slot || snapshot.tableOnly || snapshot.trimExtraPaper) invalid("作品版式比例");
    return readFigureFrame({ ...snapshot, layouts: { ...layouts, [slot]: snapshot } });
  }
  return layouts ? readFigureFrame({ ...(snapshot ?? { ...aa, tableOnly: true }), layouts }) : snapshot;
}

export function readFigureFrame(value: unknown, allowLayouts = true): FigureFrame {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).length !== Object.keys(aa).length + ["table", "tableType", "tableDecoration", "rowEmphasis", "rankColumns", "rankOrder", "rankTint", "tableOnly", "aspectInkWidth", "aspectPlotHeight", "trimExtraPaper", "naturalPlotSize", ...(allowLayouts ? ["layouts"] : [])].filter(key => Object.prototype.hasOwnProperty.call(value, key)).length ||
      !Object.keys(aa).every(key => Object.prototype.hasOwnProperty.call(value, key))) invalid("字段");
  const v = value as Record<string, unknown>;
  if (v.version !== 1) invalid("版本");
  const tableOnly = Object.prototype.hasOwnProperty.call(v, "tableOnly");
  if (tableOnly && (v.tableOnly !== true || !Object.entries(aa).every(([key, expected]) => v[key] === expected))) invalid("仅表格排版");
  const hasAspectInkWidth = Object.prototype.hasOwnProperty.call(v, "aspectInkWidth");
  const trimExtraPaper = Object.prototype.hasOwnProperty.call(v, "trimExtraPaper");
  if (trimExtraPaper && (v.trimExtraPaper !== true || tableOnly || v.ratio !== "auto" || !hasAspectInkWidth)) invalid("收紧画布");
  const naturalPlotSize = Object.prototype.hasOwnProperty.call(v, "naturalPlotSize");
  if (naturalPlotSize && (v.naturalPlotSize !== true || tableOnly || trimExtraPaper || v.ratio !== "auto" ||
    !hasAspectInkWidth || !Object.prototype.hasOwnProperty.call(v, "aspectPlotHeight"))) invalid("原始画布绘图区");
  const ink = v.aspectInkWidth;
  if (hasAspectInkWidth && (tableOnly || v.ratio === "auto" && !trimExtraPaper && !naturalPlotSize ||
    typeof ink !== "number" || !Number.isInteger(ink) || ink < figureAspectInkRange[0] || ink > figureAspectInkRange[1])) invalid("画幅内容宽度");
  const hasAspectPlotHeight = Object.prototype.hasOwnProperty.call(v, "aspectPlotHeight");
  const aspectPlotHeight = v.aspectPlotHeight;
  if (hasAspectPlotHeight && (!hasAspectInkWidth || typeof aspectPlotHeight !== "number" || !Number.isInteger(aspectPlotHeight) ||
    aspectPlotHeight < figureAspectPlotHeightRange[0] || aspectPlotHeight > figureAspectPlotHeightRange[1])) invalid("画幅绘图区高度");
  return {
    version: 1,
    ...(allowLayouts && Object.prototype.hasOwnProperty.call(v, "layouts") ? { layouts: readFigureLayouts(v.layouts) } : {}),
    layout: choice(v.layout, ["aa", "compact", "report", "poster"], "结构"),
    ratio: choice(v.ratio, ["auto", "16:9", "1:1", "9:16"], "比例"),
    ...(hasAspectInkWidth ? { aspectInkWidth: ink as number } : {}),
    ...(hasAspectPlotHeight ? { aspectPlotHeight: aspectPlotHeight as number } : {}),
    ...(trimExtraPaper ? { trimExtraPaper: true as const } : {}),
    ...(naturalPlotSize ? { naturalPlotSize: true as const } : {}),
    title: choice(v.title, ["normal", "large", "small", "hidden"], "标题"),
    subtitle: choice(v.subtitle, ["normal", "small", "hidden"], "副标题"),
    watermark: choice(v.watermark, ["top", "bottom", "hidden"], "水印"),
    source: choice(v.source, ["top", "bottom", "hidden"], "来源"),
    legend: choice(v.legend, ["auto", "top", "bottom", "hidden"], "图例"),
    padding: amount(v.padding, "padding"), plotHeight: amount(v.plotHeight, "plotHeight"),
    borderWidth: amount(v.borderWidth, "borderWidth"), borderColor: color(v.borderColor),
    radius: amount(v.radius, "radius"), background: v.background === "auto" ? "auto" : color(v.background),
    gap: amount(v.gap, "gap"),
    ...(Object.prototype.hasOwnProperty.call(v, "table") ? { table: readFigureTable(v.table) } : {}),
    ...(Object.prototype.hasOwnProperty.call(v, "tableType") ? { tableType: readFigureType(v.tableType) } : {}),
    ...(Object.prototype.hasOwnProperty.call(v, "tableDecoration") ? { tableDecoration: readTableDecoration(v.tableDecoration) } : {}),
    ...(Object.prototype.hasOwnProperty.call(v, "rowEmphasis") ? { rowEmphasis: readRowEmphasis(v.rowEmphasis) } : {}),
    ...(Object.prototype.hasOwnProperty.call(v, "rankColumns") ? { rankColumns: readRankColumns(v.rankColumns) } : {}),
    ...(Object.prototype.hasOwnProperty.call(v, "rankOrder") ? { rankOrder: readRankOrder(v.rankOrder) } : {}),
    ...(tableOnly ? { tableOnly: true as const } : {}),
    ...(Object.prototype.hasOwnProperty.call(v, "rankTint") ? { rankTint: readRankTint(v.rankTint) } : {}),
  };
}

export function parseFigureFrame(value: unknown): FigureFrame | null {
  try { return readFigureFrame(value); }
  catch { return null; }
}
