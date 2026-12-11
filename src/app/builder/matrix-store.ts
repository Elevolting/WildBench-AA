import { readMatrixArtwork, type MatrixArtwork } from "./matrix-artwork";
import { readMatrixPresentation, type MatrixPresentation } from "./matrix-presentation";
import { parseRows, csvCell } from "./delimited-table";
import { type ColorPaletteMode } from "./color-palette";
import { readChartSpec, type ChartMeasure, type MetricChartSpec, type MetricRow, type ValueFormat } from "./chart-library/chart-spec";

import { defaultMeasureWeights, isScoreMeasure, type WeightedRowResult } from "./weighted-ranking";
import { releasePresets } from "./chart-library/release-presets";

const storageKey = "aa-builder-matrix-v2";

export interface ParsedMatrixResult {
  measures: ChartMeasure[];
  weights: number[];
  rows: MetricRow[];
  warnings: string[];
  retainedColumns: number;
}

function repairSavedGroup(row: unknown): unknown {
  if (!row || typeof row !== "object") return row;
  if ("group" in row && row.group !== null && (typeof row.group !== "string" || row.group.trim())) return row;
  const provider = "provider" in row && typeof row.provider === "string" ? row.provider.trim() : "";
  return { ...row, group: provider || "未分组" };
}

export interface MatrixDraft {
  presetId: string;
  spec: MetricChartSpec;
  weights: number[];
  sortByWeighted: boolean;
  completeOnly?: boolean;
  appearance: MatrixAppearance;
  presentation?: MatrixPresentation;
  artwork?: MatrixArtwork;
}

export interface MatrixPosterSettings {
  facetBy: "benchmark" | "model";
  columns: 2 | 3 | 4;
  orientation: "horizontal" | "vertical";
  overviewMetricIndex: number | null;
  showTopLogos: boolean;
  showBottomLogos: boolean;
  showModelNames: boolean;
  stackOverlays?: boolean;
}

export type MatrixParticipation = Readonly<Partial<Record<number, readonly number[]>>>;

export interface MatrixOverlayPair {
  base: number;
  enhanced: number;
}

export interface NewMatrixParticipant {
  name: string;
  provider: string;
  score: number | null;
}

export interface MatrixAppearance {
  paletteMode: ColorPaletteMode;
  protagonistIndex: number | null;
  comparisonIndex: number | null;
  rowColorOverrides: Record<string, string>;
  posterSettings: MatrixPosterSettings;
  participation: MatrixParticipation;
  overlayPair?: MatrixOverlayPair;
}

export const defaultMatrixAppearance: MatrixAppearance = {
  paletteMode: "provider",
  protagonistIndex: null,
  comparisonIndex: null,
  rowColorOverrides: {},
  participation: {},
  posterSettings: {
    facetBy: "benchmark",
    columns: 2,
    orientation: "horizontal",
    overviewMetricIndex: null,
    showTopLogos: true,
    showBottomLogos: true,
    showModelNames: true,
  },
};

export interface SavedMatrix {
  draft: MatrixDraft;
  raw: string | null;
  issue: string | null;
}

export class MatrixDraftConflict extends Error {
  constructor() {
    super("另一个标签页已更新这张表。本次更改未保存，请读取最新草稿后重试。");
    this.name = "MatrixDraftConflict";
  }
}

function draftStorageKey(draftId: string | null): string {
  return draftId === null ? storageKey : `${storageKey}:${draftId}`;
}

export function listMatrixDocuments(): { id: string; title: string }[] {
  const storage = window.localStorage;
  const prefix = `${storageKey}:`;
  const documents = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (key === null || (key !== storageKey && !key.startsWith(prefix))) continue;
    const id = key === storageKey ? "" : key.slice(prefix.length);
    const raw = storage.getItem(key);
    if (raw === null) continue;
    let title = "需要恢复的矩阵";
    try {
      const value: unknown = JSON.parse(raw);
      const spec = value && typeof value === "object" && "spec" in value ? value.spec : value;
      if (spec && typeof spec === "object" && "title" in spec && typeof spec.title === "string") title = spec.title;
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      // Keep damaged documents accessible through the existing raw recovery download.
    }
    documents.push({ id, title });
  }
  return documents.sort((left, right) => left.id.localeCompare(right.id));
}

export function validateMatrixColumnNames(labels: readonly string[], firstColumn: number): void {
  const seen = new Map<string, number>();
  labels.forEach((label, index) => {
    const name = label.trim();
    const column = firstColumn + index;
    if (!name) throw new TypeError(`第 ${column} 列缺少指标名。`);
    const first = seen.get(name);
    if (first !== undefined) throw new TypeError(`第 ${column} 列与第 ${first} 列的指标名「${name}」重复。`);
    seen.set(name, column);
  });
}

