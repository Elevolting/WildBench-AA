import { privateDerivedHandoffBindingOf } from '../../shared/private-derived-handoff-binding'
import { gainOriginOf } from '../../shared/participant-gain-origin'
import { fixedOriginOf } from '../../shared/participant-fixed-origin'
import { type Context } from 'hono'
import { validId } from '../../shared/work-library'
import { intervalChartWorkHeader, intervalChartWorkMode, linkedChartWorkMode, pairedNativeChartWorkMode,
  protectedChartWorkKind, ProtectedChartWorkConflict, ProtectedIntervalChartWorkConflict,
  ProtectedLinkedChartWorkConflict, ProtectedPairedChartWorkConflict } from '../../shared/charts/chart-work-document'
import { intervalMatrixWorkHeader, IntervalMatrixWorkConflict } from '../../shared/matrix-interval-work'
import { TimelineMatrixWorkConflict } from '../../shared/matrix-timeline-work'
import { LinkedMatrixWorkConflict } from '../../shared/matrix-linked-work'
import { CalibrationSourceConflict } from '../../shared/charts/calibration-snapshot'
import { PairedMatrixWorkConflict } from '../../shared/matrix-paired-work'
import { personalityMatrixWorkMode, PersonalityMatrixSourceConflict } from '../../shared/matrix-personality-work'
import { benchmarkEditionMatrixWorkMode } from '../../shared/matrix-benchmark-edition-work'
import { BenchmarkEditionSourceConflict } from '../../shared/charts/benchmark-edition-matrix-work'
import { RawMetricMatrixSourceConflict } from '../../shared/matrix-raw-metric-work'
import { QuarterSourceConflict } from '../../shared/charts/quarter-snapshot'
import { type Snapshot } from './revisions'
import { type PrivateMatrixKind } from '../../shared/matrix-work-kind'
import { matrixAccess, matrixKindOf, scopedMatrix, matrixRestoreIssue } from './matrix-protection'
import { ProtectedIntervalRestoreRequired, ProtectedLinkedChartRestoreRequired,
  ProtectedPairedChartRestoreRequired, ProtectedPairedChartPublicationUnsupported,
  isProtectedPairedChartSnapshot, requiresProtectedPairedChartRestore, requiresProtectedLinkedChartRestore,
  requiresProtectedIntervalRestore } from './chart-protection'

function matrixAccessIssue(c: Context, body: Snapshot['body'], kind: PrivateMatrixKind | undefined) {
  const library = c.req.header("X-WildBench-Library");
  const handoff = privateDerivedHandoffBindingOf(body.document);
  if (handoff) {
    if (library !== handoff.library || body.id !== handoff.workId) return "LIBRARY_REQUIRED";
  } else {
    const gain = gainOriginOf(body.document);
    if (gain && library !== gain.baseline.record.source.library) return "LIBRARY_REQUIRED";
    const origin = fixedOriginOf(body.document);
    if (origin && library !== origin.source.library) return "LIBRARY_REQUIRED";
  }
  if (!kind) return;
  if (!validId(library)) return "LIBRARY_REQUIRED";
  const rule = matrixAccess[kind];
  if (c.req.header(intervalMatrixWorkHeader) !== rule.mode) return `PRIVATE_${rule.code}_WORK_REQUIRED`;
}

export function privateWorkIssue(c: Context, body: Snapshot["body"], kind: PrivateMatrixKind | undefined) {
  if (body.kind === "matrix") return matrixAccessIssue(c, body, kind);
  if (body.kind !== "chart") return;
  const chart = protectedChartWorkKind(body.document);
  if (chart && !validId(c.req.header("X-WildBench-Library"))) return "LIBRARY_REQUIRED";
  if (chart === "protected-interval" && c.req.header(intervalChartWorkHeader) !== intervalChartWorkMode) return "PRIVATE_INTERVAL_CHART_REQUIRED";
  if (chart === "protected-linked" && c.req.header(intervalChartWorkHeader) !== linkedChartWorkMode) return "PRIVATE_LINKED_CHART_REQUIRED";
  if (chart === "protected-paired" && c.req.header(intervalChartWorkHeader) !== pairedNativeChartWorkMode) return "PRIVATE_PAIRED_CHART_REQUIRED";
}

