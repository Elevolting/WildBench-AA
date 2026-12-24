import { checkPrivateHandoffAppend } from './private-derived-handoff'
import { privateDerivedHandoffBindingOf, isPrivateDerivedHandoffId } from '../../shared/private-derived-handoff-binding'
import { checkGainAppend } from './gain-source'
import { checkFixedSideAppend } from './fixed-side-source'
import { providerWrite } from './provider-proof'
import { ProtectedPairedChartWorkConflict } from '../../shared/charts/chart-work-document'
import { protectedPairedChartWorkPrefix } from '../../shared/charts/protected-paired-document'
import { PairedMatrixWorkConflict } from '../../shared/matrix-paired-work'
import { personalityGalleryWorkPrefix, PersonalityMatrixSourceConflict } from '../../shared/matrix-personality-work'
import { BenchmarkEditionSourceConflict } from '../../shared/charts/benchmark-edition-matrix-work'
import { benchmarkEditionGalleryWorkPrefix } from '../../shared/matrix-benchmark-edition-work'
import { QuarterSourceConflict } from '../../shared/charts/quarter-snapshot'
import { quarterGalleryWorkPrefix } from '../../shared/matrix-quarter-work'
import { libraryIdentity } from './identity'
import { RawMetricMatrixSourceConflict, rawMetricMatrixWorkPrefix } from '../../shared/matrix-raw-metric-work'
import * as images from './images'
import * as metadata from './metadata'
import * as catalog from './catalog'
import { isDeepStrictEqual } from 'node:util'
import { writeTransaction, type DatabaseSync } from './database'
import { fail } from './errors'
import { snapshot, bodyJSON, type SaveRequest, type Snapshot } from './revisions'
import type { WorkStore } from './store'
import { ProtectedIntervalRestoreRequired, ProtectedLinkedChartRestoreRequired,
  ProtectedPairedChartRestoreRequired, isProtectedPairedChartSnapshot, requiresProtectedPairedChartRestore,
  isProtectedLinkedChartSnapshot, requiresProtectedLinkedChartRestore, requiresProtectedIntervalRestore } from './chart-protection'
import { type PrivateMatrix, readPrivateMatrix, assertMatrixLibrary } from './matrix-protection'
import { verifyGalleryCreation, verifyMatrixCreation } from './gallery-sources'
import { prepareSave, type PreparedSave, type SaveOrigin, type SaveOptions } from './prepare-save'
import { assertMatrixUpdate } from './matrix-update'

function assertReplayAccess(store: WorkStore, save: PreparedSave, current: Snapshot | null, before: PrivateMatrix) {
  const { request: { id }, protectedPaired, handoff, matrix } = save
  const { library: joinedWorkLibrary } = save.options
  const currentChart = current?.body.kind === 'chart' ? current : null
  if (isProtectedPairedChartSnapshot(currentChart)) {
    if (requiresProtectedPairedChartRestore(currentChart, joinedWorkLibrary) || libraryIdentity(store).id !== joinedWorkLibrary) {
      throw new ProtectedPairedChartRestoreRequired()
    }
    if (!protectedPaired) throw new ProtectedPairedChartWorkConflict("已有原生配对作品不能更换或移除保护。")
  }
  if (requiresProtectedIntervalRestore(currentChart, joinedWorkLibrary)) throw new ProtectedIntervalRestoreRequired()
  if (isProtectedLinkedChartSnapshot(currentChart) &&
      (requiresProtectedLinkedChartRestore(currentChart, joinedWorkLibrary) || libraryIdentity(store).id !== joinedWorkLibrary)) {
    throw new ProtectedLinkedChartRestoreRequired()
  }
  assertMatrixLibrary(before, joinedWorkLibrary, store)
  if (before.rawMetric && !matrix.rawMetric) throw new RawMetricMatrixSourceConflict("已有原值作品不能切换到普通格式。")
  if (before.personality && !matrix.personality) throw new PersonalityMatrixSourceConflict("已有作品不能移除人格原值和原模型绑定。")
  if (before.benchmarkEdition && !matrix.benchmarkEdition) throw new BenchmarkEditionSourceConflict("已有版本并排作品不能移除私有原值和身份。")
  if (before.quarter && !matrix.quarter) throw new QuarterSourceConflict("已有季度副本不能移除原观测来源。")
  if (isPrivateDerivedHandoffId(id)) {
    const existing = privateDerivedHandoffBindingOf(current?.body.document)
    if (existing && (!handoff || existing.library !== joinedWorkLibrary || existing.workId !== id ||
        !isDeepStrictEqual(existing, handoff))) fail('INVALID')
  }
}

function checkMatrixChange(db: DatabaseSync, store: WorkStore, request: SaveRequest, current: Snapshot | null,
    before: PrivateMatrix, save?: PreparedSave) {
  const { id, operationId } = request
  const library = save?.options.library
  const own = () => libraryIdentity(store).id
  const previous = current?.body.document
  const next = request.body.document
  const handoff = checkPrivateHandoffAppend(previous, next, id, operationId, library, own, save?.origin === 'private-handoff')
  if (!handoff) {
    const analysisHead = (source: string) => {
      const row = db.prepare('SELECT kind,version,trashed FROM work_catalog WHERE id=?').get(source)
      return row && { kind: row.kind, version: row.version, trashed: row.trashed }
    }
    for (const check of [checkFixedSideAppend, checkGainAppend]) {
      check(previous, next, id, operationId, library, own, analysisHead, source => store.get(source))
    }
  }
  const matrix = save?.matrix ?? readPrivateMatrix(request.body)
  if (current) {
    const revision = typeof save?.origin === 'object' ? save.origin.revision : undefined
    assertMatrixUpdate(db, request, before, matrix, revision)
  } else {
    assertMatrixLibrary(matrix, library, store)
    verifyMatrixCreation(db, request, matrix, save)
  }
}

