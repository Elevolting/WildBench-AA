import { readDocumentJson, sameDocumentValue } from "../document-json";
import { defaultMatrixAppearance, readMatrixFile, serializeMatrixFile, type MatrixDraft } from "../matrix-document";
import { defaultMatrixPresentation } from "../matrix-presentation";
import { validId } from "../work-library";
import { readChartSpec, type ChartMeasure, type MetricChartSpec, type MetricRow } from "./chart-spec";

const format = "wildbench-protected-paired-matrix";
type Identity = (dimension: "row" | "column", index: number) => string;
type WorkOrigin = { library: string; id: string; version: number };
type Side = { columnId: string; measure: ChartMeasure };
type SourceHeader = Pick<MetricChartSpec, "title" | "description" | "source" | "referenceUrl">;
type SourceRow = { rowId: string; sourceIndex: number; identity: Omit<MetricRow, "values"> };

export interface ProtectedPairedMatrix {
  draft: MatrixDraft;
  privateOrigin: {
    source: WorkOrigin;
    header: SourceHeader;
    sides: { left: Side; right: Side };
    rows: SourceRow[];
  };
}

function strictRecord(input: unknown, fields: readonly string[], label: string): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).length !== fields.length || fields.some(field => !Object.hasOwn(input, field))) {
    throw new TypeError(label + "缺少必需字段或含有未知字段。");
  }
  return input as Record<string, unknown>;
}

function strictJson(text: string) {
  const data = readDocumentJson(text);
  function checkSignedZero(value: unknown) {
    if (Object.is(value, -0)) throw new TypeError("配对原值含负零，当前 JSON 不能无损保存。");
    if (value && typeof value === "object") for (const child of Object.values(value)) checkSignedZero(child);
  }
  checkSignedZero(data);
  const objects: Set<string>[] = [];
  for (const match of text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    if (match[0] === "{") objects.push(new Set());
    else if (match[0] === "}") objects.pop();
    else if (match[1]) {
      const field = JSON.parse(match[0].slice(0, -match[1].length));
      const current = objects.at(-1);
      if (current?.has(field)) throw new TypeError("配对作品含有重复字段。");
      current?.add(field);
    }
  }
  return data;
}

function originOf(input: unknown): WorkOrigin {
  const { library, id, version } = strictRecord(input, ["library", "id", "version"], "配对来源");
  if (!validId(library) || !validId(id) || typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) {
    throw new TypeError("须核对配对的来源库、作品及版本。");
  }
  return { library, id, version };
}

function requirePaired(spec: MetricChartSpec) {
  const [left, right] = spec.measures;
  if (spec.kind !== "paired" || spec.measures.length !== 2 ||
      !left.unit || left.unit !== right.unit || !left.comparisonGroup || left.comparisonGroup !== right.comparisonGroup ||
      left.componentOf !== right.componentOf || left.format === "date" || left.format !== right.format ||
      left.role !== right.role || left.scale !== "linear" || right.scale !== "linear" ||
      left.better !== right.better || left.reversed !== right.reversed) {
    throw new TypeError("配对复制须声明同一比较口径和实际单位，两端数值格式、线性尺度、用途及轴向须一致。");
  }
  if (spec.rows.some(row => row.values.some(value => Object.is(value, -0)))) {
    throw new TypeError("配对原值含负零，当前 JSON 不能无损保存。");
  }
}

function headerOf({ title, description, source, referenceUrl }: MetricChartSpec): SourceHeader {
  return { title, description, source, referenceUrl };
}

function identityOf(row: MetricRow) {
  const { values, ...identity } = row;
  void values;
  return identity;
}

