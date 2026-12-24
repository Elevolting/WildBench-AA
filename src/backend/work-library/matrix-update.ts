import { assertIntervalMatrixWorkUnchanged } from '../../shared/matrix-interval-work'
import { assertTimelineMatrixWorkUnchanged } from '../../shared/matrix-timeline-work'
import { assertLinkedMatrixWorkSourceUnchanged, LinkedMatrixWorkConflict, type LinkedMatrixWorkDocument } from '../../shared/matrix-linked-work'
import { assertCalibrationSnapshotUpdate, CalibrationSourceConflict } from '../../shared/charts/calibration-snapshot'
import { assertPairedMatrixWorkUnchanged } from '../../shared/matrix-paired-work'
import { assertPersonalityRawBindingsUnchanged, assertPersonalityRawUpdate } from '../../shared/charts/personality-raw-matrix-work'
import { PersonalityMatrixSourceConflict } from '../../shared/matrix-personality-work'
import { assertBenchmarkEditionMatrixUpdate, BenchmarkEditionSourceConflict } from '../../shared/charts/benchmark-edition-matrix-work'
import { assertQuarterSnapshotUpdate, QuarterSourceConflict } from '../../shared/charts/quarter-snapshot'
import { assertRawMetricMatrixWorkUnchanged } from '../../shared/charts/raw-metric-matrix-work'
import { RawMetricMatrixSourceConflict } from '../../shared/matrix-raw-metric-work'
import { isDeepStrictEqual } from 'node:util'
import { type DatabaseSync } from './database'
import { snapshot, type SaveRequest } from './revisions'
import { type PrivateMatrix } from './matrix-protection'

function assertLinkedMatrixUnchanged(before: LinkedMatrixWorkDocument | undefined, after: LinkedMatrixWorkDocument | undefined) {
  if (!before && !after) return
  if (!before || !after) throw new LinkedMatrixWorkConflict("已有作品不能升级为私有档位作品，也不能移除原连线来源。")
  try { assertLinkedMatrixWorkSourceUnchanged(before, after) }
  catch { throw new LinkedMatrixWorkConflict("只能编辑原档位的 X/Y 数值；来源、样本、轴及连线顺序不变。") }
}

export function assertMatrixUpdate(db: DatabaseSync, request: SaveRequest, before: PrivateMatrix,
    next: PrivateMatrix, personalityHistoryVersion: number | undefined) {
  const { id } = request
  const { interval, timeline, linked, calibration, paired, quarter, rawMetric, personality, benchmarkEdition } = next
  assertTimelineMatrixWorkUnchanged(before.timeline, timeline)
  assertIntervalMatrixWorkUnchanged(before.interval, interval)
  const previousLinked = before.linked
  assertLinkedMatrixUnchanged(previousLinked, linked)
  const previousCalibration = before.calibration
  if (previousCalibration && calibration) assertCalibrationSnapshotUpdate(previousCalibration, calibration)
  else if (previousCalibration || calibration) {
    throw new CalibrationSourceConflict("已有作品不能升级为校准快照，也不能移除原校准来源。")
  }
  const previousPaired = before.paired
  assertPairedMatrixWorkUnchanged(previousPaired, paired)
  const previousRawMetric = before.rawMetric
  if (previousRawMetric && rawMetric) {
    try { assertRawMetricMatrixWorkUnchanged(previousRawMetric, rawMetric) }
    catch { throw new RawMetricMatrixSourceConflict("原值编辑不能更改原图、同名稳定绑定或观测基线。") }
  } else if (previousRawMetric || rawMetric) {
    throw new RawMetricMatrixSourceConflict("已有作品不能升级为私有原值格式，也不能移除原值来源。")
  }
  const previousQuarter = before.quarter
  if (previousQuarter && quarter) assertQuarterSnapshotUpdate(previousQuarter, quarter)
  else if (previousQuarter || quarter) {
    throw new QuarterSourceConflict("已有作品不能升级为季度快照，也不能移除原季度来源。")
  }
  const previousPersonality = before.personality
  if (previousPersonality && personality) {
    try {
      if (personalityHistoryVersion !== undefined) {
        const revision = db.prepare('SELECT * FROM revisions WHERE id=? AND version=?').get(id, personalityHistoryVersion)
        const historical = revision && snapshot(revision, db)
        if (!historical || !isDeepStrictEqual(historical.body, request.body)) {
          throw new TypeError("仅可恢复此作品自己的真实历史字节。")
        }
        assertPersonalityRawBindingsUnchanged(previousPersonality, personality)
      } else assertPersonalityRawUpdate(previousPersonality, personality)
    } catch {
      throw new PersonalityMatrixSourceConflict("不能改完整原池、已选原模型、原权重或抹除原值编辑标记。")
    }
  } else if (previousPersonality || personality) {
    throw new PersonalityMatrixSourceConflict("已有作品不能升级成人格原值格式，也不能移除其稳定绑定。")
  }
  const previousEdition = before.benchmarkEdition
  if (previousEdition && benchmarkEdition) assertBenchmarkEditionMatrixUpdate(previousEdition, benchmarkEdition)
  else if (previousEdition || benchmarkEdition) {
    throw new BenchmarkEditionSourceConflict("既有作品不能升级成受保护版本并排，也不能移除它的原定版本绑定。")
  }
}
