import { fixedOriginOf } from "../../shared/participant-fixed-origin";
import { gainOriginOf } from "../../shared/participant-gain-origin";
import { checkPrivateHandoffAppend, preparePrivateHandoffCreate } from "./private-derived-handoff";
import { privateDerivedHandoffBindingOf, isPrivateDerivedHandoffId } from "../../shared/private-derived-handoff-binding";
import {checkGainAppend} from "./gain-source";
import { checkFixedSideAppend } from "./fixed-side-source";
import { providerProof, providerReceipt, providerWrite } from './provider-proof'
import { modelUndoProof } from './model-undo-proof'
import * as reviews from './reviews'
import type { JsonValue } from '../../shared/document-json'
import { assertChartWorkOriginUnchanged, assertNewProtectedChartWork, ProtectedIntervalChartWorkConflict,
  ProtectedLinkedChartWorkConflict, ProtectedPairedChartWorkConflict, protectedChartWorkKind, protectedLinkedChartEnvelope, protectedLinkedChartOperationPrefix,
  protectedLinkedChartTargetInput, protectedLinkedChartTokens, protectedLinkedChartWorkPrefix, readChartWorkProtection,
  serializeChartWorkProtection } from '../../shared/charts/chart-work-document'
import { canAccessProtectedIntervalRevision } from '../../shared/charts/protected-interval-restore-proof'
import { protectedPairedChartEnvelope, protectedPairedChartOperationPrefix, protectedPairedChartWorkPrefix,
  verifyNewProtectedPairedChartSync } from '../../shared/charts/protected-paired-document'
import { intervalGalleryAxesInput, intervalGalleryOperationPrefix, intervalGalleryTargetInput, intervalGalleryTokens,
  intervalGalleryWorkDocument, readIntervalGallerySource, readStrictIntervalGallerySource,
  type IntervalGallerySource } from '../../shared/charts/interval-gallery-copy-proof'
import { assertIntervalMatrixWorkUnchanged, IntervalMatrixWorkConflict, isIntervalMatrixWorkText,
  readIntervalMatrixWorkDocument, writeIntervalMatrixWorkDocument } from '../../shared/matrix-interval-work'
import { readTimelineSnapshotCodec, serializeTimelineSnapshotCodec } from '../../shared/matrix-timeline-snapshot'
import { assertTimelineMatrixWorkUnchanged, isTimelineMatrixWorkText, readTimelineGallerySource,
  timelineGalleryAxesInput, timelineGalleryDocument, timelineGalleryOperationPrefix, timelineGalleryTargetInput,
  timelineGalleryTokens, TimelineMatrixWorkConflict, type TimelineGallerySource } from '../../shared/matrix-timeline-work'
import { assertLinkedMatrixWorkSourceUnchanged, isLinkedMatrixWorkText, linkedGalleryOperationPrefix, linkedGalleryTargetInput,
  linkedGalleryTokens, LinkedMatrixWorkConflict, readLinkedMatrixWorkDocument, verifyNewLinkedMatrixWorkSync,
  writeLinkedMatrixWorkDocument, type LinkedMatrixWorkDocument } from '../../shared/matrix-linked-work'
import { assertCalibrationSnapshotSource, assertCalibrationSnapshotUpdate, CalibrationSourceConflict,
  calibrationSnapshotType, serializeCalibrationSnapshot } from '../../shared/charts/calibration-snapshot'
import { calibrationGalleryOperationPrefix, calibrationGalleryTargetInput, calibrationGalleryTokens, calibrationGalleryWorkPrefix,
  calibrationSourceUtf8, isCalibrationMatrixWorkText, readCalibrationMatrixWorkDocument,
  type CalibrationMatrixWorkDocument } from '../../shared/matrix-calibration-work'
import { assertPairedMatrixWorkUnchanged, isPairedMatrixWorkText,
  pairedMatrixWorkEnvelope, PairedMatrixWorkConflict } from '../../shared/matrix-paired-work'
import { readProtectedPairedMatrix, serializeProtectedPairedMatrix, type ProtectedPairedMatrix } from '../../shared/charts/paired-matrix-copy'
import { assertPersonalityRawBindingsUnchanged, assertPersonalityRawUpdate, readPersonalityRawMatrixWork, verifyNewPersonalityRawMatrixWorkSync,
  writePersonalityRawMatrixWork, type PersonalityRawMatrixWork } from '../../shared/charts/personality-raw-matrix-work'
import { isPersonalityMatrixWorkText, personalityGalleryOperationPrefix, personalityGalleryTargetInput, personalityGalleryTokens,
  personalityGalleryWorkPrefix, personalityMatrixEnvelopeType, PersonalityMatrixSourceConflict } from '../../shared/matrix-personality-work'
import { assertBenchmarkEditionMatrixSource, assertBenchmarkEditionMatrixUpdate, benchmarkEditionMatrixType, BenchmarkEditionSourceConflict,
  readBenchmarkEditionMatrixWork, writeBenchmarkEditionMatrixWork, type BenchmarkEditionMatrixWork } from '../../shared/charts/benchmark-edition-matrix-work'
import { benchmarkEditionGalleryOperationPrefix, benchmarkEditionGalleryTargetInput, benchmarkEditionGalleryTokens, benchmarkEditionGalleryWorkPrefix,
  isBenchmarkEditionMatrixWorkText } from '../../shared/matrix-benchmark-edition-work'
import { assertQuarterSnapshotSource, assertQuarterSnapshotUpdate, QuarterSourceConflict,
  quarterSnapshotType, serializeQuarterSnapshot } from '../../shared/charts/quarter-snapshot'
import { isQuarterMatrixWorkText, quarterGalleryOperationPrefix, quarterGalleryTargetInput, quarterGalleryTokens,
  quarterGalleryWorkPrefix, readQuarterMatrixWorkDocument, type QuarterMatrixWorkDocument } from '../../shared/matrix-quarter-work'
import { pairedGalleryOperationPrefix, readPairedGallerySource, verifyPairedGalleryCreation,
  type PairedGallerySource } from '../../shared/charts/paired-gallery-copy-proof'
import { validId } from '../../shared/work-library'
import { libraryIdentity } from './identity'
import { assertRawMetricMatrixWorkUnchanged, readRawMetricMatrixWorkDocument, verifyNewRawMetricMatrixWorkSync,
  writeRawMetricMatrixWorkDocument, type RawMetricMatrixWorkDocument } from '../../shared/charts/raw-metric-matrix-work'
import { isRawMetricMatrixWorkText, rawMetricMatrixEnvelopeType, rawMetricMatrixOperationPrefix, RawMetricMatrixSourceConflict,
  rawMetricMatrixTargetInput, rawMetricMatrixTokens, rawMetricMatrixWorkPrefix } from '../../shared/matrix-raw-metric-work'
import * as ledger from './evaluation-ledger'
import * as images from './images'
import { libraryUsage } from './maintenance'
import * as publications from './publications'
import * as nativePublications from './native-publications'
import * as combinationPublications from './combination-publications'
import {combinationConsentSchema} from './combination-publication-record'
import * as metadata from './metadata'
import * as folders from './folders'
import * as catalog from './catalog'
import * as migration from './migration'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtempSync, closeSync, openSync, readSync, chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, rmdirSync, linkSync, unlinkSync, copyFileSync, constants } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

// The project still pins @types/node 20. Keep this narrow runtime boundary
// private to the server instead of changing dependencies for the whole app.
type Row = Record<string, unknown>
export interface DatabaseSync {
  readonly isTransaction: boolean
  exec(sql: string): void
  close(): void
  prepare(sql: string): {
    get(...args: (string | number)[]): Row | undefined
    all(...args: (string | number)[]): Row[]
    iterate(...args: (string | number)[]): Iterable<Row>
    run(...args: (string | number)[]): void
  }
}
function connect(path: string, readOnly = false): DatabaseSync {
  const sqlite = process.getBuiltinModule('node:sqlite') as {
    DatabaseSync: new (file: string, options: { readOnly: boolean }) => DatabaseSync
  } | undefined
  if (!sqlite) throw new Error('The work library requires Node.js 24 with node:sqlite')
  return new sqlite.DatabaseSync(path, { readOnly })
}

export type Snapshot = { id: string; version: number; body: Record<string, unknown> }
export type SaveRequest = Omit<Snapshot, 'version'> & { baseVersion: number; operationId: string }

export class ProtectedIntervalRestoreRequired extends Error {}
export class ProtectedLinkedChartRestoreRequired extends Error {}
export class ProtectedPairedChartRestoreRequired extends Error {}
export class ProtectedPairedChartPublicationUnsupported extends Error {}

export function isProtectedPairedChartSnapshot(item: Snapshot | null): boolean {
  return item?.body.kind === 'chart' && protectedChartWorkKind(item.body.document) === 'protected-paired'
}

export function requiresProtectedPairedChartRestore(item: Snapshot | null, library: unknown): boolean {
  if (!isProtectedPairedChartSnapshot(item)) return false
  try {
    const protection = privateChart(item!.body)
    return !validId(library) || protection?.type !== protectedPairedChartEnvelope ||
      protection.privateOrigin.matrix.library !== library || protection.privateOrigin.originalGallery.library !== library
  } catch { return true }
}

export function isProtectedLinkedChartSnapshot(item: Snapshot | null): boolean {
  return item?.body.kind === 'chart' && protectedChartWorkKind(item.body.document) === 'protected-linked'
}

export function requiresProtectedLinkedChartRestore(item: Snapshot | null, library: unknown): boolean {
  if (!isProtectedLinkedChartSnapshot(item)) return false
  try {
    const protection = privateChart(item!.body)
    return !validId(library) || protection?.type !== protectedLinkedChartEnvelope ||
      protection.privateOrigin.source.library !== library || protection.privateOrigin.nativeSource.library !== library
  } catch { return true }
}
export class LinkedMatrixRestoreRequired extends Error {}
export class LinkedMatrixPublicationUnsupported extends Error {}
export class CalibrationMatrixRestoreRequired extends Error {}
export class CalibrationMatrixPublicationUnsupported extends Error {}
export class PairedMatrixRestoreRequired extends Error {}
export class PairedMatrixPublicationUnsupported extends Error {}
export class RawMetricMatrixRestoreRequired extends Error {}
export class RawMetricMatrixPublicationUnsupported extends Error {}

// Only direct-source matrices share this rule. The decoder must validate
// the complete private document before a matching library can admit it.
function requiresSourceRestore(item: Snapshot | null, library: unknown,
    read: (body: Snapshot['body']) => { source: { library: string } } | undefined): boolean {
  if (item?.body.kind !== 'matrix') return false
  try {
    const document = read(item.body)
    return document !== undefined && (!validId(library) || document.source.library !== library)
  } catch {
    return true
  }
}

export function isRawMetricMatrixSnapshot(item: Snapshot | null): boolean {
  return item?.body.kind === 'matrix' && isRawMetricMatrixWorkText(item.body.document)
}

export function requiresRawMetricMatrixRestore(item: Snapshot | null, library: unknown): boolean {
  return requiresSourceRestore(item, library, privateRawMetric)
}

export class PersonalityMatrixRestoreRequired extends Error {}
export class PersonalityMatrixPublicationUnsupported extends Error {}

export function isPersonalityMatrixSnapshot(item: Snapshot | null): boolean {
  return item?.body.kind === 'matrix' && isPersonalityMatrixWorkText(item.body.document)
}

export function requiresPersonalityMatrixRestore(item: Snapshot | null, library: unknown): boolean {
  return requiresSourceRestore(item, library, privatePersonality)
}

export class BenchmarkEditionMatrixRestoreRequired extends Error {}
export class BenchmarkEditionMatrixPublicationUnsupported extends Error {}

export function isBenchmarkEditionMatrixSnapshot(item: Snapshot | null): boolean {
  return item?.body.kind === 'matrix' && isBenchmarkEditionMatrixWorkText(item.body.document)
}

export function requiresBenchmarkEditionMatrixRestore(item: Snapshot | null, library: unknown): boolean {
  return requiresSourceRestore(item, library, privateBenchmarkEdition)
}

export class QuarterMatrixRestoreRequired extends Error {}
export class QuarterMatrixPublicationUnsupported extends Error {}

