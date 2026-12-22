import { readDocumentJson, sameDocumentValue } from "../document-json";
import { defaultMatrixAppearance } from "../matrix-document";
import { requireIntervalProjection } from "../matrix-interval-transfer";
import { readLinkedMatrixWorkDocument, type LinkedMatrixWorkDocument } from "../matrix-linked-work";
import { defaultMatrixPresentation, readMatrixPresentation } from "../matrix-presentation";
import { validId } from "../work-library";
import { readChartSpec, type XYChartSpec } from "./chart-spec";

const format = "wildbench-protected-linked";
const roles = ["x", "y", "order", "samples"] as const;
const digestPattern = /^[a-f0-9]{64}$/;
type NativeLinkedSpec = Pick<XYChartSpec, "title" | "description" | "source" | "referenceUrl" | "x" | "y" | "seriesRole" | "points"> &
  { kind: "linked" };
type FrozenHead = { library: string; id: string; version: number; rawSha256: string };
type SourceColumns = LinkedMatrixWorkDocument["linkage"]["columns"];

interface LinkedPointBinding {
  targetPointId: string;
  sourceRowId: string;
  sourceObservation: number;
  name: string;
  provider: string;
  series: string;
  samples: number | null;
  order: number | null;
}

export type LinkedMatrixSourceHead = Omit<FrozenHead, "rawSha256"> & { raw: string };

/** A different wire format from both ordinary native linked charts and private
 * linked matrices. The visual contains values only; it cannot reconstruct this. */
export interface ProtectedLinkedDocument {
  type: typeof format;
  version: 1;
  document: Omit<NativeLinkedSpec, "points"> & { points: { targetPointId: string; x: number; y: number }[] };
  privateOrigin: {
    source: FrozenHead;
    nativeSource: FrozenHead;
    sourceColumns: SourceColumns;
    rows: LinkedPointBinding[];
  };
}

export function isProtectedLinkedEnvelope(input: unknown): boolean {
  return !!input && typeof input === "object" && Object.hasOwn(input, "type") && "type" in input && input.type === format;
}

function fields(input: unknown, required: readonly string[], label: string, optional: readonly string[] = []): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) || !required.every(key => Object.hasOwn(input, key)) ||
      Object.keys(input).some(key => !required.includes(key) && !optional.includes(key))) {
    throw new TypeError(label + "缺少必要字段或含未知字段。");
  }
  return input as Record<string, unknown>;
}

function stable(value: unknown): string {
  if (!validId(value)) throw new TypeError("档位来源或目标标识无效。");
  return value;
}

function digestValue(value: unknown): string {
  if (typeof value !== "string" || !digestPattern.test(value)) throw new TypeError("缺少原档位矩阵的精确原字节摘要。");
  return value;
}

function sourceHead(value: unknown): FrozenHead {
  const { library, id, version, rawSha256 } = fields(value, ["library", "id", "version", "rawSha256"], "档位来源");
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1) throw new TypeError("档位来源版本无效。");
  return { library: stable(library), id: stable(id), version, rawSha256: digestValue(rawSha256) };
}

function list(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value) || !value.length || value.length > 200 || Object.keys(value).length !== value.length ||
      Array.from(value, (_, i) => i).some(i => !Object.hasOwn(value, i))) throw new TypeError(label + "须为 1 至 200 条完整记录。");
  return value;
}

function json(input: unknown, indent?: number) {
  return JSON.stringify(input, (_, n: unknown) => {
    if (typeof n === "number" && (!Number.isFinite(n) || Object.is(n, -0))) throw new TypeError("档位原值不得丢失非有限值或负零。");
    return n;
  }, indent);
}

