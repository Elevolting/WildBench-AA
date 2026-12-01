import { parseRows, csvCell } from "./delimited-table";
import { type ColorPaletteMode } from "./color-palette";
import { readChartSpec, type ChartMeasure, type MetricChartSpec, type MetricRow, type ValueFormat } from "./chart-library/chart-spec";

import { defaultMeasureWeights, isScoreMeasure } from "./weighted-ranking";

const storageKey = "aa-builder-matrix-v2";

export interface ParsedMatrixResult {
  measures: ChartMeasure[];
  rows: MetricRow[];
  warnings: string[];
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
  appearance: MatrixAppearance;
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
  if (!("measures" in spec)) throw new TypeError("草稿不是可编辑的多指标表。");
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

export function isPosterMetric(measure: ChartMeasure): boolean {
  return isScoreMeasure(measure) && measure.format !== "date";
}

function readPosterSettings(value: unknown, measures: readonly ChartMeasure[]): MatrixPosterSettings {
  if (value === null || typeof value !== "object" ||
      !("facetBy" in value) || (value.facetBy !== "benchmark" && value.facetBy !== "model") ||
      !("columns" in value) || (value.columns !== 2 && value.columns !== 3 && value.columns !== 4) ||
      !("orientation" in value) || (value.orientation !== "horizontal" && value.orientation !== "vertical") ||
      !("overviewMetricIndex" in value) || (value.overviewMetricIndex !== null &&
        (!isIndex(value.overviewMetricIndex, measures.length) || !isPosterMetric(measures[value.overviewMetricIndex]))) ||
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
      if (stored.version !== 1 || !("spec" in stored) || !("presetId" in stored) || typeof stored.presetId !== "string") {
        throw new TypeError("草稿版本或模板 ID 无效。");
      }
      const spec = readDraftSpec(stored.spec);
      const weights = readWeights("weights" in stored ? stored.weights : undefined, spec.measures);
      const sortByWeighted = "sortByWeighted" in stored ? stored.sortByWeighted : false;
      if (typeof sortByWeighted !== "boolean") throw new TypeError("草稿的加权排序选项必须为布尔值。");
      const appearance = readAppearance("appearance" in stored ? stored.appearance : undefined, spec);
      return { draft: { spec, presetId: stored.presetId, weights, sortByWeighted, appearance }, raw, issue: null };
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
  if (!navigator.locks) throw new Error("浏览器未提供草稿写入锁。请通过 localhost 或 HTTPS 打开工作台。");
  return navigator.locks.request(key, () => {
    if (window.localStorage.getItem(key) !== expectedRaw) throw new MatrixDraftConflict();
    window.localStorage.setItem(key, raw);
    return { draft, raw, issue: null };
  });
}

function parseValue(raw: string): number | null {
  const text = raw.trim();
  if (!text || /^(?:-|—|n\/a)$/i.test(text)) return null;
  const cleaned = text.replace(/[%$,]/g, "").trim();
  if (!cleaned) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

function detectFormat(cells: readonly string[]): ValueFormat {
  if (cells.some((cell) => cell.includes("%"))) return "percent";
  if (cells.some((cell) => cell.includes("$"))) return "usd";
  return "number";
}

export function parsePastedMatrix(rawText: string): ParsedMatrixResult {
  const [header, ...data] = parseRows(rawText);
  const hasProvider = /^(厂商|提供商|公司|provider|creator|vendor|lab)$/i.test(header?.[1] ?? "");
  const firstMeasure = hasProvider ? 2 : 1;
  if (!header || header.length <= firstMeasure) throw new Error("表格至少需要一列基准指标。");
  const warnings: string[] = [];
  const labels = header.slice(firstMeasure);
  validateMatrixColumnNames(labels, firstMeasure + 1);
  const measures: ChartMeasure[] = labels.map((label, index) => ({
    label,
    format: detectFormat(data.map((row) => row[firstMeasure + index] ?? "")),
    better: "higher",
    scale: "linear",
    reversed: false,
  }));
  const rows: MetricRow[] = [];
  data.forEach((cells, index) => {
    const name = cells[0]?.trim() ?? "";
    if (!name) {
      warnings.push(`第 ${index + 2} 行缺少模型名称，已跳过。`);
      return;
    }
    const values = measures.map((measure, column) => {
      const raw = (cells[firstMeasure + column] ?? "").trim();
      const value = parseValue(raw);
      if (value === null && raw && !/^(?:-|—|n\/a)$/i.test(raw)) {
        warnings.push(`第 ${index + 2} 行的「${measure.label}」不是有效数值，已留空。`);
      }
      return value;
    });
    const provider = hasProvider ? cells[1]?.trim() : "";
    rows.push({ name, provider: provider || "Custom", group: provider || "未分组", values });
  });
  if (!rows.length) throw new Error("未能解析出有效模型行，请至少提供一行模型数据。");
  return { measures, rows, warnings };
}

export function exportMatrixCsv(spec: MetricChartSpec): string {
  const rows = [
    ["模型", "厂商", ...spec.measures.map((measure) => measure.label)],
    ...spec.rows.map((row) => [row.name, row.provider, ...spec.measures.map((_, index) => String(row.values[index] ?? ""))]),
  ];
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
}
