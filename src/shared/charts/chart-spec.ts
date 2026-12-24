import { readParticipantField, type BenchmarkParticipant } from "../benchmark-participant";
import { checkBandObservation, type BandObservation } from "./band-line";
import type { BubbleObservation } from "./area-bubble";
import { readBulletBands, type BulletBand, type BulletObservation } from "./bullet";
import { readHistogramEdges } from "./histogram";
import { galleryColumnIdPattern } from "./gallery-column-presentation";
import { readUniqueDocumentJson, type JsonObject, type JsonValue as Json } from "../document-json";
import { calibrationPoints, thresholdPoints } from "./aggregate-series";
import { chartDefinitions, chartKinds, type personalityKinds, tracksEditedValues } from "./chart-definitions";

export { chartKinds, chartLabels, personalityKinds, tracksEditedValues, type ChartKind } from "./chart-definitions";
export type ValueFormat = "number" | "usd" | "percent" | "date";

export interface ChartInfo {
  title: string;
  description: string;
  source: string;
  referenceUrl: string;
}

export interface ChartMeasure {
  comparisonGroup?: string;
  componentOf?: string;
  unit?: string;
  role?: "score" | "uncertainty" | "sample-count";
  label: string;
  format: ValueFormat;
  better: "higher" | "lower";
  scale: "linear" | "log";
  reversed: boolean;
}

export function isScoreMeasure(measure: ChartMeasure): boolean {
  return measure.role === undefined || measure.role === "score";
}

export interface MetricRow {
  participant?: BenchmarkParticipant;
  name: string;
  provider: string;
  group: string;
  values: (number | null)[];
  publicApi?: boolean | null;
  sourceObservation?: number;
  galleryRowId?: string;
  hidden?: boolean;
}

export interface MetricChartSpec extends ChartInfo {
  kind: "column" | "category" | "group" | "stack" | "share" | "ternary" | "matrix" | "multiples" | "radar"
    | "paired" | "baseline" | "cumulative" | "rank-correlation" | typeof personalityKinds[number];
  reference?: { label: string; value: number };
  weights?: number[];
  selection?: number[];
  valuesEdited?: true;
  measures: ChartMeasure[];
  rows: MetricRow[];
}

export interface BenchmarkEdition {
  label: string;
  source: string;
  referenceUrl: string;
  protocol: string;
}

export interface BenchmarkEditionMetric {
  label: string;
  unit: string;
  maximum: number;
  definitions: [string, string];
}

export interface BenchmarkEditionsChartSpec extends Omit<MetricChartSpec, "kind"> {
  kind: "benchmark-editions";
  editions: [BenchmarkEdition, BenchmarkEdition];
  editionMetrics: BenchmarkEditionMetric[];
}

function readEditedValues(value: Json | undefined): { valuesEdited?: true } {
  if (value === undefined) return {};
  if (value !== true) throw new TypeError("valuesEdited 须为 true，或省略。");
  return { valuesEdited: true };
}

export interface PlotPoint {
  name: string;
  provider: string;
  series: string;
  x: number;
  y: number;
  samples?: number;
  order?: number;
  breakBefore?: boolean;
}

export interface CalibrationObservation {
  name: string;
  provider: string;
  series: string;
  benchmark: string;
  confidence: number;
  correct: boolean | null;
}

export interface ThresholdHistory {
  indexName?: string;
  observations: (PlotPoint & { progress: number })[];
  thresholds: number[];
}

export interface XYChartSpec extends ChartInfo {
  kind: "scatter" | "frontier" | "linked" | "line" | "step" | "calibration" | "quarter";
  quarterAggregation?: "sum" | "median";
  seriesRole?: "model" | "metric";
  thresholdHistory?: ThresholdHistory;
  calibrationObservations?: CalibrationObservation[];
  x: ChartMeasure;
  y: ChartMeasure;
  points: PlotPoint[];
}

