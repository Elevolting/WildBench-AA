import { readDocumentJson, sameDocumentValue } from "../document-json";
import { defaultMatrixAppearance, prepareMatrixWrite, readMatrixFile, serializeMatrixFile, type MatrixDraft } from "../matrix-document";
import { requireIntervalProjection } from "../matrix-interval-transfer";
import { defaultMatrixPresentation, readMatrixPresentation } from "../matrix-presentation";
import { validId } from "../work-library";
import { defaultChartAppearance, readChartDocument } from "./chart-document";
import type { MetricChartSpec } from "./chart-spec";

const envelope = "wildbench-personality-matrix-work";
const kinds = ["personality-tree", "personality-ranking", "fingerprint", "trait-elo"] as const;
type Mode = typeof kinds[number];
type PersonalityRawSpec = MetricChartSpec & { kind: Mode };
export type PersonalityHead = { library: string; id: string; version: number; raw: string };
type Origin = Omit<PersonalityHead, "raw"> & { rawSha256: string };
export type PersonalityCopyChoice = { kind: "pool" } | { kind: "fingerprint"; originalIndex: number } |
  { kind: "trait-elo"; originalFirst: number; originalSecond: number };
type SavedChoice = { kind: "pool" } | { kind: "fingerprint"; rowId: string } |
  { kind: "trait-elo"; firstRowId: string; secondRowId: string };

export interface PersonalityRawMatrixWork {
  type: typeof envelope;
  version: 1;
  source: Origin;
  draft: MatrixDraft;
  view: SavedChoice;
  /** Local copy editing marker. Native personality JSON does not have this field. */
  locallyEdited: boolean;
}

const presentation = readMatrixPresentation({ ...defaultMatrixPresentation("table"), showAverage: false, footerMode: "show" });

function record(input: unknown, keys: readonly string[], label: string): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) || !keys.every(k => Object.hasOwn(input, k)) ||
      Object.keys(input).some(k => !keys.includes(k))) throw new TypeError(label + "缺少必要字段或含未知字段。");
  return input as Record<string, unknown>;
}

function stable(id: unknown): string {
  if (!validId(id)) throw new TypeError("原特质图的库、作品或行列标识无效。");
  return id;
}

function json(data: unknown, indent?: number): string {
  return JSON.stringify(data, (_, value: unknown) => {
    if (typeof value === "number" && (!Number.isFinite(value) || Object.is(value, -0))) {
      throw new TypeError("原始特质不能静默转换非有限数或负零。");
    }
    return value;
  }, indent);
}

function decode(text: string) {
  const body = readDocumentJson(text);
  const seen: Set<string>[] = [];
  for (const token of text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    if (token[0] === "{") seen.push(new Set());
    else if (token[0] === "}") seen.pop();
    else if (token[1]) {
      const field: string = JSON.parse(token[0].slice(0, -token[1].length));
      const object = seen.at(-1);
      if (object?.has(field)) throw new TypeError("原特质作品含重复字段。");
      object?.add(field);
    }
  }
  return body;
}

function validateSpec(spec: MetricChartSpec): PersonalityRawSpec {
  const kind = kinds.find(k => k === spec.kind);
  if (!kind) throw new TypeError("此原值壳只接受四种指定人格特质图。");
  // All four native renderers use the whole underlying pool, even rows the
  // generic file parser marks hidden. Reject that ambiguity, never filter or
  // expose such a row while claiming the original normalization/cluster.
  if (spec.selection !== undefined || spec.rows.some(row => row.hidden === true)) {
    throw new TypeError("原特质图含隐藏或筛选；当前无法无损保留完整归一化输入池，未准备副本。");
  }
  if (spec.measures.some(axis => axis.format !== "number" || axis.scale !== "linear" ||
      axis.role === "sample-count" || axis.role === "uncertainty")) {
    throw new TypeError("只支持明确的原始数值特质；不会把概率、样本数或不确定性列当作特质。");
  }
  if (kind === "trait-elo" && spec.measures.some(axis => axis.better !== "higher" ||
      (axis.unit !== undefined && !/^elo(?: ?分)?$/i.test(axis.unit)))) {
    throw new TypeError("特质 Elo 必须是同口径原始 Elo，不能用比例、其它单位或低值优先指标替代。");
  }
  return { ...spec, kind };
}