const chartRestore = [
  { check: requiresProtectedIntervalRestore, error: ProtectedIntervalRestoreRequired, code: "PRIVATE_INTERVAL_RESTORE_REQUIRED" },
  { check: requiresProtectedPairedChartRestore, error: ProtectedPairedChartRestoreRequired, code: "PRIVATE_PAIRED_CHART_RESTORE_REQUIRED" },
  { check: requiresProtectedLinkedChartRestore, error: ProtectedLinkedChartRestoreRequired, code: "PRIVATE_LINKED_CHART_RESTORE_REQUIRED" },
] as const;

export function privateHeadIssue(c: Context, head: Snapshot | null) {
  if (!head) return;
  const { body } = head;
  const library = c.req.header("X-WildBench-Library");
  const kind = matrixKindOf(body);
  const denied = privateWorkIssue(c, body, kind);
  if (denied) return denied;
  if (kind) return matrixRestoreIssue(body, library, kind);
  if (body.kind === "chart") return chartRestore.find(rule => rule.check(head, library))?.code;
}

export function exclusiveMatrixMismatch(c: Context, head: Snapshot) {
  const mode = c.req.header(intervalMatrixWorkHeader);
  if (mode === personalityMatrixWorkMode) return matrixKindOf(head.body) !== "personality";
  if (mode === benchmarkEditionMatrixWorkMode) return matrixKindOf(head.body) !== "benchmarkEdition";
  return false;
}

export function restrictedHistory(head: Snapshot | null) {
  if (head?.body.kind === "chart") {
    const kind = protectedChartWorkKind(head.body.document);
    return kind === "protected-linked" || kind === "protected-interval" || kind === "protected-paired";
  }
  const kind = matrixKindOf(head?.body);
  return kind !== undefined && kind !== "interval";
}

export function privateSourceCode(head: Snapshot | null) {
  return isProtectedPairedChartSnapshot(head) ? "PAIRED_CHART" : scopedMatrix(matrixKindOf(head?.body))?.code;
}

const sourceConflicts = [
  [PersonalityMatrixSourceConflict, "PERSONALITY_MATRIX_SOURCE_CONFLICT"],
  [BenchmarkEditionSourceConflict, "BENCHMARK_EDITION_MATRIX_SOURCE_CONFLICT"],
  [RawMetricMatrixSourceConflict, "RAW_METRIC_MATRIX_SOURCE_CONFLICT"],
  [QuarterSourceConflict, "QUARTER_MATRIX_SOURCE_CONFLICT"],
  [PairedMatrixWorkConflict, "PAIRED_MATRIX_SOURCE_CONFLICT"],
  [CalibrationSourceConflict, "CALIBRATION_MATRIX_SOURCE_CONFLICT"],
  [LinkedMatrixWorkConflict, "LINKED_MATRIX_SOURCE_CONFLICT"],
  [ProtectedLinkedChartWorkConflict, "LINKED_CHART_SOURCE_CONFLICT"],
  [ProtectedPairedChartWorkConflict, "PAIRED_CHART_SOURCE_CONFLICT"],
  [ProtectedIntervalChartWorkConflict, "INTERVAL_CHART_SOURCE_CONFLICT"],
  [ProtectedChartWorkConflict, "BOX_CHART_SOURCE_CONFLICT"],
  [TimelineMatrixWorkConflict, "TIMELINE_MATRIX_SOURCE_CONFLICT"],
  [IntervalMatrixWorkConflict, "INTERVAL_MATRIX_SOURCE_CONFLICT"],
] as const;

const scopedRules = Object.values(matrixAccess).filter(rule => "restore" in rule);

export function privateWriteFailure(c: Context, issue: Error) {
  const chart = chartRestore.find(rule => issue instanceof rule.error);
  if (chart) return c.json({ error: chart.code }, 403);
  const matrix = scopedRules.find(rule => issue instanceof rule.restore);
  if (matrix) return c.json({ error: `PRIVATE_${matrix.code}_RESTORE_REQUIRED` }, 403);
  const conflict = sourceConflicts.find(([type]) => issue instanceof type);
  if (conflict) return c.json({ error: conflict[1], message: issue.message }, 409);
}

export function publicationIssue(issue: unknown) {
  if (issue instanceof ProtectedPairedChartPublicationUnsupported) return "PRIVATE_PAIRED_CHART_PUBLICATION_UNSUPPORTED";
  const matrix = scopedRules.find(rule => issue instanceof rule.publish);
  if (matrix) return `PRIVATE_${matrix.code}_PUBLICATION_UNSUPPORTED`;
}
