import { readDocumentJson, sameDocumentValue } from "./document-json";
import { readMatrixFile, serializeMatrixFile } from "./matrix-document";
import { requireIntervalProjection } from "./matrix-interval-transfer";
import { validId } from "./work-library";
import { readChartMeasures, type XYChartSpec } from "./charts/chart-spec";
import { planEditableLinkedMatrixCopy, reconstructLinkedMatrixCandidate, type LinkedMatrixCandidate } from "./charts/linked-matrix-copy";

const workType = "wildbench-linked-matrix-work";
export const linkedMatrixWorkMode = "linked-v1";
export const linkedGalleryOperationPrefix = "gallery-linked-";

export function isLinkedMatrixWorkEnvelope(input: unknown): boolean {
  return !!input && typeof input === "object" && Object.hasOwn(input, "type") && "type" in input && input.type === workType;
}

export function isLinkedMatrixWorkText(text: unknown): text is string {
  if (typeof text !== "string") return false;
  try { return isLinkedMatrixWorkEnvelope(readDocumentJson(text)); } catch { return false; }
}

export class LinkedMatrixWorkConflict extends Error {}
const roles = ["x", "y", "order", "samples"] as const;
const digestPattern = /^[a-f0-9]{64}$/;

interface LinkedSourceProof {
  library: string;
  id: string;
  version: number;
  rawSha256: string;
  originalIndices: number[];
}

export interface LinkedMatrixWorkDocument extends LinkedMatrixCandidate {
  type: typeof workType;
  version: 1;
  source: LinkedSourceProof;
}

/** Merely the exact original chart record the caller has already read.
 * Any future transaction must supply the active head from its own store. */
export type NativeLinkedSourceHead = { library: string; id: string; version: number; raw: string };

function fields(input: unknown, required: readonly string[], label: string, optional: readonly string[] = []): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) || !required.every(k => Object.hasOwn(input, k)) ||
      Object.keys(input).some(k => !required.includes(k) && !optional.includes(k))) {
    throw new TypeError(label + "缺少字段或含有未知字段。");
  }
  return input as Record<string, unknown>;
}

function json(input: unknown, indent?: number): string {
  return JSON.stringify(input, (_, value) => {
    if (typeof value === "number" && (!Number.isFinite(value) || Object.is(value, -0))) {
      throw new TypeError("档位作品不能无损保存非有限数字或负零。");
    }
    return value;
  }, indent);
}

function readStrict(text: string) {
  const input = readDocumentJson(text);
  const levels: Set<string>[] = [];
  for (const match of text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    if (match[0] === "{") levels.push(new Set());
    else if (match[0] === "}") levels.pop();
    else if (match[1]) {
      const key: string = JSON.parse(match[0].slice(0, -match[1].length));
      const seen = levels.at(-1);
      if (seen?.has(key)) throw new TypeError("私有档位作品含重复字段。");
      seen?.add(key);
    }
  }
  return input;
}

function expectExact(left: unknown, right: unknown, label: string) {
  try { requireIntervalProjection(left, right, label); requireIntervalProjection(right, left, label); }
  catch (cause) { throw new TypeError(label + "无法无损保存。", { cause }); }
}

function stable(value: unknown): string {
  if (!validId(value)) throw new TypeError("档位来源或行列标识无效。");
  return value;
}

function checkedIndices(value: unknown): number[] {
  if (!Array.isArray(value) || !value.length || value.length > 200 || new Set(value).size !== value.length ||
      Array.from(value).some(i => !Number.isInteger(i) || i < 0 || i >= 500 || Object.is(i, -0))) {
    throw new TypeError("请选择有效且不重复的原始档位。");
  }
  return [...value].sort((a, b) => a - b);
}

function readSource(input: unknown): LinkedSourceProof {
  const { library, id, version, rawSha256, originalIndices } = fields(input,
    ["library", "id", "version", "rawSha256", "originalIndices"], "档位来源");
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1 ||
      typeof rawSha256 !== "string" || !digestPattern.test(rawSha256)) throw new TypeError("原图版本或原字节摘要无效。");
  const indices = checkedIndices(originalIndices);
  if (!sameDocumentValue(indices, originalIndices)) throw new TypeError("档位来源必须按原始观测序号保存。");
  return { library: stable(library), id: stable(id), version, rawSha256, originalIndices: indices };
}