function readDraftSpec(value: unknown): MetricChartSpec {
  const repaired = value && typeof value === "object" && "rows" in value && Array.isArray(value.rows)
    ? { ...value, rows: value.rows.map(repairSavedGroup) }
    : value;
  const spec = readChartSpec(JSON.stringify(repaired));
  if (!("measures" in spec) || spec.kind === "benchmark-editions") throw new TypeError("草稿不是可编辑的多指标表。");
  return spec;
}

function readWeights(weights: unknown, measures: readonly ChartMeasure[]): number[] {
  if (weights === undefined) return defaultMeasureWeights(measures);
  if (!Array.isArray(weights) || weights.length !== measures.length ||
      !weights.every((weight) => typeof weight === "number" && Number.isFinite(weight) && weight >= 0 && weight <= 100)) {
    throw new TypeError("草稿权重必须与指标列一一对应，取值为 0–100。");
  }
  return weights;
}

function isIndex(value: unknown, length: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < length;
}

export function isMatrixEvaluationMeasure(measure: ChartMeasure): boolean {
  return isScoreMeasure(measure) && measure.format !== "date";
}

function readPosterSettings(value: unknown, measures: readonly ChartMeasure[]): MatrixPosterSettings {
  if (value === null || typeof value !== "object" ||
      !("facetBy" in value) || (value.facetBy !== "benchmark" && value.facetBy !== "model") ||
      !("columns" in value) || (value.columns !== 2 && value.columns !== 3 && value.columns !== 4) ||
      !("orientation" in value) || (value.orientation !== "horizontal" && value.orientation !== "vertical") ||
      !("overviewMetricIndex" in value) || (value.overviewMetricIndex !== null &&
        (!isIndex(value.overviewMetricIndex, measures.length) || !isMatrixEvaluationMeasure(measures[value.overviewMetricIndex]))) ||
      !("showTopLogos" in value) || typeof value.showTopLogos !== "boolean" ||
      !("showBottomLogos" in value) || typeof value.showBottomLogos !== "boolean" ||
      ("showModelNames" in value && typeof value.showModelNames !== "boolean")) {
    throw new TypeError("草稿中的海报设置无效。");
  }
  const { facetBy, columns, orientation, overviewMetricIndex, showTopLogos, showBottomLogos } = value;
  const stackOverlays = "stackOverlays" in value ? value.stackOverlays : undefined;
  if (stackOverlays !== undefined && typeof stackOverlays !== "boolean") throw new TypeError("草稿中的堆叠增强分选项必须为布尔值。");
  return { facetBy, columns, orientation, overviewMetricIndex, showTopLogos, showBottomLogos,
    showModelNames: !("showModelNames" in value) || value.showModelNames === true,
    ...(stackOverlays === undefined ? {} : { stackOverlays }) };
}

function readParticipation(value: unknown, spec: MetricChartSpec): MatrixParticipation {
  if (value === undefined) return {};
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("草稿中的领域参评名单必须按指标列保存。");
  }
  const participation: Partial<Record<number, readonly number[]>> = {};
  for (const [key, rows] of Object.entries(value)) {
    const index = Number(key);
    if (!isIndex(index, spec.measures.length) || String(index) !== key ||
        !Array.isArray(rows) || !rows.every(row => isIndex(row, spec.rows.length)) ||
        new Set(rows).size !== rows.length) {
      throw new TypeError(`草稿中指标列 ${key} 的参评名单无效。`);
    }
    participation[index] = rows;
  }
  return participation;
}

function readOverlayPair(value: unknown, columnCount: number): MatrixOverlayPair | undefined {
  if (value === undefined) return undefined;
  if (value === null || typeof value !== "object" ||
      !("base" in value) || !isIndex(value.base, columnCount) ||
      !("enhanced" in value) || !isIndex(value.enhanced, columnCount)) {
    throw new TypeError("草稿中的基础列和增强列必须是有效的基准列。");
  }
  return { base: value.base, enhanced: value.enhanced };
}

