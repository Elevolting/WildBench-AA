import { privateDerivedHandoffWorkVersion, readPrivateDerivedHandoffBinding, type PrivateDerivedHandoffBinding } from "./private-derived-handoff-binding";
import {readGainOrigin,type GainOrigin} from "./participant-gain-origin";
import { readFixedOrigin,type FixedOrigin } from "./participant-fixed-origin";
import { readMatrixUnitLabels } from "./matrix-column-unit";
import { readMatrixCellDisplay, type CellDisplay } from "./matrix-cell-appearance";
import { readPublicMeasurements, type PublicMeasurement } from "./matrix-public-sources";
import { readMatrixIntervalTransfer, requireIntervalProjection, type MatrixIntervalTransfer } from "./matrix-interval-transfer";
import { readDocumentJson, sameDocumentValue } from "./document-json";
import { readBoxMatrixTransfer, type BoxMatrixTransfer } from "./charts/box-matrix-transfer";
import { readModelArtwork as readMatrixArtwork, type ModelArtwork as MatrixArtwork } from "./model-artwork";
import { defaultMatrixPresentation, readMatrixPresentation, type MatrixPresentation } from "./matrix-presentation";
import { readChartSpec, type ChartMeasure, type MetricChartSpec } from "./charts/chart-spec";
import { defaultMeasureWeights, readWeights, validateMatrixColumnNames } from "./matrix-import";
import { isMatrixEvaluationMeasure, reconcileSensitivity, type MatrixRowPair } from "./matrix-chart-selections";

export { isMatrixEvaluationMeasure };
export type ColorPaletteMode = "provider" | "distinct" | "protagonist" | "protagonist-brand" | "duo";

function repairSavedGroup(row: unknown): unknown {
  if (!row || typeof row !== "object") return row;
  if ("group" in row && row.group !== null && (typeof row.group !== "string" || row.group.trim())) return row;
  const provider = "provider" in row && typeof row.provider === "string" ? row.provider.trim() : "";
  return { ...row, group: provider || "未分组" };
}

export interface MatrixDraft {
  /** Opt-in v5 local fixed-side source map. Never inferred from names or an old draft. */
  fixedSideOrigin?:FixedOrigin;
  gainOrigin?:GainOrigin;
  /** Destination-local private handoff; the original v5/v6 origins remain immutable archival references. */
  privateHandoff?:PrivateDerivedHandoffBinding;
  rowIds?: string[];
  columnIds?: string[];
  publicMeasurements?: PublicMeasurement[];
  boxTransfer?: BoxMatrixTransfer;
  /** A protected Studio view; the ordinary decoder never enables this. */
  intervalTransfer?: MatrixIntervalTransfer;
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
  cellDisplay?: CellDisplay[];
  columnUnitLabels?: Record<string,string>;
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
    ...("cellDisplay" in value && value.cellDisplay !== undefined && { cellDisplay: readMatrixCellDisplay(value.cellDisplay) }),
    ...("columnUnitLabels" in value && value.columnUnitLabels !== undefined && { columnUnitLabels: readMatrixUnitLabels(value.columnUnitLabels) }),
  };
}

function readVersionedMatrixDraft(stored: object): MatrixDraft {
  if (!("version" in stored) || (stored.version !== 1 && stored.version !== 2) || !("spec" in stored) ||
      !("presetId" in stored) || typeof stored.presetId !== "string" || !stored.presetId.trim()) {
    throw new TypeError("草稿版本或模板 ID 无效。");
  }
  return readMatrixDraftFields({ ...stored, spec: stored.spec, presetId: stored.presetId }, stored.version);
}

/** Legacy citation keys identify a row/cell, not a tested combination. Never reattribute them. */
function checkedMatrixSources(raw:unknown, spec:MetricChartSpec, rowIds?:string[], columnIds?:string[]) {
  const entries = readPublicMeasurements(raw,rowIds,columnIds);
  const boundRows = new Set(rowIds?.filter((_,i) => spec.rows[i]?.participant !== undefined));
  if (entries.some(entry => boundRows.has(entry.rowId))) throw new TypeError("旧矩阵公开出处没有参评配置签名；不能借给这一行。");
  return entries;
}

