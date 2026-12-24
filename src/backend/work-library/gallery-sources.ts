import { assertChartWorkOriginUnchanged, assertNewProtectedChartWork, ProtectedPairedChartWorkConflict } from '../../shared/charts/chart-work-document'
import { protectedPairedChartEnvelope, verifyNewProtectedPairedChartSync } from '../../shared/charts/protected-paired-document'
import { intervalGalleryWorkDocument, readStrictIntervalGallerySource, type IntervalGallerySource } from '../../shared/charts/interval-gallery-copy-proof'
import { IntervalMatrixWorkConflict } from '../../shared/matrix-interval-work'
import { timelineGalleryDocument, TimelineMatrixWorkConflict, type TimelineGallerySource } from '../../shared/matrix-timeline-work'
import { LinkedMatrixWorkConflict, verifyNewLinkedMatrixWorkSync, type LinkedMatrixWorkDocument } from '../../shared/matrix-linked-work'
import { assertCalibrationSnapshotSource, CalibrationSourceConflict } from '../../shared/charts/calibration-snapshot'
import { calibrationSourceUtf8, type CalibrationMatrixWorkDocument } from '../../shared/matrix-calibration-work'
import { PairedMatrixWorkConflict } from '../../shared/matrix-paired-work'
import { verifyNewPersonalityRawMatrixWorkSync, type PersonalityRawMatrixWork } from '../../shared/charts/personality-raw-matrix-work'
import { personalityGalleryTargetInput, personalityGalleryTokens, PersonalityMatrixSourceConflict } from '../../shared/matrix-personality-work'
import { assertBenchmarkEditionMatrixSource, BenchmarkEditionSourceConflict, type BenchmarkEditionMatrixWork } from '../../shared/charts/benchmark-edition-matrix-work'
import { benchmarkEditionGalleryTargetInput, benchmarkEditionGalleryTokens } from '../../shared/matrix-benchmark-edition-work'
import { assertQuarterSnapshotSource, QuarterSourceConflict, serializeQuarterSnapshot } from '../../shared/charts/quarter-snapshot'
import { quarterGalleryTargetInput, quarterGalleryTokens, type QuarterMatrixWorkDocument } from '../../shared/matrix-quarter-work'
import { verifyPairedGalleryCreation } from '../../shared/charts/paired-gallery-copy-proof'
import { validId } from '../../shared/work-library'
import { verifyNewRawMetricMatrixWorkSync, type RawMetricMatrixWorkDocument } from '../../shared/charts/raw-metric-matrix-work'
import { RawMetricMatrixSourceConflict } from '../../shared/matrix-raw-metric-work'
import { createHash } from 'node:crypto'
import { type DatabaseSync } from './database'
import { fail } from './errors'
import { snapshot, type SaveRequest, type Snapshot } from './revisions'
import { privateChart } from './chart-protection'
import { type PrivateMatrix } from './matrix-protection'
import { type PreparedSave } from './prepare-save'

export function sha256(bytes: string | Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex')
}

function activeSource(db: DatabaseSync, source: { id: string; version: number }, kind: 'chart' | 'matrix') {
  if (!db.isTransaction) fail('INVALID')
  const row = db.prepare(`SELECT r.id,r.version,r.body FROM work_catalog c
    JOIN revisions r ON r.id=c.id AND r.version=c.version
    WHERE c.id=? AND c.version=? AND c.kind=? AND c.trashed=0
      AND c.version=(SELECT max(version) FROM revisions WHERE id=c.id)`).get(source.id, source.version, kind)
  if (!row) return null
  const item = snapshot(row, db)
  const { document } = item.body
  if (item.body.kind !== kind || typeof document !== 'string') return null
  return { ...item, body: { ...item.body, document } }
}

function assertActiveIntervalSource(db: DatabaseSync, source: IntervalGallerySource, axes: string, expected: string) {
  const active = activeSource(db, source, 'chart')
  if (!active) {
    throw new IntervalMatrixWorkConflict("原区间图已变更或不在活动目录；未创建副本。")
  }
  let rebuilt: string
  try {
    rebuilt = intervalGalleryWorkDocument(readStrictIntervalGallerySource(active.body.document), source, axes)
  } catch {
    throw new IntervalMatrixWorkConflict("原区间图无法核对该框选；未创建副本。")
  }
  if (rebuilt !== expected) throw new IntervalMatrixWorkConflict("副本与原区间记录不一致；未创建。")
}