function readAppearance(value: unknown, spec: MetricChartSpec): MatrixAppearance {
  if (value === undefined) return defaultMatrixAppearance;
  if (value === null || typeof value !== "object" ||
      !("paletteMode" in value) ||
      (value.paletteMode !== "provider" && value.paletteMode !== "distinct" && value.paletteMode !== "protagonist" &&
        value.paletteMode !== "protagonist-brand" && value.paletteMode !== "duo") ||
      !("protagonistIndex" in value) || (value.protagonistIndex !== null && !isIndex(value.protagonistIndex, spec.rows.length)) ||
      !("comparisonIndex" in value) || (value.comparisonIndex !== null &&
        (!isIndex(value.comparisonIndex, spec.rows.length) || value.comparisonIndex === value.protagonistIndex)) ||
      !("rowColorOverrides" in value) || value.rowColorOverrides === null || typeof value.rowColorOverrides !== "object" ||
      Array.isArray(value.rowColorOverrides) || !("posterSettings" in value)) {
    throw new TypeError("草稿中的模型配色设置无效。");
  }
  const { paletteMode, protagonistIndex, comparisonIndex } = value;
  const overlayPair = readOverlayPair("overlayPair" in value ? value.overlayPair : undefined, spec.measures.length);
  const rowColorOverrides: Record<string, string> = {};
  for (const [key, color] of Object.entries(value.rowColorOverrides)) {
    if (!/^row-(?:0|[1-9]\d*)$/.test(key) || !isIndex(Number(key.slice(4)), spec.rows.length) ||
        typeof color !== "string" || !/^#[\da-f]{6}$/i.test(color)) {
      throw new TypeError(`草稿中 ${key} 的自定义颜色无效。`);
    }
    rowColorOverrides[key] = color;
  }
  return {
    paletteMode, protagonistIndex, comparisonIndex, rowColorOverrides,
    posterSettings: readPosterSettings(value.posterSettings, spec.measures),
    participation: readParticipation("participation" in value ? value.participation : undefined, spec),
    ...(overlayPair === undefined ? {} : { overlayPair }),
  };
}

function readVersionedMatrixDraft(stored: object): MatrixDraft {
  if (!("version" in stored) || stored.version !== 1 || !("spec" in stored) ||
      !("presetId" in stored) || typeof stored.presetId !== "string" || !stored.presetId.trim()) {
    throw new TypeError("草稿版本或模板 ID 无效。");
  }
  const spec = readDraftSpec(stored.spec);
  const weights = readWeights("weights" in stored ? stored.weights : undefined, spec.measures);
  const sortByWeighted = "sortByWeighted" in stored ? stored.sortByWeighted : false;
  if (typeof sortByWeighted !== "boolean") throw new TypeError("草稿的加权排序选项必须为布尔值。");
  const completeOnly = "completeOnly" in stored ? stored.completeOnly : false;
  if (typeof completeOnly !== "boolean") throw new TypeError("仅完整记录选项必须为布尔值。");
  const appearance = readAppearance("appearance" in stored ? stored.appearance : undefined, spec);
  const presentation = "presentation" in stored ? readMatrixPresentation(stored.presentation) : undefined;
  const artwork = "artwork" in stored ? readMatrixArtwork(stored.artwork) : undefined;
  return { spec, presetId: stored.presetId, weights, sortByWeighted, completeOnly, appearance,
    ...(presentation ? { presentation } : {}), ...(artwork ? { artwork } : {}) };
}

const matrixFileType = "wildbench-matrix";

export function readMatrixFile(text: string): MatrixDraft {
  const stored: unknown = JSON.parse(text);
  if (stored === null || typeof stored !== "object" || Array.isArray(stored)) throw new TypeError("矩阵文件须为 JSON 对象。");
  if ("type" in stored) {
    if (stored.type !== matrixFileType) throw new TypeError("此文件不是 WildBench 矩阵作品。");
    if (!("presentation" in stored) || !("artwork" in stored) || !("weights" in stored) ||
        !("sortByWeighted" in stored) || !("completeOnly" in stored) || !("appearance" in stored)) {
      throw new TypeError("矩阵作品缺少视图、素材、权重、排序或外观设置。");
    }
  }
  return readVersionedMatrixDraft(stored);
}

export function serializeMatrixFile(draft: MatrixDraft): string {
  return JSON.stringify({ type: matrixFileType, version: 1, ...draft, completeOnly: draft.completeOnly ?? false }, null, 2);
}

