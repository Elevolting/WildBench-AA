import { readGalleryColumnMarks, type GalleryColumnMark } from "./gallery-column-presentation";
import { figureFields, type FigureStyle } from "../figure-style";
import { readUniqueDocumentJson } from "../document-json";
import { readChartFields, type ChartSpec } from "./chart-spec";
import { acceptsLinearXDisplay, acceptsLinearYDisplay, readAxisTickDecimals, readLinearAxisDisplay, type LinearAxisDisplay } from "./chart-axis-display";

import { keepPointLabelOffsets, pointLabelSource, readPointLabelOffsets, type PointLabelOffset } from "./point-label-offsets";

import { annotationAxes, readAuthorAnnotations, type AuthorAnnotation } from "./author-annotations";

export interface ChartAppearance {
  showRegisteredAxisUnits?: true;
  columnMarks?: GalleryColumnMark[];
  annotations?: AuthorAnnotation[];
  pointLabelOffsets?: PointLabelOffset[];
  figureStyle?: FigureStyle;
  xDisplay?: LinearAxisDisplay;
  xTickDecimals?: number;
  yDisplay?: LinearAxisDisplay;
  yTickDecimals?: number;
  theme: "aa" | "dark" | "warm" | "academic";
  paletteMode: "provider" | "distinct";
  labelPosition: "auto" | "top" | "inside";
  metricLabel?: string;
  groupAxis?: "model" | "benchmark";
  groupColor?: "brand" | "benchmark";
}

export interface ChartDocument {
  spec: ChartSpec;
  appearance: ChartAppearance;
}

export const defaultChartAppearance: ChartAppearance = { theme: "aa", paletteMode: "provider", labelPosition: "auto" };

export function supportsVisibleRegisteredUnits(spec: ChartSpec): boolean {
  if (spec.kind === "histogram" || spec.kind === "bullet" || spec.kind === "area-bubble" || spec.kind === "band-line") return false; // These quantitative plots always label the unit.
  if ("points" in spec) return Boolean(spec.x.unit || spec.y.unit);
  if ("measure" in spec) return Boolean(spec.measure.unit);
  if (spec.kind==="stack" || spec.kind==="share") {
    const total=spec.measures[0]?.componentOf;
    return Boolean(total && spec.measures.every(m=>m.componentOf===total && m.unit));
  }
  return false;
}

export function appearanceForSpec(appearance: ChartAppearance, spec: ChartSpec, previous?: ChartSpec): ChartAppearance {
  const next = { ...appearance };
  if (!supportsVisibleRegisteredUnits(spec)) delete next.showRegisteredAxisUnits;
  if (next.columnMarks) {
    const retained = spec.kind === "column" ? next.columnMarks.filter(mark => spec.rows.some(row => row.galleryRowId === mark.id)) : [];
    if (retained.length) next.columnMarks = retained;
    else delete next.columnMarks;
  }
  if (spec.kind !== "column" || !spec.measures.some(item => item.label === next.metricLabel)) delete next.metricLabel;
  if (!acceptsLinearXDisplay(spec) || (previous && "points" in previous && "points" in spec &&
      (previous.x.format !== spec.x.format || previous.x.unit !== spec.x.unit))) {
    delete next.xDisplay;
    delete next.xTickDecimals;
  }
  if (!acceptsLinearYDisplay(spec) || (previous && "points" in previous && "points" in spec &&
      (previous.y.format !== spec.y.format || previous.y.unit !== spec.y.unit))) {
    delete next.yDisplay;
    delete next.yTickDecimals;
  }
  if (next.annotations?.length) {
    const axes = annotationAxes(spec);
    const old = previous ? annotationAxes(previous) : undefined;
    if (!axes || (old && (["x", "y"] as const).some(key =>
        old[key].unit !== axes[key].unit || old[key].scale !== axes[key].scale || old[key].format !== axes[key].format))) {
      delete next.annotations;
    }
  }
  if (next.pointLabelOffsets) {
    const points = pointLabelSource(spec);
    const retained = points ? keepPointLabelOffsets(next.pointLabelOffsets, points) : [];
    if (retained.length) next.pointLabelOffsets = retained;
    else delete next.pointLabelOffsets;
  }
  if (spec.kind !== "group") {
    delete next.groupAxis;
    delete next.groupColor;
  }
  return next;
}