function nativeDocument(input: unknown) {
  const wire = fields(input, ["type", "version", "document", "privateOrigin"], "受保护档位图");
  if (wire.type !== format || wire.version !== 1) throw new TypeError("不是受保护档位图 v1。");
  const { points, ...header } = fields(wire.document,
    ["kind", "title", "description", "source", "referenceUrl", "x", "y", "points"], "原生档位图", ["seriesRole"]);
  if (header.kind !== "linked") throw new TypeError("受保护档位图必须保留原生连线类型。");
  const proof = fields(wire.privateOrigin, ["source", "nativeSource", "sourceColumns", "rows"], "私有档位来源");
  const source = sourceHead(proof.source), nativeSource = sourceHead(proof.nativeSource);
  if (source.library !== nativeSource.library || source.id === nativeSource.id) throw new TypeError("档位图和矩阵的原库链路无效。");
  const columns = fields(proof.sourceColumns, roles, "档位原列映射");
  const sourceColumns: SourceColumns = { x: stable(columns.x), y: stable(columns.y), order: stable(columns.order),
    samples: stable(columns.samples) };
  const ids = new Set(Object.values(sourceColumns));
  if (ids.size !== roles.length) throw new TypeError("同一列不能充当多个原始档位角色。");

  const targets = new Map(list(points, "目标档位").map(item => {
    const { targetPointId, x, y } = fields(item, ["targetPointId", "x", "y"], "目标档位");
    return [stable(targetPointId), { x, y }] as const;
  }));
  if (targets.size !== (points as unknown[]).length) throw new TypeError("目标档位的稳定标识不能重复。");
  const observations = new Set<number>();
  const usedTargets = new Set<string>();
  const rows = list(proof.rows, "原始档位绑定").map(item => {
    const row = fields(item, ["targetPointId", "sourceRowId", "sourceObservation", "name", "provider", "series", "samples", "order"],
      "原始档位绑定");
    const sourceRowId = stable(row.sourceRowId), targetPointId = stable(row.targetPointId);
    const { sourceObservation, name, provider, series, samples, order } = row;
    if (typeof sourceObservation !== "number" || !Number.isSafeInteger(sourceObservation) || sourceObservation < 1 || sourceObservation > 500 ||
        typeof name !== "string" || typeof provider !== "string" || typeof series !== "string" ||
        (samples !== null && (typeof samples !== "number" || !Number.isInteger(samples) || samples < 0)) ||
        (order !== null && (typeof order !== "number" || !Number.isSafeInteger(order))) ||
        ids.has(sourceRowId) || usedTargets.has(targetPointId) || observations.has(sourceObservation) || !targets.has(targetPointId)) {
      throw new TypeError("目标档位须一一绑定原行及原观测，且保留原样本和明确顺序。");
    }
    ids.add(sourceRowId); usedTargets.add(targetPointId); observations.add(sourceObservation);
    return { sourceRowId, targetPointId, sourceObservation, name, provider, series, samples, order };
  }).sort((a, b) => a.sourceObservation - b.sourceObservation);
  if (rows.length !== targets.size || rows.some(row => ids.has(row.targetPointId))) throw new TypeError("不能漏掉原档位或混用身份标识。");

  // Native linked renders explicit order within each ordered series and array
  // order otherwise. Physical point/sidecar edits never change array semantics.
  const planned = { ...header, points: rows.map(row => ({
    name: row.name, provider: row.provider, series: row.series, ...targets.get(row.targetPointId)!,
    ...(row.samples === null ? {} : { samples: row.samples }), ...(row.order === null ? {} : { order: row.order }),
  })) };
  json({ rows }); // In particular, do not coerce negative zero in a frozen sample/order.
  const parsed = readChartSpec(json(planned));
  if (parsed.kind !== "linked" || parsed.x.format === "date" || parsed.y.format === "date") {
    throw new TypeError("受保护档位须使用原双数值轴。");
  }
  requireIntervalProjection(planned, parsed, "原生档位");
  requireIntervalProjection(parsed, planned, "原生档位");
  const { points: nativePoints, ...anchor } = parsed;
  const native: NativeLinkedSpec = { ...anchor, kind: "linked", points: nativePoints };
  const document: ProtectedLinkedDocument = {
    type: format, version: 1, document: { ...anchor, kind: "linked", points: rows.map(({ targetPointId }, i) => ({
      targetPointId, x: nativePoints[i].x, y: nativePoints[i].y,
    })) }, privateOrigin: { source, nativeSource, sourceColumns, rows },
  };
  return { native, document };
}