export interface IntervalRow {
  name: string;
  provider: string;
  low: number;
  value: number;
  high: number;
  samples: number | null;
  rankRange: string;
}

export interface IntervalChartSpec extends ChartInfo {
  kind: "interval";
  measure: ChartMeasure;
  rows: IntervalRow[];
}

export interface BoxRow {
  name: string;
  provider: string;
  low: number;
  q1: number;
  median: number;
  q3: number;
  high: number;
}

export interface BoxChartSpec extends ChartInfo {
  kind: "box";
  whiskerPercentiles?: readonly [number, number];
  measure: ChartMeasure;
  rows: BoxRow[];
}

export interface BandLineChartSpec extends ChartInfo {
  kind: "band-line";
  x: ChartMeasure;
  measure: ChartMeasure;
  rows: BandObservation[];
}

export interface AreaBubbleChartSpec extends ChartInfo {
  kind: "area-bubble";
  x: ChartMeasure;
  y: ChartMeasure;
  measure: ChartMeasure;
  rows: BubbleObservation[];
}

export interface BulletChartSpec extends ChartInfo {
  kind: "bullet";
  measure: ChartMeasure;
  bands: BulletBand[];
  rows: BulletObservation[];
}

export interface HistogramChartSpec extends ChartInfo {
  kind: "histogram";
  measure: ChartMeasure;
  edges: number[];
  rows: { id: string; name: string; provider: string; value: number | null }[];
}

export type ChartSpec = BenchmarkEditionsChartSpec | MetricChartSpec | XYChartSpec | IntervalChartSpec | BoxChartSpec | HistogramChartSpec | BulletChartSpec | AreaBubbleChartSpec | BandLineChartSpec;

const decimal = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 4 });
const smallDecimal = new Intl.NumberFormat("zh-CN", { maximumSignificantDigits: 5, useGrouping: false });
const dateFormatter = new Intl.DateTimeFormat("zh-CN", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" });

export function formatValue(value: number, format: ValueFormat): string {
  const numeric = value !== 0 && Math.abs(value) < 0.01 ? smallDecimal.format(value) : decimal.format(value);
  switch (format) {
    case "usd": return `$${numeric}`;
    case "percent": return `${numeric}%`;
    case "date": return dateFormatter.format(value);
    default: return numeric;
  }
}

export function formatExactValue(value: number, format: ValueFormat): string {
  if (format === "date") return Number.isInteger(value) ? new Date(value).toISOString() : `${value} ms UTC`;
  const display = formatValue(value, format);
  if (Number(display.replace(/[%$,]/g, "")) === value) return display;
  if (format === "usd") return `$${value}`;
  return format === "percent" ? `${value}%` : String(value);
}

export function seriesColor(index: number): string {
  const palette = ["#2563eb", "#14b8a6", "#f59e0b", "#755096", "#5475b6", "#aa577a", "#47826b", "#8c6b4c"];
  return palette[index % palette.length];
}

function object(value: Json | undefined, label: string): JsonObject {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new TypeError(`${label} 必须是对象。`);
  return value;
}

function array(value: Json | undefined, label: string, minimum: number, maximum: number): Json[] {
  if (!Array.isArray(value) || value.length < minimum || value.length > maximum) {
    throw new RangeError(`${label} 需要 ${minimum} 到 ${maximum} 项。`);
  }
  return value;
}

function string(value: Json | undefined, label: string, length: number): string {
  if (typeof value !== "string" || !value.trim() || value.length > length) throw new TypeError(`${label} 须填写 1 到 ${length} 个字符。`);
  return value.trim();
}

function number(value: Json | undefined, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > 1e15) throw new RangeError(`${label} 须为绝对值不超过 10¹⁵ 的有限数字。`);
  return value;
}

function choice<T extends string>(value: Json | undefined, options: readonly T[], label: string): T {
  const selected = options.find((option) => option === value);
  if (!selected) throw new TypeError(`${label} 须是 ${options.join(" / ")} 之一。`);
  return selected;
}

