import { readDocumentJson, sameDocumentValue } from "../document-json";
import { validId } from "../work-library";
import { readChartDocument, serializeChartDocument, type ChartAppearance } from "./chart-document";
import type { BenchmarkEditionsChartSpec, MetricRow } from "./chart-spec";

export const benchmarkEditionMatrixType = "wildbench-benchmark-edition-matrix-work";
export const benchmarkEditionMatrixBytes = 1024 * 1024;
const sourceByteLimit = 4 * benchmarkEditionMatrixBytes;
const digestPattern = /^[a-f0-9]{64}$/;

type Cell = number | null;
type Source = { library: string; id: string; version: number; rawSha256: string };
type Capture = Source & { rowCount: number; metricCount: number; authorValuesEdited: boolean };
type RowBinding = { rowId: string; rowOrdinal: number; captured: Cell[] };
type ColumnBinding = { columnId: string; editionOrdinal: 1 | 2 };
type PairBinding = { metricOrdinal: number; columns: [ColumnBinding, ColumnBinding] };
export type NativeBenchmarkEditions = { spec: BenchmarkEditionsChartSpec; appearance: ChartAppearance };

export interface BenchmarkEditionMatrixSelection {
  editionOrdinals: readonly [1, 2];
  metricOrdinals: readonly number[];
  rowOrdinals: readonly number[];
}

export interface BenchmarkEditionMatrixWork {
  type: typeof benchmarkEditionMatrixType;
  version: 1;
  source: Capture;
  editionOrdinals: readonly [1, 2];
  pairs: PairBinding[];
  rows: RowBinding[];
  native: NativeBenchmarkEditions;
}

function object(input: unknown, label: string): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError(label + "须为对象。");
  return input as Record<string, unknown>;
}

function fields(input: unknown, keys: readonly string[], label: string) {
  const data = object(input, label);
  if (Object.keys(data).length !== keys.length || keys.some(key => !Object.hasOwn(data, key))) {
    throw new TypeError(label + "缺少必要字段或含未知字段。");
  }
  return data;
}

function list(input: unknown, low: number, high: number, label: string): unknown[] {
  if (!Array.isArray(input) || input.length < low || input.length > high || Object.keys(input).length !== input.length ||
      Array.from(input, (_, i) => i).some(i => !Object.hasOwn(input, i))) throw new TypeError(label + "不完整或超出范围。");
  return input;
}

function exactJson(input: unknown, indent?: number): string {
  return JSON.stringify(input, (_, value: unknown) => {
    if (typeof value === "number" && (!Number.isFinite(value) || Object.is(value, -0))) {
      throw new TypeError("评测版本原数不能无损保留负零或非有限数。");
    }
    return value;
  }, indent);
}

function parse(text: string, limit: number) {
  if (new TextEncoder().encode(text).length > limit) throw new RangeError("评测版本资料超过完整保存上限，不截取。");
  const data = readDocumentJson(text);
  const stack: Set<string>[] = [];
  for (const token of text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    if (token[0] === "{") stack.push(new Set());
    else if (token[0] === "}") stack.pop();
    else if (token[1]) {
      const key: string = JSON.parse(token[0].slice(0, -token[1].length)), scope = stack.at(-1);
      if (scope?.has(key)) throw new TypeError("评测版本资料含重复字段。");
      scope?.add(key);
    }
  }
  return data;
}

export function benchmarkEditionSourceUtf8(text: string): Uint8Array {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > sourceByteLimit || new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes) !== text) {
    throw new TypeError("原评测版本资料不能逐字核对 UTF-8 或超过完整上限。");
  }
  return bytes;
}

function readNative(specInput: unknown, appearanceInput?: unknown): NativeBenchmarkEditions {
  const raw = object(specInput, "原版本并排图");
  if (Object.hasOwn(raw, "libraryAppearance")) throw new TypeError("原图或保护外壳的外观字段重复。");
  const document = readChartDocument(exactJson(appearanceInput === undefined ? raw : { ...raw, libraryAppearance: appearanceInput }));
  const { spec, appearance } = document;
  if (spec.kind !== "benchmark-editions" || !sameDocumentValue<unknown>(raw, spec)) {
    throw new TypeError("需要原生两版并排图；无法无损保留原定义、分母记录、行列或作者文字时不复制。");
  }
  const globalAppearance = ["theme", "paletteMode", "labelPosition"];
  if ((appearanceInput !== undefined && !sameDocumentValue(appearanceInput, appearance)) ||
      Object.keys(appearance).some(key => !globalAppearance.includes(key))) {
    throw new TypeError("当前只复制可确切保留的全图皮肤与配色；不尝试换绑原行样式。");
  }
  return { spec, appearance };
}