function assertActiveTimelineSource(db: DatabaseSync, source: TimelineGallerySource, axes: string, expected: string) {
  const active = activeSource(db, source, 'chart')
  if (!active) {
    throw new TimelineMatrixWorkConflict("原时序图已变更或不在活动目录；未创建快照。")
  }
  let rebuilt: string
  try { rebuilt = timelineGalleryDocument(active.body.document, source, axes) }
  catch { throw new TimelineMatrixWorkConflict("不能从原图无损核对该 UTC 时刻；未创建快照。") }
  if (rebuilt !== expected) throw new TimelineMatrixWorkConflict("快照与原图的 UTC 原始记录不一致；未创建。")
}

function assertActiveLinkedSource(db: DatabaseSync, document: LinkedMatrixWorkDocument) {
  const source = document.source
  const active = activeSource(db, source, 'chart')
  if (!active) {
    throw new LinkedMatrixWorkConflict("原档位图已变更或不在活动目录；未创建副本。")
  }
  try {
    verifyNewLinkedMatrixWorkSync(document, { id: source.id, library: source.library, version: active.version,
      raw: active.body.document }, sha256)
  } catch {
    throw new LinkedMatrixWorkConflict("不能从活动原图核对完整连线、原始字节和最初坐标；未创建副本。")
  }
}

function assertActiveCalibrationSource(db: DatabaseSync, document: CalibrationMatrixWorkDocument, joinedWorkLibrary?: string) {
  const source = document.origin.source
  const head = activeSource(db, source, 'chart')
  try {
    if (!head ||
        sha256(calibrationSourceUtf8(head.body.document)) !== source.rawSha256) {
      throw new Error('source bytes changed')
    }
    assertCalibrationSnapshotSource(document, joinedWorkLibrary, { ...head, trashed: false })
  } catch {
    throw new CalibrationSourceConflict("不能从同库活动原图核对原始 UTF-8、完整校准队列或顺序；未创建副本。")
  }
}

function assertActiveRawMetricSource(db: DatabaseSync, document: RawMetricMatrixWorkDocument) {
  const { source } = document
  const active = activeSource(db, source, 'chart')
  if (!active) throw new RawMetricMatrixSourceConflict("来源图表已变化或不在活动目录，未创建副本。")
  try {
    verifyNewRawMetricMatrixWorkSync(document, { library: source.library, id: source.id, version: active.version,
      raw: active.body.document }, sha256)
  } catch {
    throw new RawMetricMatrixSourceConflict("不能从活动原图核对原始字节、选中行及原始列，未创建副本。")
  }
}

function assertActivePersonalitySource(db: DatabaseSync, document: PersonalityRawMatrixWork, id: string, operationId: string) {
  const { source } = document
  const tokens = personalityGalleryTokens(sha256(personalityGalleryTargetInput(document)))
  if (id !== tokens.id || operationId !== tokens.operationId || source.id === id) {
    throw new PersonalityMatrixSourceConflict("目标身份与原图及已确认的原模型选择不一致。")
  }
  const head = activeSource(db, source, 'chart')
  if (!head) {
    throw new PersonalityMatrixSourceConflict("来源不在当前库的活动目录，或其版本已改。")
  }
  try {
    verifyNewPersonalityRawMatrixWorkSync(document, { ...source, raw: head.body.document }, sha256)
  } catch {
    throw new PersonalityMatrixSourceConflict("不能核对活动原图的精确原字节、完整原池、原权重和明确选项。")
  }
}

function assertActiveBenchmarkEditionSource(db: DatabaseSync, document: BenchmarkEditionMatrixWork, id: string, operationId: string, joinedWorkLibrary?: string) {
  const source = document.source
  const tokens = benchmarkEditionGalleryTokens(sha256(benchmarkEditionGalleryTargetInput(document)))
  if (id !== tokens.id || operationId !== tokens.operationId || id === source.id) {
    throw new BenchmarkEditionSourceConflict("目标标识与同库原图、原定两版或已确认的完整框选不一致。")
  }
  const head = activeSource(db, source, 'chart')
  assertBenchmarkEditionMatrixSource(document, joinedWorkLibrary, head && { ...head, trashed: false }, sha256)
}

function assertActiveQuarterSource(db: DatabaseSync, document: QuarterMatrixWorkDocument, id: string, operationId: string, joinedWorkLibrary?: string) {
  const source = document.origin.source
  const input = quarterGalleryTargetInput(serializeQuarterSnapshot(document))
  const tokens = quarterGalleryTokens(sha256(new TextEncoder().encode(input)))
  if (id === source.id || id !== tokens.id || operationId !== tokens.operationId) {
    throw new QuarterSourceConflict("季度副本标识与活动原图、原始字节或完整组选取不一致。")
  }
  const head = activeSource(db, source, 'chart')
  assertQuarterSnapshotSource(document, joinedWorkLibrary, head && { ...head, trashed: false }, sha256)
}

