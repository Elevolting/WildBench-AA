import { privateDerivedHandoffBindingOf, isPrivateDerivedHandoffId } from '../../shared/private-derived-handoff-binding'
import { ProtectedIntervalChartWorkConflict, ProtectedLinkedChartWorkConflict,
  ProtectedPairedChartWorkConflict, protectedLinkedChartEnvelope, protectedLinkedChartOperationPrefix,
  protectedLinkedChartTargetInput, protectedLinkedChartTokens, protectedLinkedChartWorkPrefix,
  serializeChartWorkProtection } from '../../shared/charts/chart-work-document'
import { protectedPairedChartEnvelope, protectedPairedChartOperationPrefix, protectedPairedChartWorkPrefix } from '../../shared/charts/protected-paired-document'
import { intervalGalleryAxesInput, intervalGalleryOperationPrefix, intervalGalleryTargetInput,
  intervalGalleryTokens, readIntervalGallerySource, type IntervalGallerySource } from '../../shared/charts/interval-gallery-copy-proof'
import { IntervalMatrixWorkConflict, writeIntervalMatrixWorkDocument } from '../../shared/matrix-interval-work'
import { serializeTimelineSnapshotCodec } from '../../shared/matrix-timeline-snapshot'
import { readTimelineGallerySource, timelineGalleryAxesInput, timelineGalleryOperationPrefix,
  timelineGalleryTargetInput, timelineGalleryTokens, TimelineMatrixWorkConflict, type TimelineGallerySource } from '../../shared/matrix-timeline-work'
import { linkedGalleryOperationPrefix, linkedGalleryTargetInput, linkedGalleryTokens,
  LinkedMatrixWorkConflict, writeLinkedMatrixWorkDocument } from '../../shared/matrix-linked-work'
import { CalibrationSourceConflict, serializeCalibrationSnapshot } from '../../shared/charts/calibration-snapshot'
import { calibrationGalleryOperationPrefix, calibrationGalleryTargetInput, calibrationGalleryTokens } from '../../shared/matrix-calibration-work'
import { PairedMatrixWorkConflict } from '../../shared/matrix-paired-work'
import { serializeProtectedPairedMatrix } from '../../shared/charts/paired-matrix-copy'
import { writePersonalityRawMatrixWork } from '../../shared/charts/personality-raw-matrix-work'
import { personalityGalleryOperationPrefix, personalityGalleryWorkPrefix, PersonalityMatrixSourceConflict } from '../../shared/matrix-personality-work'
import { BenchmarkEditionSourceConflict, writeBenchmarkEditionMatrixWork } from '../../shared/charts/benchmark-edition-matrix-work'
import { benchmarkEditionGalleryOperationPrefix, benchmarkEditionGalleryWorkPrefix } from '../../shared/matrix-benchmark-edition-work'
import { QuarterSourceConflict, serializeQuarterSnapshot } from '../../shared/charts/quarter-snapshot'
import { quarterGalleryOperationPrefix } from '../../shared/matrix-quarter-work'
import { pairedGalleryOperationPrefix, readPairedGallerySource, type PairedGallerySource } from '../../shared/charts/paired-gallery-copy-proof'
import { validId } from '../../shared/work-library'
import { libraryIdentity } from './identity'
import { writeRawMetricMatrixWorkDocument } from '../../shared/charts/raw-metric-matrix-work'
import { rawMetricMatrixOperationPrefix, RawMetricMatrixSourceConflict, rawMetricMatrixTargetInput,
  rawMetricMatrixTokens, rawMetricMatrixWorkPrefix } from '../../shared/matrix-raw-metric-work'
import { fail } from './errors'
import { bodyJSON, type SaveRequest } from './revisions'
import type { WorkStore } from './store'
import { ProtectedLinkedChartRestoreRequired, ProtectedPairedChartRestoreRequired, privateChart } from './chart-protection'
import { type PrivateMatrix, readPrivateMatrix, assertMatrixLibrary } from './matrix-protection'
import { sha256 } from './gallery-sources'

export interface SaveOptions {
  library?: string
  modelBatch?: string
  providerBatch?: string
  intervalSource?: IntervalGallerySource
  timelineSource?: TimelineGallerySource
  pairedSource?: PairedGallerySource
}

export type SaveOrigin = 'edit' | 'private-handoff' | { revision: number }