export function isQuarterMatrixSnapshot(item: Snapshot | null): boolean {
  return item?.body.kind === 'matrix' && isQuarterMatrixWorkText(item.body.document)
}

export function requiresQuarterMatrixRestore(item: Snapshot | null, library: unknown): boolean {
  if (!isQuarterMatrixSnapshot(item)) return false
  try { return !validId(library) || privateQuarter(item?.body)?.origin.source.library !== library }
  catch { return true }
}

export function isPairedMatrixSnapshot(item: Snapshot | null): boolean {
  return item?.body.kind === 'matrix' && isPairedMatrixWorkText(item.body.document)
}

export function requiresPairedMatrixRestore(item: Snapshot | null, library: unknown): boolean {
  if (!isPairedMatrixSnapshot(item)) return false
  if (!validId(library)) return true
  try { return privatePaired(item?.body)?.privateOrigin.source.library !== library }
  catch { return true }
}

export function isCalibrationMatrixSnapshot(item: Snapshot | null): boolean {
  return item?.body.kind === 'matrix' && isCalibrationMatrixWorkText(item.body.document)
}

export function requiresCalibrationMatrixRestore(item: Snapshot | null, library: unknown): boolean {
  if (!isCalibrationMatrixSnapshot(item)) return false
  try { return !validId(library) || privateCalibration(item!.body)?.origin.source.library !== library }
  catch { return true }
}

export function isLinkedMatrixSnapshot(item: Snapshot | null): boolean {
  return item?.body.kind === 'matrix' && isLinkedMatrixWorkText(item.body.document)
}

export function requiresLinkedMatrixRestore(item: Snapshot | null, library: unknown): boolean {
  return requiresSourceRestore(item, library, privateLinked)
}

/** Restored SQLite bytes are intact but membership in a new library is not
 * proof of the original interval lineage. No cross-library mapping is stored
 * yet. Future verified restore proofs must be issued by the store, not a header.
 */
export function requiresProtectedIntervalRestore(item: Snapshot | null, library: unknown): boolean {
  const body = item?.body;
  if (!item || body?.kind !== 'chart' || protectedChartWorkKind(body.document) !== 'protected-interval') return false;
  return !validId(library) || typeof body.id !== 'string' || typeof body.document !== 'string' ||
    !canAccessProtectedIntervalRevision(library, { id: item.id, version: item.version,
      body: { id: body.id, kind: 'chart', document: body.document } });
}

function privateChart(body: Record<string, unknown> | undefined) {
  return body?.kind === 'chart' ? readChartWorkProtection(body.document) : undefined
}

function privateInterval(body: Record<string, unknown> | undefined) {
  const text = body?.kind === 'matrix' ? body.document : undefined
  return typeof text === 'string' && isIntervalMatrixWorkText(text) ? readIntervalMatrixWorkDocument(text) : undefined
}

function privateTimeline(body: Record<string, unknown> | undefined) {
  const text = body?.kind === 'matrix' ? body.document : undefined
  return isTimelineMatrixWorkText(text) ? readTimelineSnapshotCodec(text) : undefined
}

function privateLinked(body: Record<string, unknown> | undefined) {
  const text = body?.kind === 'matrix' ? body.document : undefined
  return isLinkedMatrixWorkText(text) ? readLinkedMatrixWorkDocument(text) : undefined
}

function privateCalibration(body: Record<string, unknown> | undefined) {
  const text = body?.kind === 'matrix' ? body.document : undefined
  return isCalibrationMatrixWorkText(text) ? readCalibrationMatrixWorkDocument(text) : undefined
}

function privatePaired(body: Record<string, unknown> | undefined) {
  const text = body?.kind === 'matrix' ? body.document : undefined
  return isPairedMatrixWorkText(text) ? readProtectedPairedMatrix(text) : undefined
}

function privateRawMetric(body: Record<string, unknown> | undefined) {
  const text = body?.kind === 'matrix' ? body.document : undefined
  return isRawMetricMatrixWorkText(text) ? readRawMetricMatrixWorkDocument(text) : undefined
}

function assertPrivateRawMetricLibrary(document: RawMetricMatrixWorkDocument, library: unknown, store: WorkStore) {
  if (!validId(library) || document.source.library !== library || libraryIdentity(store).id !== library) {
    throw new RawMetricMatrixRestoreRequired()
  }
}

function privatePersonality(body: Record<string, unknown> | undefined) {
  const text = body?.kind === 'matrix' ? body.document : undefined
  return isPersonalityMatrixWorkText(text) ? readPersonalityRawMatrixWork(text) : undefined
}

function assertPrivatePersonalityLibrary(document: PersonalityRawMatrixWork, library: unknown, store: WorkStore) {
  if (!validId(library) || document.source.library !== library || libraryIdentity(store).id !== library) {
    throw new PersonalityMatrixRestoreRequired()
  }
}

function privateBenchmarkEdition(body: Record<string, unknown> | undefined) {
  const text = body?.kind === 'matrix' ? body.document : undefined
  return isBenchmarkEditionMatrixWorkText(text) ? readBenchmarkEditionMatrixWork(text) : undefined
}

function assertPrivateBenchmarkEditionLibrary(document: BenchmarkEditionMatrixWork, library: unknown, store: WorkStore) {
  if (!validId(library) || document.source.library !== library || libraryIdentity(store).id !== library) {
    throw new BenchmarkEditionMatrixRestoreRequired()
  }
}

function privateQuarter(body: Record<string, unknown> | undefined) {
  const text = body?.kind === 'matrix' ? body.document : undefined
  return isQuarterMatrixWorkText(text) ? readQuarterMatrixWorkDocument(text) : undefined
}

function assertPrivateQuarterLibrary(document: QuarterMatrixWorkDocument, library: unknown, store: WorkStore) {
  if (!validId(library) || document.origin.source.library !== library || libraryIdentity(store).id !== library) {
    throw new QuarterMatrixRestoreRequired()
  }
}

function assertPrivatePairedLibrary(document: ProtectedPairedMatrix, library: unknown, store: WorkStore) {
  if (!validId(library) || document.privateOrigin.source.library !== library || libraryIdentity(store).id !== library) {
    throw new PairedMatrixRestoreRequired()
  }
}

function assertPrivateCalibrationLibrary(document: CalibrationMatrixWorkDocument, library: unknown, store: WorkStore) {
  if (!validId(library) || document.origin.source.library !== library || libraryIdentity(store).id !== library) {
    throw new CalibrationMatrixRestoreRequired()
  }
}

function assertPrivateLinkedLibrary(document: LinkedMatrixWorkDocument, library: unknown, store: WorkStore) {
  if (!validId(library) || document.source.library !== library || libraryIdentity(store).id !== library) {
    throw new LinkedMatrixRestoreRequired()
  }
}

function assertLinkedMatrixUnchanged(before: LinkedMatrixWorkDocument | undefined, after: LinkedMatrixWorkDocument | undefined) {
  if (!before && !after) return
  if (!before || !after) throw new LinkedMatrixWorkConflict("已有作品不能升级为私有档位作品，也不能移除原连线来源。")
  try { assertLinkedMatrixWorkSourceUnchanged(before, after) }
  catch { throw new LinkedMatrixWorkConflict("只能编辑原档位的 X/Y 数值；来源、样本、轴及连线顺序不变。") }
}

const filename = 'workspace.sqlite'
const appId = 0x57424141 // WBAA
const schema = `CREATE TABLE revisions (
  id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  operation_id TEXT NOT NULL UNIQUE,
  body TEXT NOT NULL CHECK (json_valid(body)),
  PRIMARY KEY (id, version)
) STRICT`

function fail(code: 'OPERATION_CONFLICT' | 'VERSION_CONFLICT' | 'INVALID'): never {
  throw Object.assign(new Error(code), { code })
}

function checkToken(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > 512 ||
      value.includes('\0') || Buffer.from(value).toString() !== value) fail('INVALID')
}

function bodyJSON({ id, body, operationId, baseVersion }: SaveRequest): string {
  checkToken(id)
  checkToken(operationId)
  if (!Number.isSafeInteger(baseVersion) || baseVersion < 0 || baseVersion >= Number.MAX_SAFE_INTEGER ||
      !body || typeof body !== 'object' || Array.isArray(body) || body.id !== id) fail('INVALID')
  try {
    const encoded = JSON.stringify(body)
    // Do not silently drop undefined, coerce NaN to null, or accept non-JSON objects.
    if (isDeepStrictEqual(body, JSON.parse(encoded))) return encoded
  } catch {
    // Cycles and BigInt are not serializable.
  }
  return fail('INVALID')
}

function snapshot(row: Record<string, unknown>, db?: DatabaseSync): Snapshot {
  if (typeof row.id !== 'string' || typeof row.version !== 'number' || typeof row.body !== 'string') fail('INVALID')
  const body = JSON.parse(db ? images.unpack(db, row.id, row.version, row.body) : row.body)
  if (body?.id !== row.id) fail('INVALID')
  return { id: row.id, version: row.version, body }
}

function verifySchema(db: DatabaseSync) {
  const tables = db.prepare("SELECT sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%'").all()
  const version = db.prepare('PRAGMA user_version').get()?.user_version
  const expected = version === 1 ? [schema] : [schema, ...migration.migrationSchema]
  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1 || version > 13) fail('INVALID')
  if (version >= 3) expected.push(catalog.catalogSchema)
  if (version >= 4) expected.push(...images.imageSchema)
  if (version >= 5) expected.push(metadata.metadataSchema)
  if (version >= 6) expected.push(...publications.publicationSchema)
  if (version >= 9) expected.push(...ledger.evaluationSchema)
  if (version >= 10) expected.push(...reviews.reviewSchema)
  if (version >= 11) expected.push(...folders.folderSchema)
  if (version >= 13) expected.push(...combinationConsentSchema)
  if (db.prepare('PRAGMA application_id').get()?.application_id !== appId ||
      tables.length !== expected.length || expected.some(sql => !tables.some(table => table.sql === sql))) fail('INVALID')
  return version
}

function checkHistory(db: DatabaseSync) {
  if (db.prepare('SELECT id FROM revisions GROUP BY id HAVING count(*) <> max(version)').get()) fail('INVALID')
}

