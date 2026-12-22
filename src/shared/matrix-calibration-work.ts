import { isCalibrationSnapshotEnvelope, readCalibrationSnapshot, serializeCalibrationSnapshot,
  type CalibrationCopySource, type CalibrationSnapshot } from "./charts/calibration-snapshot";
import { calibrationSourceBytes } from "./charts/calibration-snapshot-source";
import { readDocumentJson } from "./document-json";

export const calibrationMatrixWorkMode = "calibration-v1";
export const calibrationGalleryWorkPrefix = "work-calibration-";
export const calibrationGalleryOperationPrefix = "gallery-calibration-";
const digestPattern = /^[a-f0-9]{64}$/;

export interface CalibrationMatrixWorkDocument extends CalibrationSnapshot {
  origin: CalibrationSnapshot["origin"] & { source: CalibrationCopySource & { rawSha256: string } };
}

/** Fingerprint bytes as saved, including a BOM, not a normalized chart or re-serialized projection. */
export function calibrationSourceUtf8(raw: string): Uint8Array {
  const bytes = new TextEncoder().encode(raw);
  if (bytes.length > calibrationSourceBytes || new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes) !== raw) {
    throw new TypeError("原校准图不是可逐字核对的 UTF-8，或超过完整原图上限。");
  }
  return bytes;
}

export function isCalibrationMatrixWorkText(text: unknown): text is string {
  if (typeof text !== "string") return false;
  try { return isCalibrationSnapshotEnvelope(readDocumentJson(text)); }
  catch { return false; }
}

export function readCalibrationMatrixWorkDocument(text: string): CalibrationMatrixWorkDocument {
  const snapshot = readCalibrationSnapshot(text);
  const source = snapshot.origin.source, rawSha256 = source.rawSha256;
  if (!rawSha256 || !digestPattern.test(rawSha256)) throw new TypeError("校准库作品缺少原始 UTF-8 字节证明。");
  return { ...snapshot, origin: { ...snapshot.origin, source: { ...source, rawSha256 } } };
}

export function normalizeCalibrationMatrixWorkDocument(text: string): string {
  return serializeCalibrationSnapshot(readCalibrationMatrixWorkDocument(text));
}

/** Bind the resulting deterministic target to the exact source, chosen cohorts and first private document. */
export function calibrationGalleryTargetInput(document: string): string {
  return JSON.stringify(["gallery-calibration-matrix-v1", document]);
}

export function calibrationGalleryTokens(digest: string | null): { id: string; operationId: string } {
  if (!digest || !digestPattern.test(digest)) throw new TypeError("无法核定校准原观测副本的标识。");
  return { id: calibrationGalleryWorkPrefix + digest, operationId: calibrationGalleryOperationPrefix + digest };
}
