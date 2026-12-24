import { readDocumentJson, sameDocumentValue } from "../document-json";
import { readMatrixFile } from "../matrix-document";
import { readIntervalMatrixWorkDocument } from "../matrix-interval-work";
import { validId } from "../work-library";
import { defaultChartAppearance, readChartDocument, serializeChartDocument, type ChartDocument } from "./chart-document";
import {
  createProtectedBoxDocument, projectPublicBoxDocument, readProtectedBoxDocument,
  serializeProtectedBoxDocument, type ProtectedBoxDocument,
} from "./protected-box-document";

import {
  assertProtectedIntervalUpdate, createProtectedIntervalDocument, projectPublicIntervalDocument,
  readProtectedIntervalDocument, serializeProtectedIntervalDocument, type ProtectedIntervalDocument,
} from "./protected-interval-document";

import { assertProtectedLinkedUpdate, projectPublicLinkedDocument, readProtectedLinkedDocument, serializeProtectedLinkedDocument,
  verifyNewProtectedLinkedDocumentSync, type ProtectedLinkedDocument } from "./protected-linked-document";
import { assertProtectedPairedUpdate, projectPublicPairedDocument, protectedPairedChartEnvelope, readProtectedPairedDocument,
  serializeProtectedPairedDocument, type ProtectedPairedDocument } from "./protected-paired-document";

type ChartWorkDocument =
  | { kind: "ordinary"; visual: ChartDocument }
  | { kind: "protected-box"; visual: ReturnType<typeof projectPublicBoxDocument>; protectedDocument: ProtectedBoxDocument }
  | { kind: "protected-interval"; visual: ReturnType<typeof projectPublicIntervalDocument>; protectedDocument: ProtectedIntervalDocument }
  | { kind: "protected-linked"; visual: ChartDocument & { spec: ReturnType<typeof projectPublicLinkedDocument> }; protectedDocument: ProtectedLinkedDocument }
  | { kind: "protected-paired"; visual: ReturnType<typeof projectPublicPairedDocument>; protectedDocument: ProtectedPairedDocument };

type ProtectedChartWorkDocument = ProtectedBoxDocument | ProtectedIntervalDocument | ProtectedLinkedDocument | ProtectedPairedDocument;
const boxEnvelope = "wildbench-protected-box" satisfies ProtectedBoxDocument["type"];
const intervalEnvelope = "wildbench-protected-interval" satisfies ProtectedIntervalDocument["type"];
export const intervalChartWorkHeader = "X-WildBench-Chart-Work";
export const intervalChartWorkMode = "protected-interval-v1";
export const protectedLinkedChartEnvelope = "wildbench-protected-linked" satisfies ProtectedLinkedDocument["type"];
export const linkedChartWorkMode = "protected-linked-v1";
export const pairedNativeChartWorkMode = "protected-paired-v1";
export const protectedLinkedChartWorkPrefix = "linked-chart-";
export const protectedLinkedChartOperationPrefix = "matrix-linked-chart-";

/** The same exact matrix revision and whole stable selection always names
 * the same native target. Private source proof is never an ordinary chart URL. */
export function protectedLinkedChartTargetInput(document: ProtectedLinkedDocument): string {
  const { source, rows } = document.privateOrigin;
  return JSON.stringify(["matrix-to-native-linked-v1", source.library, source.id, source.version, source.rawSha256,
    [...rows].sort((a, b) => a.sourceObservation - b.sourceObservation).map(row => row.sourceRowId)]);
}

export function protectedLinkedChartTokens(digest: string) {
  if (!/^[a-f0-9]{64}$/.test(digest)) throw new TypeError("无法确定受保护档位图的独立标识。");
  return { id: protectedLinkedChartWorkPrefix + digest, operationId: protectedLinkedChartOperationPrefix + digest };
}

function envelopeKind(input: unknown) {
  if (input === null || typeof input !== "object" || Array.isArray(input) || !Object.hasOwn(input, "type")) return;
  const type = (input as { type: unknown }).type;
  return type === boxEnvelope ? "protected-box" : type === intervalEnvelope ? "protected-interval" :
    type === protectedLinkedChartEnvelope ? "protected-linked" :
    type === protectedPairedChartEnvelope ? "protected-paired" : undefined;
}

/** A discriminant only. Consumers must use the full private reader before using a protected body. */
export function isProtectedChartWorkEnvelope(input: unknown): boolean {
  return envelopeKind(input) !== undefined;
}

export function protectedChartWorkKind(text: unknown) {
  if (typeof text !== "string") return;
  try { return envelopeKind(readDocumentJson(text)); }
  catch { return; } // Legacy invalid bodies still go through their original validators.
}

