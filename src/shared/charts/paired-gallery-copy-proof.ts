import { exactUtf8 } from "../document-text";
import { resolvePairedPlan, type PairedPlan, type PairedCopySha256 } from "./paired-plan";
import { validId } from "../work-library";
import { planProtectedPairedMatrix, serializeProtectedPairedMatrix } from "./paired-matrix-copy";

export const pairedGalleryOperationPrefix = "gallery-paired-v1-";

export interface PairedGallerySource {
  id: string;
  version: number;
  sourceSha256: string;
  columns: { left: 0; right: 1 };
  indices: readonly number[];
}

type GallerySnapshot = {
  library: string;
  id: string;
  version: number;
  body: { id: string; kind: string; document: string };
};
type ActiveGallerySnapshot = GallerySnapshot & { trashed: boolean };
interface PairedGalleryCreation {
  id: string;
  operationId: string;
  baseVersion: 0;
  body: { id: string; kind: "matrix"; document: string };
}
type HistoricalCreation = Omit<PairedGalleryCreation, "baseVersion"> & { version: 1 };

function fields(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== keys.length ||
      keys.some(key => !Object.hasOwn(value, key))) throw new TypeError("配对来源、框选或请求含有缺失或未知字段。");
  return value as Record<string, unknown>;
}

function canonicalIndices(input: unknown): number[] {
  if (!Array.isArray(input) || !input.length || input.length > 200) throw new TypeError("须明确框选原配对记录。");
  const indices = Array.from(input);
  if (new Set(indices).size !== indices.length ||
      indices.some(index => !Number.isSafeInteger(index) || Object.is(index, -0) || index < 0 || index >= 200)) {
    throw new TypeError("须明确框选有效且不重复的配对原行。");
  }
  return indices.sort((a, b) => a - b);
}

export function readPairedGallerySource(input: unknown): PairedGallerySource {
  const { id, version, sourceSha256, columns, indices } = fields(input, ["id", "version", "sourceSha256", "columns", "indices"]);
  const { left, right } = fields(columns, ["left", "right"]);
  if (!validId(id) || typeof version !== "number" || !Number.isSafeInteger(version) || version < 1 ||
      typeof sourceSha256 !== "string" || !/^[a-f0-9]{64}$/.test(sourceSha256) || !Object.is(left, 0) || right !== 1) {
    throw new TypeError("须明确核对原图 ID、版本、UTF-8 正文摘要及按原序的完整左右端。");
  }
  const sorted = canonicalIndices(indices);
  if (!Array.isArray(indices) || sorted.some((value, i) => value !== indices[i])) {
    throw new TypeError("配对框选须按原图顺序提交。");
  }
  return { id, version, sourceSha256, columns: { left: 0, right: 1 }, indices: sorted };
}

function sourceDocument(library: string, source: GallerySnapshot): string {
  if (!validId(library) || source?.library !== library || !validId(source.id) ||
      !Number.isSafeInteger(source.version) || source.version < 1 || source.body?.id !== source.id ||
      source.body.kind !== "chart" || typeof source.body.document !== "string") {
    throw new TypeError("配对原图不在已核对的同一工作库、作品或版本。");
  }
  return source.body.document;
}

function* build(library: string, raw: string, selection: PairedGallerySource): PairedPlan<PairedGalleryCreation> {
  const origin = [library, selection.id, selection.version, selection.sourceSha256,
    [selection.columns.left, selection.columns.right], selection.indices] as const;
  const axes = yield exactUtf8(JSON.stringify(["gallery-paired-axes-v1", ...origin]));
  const draft = planProtectedPairedMatrix(raw, { library, id: selection.id, version: selection.version }, selection.indices,
    (dimension, index) => dimension + "-" + axes + "-" + (index + 1));
  const document = serializeProtectedPairedMatrix(draft);
  const digest = yield exactUtf8(JSON.stringify(["gallery-paired-create-v1", ...origin, document]));
  const id = "work-" + digest;
  if (id === selection.id) throw new TypeError("配对副本不能覆盖原图。");
  return { id, operationId: pairedGalleryOperationPrefix + digest, baseVersion: 0, body: { id, kind: "matrix", document } };
}

export function* pairedGallerySteps(library: string, source: ActiveGallerySnapshot, axes: unknown,
  selection: readonly number[]): PairedPlan<{ proof: PairedGallerySource; write: PairedGalleryCreation }> {
  if (source?.trashed !== false) throw new TypeError("只能从活动图库原图创建配对副本。");
  const raw = sourceDocument(library, source);
  const { id, version } = source;
  const indices = canonicalIndices(selection);
  const sourceSha256 = yield exactUtf8(raw);
  const proof = readPairedGallerySource({ id, version, sourceSha256, columns: axes, indices });
  return { proof, write: yield* build(library, raw, proof) };
}

export function planPairedGalleryCreation(library: string, source: ActiveGallerySnapshot, axes: unknown,
  selection: readonly number[], hash: PairedCopySha256) {
  return resolvePairedPlan(pairedGallerySteps(library, source, axes, selection), hash);
}

function rebuild(library: string, source: GallerySnapshot, selection: PairedGallerySource, hash: PairedCopySha256) {
  const raw = sourceDocument(library, source);
  if (source.id !== selection.id || source.version !== selection.version ||
      hash(exactUtf8(raw)) !== selection.sourceSha256) {
    throw new TypeError("配对的原活动版本或 UTF-8 正文已变化，请重新框选。");
  }
  return resolvePairedPlan(build(library, raw, selection), hash);
}

function matchTarget(proposal: Record<string, unknown>, expected: PairedGalleryCreation) {
  const body = fields(proposal.body, ["id", "kind", "document"]);
  if (proposal.id !== expected.id || proposal.operationId !== expected.operationId ||
      body.id !== expected.id || body.kind !== "matrix" || body.document !== expected.body.document) {
    throw new TypeError("目标标识、操作标识或受保护配对原值及绑定与来源不完全一致。");
  }
}

/** Recompute in the same synchronous transaction as first write. Does not authorize replay. */
export function verifyPairedGalleryCreation(library: string, active: ActiveGallerySnapshot, proof: unknown,
  proposed: unknown, hash: PairedCopySha256): PairedGalleryCreation {
  if (active?.trashed !== false) throw new TypeError("配对原图已经不在活动目录。");
  const proposal = fields(proposed, ["id", "operationId", "baseVersion", "body"]);
  if (!Object.is(proposal.baseVersion, 0)) throw new TypeError("只能核对独立配对副本的初次创建。");
  const expected = rebuild(library, active, readPairedGallerySource(proof), hash);
  matchTarget(proposal, expected);
  return expected;
}

/** Read-only proof of the original creation against authenticated inner revisions.
 * Do not feed it the active source head or an edited target, and never authorize
 * creating a new work off this path. The caller must load retained source v and
 * target v1 plus the original operation from its immutable store/history.
 */
export function verifyPairedGalleryInitialHistory(library: string, historicalSource: GallerySnapshot, proof: unknown,
  targetV1: HistoricalCreation, hash: PairedCopySha256): void {
  const target = fields(targetV1, ["id", "version", "operationId", "body"]);
  if (target.version !== 1) throw new TypeError("只核对配对副本的历史 v1，不核对后来编辑稿。");
  matchTarget(target, rebuild(library, historicalSource, readPairedGallerySource(proof), hash));
}