/** This strict reader is for a lossy-boundary decision, not a replacement for historical native chart import. */
export function readBenchmarkEditionMatrixSource(text: string): NativeBenchmarkEditions {
  benchmarkEditionSourceUtf8(text);
  const { libraryAppearance, ...spec } = object(parse(text, sourceByteLimit), "原版本并排图");
  return readNative(spec, libraryAppearance);
}

function editionOrdinals(input: unknown): readonly [1, 2] {
  const ordinals = list(input, 2, 2, "原定两版");
  if (ordinals[0] !== 1 || ordinals[1] !== 2) throw new TypeError("须明确保留原定左、右两版；不能交换、合并或仅复制一版。");
  return [1, 2] as const;
}

function ordinal(input: unknown, maximum: number, label: string): number {
  if (typeof input !== "number" || !Number.isSafeInteger(input) || input < 1 || input > maximum) {
    throw new TypeError(label + "须为原有序号。");
  }
  return input;
}

function chosen(input: unknown, maximum: number, label: string): number[] {
  const ordinals = list(input, 1, maximum, label).map(item => ordinal(item, maximum, label));
  if (new Set(ordinals).size !== ordinals.length) throw new TypeError(label + "不能重复。");
  return ordinals.sort((a, b) => a - b);
}

function sourceProof(input: unknown): Source {
  const { library, id, version, rawSha256 } = fields(input, ["library", "id", "version", "rawSha256"], "原图字节证明");
  if (!validId(library) || !validId(id) || typeof version !== "number" || !Number.isSafeInteger(version) || version < 1 ||
      typeof rawSha256 !== "string" || !digestPattern.test(rawSha256)) throw new TypeError("原图工作库、固定版本或 UTF-8 摘要无效。");
  return { library, id, version, rawSha256 };
}

function rowKey(source: Source, i: number) { return "edition-row-" + source.rawSha256.slice(0, 16) + "-" + i; }
function pair(source: Source, i: number): PairBinding {
  return { metricOrdinal: i, columns: [
    { columnId: "edition-column-" + source.rawSha256.slice(0, 16) + "-" + i + "-1", editionOrdinal: 1 },
    { columnId: "edition-column-" + source.rawSha256.slice(0, 16) + "-" + i + "-2", editionOrdinal: 2 },
  ] };
}

function cell(value: unknown, maximum: number): Cell {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || Object.is(value, -0) || value < 0 || value > maximum) {
    throw new TypeError("两版原数须介于 0 与该指标的登记上限之间；未报告用 null。");
  }
  return value;
}

function normalize(input: unknown): BenchmarkEditionMatrixWork {
  const data = fields(input, ["type", "version", "source", "editionOrdinals", "pairs", "rows", "native"], "受保护版本并排矩阵");
  if (data.type !== benchmarkEditionMatrixType || data.version !== 1) throw new TypeError("需要受保护版本并排矩阵 v1。");
  const rawSource = fields(data.source, ["library", "id", "version", "rawSha256", "rowCount", "metricCount", "authorValuesEdited"], "原值基线");
  const { rowCount, metricCount, authorValuesEdited, ...proof } = rawSource;
  if (typeof authorValuesEdited !== "boolean") throw new TypeError("原作者的编辑状态须明示。");
  const source = { ...sourceProof(proof), rowCount: ordinal(rowCount, 200, "原行总量"),
    metricCount: ordinal(metricCount, 8, "原指标总量"), authorValuesEdited };
  const editions = editionOrdinals(data.editionOrdinals);
  const nativeRecord = fields(data.native, ["spec", "appearance"], "原生版本并排图");
  const native = readNative(nativeRecord.spec, nativeRecord.appearance);
  const { spec } = native;
  let prior = 0;
  const pairs = list(data.pairs, spec.editionMetrics.length, spec.editionMetrics.length, "原指标完整左右对")
    .map(value => {
      const binding = fields(value, ["metricOrdinal", "columns"], "指标版本绑定");
      const i = ordinal(binding.metricOrdinal, source.metricCount, "原指标");
      const expected = pair(source, i);
      if (i <= prior || !sameDocumentValue(value, expected)) throw new TypeError("原指标、左右版或稳定列身份不能互换。");
      prior = i;
      return expected;
    });
  prior = 0;
  const rows = list(data.rows, spec.rows.length, spec.rows.length, "原记录绑定").map(value => {
    const binding = fields(value, ["rowId", "rowOrdinal", "captured"], "原记录绑定");
    const i = ordinal(binding.rowOrdinal, source.rowCount, "原行");
    const rowId = rowKey(source, i);
    if (i <= prior || binding.rowId !== rowId) throw new TypeError("同名原行只能按稳定身份和原序绑定。");
    prior = i;
    const captured = list(binding.captured, spec.measures.length, spec.measures.length, "原始左右原值")
      .map((n, column) => cell(n, spec.editionMetrics[Math.floor(column / 2)].maximum));
    return { rowId, rowOrdinal: i, captured };
  });
  if (spec.rows.some(row => row.hidden === true)) throw new TypeError("不能把未确认的隐藏来源行带入版本并排副本。");
  const edited = source.authorValuesEdited || spec.rows.some((row, i) => !sameDocumentValue(row.values, rows[i].captured));
  if ((spec.valuesEdited === true) !== edited) throw new TypeError("编辑状态与原图、当前原数不一致。");
  return { type: benchmarkEditionMatrixType, version: 1, source, editionOrdinals: editions, pairs, rows, native };
}