function measure(value: Json | undefined, label: string): ChartMeasure {
  const axis = object(value, label);
  if (typeof axis.reversed !== "boolean") throw new TypeError(`${label}.reversed 必须是布尔值。`);
  const format = choice(axis.format, ["number", "usd", "percent", "date"], `${label}.format`);
  const scale = choice(axis.scale, ["linear", "log"], `${label}.scale`);
  if (format === "date" && scale !== "linear") throw new TypeError(`${label} 的日期轴必须用线性尺度。`);
  return {
    label: string(axis.label, `${label}.label`, 60),
    ...(axis.comparisonGroup === undefined ? {} : { comparisonGroup: string(axis.comparisonGroup, `${label}.comparisonGroup`, 80) }),
    ...(axis.componentOf === undefined ? {} : { componentOf: string(axis.componentOf, `${label}.componentOf`, 80) }),
    ...(axis.unit === undefined ? {} : { unit: string(axis.unit, `${label}.unit`, 32) }),
    ...(axis.role === undefined ? {} : { role: choice(axis.role, ["score", "uncertainty", "sample-count"] as const, `${label}.role`) }),
    format, scale,
    better: choice(axis.better, ["higher", "lower"], `${label}.better`),
    reversed: axis.reversed,
  };
}

export function readChartMeasures(value: Json | undefined, minimum: number): ChartMeasure[] {
  return array(value, "measures", minimum, 64).map((item, index) => measure(item, `measures[${index}]`));
}

function chartInfo(raw: JsonObject): ChartInfo {
  const url = string(raw.referenceUrl, "referenceUrl", 2048);
  if (url !== "#" && !["https:", "http:"].includes(new URL(url).protocol)) throw new TypeError("referenceUrl 须为 HTTP(S) 地址，或填 #。");
  return {
    title: string(raw.title, "title", 100),
    description: string(raw.description, "description", 380),
    source: string(raw.source, "source", 200),
    referenceUrl: url,
  };
}

function observationId(value: Json | undefined, path: string, seen: Set<string>): string {
  if (typeof value !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(value) || seen.has(value)) {
    throw new TypeError(path + ".id 须为唯一、稳定的观测标识。");
  }
  seen.add(value);
  return value;
}

function rowName(row: JsonObject, path: string) {
  return { name: string(row.name, `${path}.name`, 120), provider: string(row.provider, `${path}.provider`, 60) };
}

function validateOrders(points: PlotPoint[]): void {
  const series = new Map<string, (number | undefined)[]>();
  for (const point of points) {
    const group = series.get(point.series);
    if (group) group.push(point.order);
    else series.set(point.series, [point.order]);
  }
  for (const [name, orders] of series) {
    if (orders.every(value => value === undefined)) continue;
    if (orders.includes(undefined) || new Set(orders).size !== orders.length) {
      throw new TypeError(`${name} 的档位顺序须完整且唯一，或整组省略。`);
    }
  }
}

function readCalibration(info: ChartInfo, input: Json, x: ChartMeasure, y: ChartMeasure): XYChartSpec {
  if ([x, y].some(axis => axis.format !== "percent" || axis.scale !== "linear")) {
    throw new TypeError("校准图两轴须为线性百分比。");
  }
  const calibrationObservations = array(input, "calibrationObservations", 1, 20000).map((value, i) => {
    const path = `calibrationObservations[${i}]`;
    const row = object(value, path);
    const confidence = number(row.confidence, path + ".confidence");
    if (confidence < 0 || confidence > 1) throw new RangeError(path + ".confidence 须在 0 至 1 之间。");
    if (row.correct !== null && typeof row.correct !== "boolean") throw new TypeError(path + ".correct 须为 true、false 或 null（拒答）。");
    return { ...rowName(row, path), series: string(row.series, path + ".series", 90), benchmark: string(row.benchmark, path + ".benchmark", 90), confidence, correct: row.correct };
  });
  const points = calibrationPoints(calibrationObservations);
  return { ...info, kind: "calibration", x, y, calibrationObservations, points };
}