function readLinkage(input: unknown): LinkedMatrixCandidate["linkage"] {
  const { x, y, columns, rows, seriesRole } = fields(input, ["x", "y", "columns", "rows"], "原始连线", ["seriesRole"]);
  const [xAxis, yAxis] = readChartMeasures(readDocumentJson(json([x, y])), 2);
  expectExact([x, y], [xAxis, yAxis], "原始坐标轴");
  if (xAxis.format === "date" || yAxis.format === "date" || (seriesRole !== undefined && seriesRole !== "model" && seriesRole !== "metric")) {
    throw new TypeError("私有档位作品需要双数值原轴及有效的系列口径。");
  }
  const column = fields(columns, roles, "原始档位列");
  const columnsByRole = { x: stable(column.x), y: stable(column.y), samples: stable(column.samples), order: stable(column.order) };
  if (!Array.isArray(rows) || !rows.length || rows.length > 200 || Object.keys(rows).length !== rows.length) {
    throw new TypeError("需要完整的档位来源绑定。");
  }
  const roster = rows.map(input => {
    const { rowId, name, provider, series, sourceObservation } = fields(input,
      ["rowId", "name", "provider", "series", "sourceObservation"], "档位来源行");
    if (typeof name !== "string" || typeof provider !== "string" || typeof series !== "string" ||
        typeof sourceObservation !== "number" || !Number.isInteger(sourceObservation) ||
        sourceObservation < 1 || sourceObservation > 500) throw new TypeError("档位来源行身份或序号无效。");
    return { rowId: stable(rowId), name, provider, series, sourceObservation };
  });
  roster.sort((a, b) => a.sourceObservation - b.sourceObservation);
  return { x: xAxis, y: yAxis, ...(seriesRole === undefined ? {} : { seriesRole }), columns: columnsByRole, rows: roster };
}

/** Independent opt-in format. Ordinary matrix readers reject the outer type. */
export function readLinkedMatrixWorkDocument(text: string): LinkedMatrixWorkDocument {
  const { type, version, source, draft: rawDraft, linkage } = fields(readStrict(text),
    ["type", "version", "source", "draft", "linkage"], "私有档位作品");
  if (type !== workType || version !== 1 || !rawDraft || typeof rawDraft !== "object" || Array.isArray(rawDraft) ||
      !("type" in rawDraft) || rawDraft.type !== "wildbench-matrix" || !("version" in rawDraft) || rawDraft.version !== 1) {
    throw new TypeError("需要完整的私有档位作品 v1。");
  }
  const draft = readMatrixFile(json(rawDraft));
  expectExact(rawDraft, readDocumentJson(serializeMatrixFile(draft)), "档位矩阵草案");
  const result: LinkedMatrixWorkDocument = { type: workType, version: 1, source: readSource(source), draft, linkage: readLinkage(linkage) };
  if (!sameDocumentValue(result.source.originalIndices, result.linkage.rows.map(row => row.sourceObservation - 1))) {
    throw new TypeError("所选原始档位与恢复绑定不一致。");
  }
  reconstructLinkedMatrixCandidate(result);
  return result;
}

export function writeLinkedMatrixWorkDocument(document: LinkedMatrixWorkDocument): string {
  json(document); // Do not let the normalized Matrix JSON silently drop -0.
  const valid = readLinkedMatrixWorkDocument(json({ ...document, draft: readDocumentJson(serializeMatrixFile(document.draft)) }));
  return json({ ...valid, draft: readDocumentJson(serializeMatrixFile(valid.draft)) }, 2);
}

/** Rendering/ordinary JSON only. No private scope, proof or stable IDs. */
export function projectPublicLinkedMatrixWork(document: LinkedMatrixWorkDocument): XYChartSpec {
  return reconstructLinkedMatrixCandidate(readLinkedMatrixWorkDocument(writeLinkedMatrixWorkDocument(document)));
}

function digestBytes(text: string) {
  const encoded = new TextEncoder().encode(text);
  if (new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(encoded) !== text) {
    throw new TypeError("原图包含不能按 UTF-8 逐字保留的字符。");
  }
  return encoded;
}

async function digest(bytes: Uint8Array<ArrayBuffer>) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("");
}

function planSource(head: NativeLinkedSourceHead, selection: readonly number[]) {
  const { library: rawLibrary, id: rawId, version, raw } = head;
  const library = stable(rawLibrary), id = stable(rawId);
  if (typeof raw !== "string" || !Number.isSafeInteger(version) || version < 1) throw new TypeError("原档位图版本或内容无效。");
  return { library, id, version, originalIndices: checkedIndices(selection) };
}

function linkedNamespace(source: LinkedSourceProof) {
  return json([workType, source.library, source.id, source.version, source.rawSha256, source.originalIndices]);
}