export function isProtectedChartWorkText(text: unknown): text is string {
  return protectedChartWorkKind(text) !== undefined;
}

/** Read protection only, leaving historical ordinary files to their existing path. */
export function readChartWorkProtection(text: unknown): ProtectedChartWorkDocument | undefined {
  if (typeof text !== "string") return;
  const kind = protectedChartWorkKind(text);
  if (kind === "protected-box") return readProtectedBoxDocument(text);
  if (kind === "protected-interval") return readProtectedIntervalDocument(text);
  if (kind === "protected-linked") return readProtectedLinkedDocument(text);
  if (kind === "protected-paired") return readProtectedPairedDocument(text);
}

/** Only for an explicitly joined private work library, never a portable import. */
export function readChartWorkDocument(text: string): ChartWorkDocument {
  const protectedDocument = readChartWorkProtection(text);
  if (protectedDocument?.type === boxEnvelope) {
    return { kind: "protected-box", visual: projectPublicBoxDocument(protectedDocument), protectedDocument };
  }
  if (protectedDocument?.type === intervalEnvelope) {
    return { kind: "protected-interval", visual: projectPublicIntervalDocument(protectedDocument), protectedDocument };
  }
  if (protectedDocument?.type === protectedLinkedChartEnvelope) {
    const spec = projectPublicLinkedDocument(protectedDocument);
    const visual = { spec, appearance: { ...defaultChartAppearance,
      ...(spec.x.unit || spec.y.unit ? { showRegisteredAxisUnits: true as const } : {}) } };
    return { kind: "protected-linked", visual, protectedDocument };
  }
  if (protectedDocument?.type === protectedPairedChartEnvelope) {
    return { kind: "protected-paired", visual: projectPublicPairedDocument(protectedDocument), protectedDocument };
  }
  return { kind: "ordinary", visual: readChartDocument(text) };
}

export function serializeChartWorkProtection(document: ProtectedChartWorkDocument): string {
  return document.type === boxEnvelope ? serializeProtectedBoxDocument(document) :
    document.type === intervalEnvelope ? serializeProtectedIntervalDocument(document) :
    document.type === protectedPairedChartEnvelope ? serializeProtectedPairedDocument(document) : serializeProtectedLinkedDocument(document);
}

/** WorkStore normalization. Use the ordinary chart serializer for portable output. */
export function normalizeChartWorkDocument(text: string): string {
  const protection = readChartWorkProtection(text);
  return protection ? serializeChartWorkProtection(protection) : serializeChartDocument(readChartDocument(text));
}

export class ProtectedChartWorkConflict extends Error {}
export class ProtectedIntervalChartWorkConflict extends ProtectedChartWorkConflict {}
export class ProtectedLinkedChartWorkConflict extends ProtectedChartWorkConflict {}
export class ProtectedPairedChartWorkConflict extends ProtectedChartWorkConflict {}

function bindingsById(document: ProtectedBoxDocument) {
  return new Map(document.privateOrigin.rows.map(row => [row.targetRowId, row]));
}

function exactOrigin(before: ProtectedBoxDocument, after: ProtectedBoxDocument): boolean {
  const a = before.privateOrigin, b = after.privateOrigin;
  if (!sameDocumentValue(a.source, b.source) || !sameDocumentValue(a.sourceColumns, b.sourceColumns)) return false;
  const bindings = bindingsById(before);
  return bindings.size === b.rows.length && b.rows.every(row => sameDocumentValue(bindings.get(row.targetRowId), row));
}

