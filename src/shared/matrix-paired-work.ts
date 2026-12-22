import { readDocumentJson, sameDocumentValue } from "./document-json";
import { assertProtectedPairedMatrixOriginUnchanged, readProtectedPairedMatrix, serializeProtectedPairedMatrix,
  type ProtectedPairedMatrix } from "./charts/paired-matrix-copy";

export const pairedMatrixWorkEnvelope = "wildbench-protected-paired-matrix";
export const pairedMatrixWorkMode = "paired-v1";

export class PairedMatrixWorkConflict extends Error {}

export function isPairedMatrixWorkEnvelope(input: unknown): boolean {
  return input !== null && typeof input === "object" && !Array.isArray(input) &&
    Object.hasOwn(input, "type") && (input as { type: unknown }).type === pairedMatrixWorkEnvelope;
}

export function isPairedMatrixWorkText(text: unknown): text is string {
  if (typeof text !== "string") return false;
  try { return isPairedMatrixWorkEnvelope(readDocumentJson(text)); }
  catch { return false; }
}

export function normalizePairedMatrixWorkDocument(text: string): string {
  return serializeProtectedPairedMatrix(readProtectedPairedMatrix(text));
}

/** Only the two existing raw cells per row can change in the first dedicated
 * production lane. Layout, row order, axes and private provenance stay fixed.
 */
export function assertPairedMatrixWorkUnchanged(before: ProtectedPairedMatrix | undefined, after: ProtectedPairedMatrix | undefined) {
  if (!before && !after) return;
  if (!before || !after) throw new PairedMatrixWorkConflict("既有配对草案不能改用普通格式，也不能将旧图改绑为受保护配对。");
  try { assertProtectedPairedMatrixOriginUnchanged(before, after); }
  catch { throw new PairedMatrixWorkConflict("原配对来源、左右端及行身份不能修改。"); }
  const structure = (input: ProtectedPairedMatrix) => ({ ...input.draft,
    spec: { ...input.draft.spec, rows: input.draft.spec.rows.map(({ values, ...identity }) => { void values; return identity; }) },
  });
  if (!sameDocumentValue(structure(before), structure(after))) {
    throw new PairedMatrixWorkConflict("受保护配对只允许编辑左右端原数；不能更改外观、顺序或其他设置。");
  }
}
