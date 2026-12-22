import { readDocumentJson, sameDocumentValue } from "../document-json";
import { prepareMatrixWrite, readMatrixFile, serializeMatrixFile, type MatrixDraft } from "../matrix-document";
import { normalizeDocument } from "../work-items";
import { validId } from "../work-library";
import { defaultChartAppearance, type ChartDocument } from "./chart-document";
import { readChartSpec, type PlotPoint, type XYChartSpec } from "./chart-spec";
import { editableChartCopy } from "./editable-chart-copy";

const format = "wildbench-protected-relationship";
type XY = Omit<XYChartSpec, "kind" | "quarterAggregation" | "thresholdHistory" | "calibrationObservations" | "seriesRole"> &
  { kind: "scatter" | "frontier"; seriesRole?: "model" };
type CleanPoint = Pick<PlotPoint, "name" | "provider" | "series" | "x" | "y">;
type DocumentHash = (bytes: Uint8Array) => string;
type SourceHead = { library: string; id: string; version: number; raw: string };
type BoundHead = Omit<SourceHead, "raw"> & { rawSha256: string };

export interface CleanRelationshipHistory {
  gallery: SourceHead;
  matrixV1: SourceHead & { version: 1; operationId: string };
  activeMatrix: SourceHead & { trashed: boolean };
  /** Original ordinary Gallery confirmation: null means complete default selection. */
  creationSelection: readonly number[] | null;
}

type CompoundSelection = { x: string; y: string; rows: readonly string[] };
type Binding = { targetPointId: string; sourceRowId: string; originalObservation: number };
export interface ProtectedRelationshipDocument {
  type: typeof format;
  version: 1;
  document: { spec: Omit<XY, "points"> & { points: { targetPointId: string; value: CleanPoint }[] } };
  privateOrigin: {
    matrix: BoundHead;
    originalGallery: BoundHead;
    matrixCreation: { rawSha256: string; operationId: string; version: 1 };
    sourceColumns: { x: string; y: string };
    points: Binding[];
  };
}

function fields(input: unknown, required: readonly string[], label: string, optional: readonly string[] = []): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) || !required.every(key => Object.hasOwn(input, key)) ||
      Object.keys(input).some(key => !required.includes(key) && !optional.includes(key))) throw new TypeError(label + "缺少字段或含未知字段。");
  return input as Record<string, unknown>;
}
function stable(input: unknown): string {
  if (!validId(input)) throw new TypeError("原关系图的来源身份或坐标列无效。");
  return input;
}
function hex(input: unknown): string {
  if (typeof input !== "string" || !/^[a-f0-9]{64}$/.test(input)) throw new TypeError("必须核对原文件的精确 UTF-8 摘要。");
  return input;
}
function digest(text: string, hash: DocumentHash): string {
  const bytes = new TextEncoder().encode(text);
  if (new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes) !== text) {
    throw new TypeError("正文不能按原 UTF-8 字节无损保存。");
  }
  return hex(hash(bytes));
}
function count(input: unknown, label: string): unknown[] {
  if (!Array.isArray(input) || !input.length || input.length > 200 || Object.keys(input).length !== input.length ||
      Array.from(input, (_, i) => i).some(i => !Object.hasOwn(input, i))) throw new TypeError(label + "须含 1 至 200 条有效原坐标。");
  return input;
}
function json(input: unknown, spacing?: number) {
  return JSON.stringify(input, (_, value: unknown) => {
    if (typeof value === "number" && (!Number.isFinite(value) || Object.is(value, -0))) throw new TypeError("原坐标不能无损保存非有限值或负零。");
    return value;
  }, spacing);
}
function strictJson(text: string): unknown {
  const value = readDocumentJson(text);
  const levels: Set<string>[] = [];
  for (const token of text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    if (token[0] === "{") levels.push(new Set());
    else if (token[0] === "}") levels.pop();
    else if (token[1]) {
      const key: string = JSON.parse(token[0].slice(0, -token[1].length));
      const matching = levels.at(-1);
      if (matching?.has(key)) throw new TypeError("原关系文件含有重复字段。");
      matching?.add(key);
    }
  }
  json(value); // Protect the sign of a zero before any legacy reader can stringify it.
  return value;
}

