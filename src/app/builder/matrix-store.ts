import { readDocumentJson } from "../../shared/document-json";
import { readMatrixArtwork, type MatrixArtwork } from "./matrix-artwork";
import { readMatrixPresentation, type MatrixPresentation } from "./matrix-presentation";
import { csvCell } from "../../shared/delimited-table";
import { type ColorPaletteMode } from "./color-palette";
import { readChartSpec, type ChartMeasure, type MetricChartSpec } from "./chart-library/chart-spec";
import { defaultMeasureWeights, type WeightedRowResult } from "./weighted-ranking";
import { csvFormats, csvRoles, readWeights, validateMatrixColumnNames } from "../../shared/matrix-import";
import { draftStorageKey } from "./studio/_matrix/matrix-directory";
import { StorageRevisionConflict, withStorageLock } from "./storage-revision";
import { isMatrixEvaluationMeasure, reconcileSensitivity, type MatrixRowPair } from "./studio/_matrix/matrix-chart-selections";

export { isMatrixEvaluationMeasure };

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
  waterfallPair?: MatrixRowPair;
  baselineIndex?: number | null;
  radarRows?: readonly number[];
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
  constructor(message: string) {
    super(message);
    this.name = "MatrixDraftConflict";
  }
}

function readDraftSpec(value: unknown): MetricChartSpec {
  const repaired = value && typeof value === "object" && "rows" in value && Array.isArray(value.rows)
    ? { ...value, rows: value.rows.map(repairSavedGroup) }
    : value;
  const spec = readChartSpec(JSON.stringify(repaired));
  if (!("measures" in spec) || spec.kind === "benchmark-editions") throw new TypeError("草稿不是可编辑的多指标表。");
  return spec;
}

function isIndex(value: unknown, length: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < length;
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

function readChartRows(value: object, length: number): Pick<MatrixAppearance, "waterfallPair" | "baselineIndex" | "radarRows"> {
  const pair = "waterfallPair" in value ? value.waterfallPair : undefined;
  const baseline = "baselineIndex" in value ? value.baselineIndex : undefined;
  const radar = "radarRows" in value ? value.radarRows : undefined;
  if (pair !== undefined && (!Array.isArray(pair) || pair.length !== 2 ||
      !pair.every(item => item === null || isIndex(item, length)) || (pair[0] !== null && pair[0] === pair[1]))) {
    throw new TypeError("瀑布图需要两个不同的模型行，已删除的行应留空。");
  }
  if (baseline !== undefined && baseline !== null && !isIndex(baseline, length)) {
    throw new TypeError("基线对照模型不在当前表中。");
  }
  if (radar !== undefined && (!Array.isArray(radar) || !radar.every(item => isIndex(item, length)) ||
      new Set(radar).size !== radar.length)) {
    throw new TypeError("雷达图选中的模型行无效或重复。");
  }
  return {
    ...(pair === undefined ? {} : { waterfallPair: [pair[0], pair[1]] as const }),
    ...(baseline === undefined ? {} : { baselineIndex: baseline }),
    ...(radar === undefined ? {} : { radarRows: radar }),
  };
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
    ...readChartRows(value, spec.rows.length),
  };
}

function readVersionedMatrixDraft(stored: object): MatrixDraft {
  if (!("version" in stored) || stored.version !== 1 || !("spec" in stored) ||
      !("presetId" in stored) || typeof stored.presetId !== "string" || !stored.presetId.trim()) {
    throw new TypeError("草稿版本或模板 ID 无效。");
  }
  const spec = readDraftSpec(stored.spec);
  const weights = "weights" in stored ? readWeights(stored.weights, spec.measures) : defaultMeasureWeights(spec.measures);
  const sortByWeighted = "sortByWeighted" in stored ? stored.sortByWeighted : false;
  if (typeof sortByWeighted !== "boolean") throw new TypeError("草稿的加权排序选项必须为布尔值。");
  const completeOnly = "completeOnly" in stored ? stored.completeOnly : false;
  if (typeof completeOnly !== "boolean") throw new TypeError("仅完整记录选项必须为布尔值。");
  const appearance = readAppearance("appearance" in stored ? stored.appearance : undefined, spec);
  const presentation = "presentation" in stored ? reconcileSensitivity(readMatrixPresentation(stored.presentation), spec.measures) : undefined;
  const artwork = "artwork" in stored ? readMatrixArtwork(stored.artwork) : undefined;
  return { spec, presetId: stored.presetId, weights, sortByWeighted, completeOnly, appearance,
    ...(presentation ? { presentation } : {}), ...(artwork ? { artwork } : {}) };
}