function normalize(draft: MatrixDraft, value: unknown): ProtectedPairedMatrix {
  requirePaired(draft.spec);
  const { rowIds, columnIds } = draft;
  if (!rowIds || !columnIds || rowIds.length !== draft.spec.rows.length || columnIds.length !== 2 ||
      ![...rowIds, ...columnIds].every(validId) || new Set([...rowIds, ...columnIds]).size !== rowIds.length + 2 ||
      draft.weights.length !== 2 || draft.weights.some(weight => !Object.is(weight, 0)) || draft.completeOnly !== false ||
      draft.sortByWeighted || !draft.presentation || draft.presentation.viewMode !== "table" || draft.presentation.showAverage !== false ||
      draft.publicMeasurements !== undefined || draft.intervalTransfer !== undefined || draft.boxTransfer !== undefined) {
    throw new TypeError("配对草案须保留稳定行列，仅编辑两端原数，不支持综合分或其他私有出处。");
  }
  const opened = readMatrixFile(serializeMatrixFile(draft));
  if (!sameDocumentValue(opened, draft)) throw new TypeError("配对矩阵冷读未保留全部字段。");

  const raw = strictRecord(value, ["source", "header", "sides", "rows"], "配对绑定");
  const source = originOf(raw.source), header = headerOf(opened.spec);
  if (!sameDocumentValue(raw.header, header)) throw new TypeError("不能改写已绑定的配对作者说明和出处。");
  const sides = strictRecord(raw.sides, ["left", "right"], "配对左右列");
  function side(role: "left" | "right"): Side {
    const { columnId, measure } = strictRecord(sides[role], ["columnId", "measure"], "配对端点");
    const index = typeof columnId === "string" ? columnIds!.indexOf(columnId) : -1;
    if (!validId(columnId) || index < 0 || !sameDocumentValue(measure, opened.spec.measures[index])) {
      throw new TypeError("配对原左右列或指标定义已变化，不能用列名或位置猜测。");
    }
    // Do not alias editable measure state to the protected definition.
    return { columnId, measure: { ...opened.spec.measures[index] } };
  }
  const left = side("left"), right = side("right");
  if (left.columnId === right.columnId) throw new TypeError("配对左右端不能是同一列。");
  if (!Array.isArray(raw.rows) || raw.rows.length !== rowIds.length ||
      Object.keys(raw.rows).length !== raw.rows.length) throw new TypeError("配对来源行和目标行须完整对应。");
  const remaining = new Map(rowIds.map((rowId, i) => [rowId, identityOf(opened.spec.rows[i])]));
  let previous = -1;
  const rows = Array.from(raw.rows, entry => {
    const { rowId, sourceIndex, identity } = strictRecord(entry, ["rowId", "sourceIndex", "identity"], "配对来源行");
    const expected = typeof rowId === "string" ? remaining.get(rowId) : undefined;
    if (!validId(rowId) || !expected || typeof sourceIndex !== "number" || !Number.isInteger(sourceIndex) ||
        sourceIndex <= previous || sourceIndex >= 200 || !sameDocumentValue(identity, expected)) {
      throw new TypeError("配对原行身份或原记录顺序已变化。");
    }
    previous = sourceIndex;
    remaining.delete(rowId);
    return { rowId, sourceIndex, identity: expected };
  });
  if (remaining.size) throw new TypeError("配对来源行和目标行须完整对应。");
  return { draft: opened, privateOrigin: { source, header, sides: { left, right }, rows } };
}

/** Source is the exact saved Gallery document, not a permissively parsed view.
 * Until appearance mapping exists, only a bare chart document qualifies.
 */
export function planProtectedPairedMatrix(text: string, source: WorkOrigin, selection: readonly number[], identity: Identity) {
  const raw = strictJson(text), spec = readChartSpec(text);
  if (spec.kind !== "paired" || !sameDocumentValue<unknown>(raw, spec)) {
    throw new TypeError("原图含未知字段或尚不能保真的外观，不创建配对副本。");
  }
  requirePaired(spec);
  if (!Array.isArray(selection) || !selection.length || new Set(selection).size !== selection.length ||
      Array.from(selection).some(index => !Number.isInteger(index) || !spec.rows[index] || spec.rows[index].hidden)) {
    throw new TypeError("请选择不重复的可见配对来源行。");
  }
  const picked = new Set(selection);
  const sourceIndices = spec.rows.map((_, index) => index).filter(index => picked.has(index));
  const rowIds = sourceIndices.map(index => identity("row", index));
  const columnIds = [identity("column", 0), identity("column", 1)];
  const draft: MatrixDraft = {
    spec: { ...spec, rows: sourceIndices.map(index => spec.rows[index]) }, rowIds, columnIds, presetId: "custom-saved",
    weights: [0, 0], sortByWeighted: false, completeOnly: false, appearance: defaultMatrixAppearance,
    presentation: { ...defaultMatrixPresentation("table"), showAverage: false }, artwork: { logos: [], entries: [] },
  };
  return normalize(draft, { source: originOf(source), header: headerOf(spec),
    sides: { left: { columnId: columnIds[0], measure: spec.measures[0] }, right: { columnId: columnIds[1], measure: spec.measures[1] } },
    rows: sourceIndices.map((sourceIndex, i) => ({ rowId: rowIds[i], sourceIndex, identity: identityOf(spec.rows[sourceIndex]) })),
  });
}