export function readBenchmarkEditionMatrixWork(text: string): BenchmarkEditionMatrixWork {
  return normalize(parse(text, benchmarkEditionMatrixBytes));
}
export function writeBenchmarkEditionMatrixWork(work: BenchmarkEditionMatrixWork): string {
  const text = exactJson(normalize(work), 2);
  if (new TextEncoder().encode(text).length > benchmarkEditionMatrixBytes) throw new RangeError("完整版本并排矩阵超过上限，不截取。");
  return text;
}

export function createBenchmarkEditionMatrixWork(raw: string, proof: Source, input: BenchmarkEditionMatrixSelection): BenchmarkEditionMatrixWork {
  const source = sourceProof(proof);
  const selection = fields(input, ["editionOrdinals", "metricOrdinals", "rowOrdinals"], "原版本矩阵选取");
  const editions = editionOrdinals(selection.editionOrdinals);
  const { spec, appearance } = readBenchmarkEditionMatrixSource(raw);
  const metricOrdinals = chosen(selection.metricOrdinals, spec.editionMetrics.length, "原指标完整左右对");
  const rowOrdinals = chosen(selection.rowOrdinals, spec.rows.length, "可见原记录");
  if (rowOrdinals.some(i => spec.rows[i - 1].hidden)) throw new TypeError("隐藏来源行不能作为普通框选复制。");
  const indices = metricOrdinals.flatMap(i => [(i - 1) * 2, (i - 1) * 2 + 1]);
  const selected = rowOrdinals.map(i => {
    const row = spec.rows[i - 1];
    return { ...row, values: indices.map(index => row.values[index]) };
  });
  const native = { appearance, spec: { ...spec, editionMetrics: metricOrdinals.map(i => spec.editionMetrics[i - 1]),
    measures: indices.map(i => spec.measures[i]), rows: selected } };
  return readBenchmarkEditionMatrixWork(writeBenchmarkEditionMatrixWork({ type: benchmarkEditionMatrixType, version: 1,
    source: { ...source, rowCount: spec.rows.length, metricCount: spec.editionMetrics.length, authorValuesEdited: spec.valuesEdited === true },
    editionOrdinals: editions, pairs: metricOrdinals.map(i => pair(source, i)), native,
    rows: rowOrdinals.map((i, j) => ({ rowId: rowKey(source, i), rowOrdinal: i, captured: selected[j].values })) }));
}

export class BenchmarkEditionSourceConflict extends Error {}
type ActiveBenchmarkHead = { id: string; version: number; trashed: boolean; body: Record<string, unknown> };

