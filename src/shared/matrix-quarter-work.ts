import { readDocumentJson } from "./document-json";
import { quarterSnapshotType, readQuarterSnapshot, serializeQuarterSnapshot,
  type QuarterCopySource, type QuarterSnapshot } from "./charts/quarter-snapshot";

export const quarterMatrixWorkMode = "quarter-v1";
export const quarterGalleryWorkPrefix = "work-quarter-";
export const quarterGalleryOperationPrefix = "gallery-quarter-";
const digestPattern = /^[a-f0-9]{64}$/;

export interface QuarterMatrixWorkDocument extends QuarterSnapshot {
  origin: QuarterSnapshot["origin"] & { source: QuarterCopySource & { rawSha256: string } };
}

export function isQuarterMatrixWorkEnvelope(input: unknown): boolean {
  return input !== null && typeof input === "object" && !Array.isArray(input) &&
    Object.hasOwn(input, "type") && (input as { type: unknown }).type === quarterSnapshotType;
}

export function isQuarterMatrixWorkText(text: unknown): text is string {
  if (typeof text !== "string") return false;
  try { return isQuarterMatrixWorkEnvelope(readDocumentJson(text)); }
  catch { return false; }
}

export function readQuarterMatrixWorkDocument(text: string): QuarterMatrixWorkDocument {
  const snapshot = readQuarterSnapshot(text);
  const source = snapshot.origin.source, rawSha256 = source.rawSha256;
  if (!rawSha256 || !digestPattern.test(rawSha256)) throw new TypeError("季度库作品缺少原始 UTF-8 字节证明。");
  return { ...snapshot, origin: { ...snapshot.origin, source: { ...source, rawSha256 } } };
}

export function normalizeQuarterMatrixWorkDocument(text: string): string {
  return serializeQuarterSnapshot(readQuarterMatrixWorkDocument(text));
}

/** In the first revision, the canonical scoped snapshot binds both the destination and the operation. */
export function quarterGalleryTargetInput(document: string): string {
  return JSON.stringify(["gallery-quarter-matrix-v1", document]);
}

export function quarterGalleryTokens(digest: string | null): { id: string; operationId: string } {
  if (!digest || !digestPattern.test(digest)) throw new TypeError("无法核定季度原观测副本的标识。");
  return { id: quarterGalleryWorkPrefix + digest, operationId: quarterGalleryOperationPrefix + digest };
}