export function loadSavedMatrix(
  fallback: MatrixDraft,
  draftId: string | null,
  migrateLegacyDraft: (spec: MetricChartSpec) => MatrixDraft,
): SavedMatrix {
  if (typeof window === "undefined") return { draft: fallback, raw: null, issue: null };

  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(draftStorageKey(draftId));
    if (raw === null) return { draft: fallback, raw, issue: null };
    const stored: unknown = JSON.parse(raw);
    if (stored !== null && typeof stored === "object" && "version" in stored) {
      return { draft: readVersionedMatrixDraft(stored), raw, issue: null };
    }
    const legacy = stored && typeof stored === "object" ? { ...stored, kind: "matrix" } : stored;
    const spec = readDraftSpec(legacy);
    return { draft: migrateLegacyDraft(spec), raw, issue: null };
  } catch (issue) {
    return { draft: fallback, raw, issue: issue instanceof Error ? issue.message : String(issue) };
  }
}

export function serializeMatrixDraft(draft: MatrixDraft): string {
  return JSON.stringify({ version: 1, ...draft });
}

export async function saveSavedMatrix(draft: MatrixDraft, draftId: string | null, expectedRaw: string | null): Promise<SavedMatrix> {
  validateMatrixColumnNames(draft.spec.measures.map((measure) => measure.label), 1);
  readDraftSpec(draft.spec);
  readWeights(draft.weights, draft.spec.measures);
  readAppearance(draft.appearance, draft.spec);
  const key = draftStorageKey(draftId);
  const raw = serializeMatrixDraft(draft);
  if (draft.presentation) readMatrixPresentation(draft.presentation);
  if (draft.artwork) readMatrixArtwork(draft.artwork);
  if (!navigator.locks) throw new Error("浏览器未提供草稿写入锁。请通过 localhost 或 HTTPS 打开工作台。");
  return navigator.locks.request(key, () => {
    if (window.localStorage.getItem(key) !== expectedRaw) throw new MatrixDraftConflict();
    window.localStorage.setItem(key, raw);
    return { draft, raw, issue: null };
  });
}

const missingCell = /^(?:-|—|n\/a)?$/i;
const isoDateCell = /^(?:\d{4}|[+-]\d{6})-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}\.\d{3}Z)?$/;

function unboldCell(raw: string): string {
  const text = raw.trim();
  return /^(?:\*\*.+\*\*|__.+__)$/.test(text) ? text.slice(2, -2).trim() : text;
}