function parseNative(raw: unknown): XY {
  const parsed = readChartSpec(json(raw));
  if ((parsed.kind !== "scatter" && parsed.kind !== "frontier") || parsed.seriesRole === "metric" ||
      parsed.x.format === "date" || parsed.y.format === "date" || !sameDocumentValue<unknown>(raw, parsed)) {
    throw new TypeError("无法按原散点或帕累托图保留原轴、作者或字段。");
  }
  if (parsed.points.some(point => point.samples !== undefined || point.order !== undefined || point.series.length > 70)) {
    throw new TypeError("本反向通道仅接受干净原图；样本数、观测顺序或长系列不能以裸矩阵还原。");
  }
  return { ...parsed, kind: parsed.kind, seriesRole: parsed.seriesRole };
}

function bound(raw: unknown): BoundHead {
  const data = fields(raw, ["library", "id", "version", "rawSha256"], "原作品身份");
  if (typeof data.version !== "number" || !Number.isSafeInteger(data.version) || data.version < 1) throw new TypeError("需核对明确的原保存版本。");
  return { library: stable(data.library), id: stable(data.id), version: data.version, rawSha256: hex(data.rawSha256) };
}
function withHash(item: SourceHead, hash: DocumentHash): BoundHead {
  return bound({ library: item.library, id: item.id, version: item.version, rawSha256: digest(item.raw, hash) });
}

function normalize(raw: unknown): { protectedDocument: ProtectedRelationshipDocument; visual: ChartDocument & { spec: XY } } {
  const wire = fields(raw, ["type", "version", "document", "privateOrigin"], "受保护原生坐标图");
  if (wire.type !== format || wire.version !== 1) throw new TypeError("需要单独的受保护原生坐标图 v1。");
  const payload = fields(wire.document, ["spec"], "原生坐标正文");
  const { points, ...header } = fields(payload.spec, ["kind", "title", "description", "source", "referenceUrl", "x", "y", "points"],
    "原始坐标图", ["seriesRole"]);
  const tagged = count(points, "目标坐标").map(point => {
    const record = fields(point, ["targetPointId", "value"], "目标坐标");
    return { targetPointId: stable(record.targetPointId), value: fields(record.value, ["name", "provider", "series", "x", "y"], "目标原坐标") };
  });
  const targets = new Set(tagged.map(row => row.targetPointId));
  if (targets.size !== tagged.length) throw new TypeError("目标点不能重复使用稳定身份。");
  const origins = fields(wire.privateOrigin, ["matrix", "originalGallery", "matrixCreation", "sourceColumns", "points"], "坐标私有来源");
  const matrix = bound(origins.matrix), originalGallery = bound(origins.originalGallery);
  const creation = fields(origins.matrixCreation, ["rawSha256", "operationId", "version"], "矩阵初建凭据");
  const operationId = stable(creation.operationId), initialRawSha256 = hex(creation.rawSha256);
  if (matrix.version === 1 && matrix.rawSha256 !== initialRawSha256) throw new TypeError("同一矩阵 v1 的原字节必须一致。");
  if (matrix.library !== originalGallery.library || matrix.id === originalGallery.id ||
      creation.version !== 1 || !/^chart-matrix-[a-f0-9]{64}$/.test(operationId) ||
      matrix.id !== "work-" + operationId.slice("chart-matrix-".length)) {
    throw new TypeError("初始坐标矩阵和原图不具有可核对的同库关系。");
  }
  const columns = fields(origins.sourceColumns, ["x", "y"], "原 X/Y 身份");
  const sourceColumns = { x: stable(columns.x), y: stable(columns.y) };
  if (sourceColumns.x === sourceColumns.y) throw new TypeError("原 X/Y 必须是两列独立身份。");
  const sources = new Set([sourceColumns.x, sourceColumns.y]), seen = new Set<number>(), remaining = new Set(targets);
  const bindings = count(origins.points, "原坐标绑定").map(input => {
    const row = fields(input, ["targetPointId", "sourceRowId", "originalObservation"], "原坐标绑定");
    const targetPointId = stable(row.targetPointId), sourceRowId = stable(row.sourceRowId), observation = row.originalObservation;
    if (!remaining.delete(targetPointId) || sources.has(sourceRowId) || typeof observation !== "number" ||
        !Number.isSafeInteger(observation) || observation < 1 || observation > 200 || seen.has(observation)) {
      throw new TypeError("每个目标必须保留独立的矩阵行和原观测号。");
    }
    sources.add(sourceRowId); seen.add(observation);
    return { targetPointId, sourceRowId, originalObservation: observation };
  });
  if (remaining.size || [...targets].some(target => sources.has(target))) throw new TypeError("坐标来源缺失或与目标身份混用。");
  const byTarget = new Map(bindings.map(row => [row.targetPointId, row]));
  const canonical = tagged.map(row => byTarget.get(row.targetPointId)!);
  if (canonical.some((row, i) => i > 0 && row.originalObservation <= canonical[i - 1].originalObservation)) {
    throw new TypeError("不得改变原坐标的记录顺序。");
  }
  const spec = parseNative({ ...header, points: tagged.map(row => row.value) });
  const { points: visualPoints, ...visualHeader } = spec;
  return {
    protectedDocument: { type: format, version: 1,
      document: { spec: { ...visualHeader, points: tagged.map(({ targetPointId }, i) => {
        const { name, provider, series, x, y } = visualPoints[i];
        return { targetPointId, value: { name, provider, series, x, y } };
      }) } },
      privateOrigin: { matrix, originalGallery, matrixCreation: { rawSha256: initialRawSha256, operationId, version: 1 },
        sourceColumns, points: canonical } },
    visual: { spec, appearance: defaultChartAppearance },
  };
}

