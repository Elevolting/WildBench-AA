import { readIntervalMatrixWorkDocument, intervalMatrixWorkMode } from '../../shared/matrix-interval-work'
import { readTimelineSnapshotCodec } from '../../shared/matrix-timeline-snapshot'
import { readLinkedMatrixWorkDocument, linkedMatrixWorkMode } from '../../shared/matrix-linked-work'
import { readCalibrationMatrixWorkDocument, calibrationMatrixWorkMode } from '../../shared/matrix-calibration-work'
import { readProtectedPairedMatrix } from '../../shared/charts/paired-matrix-copy'
import { readPersonalityRawMatrixWork } from '../../shared/charts/personality-raw-matrix-work'
import { readBenchmarkEditionMatrixWork } from '../../shared/charts/benchmark-edition-matrix-work'
import { readQuarterMatrixWorkDocument, quarterMatrixWorkMode } from '../../shared/matrix-quarter-work'
import { validId } from '../../shared/work-library'
import { libraryIdentity } from './identity'
import { readRawMetricMatrixWorkDocument } from '../../shared/charts/raw-metric-matrix-work'
import { type Snapshot } from './revisions'
import { privateMatrixKind, type PrivateMatrixKind } from '../../shared/matrix-work-kind'
import { timelineMatrixWorkMode } from '../../shared/matrix-timeline-work'
import { pairedMatrixWorkMode } from '../../shared/matrix-paired-work'
import { rawMetricMatrixWorkMode } from '../../shared/matrix-raw-metric-work'
import { personalityMatrixWorkMode } from '../../shared/matrix-personality-work'
import { benchmarkEditionMatrixWorkMode } from '../../shared/matrix-benchmark-edition-work'
import type { WorkStore } from './store'

export class LinkedMatrixRestoreRequired extends Error {}
export class LinkedMatrixPublicationUnsupported extends Error {}
export class CalibrationMatrixRestoreRequired extends Error {}
export class CalibrationMatrixPublicationUnsupported extends Error {}
export class PairedMatrixRestoreRequired extends Error {}
export class PairedMatrixPublicationUnsupported extends Error {}
export class QuarterMatrixRestoreRequired extends Error {}
export class QuarterMatrixPublicationUnsupported extends Error {}
export class RawMetricMatrixRestoreRequired extends Error {}
export class RawMetricMatrixPublicationUnsupported extends Error {}
export class PersonalityMatrixRestoreRequired extends Error {}
export class PersonalityMatrixPublicationUnsupported extends Error {}
export class BenchmarkEditionMatrixRestoreRequired extends Error {}
export class BenchmarkEditionMatrixPublicationUnsupported extends Error {}

export const matrixAccess = {
  interval: { mode: intervalMatrixWorkMode, code: 'INTERVAL' },
  timeline: { mode: timelineMatrixWorkMode, code: 'TIMELINE' },
  linked: { mode: linkedMatrixWorkMode, code: 'LINKED',
    restore: LinkedMatrixRestoreRequired, publish: LinkedMatrixPublicationUnsupported },
  calibration: { mode: calibrationMatrixWorkMode, code: 'CALIBRATION',
    restore: CalibrationMatrixRestoreRequired, publish: CalibrationMatrixPublicationUnsupported },
  paired: { mode: pairedMatrixWorkMode, code: 'PAIRED',
    restore: PairedMatrixRestoreRequired, publish: PairedMatrixPublicationUnsupported },
  quarter: { mode: quarterMatrixWorkMode, code: 'QUARTER',
    restore: QuarterMatrixRestoreRequired, publish: QuarterMatrixPublicationUnsupported },
  rawMetric: { mode: rawMetricMatrixWorkMode, code: 'RAW_METRIC',
    restore: RawMetricMatrixRestoreRequired, publish: RawMetricMatrixPublicationUnsupported },
  personality: { mode: personalityMatrixWorkMode, code: 'PERSONALITY',
    restore: PersonalityMatrixRestoreRequired, publish: PersonalityMatrixPublicationUnsupported },
  benchmarkEdition: { mode: benchmarkEditionMatrixWorkMode, code: 'BENCHMARK_EDITION',
    restore: BenchmarkEditionMatrixRestoreRequired, publish: BenchmarkEditionMatrixPublicationUnsupported },
} as const