const matrixFileType = "wildbench-matrix";

export function decodeMatrixDraft(text: string, migrateLegacyDraft: (spec: MetricChartSpec) => MatrixDraft): MatrixDraft {
  const stored = readDocumentJson(text);
  if (stored === null || typeof stored !== "object" || Array.isArray(stored)) throw new TypeError("矩阵文件须为 JSON 对象。");
  if ("type" in stored) {
    if (stored.type !== matrixFileType) throw new TypeError("此文件不是 WildBench 矩阵作品。");
    if (!("presentation" in stored) || !("artwork" in stored) || !("weights" in stored) ||
        !("sortByWeighted" in stored) || !("completeOnly" in stored) || !("appearance" in stored)) {
      throw new TypeError("矩阵作品缺少视图、素材、权重、排序或外观设置。");
    }
  }
  if ("version" in stored || "type" in stored) return readVersionedMatrixDraft(stored);
  return migrateLegacyDraft(readDraftSpec({ ...stored, kind: "matrix" }));
}

export function readMatrixFile(text: string): MatrixDraft {
  return decodeMatrixDraft(text, spec => ({
    spec, presetId: "custom-saved", weights: defaultMeasureWeights(spec.measures),
    sortByWeighted: false, appearance: defaultMatrixAppearance,
  }));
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
    return { draft: decodeMatrixDraft(raw, migrateLegacyDraft), raw, issue: null };
  } catch (issue) {
    return { draft: fallback, raw, issue: issue instanceof Error ? issue.message : String(issue) };
  }
}

export function serializeMatrixDraft(draft: MatrixDraft): string {
  return JSON.stringify({ version: 1, ...draft });
}

interface MatrixWriteSnapshot {
  draft: MatrixDraft;
  raw: string;
}

export function prepareMatrixWrite(draft: MatrixDraft): MatrixWriteSnapshot {
  validateMatrixColumnNames(draft.spec.measures.map((measure) => measure.label), 1);
  readDraftSpec(draft.spec);
  readWeights(draft.weights, draft.spec.measures);
  readAppearance(draft.appearance, draft.spec);
  if (draft.presentation) readMatrixPresentation(draft.presentation);
  if (draft.artwork) readMatrixArtwork(draft.artwork);
  return { draft, raw: serializeMatrixDraft(draft) };
}

export async function writeMatrixSnapshot(snapshot: MatrixWriteSnapshot, draftId: string | null, expectedRaw: string | null): Promise<SavedMatrix> {
  const key = draftStorageKey(draftId);
  const { draft, raw } = snapshot;
  try {
    return await withStorageLock(key, async (current, write) => {
      if (current !== expectedRaw) throw new MatrixDraftConflict("另一个标签页已更新这张表。本次更改未保存，请读取最新草稿后重试。");
      await write(raw);
      return { draft, raw, issue: null };
    });
  } catch (issue) {
    if (issue instanceof StorageRevisionConflict) throw new MatrixDraftConflict(issue.message);
    throw issue;
  }
}

export async function saveSavedMatrix(draft: MatrixDraft, draftId: string | null, expectedRaw: string | null): Promise<SavedMatrix> {
  return writeMatrixSnapshot(prepareMatrixWrite(draft), draftId, expectedRaw);
}

export { parseMatrixCellEdit } from "../../shared/matrix-import";

export function exportMatrixCsv(spec: MetricChartSpec, weights: readonly number[], results: readonly WeightedRowResult[]): string {
  const headers = spec.measures.map((measure, index) => `${measure.label}〔${csvFormats[measure.format]}·${measure.better === "higher" ? "越高越好" : "越低越好"}·${csvRoles[measure.role ?? "score"]}·权重 ${weights[index]}〕`);
  const rows = [
    ["模型", "厂商", ...headers, "加权综合分〔计算结果〕", "已测/计分〔覆盖数〕"],
    ...results.map(({ row, weightedScore, measured, possible }) => [row.name, row.provider,
      ...spec.measures.map((_, index) => String(row.values[index] ?? "")), String(weightedScore ?? ""), `${measured}/${possible}`]),
  ];
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
}