function exactDocument(body: SaveRequest['body']) {
  return Object.keys(body).length === 3 && ['id', 'kind', 'document'].every(key => Object.hasOwn(body, key))
}

function prepareChart(store: WorkStore, request: SaveRequest, joinedWorkLibrary: string | undefined) {
  const protectedNext = privateChart(request.body)
  const protectedPaired = protectedNext?.type === protectedPairedChartEnvelope ? protectedNext : undefined
  if (protectedPaired) {
    if (!validId(joinedWorkLibrary) || protectedPaired.privateOrigin.matrix.library !== joinedWorkLibrary ||
        protectedPaired.privateOrigin.originalGallery.library !== joinedWorkLibrary || libraryIdentity(store).id !== joinedWorkLibrary) {
      throw new ProtectedPairedChartRestoreRequired()
    }
    if (!exactDocument(request.body) ||
        request.body.document !== serializeChartWorkProtection(protectedPaired)) {
      throw new ProtectedPairedChartWorkConflict("须写入完整、规范的原生配对私有正文。")
    }
  }
  const protectedLinked = protectedNext?.type === protectedLinkedChartEnvelope ? protectedNext : undefined
  if (protectedLinked) {
    if (!validId(joinedWorkLibrary) || protectedLinked.privateOrigin.source.library !== joinedWorkLibrary ||
        protectedLinked.privateOrigin.nativeSource.library !== joinedWorkLibrary || libraryIdentity(store).id !== joinedWorkLibrary) {
      throw new ProtectedLinkedChartRestoreRequired()
    }
    if (!exactDocument(request.body)) {
      throw new ProtectedLinkedChartWorkConflict("必须完整保留档位私有正文，不能夹带其他字段。")
    }
  }
  if (protectedNext?.type === 'wildbench-protected-interval' &&
      (!validId(joinedWorkLibrary) || !exactDocument(request.body))) {
    throw new ProtectedIntervalChartWorkConflict("须加入工作库并只写入完整的私有区间图表正文。")
  }
  return { protectedNext, protectedPaired, protectedLinked }
}

function matrixDocument(matrix: PrivateMatrix, body: SaveRequest['body'], joinedWorkLibrary: string | undefined) {
  const { interval, timeline, linked, calibration, quarter, rawMetric, personality, benchmarkEdition, paired } = matrix
  const exact = exactDocument(body)
  if (!exact) {
    if (personality) throw new PersonalityMatrixSourceConflict("人格编辑正文不能夹带字段。")
    if (benchmarkEdition) throw new BenchmarkEditionSourceConflict("版本并排保存只接受完整保护正文，不能夹带其他字段。")
    if (rawMetric) throw new RawMetricMatrixSourceConflict("仅保存完整私有原值正文，不允许附加字段。")
    if (quarter) throw new QuarterSourceConflict("须保留完整的独立季度原观测正文，不能夹带其他字段。")
    if (calibration) throw new CalibrationSourceConflict("校准快照必须保留独立的原始回答正文，不能夹带其他字段。")
    if (linked) throw new LinkedMatrixWorkConflict("须保留完整私有档位正文，不能夹带其他字段。")
  }
  if (paired && (!exact || body.document !== serializeProtectedPairedMatrix(paired))) {
    throw new PairedMatrixWorkConflict("须提交完整、规范且无附加字段的受保护配对正文。")
  }
  if (timeline && (!validId(joinedWorkLibrary) || !exact)) {
    throw new TimelineMatrixWorkConflict("须加入原工作库并保留完整的时序快照正文。")
  }
  if (interval) return writeIntervalMatrixWorkDocument(interval)
  if (timeline) return serializeTimelineSnapshotCodec(timeline)
  if (linked) return writeLinkedMatrixWorkDocument(linked)
  if (calibration) return serializeCalibrationSnapshot(calibration)
  if (quarter) return serializeQuarterSnapshot(quarter)
  if (rawMetric) return writeRawMetricMatrixWorkDocument(rawMetric)
  if (personality) return writePersonalityRawMatrixWork(personality)
  if (benchmarkEdition) return writeBenchmarkEditionMatrixWork(benchmarkEdition)
  return undefined
}