function readThresholdHistory(info: ChartInfo, input: Json, x: ChartMeasure, y: ChartMeasure): XYChartSpec {
  if (x.format !== "date" || y.format === "date") throw new TypeError("门槛历史使用日期横轴和数值纵轴。");
  const history = object(input, "thresholdHistory");
  const indexName = history.indexName === undefined ? undefined : string(history.indexName, "thresholdHistory.indexName", 60);
  const thresholds = array(history.thresholds, "thresholds", 1, 64).map(value => number(value, "thresholds"));
  if (new Set(thresholds).size !== thresholds.length) throw new TypeError("能力门槛须唯一。");
  const observations = array(history.observations, "observations", 1, 10000).map((value, i) => {
    const path = `thresholdHistory.observations[${i}]`;
    const row = object(value, path);
    const py = number(row.y, path + ".y");
    if (y.scale === "log" && py < 1e-15) throw new RangeError(path + ".y 的对数坐标须至少为 10⁻¹⁵。");
    return { ...rowName(row, path), series: string(row.series, path + ".series", 90),
      x: number(row.x, path + ".x"), y: py, progress: number(row.progress, path + ".progress") };
  });
  return { ...info, kind: "step", x, y, thresholdHistory: { thresholds, observations, indexName }, points: thresholdPoints(observations, thresholds, y.better, indexName ?? "能力") };
}

function readBenchmarkEditions(info: ChartInfo, raw: JsonObject, measures: ChartMeasure[], rows: MetricRow[]): BenchmarkEditionsChartSpec {
  const [first, second] = array(raw.editions, "editions", 2, 2).map((value, index) => {
    const path = `editions[${index}]`;
    const edition = object(value, path);
    const referenceUrl = string(edition.referenceUrl, `${path}.referenceUrl`, 2048);
    if (!URL.canParse(referenceUrl) || !["https:", "http:"].includes(new URL(referenceUrl).protocol)) {
      throw new TypeError(`${path}.referenceUrl 须为 HTTP(S) 地址。`);
    }
    return {
      label: string(edition.label, `${path}.label`, 60),
      source: string(edition.source, `${path}.source`, 100),
      protocol: string(edition.protocol, `${path}.protocol`, 230),
      referenceUrl,
    };
  });
  if (first.label === second.label) throw new TypeError("两个评测版本的名称须不同。");

  const metrics = array(raw.editionMetrics, "editionMetrics", 1, 8);
  if (measures.length !== metrics.length * 2) throw new TypeError("每项指标须按版本顺序配置两列数据。");
  const editionMetrics = metrics.map((value, index): BenchmarkEditionMetric => {
    const path = `editionMetrics[${index}]`;
    const metric = object(value, path);
    const [firstDefinition, secondDefinition] = array(metric.definitions, `${path}.definitions`, 2, 2)
      .map((item, side) => string(item, `${path}.definitions[${side}]`, 230));
    const maximum = number(metric.maximum, `${path}.maximum`);
    if (maximum <= 0) throw new RangeError(`${path}.maximum 须大于零。`);
    const [left, right] = measures.slice(index * 2, index * 2 + 2);
    if (left.format !== right.format || left.better !== right.better || [left, right].some(axis => axis.scale !== "linear" || axis.reversed || axis.format === "date")) {
      throw new TypeError(`${path} 的两列须使用同格式、同优选方向及正向线性轴。`);
    }
    return { label: string(metric.label, `${path}.label`, 60), unit: string(metric.unit, `${path}.unit`, 40), maximum, definitions: [firstDefinition, secondDefinition] };
  });
  rows.forEach((row, index) => row.values.forEach((value, column) => {
    const { maximum } = editionMetrics[Math.floor(column / 2)];
    if (value !== null && (value < 0 || value > maximum)) {
      throw new RangeError(`rows[${index}].values[${column}] 须为 0 至 ${maximum}，或 null（未报告）。`);
    }
  }));
  return { ...info, kind: "benchmark-editions", editions: [first, second], editionMetrics, measures, rows };
}

