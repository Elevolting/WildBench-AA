import { readDocumentJson } from "./document-json";
import { readPersonalityRawMatrixWork, writePersonalityRawMatrixWork,
  type PersonalityRawMatrixWork } from "./charts/personality-raw-matrix-work";

export const personalityMatrixEnvelopeType = "wildbench-personality-matrix-work";
export const personalityMatrixWorkMode = "personality-v1";
export const personalityGalleryWorkPrefix = "work-personality-";
export const personalityGalleryOperationPrefix = "gallery-personality-";

export class PersonalityMatrixSourceConflict extends Error {}

export function isPersonalityMatrixEnvelope(input: unknown): boolean {
  return input !== null && typeof input === "object" && !Array.isArray(input) && Object.hasOwn(input, "type") &&
    (input as { type: unknown }).type === personalityMatrixEnvelopeType;
}

export function isPersonalityMatrixWorkText(text: unknown): text is string {
  if (typeof text !== "string") return false;
  try { return isPersonalityMatrixEnvelope(readDocumentJson(text)); }
  catch { return false; }
}

export function normalizePersonalityMatrixWorkDocument(text: string): string {
  return writePersonalityRawMatrixWork(readPersonalityRawMatrixWork(text));
}

/** Identity is source and chosen private view, never edited values. The exact
 * source and whole initial body are separately verified in the write transaction. */
export function personalityGalleryTargetInput(document: PersonalityRawMatrixWork): string {
  const { source, view, draft } = document;
  return JSON.stringify(["gallery-personality-origin-v1", source.library, source.id, source.version, source.rawSha256,
    draft.spec.kind, view.kind, view.kind === "fingerprint" ? [view.rowId] :
      view.kind === "trait-elo" ? [view.firstRowId, view.secondRowId] : []]);
}

export function personalityGalleryTokens(hash: string): { id: string; operationId: string } {
  if (!/^[0-9a-f]{64}$/.test(hash)) throw new TypeError("无法确定人格原值副本的专用身份。");
  return { id: personalityGalleryWorkPrefix + hash, operationId: personalityGalleryOperationPrefix + hash };
}
