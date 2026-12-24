import type { JsonValue } from "./document-json";
import { isIntervalMatrixWorkEnvelope } from "./matrix-interval-work";
import { isTimelineSnapshotEnvelope } from "./matrix-timeline-snapshot";
import { isLinkedMatrixWorkEnvelope } from "./matrix-linked-work";
import { isCalibrationSnapshotEnvelope } from "./charts/calibration-snapshot";
import { isPairedMatrixWorkEnvelope } from "./matrix-paired-work";
import { isQuarterMatrixWorkEnvelope } from "./matrix-quarter-work";
import { isRawMetricMatrixWorkEnvelope } from "./charts/raw-metric-matrix-work";
import { isPersonalityMatrixEnvelope } from "./matrix-personality-work";
import { isBenchmarkEditionMatrixWorkEnvelope } from "./matrix-benchmark-edition-work";

export type PrivateMatrixKind = "interval" | "timeline" | "linked" | "calibration" | "paired"
  | "quarter" | "rawMetric" | "personality" | "benchmarkEdition";

/** Inspect the envelope once. Only the selected codec can validate the complete document. */
export function privateMatrixKind(text: unknown): PrivateMatrixKind | undefined {
  if (typeof text !== "string") return undefined;
  let value: JsonValue;
  try {
    value = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch (error) {
    // Syntax errors are reported by the ordinary document reader.
    if (error instanceof SyntaxError) return undefined;
    throw error;
  }
  return privateMatrixEnvelopeKind(value);
}

export function privateMatrixEnvelopeKind(value: JsonValue): PrivateMatrixKind | undefined {
  if (isIntervalMatrixWorkEnvelope(value)) return "interval";
  if (isTimelineSnapshotEnvelope(value)) return "timeline";
  if (isLinkedMatrixWorkEnvelope(value)) return "linked";
  if (isCalibrationSnapshotEnvelope(value)) return "calibration";
  if (isPairedMatrixWorkEnvelope(value)) return "paired";
  if (isQuarterMatrixWorkEnvelope(value)) return "quarter";
  if (isRawMetricMatrixWorkEnvelope(value)) return "rawMetric";
  if (isPersonalityMatrixEnvelope(value)) return "personality";
  if (isBenchmarkEditionMatrixWorkEnvelope(value)) return "benchmarkEdition";
}
