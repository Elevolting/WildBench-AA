import { readDocumentJson, sameDocumentValue } from "../document-json";
import { defaultMatrixAppearance } from "../matrix-document";
import { defaultMatrixPresentation } from "../matrix-presentation";
import { validId } from "../work-library";
import { defaultChartAppearance, type ChartDocument } from "./chart-document";
import { readChartSpec, type MetricChartSpec, type MetricRow } from "./chart-spec";
import { pairedAxisCompatibility } from "./paired-axis-compatibility";
import type { PairedCopySha256 } from "./paired-gallery-copy-proof";
import { projectProtectedPairedToGallery, readProtectedPairedMatrix } from "./paired-matrix-copy";

export const protectedPairedChartEnvelope = "wildbench-protected-paired";
export const protectedPairedChartWorkPrefix = "paired-chart-";
export const protectedPairedChartOperationPrefix = "studio-paired-chart-v1-";
type Source = { library: string; id: string; version: number };
type MatrixSource = Source & { rawSha256: string };
type Sides = { left: string; right: string };
type Selection = Sides & { rows: readonly string[] };
type NativePairedSpec = Omit<MetricChartSpec, "kind" | "reference" | "weights" | "selection" | "valuesEdited"> & { kind: "paired" };
type Binding = { targetRowId: string; sourceRowId: string; originalIndex: number };

export interface ProtectedPairedMatrixHead extends Source {
  trashed: boolean;
  body: { id: string; kind: string; document: string };
}

export interface ProtectedPairedDocument {
  type: typeof protectedPairedChartEnvelope;
  version: 1;
  document: { spec: Omit<NativePairedSpec, "rows"> & { rows: { targetRowId: string; value: MetricRow }[] } };
  privateOrigin: {
    matrix: MatrixSource;
    originalGallery: Source;
    sourceColumns: Sides;
    rows: Binding[];
  };
}

interface ProtectedPairedCreation {
  id: string;
  operationId: string;
  baseVersion: 0;
  body: { id: string; kind: "chart"; document: string };
}

export function isProtectedPairedEnvelope(input: unknown): boolean {
  return !!input && typeof input === "object" && Object.hasOwn(input, "type") && "type" in input && input.type === protectedPairedChartEnvelope;
}

function fields(input: unknown, keys: readonly string[], label: string): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).length !== keys.length || !keys.every(key => Object.hasOwn(input, key))) {
    throw new TypeError(label + "缺少字段或含有未知字段。");
  }
  return input as Record<string, unknown>;
}

function id(input: unknown): string {
  if (!validId(input)) throw new TypeError("配对来源或目标的稳定标识无效。");
  return input;
}

function source(input: Record<string, unknown>): Source {
  if (typeof input.version !== "number" || !Number.isSafeInteger(input.version) || input.version < 1) {
    throw new TypeError("配对来源须为明确的保存版本。");
  }
  return { library: id(input.library), id: id(input.id), version: input.version };
}

function hexDigest(value: unknown): string {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value)) throw new TypeError("须能核对精确的配对正文 SHA-256。");
  return value;
}

function digest(text: string, hash: PairedCopySha256): string {
  const bytes = new TextEncoder().encode(text);
  if (new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes) !== text) {
    throw new TypeError("配对正文无法按 UTF-8 原样保存。");
  }
  return hexDigest(hash(bytes));
}

function roster(input: unknown, label: string): unknown[] {
  if (!Array.isArray(input) || !input.length || input.length > 200 || Object.keys(input).length !== input.length ||
      Array.from(input, (_, i) => i).some(i => !Object.hasOwn(input, i))) {
    throw new TypeError(label + "须为 1 至 200 条完整记录。");
  }
  return input;
}

function json(input: unknown, spacing?: number): string {
  return JSON.stringify(input, (_, value: unknown) => {
    if (typeof value === "number" && (!Number.isFinite(value) || Object.is(value, -0))) {
      throw new TypeError("原生配对不能无损保存非有限值或负零。");
    }
    return value;
  }, spacing);
}

