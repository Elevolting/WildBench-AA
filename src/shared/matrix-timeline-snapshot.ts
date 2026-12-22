import { readDocumentJson } from "./document-json";
import { defaultMatrixAppearance, readMatrixFile, serializeMatrixFile, type MatrixDraft } from "./matrix-document";
import { defaultMatrixPresentation } from "./matrix-presentation";
import { validId } from "./work-library";
import { readChartDocument } from "./charts/chart-document";
import { readChartMeasures, type ChartMeasure, type PlotPoint, type XYChartSpec } from "./charts/chart-spec";

const snapshotType = "wildbench-timeline-snapshot";
export function isTimelineSnapshotEnvelope(value: unknown): boolean {
  return !!value && typeof value === "object" && !Array.isArray(value) && Object.hasOwn(value, "type") &&
    (value as { type: unknown }).type === snapshotType;
}

type TimelineKind = "line" | "step";
type SnapshotIdentity = (dimension: "row" | "column", originalIndex: number) => string;

interface SnapshotCaptureRow {
  rowId: string;
  name: string;
  provider: string;
  series: string;
  firstObservation: number;
  sourceObservation: number | null;
  originalValue: number | null;
}

export interface TimelineSnapshotCapture {
  sourceKind: TimelineKind;
  utcEpochMs: number;
  dateAxis: ChartMeasure;
  rows: SnapshotCaptureRow[];
}

export interface TimelineSnapshotCodec {
  draft: MatrixDraft;
  capture: TimelineSnapshotCapture;
}

function exactFields(raw: unknown, normalized: unknown): boolean {
  if (Object.is(raw, normalized)) return true;
  if (!raw || !normalized || typeof raw !== "object" || typeof normalized !== "object" ||
      Array.isArray(raw) !== Array.isArray(normalized)) return false;
  if (Array.isArray(raw) && Array.isArray(normalized) && raw.length !== normalized.length) return false;
  const input = raw as Record<string, unknown>;
  const known = Object.entries(normalized).filter(([, value]) => value !== undefined);
  return Object.keys(input).length === known.length &&
    known.every(([key, value]) => Object.hasOwn(input, key) && exactFields(input[key], value));
}

function fields(input: unknown, names: readonly string[], label: string): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).length !== names.length ||
      !names.every(key => Object.hasOwn(input, key))) throw new TypeError(label + "字段缺失或含未知字段。");
  return input as Record<string, unknown>;
}

function readStrict(text: string) {
  const input = readDocumentJson(text);
  const levels: Set<string>[] = [];
  for (const match of text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    if (match[0] === "{") levels.push(new Set());
    else if (match[0] === "}") levels.pop();
    else if (match[1]) {
      const key: string = JSON.parse(match[0].slice(0, -match[1].length));
      const current = levels.at(-1);
      if (current?.has(key)) throw new TypeError("时序文档含重复字段。");
      current?.add(key);
    }
  }
  return input;
}

function encode(input: unknown, spaces?: number): string {
  return JSON.stringify(input, (_, value) => {
    if (typeof value === "number" && (!Number.isFinite(value) || Object.is(value, -0))) {
      throw new TypeError("时序快照无法无损保存非有限数或负零。");
    }
    return value;
  }, spaces);
}

export function isTimelineEpochMs(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && Math.abs(value) <= 1e15 && !Object.is(value, -0);
}

function ordinal(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 500;
}

function matrixContents(raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || !("version" in raw) || raw.version !== 1 ||
      !("type" in raw) || raw.type !== "wildbench-matrix") throw new TypeError("时序快照需要完整原值矩阵草案。");
  const draft = readMatrixFile(encode(raw));
  if (!exactFields(raw, readDocumentJson(serializeMatrixFile(draft))) ||
      draft.spec.kind !== "matrix" || draft.spec.measures.length !== 1 || draft.spec.measures[0].format === "date" ||
      draft.weights.some(value => value !== 0) || draft.sortByWeighted || !draft.rowIds || !draft.columnIds ||
      new Set([...draft.rowIds, ...draft.columnIds]).size !== draft.rowIds.length + draft.columnIds.length) {
    throw new TypeError("时序快照需有单一数值原轴、稳定标识及无加权原值，且不得丢失字段。");
  }
  return { draft, rowIds: draft.rowIds };
}