function strictJson(text: string) {
  const input = readDocumentJson(text);
  const seen: Set<string>[] = [];
  for (const match of text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    if (match[0] === "{") seen.push(new Set());
    else if (match[0] === "}") seen.pop();
    else if (match[1]) {
      const key: string = JSON.parse(match[0].slice(0, -match[1].length));
      const object = seen.at(-1);
      if (object?.has(key)) throw new TypeError("私有档位图含重复字段。");
      object?.add(key);
    }
  }
  return input;
}

export function readProtectedLinkedDocument(text: string): ProtectedLinkedDocument {
  return nativeDocument(strictJson(text)).document;
}

export function serializeProtectedLinkedDocument(document: ProtectedLinkedDocument): string {
  return json(nativeDocument(document).document, 2);
}

/** Only the ordinary native chart spec, never target IDs, matrix IDs, source
 * hashes or nested proof. Missing native samples/order are omitted, not zero. */
export function projectPublicLinkedDocument(document: ProtectedLinkedDocument): NativeLinkedSpec {
  return nativeDocument(document).native;
}

function utf8(text: string) {
  const bytes = new TextEncoder().encode(text);
  if (new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes) !== text) {
    throw new TypeError("原档位矩阵含无法按 UTF-8 原样保存的字符。");
  }
  return bytes;
}

async function sha(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const result = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(result), n => n.toString(16).padStart(2, "0")).join("");
}

function plan(head: LinkedMatrixSourceHead, selection: readonly string[]) {
  const raw = head.raw;
  const { library, id, version } = head;
  if (typeof raw !== "string") throw new TypeError("需要当前活动档位矩阵的精确原文件。");
  const matrix = readLinkedMatrixWorkDocument(raw);
  const source = { library: stable(library), id: stable(id), version };
  if (library !== matrix.source.library || id === matrix.source.id || !Number.isSafeInteger(version) || version < 1) {
    throw new TypeError("必须使用原工作库的实际档位矩阵版本。");
  }
  const basePresentation = readMatrixPresentation({ ...defaultMatrixPresentation("table"), showAverage: false,
    footerMode: "show", showObservationMetadata: true });
  const { draft, linkage } = matrix;
  if (!sameDocumentValue(draft.appearance, defaultMatrixAppearance) ||
      !sameDocumentValue(draft.presentation, basePresentation) ||
      draft.artwork?.logos.length || draft.artwork?.entries.length ||
      draft.spec.weights !== undefined || draft.spec.selection !== undefined || draft.spec.reference !== undefined ||
      draft.spec.valuesEdited !== undefined || draft.completeOnly || draft.presetId !== "custom-saved" ||
      draft.spec.rows.some(row => row.publicApi !== undefined || row.galleryRowId !== undefined)) {
    throw new TypeError("原矩阵含不能在原生档位图无损保留的外观、筛选或行来源，未准备副本。");
  }
  const wanted = new Set(list(selection, "所选原始档位").map(stable));
  const selected = linkage.rows.filter(row => wanted.has(row.rowId));
  if (wanted.size !== selection.length || selected.length !== wanted.size) throw new TypeError("原始档位身份重复或已不在当前矩阵。");
  const series = new Set(selected.map(row => row.series));
  if (linkage.rows.some(row => series.has(row.series) && !wanted.has(row.rowId))) {
    throw new TypeError("须复制完整系列，不能抽掉中间档位后重新连线。");
  }

  const rowById = new Map(draft.rowIds!.map((row, i) => [row, draft.spec.rows[i]]));
  const at = (role: keyof SourceColumns) => draft.columnIds!.indexOf(linkage.columns[role]);
  const value = { x: at("x"), y: at("y"), samples: at("samples"), order: at("order") };
  const rows = selected.map(row => {
    const record = rowById.get(row.rowId)!;
    return { ...row, x: record.values[value.x]!, y: record.values[value.y]!,
      samples: record.values[value.samples], order: record.values[value.order] };
  });
  const { title, description, source: cited, referenceUrl } = draft.spec;
  const { x, y, seriesRole } = linkage;
  const { library: originalLib, id: originalId, version: originalVersion, rawSha256 } = matrix.source;
  return { source, raw, nativeSource: { library: originalLib, id: originalId, version: originalVersion, rawSha256 },
    sourceColumns: linkage.columns, rows,
    header: { kind: "linked" as const, title, description, source: cited, referenceUrl, x, y, seriesRole } };
}