function readMatrixDraftFields(stored: object & { spec: unknown; presetId: string }, version: 1 | 2 | 3 | 4): MatrixDraft {
  const spec = readDraftSpec(stored.spec);
  if ((version === 3 || version === 4) && spec.rows.some(r => r.participant !== undefined)) {
    throw new TypeError("受保护的区间或箱线来源不支持额外参评配置。");
  }
  const weights = "weights" in stored ? readWeights(stored.weights, spec.measures) : defaultMeasureWeights(spec.measures);
  const sortByWeighted = "sortByWeighted" in stored ? stored.sortByWeighted : false;
  if (typeof sortByWeighted !== "boolean") throw new TypeError("草稿的加权排序选项必须为布尔值。");
  const completeOnly = "completeOnly" in stored ? stored.completeOnly : false;
  if (typeof completeOnly !== "boolean") throw new TypeError("仅完整记录选项必须为布尔值。");
  const appearance = readAppearance("appearance" in stored ? stored.appearance : undefined, spec);
  const presentation = "presentation" in stored ? reconcileSensitivity(readMatrixPresentation(stored.presentation), spec.measures) : undefined;
  const artwork = "artwork" in stored ? readMatrixArtwork(stored.artwork) : undefined;
  function ids(value: unknown, count: number): string[] {
    if (!Array.isArray(value) || value.length !== count || new Set(value).size !== count ||
        value.some(id => typeof id !== "string" || !/^[a-z0-9_-]{1,128}$/i.test(id))) throw new TypeError("矩阵行列标识无效。");
    return value;
  }
  const rowIds = "rowIds" in stored ? ids(stored.rowIds, spec.rows.length) : undefined;
  const columnIds = "columnIds" in stored ? ids(stored.columnIds, spec.measures.length) : undefined;
  validateCellDisplayReferences(appearance.cellDisplay, rowIds, columnIds);
  validateUnitLabelReferences(appearance.columnUnitLabels, columnIds);
  // A legacy file must never opt into public disclosure via unknown metadata.
  if ((version === 2) !== ("publicMeasurements" in stored)) throw new TypeError("矩阵公开出处与文件版本不符。");
  return { spec, ...(rowIds && { rowIds }), ...(columnIds && { columnIds }),
    ...("publicMeasurements" in stored ? { publicMeasurements: checkedMatrixSources(stored.publicMeasurements, spec, rowIds, columnIds) } : {}),
    presetId: stored.presetId, weights, sortByWeighted, completeOnly, appearance,
    ...(presentation ? { presentation } : {}), ...(artwork ? { artwork } : {}) };
}

const matrixFileType = "wildbench-matrix";
const boxDraftVersion = 4;

function protectedBoxDraft(fields: object & { spec: unknown; presetId: string }, input: unknown): MatrixDraft {
  if ("publicMeasurements" in fields) throw new TypeError("箱线五数副本不能同时包含公开出处。");
  const draft = readMatrixDraftFields(fields, boxDraftVersion);
  if (!draft.rowIds || !draft.columnIds) throw new TypeError("箱线五数副本缺少稳定行列标识。");
  const boxTransfer = readBoxMatrixTransfer(input, draft.spec, draft.columnIds, draft.rowIds);
  try {
    requireIntervalProjection(fields, draft, "");
  } catch (issue) {
    throw new TypeError("箱线五数副本含有不能无损保留的字段。", { cause: issue });
  }
  const protectedColumns = new Set(Object.values(boxTransfer.columnIds));
  if (draft.columnIds.some((id, index) => protectedColumns.has(id) && draft.weights[index] !== 0)) {
    throw new TypeError("箱线五数是原始统计，不应用于加权评分。");
  }
  return { ...draft, boxTransfer };
}

export function assertBoxTransferUnchanged(before: unknown, after: unknown): void {
  if (!sameDocumentValue(before, after)) {
    throw new MatrixDraftConflict("箱线来源定义只能在新副本中建立，不能覆盖、移除或改写现有作品的定义。请另建作品。");
  }
}

export function assertBoxMatrixWriteUnchanged(before: string, after: string): void {
  function source(document: string) {
    const raw = readDocumentJson(document);
    return raw && typeof raw === "object" && !Array.isArray(raw) && raw.version === boxDraftVersion
      ? raw.boxTransfer : undefined;
  }
  assertBoxTransferUnchanged(source(before), source(after));
}