function readCapture(raw: unknown, draft: MatrixDraft, rowIds: string[]): TimelineSnapshotCapture {
  const { sourceKind, utcEpochMs, dateAxis, rows } = fields(raw, ["sourceKind", "utcEpochMs", "dateAxis", "rows"], "时序来源");
  if ((sourceKind !== "line" && sourceKind !== "step") || !isTimelineEpochMs(utcEpochMs)) throw new TypeError("原图类型或 UTC 时刻无效。");
  const [axis] = readChartMeasures(readDocumentJson(encode([dateAxis])), 1);
  if (axis.format !== "date" || axis.scale !== "linear" || !exactFields(dateAxis, axis)) throw new TypeError("原日期轴无法无损保存。");
  if (!Array.isArray(rows) || rows.length !== rowIds.length) throw new TypeError("时序来源须逐行对应。");
  const available = new Map(rowIds.map((rowId, index) => [rowId, draft.spec.rows[index]]));
  const seenOrdinals = new Map<number, string>();
  function belongsTo(id: string, n: number) {
    const prior = seenOrdinals.get(n);
    if (prior !== undefined && prior !== id) throw new TypeError("来源记录序号被重复绑定。");
    seenOrdinals.set(n, id);
  }
  const roster = rows.map(rawRow => {
    const { rowId, name, provider, series, firstObservation, sourceObservation, originalValue } =
      fields(rawRow, ["rowId", "name", "provider", "series", "firstObservation", "sourceObservation", "originalValue"], "系列来源");
    const row = validId(rowId) ? available.get(rowId) : undefined;
    if (!validId(rowId) || !row || name !== row.name || provider !== row.provider || series !== row.group ||
        !ordinal(firstObservation) || (row.sourceObservation ?? null) !== sourceObservation) {
      throw new TypeError("系列须与稳定行标识、原名称和来源记录一一对应。");
    }
    belongsTo(rowId, firstObservation);
    if (sourceObservation === null) {
      if (originalValue !== null) throw new TypeError("未测记录不能填入来源值。");
    } else {
      if (!ordinal(sourceObservation) || sourceObservation < firstObservation || typeof originalValue !== "number" ||
          !Number.isFinite(originalValue) || Math.abs(originalValue) > 1e15 || Object.is(originalValue, -0) ||
          (draft.spec.measures[0].scale === "log" && originalValue < 1e-15)) {
        throw new TypeError("来源序号或原始测量值无效。");
      }
      belongsTo(rowId, sourceObservation);
    }
    available.delete(rowId);
    return { rowId, name: row.name, provider: row.provider, series: row.group, firstObservation,
      sourceObservation, originalValue } as SnapshotCaptureRow;
  });
  if (available.size) throw new TypeError("时序来源与新稿行缺少一一对应。");
  // Deliberate draft reorder never changes the original series roster.
  roster.sort((a, b) => a.firstObservation - b.firstObservation);
  return { sourceKind, utcEpochMs, dateAxis: axis, rows: roster };
}

/** Only this private opt-in reader accepts the new envelope. An historical
 * MatrixFile reader rejects the outer type before it can see the nested draft. */
export function readTimelineSnapshotCodec(text: string): TimelineSnapshotCodec {
  const { type, version, draft: inner, capture } = fields(readStrict(text), ["type", "version", "draft", "capture"], "时序快照");
  if (type !== snapshotType || version !== 1) throw new TypeError("需要完整的时序快照 v1 文件。");
  const { draft, rowIds } = matrixContents(inner);
  return { draft, capture: readCapture(capture, draft, rowIds) };
}

export function serializeTimelineSnapshotCodec(payload: TimelineSnapshotCodec): string {
  encode(payload); // Before the ordinary draft serializer can collapse -0.
  const { draft, capture } = readTimelineSnapshotCodec(encode({ type: snapshotType, version: 1,
    draft: readDocumentJson(serializeMatrixFile(payload.draft)), capture: payload.capture }));
  return encode({ type: snapshotType, version: 1, draft: readDocumentJson(serializeMatrixFile(draft)), capture }, 2);
}

export function timelineSnapshotUtc(capture: Pick<TimelineSnapshotCapture, "utcEpochMs">): string {
  if (!isTimelineEpochMs(capture.utcEpochMs)) throw new TypeError("时序快照的 UTC 时刻无效。");
  return new Date(capture.utcEpochMs).toISOString();
}

