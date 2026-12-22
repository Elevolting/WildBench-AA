import { readDocumentJson, sameDocumentValue } from "../document-json";
import { defaultMatrixAppearance, readMatrixFile, serializeMatrixFile, type MatrixDraft } from "../matrix-document";
import { requireIntervalProjection } from "../matrix-interval-transfer";
import { defaultMatrixPresentation, readMatrixPresentation } from "../matrix-presentation";
import { validId } from "../work-library";
import { makeRankCorrelationMatrixCopy, projectRankCorrelationMatrixToGallery, verifyNewRankCorrelationMatrixCopySync,
  type RankCorrelationSourceHead } from "./rank-correlation-matrix-copy";
import { makeTernaryMatrixCopy, projectTernaryMatrixToGallery, verifyNewTernaryMatrixCopySync } from "./ternary-matrix-copy";

const workType = "wildbench-raw-metric-matrix-work";
type Mode = "rank-correlation" | "ternary";

type OriginRow = { rowId: string; sourceIndex: number; initialValues: (number | null)[] };

export interface RawMetricMatrixWorkDocument {
  type: typeof workType;
  version: 1;
  kind: Mode;
  source: Omit<RankCorrelationSourceHead, "raw"> & { rawSha256: string; authorValuesEdited: boolean };
  columnIds: string[]; // Ordered original positions, not today's table layout.
  rows: OriginRow[];   // Original selection order for rank or original point order for ternary.
  draft: MatrixDraft;
}

export function isRawMetricMatrixWorkEnvelope(input: unknown): boolean {
  return !!input && typeof input === "object" && Object.hasOwn(input, "type") && "type" in input && input.type === workType;
}

function fields(input: unknown, keys: readonly string[], what: string): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) || !keys.every(k => Object.hasOwn(input, k)) ||
      Object.keys(input).some(k => !keys.includes(k))) throw new TypeError(what + "缺少必要字段或含未知字段。");
  return input as Record<string, unknown>;
}

function list(input: unknown, low: number, high: number, message: string): unknown[] {
  if (!Array.isArray(input) || input.length < low || input.length > high || Object.keys(input).length !== input.length ||
      Array.from(input, (_, i) => i).some(i => !Object.hasOwn(input, i))) throw new TypeError(message);
  return input;
}

function stable(input: unknown): string {
  if (!validId(input)) throw new TypeError("工作库、来源或原始行列标识无效。");
  return input;
}

function originalValue(value: unknown, kind: Mode): number | null {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || Object.is(value, -0) || Math.abs(value) > 1e15 ||
      (kind === "ternary" && value < 0)) throw new TypeError("原值须为合法数值或缺测；三元组成不能为负。");
  return value;
}

function json(input: unknown, indent?: number): string {
  return JSON.stringify(input, (_, n: unknown) => {
    if (typeof n === "number" && (!Number.isFinite(n) || Object.is(n, -0))) throw new TypeError("原值不得丢失负零或非有限数。");
    return n;
  }, indent);
}

function parseStrict(text: string) {
  const input = readDocumentJson(text);
  const seen: Set<string>[] = [];
  for (const token of text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    if (token[0] === "{") seen.push(new Set());
    else if (token[0] === "}") seen.pop();
    else if (token[1]) {
      const canonical: string = JSON.parse(token[0].slice(0, -token[1].length));
      const object = seen.at(-1);
      if (object?.has(canonical)) throw new TypeError("私有原值作品含重复字段。");
      object?.add(canonical);
    }
  }
  return input;
}

const standardPresentation = readMatrixPresentation({ ...defaultMatrixPresentation("table"), showAverage: false, footerMode: "show" });