function normalize(input: unknown): { protectedDocument: ProtectedPairedDocument; visual: ChartDocument & { spec: NativePairedSpec } } {
  const envelope = fields(input, ["type", "version", "document", "privateOrigin"], "受保护原生配对");
  if (envelope.type !== protectedPairedChartEnvelope || envelope.version !== 1) throw new TypeError("需要受保护的原生配对 v1。");
  const document = fields(envelope.document, ["spec"], "原生配对正文");
  const { rows, ...header } = fields(document.spec, ["kind", "title", "description", "source", "referenceUrl", "measures", "rows"], "配对原图");
  if (header.kind !== "paired") throw new TypeError("必须保留原生配对图型。");

  const origin = fields(envelope.privateOrigin, ["matrix", "originalGallery", "sourceColumns", "rows"], "原生配对私有来源");
  const matrixHead = fields(origin.matrix, ["library", "id", "version", "rawSha256"], "来源矩阵");
  const matrix = { ...source(matrixHead), rawSha256: hexDigest(matrixHead.rawSha256) };
  const originalGallery = source(fields(origin.originalGallery, ["library", "id", "version"], "最初图库作品"));
  if (matrix.library !== originalGallery.library || matrix.id === originalGallery.id) {
    throw new TypeError("矩阵和最初图库作品须在同一库并保持不同作品身份。");
  }
  const sides = fields(origin.sourceColumns, ["left", "right"], "固定左右端");
  const sourceColumns = { left: id(sides.left), right: id(sides.right) };
  if (sourceColumns.left === sourceColumns.right) throw new TypeError("左右端须是完整的两列。");

  const targets = roster(rows, "目标配对行").map(entry => {
    const { targetRowId, value } = fields(entry, ["targetRowId", "value"], "目标配对行");
    return { targetRowId: id(targetRowId), value };
  });
  const targetIds = new Set(targets.map(row => row.targetRowId));
  if (targetIds.size !== targets.length) throw new TypeError("目标配对行不能重复使用同一标识。");
  const remaining = new Set(targetIds);
  const sourceIds = new Set(Object.values(sourceColumns));
  const originalIndices = new Set<number>();
  const bindings = roster(origin.rows, "配对原行绑定").map(entry => {
    const row = fields(entry, ["targetRowId", "sourceRowId", "originalIndex"], "配对原行绑定");
    const targetRowId = id(row.targetRowId), sourceRowId = id(row.sourceRowId);
    const { originalIndex } = row;
    if (!remaining.delete(targetRowId) || sourceIds.has(sourceRowId) || typeof originalIndex !== "number" ||
        !Number.isSafeInteger(originalIndex) || Object.is(originalIndex, -0) || originalIndex < 0 ||
        originalIndex >= 200 || originalIndices.has(originalIndex)) {
      throw new TypeError("左右端、目标行及原记录须以不同标识一一对应。");
    }
    sourceIds.add(sourceRowId);
    originalIndices.add(originalIndex);
    return { targetRowId, sourceRowId, originalIndex };
  });
  if (remaining.size || [...targetIds].some(target => sourceIds.has(target))) {
    throw new TypeError("不能漏掉配对原行，或混用配对的来源和目标标识。");
  }
  const byTarget = new Map(bindings.map(row => [row.targetRowId, row]));
  const expected = { ...header, rows: targets.map(row => row.value) };
  const parsed = readChartSpec(json(expected));
  if (parsed.kind !== "paired" || !sameDocumentValue<unknown>(expected, parsed)) {
    throw new TypeError("配对原值、作者内容或字段不能原样保存。");
  }
  const [left, right] = parsed.measures;
  if (pairedAxisCompatibility(parsed.measures) !== "shared" || !left.comparisonGroup ||
      left.role !== right.role || left.format === "date" || parsed.rows.some(row => row.hidden)) {
    throw new TypeError("须保留同一已登记单位、原比较口径、轴向及可见的完整左右原值。");
  }
  const { rows: publicRows, ...visualHeader } = parsed;
  const spec: NativePairedSpec = { ...visualHeader, kind: "paired", rows: publicRows };
  return {
    protectedDocument: { type: protectedPairedChartEnvelope, version: 1,
      document: { spec: { ...visualHeader, kind: "paired", rows: targets.map(({ targetRowId }, i) => ({ targetRowId, value: publicRows[i] })) } },
      privateOrigin: { matrix, originalGallery, sourceColumns, rows: targets.map(row => byTarget.get(row.targetRowId)!) } },
    visual: { spec, appearance: defaultChartAppearance },
  };
}

export function readProtectedPairedDocument(text: string): ProtectedPairedDocument {
  const parsed = readDocumentJson(text);
  const objects: Set<string>[] = [];
  for (const token of text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    if (token[0] === "{") objects.push(new Set());
    else if (token[0] === "}") objects.pop();
    else if (token[1]) {
      const key: string = JSON.parse(token[0].slice(0, -token[1].length));
      const current = objects.at(-1);
      if (current?.has(key)) throw new TypeError("受保护原生配对含有重复字段。");
      current?.add(key);
    }
  }
  return normalize(parsed).protectedDocument;
}

export function serializeProtectedPairedDocument(document: ProtectedPairedDocument): string {
  return json(normalize(document).protectedDocument, 2);
}

/** Chart JSON/PNG input only. None of the private identities or digest leave this projection. */
export function projectPublicPairedDocument(document: ProtectedPairedDocument) {
  return normalize(document).visual;
}