function readNativeSource(text: string): XYChartSpec & { kind: TimelineKind } {
  const input = readStrict(text);
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("原图数据格式无效。");
  const { spec, appearance } = readChartDocument(text);
  if ((spec.kind !== "line" && spec.kind !== "step") || spec.x.format !== "date" ||
      spec.y.format === "date" || spec.seriesRole === "metric" || spec.thresholdHistory) {
    throw new TypeError("只有原作者的日期折线或数值阶梯可形成时刻快照。");
  }
  const { libraryAppearance, ...data } = input;
  if (!exactFields(data, spec) || (libraryAppearance !== undefined && !exactFields(libraryAppearance, appearance))) {
    throw new TypeError("原图含此快照无法无损识别的字段，原作者文字和原图未更改。");
  }
  // Preserve the existing stricter policy for ordered/sample-bearing steps.
  if (spec.kind === "step" && spec.points.some(point => point.samples !== undefined || point.order !== undefined)) {
    throw new TypeError("阶梯原记录含样本数或观测顺序，不能安全复制快照。");
  }
  return { ...spec, kind: spec.kind };
}

/** A pure initial snapshot from exact saved source bytes. The persisted
 * codec preserves the capture; WorkStore separately authenticates the initial
 * copy against its live source version in the write transaction. */
export function planTimelineSnapshotCodec(text: string, at: number, identity: SnapshotIdentity): TimelineSnapshotCodec {
  const source = readNativeSource(text);
  if (!isTimelineEpochMs(at) || !source.points.some(p => !Object.is(p.x, -0) && p.x === at)) {
    throw new TypeError("请选择原图实际记录过的 UTC 时刻；不能插值或沿用前值。");
  }
  const series = new Map<string, { point: PlotPoint; firstObservation: number; sourceObservation: number | null; originalValue: number | null }>();
  for (const [index, point] of source.points.entries()) {
    if (point.series.length > 70) throw new TypeError("原系列名称超出矩阵上限，不能截断。");
    const key = JSON.stringify([point.name, point.provider, point.series]);
    let row = series.get(key);
    if (!row) {
      row = { point, firstObservation: index + 1, sourceObservation: null, originalValue: null };
      series.set(key, row);
    }
    if (Object.is(point.x, -0) || point.x !== at) continue;
    if (row.sourceObservation !== null) throw new TypeError("所选时刻的同一完整系列存在重复原记录，不能自动合并。");
    if (point.samples !== undefined || point.order !== undefined || point.breakBefore !== undefined || Object.is(point.y, -0)) {
      const fields = [point.samples !== undefined && "样本数", point.order !== undefined && "观测顺序",
        point.breakBefore !== undefined && "断点标记", Object.is(point.y, -0) && "负零"].filter(Boolean);
      throw new TypeError("所选时刻的原观测含" + fields.join("、") + "，不能无损复制，未创建副本。");
    }
    row.sourceObservation = index + 1;
    row.originalValue = point.y;
  }
  if (series.size > 200) throw new RangeError("原图超过 200 个系列，不能完整复制。");
  const rows = [...series.values()].map(({ point, firstObservation, sourceObservation, originalValue }) => ({
    rowId: identity("row", firstObservation - 1), name: point.name, provider: point.provider, series: point.series,
    firstObservation, sourceObservation, originalValue,
  }));
  const { title, description, source: attribution, referenceUrl } = source;
  const draft: MatrixDraft = {
    presetId: "custom-saved", rowIds: rows.map(row => row.rowId), columnIds: [identity("column", 0)],
    weights: [0], sortByWeighted: false, completeOnly: false, appearance: defaultMatrixAppearance,
    artwork: { logos: [], entries: [] },
    presentation: { ...defaultMatrixPresentation("table"), showAverage: false, footerMode: "show", showObservationMetadata: true },
    spec: { kind: "matrix", title, description, source: attribution, referenceUrl, measures: [{ ...source.y }],
      rows: rows.map(row => ({ name: row.name, provider: row.provider, group: row.series, values: [row.originalValue],
        ...(row.sourceObservation === null ? {} : { sourceObservation: row.sourceObservation }) })) },
  };
  const capture = { sourceKind: source.kind, utcEpochMs: at, dateAxis: source.x, rows };
  return readTimelineSnapshotCodec(serializeTimelineSnapshotCodec({ draft, capture }));
}