function readAppearance(value: unknown, spec: ChartSpec): ChartAppearance {
  if (!value || typeof value !== "object" ||
      !("theme" in value) || (value.theme !== "aa" && value.theme !== "dark" && value.theme !== "warm" && value.theme !== "academic") ||
      !("paletteMode" in value) || (value.paletteMode !== "provider" && value.paletteMode !== "distinct") ||
      !("labelPosition" in value) || (value.labelPosition !== "auto" && value.labelPosition !== "top" && value.labelPosition !== "inside")) {
    throw new TypeError("图卡皮肤、模型配色或柱值位置无效。");
  }
  const appearance: ChartAppearance = { ...figureFields(value), theme: value.theme, paletteMode: value.paletteMode, labelPosition: value.labelPosition };
  if ("showRegisteredAxisUnits" in value && value.showRegisteredAxisUnits !== undefined) {
    if (value.showRegisteredAxisUnits !== true || !supportsVisibleRegisteredUnits(spec)) {
      throw new TypeError("显示登记单位需要至少一条已登记单位的坐标轴。");
    }
    appearance.showRegisteredAxisUnits = true;
  }
  if ("xDisplay" in value && value.xDisplay !== undefined) {
    if (!acceptsLinearXDisplay(spec)) throw new TypeError("此图型或轴尺度不支持自定义线性横轴。");
    appearance.xDisplay = readLinearAxisDisplay(value.xDisplay);
  }
  if ("xTickDecimals" in value && value.xTickDecimals !== undefined) {
    if (!acceptsLinearXDisplay(spec)) throw new TypeError("此图型或轴尺度不支持自定义横轴刻度数字格式。");
    appearance.xTickDecimals = readAxisTickDecimals(value.xTickDecimals);
  }
  if ("yDisplay" in value && value.yDisplay !== undefined) {
    if (!acceptsLinearYDisplay(spec)) throw new TypeError("此图型或轴尺度不支持自定义线性纵轴。");
    appearance.yDisplay = readLinearAxisDisplay(value.yDisplay);
  }
  if ("yTickDecimals" in value && value.yTickDecimals !== undefined) {
    if (!acceptsLinearYDisplay(spec)) throw new TypeError("此图型或轴尺度不支持自定义刻度数字格式。");
    appearance.yTickDecimals = readAxisTickDecimals(value.yTickDecimals);
  }
  if ("annotations" in value && value.annotations !== undefined) {
    const axes = annotationAxes(spec);
    if (!axes) throw new TypeError("此图型不支持坐标标注。");
    const marks = readAuthorAnnotations(value.annotations, axes);
    if (marks.length) appearance.annotations = marks;
  }
  if ("pointLabelOffsets" in value && value.pointLabelOffsets !== undefined) {
    const points = pointLabelSource(spec);
    if (!points) throw new TypeError("此图型不支持单独移动观测点标签。");
    const offsets = readPointLabelOffsets(value.pointLabelOffsets, points);
    if (offsets.length) appearance.pointLabelOffsets = offsets;
  }
  if ("columnMarks" in value && value.columnMarks !== undefined) {
    if (spec.kind !== "column") throw new TypeError("此图不支持单柱样式。");
    const marks = readGalleryColumnMarks(value.columnMarks, spec.rows);
    if (marks.length) appearance.columnMarks = marks;
  }
  if ("metricLabel" in value) {
    if (spec.kind !== "column" || typeof value.metricLabel !== "string" ||
        !spec.measures.some(item => item.label === value.metricLabel)) throw new TypeError("图卡选中的指标不在当前数据中。");
    appearance.metricLabel = value.metricLabel;
  }
  if ("groupAxis" in value) {
    if (spec.kind !== "group" || (value.groupAxis !== "model" && value.groupAxis !== "benchmark")) {
      throw new TypeError("分组柱图的横坐标设置无效。");
    }
    appearance.groupAxis = value.groupAxis;
  }
  if ("groupColor" in value) {
    if (spec.kind !== "group" || (value.groupColor !== "brand" && value.groupColor !== "benchmark")) {
      throw new TypeError("分组柱图的柱色设置无效。");
    }
    appearance.groupColor = value.groupColor;
  }
  return appearance;
}

// Reserved provenance and stable row IDs belong in the protected envelopes,
// not in the legacy bare-chart format.
const protectedBoxFields = ["privateOrigin", "boxMatrixOrigin", "targetRowId", "boxRowId"] as const;
const protectedIntervalFields = ["intervalMatrixOrigin", "intervalRowId", "originalRankRange", "sourceRowId", "sourceColumns"] as const;

function hasProtectedBoxFields(value: unknown): boolean {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    protectedBoxFields.some(key => Object.hasOwn(value, key));
}

export function readChartDocument(text: string): ChartDocument {
  const data = readUniqueDocumentJson(text, "图表文件含有重复字段，请核对原件。");
  const spec = readChartFields(data);
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const rows = Array.isArray(data.rows) ? data.rows : [];
    const oldProtectedFields = [data, data.libraryAppearance, ...rows].some(hasProtectedBoxFields);
    if (data.type === "wildbench-protected-interval" || (spec.kind === "interval" &&
        (oldProtectedFields || [data, data.measure, data.libraryAppearance, ...rows].some(value =>
          value !== null && typeof value === "object" && !Array.isArray(value) &&
          protectedIntervalFields.some(key => Object.hasOwn(value, key)))))) {
      throw new TypeError("普通图表入口不支持受保护区间的私有出处或行标识，未导入。");
    }
    if (data.type === "wildbench-protected-box" || oldProtectedFields) {
      throw new TypeError("普通图表入口不支持受保护箱线的私有出处或行标识，未导入。");
    }
  }
  const appearance = data && typeof data === "object" && "libraryAppearance" in data
    ? readAppearance(data.libraryAppearance, spec) : defaultChartAppearance;
  return { spec, appearance };
}

export function serializeChartDocument({ spec, appearance }: ChartDocument): string {
  const defaults = defaultChartAppearance;
  const plain = !appearance.showRegisteredAxisUnits && !appearance.columnMarks?.length && !appearance.figureStyle && !appearance.pointLabelOffsets?.length && !appearance.annotations?.length && !appearance.xDisplay && appearance.xTickDecimals === undefined && !appearance.yDisplay && appearance.yTickDecimals === undefined && appearance.theme === defaults.theme && appearance.paletteMode === defaults.paletteMode &&
    appearance.labelPosition === defaults.labelPosition && !appearance.metricLabel && !appearance.groupAxis && !appearance.groupColor;
  return JSON.stringify(plain ? spec : { ...spec, libraryAppearance: appearance }, null, 2);
}