export function readProtectedRelationshipDocument(raw: string): ProtectedRelationshipDocument {
  return normalize(strictJson(raw)).protectedDocument;
}
export function serializeProtectedRelationshipDocument(document: ProtectedRelationshipDocument): string {
  return json(normalize(document).protectedDocument, 2);
}
export function projectPublicRelationshipDocument(document: ProtectedRelationshipDocument) {
  return normalize(document).visual;
}

/** Rebuild the historical ordinary lane under its exact current zero-weight
 * protocol. Source and v1 operation are trusted persisted records obtained
 * independently, never claims recovered from a plain matrix's labels. */
function restoreInitial(history: CleanRelationshipHistory, hash: DocumentHash) {
  const { gallery, matrixV1, activeMatrix, creationSelection } = history;
  const original = parseNative(strictJson(gallery.raw));
  count(original.points, "干净坐标源图");
  if (gallery.library !== matrixV1.library || gallery.library !== activeMatrix.library ||
      matrixV1.id !== activeMatrix.id || gallery.id === matrixV1.id || matrixV1.version !== 1 || activeMatrix.trashed !== false) {
    throw new TypeError("须有同库原图历史、精确初建回执和活动原值矩阵。");
  }
  if (activeMatrix.version === 1 && activeMatrix.raw !== matrixV1.raw) throw new TypeError("同一矩阵 v1 的原字节必须一致。");
  const chosen = creationSelection === null ? undefined : count(creationSelection, "当初原始框选");
  if (chosen && chosen.some((i, j) => typeof i !== "number" || !Number.isSafeInteger(i) ||
      Object.is(i, -0) || i < 0 || i >= original.points.length || (j > 0 && i <= Number(chosen[j - 1])))) {
    throw new TypeError("不能证明当初原始框选与原观测顺序一致。");
  }
  const initialRows = chosen as readonly number[] | undefined;
  const axes = digest(json(["gallery-matrix-axes-v1", gallery.library, gallery.id, gallery.version, creationSelection]), hash);
  const { draft, sourceIndices } = editableChartCopy(original, initialRows, (axis, i) => axis + "-" + axes + "-" + (i + 1));
  const canonical = normalizeDocument("matrix", normalizeDocument("matrix", prepareMatrixWrite(draft).raw));
  const key = digest(json(["gallery-copy-matrix-v1", gallery.library, gallery.id, gallery.version, canonical]), hash);
  if (matrixV1.id !== "work-" + key || matrixV1.operationId !== "chart-matrix-" + key || matrixV1.raw !== canonical) {
    throw new TypeError("无法复算零权重活动矩阵的真实初建正文及操作，不从旧裸矩阵猜测。");
  }
  const current = readMatrixFile(activeMatrix.raw);
  if (!sameDocumentValue(strictJson(activeMatrix.raw), readDocumentJson(serializeMatrixFile(current)))) {
    throw new TypeError("当前矩阵有未识别或不能无损保留的字段。");
  }
  const initial = readMatrixFile(canonical);
  const split = ({ spec: { measures, rows, ...spec }, rowIds, columnIds, ...matrix }: MatrixDraft) =>
    ({ spec, matrix, measures, rows, rowIds: rowIds ?? [], columnIds: columnIds ?? [] });
  const prior = split(initial), live = split(current);
  if (!sameDocumentValue(prior.spec, live.spec) || !sameDocumentValue(prior.matrix, live.matrix) || live.rowIds.length !== prior.rowIds.length ||
      live.columnIds.length !== 2 || current.weights.some(weight => !Object.is(weight, 0)) || current.sortByWeighted) {
    throw new TypeError("不能丢弃当前的作者、外观、评分、筛选或其他非坐标属性。");
  }
  const recordById = new Map(live.rowIds.map((rowId, i) => [rowId, live.rows[i]]));
  const roleAt = (i: number) => live.columnIds.indexOf(prior.columnIds[i]);
  const [x, y] = [roleAt(0), roleAt(1)];
  if (x < 0 || y < 0 || !sameDocumentValue([live.measures[x], live.measures[y]], prior.measures)) {
    throw new TypeError("原 X/Y 定义或稳定列已变化，禁止猜轴或换算。");
  }
  const identity = ({ values, ...row }: MatrixDraft["spec"]["rows"][number]) => { void values; return row; };
  if (prior.rows.some((row, i) => {
    const other = recordById.get(prior.rowIds[i]);
    return !other || !sameDocumentValue(identity(row), identity(other));
  })) throw new TypeError("有原坐标行缺失、重绑或被改写，不能从同名猜测。");
  return { original, sourceIndices, rows: prior.rowIds, columns: prior.columnIds, recordById, x, y };
}

