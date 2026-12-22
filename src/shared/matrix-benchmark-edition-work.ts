import { readDocumentJson } from "./document-json";
import { benchmarkEditionMatrixType, readBenchmarkEditionMatrixWork, writeBenchmarkEditionMatrixWork,
  type BenchmarkEditionMatrixWork } from "./charts/benchmark-edition-matrix-work";

export const benchmarkEditionMatrixWorkMode = "benchmark-editions-v1";
export const benchmarkEditionGalleryWorkPrefix = "work-benchmark-editions-";
export const benchmarkEditionGalleryOperationPrefix = "gallery-benchmark-editions-";
const digest = /^[a-f0-9]{64}$/;

export function isBenchmarkEditionMatrixWorkEnvelope(value: unknown): boolean {
  return value !== null && typeof value === "object" && !Array.isArray(value) && Object.hasOwn(value, "type") &&
    (value as { type: unknown }).type === benchmarkEditionMatrixType;
}

export function isBenchmarkEditionMatrixWorkText(text: unknown): text is string {
  if (typeof text !== "string") return false;
  try { return isBenchmarkEditionMatrixWorkEnvelope(readDocumentJson(text)); }
  catch { return false; }
}

export function normalizeBenchmarkEditionMatrixWorkDocument(text: string): string {
  return writeBenchmarkEditionMatrixWork(readBenchmarkEditionMatrixWork(text));
}

/** Stable selection identity. The transaction separately verifies the entire initial document. */
export function benchmarkEditionGalleryTargetInput(work: BenchmarkEditionMatrixWork): string {
  const { source, editionOrdinals, pairs, rows } = work;
  return JSON.stringify(["gallery-benchmark-editions-matrix-v1", source.library, source.id, source.version, source.rawSha256,
    editionOrdinals, pairs.map(pair => pair.metricOrdinal), rows.map(row => row.rowOrdinal)]);
}

export function benchmarkEditionGalleryTokens(hash: string | null): { id: string; operationId: string } {
  if (!hash || !digest.test(hash)) throw new TypeError("无法核对评测版本并排副本的独立标识。");
  return { id: benchmarkEditionGalleryWorkPrefix + hash, operationId: benchmarkEditionGalleryOperationPrefix + hash };
}