function organized(draft: MatrixDraft, rows: readonly OriginRow[], originalColumns: string[], kind: Mode): MatrixDraft {
  const { rowIds, columnIds, spec } = draft;
  if (spec.kind !== kind || !rowIds || !columnIds || rowIds.length !== rows.length || columnIds.length !== originalColumns.length ||
      ![...rowIds, ...columnIds].every(validId) || new Set([...rowIds, ...columnIds]).size !== rowIds.length + columnIds.length ||
      spec.rows.some(row => row.hidden === true) || spec.selection !== undefined ||
      spec.weights !== undefined || draft.sortByWeighted || draft.completeOnly || draft.weights.some(weight => weight !== 0) ||
      draft.presetId !== "custom-saved" || !sameDocumentValue(draft.appearance, defaultMatrixAppearance) ||
      !sameDocumentValue(draft.presentation, standardPresentation) || draft.artwork?.logos.length || draft.artwork?.entries.length) {
    throw new TypeError("不能替换已选原值身份、隐藏或筛掉记录，也不能用综合分或其他外观代替原图。");
  }
  const col = originalColumns.map(id => columnIds.indexOf(id));
  if (col.includes(-1)) throw new TypeError("原始列角色已丢失或换绑。");
  const rowById = new Map(rowIds.map((id, index) => [id, spec.rows[index]]));
  return { ...draft, rowIds: rows.map(row => row.rowId), columnIds: originalColumns, weights: col.map(i => draft.weights[i]),
    spec: { ...spec, measures: col.map(i => spec.measures[i]), rows: rows.map(({ rowId }) => {
      const row = rowById.get(rowId);
      if (!row) throw new TypeError("原始观测已丢失或换绑。");
      return { ...row, values: col.map(i => originalValue(row.values[i], kind)) };
    }) },
  };
}

function normalize(input: unknown): RawMetricMatrixWorkDocument {
  const { type, version, kind, source: claimed, columnIds: columns, rows: bindings, draft: nested } = fields(input,
    ["type", "version", "kind", "source", "columnIds", "rows", "draft"], "私有原值矩阵");
  if (type !== workType || version !== 1 || (kind !== "rank-correlation" && kind !== "ternary")) {
    throw new TypeError("需要明确的秩相关或三元构成私有原值矩阵 v1。");
  }
  const { library, id, version: sourceVersion, rawSha256, authorValuesEdited } = fields(claimed,
    ["library", "id", "version", "rawSha256", "authorValuesEdited"], "原作品证明");
  if (typeof sourceVersion !== "number" || !Number.isSafeInteger(sourceVersion) || sourceVersion < 1 ||
      typeof rawSha256 !== "string" || !/^[a-f0-9]{64}$/.test(rawSha256) || typeof authorValuesEdited !== "boolean") {
    throw new TypeError("原作品版本、原字节摘要或作者原状态无效。");
  }
  const source = { library: stable(library), id: stable(id), version: sourceVersion, rawSha256, authorValuesEdited };
  const originalColumns = list(columns, kind === "ternary" ? 3 : 2, kind === "ternary" ? 3 : 8, "原始列角色数量无效。").map(stable);
  const indices = new Set<number>(), identities = new Set(originalColumns);
  if (identities.size !== originalColumns.length) throw new TypeError("原始列角色不能重复。");
  const rows: OriginRow[] = list(bindings, 1, 200, "需要完整原始观测绑定。").map(value => {
    const { sourceIndex, rowId: unknownId, initialValues } = fields(value, ["sourceIndex", "rowId", "initialValues"], "原观测绑定");
    const rowId = stable(unknownId);
    if (typeof sourceIndex !== "number" || !Number.isSafeInteger(sourceIndex) || Object.is(sourceIndex, -0) ||
        sourceIndex < 0 || sourceIndex >= 200 || indices.has(sourceIndex) || identities.has(rowId)) {
      throw new TypeError("同名记录必须保留唯一的原观测位置和稳定身份。");
    }
    indices.add(sourceIndex); identities.add(rowId);
    const raw = list(initialValues, originalColumns.length, originalColumns.length, "原观测基线缺少原值列。").map(n => originalValue(n, kind));
    return { sourceIndex, rowId, initialValues: raw };
  });
  if (!nested || typeof nested !== "object" || Array.isArray(nested) || !("type" in nested) || nested.type !== "wildbench-matrix" ||
      !("version" in nested) || nested.version !== 1) throw new TypeError("私有原值外壳只接受完整的 Matrix v1。");
  const before = readMatrixFile(json(nested));
  const normalized = readDocumentJson(serializeMatrixFile(before));
  requireIntervalProjection(nested, normalized, "原值矩阵");
  requireIntervalProjection(normalized, nested, "原值矩阵");
  const draft = organized(before, rows, originalColumns, kind);
  const edited = authorValuesEdited || rows.some((row, i) => !sameDocumentValue(row.initialValues, draft.spec.rows[i].values));
  if ((draft.spec.valuesEdited === true) !== edited) throw new TypeError("已编辑提示与私有原值基线不符。");
  if (kind === "ternary") projectTernaryMatrixToGallery(draft);
  else projectRankCorrelationMatrixToGallery(draft);
  return { type: workType, version: 1, kind, source, columnIds: originalColumns, rows, draft };
}

