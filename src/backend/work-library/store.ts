import * as images from './images'
import * as catalog from './catalog'
import * as migration from './migration'
import { randomUUID } from 'node:crypto'
import { chmodSync, existsSync, lstatSync, mkdirSync, linkSync, unlinkSync, copyFileSync, constants } from 'node:fs'
import { isAbsolute, join } from 'node:path'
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
    iterate(): Iterable<Row>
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

function verify(db: DatabaseSync, deep = false) {
  const tables = db.prepare("SELECT sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%'").all()
  const version = db.prepare('PRAGMA user_version').get()?.user_version
  const expected = version === 1 ? [schema] : [schema, ...migration.migrationSchema]
  if (version === 3 || version === 4) expected.push(catalog.catalogSchema)
  if (version === 4) expected.push(...images.imageSchema)
  if (db.prepare('PRAGMA application_id').get()?.application_id !== appId ||
      (version !== 1 && version !== 2 && version !== 3 && version !== 4) ||
      tables.length !== expected.length || expected.some(sql => !tables.some(table => table.sql === sql))) fail('INVALID')
  if (!deep) return
  if (version === 3 || version === 4) catalog.validateCatalog(db)
  if (version !== 1) migration.verifyMigrations(db)
  if (db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok' ||
      db.prepare('SELECT id FROM revisions GROUP BY id HAVING count(*) <> max(version)').get()) fail('INVALID')
  for (const row of db.prepare('SELECT * FROM revisions').iterate()) {
    const record = snapshot(row, version === 4 ? db : undefined)
    checkToken(row.operation_id)
    checkToken(record.id)
  }
}

function requireDirectory(directory: string) {
  if (typeof directory !== 'string' || !isAbsolute(directory)) fail('INVALID')
}

function copyInto(db: DatabaseSync, target: string) {
  // A consistent SQLite snapshot, not a copy of the main file while a journal is live.
  const temp = target + '.' + randomUUID() + '.tmp'
  db.prepare('VACUUM INTO ?').run(temp)
  chmodSync(temp, 0o600)
  const copy = connect(temp, true)
  try { verify(copy, true) } finally { copy.close() }
  // Publish without replacing any path another process may have created.
  try { linkSync(temp, target) } catch (issue) {
    if ((issue as NodeJS.ErrnoException).code === 'EEXIST') throw issue
    copyFileSync(temp, target, constants.COPYFILE_EXCL)
  }
  unlinkSync(temp)
}

// Only a new directory is accepted; no in-place replacement or live connection swap.
export function restore(backupPath: string, newDirectory: string): void {
  requireDirectory(newDirectory)
  if (typeof backupPath !== 'string' || !isAbsolute(backupPath) || !lstatSync(backupPath, { throwIfNoEntry: false })?.isFile() || existsSync(newDirectory)) fail('INVALID')
  const db = connect(backupPath, true)
  try {
    verify(db, true)
    mkdirSync(newDirectory, { mode: 0o700 })
    copyInto(db, join(newDirectory, filename))
  } finally { db.close() }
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
      verify(this.db)
      if (this.db.prepare('PRAGMA user_version').get()?.user_version !== 4) {
        // Upgrade only a recognized v1 database, atomically; old backup files stay read-only.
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
        verify(this.db, true)
        this.db.exec('COMMIT')
      }
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  assetStats() { return images.stats(this.db) }

  directory(): catalog.Summary[] { return catalog.directory(this.db) }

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

  save(request: SaveRequest): { snapshot: Snapshot; replayed: boolean } {
    if (!request || typeof request !== 'object') fail('INVALID')
    const body = bodyJSON(request)
    const { id, operationId, baseVersion } = request
    // The unique operation receipt and the new revision are the same immutable row.
    this.db.exec('BEGIN IMMEDIATE')
    try {
      // Retired import IDs and damaged-only reservations cannot be recreated by ordinary saves.
      if (this.db.prepare('SELECT 1 FROM migration_retired WHERE work_id=?').get(id) ||
          (baseVersion === 0 && this.db.prepare('SELECT 1 FROM migration_keys WHERE work_id=?').get(id))) fail('VERSION_CONFLICT')
      if (operationId.startsWith('import:') || operationId.startsWith('trash:')) fail('OPERATION_CONFLICT')
      const prior = this.db.prepare('SELECT * FROM revisions WHERE operation_id=?').get(operationId)
      if (prior) {
        const original = snapshot(prior, this.db)
        if (original.id !== id || original.version !== baseVersion + 1 ||
            !isDeepStrictEqual(original.body, request.body)) fail('OPERATION_CONFLICT')
        this.db.exec('COMMIT')
        return { snapshot: original, replayed: true }
      }
      const head = this.db.prepare('SELECT version,trashed FROM work_catalog WHERE id=?').get(id)
      if ((head?.version ?? 0) !== baseVersion || head?.trashed === 1) fail('VERSION_CONFLICT')
      const version = baseVersion + 1
      this.db.prepare('INSERT INTO revisions (id, version, operation_id, body) VALUES (?, ?, ?, ?)')
        .run(id, version, operationId, images.pack(this.db, id, version, body))
      catalog.indexSnapshot(this.db, { id, version, body: request.body })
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