export function readChartSpec(text: string): ChartSpec {
  return readChartFields(readUniqueDocumentJson(text, "图表文件含有重复字段，请核对原件。"));
}

export function readChartFields(parsed: Json): ChartSpec {
  const raw = object(parsed, "图表");
  const kind = choice(raw.kind, chartKinds, "kind");
  const info = chartInfo(raw);

  switch (kind) {
    case "scatter": case "frontier": case "linked": case "line": case "step": case "calibration": case "quarter": {
      const x = measure(raw.x, "x");
      const y = measure(raw.y, "y");
      if (kind === "quarter" && (x.format !== "date" || y.format === "date" || y.scale !== "linear")) {
        throw new TypeError("季度聚合需要日期横轴和线性数值纵轴。");
      }
      const seriesRole = raw.seriesRole === undefined ? undefined : choice(raw.seriesRole, ["model", "metric"], "seriesRole");
      if (kind === "step" && raw.thresholdHistory !== undefined) return { ...readThresholdHistory(info, raw.thresholdHistory, x, y), seriesRole: "metric" };
      if (kind === "calibration" && raw.calibrationObservations !== undefined) return { ...readCalibration(info, raw.calibrationObservations, x, y), seriesRole };
      const points = array(raw.points, "points", 1, 500).map((value, index) => {
        const field = `points[${index}]`;
        const point = object(value, field);
        const px = number(point.x, `${field}.x`);
        const py = number(point.y, `${field}.y`);
        if ((x.scale === "log" && px < 1e-15) || (y.scale === "log" && py < 1e-15)) throw new RangeError(`${field} 的对数轴数值须至少为 10⁻¹⁵。`);
        if (kind === "calibration" && (x.format !== "percent" || y.format !== "percent" || x.scale !== "linear" || y.scale !== "linear" || px < 0 || px > 100 || py < 0 || py > 100)) {
          throw new RangeError("校准图的两轴须为线性百分比，点值范围为 0 至 100。");
        }
        const samples = point.samples === undefined ? undefined : number(point.samples, `${field}.samples`);
        if (samples !== undefined && (!Number.isInteger(samples) || samples < 0)) throw new RangeError(`${field}.samples 须为非负整数。`);
        const order = point.order === undefined ? undefined : number(point.order, `${field}.order`);
        if (order !== undefined && !Number.isSafeInteger(order)) throw new TypeError(`${field}.order 须为整数。`);
        if (point.breakBefore !== undefined && (typeof point.breakBefore !== "boolean" || !["line", "step"].includes(kind))) throw new TypeError(`${field}.breakBefore 仅可用于日期折线或阶梯，须为布尔值。`);
        return { ...rowName(point, field), series: string(point.series, `${field}.series`, 90), x: px, y: py, samples, order, breakBefore: point.breakBefore };
      });
      if (kind === "linked") validateOrders(points);
      if (kind === "quarter") {
        const quarterAggregation = choice(raw.quarterAggregation, ["sum", "median"], "quarterAggregation");
        if (Math.max(...points.map(p => p.x)) - Math.min(...points.map(p => p.x)) > 200 * 366 * 86400000) {
          throw new RangeError("季度图日期范围超过 200 年，请核对时间戳。");
        }
        return { ...info, kind, x, y, points, quarterAggregation, seriesRole };
      }
      return { ...info, kind, x, y, points, seriesRole };
    }
    case "band-line": {
      const x = measure(raw.x, "x"), y = measure(raw.measure, "measure");
      if (x.scale !== "linear" || y.scale !== "linear" || y.format === "date") throw new TypeError("区间带折线使用线性轴，纵轴须为数值。");
      const ids = new Set<string>(), positions = new Set<number>();
      const rows = array(raw.rows, "rows", 1, 500).map((item, i) => {
        const path="rows[" + i + "]", row=object(item,path), xValue=number(row.x,path+".x");
        if (positions.has(xValue)) throw new RangeError(path + ".x 与另一观测重复，不能确定一条连续轨迹。");
        positions.add(xValue);
        if (row.breakBefore !== undefined && typeof row.breakBefore !== "boolean") throw new TypeError(path + ".breakBefore 应为布尔值。");
        const val=(key:string) => row[key]===null ? null : number(row[key],path+"."+key);
        const entry={id:observationId(row.id,path,ids), ...rowName(row,path), x:xValue, low:val("low"), value:val("value"), high:val("high"),
          ...(row.breakBefore===undefined ? {} : {breakBefore:row.breakBefore}) };
        checkBandObservation(entry,path);
        return entry;
      });
      return {...info,kind,x,measure:y,rows};
    }
    case "area-bubble": {
      const x = measure(raw.x, "x"), y = measure(raw.y, "y"), size = measure(raw.measure, "measure");
      if ([x,y,size].some(m => m.scale !== "linear" || m.format === "date") || size.reversed) throw new TypeError("气泡的三个量须用线性数值轴；面积不可反转。");
      const ids = new Set<string>();
      const rows = array(raw.rows, "rows", 1, 500).map((item, i) => {
        const path = "rows[" + i + "]", row = object(item, path);
        const val = (key: string) => row[key] === null ? null : number(row[key], path + "." + key);
        const area = val("area");
        if (area !== null && area < 0) throw new RangeError(path + ".area 不能为负。");
        return { id: observationId(row.id, path, ids), ...rowName(row, path), x: val("x"), y: val("y"), area };
      });
      return { ...info, kind, x, y, measure: size, rows };
    }
    case "bullet": {
      const axis = measure(raw.measure, "measure");
      if (axis.scale !== "linear" || axis.format === "date") throw new TypeError("子弹图使用线性数值轴。");
      const bands = readBulletBands(raw.bands), ids = new Set<string>();
      const rows = array(raw.rows, "rows", 1, 500).map((item, i) => {
        const path = "rows[" + i + "]", row = object(item, path);
        return { id: observationId(row.id, path, ids), ...rowName(row, path),
          actual: row.actual === null ? null : number(row.actual, path + ".actual"),
          target: row.target === null ? null : number(row.target, path + ".target") };
      });
      return { ...info, kind, measure: axis, bands, rows };
    }
    case "histogram": {
      const axis = measure(raw.measure, "measure");
      if (axis.scale !== "linear" || axis.format === "date") throw new TypeError("自定义直方图使用线性数值轴。");
      const edges = readHistogramEdges(raw.edges);
      const ids = new Set<string>();
      const rows = array(raw.rows, "rows", 1, 500).map((input, index) => {
        const path = `rows[${index}]`, row = object(input, path);
        return { id: observationId(row.id, path, ids), ...rowName(row, path),
          value: row.value === null ? null : number(row.value, path + ".value") };
      });
      return { ...info, kind, measure: axis, edges, rows };
    }
    case "interval": {
      const axis = measure(raw.measure, "measure");
      const rows = array(raw.rows, "rows", 1, 100).map((value, index) => {
        const path = `rows[${index}]`;
        const row = object(value, path);
        const low = number(row.low, `${path}.low`);
        const middle = number(row.value, `${path}.value`);
        const high = number(row.high, `${path}.high`);
        if (low > middle || middle > high) throw new RangeError(`${path} 须满足低值 ≤ 均值 ≤ 高值。`);
        if (axis.scale === "log" && low < 1e-15) throw new RangeError(`${path}.low 须至少为 10⁻¹⁵。`);
        const samples = row.samples === null ? null : number(row.samples, `${path}.samples`);
        if (samples !== null && (!Number.isInteger(samples) || samples < 0)) throw new RangeError(`${path}.samples 须为非负整数或 null。`);
        return { ...rowName(row, path), low, value: middle, high, samples, rankRange: string(row.rankRange, `${path}.rankRange`, 32) };
      });
      return { ...info, kind, measure: axis, rows };
    }
    case "box": {
      const axis = measure(raw.measure, "measure");
      const rows = array(raw.rows, "rows", 1, 100).map((value, index) => {
        const path = `rows[${index}]`;
        const row = object(value, path);
        const low = number(row.low, `${path}.low`);
        const q1 = number(row.q1, `${path}.q1`);
        const median = number(row.median, `${path}.median`);
        const q3 = number(row.q3, `${path}.q3`);
        const high = number(row.high, `${path}.high`);
        if (!(low <= q1 && q1 <= median && median <= q3 && q3 <= high)) throw new RangeError(`${path} 的五个分位值须按从小到大排列。`);
        if (axis.scale === "log" && low < 1e-15) throw new RangeError(`${path}.low 须至少为 10⁻¹⁵。`);
        return { ...rowName(row, path), low, q1, median, q3, high };
      });
      if (raw.whiskerPercentiles === undefined) return { ...info, kind, measure: axis, rows };
      const ends = array(raw.whiskerPercentiles, "whiskerPercentiles", 2, 2).map(v => number(v, "whiskerPercentiles"));
      if (ends[0] < 0 || ends[0] > 25 || ends[1] < 75 || ends[1] > 100) throw new RangeError("尾须百分位须位于 0–25 和 75–100。");
      return { ...info, kind, measure: axis, rows, whiskerPercentiles: [ends[0], ends[1]] };
    }
    default: {
      const measures = readChartMeasures(raw.measures, kind === "radar" ? 3 : 1);
      if (kind === "cumulative" && measures.length !== 1) throw new RangeError("累计分布需要一列指标。");
      if (kind === "rank-correlation" && (measures.length < 2 || measures.length > 8)) throw new RangeError("秩相关图需要 2 到 8 列指标。");
      if (kind === "ternary") {
        if (measures.length !== 3) throw new RangeError("三元构成图需要恰好三个组成项。");
        const { unit, componentOf, format } = measures[0];
        if (!unit || !componentOf || format === "date" || measures.some(item =>
          item.unit !== unit || item.componentOf !== componentOf || item.format !== format || item.scale !== "linear" ||
          item.role === "uncertainty" || item.role === "sample-count")) {
          throw new TypeError("三元构成图的三个组成项须声明同一单位（unit）和总量（componentOf），采用相同线性数值格式。");
        }
      }
      if (kind === "personality-tree" && measures.length !== 30) throw new RangeError("聚类树需要 30 个特质。");
      if (kind === "baseline" && measures.length !== 1) throw new RangeError("参考线对照榜需要一个指标。");
      if (kind === "paired" && (measures.length !== 2 || measures[0].format !== measures[1].format || measures[0].reversed !== measures[1].reversed || measures.some(m => m.scale !== "linear"))) {
        throw new TypeError("配对图需要两个同单位、线性尺度的指标。");
      }
      if (new Set(measures.map((item) => item.label)).size !== measures.length) throw new TypeError("measures 中的指标名称须唯一。");
      const provenance = tracksEditedValues(kind) ? readEditedValues(raw.valuesEdited) : {};
      if (["group", "stack", "share", "radar"].includes(kind) && measures.some((item) => item.format !== measures[0].format || item.format === "date")) {
        throw new TypeError("同一图中共用数值轴的指标须使用相同的单位格式。");
      }
      const participants = new Map<string,string>();
      const rows = array(raw.rows, "rows", 1, 200).map((input, index) => {
        const path = `rows[${index}]`;
        const row = object(input, path);
        if (row.participant !== undefined && kind !== "matrix") throw new TypeError(`${path} 的参评配置不能转为此图型；请保留原矩阵。`);
        const values = array(row.values, `${path}.values`, measures.length, measures.length).map((value, i) => value === null ? null : number(value, `${path}.values[${i}]`));
        if (kind === "cumulative" && measures[0].scale === "log" && values[0] !== null && values[0] <= 0) {
          throw new RangeError(`${path} 的累计分布对数轴需要正值，可改用线性尺度显示零和负值。`);
        }
        if (["radar", "stack", "share", "ternary"].includes(kind) && values.some((value) => value !== null && value < 0)) {
          throw new RangeError(`${path}.values 须填非负数或 null。`);
        }
        if (row.publicApi !== undefined && row.publicApi !== null && typeof row.publicApi !== "boolean") throw new TypeError(`${path}.publicApi 须是布尔值或 null。`);
        if (row.hidden !== undefined && typeof row.hidden !== "boolean") throw new TypeError(`${path}.hidden 须是布尔值。`);
        if (row.sourceObservation !== undefined &&
            (typeof row.sourceObservation !== "number" || !Number.isInteger(row.sourceObservation) ||
              row.sourceObservation < 1 || row.sourceObservation > 500)) {
          throw new TypeError(`${path}.sourceObservation 须为 1 至 500 的原观测序号。`);
        }
        if (row.galleryRowId !== undefined && (kind !== "column" || typeof row.galleryRowId !== "string" || !galleryColumnIdPattern.test(row.galleryRowId))) {
          throw new TypeError(`${path}.galleryRowId 不是有效的柱子标识。`);
        }
        return { ...rowName(row, path), group: string(row.group, `${path}.group`, 70), values, publicApi: row.publicApi,
          ...readParticipantField(row.participant, path + ".participant", participants),
          ...(row.galleryRowId === undefined ? {} : { galleryRowId: row.galleryRowId }),
          ...(row.sourceObservation === undefined ? {} : { sourceObservation: row.sourceObservation }),
          ...(row.hidden === undefined ? {} : { hidden: row.hidden }) };
      });
      const rowIds = rows.flatMap(row => row.galleryRowId === undefined ? [] : [row.galleryRowId]);
      if (new Set(rowIds).size !== rowIds.length) throw new TypeError("同一图的柱子标识不能重复。");
      if (kind === "benchmark-editions") return { ...readBenchmarkEditions(info, raw, measures, rows), ...provenance };
      if (kind === "baseline") {
        const ref = object(raw.reference, "reference");
        if (measures[0].scale !== "linear") throw new TypeError("参考柱图需使用线性轴。");
        return { ...info, kind, measures, rows, reference: { label: string(ref.label, "reference.label", 90), value: number(ref.value, "reference.value") } };
      }
      if (kind === "personality-ranking" && raw.weights !== undefined) {
        const weights = array(raw.weights, "weights", measures.length, measures.length).map((v) => number(v, "weights"));
        if (weights.some(v => !Number.isInteger(v) || Math.abs(v) > 2)) throw new RangeError("每项权重须为 −2 到 2 的整数。");
        return { ...info, kind, measures, rows, weights };
      }
      if (raw.selection !== undefined && chartDefinitions[kind].selection !== "none") {
        const selection = array(raw.selection, "selection", 1, rows.length).map(v => number(v, "selection"));
        if (selection.some(i => !Number.isInteger(i) || i < 0 || i >= rows.length) || new Set(selection).size !== selection.length) throw new RangeError("selection 须为有效且唯一的行号，从 0 开始。");
        return { ...info, kind, measures, rows, selection, ...provenance };
      }
      return { ...info, kind, measures, rows, ...provenance };
    }
  }
}