/** The ordinary reader rejects the outer format instead of discarding its proof. */
export function readRawMetricMatrixWorkDocument(text: string): RawMetricMatrixWorkDocument {
  return normalize(parseStrict(text));
}

export function writeRawMetricMatrixWorkDocument(document: RawMetricMatrixWorkDocument): string {
  json(document);
  const wire = normalize({ ...document, draft: readDocumentJson(serializeMatrixFile(document.draft)) });
  return json({ ...wire, draft: readDocumentJson(serializeMatrixFile(wire.draft)) }, 2);
}

type BaseSource = Omit<RawMetricMatrixWorkDocument["source"], "authorValuesEdited">;
function fromPlan(kind: Mode, source: BaseSource, rows: { sourceIndex: number; rowId: string }[],
  columnIds: string[], draft: MatrixDraft): RawMetricMatrixWorkDocument {
  const doc: RawMetricMatrixWorkDocument = { type: workType, version: 1, kind,
    source: { ...source, authorValuesEdited: draft.spec.valuesEdited === true }, columnIds,
    rows: rows.map((row, i) => ({ ...row, initialValues: [...draft.spec.rows[i].values] })), draft };
  return readRawMetricMatrixWorkDocument(writeRawMetricMatrixWorkDocument(doc));
}

export async function makeRawMetricMatrixWorkDocument(kind: Mode, head: RankCorrelationSourceHead,
  originalIndices: readonly number[]): Promise<RawMetricMatrixWorkDocument> {
  if (kind === "rank-correlation") {
    const { draft, source: { selectedIndices: _selected, ...source }, rowBindings, columnBindings } =
      await makeRankCorrelationMatrixCopy(head, originalIndices);
    void _selected;
    return fromPlan(kind, source, rowBindings, columnBindings.map(col => col.columnId), draft);
  }
  if (kind !== "ternary") throw new TypeError("不是已支持的原值图型。");
  const { draft, source: { originalIndices: _selected, ...source }, originalRows, originalColumns } =
    await makeTernaryMatrixCopy(head, originalIndices);
  void _selected;
  return fromPlan(kind, source, originalRows, originalColumns, draft);
}

/** The caller must provide the real same-library active source inside its write
 * transaction. This validates original byte identity and the entire initial cohort. */
export function verifyNewRawMetricMatrixWorkSync(document: RawMetricMatrixWorkDocument, head: RankCorrelationSourceHead,
  hash: (bytes: Uint8Array) => string): void {
  const exact = readRawMetricMatrixWorkDocument(writeRawMetricMatrixWorkDocument(document));
  const { source: { authorValuesEdited, ...source }, rows, draft, columnIds } = exact;
  if (authorValuesEdited !== (draft.spec.valuesEdited === true) ||
      rows.some((row, i) => !sameDocumentValue(row.initialValues, draft.spec.rows[i].values))) {
    throw new TypeError("新建原值必须与确认过的原文件逐格一致，不能先改再冒充来源。");
  }
  const roster = rows.map(({ rowId, sourceIndex }) => ({ rowId, sourceIndex }));
  const originalIndices = roster.map(row => row.sourceIndex);
  if (exact.kind === "rank-correlation") {
    return verifyNewRankCorrelationMatrixCopySync({ draft, source: { ...source, selectedIndices: originalIndices },
      rowBindings: roster, columnBindings: columnIds.map((columnId, sourceIndex) => ({ columnId, sourceIndex })) }, head, hash);
  }
  const [a, b, c] = columnIds;
  return verifyNewTernaryMatrixCopySync({ draft, source: { ...source, originalIndices }, originalRows: roster,
    originalColumns: [a, b, c] }, head, hash);
}