/** Separate wire. Putting the binding directly on a legacy Matrix v1 drops it on cold read. */
export function serializeProtectedPairedMatrix(payload: ProtectedPairedMatrix): string {
  const { draft, privateOrigin } = normalize(payload.draft, payload.privateOrigin);
  return JSON.stringify({ type: format, version: 1, matrix: readDocumentJson(serializeMatrixFile(draft)), privateOrigin }, null, 2);
}

export function readProtectedPairedMatrix(text: string): ProtectedPairedMatrix {
  const raw = strictRecord(strictJson(text), ["type", "version", "matrix", "privateOrigin"], "受保护配对草案");
  if (raw.type !== format || raw.version !== 1) throw new TypeError("需要受保护配对矩阵 v1。");
  const draft = readMatrixFile(JSON.stringify(raw.matrix));
  if (!sameDocumentValue(raw.matrix, readDocumentJson(serializeMatrixFile(draft)))) {
    throw new TypeError("内层矩阵含未知字段或未明确保存的设置。");
  }
  return normalize(draft, raw.privateOrigin);
}

/** The standalone envelope is not authority for its own origin.
 * Compare against an acknowledged before-image whenever edits are accepted.
 */
export function assertProtectedPairedMatrixOriginUnchanged(before: ProtectedPairedMatrix, after: ProtectedPairedMatrix) {
  const a = normalize(before.draft, before.privateOrigin), b = normalize(after.draft, after.privateOrigin);
  if (!sameDocumentValue(a.privateOrigin, b.privateOrigin)) throw new TypeError("不能重绑原左右端或来源行。");
}

/** Pure round trip only. A persisted native target must keep provenance
 * alongside the public chart; there is no enabled Gallery writer for it.
 */
export function projectProtectedPairedToGallery(payload: ProtectedPairedMatrix, matrix: WorkOrigin, selection: {
  left: string; right: string; rows: readonly string[];
}) {
  const { draft, privateOrigin } = normalize(payload.draft, payload.privateOrigin);
  const origin = originOf(matrix);
  if (origin.library !== privateOrigin.source.library || origin.id === privateOrigin.source.id ||
      selection.left !== privateOrigin.sides.left.columnId || selection.right !== privateOrigin.sides.right.columnId) {
    throw new TypeError("请从同一工作库核对原左右端；交换、替换或只选一端均不复制。");
  }
  if (!Array.isArray(selection.rows) || !selection.rows.length || new Set(selection.rows).size !== selection.rows.length ||
      Array.from(selection.rows).some(id => !draft.rowIds!.includes(id))) {
    throw new TypeError("请明确选择不重复的稳定配对来源行。");
  }
  const picked = new Set(selection.rows);
  const at = [draft.columnIds!.indexOf(selection.left), draft.columnIds!.indexOf(selection.right)];
  const rows = draft.spec.rows.flatMap((row, i) => picked.has(draft.rowIds![i]) ? [{
    rowId: draft.rowIds![i], value: { ...row, values: at.map(index => row.values[index]) },
  }] : []);
  const spec: MetricChartSpec = { ...draft.spec, measures: at.map(index => draft.spec.measures[index]), rows: rows.map(row => row.value) };
  const projection = readChartSpec(JSON.stringify(spec));
  if (projection.kind !== "paired" || !sameDocumentValue(spec, projection)) throw new TypeError("目标配对不能保留全部原值。");
  const originalIndex = new Map(privateOrigin.rows.map(row => [row.rowId, row.sourceIndex]));
  return { spec: projection, provenance: { matrix: origin, originalGallery: privateOrigin.source,
    sourceColumns: { left: selection.left, right: selection.right },
    rows: rows.map(({ rowId }) => ({ rowId, originalIndex: originalIndex.get(rowId)! })),
  } };
}