export function matrixKindOf(body: Snapshot['body'] | undefined) {
  return body?.kind === 'matrix' ? privateMatrixKind(body.document) : undefined
}

export function scopedMatrix(kind: PrivateMatrixKind | undefined) {
  return kind && kind !== 'interval' && kind !== 'timeline' ? matrixAccess[kind] : undefined
}

export interface PrivateMatrix {
  interval?: ReturnType<typeof readIntervalMatrixWorkDocument>
  timeline?: ReturnType<typeof readTimelineSnapshotCodec>
  linked?: ReturnType<typeof readLinkedMatrixWorkDocument>
  calibration?: ReturnType<typeof readCalibrationMatrixWorkDocument>
  paired?: ReturnType<typeof readProtectedPairedMatrix>
  quarter?: ReturnType<typeof readQuarterMatrixWorkDocument>
  rawMetric?: ReturnType<typeof readRawMetricMatrixWorkDocument>
  personality?: ReturnType<typeof readPersonalityRawMatrixWork>
  benchmarkEdition?: ReturnType<typeof readBenchmarkEditionMatrixWork>
}

export function readPrivateMatrix(body: Snapshot['body'] | undefined): PrivateMatrix {
  return decodeMatrix(body?.document, matrixKindOf(body))
}

export function decodeMatrix(text: unknown, kind: PrivateMatrixKind | undefined): PrivateMatrix {
  if (typeof text !== 'string') return {}
  switch (kind) {
    case 'interval': return { interval: readIntervalMatrixWorkDocument(text) }
    case 'timeline': return { timeline: readTimelineSnapshotCodec(text) }
    case 'linked': return { linked: readLinkedMatrixWorkDocument(text) }
    case 'calibration': return { calibration: readCalibrationMatrixWorkDocument(text) }
    case 'paired': return { paired: readProtectedPairedMatrix(text) }
    case 'quarter': return { quarter: readQuarterMatrixWorkDocument(text) }
    case 'rawMetric': return { rawMetric: readRawMetricMatrixWorkDocument(text) }
    case 'personality': return { personality: readPersonalityRawMatrixWork(text) }
    case 'benchmarkEdition': return { benchmarkEdition: readBenchmarkEditionMatrixWork(text) }
    case undefined: return {}
  }
}

function matrixOwner(matrix: PrivateMatrix) {
  if (matrix.linked) return { rule: matrixAccess.linked, library: matrix.linked.source.library }
  if (matrix.calibration) return { rule: matrixAccess.calibration, library: matrix.calibration.origin.source.library }
  if (matrix.paired) return { rule: matrixAccess.paired, library: matrix.paired.privateOrigin.source.library }
  if (matrix.quarter) return { rule: matrixAccess.quarter, library: matrix.quarter.origin.source.library }
  if (matrix.rawMetric) return { rule: matrixAccess.rawMetric, library: matrix.rawMetric.source.library }
  if (matrix.personality) return { rule: matrixAccess.personality, library: matrix.personality.source.library }
  if (matrix.benchmarkEdition) return { rule: matrixAccess.benchmarkEdition, library: matrix.benchmarkEdition.source.library }
}

// A matching library ID alone does not prove that the full source document is valid.
export function matrixRestoreIssue(body: Snapshot['body'], library: string | undefined, kind: PrivateMatrixKind) {
  const rule = scopedMatrix(kind)
  if (!rule) return
  const issue = `PRIVATE_${rule.code}_RESTORE_REQUIRED`
  if (validId(library)) {
    try {
      if (matrixOwner(decodeMatrix(body.document, kind))?.library === library) return
    } catch {
      // An unreadable protected source cannot be rebound to a new workspace.
      return issue
    }
  }
  return issue
}

export function assertMatrixLibrary(matrix: PrivateMatrix, library: string | undefined, store: WorkStore) {
  const owner = matrixOwner(matrix)
  if (owner && (!validId(library) || owner.library !== library || libraryIdentity(store).id !== library)) {
    throw new owner.rule.restore()
  }
}