/** Use only with the actual local joined library and its real active transactional head. */
export function assertBenchmarkEditionMatrixSource(work: BenchmarkEditionMatrixWork, library: unknown,
  head: ActiveBenchmarkHead | null, hash: (raw: Uint8Array) => string): void {
  const checked = readBenchmarkEditionMatrixWork(writeBenchmarkEditionMatrixWork(work));
  const { source, editionOrdinals, pairs, rows } = checked;
  if (!validId(library) || source.library !== library || !head || head.id !== source.id || head.version !== source.version ||
      head.trashed !== false || head.body.kind !== "chart" || head.body.id !== head.id || typeof head.body.document !== "string") {
    throw new BenchmarkEditionSourceConflict("原同库活动图及固定版本已变化。");
  }
  let rebuilt: BenchmarkEditionMatrixWork;
  try {
    if (hash(benchmarkEditionSourceUtf8(head.body.document)) !== source.rawSha256) throw new Error("UTF-8 证明改变");
    const origin = { library, id: source.id, version: source.version, rawSha256: source.rawSha256 };
    rebuilt = createBenchmarkEditionMatrixWork(head.body.document, origin, {
      editionOrdinals, metricOrdinals: pairs.map(item => item.metricOrdinal), rowOrdinals: rows.map(item => item.rowOrdinal),
    });
  } catch {
    throw new BenchmarkEditionSourceConflict("不能核准原字节、固定两版、原指标对或已确认的原记录。");
  }
  if (!sameDocumentValue(checked, rebuilt)) throw new BenchmarkEditionSourceConflict("待建副本改写了应固定的原记录、左/右版、分母说明或数值。");
}

function immutable(work: BenchmarkEditionMatrixWork) {
  const { native: { spec, appearance }, ...proof } = work;
  const { rows, valuesEdited, ...definitions } = spec;
  void valuesEdited;
  return { ...proof, native: { appearance, spec: { ...definitions, rows: rows.map(({ values, ...identity }) => {
    void values;
    return identity;
  }) } } };
}

export function assertBenchmarkEditionMatrixUpdate(before: BenchmarkEditionMatrixWork, after: BenchmarkEditionMatrixWork): void {
  const previous = normalize(before), next = normalize(after);
  if (!sameDocumentValue(immutable(previous), immutable(next))) {
    throw new BenchmarkEditionSourceConflict("只允许改当前原数，不能改写原定版本、分母说明、作者、原值或行列绑定。");
  }
}

export interface BenchmarkEditionMatrixEdit { rowId: string; columnId: string; value: Cell }
export function editBenchmarkEditionMatrixWork(work: BenchmarkEditionMatrixWork, edits: readonly BenchmarkEditionMatrixEdit[]): string {
  const checked = normalize(work), { native: { spec, appearance }, rows, pairs, source } = checked;
  const rowSlots = new Map(rows.map((row, i) => [row.rowId, i]));
  const colSlots = new Map(pairs.flatMap(p => p.columns).map((col, i) => [col.columnId, i]));
  const changes = new Map<number, Map<number, Cell>>();
  for (const input of edits) {
    const { rowId, columnId, value } = fields(input, ["rowId", "columnId", "value"], "版本原值编辑");
    const row = typeof rowId === "string" ? rowSlots.get(rowId) : undefined;
    const column = typeof columnId === "string" ? colSlots.get(columnId) : undefined;
    if (row === undefined || column === undefined) throw new TypeError("只能编辑已确认的稳定原行及版本列。");
    const rowChanges = changes.get(row) ?? new Map();
    if (rowChanges.has(column)) throw new TypeError("不能重复编辑同一版本格。");
    rowChanges.set(column, cell(value, spec.editionMetrics[Math.floor(column / 2)].maximum));
    changes.set(row, rowChanges);
  }
  const editedRows: MetricRow[] = spec.rows.map((row, i) => {
    const picked = changes.get(i);
    return picked ? { ...row, values: row.values.map((value, j) => picked.has(j) ? picked.get(j)! : value) } : row;
  });
  const { valuesEdited, ...definitions } = spec;
  void valuesEdited;
  const edited = source.authorValuesEdited || editedRows.some((row, i) => !sameDocumentValue(row.values, rows[i].captured));
  return writeBenchmarkEditionMatrixWork({ ...checked, native: { appearance,
    spec: { ...definitions, rows: editedRows, ...(edited && { valuesEdited: true }) } } });
}

/** Pure visual/native edit projection. A bare native chart deliberately contains
 * no private lineage; callers must not persist it as a lossless protected reverse copy. */
export function projectBenchmarkEditionMatrixToGallery(work: BenchmarkEditionMatrixWork): NativeBenchmarkEditions {
  return readBenchmarkEditionMatrixWork(writeBenchmarkEditionMatrixWork(work)).native;
}
export function exportUnlinkedBenchmarkEditionChart(work: BenchmarkEditionMatrixWork): string {
  return serializeChartDocument(projectBenchmarkEditionMatrixToGallery(work));
}
