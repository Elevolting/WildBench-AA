import { readDocumentJson } from "./document-json";
import { isRawMetricMatrixWorkEnvelope, readRawMetricMatrixWorkDocument, writeRawMetricMatrixWorkDocument,
  type RawMetricMatrixWorkDocument } from "./charts/raw-metric-matrix-work";

export const rawMetricMatrixEnvelopeType = "wildbench-raw-metric-matrix-work" satisfies RawMetricMatrixWorkDocument["type"];
export const rawMetricMatrixWorkMode = "raw-metric-v1";
export const rawMetricMatrixWorkPrefix = "raw-metric-work-";
export const rawMetricMatrixOperationPrefix = "gallery-raw-metric-";

export class RawMetricMatrixSourceConflict extends Error {}

export function isRawMetricMatrixWorkText(text: unknown): text is string {
  if (typeof text !== "string") return false;
  try { return isRawMetricMatrixWorkEnvelope(readDocumentJson(text)); } catch { return false; }
}

export function normalizeRawMetricMatrixWorkDocument(text: string): string {
  return writeRawMetricMatrixWorkDocument(readRawMetricMatrixWorkDocument(text));
}

/** Deterministic by the verified original bytes and selected stable cohort,
 * not the current edited cells, cursor order or display calculations. */
export function rawMetricMatrixTargetInput(document: RawMetricMatrixWorkDocument): string {
  const { kind, source, rows } = document;
  return JSON.stringify(["gallery-raw-metric-v1", kind, source.library, source.id, source.version, source.rawSha256,
    rows.map(row => row.sourceIndex)]);
}

export function rawMetricMatrixTokens(hash: string) {
  if (!/^[a-f0-9]{64}$/.test(hash)) throw new TypeError("原值副本缺少独立可核对的标识。");
  return { id: rawMetricMatrixWorkPrefix + hash, operationId: rawMetricMatrixOperationPrefix + hash };
}