export function verifyGalleryCreation(db: DatabaseSync, save: PreparedSave, currentChart: Snapshot | null) {
  const { sourceProof, timelineProof, pairedProof, request, protectedNext, protectedPaired, protectedLinked } = save
  const { library: joinedWorkLibrary } = save.options
  // An exact prior receipt above remains readable after the source moves.
  // A new copy is authorized only against the live native chart in this transaction.
  if (sourceProof) assertActiveIntervalSource(db, sourceProof.source, sourceProof.axes, sourceProof.expected)
  if (timelineProof) assertActiveTimelineSource(db, timelineProof.source, timelineProof.axes, timelineProof.expected)
  if (pairedProof) {
    const active = activeSource(db, pairedProof, 'chart')
    if (!active || !validId(joinedWorkLibrary)) {
      throw new PairedMatrixWorkConflict("原配对不在当前库的活动目录，或原版本已变化。")
    }
    try {
      verifyPairedGalleryCreation(joinedWorkLibrary, { library: joinedWorkLibrary, id: active.id, version: active.version,
        body: { id: active.id, kind: 'chart', document: active.body.document }, trashed: false },
        pairedProof, request, sha256)
    } catch {
      throw new PairedMatrixWorkConflict("待写配对与活动原图、原始字节或已确认左右框选不一致。")
    }
  }
  if (request.body.kind === 'chart') {
    // Guard in this transaction, including recovery (which calls save) and
    // other processes sharing the same workspace. Exact receipts above do
    // not require the source to still be the active version.
    if (currentChart) assertChartWorkOriginUnchanged(privateChart(currentChart.body), protectedNext)
    else if (protectedPaired) {
      const source = protectedPaired.privateOrigin.matrix
      const active = activeSource(db, source, 'matrix')
      if (!validId(joinedWorkLibrary) || !active) {
        throw new ProtectedPairedChartWorkConflict("配对矩阵已变化或不在原工作库活动目录，未创建。")
      }
      try {
        verifyNewProtectedPairedChartSync(joinedWorkLibrary, { library: joinedWorkLibrary, id: active.id,
          version: active.version, trashed: false, body: { id: active.id, kind: 'matrix', document: active.body.document } },
          request, sha256)
      } catch {
        throw new ProtectedPairedChartWorkConflict("无法复算当前配对矩阵原字节、完整左右、所选稳定行或初建目标，未创建。")
      }
    }
    else if (protectedNext && protectedNext.type !== protectedPairedChartEnvelope) {
      const source = protectedNext.privateOrigin.source
      const active = activeSource(db, source, 'matrix')
      assertNewProtectedChartWork(protectedNext, joinedWorkLibrary, active,
        protectedLinked ? sha256 : undefined)
    }
  }
}

export function verifyMatrixCreation(db: DatabaseSync, request: SaveRequest, matrix: PrivateMatrix, save?: PreparedSave) {
  const { id, operationId } = request
  const joinedWorkLibrary = save?.options.library
  const { interval, timeline, linked, calibration, paired, quarter, rawMetric, personality, benchmarkEdition } = matrix
  if (personality) {
    assertActivePersonalitySource(db, personality, id, operationId)
  } else if (benchmarkEdition) {
    assertActiveBenchmarkEditionSource(db, benchmarkEdition, id, operationId, joinedWorkLibrary)
  } else if (rawMetric) {
    assertActiveRawMetricSource(db, rawMetric)
  } else if (quarter) {
    assertActiveQuarterSource(db, quarter, id, operationId, joinedWorkLibrary)
  } else if (paired) {
    if (!save?.pairedProof) throw new PairedMatrixWorkConflict("新受保护配对须在事务内核准活动原图。")
  } else if (calibration) {
    assertActiveCalibrationSource(db, calibration, joinedWorkLibrary)
  } else if (linked) {
    assertActiveLinkedSource(db, linked)
  } else if (interval && !validId(joinedWorkLibrary)) {
    throw new IntervalMatrixWorkConflict("请明确加入工作库后创建私有区间矩阵。")
  } else if (timeline && !validId(joinedWorkLibrary)) {
    throw new TimelineMatrixWorkConflict("请明确加入工作库后创建私有时序快照。")
  }
}