/** Source is the actual saved protected matrix, not a browser-submitted public projection. */
export function planProtectedPairedChartCreation(library: string, active: ProtectedPairedMatrixHead,
  selection: Selection, hash: PairedCopySha256): ProtectedPairedCreation {
  if (active?.trashed !== false || active.library !== library || active.body?.id !== active.id ||
      active.body.kind !== "matrix" || typeof active.body.document !== "string") {
    throw new TypeError("须从同一工作库的活动受保护配对矩阵复制。");
  }
  const head = source({ library: active.library, id: active.id, version: active.version });
  const matrix = { ...head, rawSha256: digest(active.body.document, hash) };
  const payload = readProtectedPairedMatrix(active.body.document);
  const draft = payload.draft;
  // A native pair has no way to store matrix-specific view toggles, artwork,
  // score weighting or filters. Block instead of dropping any author change.
  if (draft.presetId !== "custom-saved" || !sameDocumentValue(draft.appearance, defaultMatrixAppearance) ||
      !sameDocumentValue(draft.presentation, { ...defaultMatrixPresentation("table"), showAverage: false }) ||
      !sameDocumentValue(draft.artwork, { logos: [], entries: [] }) || draft.spec.selection !== undefined ||
      draft.spec.reference !== undefined || draft.spec.weights !== undefined || draft.spec.valuesEdited !== undefined) {
    throw new TypeError("原矩阵含无法在原生配对图保真的外观、筛选或设置，未准备副本。");
  }
  const { spec, provenance } = projectProtectedPairedToGallery(payload, head, selection);
  const key = digest(json([protectedPairedChartOperationPrefix, matrix.library, matrix.id, matrix.version, matrix.rawSha256,
    selection.left, selection.right, provenance.rows.map(row => row.rowId)]), hash);
  const targetId = protectedPairedChartWorkPrefix + key;
  if (targetId === matrix.id || targetId === provenance.originalGallery.id) throw new TypeError("配对副本不得覆盖任何来源作品。");
  const rows = provenance.rows.map(({ rowId, originalIndex }) => ({
    targetRowId: "paired-row-" + key + "-" + (originalIndex + 1), sourceRowId: rowId, originalIndex,
  }));
  const protectedDocument = normalize({ type: protectedPairedChartEnvelope, version: 1,
    document: { spec: { ...spec, rows: spec.rows.map((value, i) => ({ targetRowId: rows[i].targetRowId, value })) } },
    privateOrigin: { matrix, originalGallery: provenance.originalGallery, sourceColumns: provenance.sourceColumns, rows },
  }).protectedDocument;
  return { id: targetId, operationId: protectedPairedChartOperationPrefix + key, baseVersion: 0,
    body: { id: targetId, kind: "chart", document: serializeProtectedPairedDocument(protectedDocument) } };
}

/** Recompute against the independently loaded exact active row inside the
 * future save transaction. This pure function gives no historical replay grant. */
export function verifyNewProtectedPairedChartSync(library: string, active: ProtectedPairedMatrixHead, offered: unknown,
  hash: PairedCopySha256): ProtectedPairedCreation {
  const proposed = fields(offered, ["id", "operationId", "baseVersion", "body"], "新建配对副本");
  const body = fields(proposed.body, ["id", "kind", "document"], "新建配对作品");
  if (body.kind !== "chart" || typeof body.document !== "string" || !Object.is(proposed.baseVersion, 0)) {
    throw new TypeError("只能核对独立原生配对副本的初次创建。");
  }
  const origin = readProtectedPairedDocument(body.document).privateOrigin;
  const expected = planProtectedPairedChartCreation(library, active, { ...origin.sourceColumns,
    rows: origin.rows.map(row => row.sourceRowId) }, hash);
  if (!sameDocumentValue<unknown>(proposed, expected)) {
    throw new TypeError("原矩阵版本、原字节、当前原值、左右端或目标绑定不一致。");
  }
  return expected;
}

/** A standalone envelope cannot authenticate edits; compare with the actual
 * acknowledged history. Only existing left/right raw cells may change. */
export function assertProtectedPairedUpdate(before: ProtectedPairedDocument, after: ProtectedPairedDocument): void {
  const stable = (input: ProtectedPairedDocument) => {
    const { document: { spec: { rows, ...header } }, privateOrigin } = normalize(input).protectedDocument;
    return { privateOrigin, header, rows: rows.map(({ targetRowId, value: { values, ...identity } }) => {
      void values;
      return { targetRowId, identity };
    }) };
  };
  if (!sameDocumentValue(stable(before), stable(after))) {
    throw new TypeError("只能修改配对左右原值，不能改写原行、比较口径、轴、出处或作者内容。");
  }
}