function buildLinkedCopy(raw: string, source: LinkedSourceProof, namespace: string) {
  if (!digestPattern.test(source.rawSha256) || !digestPattern.test(namespace)) throw new TypeError("档位副本缺少精确原图摘要。");
  const plan = planEditableLinkedMatrixCopy(raw, source.originalIndices, (kind, index) => kind + "-linked-" + namespace + "-" + index);
  return readLinkedMatrixWorkDocument(writeLinkedMatrixWorkDocument({
    type: workType, version: 1, source, ...plan,
  }));
}

/** Deterministic initial copy; use only after explicitly choosing complete series. */
export async function makeLinkedMatrixWorkDocument(head: NativeLinkedSourceHead, selection: readonly number[]): Promise<LinkedMatrixWorkDocument> {
  const initial = planSource(head, selection);
  const source = { ...initial, rawSha256: await digest(digestBytes(head.raw)) };
  return buildLinkedCopy(head.raw, source, await digest(digestBytes(linkedNamespace(source))));
}

/** Only the initial selection needs a deterministic destination and operation.
 * An exact retry for the same source head and full series never makes a second target. */
export function linkedGalleryTargetInput(document: LinkedMatrixWorkDocument): string {
  return json(["gallery-linked-copy-v1", linkedNamespace(document.source)]);
}

export function linkedGalleryTokens(hash: string): { id: string; operationId: string } {
  if (!digestPattern.test(hash)) throw new TypeError("无法核对档位副本标识。");
  return { id: "work-" + hash, operationId: linkedGalleryOperationPrefix + hash };
}

/** Server applies the same pure plan while holding its synchronous transaction.
 * The caller supplies ONLY a digest implementation, never a source or namespace proof. */
export function verifyNewLinkedMatrixWorkSync(offered: LinkedMatrixWorkDocument, head: NativeLinkedSourceHead,
  hash: (bytes: Uint8Array) => string): void {
  const initial = planSource(head, offered.source.originalIndices);
  const source = { ...initial, rawSha256: hash(digestBytes(head.raw)) };
  if (!sameDocumentValue(source, offered.source)) throw new TypeError("档位来源库、作品、版本或原图字节已变化。");
  const rebuilt = buildLinkedCopy(head.raw, source, hash(digestBytes(linkedNamespace(source))));
  if (writeLinkedMatrixWorkDocument(rebuilt) !== writeLinkedMatrixWorkDocument(offered)) {
    throw new TypeError("完整系列选择、初始坐标或稳定映射与原图不一致。");
  }
}

/** Valid standalone bytes cannot authenticate their own source. Rebuild a
 * proposed new work from the caller-verified exact live source and compare. */
export async function verifyNewLinkedMatrixWork(text: string, head: NativeLinkedSourceHead): Promise<LinkedMatrixWorkDocument> {
  const offered = readLinkedMatrixWorkDocument(text);
  const { library, id, version, originalIndices } = offered.source;
  if (head.library !== library || head.id !== id || head.version !== version) {
    throw new TypeError("档位来源库、作品或版本已变化。");
  }
  const expected = await makeLinkedMatrixWorkDocument(head, originalIndices);
  if (writeLinkedMatrixWorkDocument(expected) !== writeLinkedMatrixWorkDocument(offered)) {
    throw new TypeError("原图字节、完整系列选择或初始坐标与证明不一致。");
  }
  return expected;
}

function nonCoordinateState({ linkage, draft }: LinkedMatrixWorkDocument) {
  const { rowIds, columnIds, weights, spec, ...settings } = draft;
  const positions = roles.map(role => columnIds!.indexOf(linkage.columns[role]));
  const rows = new Map(rowIds!.map((id, index) => [id, spec.rows[index]]));
  return { ...settings, weights: positions.map(i => weights[i]),
    spec: { ...spec, measures: positions.map(i => spec.measures[i]), rows: linkage.rows.map(({ rowId }) => {
      const row = rows.get(rowId)!;
      return { ...row, values: [row.values[positions[2]], row.values[positions[3]]] };
    }) },
  };
}

/** Only X/Y may change. Physical table order does not change linked order;
 * sample counts, original order, authorship and hidden annotations stay frozen. */
export function assertLinkedMatrixWorkSourceUnchanged(before: LinkedMatrixWorkDocument, after: LinkedMatrixWorkDocument): void {
  const a = readLinkedMatrixWorkDocument(writeLinkedMatrixWorkDocument(before));
  const b = readLinkedMatrixWorkDocument(writeLinkedMatrixWorkDocument(after));
  if (!sameDocumentValue(a.source, b.source) || !sameDocumentValue(a.linkage, b.linkage) ||
      !sameDocumentValue(nonCoordinateState(a), nonCoordinateState(b))) {
    throw new TypeError("不能换绑原图、档位、列角色或原始轴，也不能改样本、原顺序或原作者内容。");
  }
}
