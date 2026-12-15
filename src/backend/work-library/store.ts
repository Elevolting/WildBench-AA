import { providerProof, providerReceipt, providerWrite } from './provider-proof'
import { modelUndoProof } from './model-undo-proof'
import * as reviews from './reviews'
import type { JsonValue } from '../../shared/document-json'
import * as ledger from './evaluation-ledger'
import * as images from './images'
import { libraryUsage } from './maintenance'
import * as publications from './publications'
import * as metadata from './metadata'
import * as catalog from './catalog'
import * as migration from './migration'
import { randomUUID } from 'node:crypto'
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
  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1 || version > 10) fail('INVALID')
  if (version >= 3) expected.push(catalog.catalogSchema)
  if (version >= 4) expected.push(...images.imageSchema)
  if (version >= 5) expected.push(metadata.metadataSchema)
  if (version >= 6) expected.push(...publications.publicationSchema)
  if (version >= 9) expected.push(...ledger.evaluationSchema)
  if (version >= 10) expected.push(...reviews.reviewSchema)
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
    return publications.save(this.db, id, version, () => this.get(id))
  }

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

  recover(id: string, version: number, targetVersion: number, operationId: string) {
    checkToken(id)
    if (!Number.isSafeInteger(targetVersion) || targetVersion < 1 || targetVersion > version) fail('INVALID')
    const row = this.db.prepare('SELECT * FROM revisions WHERE id=? AND version=?').get(id, targetVersion)
    if (!row) fail('INVALID')
    return this.save({ id, baseVersion: version, operationId, body: snapshot(row, this.db).body })
  }

  trash(id: string, version: number, trashed: boolean): Snapshot {
    checkToken(id)
    if (!Number.isSafeInteger(version) || version < 1 || typeof trashed !== 'boolean') fail('INVALID')
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const current = this.get(id)
      if (!current) fail('INVALID')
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
  private append(request: SaveRequest, body: string) {
    if (!this.db.isTransaction) fail('INVALID')
    const { id, operationId, baseVersion } = request
    const head = this.db.prepare('SELECT version,trashed,kind FROM work_catalog WHERE id=?').get(id)
    if (head && head.kind !== (request.body.kind ?? 'ranking')) fail('VERSION_CONFLICT')
    if ((head?.version ?? 0) !== baseVersion || head?.trashed === 1) fail('VERSION_CONFLICT')
    const version = baseVersion + 1
    this.db.prepare('INSERT INTO revisions (id, version, operation_id, body) VALUES (?, ?, ?, ?)')
      .run(id, version, operationId, images.pack(this.db, id, version, body))
    catalog.indexSnapshot(this.db, { id, version, body: request.body })
    if (request.body.kind !== 'asset') metadata.edited(this.db, id)
    return version
  }

  save(request: SaveRequest, modelBatch?: string, providerBatch?: string): { snapshot: Snapshot; replayed: boolean } {
    if (!request || typeof request !== 'object') fail('INVALID')
    const body = bodyJSON(request)
    const { id, operationId, baseVersion } = request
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
      const prior = this.db.prepare('SELECT * FROM revisions WHERE operation_id=?').get(operationId)
      if (prior) {
        const original = snapshot(prior, this.db)
        if (original.id !== id || original.version !== baseVersion + 1 ||
            !isDeepStrictEqual(original.body, request.body)) fail('OPERATION_CONFLICT')
        this.db.exec('COMMIT')
        return { snapshot: original, replayed: true }
      }
      const version = this.append(request, body)
      this.db.exec('COMMIT')
      return { snapshot: { id, version, body: JSON.parse(body) }, replayed: false }
    } catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK')
      throw error
    }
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