function exactOriginal(text: string) {
  const input = decode(text);
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("原特质图文件无效。");
  const { spec, appearance } = readChartDocument(text);
  if (!("measures" in spec) || spec.kind === "benchmark-editions") throw new TypeError("原特质图缺原始特质矩阵。");
  const { libraryAppearance, ...raw } = input;
  json(raw);
  requireIntervalProjection(raw, spec, "原特质图");
  if (libraryAppearance !== undefined) requireIntervalProjection(libraryAppearance, appearance, "原特质图外观");
  if (!sameDocumentValue(appearance, defaultChartAppearance)) throw new TypeError("作者的特质图外观无法在本原值副本中完整保留。");
  return validateSpec(spec);
}

function knownIndex(value: unknown, rows: readonly string[]) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || Object.is(value, -0) || value < 0 || value >= rows.length) {
    throw new TypeError("须明确选择真实原样本的独立位置。");
  }
  return value;
}

function choiceFor(kind: Mode, input: unknown, rowIds: readonly string[]): SavedChoice {
  if (kind === "fingerprint") {
    const { kind: tag, originalIndex } = record(input, ["kind", "originalIndex"], "指纹选择");
    if (tag !== kind) throw new TypeError("个人指纹需要明确选择原模型。");
    return { kind, rowId: rowIds[knownIndex(originalIndex, rowIds)] };
  }
  if (kind === "trait-elo") {
    const { kind: tag, originalFirst, originalSecond } = record(input, ["kind", "originalFirst", "originalSecond"], "特质 Elo 配对");
    const a = knownIndex(originalFirst, rowIds), b = knownIndex(originalSecond, rowIds);
    if (tag !== kind || a === b) throw new TypeError("特质 Elo 须明确选择两个不同的原模型。");
    return { kind, firstRowId: rowIds[a], secondRowId: rowIds[b] };
  }
  if (record(input, ["kind"], "完整原始输入池").kind !== "pool") throw new TypeError("此特质图须保留完整原始输入池。");
  return { kind: "pool" };
}

function resolveChoice(kind: Mode, input: unknown, rows: readonly string[]): PersonalityCopyChoice {
  if (kind === "fingerprint") {
    const { kind: tag, rowId } = record(input, ["kind", "rowId"], "指纹私有视图");
    if (tag !== kind) throw new TypeError("指纹仍须绑定同一个实际选择。");
    return { kind, originalIndex: knownIndex(rows.indexOf(stable(rowId)), rows) };
  }
  if (kind === "trait-elo") {
    const { kind: tag, firstRowId, secondRowId } = record(input, ["kind", "firstRowId", "secondRowId"], "Elo 私有视图");
    if (tag !== kind || firstRowId === secondRowId) throw new TypeError("Elo 仍须绑定两个不同原样本。");
    return { kind, originalFirst: knownIndex(rows.indexOf(stable(firstRowId)), rows),
      originalSecond: knownIndex(rows.indexOf(stable(secondRowId)), rows) };
  }
  if (record(input, ["kind"], "完整池私有视图").kind !== "pool") throw new TypeError("特质图的完整输入池不能改成子集。");
  return { kind: "pool" };
}

function sourceProof(input: unknown): Origin {
  const { library, id, version, rawSha256 } = record(input, ["library", "id", "version", "rawSha256"], "原图来源证明");
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1 ||
      typeof rawSha256 !== "string" || !/^[a-f0-9]{64}$/.test(rawSha256)) throw new TypeError("原作品版本或精确原字节摘要无效。");
  return { library: stable(library), id: stable(id), version, rawSha256 };
}