export function planProtectedRelationshipDocument(history: CleanRelationshipHistory, selection: CompoundSelection,
  hash: DocumentHash): ProtectedRelationshipDocument {
  const { original, sourceIndices, rows, columns, recordById, x, y } = restoreInitial(history, hash);
  if (selection.x !== columns[0] || selection.y !== columns[1]) throw new TypeError("必须明确核对原 X/Y，不能交换或择一复制。");
  const wanted = new Set(count(selection.rows, "所选原坐标").map(stable));
  if (wanted.size !== selection.rows.length || [...wanted].some(row => !recordById.has(row))) {
    throw new TypeError("请明确选择不重复的稳定原坐标行。");
  }
  const matrix = withHash(history.activeMatrix, hash), originalGallery = withHash(history.gallery, hash);
  const picked = rows.filter(id => wanted.has(id));
  const key = digest(json([format, matrix.library, matrix.id, matrix.version, matrix.rawSha256,
    originalGallery.id, originalGallery.version, originalGallery.rawSha256, selection.x, selection.y, picked]), hash);
  const { points: originalPoints, ...header } = original;
  const originalByRow = new Map(rows.map((row, i) => [row, sourceIndices[i]]));
  const bindings = picked.map(sourceRowId => {
    const originalObservation = originalByRow.get(sourceRowId)! + 1;
    return { targetPointId: "xy-point-" + key + "-" + originalObservation, sourceRowId, originalObservation };
  });
  return normalize({ type: format, version: 1, document: { spec: { ...header, points: bindings.map(row => {
    const values = recordById.get(row.sourceRowId)!.values;
    if (values[x] === null || values[y] === null) throw new TypeError("所选原坐标有缺测 X/Y，须明确取消该行；不会补零或静默漏掉。");
    const { name, provider, series } = originalPoints[row.originalObservation - 1];
    return { targetPointId: row.targetPointId, value: { name, provider, series, x: values[x], y: values[y] } };
  }) } }, privateOrigin: {
    matrix, originalGallery,
    matrixCreation: { rawSha256: digest(history.matrixV1.raw, hash), version: 1, operationId: history.matrixV1.operationId },
    sourceColumns: { x: selection.x, y: selection.y }, points: bindings,
  } }).protectedDocument;
}

/** A private envelope alone cannot authenticate its claimed origin. */
export function verifyNewProtectedRelationshipDocument(offered: ProtectedRelationshipDocument,
  independentlyLoaded: CleanRelationshipHistory, hash: DocumentHash) {
  const proposed = normalize(offered).protectedDocument;
  const { sourceColumns, points } = proposed.privateOrigin;
  const expected = planProtectedRelationshipDocument(independentlyLoaded,
    { ...sourceColumns, rows: points.map(point => point.sourceRowId) }, hash);
  if (serializeProtectedRelationshipDocument(proposed) !== serializeProtectedRelationshipDocument(expected)) {
    throw new TypeError("现活动源的坐标、左右定义、字节或稳定来源与初建提议不同。");
  }
}