function append(db: DatabaseSync, store: WorkStore, request: SaveRequest, body: string,
    current: Snapshot | null, before: PrivateMatrix, save?: PreparedSave) {
  if (!db.isTransaction) fail('INVALID')
  const { id, operationId, baseVersion } = request
  const head = db.prepare('SELECT version,trashed,kind FROM work_catalog WHERE id=?').get(id)
  if (head && head.kind !== (request.body.kind ?? 'ranking')) fail('VERSION_CONFLICT')
  if (isPrivateDerivedHandoffId(id) && request.body.kind !== 'matrix') fail('INVALID')
  if ((head?.version ?? 0) !== baseVersion || head?.trashed === 1) fail('VERSION_CONFLICT')
  if (request.body.kind === 'matrix') {
    if (Boolean(head) !== Boolean(current)) fail('INVALID')
    checkMatrixChange(db, store, request, current, before, save)
  }
  const version = baseVersion + 1
  db.prepare('INSERT INTO revisions (id, version, operation_id, body) VALUES (?, ?, ?, ?)')
    .run(id, version, operationId, images.pack(db, id, version, body))
  catalog.indexSnapshot(db, { id, version, body: request.body })
  if (request.body.kind !== 'asset') metadata.edited(db, id)
  return version
}

// Reviews and evaluation batches already own the write transaction.
export function appendDerivedRevision(db: DatabaseSync, store: WorkStore, request: SaveRequest) {
  const body = bodyJSON(request)
  const current = request.body.kind === 'matrix' ? store.get(request.id) : null
  const before = readPrivateMatrix(current?.body)
  assertMatrixLibrary(before, undefined, store)
  return append(db, store, request, body, current, before)
}

function replay(db: DatabaseSync, save: PreparedSave) {
  const { request, protectedPaired, matrix: { paired } } = save
  const { id, operationId, baseVersion } = request
  const prior = db.prepare('SELECT * FROM revisions WHERE operation_id=?').get(operationId)
  if (prior) {
    const original = snapshot(prior, db)
    if (original.id !== id || original.version !== baseVersion + 1 ||
        !isDeepStrictEqual(original.body, request.body)) fail('OPERATION_CONFLICT')
    if (paired) throw new PairedMatrixWorkConflict("已提交的配对操作只通过专用收据核对，不再次提交。")
    if (protectedPaired) throw new ProtectedPairedChartWorkConflict("已提交的原生配对操作只通过专用收据核对，不再次提交。")
    return { snapshot: original, replayed: true }
  }
}

export function saveRevision(db: DatabaseSync, store: WorkStore, input: SaveRequest, options: SaveOptions, origin: SaveOrigin) {
  const save = prepareSave(store, input, options, origin)
  const { request, body } = save
  const { id, operationId, baseVersion } = request
  const { modelBatch, providerBatch } = options
  return writeTransaction(db, () => {
    // A duplicate-only batch can roll back while the original work still
    // exists. Check this exact selection inside the same CAS transaction.
    if (modelBatch !== undefined && (!baseVersion || request.body.kind !== 'asset' ||
        !store.migratedModelReceipt(id, operationId, modelBatch))) fail('VERSION_CONFLICT')
    if (!providerWrite(db, request, providerBatch, () => store.get(id))) fail('VERSION_CONFLICT')
    // Retired import IDs and damaged-only reservations cannot be recreated by ordinary saves.
    if (db.prepare('SELECT 1 FROM migration_retired WHERE work_id=?').get(id) ||
        (baseVersion === 0 && db.prepare('SELECT 1 FROM migration_keys WHERE work_id=?').get(id))) fail('VERSION_CONFLICT')
    if (operationId.startsWith('review:') || operationId.startsWith('eval:') || operationId.startsWith('import:') || operationId.startsWith('trash:')) fail('OPERATION_CONFLICT')
    // Read the current image once under the lock, before a replay can expose private data.
    const needsHead = request.body.kind === 'chart' || request.body.kind === 'matrix' ||
      [protectedPairedChartWorkPrefix, rawMetricMatrixWorkPrefix, personalityGalleryWorkPrefix,
        benchmarkEditionGalleryWorkPrefix, quarterGalleryWorkPrefix].some(prefix => id.startsWith(prefix))
    const current = needsHead ? store.get(id) : null
    const before = readPrivateMatrix(current?.body)
    assertReplayAccess(store, save, current, before)
    const receipt = replay(db, save)
    if (receipt) return receipt
    verifyGalleryCreation(db, save, current)
    const version = append(db, store, request, body, current, before, save)
    return { snapshot: { id, version, body: JSON.parse(body) }, replayed: false }
  })
}