function parseValue(text: string, format: ValueFormat): number | null {
  if (missingCell.test(text)) return null;
  if (format === "date" && isoDateCell.test(text)) {
    const value = Date.parse(text);
    return Number.isFinite(value) && (text.includes("T") ? new Date(value).toISOString() : new Date(value).toISOString().split("T")[0]) === text
      ? value : null;
  }
  const cleaned = text.replace(/[%$,]/g, "").trim();
  if (!cleaned) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

export function parseMatrixCellEdit(input: string, format: ValueFormat): number | null {
  const text = input.trim();
  if (text === "") return null;
  const numberText = text.startsWith("$") ? text.slice(1).trim() : text.replace(/%$/, "").trim();
  const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
  const grouped = /^[+-]?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/;
  const date = format === "date" && isoDateCell.test(text);
  const value = date || decimal.test(numberText) || grouped.test(numberText) ? parseValue(text, format) : null;
  if (value === null) {
    throw new TypeError(`请输入有效${format === "date" ? "日期或数值" : "数字（如 74.375 或 74.375%）"}。留空可清除当前值。`);
  }
  if (Math.abs(value) > 1e15) throw new RangeError("数值的绝对值不能超过 10¹⁵。");
  return value;
}

function detectFormat(cells: readonly string[]): ValueFormat {
  if (cells.some((cell) => cell.includes("%"))) return "percent";
  if (cells.some((cell) => cell.includes("$"))) return "usd";
  if (cells.some((cell) => isoDateCell.test(unboldCell(cell)))) return "date";
  return "number";
}

const csvFormats = { number: "数值", usd: "美元", percent: "百分比", date: "日期" } as const;
const csvRoles = { score: "计分", uncertainty: "区间", "sample-count": "样本数" } as const;

interface ImportedMeasure {
  measure: ChartMeasure;
  weight: number;
  retained?: true;
}

function readCsvMeasure(header: string, cells: readonly string[], known: ChartMeasure | undefined, retained: ImportedMeasure | undefined): ImportedMeasure {
  const match = /^(.*)〔(数值|美元|百分比|日期)·(越高越好|越低越好)·(计分|区间|样本数)·权重 (\d+(?:\.\d+)?)〕$/u.exec(header);
  if (match) {
    const [, label, unit, direction, roleLabel, weightText] = match;
    const format = (Object.keys(csvFormats) as ValueFormat[]).find(key => csvFormats[key] === unit)!;
    const role = (Object.keys(csvRoles) as (keyof typeof csvRoles)[]).find(key => csvRoles[key] === roleLabel)!;
    const weight = Number(weightText);
    if (weight > 100) throw new RangeError(`「${label}」的列权重须为 0 到 100。`);
    return { measure: { label, format, role, better: direction === "越低越好" ? "lower" : "higher", scale: "linear", reversed: false }, weight };
  }
  if (retained) return retained;
  if (known) return { measure: known, weight: isScoreMeasure(known) ? 50 : 0 };
  const format = /\bUSD\b|美元/i.test(header) ? "usd" : detectFormat(cells);
  const lower = format === "usd" || /成本|耗时|延迟|用时|\b(?:cost|latency|duration)\b/i.test(header);
  return { measure: { label: header, format, better: lower ? "lower" : "higher", scale: "linear", reversed: false }, weight: 50 };
}

export function parsePastedMatrix(rawText: string, settings: Pick<MatrixDraft, "spec" | "weights"> | null): ParsedMatrixResult {
  const [header, ...data] = parseRows(rawText);
  const hasProvider = /^(厂商|提供商|公司|provider|creator|vendor|lab)$/i.test(header?.[1] ?? "");
  const firstMeasure = hasProvider ? 2 : 1;
  if (!header || header.length <= firstMeasure) throw new Error("表格至少需要一列基准指标。");
  const warnings: string[] = [];
  const lastHeader = header.at(-1);
  const hasCsvSummary = header.at(-2) === "加权综合分〔计算结果〕" && lastHeader === "已测/计分〔覆盖数〕";
  const hasMarkdownSummary = (lastHeader === "加权综合分" || lastHeader === "加权综合分〔计算结果〕") &&
    data.length > 0 && data.every(row => /（覆盖 \d+\/\d+）$/.test(row[header.length - 1] ?? ""));
  const labels = header.slice(firstMeasure, hasCsvSummary ? -2 : hasMarkdownSummary ? -1 : undefined);
  const retained = new Map(settings?.spec.measures.map((measure, index): [string, ImportedMeasure] => [
    measure.label.trim(), { measure, weight: settings.weights[index], retained: true },
  ]));
  const known = releasePresets.map(item => item.spec).find((candidate): candidate is MetricChartSpec =>
    "measures" in candidate && candidate.measures.length === labels.length &&
    candidate.measures.every((measure, index) => measure.label === labels[index]));
  const definitions = labels.map((label, index) => readCsvMeasure(label, data.map(row => row[firstMeasure + index] ?? ""), known?.measures[index], retained.get(label)));
  const measures = definitions.map(({ measure }) => measure);
  validateMatrixColumnNames(measures.map(({ label }) => label), firstMeasure + 1);
  const rows: MetricRow[] = [];
  data.forEach((cells, index) => {
    const name = cells[0]?.trim() ?? "";
    if (!name) {
      warnings.push(`第 ${index + 2} 行缺少模型名称，已跳过。`);
      return;
    }
    const values = measures.map((measure, column) => {
      const raw = unboldCell(cells[firstMeasure + column] ?? "");
      const value = parseValue(raw, measure.format);
      if (value === null && !missingCell.test(raw)) {
        warnings.push(`第 ${index + 2} 行「${name}」的「${measure.label}」不是有效数值，已留空。`);
      }
      return value;
    });
    const provider = hasProvider ? cells[1]?.trim() : "";
    rows.push({ name, provider: provider || "Custom", group: provider || "未分组", values });
  });
  if (!rows.length) throw new Error("未能解析出有效模型行，请至少提供一行模型数据。");
  return { measures, weights: definitions.map(({ weight }) => weight), rows, warnings,
    retainedColumns: definitions.filter(({ retained }) => retained).length };
}

export function exportMatrixCsv(spec: MetricChartSpec, weights: readonly number[], results: readonly WeightedRowResult[]): string {
  const headers = spec.measures.map((measure, index) => `${measure.label}〔${csvFormats[measure.format]}·${measure.better === "higher" ? "越高越好" : "越低越好"}·${csvRoles[measure.role ?? "score"]}·权重 ${weights[index]}〕`);
  const rows = [
    ["模型", "厂商", ...headers, "加权综合分〔计算结果〕", "已测/计分〔覆盖数〕"],
    ...results.map(({ row, weightedScore, measured, possible }) => [row.name, row.provider,
      ...spec.measures.map((_, index) => String(row.values[index] ?? "")), String(weightedScore ?? ""), `${measured}/${possible}`]),
  ];
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
}