function creationProofs(request: SaveRequest, options: SaveOptions, matrix: PrivateMatrix, chart: ReturnType<typeof prepareChart>) {
  const { library: joinedWorkLibrary, intervalSource, timelineSource, pairedSource } = options
  const { interval, timeline, linked, calibration, quarter, rawMetric, personality, benchmarkEdition, paired } = matrix
  const { protectedPaired, protectedLinked } = chart
  const { id, operationId, baseVersion } = request
  const firstPersonality = personality !== undefined && baseVersion === 0
  if (operationId.startsWith(personalityGalleryOperationPrefix) !== firstPersonality ||
      (personality && !id.startsWith(personalityGalleryWorkPrefix)) ||
      (id.startsWith(personalityGalleryWorkPrefix) && baseVersion === 0 && !firstPersonality)) fail('OPERATION_CONFLICT')
  const firstBenchmarkEdition = benchmarkEdition !== undefined && baseVersion === 0
  if (operationId.startsWith(benchmarkEditionGalleryOperationPrefix) !== firstBenchmarkEdition ||
      (benchmarkEdition && !id.startsWith(benchmarkEditionGalleryWorkPrefix)) ||
      (id.startsWith(benchmarkEditionGalleryWorkPrefix) && baseVersion === 0 && !firstBenchmarkEdition)) fail('OPERATION_CONFLICT')
  if (operationId.startsWith(quarterGalleryOperationPrefix) !== (quarter !== undefined && baseVersion === 0)) {
    fail('OPERATION_CONFLICT')
  }
  const pairedProof = pairedSource === undefined ? undefined : readPairedGallerySource(pairedSource)
  if (Boolean(pairedProof) !== (!!paired && baseVersion === 0) ||
      operationId.startsWith(pairedGalleryOperationPrefix) !== Boolean(pairedProof)) {
    throw new PairedMatrixWorkConflict("仅配对创建可提交活动原图、原始字节摘要与完整左右行列证明。")
  }
  const source = intervalSource === undefined ? undefined : readIntervalGallerySource(intervalSource)
  if (operationId.startsWith(intervalGalleryOperationPrefix) !== !!source) fail('OPERATION_CONFLICT')
  const fromTimeline = timelineSource === undefined ? undefined : readTimelineGallerySource(timelineSource)
  if (operationId.startsWith(timelineGalleryOperationPrefix) !== !!fromTimeline) fail('OPERATION_CONFLICT')
  if (timeline && baseVersion === 0 && !fromTimeline) {
    throw new TimelineMatrixWorkConflict("新时序快照须提交原工作库作品、活动版本和精确 UTC 时刻。")
  }
  if (operationId.startsWith(rawMetricMatrixOperationPrefix) !== (rawMetric !== undefined && baseVersion === 0) ||
      (id.startsWith(rawMetricMatrixWorkPrefix) && baseVersion === 0 && !rawMetric)) fail('OPERATION_CONFLICT')
  if (rawMetric && baseVersion === 0) {
    const tokens = rawMetricMatrixTokens(sha256(rawMetricMatrixTargetInput(rawMetric)))
    if (id !== tokens.id || operationId !== tokens.operationId || id === rawMetric.source.id) {
      throw new RawMetricMatrixSourceConflict("副本标识与同库原图及所选原值不一致，未写入。")
    }
  }
  const firstNativePaired = protectedPaired !== undefined && baseVersion === 0
  if (operationId.startsWith(protectedPairedChartOperationPrefix) !== firstNativePaired ||
      (protectedPaired && !id.startsWith(protectedPairedChartWorkPrefix)) ||
      (id.startsWith(protectedPairedChartWorkPrefix) && baseVersion === 0 && !firstNativePaired)) {
    throw new ProtectedPairedChartWorkConflict("配对新建或编辑的作品与操作标识不符合专用保护格式。")
  }
  const firstNativeLinked = protectedLinked !== undefined && baseVersion === 0
  if (operationId.startsWith(protectedLinkedChartOperationPrefix) !== firstNativeLinked) fail('OPERATION_CONFLICT')
  if (baseVersion === 0 && id.startsWith(protectedLinkedChartWorkPrefix) && !firstNativeLinked) fail('OPERATION_CONFLICT')
  if (protectedLinked && firstNativeLinked) {
    const tokens = protectedLinkedChartTokens(sha256(protectedLinkedChartTargetInput(protectedLinked)))
    const { source, nativeSource } = protectedLinked.privateOrigin
    if (id !== tokens.id || operationId !== tokens.operationId || id === source.id || id === nativeSource.id) {
      throw new ProtectedLinkedChartWorkConflict("目标图表标识与活动原矩阵或明确整组选取不一致；未创建。")
    }
  }
  if (operationId.startsWith(calibrationGalleryOperationPrefix) !== (calibration !== undefined && baseVersion === 0)) fail('OPERATION_CONFLICT')
  if (calibration && baseVersion === 0) {
    const tokens = calibrationGalleryTokens(sha256(calibrationGalleryTargetInput(request.body.document as string)))
    if (id === calibration.origin.source.id || id !== tokens.id || operationId !== tokens.operationId) {
      throw new CalibrationSourceConflict("校准副本标识与原图版本、原始字节或完整队列不一致。")
    }
  }
  if (operationId.startsWith(linkedGalleryOperationPrefix) !== (linked !== undefined && baseVersion === 0)) fail('OPERATION_CONFLICT')
  if (linked && baseVersion === 0) {
    const tokens = linkedGalleryTokens(sha256(linkedGalleryTargetInput(linked)))
    if (id === linked.source.id || id !== tokens.id || operationId !== tokens.operationId) {
      throw new LinkedMatrixWorkConflict("档位副本标识与同库原图版本或整组选择不一致。")
    }
  }
  let timelineProof: { source: TimelineGallerySource; axes: string; expected: string } | undefined
  if (fromTimeline) {
    const expected = request.body.document
    if (!timeline || !validId(joinedWorkLibrary) || baseVersion !== 0 || id === fromTimeline.id || typeof expected !== 'string') {
      throw new TimelineMatrixWorkConflict("只能从工作库的原图创建独立时序快照。")
    }
    const tokens = timelineGalleryTokens(sha256(timelineGalleryTargetInput(joinedWorkLibrary, fromTimeline, expected)))
    if (id !== tokens.id || operationId !== tokens.operationId) {
      throw new TimelineMatrixWorkConflict("目标标识与原图、UTC 时刻或待写正文不一致。")
    }
    timelineProof = { source: fromTimeline, axes: sha256(timelineGalleryAxesInput(joinedWorkLibrary, fromTimeline)), expected }
  }
  let sourceProof: { source: IntervalGallerySource; axes: string; expected: string } | undefined
  if (source) {
    const expected = request.body.document
    if (!interval || !validId(joinedWorkLibrary) || baseVersion !== 0 || id === source.id ||
        Object.keys(request.body).length !== 3 || typeof expected !== 'string') {
      throw new IntervalMatrixWorkConflict("原图复制须在现工作库创建新区间作品。")
    }
    const tokens = intervalGalleryTokens(sha256(intervalGalleryTargetInput(joinedWorkLibrary, source, expected)))
    if (id !== tokens.id || operationId !== tokens.operationId) {
      throw new IntervalMatrixWorkConflict("副本标识与原图框选或待写内容不一致。")
    }
    sourceProof = { source, axes: sha256(intervalGalleryAxesInput(joinedWorkLibrary, source)), expected }
  }
  return { sourceProof, timelineProof, pairedProof }
}

