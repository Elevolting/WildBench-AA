import { readBenchmarkParticipant, sameBenchmarkParticipant, type BenchmarkParticipant } from "./benchmark-participant";
import type { EvaluationRecord } from "./evaluation-record";
import type { RankedModel, RankingDataset } from "./ranking";

export interface SourceMeasurement {
  /** Optional on legacy records. Never infer this binding from the current row. */
  participant?: BenchmarkParticipant;
  evaluation?: EvaluationRecord;
  score: number;
  cost: number | null;
  source: string;
  sourceUrl: string;
  ci?: number;
  votes?: number;
  estimate?: number;
  low?: number;
  high?: number;
}

export type MeasurementIdentity = Pick<RankedModel, "name" | "provider" | "endpoint" | "serviceTier" | "participant">;
export const manualSource = "手动录入数据";
export const mixedSource = "原榜数据与用户导入数据";

function identityOf(row: MeasurementIdentity): MeasurementIdentity {
  return {
    name: row.name, provider: row.provider,
    ...(row.participant && {participant:readBenchmarkParticipant(row.participant)}),
    ...(row.endpoint === undefined ? {} : { endpoint: row.endpoint }),
    ...(row.serviceTier === undefined ? {} : { serviceTier: row.serviceTier }),
  };
}

export function sameMeasurementIdentity(row: RankedModel, identity: MeasurementIdentity): boolean {
  if (row.participant || identity.participant) return sameBenchmarkParticipant(row.participant, identity.participant) &&
    row.endpoint === identity.endpoint && row.serviceTier === identity.serviceTier;
  return row.name === identity.name && row.provider === identity.provider &&
    row.endpoint === identity.endpoint && row.serviceTier === identity.serviceTier;
}

function label(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

/** Legacy catalog fallbacks and built-in URLs have no participant recipe or measured run. */
export function hasParticipantBinding(row:Pick<RankedModel,"participant"|"originalIdentity"|"originalMeasurement">):boolean {
  return Boolean(row.participant || row.originalIdentity?.participant || row.originalMeasurement?.participant);
}

export function hasIdentityChange(row: RankedModel): boolean {
  const before = row.originalIdentity;
  if (row.originalMeasurement && !sameBenchmarkParticipant(row.participant, row.originalMeasurement.participant)) return true;
  if (before && (before.participant || row.participant)) return !sameMeasurementIdentity(row,before);
  return before !== undefined && (label(before.name) !== label(row.name) || label(before.provider) !== label(row.provider) ||
    before.endpoint !== row.endpoint || before.serviceTier !== row.serviceTier);
}

export function hasMeasurementEdit(row: RankedModel): boolean {
  const origin = row.originalMeasurement;
  return origin !== undefined && (row.score !== origin.score || row.cost !== origin.cost);
}

export function applyMeasurement(row: RankedModel, origin: SourceMeasurement): RankedModel {
  const current = { ...row, originalMeasurement: origin };
  delete current.ci;
  delete current.votes;
  if (current.originalIdentity && sameMeasurementIdentity(current, current.originalIdentity)) delete current.originalIdentity;
  if (current.score === origin.score && !hasIdentityChange(current)) {
    if (origin.ci !== undefined) current.ci = origin.ci;
    if (origin.votes !== undefined) current.votes = origin.votes;
  }
  return current;
}

function currentMeasurement(row: RankedModel, source: string, sourceUrl: string): SourceMeasurement {
  return {
    score: row.score, cost: row.cost, source, sourceUrl,
    ...(row.participant && {participant:readBenchmarkParticipant(row.participant)}),
    ...(row.ci === undefined ? {} : { ci: row.ci }),
    ...(row.votes === undefined ? {} : { votes: row.votes }),
  };
}

export function retainMeasurement(row: RankedModel, source: string, sourceUrl: string): RankedModel {
  if (row.originalMeasurement) return row;
  return applyMeasurement(row, currentMeasurement(row, source, sourceUrl));
}

export function preserveMeasurement(
  before: RankedModel, next: RankedModel, dataset: Pick<RankingDataset, "source" | "sourceUrl">,
): RankedModel {
  const origin = before.originalMeasurement ?? next.originalMeasurement;
  const identity = before.originalIdentity ?? before;
  const different = !sameMeasurementIdentity(next, identity);
  if (!origin && !different && before.score === next.score && before.cost === next.cost) return next;
  const current = different ? { ...next, originalIdentity: identityOf(identity) } : next;
  return applyMeasurement(current, origin ?? currentMeasurement(before, dataset.source, dataset.sourceUrl));
}