function normalize(input: unknown): PersonalityRawMatrixWork {
  const { type, version, source: proof, draft: nested, view, locallyEdited } = record(input,
    ["type", "version", "source", "draft", "view", "locallyEdited"], "私有人格原值");
  if (type !== envelope || version !== 1 || typeof locallyEdited !== "boolean" ||
      !nested || typeof nested !== "object" || Array.isArray(nested) || !("type" in nested) ||
      nested.type !== "wildbench-matrix" || !("version" in nested) || nested.version !== 1) {
    throw new TypeError("人格原值须用完整独立私壳与 Matrix v1。");
  }
  const draft = readMatrixFile(json(nested));
  const matrix = readDocumentJson(serializeMatrixFile(draft));
  requireIntervalProjection(nested, matrix, "原特质矩阵");
  requireIntervalProjection(matrix, nested, "原特质矩阵");
  const spec = validateSpec(draft.spec);
  const { rowIds, columnIds } = draft;
  if (!rowIds || !columnIds || ![...rowIds, ...columnIds].every(validId) ||
      new Set([...rowIds, ...columnIds]).size !== rowIds.length + columnIds.length ||
      draft.sortByWeighted || draft.completeOnly || draft.weights.some(n => n !== 0) ||
      !sameDocumentValue(draft.appearance, defaultMatrixAppearance) || !sameDocumentValue(draft.presentation, presentation) ||
      draft.artwork?.logos.length || draft.artwork?.entries.length || draft.presetId !== "custom-saved") {
    throw new TypeError("不得将特质原权重替换为通用矩阵权重、隐藏原观测或改动私有绑定。");
  }
  return { type: envelope, version: 1, source: sourceProof(proof), draft,
    view: choiceFor(spec.kind, resolveChoice(spec.kind, view, rowIds), rowIds), locallyEdited };
}

export function readPersonalityRawMatrixWork(text: string): PersonalityRawMatrixWork {
  return normalize(decode(text));
}

export function writePersonalityRawMatrixWork(document: PersonalityRawMatrixWork): string {
  json(document);
  const normalized = normalize({ ...document, draft: readDocumentJson(serializeMatrixFile(document.draft)) });
  return json({ ...normalized, draft: readDocumentJson(serializeMatrixFile(normalized.draft)) }, 2);
}

function utf8(text: string) {
  const bytes = new TextEncoder().encode(text);
  if (new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes) !== text) {
    throw new TypeError("原特质文件不能按 UTF-8 逐字核对。");
  }
  return bytes;
}
async function sha(bytes: Uint8Array<ArrayBuffer>) {
  const data = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(data, n => n.toString(16).padStart(2, "0")).join("");
}
const fingerprintInput = (source: Origin) => json([envelope, source.library, source.id, source.version, source.rawSha256]);
function seed(spec: PersonalityRawSpec, source: Origin, namespace: string, choice: PersonalityCopyChoice) {
  if (!/^[a-f0-9]{64}$/.test(namespace)) throw new TypeError("无法确定稳定特质行列。");
  const rowIds = spec.rows.map((_, i) => "personality-row-" + namespace + "-" + i);
  const columnIds = spec.measures.map((_, i) => "personality-col-" + namespace + "-" + i);
  const draft: MatrixDraft = { spec, rowIds, columnIds, presetId: "custom-saved", weights: columnIds.map(() => 0),
    sortByWeighted: false, completeOnly: false, appearance: defaultMatrixAppearance, presentation, artwork: { logos: [], entries: [] } };
  prepareMatrixWrite(draft);
  const doc: PersonalityRawMatrixWork = { type: envelope, version: 1, source, draft,
    view: choiceFor(spec.kind, choice, rowIds), locallyEdited: false };
  return readPersonalityRawMatrixWork(writePersonalityRawMatrixWork(doc));
}

/** Freeze the whole authored input pool; no choice-by-name or derived-data input. */
export async function makePersonalityRawMatrixWork(head: PersonalityHead, choice: PersonalityCopyChoice): Promise<PersonalityRawMatrixWork> {
  const { library, id, version, raw } = head;
  const fixedChoice = { ...choice };
  if (typeof raw !== "string") throw new TypeError("需要库内精确原始图表。");
  const original = exactOriginal(raw);
  const source = sourceProof({ library, id, version, rawSha256: await sha(utf8(raw)) });
  return seed(original, source, await sha(utf8(fingerprintInput(source))), fixedChoice);
}