export function prepareSave(store: WorkStore, input: SaveRequest, options: SaveOptions, origin: SaveOrigin) {
  if (!input || typeof input !== 'object') fail('INVALID')
  const { library } = options
  const handoff = input.body?.kind === 'matrix' ? privateDerivedHandoffBindingOf(input.body.document) : undefined
  if (handoff || isPrivateDerivedHandoffId(input.id)) {
    if (!handoff || handoff.workId !== input.id || handoff.library !== library || libraryIdentity(store).id !== library ||
        (input.baseVersion === 0 && origin !== 'private-handoff') || !exactDocument(input.body)) fail('INVALID')
  }
  const chart = prepareChart(store, input, library)
  const matrix = readPrivateMatrix(input.body)
  assertMatrixLibrary(matrix, library, store)
  const document = chart.protectedNext ? serializeChartWorkProtection(chart.protectedNext)
    : input.body?.kind === 'matrix' ? matrixDocument(matrix, input.body, library) : undefined
  const request = document === undefined ? input : { ...input, body: { ...input.body, document } }
  const body = bodyJSON(request)
  const proofs = creationProofs(request, options, matrix, chart)
  return { request, body, options, origin, handoff, matrix, ...chart, ...proofs }
}

export type PreparedSave = ReturnType<typeof prepareSave>