function readMatrixFileHeader(stored: object): void {
  if ("type" in stored) {
    if (stored.type !== matrixFileType) throw new TypeError("此文件不是 WildBench 矩阵作品。");
    if (!("presentation" in stored) || !("artwork" in stored) || !("weights" in stored) ||
        !("sortByWeighted" in stored) || !("completeOnly" in stored) || !("appearance" in stored)) {
      throw new TypeError("矩阵作品缺少视图、素材、权重、排序或外观设置。");
    }
  }
}

export function decodeMatrixDraft(text: string, migrateLegacyDraft: (spec: MetricChartSpec) => MatrixDraft): MatrixDraft {
  const stored = readDocumentJson(text);
  if (stored === null || typeof stored !== "object" || Array.isArray(stored)) throw new TypeError("矩阵文件须为 JSON 对象。");
  if ("intervalTransfer" in stored || ("version" in stored && stored.version === 3)) {
    throw new TypeError("当前入口不支持区间矩阵草案，原文件未更改。");
  }
  readMatrixFileHeader(stored);
  if ("privateHandoff" in stored || stored.version===privateDerivedHandoffWorkVersion) {
    rejectProtectedMatrixDuplicateFields(text,"私有交接矩阵");
    const allowed=new Set(["type","version","privateHandoff","fixedSideOrigin","gainOrigin","rowIds","columnIds","presetId","spec","weights","sortByWeighted","completeOnly","appearance","presentation","artwork"]);
    if(stored.version!==privateDerivedHandoffWorkVersion || !("privateHandoff" in stored) ||
      ("fixedSideOrigin" in stored)===("gainOrigin" in stored) || Object.keys(stored).some(k=>!allowed.has(k))) throw new TypeError("私有交接正文不能夹带其他来源或未知字段。");
    const {privateHandoff,version:_version,...original}=stored;
    void _version;
    const binding=readPrivateDerivedHandoffBinding(privateHandoff);
    const current=decodeMatrixDraft(JSON.stringify({...original,version:"gainOrigin" in original?6:5}),migrateLegacyDraft);
    return {...current,privateHandoff:binding};
  }
  if(("fixedSideOrigin" in stored)!==("version" in stored&&stored.version===5))throw new TypeError("固定侧来源须使用明确的 v5 矩阵。");
  if(("gainOrigin" in stored)!==("version" in stored&&stored.version===6))throw new TypeError("独立增益来源须用明确的 v6 矩阵。");
  if("version" in stored&&stored.version===6){
    rejectProtectedMatrixDuplicateFields(text,"实测增益矩阵");
    if(!("spec" in stored)||typeof stored.presetId!=="string"||!("gainOrigin" in stored)||"publicMeasurements" in stored||"boxTransfer" in stored)throw new TypeError("增益作品不能混入其他来源协议。");
    const draft=readMatrixDraftFields({...stored,spec:stored.spec,presetId:stored.presetId},1);
    if(draft.spec.kind!=="matrix"||!draft.rowIds||!draft.columnIds)throw new TypeError("增益副本需要普通矩阵和稳定行列。");
    return {...draft,gainOrigin:readGainOrigin(stored.gainOrigin)};
  }
  if("version" in stored&&stored.version===5){
    rejectProtectedMatrixDuplicateFields(text,"固定侧矩阵");
    if(!("spec" in stored)||typeof stored.presetId!=="string"||!("fixedSideOrigin" in stored)||"publicMeasurements" in stored||"boxTransfer" in stored)throw new TypeError("固定侧矩阵不接受其他来源协议。");
    const draft=readMatrixDraftFields({...stored,spec:stored.spec,presetId:stored.presetId},1);
    if(draft.spec.kind!=="matrix"||!draft.rowIds||!draft.columnIds)throw new TypeError("固定侧副本需保持普通矩阵和稳定行列标识。");
    return {...draft,fixedSideOrigin:readFixedOrigin(stored.fixedSideOrigin)};
  }
  if (("boxTransfer" in stored) !== ("version" in stored && stored.version === boxDraftVersion)) {
    throw new TypeError("箱线来源与矩阵作品版本不符，原作品未更改。");
  }
  if ("version" in stored && stored.version === boxDraftVersion && "boxTransfer" in stored) {
    rejectProtectedMatrixDuplicateFields(text, "箱线矩阵");
    const { version: _version, type: _type, boxTransfer, ...fields } = stored;
    void _version;
    void _type;
    if (!("spec" in fields) || typeof fields.presetId !== "string" || !fields.presetId.trim()) {
      throw new TypeError("箱线五数副本缺少矩阵内容或模板 ID。");
    }
    return protectedBoxDraft({ ...fields, spec: fields.spec, presetId: fields.presetId }, boxTransfer);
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

// New stable-ID display fields have a fixed field order on disk and in a
// live JSON download. Keep legacy JSON order unchanged when neither exists.
function orderedUnitAndCellDisplay(draft: MatrixDraft): MatrixDraft {
  if (!("cellDisplay" in draft.appearance) && !("columnUnitLabels" in draft.appearance)) return draft;
  const { cellDisplay, columnUnitLabels, ...appearance } = draft.appearance;
  return { ...draft, appearance: {
    ...appearance,
    ...(cellDisplay?.length ? {cellDisplay}:{}),
    ...(columnUnitLabels && Object.keys(columnUnitLabels).length ? {columnUnitLabels}:{}),
  } };
}

function boxDraftOnWire({ boxTransfer, ...fields }: MatrixDraft) {
  return { version: boxDraftVersion, ...protectedBoxDraft(fields, boxTransfer) };
}

function requireOrdinaryMatrixDraft(draft: MatrixDraft): void {
  if(draft.privateHandoff){
    if(Boolean(draft.fixedSideOrigin)===Boolean(draft.gainOrigin))throw new TypeError("私有交接作品须保留唯一原来源定义。");
    readPrivateDerivedHandoffBinding(draft.privateHandoff);
  }
  if (draft.intervalTransfer !== undefined) throw new TypeError("受保护区间草案须使用专用 v3 保存或导出，不生成普通矩阵。");
  if(draft.gainOrigin){if(draft.fixedSideOrigin||draft.intervalTransfer||draft.boxTransfer||draft.publicMeasurements||draft.spec.kind!=="matrix"||!draft.rowIds||!draft.columnIds)throw new TypeError("增益记录来源必须独立。");readGainOrigin(draft.gainOrigin);}
  if(draft.fixedSideOrigin){if(draft.boxTransfer||draft.publicMeasurements||draft.spec.kind!=="matrix"||!draft.rowIds||!draft.columnIds)throw new TypeError("固定侧来源须独立保存。");readFixedOrigin(draft.fixedSideOrigin);}
}

export function serializeMatrixFile(draft: MatrixDraft): string {
  requireOrdinaryMatrixDraft(draft);
  if (draft.boxTransfer !== undefined) {
    const protectedDraft = boxDraftOnWire(draft);
    return JSON.stringify({ type: matrixFileType, ...protectedDraft,
      presentation: protectedDraft.presentation ?? defaultMatrixPresentation("table"),
      artwork: protectedDraft.artwork ?? { logos: [], entries: [] },
    }, null, 2);
  }
  return JSON.stringify({ type: matrixFileType, version: draft.privateHandoff ? privateDerivedHandoffWorkVersion : draft.gainOrigin ? 6 : draft.fixedSideOrigin ? 5 : draft.publicMeasurements ? 2 : 1, ...orderedUnitAndCellDisplay(draft), completeOnly: draft.completeOnly ?? false }, null, 2);
}

export function serializeMatrixDraft(draft: MatrixDraft): string {
  requireOrdinaryMatrixDraft(draft);
  if (draft.boxTransfer !== undefined) return JSON.stringify(boxDraftOnWire(draft));
  return JSON.stringify({ version: draft.privateHandoff ? privateDerivedHandoffWorkVersion : draft.gainOrigin ? 6 : draft.fixedSideOrigin ? 5 : draft.publicMeasurements ? 2 : 1, ...orderedUnitAndCellDisplay(draft) });
}

// Explicitly separate the protected payload from MatrixDraft so the ordinary
// Studio import, history and work-library normalizer cannot opt into it.
export interface IntervalMatrixCodec {
  draft: MatrixDraft;
  intervalTransfer: MatrixIntervalTransfer;
}

const intervalDraftFields = new Set(["presetId", "spec", "rowIds", "columnIds", "weights",
  "sortByWeighted", "completeOnly", "appearance", "presentation", "artwork"]);

function checkIntervalDraftKeys(value: object): void {
  if ("publicMeasurements" in value) throw new TypeError("区间矩阵不能同时携带公开出处。");
  if (Object.keys(value).some(key => !intervalDraftFields.has(key))) throw new TypeError("区间草案含未知字段。");
}

function protectInterval(fields: object & { spec: unknown; presetId: string }, input: unknown): IntervalMatrixCodec {
  const draft = readMatrixDraftFields(fields, 3);
  requireIntervalProjection(fields, draft, "");
  if (draft.weights.some(weight => weight !== 0) || draft.sortByWeighted) {
    throw new TypeError("区间矩阵须保留原值，不生成加权评分。");
  }
  const intervalTransfer = readMatrixIntervalTransfer(input, draft.spec, draft.rowIds, draft.columnIds);
  return { draft, intervalTransfer };
}

function rejectProtectedMatrixDuplicateFields(text: string, label = "区间草案"): void {
  const levels: Set<string>[] = [];
  for (const match of text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    if (match[0] === "{") levels.push(new Set());
    else if (match[0] === "}") levels.pop();
    else if (match[1]) {
      const key: string = JSON.parse(match[0].slice(0, -match[1].length));
      const fields = levels.at(-1);
      if (fields?.has(key)) throw new TypeError(label + "含有重复字段。");
      fields?.add(key);
    }
  }
}

export function readIntervalMatrixCodec(text: string): IntervalMatrixCodec {
  const stored = readDocumentJson(text);
  rejectProtectedMatrixDuplicateFields(text);
  if (!stored || typeof stored !== "object" || Array.isArray(stored) ||
      stored.version !== 3 || !Object.hasOwn(stored, "intervalTransfer")) {
    throw new TypeError("需要完整的区间矩阵 v3 草案。");
  }
  readMatrixFileHeader(stored);
  const { version: _version, type: _type, intervalTransfer, ...body } = stored;
  void _version;
  void _type;
  checkIntervalDraftKeys(body);
  if (!("spec" in body) || typeof body.presetId !== "string" || !body.presetId.trim() ||
      !["rowIds", "columnIds", "weights", "sortByWeighted", "completeOnly", "appearance"].every(key => Object.hasOwn(body, key))) {
    throw new TypeError("区间草案缺少矩阵内容、行列标识或设置。");
  }
  return protectInterval({ ...body, spec: body.spec, presetId: body.presetId }, intervalTransfer);
}

/** Opt-in wire format only. Neither ordinary import nor saves accept the result. */
export function serializeIntervalMatrixCodec(payload: IntervalMatrixCodec, fullFile = false): string {
  checkIntervalDraftKeys(payload.draft);
  const { draft, intervalTransfer } = protectInterval(payload.draft, payload.intervalTransfer);
  if (fullFile && (!draft.artwork || !draft.presentation)) throw new TypeError("完整区间作品缺少视图或素材设置。");
  return JSON.stringify({ ...(fullFile ? { type: matrixFileType } : {}), version: 3,
    ...draft, intervalTransfer }, null, fullFile ? 2 : undefined);
}

export interface MatrixWriteSnapshot {
  draft: MatrixDraft;
  raw: string;
}

function validateCellDisplayReferences(cells: readonly CellDisplay[] | undefined, rows?: readonly string[], columns?: readonly string[]) {
  if (!cells?.length) return;
  const r = new Set(rows), c = new Set(columns);
  if (cells.some(cell => !r.has(cell.row) || !c.has(cell.column))) throw new TypeError("格外观引用了不在当前作品中的行列。");
}

function validateUnitLabelReferences(labels: Record<string,string> | undefined, columns?: readonly string[]) {
  if (labels && Object.keys(labels).some(key => !columns?.includes(key))) throw new TypeError("展示单位注记引用了不存在的指标列。");
}

export function prepareMatrixWrite(draft: MatrixDraft): MatrixWriteSnapshot {
  validateMatrixColumnNames(draft.spec.measures.map((measure) => measure.label), 1);
  readDraftSpec(draft.spec);
  readWeights(draft.weights, draft.spec.measures);
  readAppearance(draft.appearance, draft.spec);
  validateCellDisplayReferences(draft.appearance.cellDisplay, draft.rowIds, draft.columnIds);
  validateUnitLabelReferences(draft.appearance.columnUnitLabels, draft.columnIds);
  if (draft.presentation) readMatrixPresentation(draft.presentation);
  if (draft.artwork) readMatrixArtwork(draft.artwork);
  if (draft.publicMeasurements) checkedMatrixSources(draft.publicMeasurements, draft.spec, draft.rowIds, draft.columnIds);
  return { draft, raw: serializeMatrixDraft(draft) };
}