export function verifyNewPersonalityRawMatrixWorkSync(offered: PersonalityRawMatrixWork, active: PersonalityHead,
  hash: (bytes: Uint8Array) => string): void {
  const doc = readPersonalityRawMatrixWork(writePersonalityRawMatrixWork(offered));
  const source = sourceProof({ library: active.library, id: active.id, version: active.version, rawSha256: hash(utf8(active.raw)) });
  if (!sameDocumentValue(doc.source, source)) throw new TypeError("人格原图的库、身份、版本或原字节已变化。");
  const native = exactOriginal(active.raw);
  const choice = resolveChoice(native.kind, doc.view, doc.draft.rowIds!);
  const expected = seed(native, source, hash(utf8(fingerprintInput(source))), choice);
  if (!sameDocumentValue(doc, expected)) throw new TypeError("当前副本与完整原池、原权重或稳定原模型不一致。");
}

function immutable(document: PersonalityRawMatrixWork) {
  const { locallyEdited: _flag, draft, ...rest } = document;
  void _flag;
  return { ...rest, draft: { ...draft, spec: { ...draft.spec, rows: draft.spec.rows.map(({ values: _raw, ...row }) => { void _raw; return row; }) } } };
}

export function assertPersonalityRawBindingsUnchanged(before: PersonalityRawMatrixWork, after: PersonalityRawMatrixWork) {
  const a = readPersonalityRawMatrixWork(writePersonalityRawMatrixWork(before));
  const b = readPersonalityRawMatrixWork(writePersonalityRawMatrixWork(after));
  if (!sameDocumentValue(immutable(a), immutable(b))) {
    throw new TypeError("不能改原作者、原特质轴、原权重、完整池或已选原模型身份。");
  }
}

/** The private edit flag cannot be cleared by an ordinary value revision.
 * A future store may use the weaker identity check above only for an exact
 * historical snapshot from its own revision table, never a local export. */
export function assertPersonalityRawUpdate(before: PersonalityRawMatrixWork, after: PersonalityRawMatrixWork) {
  assertPersonalityRawBindingsUnchanged(before, after);
  const changed = before.draft.spec.rows.some((row, i) => !sameDocumentValue(row.values, after.draft.spec.rows[i].values));
  if ((changed || before.locallyEdited) && !after.locallyEdited) throw new TypeError("不可隐藏原始特质已编辑状态。");
}

/** True raw values only. Nothing here emits a cluster distance, z score,
 * weighted percentile, Elo-adjusted probability, or inferred replacement. */
export function setPersonalityRawCell(text: string, rowId: string, columnId: string, raw: number | null): string {
  const current = readPersonalityRawMatrixWork(text), { draft } = current;
  const row = draft.rowIds!.indexOf(rowId), col = draft.columnIds!.indexOf(columnId);
  if (row < 0 || col < 0 || (raw !== null && (typeof raw !== "number" || !Number.isFinite(raw) ||
      Object.is(raw, -0) || Math.abs(raw) > 1e15))) throw new TypeError("只能按稳定原始行列编辑有限原值或明确缺测。");
  if (draft.spec.rows[row].values[col] === raw) return writePersonalityRawMatrixWork(current);
  const spec = { ...draft.spec, rows: draft.spec.rows.map((entry, i) => i === row ?
    { ...entry, values: entry.values.map((v, j) => j === col ? raw : v) } : entry) };
  return writePersonalityRawMatrixWork({ ...current, locallyEdited: true, draft: { ...draft, spec } });
}

/** Public chart JSON is the original-kind raw pool. Fingerprint and Elo
 * selection are private view choices, not native public fields. */
export function projectPublicPersonalityRawSpec(document: PersonalityRawMatrixWork): PersonalityRawSpec {
  return validateSpec(readPersonalityRawMatrixWork(writePersonalityRawMatrixWork(document)).draft.spec);
}

export function personalityRawPrivateView(document: PersonalityRawMatrixWork): PersonalityCopyChoice {
  const valid = readPersonalityRawMatrixWork(writePersonalityRawMatrixWork(document));
  const spec = validateSpec(valid.draft.spec);
  return resolveChoice(spec.kind, valid.view, valid.draft.rowIds!);
}