function nonValueState(document: RawMetricMatrixWorkDocument) {
  const { draft, ...origin } = document;
  const { valuesEdited: _currentBadge, rows, ...spec } = draft.spec;
  void _currentBadge;
  return { ...origin, draft: { ...draft, spec: { ...spec, rows: rows.map(({ values: _values, ...row }) => { void _values; return row; }) } } };
}

/** Only measured cells may change. Domain validation and edited reporting
 * already run in the reader, independently of a caller's history or UI. */
export function assertRawMetricMatrixWorkUnchanged(before: RawMetricMatrixWorkDocument, after: RawMetricMatrixWorkDocument): void {
  const previous = readRawMetricMatrixWorkDocument(writeRawMetricMatrixWorkDocument(before));
  const next = readRawMetricMatrixWorkDocument(writeRawMetricMatrixWorkDocument(after));
  if (!sameDocumentValue(nonValueState(previous), nonValueState(next))) {
    throw new TypeError("不能更改原图、原始行列绑定、标识、作者或私有原值基线。");
  }
}

export interface RawMetricMatrixCellEdit { rowId: string; columnId: string; value: number | null }

export function editRawMetricMatrixWork(text: string, edits: readonly RawMetricMatrixCellEdit[]): string {
  const base = readRawMetricMatrixWorkDocument(text);
  const { draft, kind } = base;
  const rowSlots = new Map(base.rows.map((row, i) => [row.rowId, i]));
  const colSlots = new Map(base.columnIds.map((id, i) => [id, i]));
  const replacements = new Map<number, Map<number, number | null>>();
  for (const input of edits) {
    const edit = fields(input, ["rowId", "columnId", "value"], "原值编辑");
    const row = rowSlots.get(stable(edit.rowId)), col = colSlots.get(stable(edit.columnId));
    if (row === undefined || col === undefined) throw new TypeError("只能按稳定标识修改已有原值。");
    const cells = replacements.get(row) ?? new Map<number, number | null>();
    if (cells.has(col)) throw new TypeError("一次编辑不得重复修改同一格。");
    cells.set(col, originalValue(edit.value, kind)); replacements.set(row, cells);
  }
  const rows = draft.spec.rows.map((row, index) => {
    const cells = replacements.get(index);
    return cells ? { ...row, values: row.values.map((n, i) => cells.has(i) ? cells.get(i)! : n) } : row;
  });
  const changed = base.source.authorValuesEdited || rows.some((row, i) => !sameDocumentValue(row.values, base.rows[i].initialValues));
  const { valuesEdited: _old, ...header } = draft.spec;
  void _old;
  const next: RawMetricMatrixWorkDocument = { ...base, draft: { ...draft, spec: { ...header, rows, ...(changed && { valuesEdited: true as const }) } } };
  return writeRawMetricMatrixWorkDocument(next);
}

/** Pure restore preparation only. The caller must supply its own authoritative
 * historical snapshot and CAS the active revision; a local file is not proof. */
export function restoreRawMetricMatrixWork(activeText: string, historicalText: string): string {
  const active = readRawMetricMatrixWorkDocument(activeText), history = readRawMetricMatrixWorkDocument(historicalText);
  assertRawMetricMatrixWorkUnchanged(active, history);
  return writeRawMetricMatrixWorkDocument(history);
}

export function projectPublicRawMetricMatrixWork(document: RawMetricMatrixWorkDocument) {
  const privateDoc = readRawMetricMatrixWorkDocument(writeRawMetricMatrixWorkDocument(document));
  return privateDoc.kind === "ternary"
    ? projectTernaryMatrixToGallery(privateDoc.draft)
    : projectRankCorrelationMatrixToGallery(privateDoc.draft);
}