function namespace(source: FrozenHead, rows: { rowId: string }[]) {
  return json([format, source.library, source.id, source.version, source.rawSha256, rows.map(row => row.rowId)]);
}

function finish(prepared: ReturnType<typeof plan>, source: FrozenHead, targetDigest: string): ProtectedLinkedDocument {
  const hash = digestValue(targetDigest);
  const { rows, header, nativeSource, sourceColumns } = prepared;
  const tagged = rows.map(row => ({ ...row, targetPointId: "linked-point-" + hash + "-" + row.sourceObservation }));
  return nativeDocument({ type: format, version: 1, document: { ...header, points: tagged.map(({ targetPointId, x, y }) => ({ targetPointId, x, y })) },
    privateOrigin: { source, nativeSource, sourceColumns, rows: tagged.map(({ rowId, x, y, ...row }) => {
      void x; void y;
      return { ...row, sourceRowId: rowId };
    }) } }).document;
}

/** Caller supplies the actual loaded matrix record, not a projection or label list. */
export async function createProtectedLinkedDocument(head: LinkedMatrixSourceHead,
  selected: readonly string[]): Promise<ProtectedLinkedDocument> {
  const prepared = plan(head, selected);
  const source = { ...prepared.source, rawSha256: await sha(utf8(prepared.raw)) };
  return finish(prepared, source, await sha(utf8(namespace(source, prepared.rows))));
}

/** Server must supply its own same-library active matrix row inside its write
 * transaction; a structurally valid standalone document proves nothing. The
 * proposed selection is rebuilt from stable IDs against that exact source. */
export function verifyNewProtectedLinkedDocumentSync(offered: ProtectedLinkedDocument, head: LinkedMatrixSourceHead,
  hash: (bytes: Uint8Array) => string): void {
  const candidate = nativeDocument(offered).document;
  const bound = candidate.privateOrigin.source;
  if (head.library !== bound.library || head.id !== bound.id || head.version !== bound.version ||
      hash(utf8(head.raw)) !== bound.rawSha256) throw new TypeError("原档位矩阵的库、作品、活动版本或原字节已变化。");
  const prepared = plan(head, candidate.privateOrigin.rows.map(row => row.sourceRowId));
  const expected = finish(prepared, bound, hash(utf8(namespace(bound, prepared.rows))));
  if (serializeProtectedLinkedDocument(expected) !== serializeProtectedLinkedDocument(candidate)) {
    throw new TypeError("初始原生档位与完整系列、初值或稳定来源绑定不一致。");
  }
}

/** Only finite X/Y values can change. Source order, original samples, names,
 * axis settings and author text do not change on update or history restore. */
export function assertProtectedLinkedUpdate(before: ProtectedLinkedDocument, after: ProtectedLinkedDocument): void {
  const prior = nativeDocument(before).document, next = nativeDocument(after).document;
  const { points: oldPoints, ...oldHeader } = prior.document;
  const { points: newPoints, ...newHeader } = next.document;
  void oldPoints; void newPoints;
  if (!sameDocumentValue(prior.privateOrigin, next.privateOrigin) || !sameDocumentValue(oldHeader, newHeader)) {
    throw new TypeError("不能改写档位原始绑定、样本、原顺序、轴或作者内容；只允许修改 X/Y 数值。");
  }
}