function verify(db: DatabaseSync, deep = false) {
  const version = verifySchema(db)
  if (version >= 3) catalog.validateCatalog(db)
  if (version >= 5) metadata.validateMetadata(db)
  if (version >= 11) folders.verifyFolders(db)
  checkHistory(db)
  if (version >= 9) ledger.verifyLedger(db, row => snapshot(row, db), deep)
  if (version >= 10) reviews.verifyReviews(db, row => snapshot(row, db), deep)
  if (!deep) return
  if (version >= 6) publications.verifyPublications(db, row => snapshot(row, db))
  if (version !== 1) migration.verifyMigrations(db)
  if (db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') fail('INVALID')
  for (const row of db.prepare('SELECT * FROM revisions').iterate()) {
    const record = snapshot(row, version >= 4 ? db : undefined)
    checkToken(row.operation_id)
    checkToken(record.id)
  }
}

function requireDirectory(directory: string) {
  if (typeof directory !== 'string' || !isAbsolute(directory)) fail('INVALID')
}

// Only the store can mint trash receipts. Validate the full sequence, including
// exact copies on both transitions. Never treat an arbitrary prefix as a deletion.
function trashState(db: DatabaseSync, id: string) {
  let trashed = false
  const read = db.prepare('SELECT * FROM revisions WHERE id=? AND version=?')
  for (const row of db.prepare('SELECT version,operation_id FROM revisions WHERE id=? ORDER BY version').all(id)) {
    const version = Number(row.version)
    if (!String(row.operation_id).startsWith('trash:')) {
      if (trashed) fail('INVALID')
      continue
    }
    const receipt = 'trash:' + id + ':' + (version - 1) + ':' + Number(!trashed)
    if (version <= 1 || row.operation_id !== receipt) fail('INVALID')
    const previous = snapshot(read.get(id, version - 1) ?? fail('INVALID'), db)
    const current = snapshot(read.get(id, version) ?? fail('INVALID'), db)
    if (!isDeepStrictEqual(current.body, previous.body)) fail('INVALID')
    trashed = !trashed
  }
  return Number(trashed)
}

// Rebuild only demonstrably missing or stale catalog rows on a private copy.
// Never discard an orphan catalog entry or infer missing history from a surviving head.
function recoverCatalog(db: DatabaseSync) {
  if (verifySchema(db) < 4 || db.prepare('PRAGMA foreign_key_check').get()) fail('INVALID')
  checkHistory(db)
  const rows = db.prepare(`SELECT r.id, r.version, c.trashed FROM revisions r
    JOIN (SELECT id,max(version) AS version FROM revisions GROUP BY id) h USING(id,version)
    LEFT JOIN work_catalog c ON c.id=r.id WHERE c.version IS NULL OR c.version<>r.version ORDER BY r.id`).all()
  if (!rows.length) throw new Error('NO_INDEX_GAPS: no missing or stale catalog entries to recover.')
  const read = db.prepare('SELECT * FROM revisions WHERE id=? AND version=?')
  const mark = db.prepare('UPDATE work_catalog SET trashed=? WHERE id=?')
  db.exec('BEGIN IMMEDIATE')
  try {
    for (const row of rows) {
      const head = read.get(String(row.id), Number(row.version)) ?? fail('INVALID')
      const item = snapshot(head, db)
      catalog.indexSnapshot(db, item, '1970-01-01T00:00:00.000Z')
      const trashed = trashState(db, item.id)
      if (row.trashed === null) mark.run(trashed, item.id)
      else if (row.trashed !== trashed) fail('INVALID') // Conflicting visibility evidence; do not guess.
    }
    db.exec('COMMIT')
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  }
  return rows.map(row => ({ id: String(row.id), version: Number(row.version), missing: row.trashed === null }))
}

function requireStoppedFile(path: string) {
  const file = lstatSync(path, { throwIfNoEntry: false, bigint: true })
  if (!file?.isFile()) fail('INVALID')
  if (['-journal', '-wal', '-shm'].some(suffix => lstatSync(path + suffix, { throwIfNoEntry: false }))) {
    throw new Error('PENDING_JOURNAL: stop the service and preserve all files. Do not delete SQLite sidecars; use a verified backup.')
  }
  return [file.dev, file.ino, file.size, file.mtimeNs, file.ctimeNs]
}

function restoreError(reason: string, advice: string): never {
  // Keep the established API classification while exposing an actionable CLI reason.
  throw Object.assign(new Error(reason + ': ' + advice), { code: 'INVALID', restoreReason: reason })
}

// SQLite can return zeros for a short read on the final page and still pass
// integrity_check. Check physical framing before allowing SQLite to open the copy.
function verifyBackupPages(path: string, bytes: bigint, backup: boolean) {
  const header = Buffer.alloc(100)
  const fd = openSync(path, 'r')
  try {
    if (readSync(fd, header, 0, header.length, 0) !== header.length)
      restoreError('BACKUP_INCOMPLETE', '备份头不完整。请保留原件，重新取得完整备份。')
  } finally { closeSync(fd) }
  if (!header.subarray(0, 16).equals(Buffer.from('SQLite format 3\0')))
    restoreError('BACKUP_FORMAT', '文件不是 SQLite 备份。请选择工作库导出的完整备份。')
  // Even with no sidecars, a copied WAL-mode main file may be missing commits.
  // WorkStore.backup() always exports a standalone rollback-mode snapshot.
  if (backup && (header[18] !== 1 || header[19] !== 1)) {
    if (header[18] === 2 || header[19] === 2)
      restoreError('BACKUP_WAL_MODE', 'WAL 模式主文件可能缺少最新提交。请保留完整原库及伴生文件，用 backup 重新导出独立备份。')
    restoreError('BACKUP_FORMAT', 'SQLite 读写格式不受支持。请改用工作库导出的独立备份。')
  }
  const encoded = header.readUInt16BE(16)
  const pageSize = encoded === 1 ? 65536 : encoded
  if (pageSize < 512 || (pageSize & (pageSize - 1)) !== 0)
    restoreError('BACKUP_FORMAT', '备份页大小无效。请保留原件并改用经过核验的备份。')
  const pages = header.readUInt32BE(28)
  const declared = pages !== 0 && header.readUInt32BE(24) === header.readUInt32BE(92)
  if (bytes % BigInt(pageSize) !== 0n || (declared && bytes !== BigInt(pages) * BigInt(pageSize)))
    restoreError('BACKUP_INCOMPLETE', '备份长度与 SQLite 页不符，可能被截断。请保留原件，重新取得完整备份。')
}

type OfflineSource = { path: string; mode: 'restore' | 'recover-index' }

function copyInto(source: DatabaseSync | OfflineSource, target: string) {
  // Normal backups use a consistent SQLite snapshot. For offline operations,
  // copy bytes first so SQLite never opens, repairs or creates sidecars at the source.
  const privateDir = 'mode' in source ? mkdtempSync(join(dirname(target), '.wa-copy-')) : null
  const temp = privateDir ? join(privateDir, 'workspace.tmp') : target + '.' + randomUUID() + '.tmp'
  let owned = !privateDir
  let repaired: ReturnType<typeof recoverCatalog> = []
  try {
    if ('mode' in source) {
      const before = requireStoppedFile(source.path)
      verifyBackupPages(source.path, before[2], source.mode === 'restore')
      copyFileSync(source.path, temp, constants.COPYFILE_EXCL)
      owned = true
      if (!isDeepStrictEqual(before, requireStoppedFile(source.path)) || lstatSync(temp, { bigint: true }).size !== before[2]) fail('INVALID')
    } else source.prepare('VACUUM INTO ?').run(temp)
    chmodSync(temp, 0o600)
    const copy = connect(temp, !('mode' in source))
    try {
      if ('mode' in source) {
        copy.exec('PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON')
        if (source.mode === 'recover-index') {
          if (copy.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') fail('INVALID')
          repaired = recoverCatalog(copy)
        }
      }
      verify(copy, true)
    } finally { copy.close() }
    // Never replace a path another process has created.
    try { linkSync(temp, target) } catch (issue) {
      if ((issue as NodeJS.ErrnoException).code === 'EEXIST') throw issue
      copyFileSync(temp, target, constants.COPYFILE_EXCL)
    }
    return repaired
  } finally {
    if (owned) {
      // Only remove SQLite's known temporary files in our private directory,
      // never sidecars at the input path or arbitrary files left in the target.
      for (const suffix of privateDir ? ['-journal', '-shm', '-wal', ''] : ['']) {
        if (lstatSync(temp + suffix, { throwIfNoEntry: false })?.isFile()) unlinkSync(temp + suffix)
      }
    }
    if (privateDir) {
      try { rmdirSync(privateDir) } catch { /* Do not recursively remove unexpected entries. */ }
    }
  }
}

function newCopy(source: OfflineSource, newDirectory: string) {
  mkdirSync(newDirectory, { mode: 0o700 })
  try { return copyInto(source, join(newDirectory, filename)) }
  catch (error) {
    // Only remove the empty directory we just reserved. Never recursively clean it.
    try { rmdirSync(newDirectory) } catch { /* Leave unexpected files untouched. */ }
    throw error
  }
}

// Only a new directory is accepted; no in-place replacement or live connection swap.
export function restore(backupPath: string, newDirectory: string): void {
  if (typeof newDirectory !== 'string' || !isAbsolute(newDirectory) || typeof backupPath !== 'string' || !isAbsolute(backupPath))
    restoreError('RESTORE_PATH', '请提供备份文件与新目录的绝对路径。')
  if (lstatSync(newDirectory, { throwIfNoEntry: false }))
    restoreError('RESTORE_TARGET_EXISTS', '目标已存在，未覆盖。请选择尚不存在的新目录。')
  if (!lstatSync(backupPath, { throwIfNoEntry: false })?.isFile())
    restoreError('BACKUP_PATH', '找不到普通备份文件。请核对文件路径，不要选择文件夹或符号链接。')
  newCopy({ path: backupPath, mode: 'restore' }, newDirectory)
}

export function recoverIndex(source: string, newDirectory: string) {
  requireDirectory(source)
  requireDirectory(newDirectory)
  if (!lstatSync(source, { throwIfNoEntry: false })?.isDirectory() || existsSync(newDirectory)) fail('INVALID')
  const target = join(realpathSync(dirname(newDirectory)), basename(newDirectory))
  const rel = relative(realpathSync(source), target)
  if (!isAbsolute(rel) && !rel.startsWith('..' + sep)) fail('INVALID')
  return newCopy({ path: join(source, filename), mode: 'recover-index' }, target)
}

export class WorkStore {
  private readonly db: DatabaseSync
  readonly rootDirectory: string

  constructor(directory: string, options: { create?: boolean } = {}) {
    requireDirectory(directory)
    if (options.create === false && !existsSync(join(directory, filename))) {
      throw Object.assign(new Error('找不到原工作库，未创建空库。'), { code: 'MISSING_LIBRARY' })
    }
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    const path = join(directory, filename)
    const fresh = !lstatSync(path, { throwIfNoEntry: false })
    if (lstatSync(directory).isSymbolicLink() || (!fresh && !lstatSync(path).isFile())) fail('INVALID')
    // A missing database alongside an old identity, journal, staging file, pack
    // or backup is not a fresh library. Reusing the UUID would admit stale tabs.
    if (fresh && readdirSync(directory).length) {
      throw Object.assign(new Error('MISSING_LIBRARY: directory is not empty. Preserve it; restore a backup to a new directory or choose an empty directory.'), { code: 'MISSING_LIBRARY' })
    }
    this.rootDirectory = directory
    this.db = connect(path)
    try {
      this.db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF')
      if (fresh) {
        chmodSync(path, 0o600)
        this.db.exec('BEGIN IMMEDIATE')
        if (!this.db.prepare('SELECT 1 FROM sqlite_schema').get()) {
          this.db.exec(schema + '; PRAGMA application_id=' + appId + '; PRAGMA user_version=1')
        }
        this.db.exec('COMMIT')
      }
      // A single consistent read transaction checks the index and version numbers,
      // not every body/image. Full verification remains mandatory for copied data.
      this.db.exec('BEGIN')
      try {
        verify(this.db)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'INVALID') throw error
        throw Object.assign(new Error('INVALID: library schema, catalog or history mismatch. Keep the source; restore a backup into a fresh directory. For a missing index see recover-index.'), { code: 'INVALID' })
      }
      this.db.exec('END')
      if (Number(this.db.prepare('PRAGMA user_version').get()?.user_version) < 5) {
        // Upgrade recognized v1–v4 databases atomically; old backup files stay read-only.
        this.db.exec('BEGIN IMMEDIATE')
        if (this.db.prepare('PRAGMA user_version').get()?.user_version === 1) {
          for (const sql of migration.migrationSchema) this.db.exec(sql)
          this.db.exec('PRAGMA user_version=2')
        }
        if (this.db.prepare('PRAGMA user_version').get()?.user_version === 2) {
          this.db.exec(catalog.catalogSchema)
          for (const row of this.db.prepare(`SELECT r.* FROM revisions r JOIN
            (SELECT id,max(version) AS version FROM revisions GROUP BY id) USING(id,version)`).iterate()) {
            catalog.indexSnapshot(this.db, snapshot(row), '1970-01-01T00:00:00.000Z')
          }
          this.db.exec('PRAGMA user_version=3')
        }
        if (this.db.prepare('PRAGMA user_version').get()?.user_version === 3) {
          for (const sql of images.imageSchema) this.db.exec(sql)
          const update = this.db.prepare('UPDATE revisions SET body=? WHERE id=? AND version=?')
          for (const row of this.db.prepare("SELECT id, version, body FROM revisions WHERE instr(lower(body),'data:image/')>0").iterate()) {
            const packed = images.pack(this.db, String(row.id), Number(row.version), String(row.body))
            if (packed !== row.body) update.run(packed, String(row.id), Number(row.version))
          }
          this.db.exec('PRAGMA user_version=4')
        }
        if (this.db.prepare('PRAGMA user_version').get()?.user_version === 4) {
          this.db.exec(metadata.metadataSchema)
          this.db.exec('PRAGMA user_version=5')
        }
        verify(this.db, true)
        this.db.exec('COMMIT')
      }
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  assetStats() { return images.stats(this.db) }
  libraryUsage() { return libraryUsage(this.db, join(this.rootDirectory, filename)) }

  directory(): catalog.Summary[] { return catalog.directory(this.db) }

  /** Directory/metadata expose neither the private scope nor any raw answers.
   * Only reserved targets need a scope lookup; SQLite extracts it without opening a chart codec. */
  canListCalibrationSummary(id: string, library: unknown): boolean {
    if (!id.startsWith(calibrationGalleryWorkPrefix)) return true
    const row = this.db.prepare(
      "SELECT json_extract(d,'$.type') AS type,json_extract(d,'$.origin.source.library') AS scope FROM " +
      "(SELECT CASE WHEN json_valid(r.body->>'$.document') THEN r.body->>'$.document' ELSE '{}' END AS d " +
      "FROM work_catalog c JOIN revisions r ON r.id=c.id AND r.version=c.version WHERE c.id=? AND c.kind='matrix')"
    ).get(id)
    return row?.type !== calibrationSnapshotType || (validId(library) && row.scope === library)
  }

  /** Fetch the scope only for the reserved deterministic targets; never hydrate
   * the proof or raw observations when deciding visibility of ordinary rows. */
  canListRawMetricSummary(id: string, library: unknown): boolean {
    if (!id.startsWith(rawMetricMatrixWorkPrefix)) return true
    const row = this.db.prepare(
      "SELECT json_extract(d,'$.type') AS type,json_extract(d,'$.source.library') AS scope FROM " +
      "(SELECT CASE WHEN json_valid(r.body->>'$.document') THEN r.body->>'$.document' ELSE '{}' END AS d " +
      "FROM work_catalog c JOIN revisions r ON r.id=c.id AND r.version=c.version WHERE c.id=? AND c.kind='matrix')"
    ).get(id)
    return row?.type !== rawMetricMatrixEnvelopeType || (validId(library) && row.scope === library)
  }

  /** Only deterministic quarter targets need this scope check; never expose their source IDs. */
  canListQuarterSummary(id: string, library: unknown): boolean {
    if (!id.startsWith(quarterGalleryWorkPrefix)) return true
    const row = this.db.prepare(
      "SELECT json_extract(d,'$.type') AS type,json_extract(d,'$.origin.source.library') AS scope FROM " +
      "(SELECT CASE WHEN json_valid(r.body->>'$.document') THEN r.body->>'$.document' ELSE '{}' END AS d " +
      "FROM work_catalog c JOIN revisions r ON r.id=c.id AND r.version=c.version WHERE c.id=? AND c.kind='matrix')"
    ).get(id)
    return row?.type !== quarterSnapshotType || (validId(library) && row.scope === library)
  }

  canListPersonalitySummary(id: string, library: unknown): boolean {
    if (!id.startsWith(personalityGalleryWorkPrefix)) return true
    const row = this.db.prepare(
      "SELECT json_extract(d,'$.type') AS type,json_extract(d,'$.source.library') AS scope FROM " +
      "(SELECT CASE WHEN json_valid(r.body->>'$.document') THEN r.body->>'$.document' ELSE '{}' END AS d " +
      "FROM work_catalog c JOIN revisions r ON r.id=c.id AND r.version=c.version WHERE c.id=? AND c.kind='matrix')"
    ).get(id)
    return row?.type !== personalityMatrixEnvelopeType || (validId(library) && row.scope === library)
  }

  /** Stable benchmark destinations are scoped without decoding their private cells. */
  canListBenchmarkEditionSummary(id: string, library: unknown): boolean {
    if (!id.startsWith(benchmarkEditionGalleryWorkPrefix)) return true
    const row = this.db.prepare(
      "SELECT json_extract(d,'$.type') AS type,json_extract(d,'$.source.library') AS scope FROM " +
      "(SELECT CASE WHEN json_valid(r.body->>'$.document') THEN r.body->>'$.document' ELSE '{}' END AS d " +
      "FROM work_catalog c JOIN revisions r ON r.id=c.id AND r.version=c.version WHERE c.id=? AND c.kind='matrix')"
    ).get(id)
    return row?.type !== benchmarkEditionMatrixType || (validId(library) && row.scope === library)
  }

  /** Ordinary directory summaries carry no private origin. A restored copy
   * outside its original library is not an authorized catalog entry. */
  canListProtectedPairedChartSummary(id: string, library: unknown): boolean {
    return catalog.canListProtectedPairedChart(this.db, id, library)
  }

  canListProtectedLinkedChartSummary(id: string, library: unknown): boolean {
    if (!id.startsWith(protectedLinkedChartWorkPrefix)) return true
    const row = this.db.prepare(
      "SELECT json_extract(d,'$.type') AS type,json_extract(d,'$.privateOrigin.source.library') AS scope," +
      "json_extract(d,'$.privateOrigin.nativeSource.library') AS nativeScope FROM " +
      "(SELECT CASE WHEN json_valid(r.body->>'$.document') THEN r.body->>'$.document' ELSE '{}' END AS d " +
      "FROM work_catalog c JOIN revisions r ON r.id=c.id AND r.version=c.version WHERE c.id=? AND c.kind='chart')"
    ).get(id)
    return row?.type !== protectedLinkedChartEnvelope || (validId(library) && row.scope === library && row.nativeScope === library)
  }

  /** List no foreign private pairs, and never return their source scope.
   * A directory can do one optional indexed lookup for a whole group of summaries. */
  unscopedPairedSummaries(library: unknown, id: string | null = null): Set<string> {
    const scope = validId(library) ? library : ''
    const target = id ?? ''
    return new Set(this.db.prepare(
      "SELECT id FROM (SELECT c.id,CASE WHEN json_valid(r.body->>'$.document') THEN r.body->>'$.document' ELSE '{}' END AS d " +
      "FROM work_catalog c JOIN revisions r ON r.id=c.id AND r.version=c.version WHERE c.kind='matrix' AND (? = '' OR c.id=?)) " +
      "WHERE json_extract(d,'$.type')=? AND (? = '' OR json_extract(d,'$.privateOrigin.source.library') IS NOT ?)"
    ).all(target, target, pairedMatrixWorkEnvelope, scope, scope).map(row => String(row.id)))
  }

  /** Dedicated local schema-5 editions; other protocols cannot implicitly turn sources on. */
  combinationRankingPublications(id:string){return combinationPublications.combinationIndex(this.db,id)}
  previewCombinationRankingPublication(id:string,v:number,sources:boolean){return combinationPublications.combinationPreview(this.db,id,v,sources,row=>snapshot(row,this.db))}
  combinationRankingPublication(id:string,v:number){return combinationPublications.combinationRead(this.db,id,v,row=>snapshot(row,this.db))}
  publishCombinationRanking(id:string,input:unknown){return combinationPublications.saveCombination(this.db,libraryIdentity(this).id,id,input,row=>snapshot(row,this.db),()=>verify(this.db,true))}
  combinationMatrixPublications(id:string){return combinationPublications.combinationMatrixEditions.index(this.db,id)}
  previewCombinationMatrixPublication(id:string,v:number,sources:boolean){return combinationPublications.combinationMatrixEditions.preview(this.db,id,v,sources,row=>snapshot(row,this.db))}
  combinationMatrixPublication(id:string,v:number){return combinationPublications.combinationMatrixEditions.read(this.db,id,v,row=>snapshot(row,this.db))}
  publishCombinationMatrix(id:string,input:unknown){return combinationPublications.combinationMatrixEditions.save(this.db,libraryIdentity(this).id,id,input,row=>snapshot(row,this.db),()=>verify(this.db,true))}

  /** v12 native data editions: the HTTP router first verifies the explicitly joined library. */
  nativeChartPublications(id:string){return nativePublications.nativeIndex(this.db,id,row=>snapshot(row,this.db))}
  previewNativeChartPublication(id:string,version:number){return nativePublications.nativePreview(this.db,id,version,row=>snapshot(row,this.db))}
  nativeChartPublication(id:string,version:number){return nativePublications.nativeRead(this.db,id,version,row=>snapshot(row,this.db))}
  publishNativeChart(id:string,raw:unknown){return nativePublications.saveNative(this.db,id,raw,row=>snapshot(row,this.db),()=>verify(this.db,true))}

  publications(id: string, kind: 'matrix' | 'ranking' = 'matrix') { return publications.index(this.db, id, kind) }
  publication(id: string, version: number, kind: 'matrix' | 'ranking' = 'matrix') {
    return publications.read(this.db, id, version, kind)
  }
  publicationReviews(library: string, id: string, version: number, kind: 'matrix' | 'ranking', input?: JsonValue) {
    return reviews.review(this.db, row => snapshot(row, this.db), { library, id, version, kind },
      input === undefined ? undefined : { input, append: request => this.append(request, bodyJSON(request)) })
  }
  previewRankingPublication(id: string, version: number) {
    return publications.previewRanking(this.db, id, version, () => this.get(id))
  }
  publishRanking(id: string, version: number, includePublicSources: boolean) {
    return publications.save(this.db, id, version, () => this.get(id), 'ranking', includePublicSources)
  }
  publishMatrix(id: string, version: number) {
    if (id.startsWith(protectedPairedChartWorkPrefix) && isProtectedPairedChartSnapshot(this.get(id))) {
      throw new ProtectedPairedChartPublicationUnsupported()
    }
    return publications.save(this.db, id, version, () => {
      const item = this.get(id)
      if (isLinkedMatrixSnapshot(item)) throw new LinkedMatrixPublicationUnsupported()
      if (isCalibrationMatrixSnapshot(item)) throw new CalibrationMatrixPublicationUnsupported()
      if (isPairedMatrixSnapshot(item)) throw new PairedMatrixPublicationUnsupported()
      if (isQuarterMatrixSnapshot(item)) throw new QuarterMatrixPublicationUnsupported()
      if (isRawMetricMatrixSnapshot(item)) throw new RawMetricMatrixPublicationUnsupported()
      if (isPersonalityMatrixSnapshot(item)) throw new PersonalityMatrixPublicationUnsupported()
      if (isBenchmarkEditionMatrixSnapshot(item)) throw new BenchmarkEditionMatrixPublicationUnsupported()
      return item
    })
  }

  // The public directory builds the hidden-pair set once for a whole list;
  // a direct lookup limits that query to the exact requested work.
  /** Read only the format and recorded library, not row values or local evidence. */
  canListFixedSideSummary(id:string,library:unknown):boolean {
    if(!/^(?:fixed|gain|handoff)-[0-9a-f]{64}$/.test(id))return true
    const r=this.db.prepare("SELECT json_extract(d,'$.type') AS type,json_extract(d,'$.version') AS version,"+
      "CASE json_extract(d,'$.version') WHEN 5 THEN json_extract(d,'$.fixedSideOrigin.source.library') WHEN 6 THEN json_extract(d,'$.gainOrigin.baseline.record.source.library') WHEN 7 THEN json_extract(d,'$.privateHandoff.library') END AS scope, json_extract(d,'$.privateHandoff.workId') AS handoffId FROM "+
      "(SELECT CASE WHEN json_valid(r.body->>'$.document') THEN r.body->>'$.document' ELSE '{}' END AS d "+
      "FROM work_catalog c JOIN revisions r ON r.id=c.id AND r.version=c.version WHERE c.id=? AND c.kind='matrix')").get(id)
    if(isPrivateDerivedHandoffId(id))return r?.type==='wildbench-matrix'&&r.version===7&&r.handoffId===id&&validId(library)&&r.scope===library
    return r?.type!=='wildbench-matrix'||(r?.version!==5&&r?.version!==6)||(validId(library)&&r.scope===library)
  }
  canListDirectoryItem(id: string, library: unknown, hiddenPairs?: ReadonlySet<string>) {
    const denied = hiddenPairs ?? this.unscopedPairedSummaries(library, id)
    return !denied.has(id) && this.canListFixedSideSummary(id,library) && this.canListCalibrationSummary(id, library) &&
      this.canListQuarterSummary(id, library) && this.canListRawMetricSummary(id, library) &&
      this.canListBenchmarkEditionSummary(id, library) && this.canListPersonalitySummary(id, library) &&
      this.canListProtectedLinkedChartSummary(id, library) && this.canListProtectedPairedChartSummary(id, library)
  }
  visibleFolderHead(id: string, kind: import('../../shared/work-folders').FolderWorkKind, library: string) {
    if (!validId(id) || !validId(library)) return undefined
    const row = this.db.prepare('SELECT version FROM work_catalog WHERE id=? AND kind=? AND trashed=0').get(id,kind)
    if (!row || typeof row.version !== 'number' || !Number.isSafeInteger(row.version) || row.version < 1) return undefined
    if (kind !== 'ranking' && !this.canListDirectoryItem(id,library)) return undefined
    return row.version
  }

  allFolderPlacements(library: string) {
    if (!validId(library)) fail('INVALID')
    return folders.allPlacements(this.db, () => {
      const denied = this.unscopedPairedSummaries(library)
      return (id,kind) => kind === 'ranking' || this.canListDirectoryItem(id,library,denied)
    })
  }
  folderDirectory() { return folders.listFolders(this.db) }
  createFolder(input: unknown) { return folders.createFolder(this.db, input, () => verify(this.db, true)) }
  // These take a *server-owned*, joined-library metadata visibility guard; not a client argument.
  folderForWork(id: string, kind: import('../../shared/work-folders').FolderWorkKind, visible: folders.VisibleHead) {
    return folders.folderPlacement(this.db, id, kind, visible)
  }
  moveWorkToFolder(input: unknown, visible: folders.VisibleHead) { return folders.moveFolderWork(this.db, input, visible) }

  recentEdits(items: boolean) { return metadata.recentEdits(this.db, items) }
  workMetadata(id: string, items: boolean) {
    checkToken(id)
    return metadata.read(this.db, items, id)
  }
  changeMetadata(id: string, items: boolean, data: Record<string, unknown>) {
    checkToken(id)
    return metadata.change(this.db, items, id, data)
  }

  // A revision and its operation are the same immutable row. Read that exact pair
  // and the active catalog head in one snapshot, without hydrating any work body.
  workReceipt(id: string, operationId: string, kind: 'ranking' | 'matrix' | 'chart' | 'model' | 'studio-asset' | 'studio-asset-edit') {
    checkToken(id)
    checkToken(operationId)
    if (kind === 'model' && id !== 'workspace-models') return null
    // A Studio edit is neither an independent creation nor a model-card
    // operation, even for an asset which also appears in the shared catalog.
    const edit = 'studio-asset-edit-'
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    if (kind === 'studio-asset-edit') {
      if (!operationId.startsWith(edit) || !uuid.test(operationId.slice(edit.length))) return null
    } else if ((kind === 'studio-asset' || kind === 'model') && operationId.startsWith(edit)) return null
    // Only Studio's independent new asset IDs. This does not broaden the
    // workspace-models receipt to named providers or migrated assets.
    if (kind === 'studio-asset' && !uuid.test(id)) return null
    const storedKind = kind === 'model' || kind === 'studio-asset' || kind === 'studio-asset-edit' ? 'asset' : kind
    const row = this.db.prepare(`SELECT c.version, r.version AS accepted
      FROM work_catalog c LEFT JOIN revisions r ON r.id=c.id AND r.operation_id=?
      WHERE c.id=? AND c.kind=? AND c.trashed=0`).get(operationId, id, storedKind)
    return row ? { version: Number(row.version), acceptedVersion: row.accepted === null ? null : Number(row.accepted) } : null
  }

  // Migrated card catalogs have their own operation scope. A legacy prefix
  // alone does not prove membership. A selected batch may refer to the same
  // catalog as a duplicate; both the selected batch and its owner must live.
  // Read only the small migration summaries, never the archived raw input.
  migratedModelReceipt(id: string, operation: string, batch: string) {
    if (!/^legacy-[0-9a-f]{64}$/.test(id) || !/^[0-9a-f]{64}$/.test(batch) ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(operation)) return null
    const row = this.db.prepare(`SELECT c.version, r.version AS accepted
      FROM work_catalog c
      JOIN migration_keys k ON k.work_id=c.id
      JOIN migration_batches owner ON owner.batch_id=k.batch_id AND owner.rolled_back=0
      JOIN migration_batches selected ON selected.batch_id=? AND selected.rolled_back=0
      JOIN revisions origin ON origin.id=c.id AND origin.version=1
        AND origin.operation_id=('import:' || k.batch_id || ':' || c.id)
      LEFT JOIN revisions r ON r.id=c.id AND r.operation_id=?
      WHERE c.id=? AND c.kind='asset' AND c.trashed=0
        AND c.version=(SELECT max(version) FROM revisions WHERE id=c.id)
        AND EXISTS (SELECT 1 FROM json_each(owner.summary) a
          WHERE json_extract(a.value,'$.key')='wildbench-custom-models-v1'
            AND json_extract(a.value,'$.id')=c.id AND json_extract(a.value,'$.status')='new')
        AND EXISTS (SELECT 1 FROM json_each(selected.summary) b
          WHERE json_extract(b.value,'$.key')='wildbench-custom-models-v1'
            AND json_extract(b.value,'$.id')=c.id AND json_extract(b.value,'$.status') IN ('new','duplicate'))`)
      .get(batch, operation, id)
    return row ? { version: Number(row.version), acceptedVersion: row.accepted === null ? null : Number(row.accepted) } : null
  }

  providerProof(id: string, from: number, to: number, field: string, batch: string, operation?: string) {
    return providerProof(this.db, id, from, to, field, batch, operation)
  }

  providerReceipt(id: string, operation: string, batch: string) {
    return providerReceipt(this.db, id, operation, batch)
  }

  modelUndoProof(operation: string, from: number, to: number) {
    checkToken(operation)
    return modelUndoProof(this.db, operation, from, to)
  }

  // Only the requested immutable revision, with its active ranking head at
  // lookup time. No history walk, "recent" update, recovery or new revision.
  activeRankingRevision(id: string, baseVersion: number) {
    checkToken(id)
    if (!Number.isSafeInteger(baseVersion) || baseVersion < 1) fail('INVALID')
    const row = this.db.prepare(`SELECT r.id, r.version, r.body, c.version AS head
      FROM work_catalog c JOIN revisions r ON r.id=c.id AND r.version=?
      WHERE c.id=? AND c.kind='ranking' AND c.trashed=0 AND c.version>=r.version
      AND c.version=(SELECT MAX(version) FROM revisions WHERE id=c.id)`).get(baseVersion, id)
    return row ? { revision: snapshot(row, this.db), head: Number(row.head) } : null
  }

  // The catalog and both immutable revisions are selected by exact IDs in one
  // read. Never reuse body.updatedAt as the time of a restore. The edit clock
  // records only the last content save, not historical events or trash toggles.
  revisionPair(id: string, kind: 'matrix' | 'ranking', head: number, from: number, to: number) {
    checkToken(id)
    if (![head, from, to].every(v => Number.isSafeInteger(v) && v > 0 && v <= head)) fail('INVALID')
    const rows = this.db.prepare(`SELECT c.version AS head, r.id, r.version, r.body,
        CASE WHEN r.version=c.version AND substr(r.operation_id,1,6)<>'trash:'
          AND substr(r.operation_id,1,7)<>'import:' THEN m.lastEditedAt END AS eventAt
      FROM work_catalog c LEFT JOIN work_metadata m ON m.id=c.id
      LEFT JOIN revisions r ON c.id=r.id AND c.version=? AND r.version IN (?,?)
      WHERE c.id=? AND c.kind=? AND c.trashed=0
        AND c.version=(SELECT MAX(version) FROM revisions WHERE id=c.id)`).all(head, from, to, id, kind)
    if (!rows.length) return null
    if (rows[0].head !== head) fail('VERSION_CONFLICT')
    const read = (version: number) => {
      const row = rows.find(r => r.version === version) ?? fail('INVALID')
      return { ...snapshot(row, this.db), eventAt: typeof row.eventAt === 'string' ? row.eventAt : null }
    }
    const first = read(from)
    return { from: first, to: from === to ? first : read(to) }
  }

  history(id: string): Snapshot[] {
    checkToken(id)
    return this.db.prepare('SELECT * FROM revisions WHERE id=? ORDER BY version DESC').all(id).map(row => snapshot(row, this.db))
  }

  recent(id: string): void {
    checkToken(id)
    if (!this.db.prepare('UPDATE work_catalog SET lastOpened=? WHERE id=? AND trashed=0 RETURNING id')
      .get(new Date().toISOString(), id)) fail('INVALID')
  }

  recover(id: string, version: number, targetVersion: number, operationId: string, joinedWorkLibrary?: string) {
    checkToken(id)
    if (!Number.isSafeInteger(targetVersion) || targetVersion < 1 || targetVersion > version) fail('INVALID')
    const row = this.db.prepare('SELECT * FROM revisions WHERE id=? AND version=?').get(id, targetVersion)
    if (!row) fail('INVALID')
    const historical = snapshot(row, this.db)
    return this.save({ id, baseVersion: version, operationId, body: historical.body },
      undefined, undefined, joinedWorkLibrary, undefined, undefined, undefined,
      isPersonalityMatrixSnapshot(historical) ? targetVersion : undefined)
  }

  trash(id: string, version: number, trashed: boolean, joinedWorkLibrary?: string): Snapshot {
    checkToken(id)
    if (!Number.isSafeInteger(version) || version < 1 || typeof trashed !== 'boolean') fail('INVALID')
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const current = this.get(id)
      if (!current) fail('INVALID')
      const handoff=privateDerivedHandoffBindingOf(current.body.document)
      if(handoff && (handoff.workId!==id||handoff.library!==joinedWorkLibrary||libraryIdentity(this).id!==joinedWorkLibrary))fail('INVALID')
      if (isProtectedLinkedChartSnapshot(current) &&
          (requiresProtectedLinkedChartRestore(current, joinedWorkLibrary) || libraryIdentity(this).id !== joinedWorkLibrary)) {
        throw new ProtectedLinkedChartRestoreRequired()
      }
      if (isProtectedPairedChartSnapshot(current) &&
          (requiresProtectedPairedChartRestore(current, joinedWorkLibrary) || libraryIdentity(this).id !== joinedWorkLibrary)) {
        throw new ProtectedPairedChartRestoreRequired()
      }
      const linked = privateLinked(current.body)
      if (linked) assertPrivateLinkedLibrary(linked, joinedWorkLibrary, this)
      const calibration = privateCalibration(current.body)
      if (calibration) assertPrivateCalibrationLibrary(calibration, joinedWorkLibrary, this)
      const paired = privatePaired(current.body)
      if (paired) assertPrivatePairedLibrary(paired, joinedWorkLibrary, this)
      const quarter = privateQuarter(current.body)
      if (quarter) assertPrivateQuarterLibrary(quarter, joinedWorkLibrary, this)
      const rawMetric = privateRawMetric(current.body)
      if (rawMetric) assertPrivateRawMetricLibrary(rawMetric, joinedWorkLibrary, this)
      const personality = privatePersonality(current.body)
      if (personality) assertPrivatePersonalityLibrary(personality, joinedWorkLibrary, this)
      const benchmarkEdition = privateBenchmarkEdition(current.body)
      if (benchmarkEdition) assertPrivateBenchmarkEditionLibrary(benchmarkEdition, joinedWorkLibrary, this)
      const previous = this.db.prepare('SELECT trashed FROM work_catalog WHERE id=?').get(id)
      const operation = 'trash:' + id + ':' + version + ':' + Number(trashed)
      if (current.version !== version) {
        const replay = this.db.prepare('SELECT * FROM revisions WHERE operation_id=?').get(operation)
        if (!replay) fail('VERSION_CONFLICT')
        this.db.exec('COMMIT')
        return snapshot(replay, this.db)
      }
      if (previous?.trashed === Number(trashed)) {
        this.db.exec('COMMIT')
        return current
      }
      const next = { ...current, version: version + 1 }
      this.db.prepare('INSERT INTO revisions VALUES (?, ?, ?, ?)').run(id, next.version, operation, images.pack(this.db, id, next.version, JSON.stringify(current.body)))
      this.db.prepare('UPDATE work_catalog SET trashed=?,version=?,updatedAt=? WHERE id=?')
        .run(Number(trashed), next.version, new Date().toISOString(), id)
      this.db.exec('COMMIT')
      return next
    } catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK')
      throw error
    }
  }

  list(): Snapshot[] {
    return this.db.prepare(`SELECT r.id, r.version, r.body FROM revisions r
      JOIN (SELECT id, max(version) AS version FROM revisions GROUP BY id) latest
      USING (id, version) ORDER BY r.id`).all().map(row => snapshot(row, this.db))
  }

  get(id: string): Snapshot | null {
    checkToken(id)
    const row = this.db.prepare('SELECT * FROM revisions WHERE id=? ORDER BY version DESC LIMIT 1').get(id)
    return row ? snapshot(row, this.db) : null
  }

  evaluationBatches() { return ledger.list(this.db) }
  evaluationReceipt(batchId: string, digest?: string) { return ledger.lookup(this.db, batchId, digest) }
  previewEvaluationUndo(batchId: string, id: string) {
    return ledger.previewUndo(this.db, row => snapshot(row, this.db), batchId, id)
  }
  commitEvaluation(library: string, input: unknown, undo?: { batchId: string; id: string }) {
    return ledger.commit(this.db, row => snapshot(row, this.db), request => {
      this.append(request, bodyJSON(request))
    }, library, input, undo)
  }

  // One immutable append. Only its caller owns the transaction boundary.
  private append(request: SaveRequest, body: string, joinedWorkLibrary?: string, pairedInitialVerified = false, personalityHistoryVersion?: number, privateHandoffApproved = false) {
    if (!this.db.isTransaction) fail('INVALID')
    const { id, operationId, baseVersion } = request
    const head = this.db.prepare('SELECT version,trashed,kind FROM work_catalog WHERE id=?').get(id)
    if (head && head.kind !== (request.body.kind ?? 'ranking')) fail('VERSION_CONFLICT')
    if(isPrivateDerivedHandoffId(id)&&request.body.kind!=='matrix')fail('INVALID')
    if ((head?.version ?? 0) !== baseVersion || head?.trashed === 1) fail('VERSION_CONFLICT')
    if (request.body.kind === 'matrix') {
      const interval = privateInterval(request.body)
      const timeline = privateTimeline(request.body)
      const linked = privateLinked(request.body)
      const calibration = privateCalibration(request.body)
      const paired = privatePaired(request.body)
      const quarter = privateQuarter(request.body)
      const rawMetric = privateRawMetric(request.body)
      const personality = privatePersonality(request.body)
      const benchmarkEdition = privateBenchmarkEdition(request.body)
      // Recovery and all other matrix appends share the transactional before-image.
      const current = head ? this.get(id)?.body : undefined
      // Both checks read the real original under this same BEGIN IMMEDIATE transaction.
      const analysisHead=(sid:string)=>{const r=this.db.prepare('SELECT kind,version,trashed FROM work_catalog WHERE id=?').get(sid);return r&&{kind:r.kind,version:r.version,trashed:r.trashed}}
      const handoff=checkPrivateHandoffAppend(current?.document,request.body.document,id,operationId,joinedWorkLibrary,()=>libraryIdentity(this).id,privateHandoffApproved)
      if(!handoff)for(const check of [checkFixedSideAppend,checkGainAppend])check(current?.document,request.body.document,id,operationId,joinedWorkLibrary,
        ()=>libraryIdentity(this).id,analysisHead,sid=>this.get(sid))
      if (head) {
        assertTimelineMatrixWorkUnchanged(privateTimeline(current), timeline)
        assertIntervalMatrixWorkUnchanged(privateInterval(current), interval)
        const previousLinked = privateLinked(current)
        if (previousLinked) assertPrivateLinkedLibrary(previousLinked, joinedWorkLibrary, this)
        assertLinkedMatrixUnchanged(previousLinked, linked)
        const previousCalibration = privateCalibration(current)
        if (previousCalibration) assertPrivateCalibrationLibrary(previousCalibration, joinedWorkLibrary, this)
        if (previousCalibration && calibration) assertCalibrationSnapshotUpdate(previousCalibration, calibration)
        else if (previousCalibration || calibration) {
          throw new CalibrationSourceConflict("已有作品不能升级为校准快照，也不能移除原校准来源。")
        }
        const previousPaired = privatePaired(current)
        if (previousPaired) assertPrivatePairedLibrary(previousPaired, joinedWorkLibrary, this)
        assertPairedMatrixWorkUnchanged(previousPaired, paired)
        const previousRawMetric = privateRawMetric(current)
        if (previousRawMetric) assertPrivateRawMetricLibrary(previousRawMetric, joinedWorkLibrary, this)
        if (previousRawMetric && rawMetric) {
          try { assertRawMetricMatrixWorkUnchanged(previousRawMetric, rawMetric) }
          catch { throw new RawMetricMatrixSourceConflict("原值编辑不能更改原图、同名稳定绑定或观测基线。") }
        } else if (previousRawMetric || rawMetric) {
          throw new RawMetricMatrixSourceConflict("已有作品不能升级为私有原值格式，也不能移除原值来源。")
        }
        const previousQuarter = privateQuarter(current)
        if (previousQuarter) assertPrivateQuarterLibrary(previousQuarter, joinedWorkLibrary, this)
        if (previousQuarter && quarter) assertQuarterSnapshotUpdate(previousQuarter, quarter)
        else if (previousQuarter || quarter) {
          throw new QuarterSourceConflict("已有作品不能升级为季度快照，也不能移除原季度来源。")
        }
        const previousPersonality = privatePersonality(current)
        if (previousPersonality) assertPrivatePersonalityLibrary(previousPersonality, joinedWorkLibrary, this)
        if (previousPersonality && personality) {
          try {
            if (personalityHistoryVersion !== undefined) {
              const revision = this.db.prepare('SELECT * FROM revisions WHERE id=? AND version=?').get(id, personalityHistoryVersion)
              const historical = revision && snapshot(revision, this.db)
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
        const previousEdition = privateBenchmarkEdition(current)
        if (previousEdition) assertPrivateBenchmarkEditionLibrary(previousEdition, joinedWorkLibrary, this)
        if (previousEdition && benchmarkEdition) assertBenchmarkEditionMatrixUpdate(previousEdition, benchmarkEdition)
        else if (previousEdition || benchmarkEdition) {
          throw new BenchmarkEditionSourceConflict("既有作品不能升级成受保护版本并排，也不能移除它的原定版本绑定。")
        }
      } else if (personality) {
        assertPrivatePersonalityLibrary(personality, joinedWorkLibrary, this)
        this.assertActivePersonalitySource(personality, id, operationId)
      } else if (benchmarkEdition) {
        assertPrivateBenchmarkEditionLibrary(benchmarkEdition, joinedWorkLibrary, this)
        this.assertActiveBenchmarkEditionSource(benchmarkEdition, id, operationId, joinedWorkLibrary)
      } else if (rawMetric) {
        assertPrivateRawMetricLibrary(rawMetric, joinedWorkLibrary, this)
        this.assertActiveRawMetricSource(rawMetric)
      } else if (quarter) {
        assertPrivateQuarterLibrary(quarter, joinedWorkLibrary, this)
        this.assertActiveQuarterSource(quarter, id, operationId, joinedWorkLibrary)
      } else if (paired) {
        if (!pairedInitialVerified) throw new PairedMatrixWorkConflict("新受保护配对须在事务内核准活动原图。")
      } else if (calibration) {
        assertPrivateCalibrationLibrary(calibration, joinedWorkLibrary, this)
        this.assertActiveCalibrationSource(calibration, joinedWorkLibrary)
      } else if (linked) {
        assertPrivateLinkedLibrary(linked, joinedWorkLibrary, this)
        this.assertActiveLinkedSource(linked)
      } else if (interval && !validId(joinedWorkLibrary)) {
        throw new IntervalMatrixWorkConflict("请明确加入工作库后创建私有区间矩阵。")
      } else if (timeline && !validId(joinedWorkLibrary)) {
        throw new TimelineMatrixWorkConflict("请明确加入工作库后创建私有时序快照。")
      }
    }
    const version = baseVersion + 1
    this.db.prepare('INSERT INTO revisions (id, version, operation_id, body) VALUES (?, ?, ?, ?)')
      .run(id, version, operationId, images.pack(this.db, id, version, body))
    catalog.indexSnapshot(this.db, { id, version, body: request.body })
    if (request.body.kind !== 'asset') metadata.edited(this.db, id)
    return version
  }

  private assertActiveIntervalSource(source: IntervalGallerySource, axes: string, expected: string) {
    if (!this.db.isTransaction) fail('INVALID')
    const row = this.db.prepare('SELECT kind,version,trashed FROM work_catalog WHERE id=?').get(source.id)
    const active = row?.kind === 'chart' && row.version === source.version && row.trashed === 0 ? this.get(source.id) : null
    if (!active || active.version !== source.version || active.body.kind !== 'chart' || typeof active.body.document !== 'string') {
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

  private assertActiveTimelineSource(source: TimelineGallerySource, axes: string, expected: string) {
    if (!this.db.isTransaction) fail('INVALID')
    const row = this.db.prepare('SELECT kind,version,trashed FROM work_catalog WHERE id=?').get(source.id)
    const active = row?.kind === 'chart' && row.version === source.version && row.trashed === 0 ? this.get(source.id) : null
    if (!active || active.version !== source.version || active.body.kind !== 'chart' || typeof active.body.document !== 'string') {
      throw new TimelineMatrixWorkConflict("原时序图已变更或不在活动目录；未创建快照。")
    }
    let rebuilt: string
    try { rebuilt = timelineGalleryDocument(active.body.document, source, axes) }
    catch { throw new TimelineMatrixWorkConflict("不能从原图无损核对该 UTC 时刻；未创建快照。") }
    if (rebuilt !== expected) throw new TimelineMatrixWorkConflict("快照与原图的 UTC 原始记录不一致；未创建。")
  }

  private assertActiveLinkedSource(document: LinkedMatrixWorkDocument) {
    if (!this.db.isTransaction) fail('INVALID')
    const source = document.source
    const row = this.db.prepare('SELECT kind,version,trashed FROM work_catalog WHERE id=?').get(source.id)
    const active = row?.kind === 'chart' && row.version === source.version && row.trashed === 0 ? this.get(source.id) : null
    if (!active || active.version !== source.version || active.body.id !== source.id ||
        active.body.kind !== 'chart' || typeof active.body.document !== 'string') {
      throw new LinkedMatrixWorkConflict("原档位图已变更或不在活动目录；未创建副本。")
    }
    try {
      verifyNewLinkedMatrixWorkSync(document, { id: source.id, library: source.library, version: active.version,
        raw: active.body.document }, bytes => createHash('sha256').update(bytes).digest('hex'))
    } catch {
      throw new LinkedMatrixWorkConflict("不能从活动原图核对完整连线、原始字节和最初坐标；未创建副本。")
    }
  }

  private assertActiveCalibrationSource(document: CalibrationMatrixWorkDocument, joinedWorkLibrary?: string) {
    if (!this.db.isTransaction) fail('INVALID')
    const source = document.origin.source
    const row = this.db.prepare('SELECT kind,version,trashed FROM work_catalog WHERE id=?').get(source.id)
    const head = row?.kind === 'chart' && row.version === source.version && row.trashed === 0 ? this.get(source.id) : null
    try {
      if (!head || typeof head.body.document !== 'string' ||
          createHash('sha256').update(calibrationSourceUtf8(head.body.document)).digest('hex') !== source.rawSha256) {
        throw new Error('source bytes changed')
      }
      assertCalibrationSnapshotSource(document, joinedWorkLibrary, { ...head, trashed: false })
    } catch {
      throw new CalibrationSourceConflict("不能从同库活动原图核对原始 UTF-8、完整校准队列或顺序；未创建副本。")
    }
  }

  private assertActiveRawMetricSource(document: RawMetricMatrixWorkDocument) {
    if (!this.db.isTransaction) fail('INVALID')
    const { source } = document
    const row = this.db.prepare('SELECT kind,version,trashed FROM work_catalog WHERE id=?').get(source.id)
    const active = row?.kind === 'chart' && row.version === source.version && row.trashed === 0 ? this.get(source.id) : null
    if (!active || active.version !== source.version || active.body.kind !== 'chart' || active.body.id !== source.id ||
        typeof active.body.document !== 'string') throw new RawMetricMatrixSourceConflict("来源图表已变化或不在活动目录，未创建副本。")
    try {
      verifyNewRawMetricMatrixWorkSync(document, { library: source.library, id: source.id, version: active.version,
        raw: active.body.document }, bytes => createHash('sha256').update(bytes).digest('hex'))
    } catch {
      throw new RawMetricMatrixSourceConflict("不能从活动原图核对原始字节、选中行及原始列，未创建副本。")
    }
  }

  private assertActivePersonalitySource(document: PersonalityRawMatrixWork, id: string, operationId: string) {
    if (!this.db.isTransaction) fail('INVALID')
    const { source } = document
    const hash = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex')
    const tokens = personalityGalleryTokens(hash(personalityGalleryTargetInput(document)))
    if (id !== tokens.id || operationId !== tokens.operationId || source.id === id) {
      throw new PersonalityMatrixSourceConflict("目标身份与原图及已确认的原模型选择不一致。")
    }
    const row = this.db.prepare('SELECT kind,version,trashed FROM work_catalog WHERE id=?').get(source.id)
    const head = row?.kind === 'chart' && row.version === source.version && row.trashed === 0 ? this.get(source.id) : null
    if (!head || head.body.id !== source.id || head.body.kind !== 'chart' || typeof head.body.document !== 'string') {
      throw new PersonalityMatrixSourceConflict("来源不在当前库的活动目录，或其版本已改。")
    }
    try {
      verifyNewPersonalityRawMatrixWorkSync(document, { ...source, raw: head.body.document }, hash)
    } catch {
      throw new PersonalityMatrixSourceConflict("不能核对活动原图的精确原字节、完整原池、原权重和明确选项。")
    }
  }

  private assertActiveBenchmarkEditionSource(document: BenchmarkEditionMatrixWork, id: string, operationId: string, joinedWorkLibrary?: string) {
    if (!this.db.isTransaction) fail('INVALID')
    const source = document.source
    const hash = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex')
    const tokens = benchmarkEditionGalleryTokens(hash(benchmarkEditionGalleryTargetInput(document)))
    if (id !== tokens.id || operationId !== tokens.operationId || id === source.id) {
      throw new BenchmarkEditionSourceConflict("目标标识与同库原图、原定两版或已确认的完整框选不一致。")
    }
    const row = this.db.prepare('SELECT kind,version,trashed FROM work_catalog WHERE id=?').get(source.id)
    const head = row?.kind === 'chart' && row.version === source.version && row.trashed === 0 ? this.get(source.id) : null
    assertBenchmarkEditionMatrixSource(document, joinedWorkLibrary, head && { ...head, trashed: false }, hash)
  }

  private assertActiveQuarterSource(document: QuarterMatrixWorkDocument, id: string, operationId: string, joinedWorkLibrary?: string) {
    if (!this.db.isTransaction) fail('INVALID')
    const source = document.origin.source
    const input = quarterGalleryTargetInput(serializeQuarterSnapshot(document))
    const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
    const tokens = quarterGalleryTokens(hash(new TextEncoder().encode(input)))
    if (id === source.id || id !== tokens.id || operationId !== tokens.operationId) {
      throw new QuarterSourceConflict("季度副本标识与活动原图、原始字节或完整组选取不一致。")
    }
    const row = this.db.prepare('SELECT kind,version,trashed FROM work_catalog WHERE id=?').get(source.id)
    const head = row?.kind === 'chart' && row.version === source.version && row.trashed === 0 ? this.get(source.id) : null
    assertQuarterSnapshotSource(document, joinedWorkLibrary, head && { ...head, trashed: false }, hash)
  }

  save(request: SaveRequest, modelBatch?: string, providerBatch?: string, joinedWorkLibrary?: string,
    intervalSource?: IntervalGallerySource, timelineSource?: TimelineGallerySource, pairedSource?: PairedGallerySource, personalityHistoryVersion?: number, privateHandoffApproved = false):
    { snapshot: Snapshot; replayed: boolean } {
    if (!request || typeof request !== 'object') fail('INVALID')
    const handoff=request.body?.kind==='matrix'?privateDerivedHandoffBindingOf(request.body.document):undefined
    if(handoff||isPrivateDerivedHandoffId(request.id)){
      if(!handoff||handoff.workId!==request.id||handoff.library!==joinedWorkLibrary||libraryIdentity(this).id!==joinedWorkLibrary||
          (request.baseVersion===0&&!privateHandoffApproved)||Object.keys(request.body).length!==3||
          !['id','kind','document'].every(key=>Object.hasOwn(request.body,key)))fail('INVALID')
    }
    const protectedNext = privateChart(request.body)
    const protectedPaired = protectedNext?.type === protectedPairedChartEnvelope ? protectedNext : undefined
    if (protectedPaired) {
      if (!validId(joinedWorkLibrary) || protectedPaired.privateOrigin.matrix.library !== joinedWorkLibrary ||
          protectedPaired.privateOrigin.originalGallery.library !== joinedWorkLibrary || libraryIdentity(this).id !== joinedWorkLibrary) {
        throw new ProtectedPairedChartRestoreRequired()
      }
      if (Object.keys(request.body).length !== 3 || !['id', 'kind', 'document'].every(key => Object.hasOwn(request.body, key)) ||
          request.body.document !== serializeChartWorkProtection(protectedPaired)) {
        throw new ProtectedPairedChartWorkConflict("须写入完整、规范的原生配对私有正文。")
      }
    }
    const protectedLinked = protectedNext?.type === protectedLinkedChartEnvelope ? protectedNext : undefined
    if (protectedLinked) {
      if (!validId(joinedWorkLibrary) || protectedLinked.privateOrigin.source.library !== joinedWorkLibrary ||
          protectedLinked.privateOrigin.nativeSource.library !== joinedWorkLibrary || libraryIdentity(this).id !== joinedWorkLibrary) {
        throw new ProtectedLinkedChartRestoreRequired()
      }
      if (Object.keys(request.body).length !== 3 || !['id', 'kind', 'document'].every(key => Object.hasOwn(request.body, key))) {
        throw new ProtectedLinkedChartWorkConflict("必须完整保留档位私有正文，不能夹带其他字段。")
      }
    }
    if (protectedNext?.type === 'wildbench-protected-interval' &&
        (!validId(joinedWorkLibrary) || Object.keys(request.body).length !== 3 ||
         !['id', 'kind', 'document'].every(key => Object.hasOwn(request.body, key)))) {
      throw new ProtectedIntervalChartWorkConflict("须加入工作库并只写入完整的私有区间图表正文。")
    }
    const interval = privateInterval(request.body)
    const timeline = privateTimeline(request.body)
    const linked = privateLinked(request.body)
    const calibration = privateCalibration(request.body)
    const paired = privatePaired(request.body)
    const quarter = privateQuarter(request.body)
    const rawMetric = privateRawMetric(request.body)
    const personality = privatePersonality(request.body)
    if (personality) {
      assertPrivatePersonalityLibrary(personality, joinedWorkLibrary, this)
      if (Object.keys(request.body).length !== 3 || !['id', 'kind', 'document'].every(key => Object.hasOwn(request.body, key))) {
        throw new PersonalityMatrixSourceConflict("人格编辑正文不能夹带字段。")
      }
    }
    const benchmarkEdition = privateBenchmarkEdition(request.body)
    if (benchmarkEdition) {
      assertPrivateBenchmarkEditionLibrary(benchmarkEdition, joinedWorkLibrary, this)
      if (Object.keys(request.body).length !== 3 || !['id', 'kind', 'document'].every(key => Object.hasOwn(request.body, key))) {
        throw new BenchmarkEditionSourceConflict("版本并排保存只接受完整保护正文，不能夹带其他字段。")
      }
    }
    if (rawMetric) {
      assertPrivateRawMetricLibrary(rawMetric, joinedWorkLibrary, this)
      if (Object.keys(request.body).length !== 3 || !['id', 'kind', 'document'].every(key => Object.hasOwn(request.body, key))) {
        throw new RawMetricMatrixSourceConflict("仅保存完整私有原值正文，不允许附加字段。")
      }
    }
    if (quarter) {
      assertPrivateQuarterLibrary(quarter, joinedWorkLibrary, this)
      if (Object.keys(request.body).length !== 3 || !['id', 'kind', 'document'].every(key => Object.hasOwn(request.body, key))) {
        throw new QuarterSourceConflict("须保留完整的独立季度原观测正文，不能夹带其他字段。")
      }
    }
    if (paired) {
      assertPrivatePairedLibrary(paired, joinedWorkLibrary, this)
      if (Object.keys(request.body).length !== 3 || !['id', 'kind', 'document'].every(key => Object.hasOwn(request.body, key)) ||
          request.body.document !== serializeProtectedPairedMatrix(paired)) {
        throw new PairedMatrixWorkConflict("须提交完整、规范且无附加字段的受保护配对正文。")
      }
    }
    if (calibration) {
      assertPrivateCalibrationLibrary(calibration, joinedWorkLibrary, this)
      if (Object.keys(request.body).length !== 3 || !['id', 'kind', 'document'].every(key => Object.hasOwn(request.body, key))) {
        throw new CalibrationSourceConflict("校准快照必须保留独立的原始回答正文，不能夹带其他字段。")
      }
    }
    if (linked) {
      assertPrivateLinkedLibrary(linked, joinedWorkLibrary, this)
      if (Object.keys(request.body).length !== 3 || !['id', 'kind', 'document'].every(key => Object.hasOwn(request.body, key))) {
        throw new LinkedMatrixWorkConflict("须保留完整私有档位正文，不能夹带其他字段。")
      }
    }
    if (timeline && (!validId(joinedWorkLibrary) || Object.keys(request.body).length !== 3 ||
        !['id', 'kind', 'document'].every(key => Object.hasOwn(request.body, key)))) {
      throw new TimelineMatrixWorkConflict("须加入原工作库并保留完整的时序快照正文。")
    }
    if (protectedNext) request = { ...request, body: { ...request.body, document: serializeChartWorkProtection(protectedNext) } }
    else if (interval) request = { ...request, body: { ...request.body, document: writeIntervalMatrixWorkDocument(interval) } }
    else if (timeline) request = { ...request, body: { ...request.body, document: serializeTimelineSnapshotCodec(timeline) } }
    else if (linked) request = { ...request, body: { ...request.body, document: writeLinkedMatrixWorkDocument(linked) } }
    else if (calibration) request = { ...request, body: { ...request.body, document: serializeCalibrationSnapshot(calibration) } }
    else if (quarter) request = { ...request, body: { ...request.body, document: serializeQuarterSnapshot(quarter) } }
    else if (rawMetric) request = { ...request, body: { ...request.body, document: writeRawMetricMatrixWorkDocument(rawMetric) } }
    else if (personality) request = { ...request, body: { ...request.body, document: writePersonalityRawMatrixWork(personality) } }
    else if (benchmarkEdition) request = { ...request, body: { ...request.body, document: writeBenchmarkEditionMatrixWork(benchmarkEdition) } }
    const body = bodyJSON(request)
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
    const hash = (text: string) => createHash('sha256').update(text).digest('hex')
    if (operationId.startsWith(rawMetricMatrixOperationPrefix) !== (rawMetric !== undefined && baseVersion === 0) ||
        (id.startsWith(rawMetricMatrixWorkPrefix) && baseVersion === 0 && !rawMetric)) fail('OPERATION_CONFLICT')
    if (rawMetric && baseVersion === 0) {
      const tokens = rawMetricMatrixTokens(hash(rawMetricMatrixTargetInput(rawMetric)))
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
      const tokens = protectedLinkedChartTokens(hash(protectedLinkedChartTargetInput(protectedLinked)))
      const { source, nativeSource } = protectedLinked.privateOrigin
      if (id !== tokens.id || operationId !== tokens.operationId || id === source.id || id === nativeSource.id) {
        throw new ProtectedLinkedChartWorkConflict("目标图表标识与活动原矩阵或明确整组选取不一致；未创建。")
      }
    }
    if (operationId.startsWith(calibrationGalleryOperationPrefix) !== (calibration !== undefined && baseVersion === 0)) fail('OPERATION_CONFLICT')
    if (calibration && baseVersion === 0) {
      const tokens = calibrationGalleryTokens(hash(calibrationGalleryTargetInput(request.body.document as string)))
      if (id === calibration.origin.source.id || id !== tokens.id || operationId !== tokens.operationId) {
        throw new CalibrationSourceConflict("校准副本标识与原图版本、原始字节或完整队列不一致。")
      }
    }
    if (operationId.startsWith(linkedGalleryOperationPrefix) !== (linked !== undefined && baseVersion === 0)) fail('OPERATION_CONFLICT')
    if (linked && baseVersion === 0) {
      const tokens = linkedGalleryTokens(hash(linkedGalleryTargetInput(linked)))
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
      const tokens = timelineGalleryTokens(hash(timelineGalleryTargetInput(joinedWorkLibrary, fromTimeline, expected)))
      if (id !== tokens.id || operationId !== tokens.operationId) {
        throw new TimelineMatrixWorkConflict("目标标识与原图、UTC 时刻或待写正文不一致。")
      }
      timelineProof = { source: fromTimeline, axes: hash(timelineGalleryAxesInput(joinedWorkLibrary, fromTimeline)), expected }
    }
    let sourceProof: { source: IntervalGallerySource; axes: string; expected: string } | undefined
    if (source) {
      const expected = request.body.document
      if (!interval || !validId(joinedWorkLibrary) || baseVersion !== 0 || id === source.id ||
          Object.keys(request.body).length !== 3 || typeof expected !== 'string') {
        throw new IntervalMatrixWorkConflict("原图复制须在现工作库创建新区间作品。")
      }
      const tokens = intervalGalleryTokens(hash(intervalGalleryTargetInput(joinedWorkLibrary, source, expected)))
      if (id !== tokens.id || operationId !== tokens.operationId) {
        throw new IntervalMatrixWorkConflict("副本标识与原图框选或待写内容不一致。")
      }
      sourceProof = { source, axes: hash(intervalGalleryAxesInput(joinedWorkLibrary, source)), expected }
    }
    // The unique operation receipt and the new revision are the same immutable row.
    this.db.exec('BEGIN IMMEDIATE')
    try {
      // A duplicate-only batch can roll back while the original work still
      // exists. Check this exact selection inside the same CAS transaction.
      if (modelBatch !== undefined && (!baseVersion || request.body.kind !== 'asset' ||
          !this.migratedModelReceipt(id, operationId, modelBatch))) fail('VERSION_CONFLICT')
      if (!providerWrite(this.db, request, providerBatch, () => this.get(id))) fail('VERSION_CONFLICT')
      // Retired import IDs and damaged-only reservations cannot be recreated by ordinary saves.
      if (this.db.prepare('SELECT 1 FROM migration_retired WHERE work_id=?').get(id) ||
          (baseVersion === 0 && this.db.prepare('SELECT 1 FROM migration_keys WHERE work_id=?').get(id))) fail('VERSION_CONFLICT')
      if (operationId.startsWith('review:') || operationId.startsWith('eval:') || operationId.startsWith('import:') || operationId.startsWith('trash:')) fail('OPERATION_CONFLICT')
      // Check the existing interval inside the transaction and before even
      // an idempotent receipt can return a private before/after image.
      const currentChart = request.body.kind === 'chart' || id.startsWith(protectedPairedChartWorkPrefix) ? this.get(id) : null
      if (isProtectedPairedChartSnapshot(currentChart)) {
        if (requiresProtectedPairedChartRestore(currentChart, joinedWorkLibrary) || libraryIdentity(this).id !== joinedWorkLibrary) {
          throw new ProtectedPairedChartRestoreRequired()
        }
        if (!protectedPaired) throw new ProtectedPairedChartWorkConflict("已有原生配对作品不能更换或移除保护。")
      }
      if (requiresProtectedIntervalRestore(currentChart, joinedWorkLibrary)) throw new ProtectedIntervalRestoreRequired()
      if (isProtectedLinkedChartSnapshot(currentChart) &&
          (requiresProtectedLinkedChartRestore(currentChart, joinedWorkLibrary) || libraryIdentity(this).id !== joinedWorkLibrary)) {
        throw new ProtectedLinkedChartRestoreRequired()
      }
      if (id.startsWith(rawMetricMatrixWorkPrefix)) {
        const existing = privateRawMetric(this.get(id)?.body)
        if (existing) {
          assertPrivateRawMetricLibrary(existing, joinedWorkLibrary, this)
          if (!rawMetric) throw new RawMetricMatrixSourceConflict("已有原值作品不能切换到普通格式。")
        }
      }
      if (id.startsWith(personalityGalleryWorkPrefix)) {
        const existing = privatePersonality(this.get(id)?.body)
        if (existing) {
          assertPrivatePersonalityLibrary(existing, joinedWorkLibrary, this)
          if (!personality) throw new PersonalityMatrixSourceConflict("已有作品不能移除人格原值和原模型绑定。")
        }
      }
      if (id.startsWith(benchmarkEditionGalleryWorkPrefix)) {
        const existing = privateBenchmarkEdition(this.get(id)?.body)
        if (existing) {
          assertPrivateBenchmarkEditionLibrary(existing, joinedWorkLibrary, this)
          if (!benchmarkEdition) throw new BenchmarkEditionSourceConflict("已有版本并排作品不能移除私有原值和身份。")
        }
      }
      if(isPrivateDerivedHandoffId(id)){
        const existing=privateDerivedHandoffBindingOf(this.get(id)?.body.document)
        if(existing&&(!handoff||existing.library!==joinedWorkLibrary||existing.workId!==id||!isDeepStrictEqual(existing,handoff)))fail('INVALID')
      }
      // Check the scoped quarter head before even an operation replay can return a snapshot.
      if (quarter || id.startsWith(quarterGalleryWorkPrefix)) {
        const existingQuarter = privateQuarter(this.get(id)?.body)
        if (existingQuarter) {
          assertPrivateQuarterLibrary(existingQuarter, joinedWorkLibrary, this)
          if (!quarter) throw new QuarterSourceConflict("已有季度副本不能移除原观测来源。")
        }
      }
      const prior = this.db.prepare('SELECT * FROM revisions WHERE operation_id=?').get(operationId)
      if (prior) {
        const original = snapshot(prior, this.db)
        if (original.id !== id || original.version !== baseVersion + 1 ||
            !isDeepStrictEqual(original.body, request.body)) fail('OPERATION_CONFLICT')
        if (paired) throw new PairedMatrixWorkConflict("已提交的配对操作只通过专用收据核对，不再次提交。")
        if (protectedPaired) throw new ProtectedPairedChartWorkConflict("已提交的原生配对操作只通过专用收据核对，不再次提交。")
        this.db.exec('COMMIT')
        return { snapshot: original, replayed: true }
      }
      // An exact prior receipt above remains readable after the source moves.
      // A new copy is authorized only against the live native chart in this transaction.
      if (sourceProof) this.assertActiveIntervalSource(sourceProof.source, sourceProof.axes, sourceProof.expected)
      if (timelineProof) this.assertActiveTimelineSource(timelineProof.source, timelineProof.axes, timelineProof.expected)
      if (pairedProof) {
        const row = this.db.prepare('SELECT kind,version,trashed FROM work_catalog WHERE id=?').get(pairedProof.id)
        const active = row?.kind === 'chart' && row.version === pairedProof.version && row.trashed === 0 ? this.get(pairedProof.id) : null
        if (!active || active.body.kind !== 'chart' || active.body.id !== active.id ||
            typeof active.body.document !== 'string' || !validId(joinedWorkLibrary)) {
          throw new PairedMatrixWorkConflict("原配对不在当前库的活动目录，或原版本已变化。")
        }
        try {
          verifyPairedGalleryCreation(joinedWorkLibrary, { library: joinedWorkLibrary, id: active.id, version: active.version,
            body: { id: active.id, kind: 'chart', document: active.body.document }, trashed: false },
            pairedProof, request, bytes => createHash('sha256').update(bytes).digest('hex'))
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
          const row = this.db.prepare('SELECT kind,version,trashed FROM work_catalog WHERE id=?').get(source.id)
          const active = row?.kind === 'matrix' && row.version === source.version && row.trashed === 0
            ? this.get(source.id) : null
          if (!validId(joinedWorkLibrary) || !active || active.body.id !== source.id || active.body.kind !== 'matrix' ||
              typeof active.body.document !== 'string') {
            throw new ProtectedPairedChartWorkConflict("配对矩阵已变化或不在原工作库活动目录，未创建。")
          }
          try {
            verifyNewProtectedPairedChartSync(joinedWorkLibrary, { library: joinedWorkLibrary, id: active.id,
              version: active.version, trashed: false, body: { id: active.id, kind: 'matrix', document: active.body.document } },
              request, bytes => createHash('sha256').update(bytes).digest('hex'))
          } catch {
            throw new ProtectedPairedChartWorkConflict("无法复算当前配对矩阵原字节、完整左右、所选稳定行或初建目标，未创建。")
          }
        }
        else if (protectedNext && protectedNext.type !== protectedPairedChartEnvelope) {
          const source = protectedNext.privateOrigin.source
          const row = this.db.prepare('SELECT kind,version,trashed FROM work_catalog WHERE id=?').get(source.id)
          const active = row?.kind === 'matrix' && row.version === source.version && row.trashed === 0
            ? this.get(source.id) : null
          assertNewProtectedChartWork(protectedNext, joinedWorkLibrary, active,
            protectedLinked ? bytes => createHash('sha256').update(bytes).digest('hex') : undefined)
        }
      }
      const version = this.append(request, body, joinedWorkLibrary, Boolean(pairedProof), personalityHistoryVersion,privateHandoffApproved)
      this.db.exec('COMMIT')
      return { snapshot: { id, version, body: JSON.parse(body) }, replayed: false }
    } catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK')
      throw error
    }
  }

  /** Read exactly the two authorized related works and three immutable revisions.
   * No enumeration of the library or import of unrelated history. */
  privateDerivedHandoffRevisions(library:string,id:string,head:number,version:number) {
    if(!validId(library)||libraryIdentity(this).id!==library||!validId(id)||!Number.isSafeInteger(head)||!Number.isSafeInteger(version)||version<1||version>head)fail('INVALID')
    this.db.exec('BEGIN')
    try{
      const pair=this.revisionPair(id,'matrix',head,1,version)
      if(!pair||pair.from.body.kind!=='matrix'||pair.to.body.kind!=='matrix'||typeof pair.from.body.document!=='string'||typeof pair.to.body.document!=='string'||privateDerivedHandoffBindingOf(pair.to.body.document))fail('INVALID')
      const fixed=fixedOriginOf(pair.to.body.document),gain=gainOriginOf(pair.to.body.document)
      if(Boolean(fixed)===Boolean(gain))fail('INVALID')
      const pin=fixed?.source??gain!.baseline.record.source
      if(pin.library!==library||pin.id===id)fail('INVALID')
      const sourceHead=this.db.prepare('SELECT version FROM work_catalog WHERE id=? AND kind=? AND trashed=0').get(pin.id,pin.kind)
      if(typeof sourceHead?.version!=='number')fail('INVALID')
      const sourcePair=this.revisionPair(pin.id,pin.kind,sourceHead.version,pin.version,pin.version)
      if(!sourcePair||privateDerivedHandoffBindingOf(sourcePair.from.body.document))fail('INVALID')
      const result={sourceRevision:{...pin,bodyJson:JSON.stringify(sourcePair.from.body)},created:{id,version:1,document:pair.from.body.document},current:{id,version,document:pair.to.body.document}}
      this.db.exec('COMMIT');return result
    }catch(error){if(this.db.isTransaction)this.db.exec('ROLLBACK');throw error}
  }

  createPrivateDerivedHandoff(library:string,input:unknown) {
    if(!validId(library)||libraryIdentity(this).id!==library)fail('INVALID')
    const request=preparePrivateHandoffCreate(input,library)
    return this.save(request,undefined,undefined,library,undefined,undefined,undefined,undefined,true)
  }

  preview(input: migration.MigrationInput) { return migration.preview(this.db, input) }
  migrate(input: migration.MigrationInput, planId: string) { return migration.migrate(this.db, input, planId) }
  rollback(batchId: string) { return migration.rollback(this.db, batchId) }
  batches() { return migration.batches(this.db) }
  raw(batchId: string) { return migration.raw(this.db, batchId) }

  backup(directory = join(this.rootDirectory, 'backups')): string {
    requireDirectory(directory)
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    if (lstatSync(directory).isSymbolicLink()) fail('INVALID')
    const path = join(directory, randomUUID() + '.sqlite')
    copyInto(this.db, path)
    return path
  }

  close(): void { this.db.close() }
}