/** No upgrade/downgrade, row replacement, or changed interpretation on an existing ID. */
export function assertChartWorkOriginUnchanged(before: ProtectedChartWorkDocument | undefined,
  after: ProtectedChartWorkDocument | undefined): void {
  if (before?.type === protectedPairedChartEnvelope || after?.type === protectedPairedChartEnvelope) {
    if (before?.type !== protectedPairedChartEnvelope || after?.type !== protectedPairedChartEnvelope) {
      throw new ProtectedPairedChartWorkConflict("不能替换或移除既有配对原值保护。");
    }
    try { assertProtectedPairedUpdate(before, after); }
    catch { throw new ProtectedPairedChartWorkConflict("只允许改两端原值，不能换轴、改原行或改绑定来源。"); }
    return;
  }
  if (before?.type === protectedLinkedChartEnvelope || after?.type === protectedLinkedChartEnvelope) {
    if (before?.type !== protectedLinkedChartEnvelope || after?.type !== protectedLinkedChartEnvelope) {
      throw new ProtectedLinkedChartWorkConflict("不能升级旧图表、换格式或移除原档位连线保护。");
    }
    try { assertProtectedLinkedUpdate(before, after); }
    catch { throw new ProtectedLinkedChartWorkConflict("只允许改原始 X/Y 数值，不能改原序、样本、轴、作者或来源绑定。"); }
    return;
  }
  if (before?.type === intervalEnvelope || after?.type === intervalEnvelope) {
    if (before?.type !== intervalEnvelope || after?.type !== intervalEnvelope) {
      throw new ProtectedIntervalChartWorkConflict("已有图表不能更换私有区间格式，也不能移除区间保护。");
    }
    try { assertProtectedIntervalUpdate(before, after); }
    catch (issue) {
      if (issue instanceof TypeError) throw new ProtectedIntervalChartWorkConflict(issue.message);
      throw issue;
    }
    return;
  }
  if (!before && !after) return;
  if (!before || !after || !exactOrigin(before, after)) {
    throw new ProtectedChartWorkConflict("不能改绑或移除原箱线来源，也不能将已有图表升级成保护副本。");
  }
  const { title: _beforeTitle, rows: beforeRows, ...original } = before.document.spec;
  const { title: _afterTitle, rows: afterRows, ...next } = after.document.spec;
  void _beforeTitle; void _afterTitle;
  const identities = new Map(beforeRows.map(({ targetRowId, value }) => [targetRowId, [value.name, value.provider]]));
  if (!sameDocumentValue(original, next) || afterRows.length !== identities.size ||
      afterRows.some(({ targetRowId, value }) => !sameDocumentValue(identities.get(targetRowId), [value.name, value.provider]))) {
    throw new ProtectedChartWorkConflict("不能改写原箱线的指标、尾须或原行身份。可修改标题、合法五数及不绑定来源的外观。");
  }
}

type SourceHead = { id: string; version: number; body: Record<string, unknown> };

/** Verify a new copy against the exact live source body selected by the store in its write transaction. */
export function assertNewProtectedChartWork(target: ProtectedChartWorkDocument, library: unknown, head: SourceHead | null,
  linkedHash?: (bytes: Uint8Array) => string): void {
  if (target.type === protectedPairedChartEnvelope) {
    throw new ProtectedPairedChartWorkConflict("原生配对初建需要专用事务证明。");
  }
  const source = target.privateOrigin.source;
  const Conflict = target.type === intervalEnvelope ? ProtectedIntervalChartWorkConflict :
    target.type === protectedLinkedChartEnvelope ? ProtectedLinkedChartWorkConflict : ProtectedChartWorkConflict;
  if (!validId(library) || library !== source.library || !head || head.id !== source.id ||
      head.version !== source.version || head.body.id !== source.id || head.body.kind !== "matrix" ||
      typeof head.body.document !== "string") {
    throw new Conflict("来源库、原矩阵或版本已变化；请重新核对并选择，未创建副本。");
  }
  if (target.type === protectedLinkedChartEnvelope) {
    try {
      if (!linkedHash) throw new TypeError("缺少同步原文件核对。");
      verifyNewProtectedLinkedDocumentSync(target, {
        library, id: source.id, version: head.version, raw: head.body.document,
      }, linkedHash);
    } catch {
      throw new ProtectedLinkedChartWorkConflict("活动原档位矩阵无法核对原字节、完整系列、坐标或稳定身份；未创建。");
    }
    return;
  }
  if (target.type === intervalEnvelope) {
    let expected: ProtectedIntervalDocument;
    try {
      const { draft, intervalTransfer } = readIntervalMatrixWorkDocument(head.body.document);
      expected = createProtectedIntervalDocument({ ...draft, intervalTransfer }, source,
        target.privateOrigin.rows.map(row => row.sourceRowId), target.document.appearance);
    } catch {
      throw new ProtectedIntervalChartWorkConflict("原区间矩阵不能还原所选的稳定行及原始角色；未创建副本。");
    }
    if (!sameDocumentValue(expected, target)) {
      throw new ProtectedIntervalChartWorkConflict("副本原值、原名次或行列映射与当前原区间矩阵不一致；未创建。");
    }
    return;
  }
  let expected: ProtectedBoxDocument;
  try {
    expected = createProtectedBoxDocument(readMatrixFile(head.body.document), source,
      target.privateOrigin.rows.map(row => row.sourceRowId), target.document.appearance);
  } catch {
    throw new ProtectedChartWorkConflict("当前原矩阵不能还原所选箱线来源；未创建副本。");
  }
  if (!sameDocumentValue(expected, target)) {
    throw new ProtectedChartWorkConflict("原矩阵不能核准此箱线内容或行映射；未创建副本。");
  }
}
