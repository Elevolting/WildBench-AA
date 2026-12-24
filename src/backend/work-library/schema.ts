import { readTransaction, writeTransaction, type DatabaseSync } from './database'
import { fail } from './errors'
import { snapshot, checkToken } from './revisions'
import * as reviews from './reviews'
import * as ledger from './evaluation-ledger'
import * as images from './images'
import * as publications from './publications'
import {combinationConsentSchema} from './combination-publication-record'
import * as metadata from './metadata'
import * as folders from './folders'
import * as catalog from './catalog'
import * as migration from './migration'

const appId = 0x57424141 // WBAA
const schema = `CREATE TABLE revisions (
  id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  operation_id TEXT NOT NULL UNIQUE,
  body TEXT NOT NULL CHECK (json_valid(body)),
  PRIMARY KEY (id, version)
) STRICT`

export function verifySchema(db: DatabaseSync) {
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

export function checkHistory(db: DatabaseSync) {
  if (db.prepare('SELECT id FROM revisions GROUP BY id HAVING count(*) <> max(version)').get()) fail('INVALID')
}

function verifyIndex(db: DatabaseSync) {
  const version = verifySchema(db)
  if (version >= 3) catalog.validateCatalog(db)
  if (version >= 5) metadata.validateMetadata(db)
  if (version >= 11) folders.verifyFolders(db)
  checkHistory(db)
  return version
}

export function verifyLibrary(db: DatabaseSync) {
  const version = verifyIndex(db)
  if (version >= 9) ledger.verifyLedger(db, row => snapshot(row, db), true)
  if (version >= 10) reviews.verifyReviews(db, row => snapshot(row, db), true)
  if (version >= 6) publications.verifyPublications(db, row => snapshot(row, db))
  if (version !== 1) migration.verifyMigrations(db)
  if (db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') fail('INVALID')
  for (const row of db.prepare('SELECT * FROM revisions').iterate()) {
    const record = snapshot(row, version >= 4 ? db : undefined)
    checkToken(row.operation_id)
    checkToken(record.id)
  }
}

function inspectLibrary(db: DatabaseSync) {
  const version = verifyIndex(db)
  if (version >= 9) ledger.verifyLedger(db, row => snapshot(row, db), false)
  if (version >= 10) reviews.verifyReviews(db, row => snapshot(row, db), false)
  return version
}

export function initializeLibrary(db: DatabaseSync) {
  writeTransaction(db, () => {
    if (!db.prepare('SELECT 1 FROM sqlite_schema').get()) {
      db.exec(schema + '; PRAGMA application_id=' + appId + '; PRAGMA user_version=1')
    }
  })
}

export function libraryVersion(db: DatabaseSync): number {
  try {
    return readTransaction(db, () => inspectLibrary(db))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'INVALID') throw error
    throw Object.assign(new Error('INVALID: library schema, catalog or history mismatch. Keep the source; restore a backup into a fresh directory. For a missing index see recover-index.', { cause: error }), { code: 'INVALID' })
  }
}

// A second opener can upgrade the library between inspection and acquiring the lock.
export function upgradeLibrary(db: DatabaseSync) {
  writeTransaction(db, () => {
    const version = verifySchema(db)
    if (version <= 1) {
      for (const sql of migration.migrationSchema) db.exec(sql)
      db.exec('PRAGMA user_version=2')
    }
    if (version <= 2) {
      db.exec(catalog.catalogSchema)
      for (const row of db.prepare(`SELECT r.* FROM revisions r JOIN
        (SELECT id,max(version) AS version FROM revisions GROUP BY id) USING(id,version)`).iterate()) {
        catalog.indexSnapshot(db, snapshot(row), '1970-01-01T00:00:00.000Z')
      }
      db.exec('PRAGMA user_version=3')
    }
    if (version <= 3) {
      for (const sql of images.imageSchema) db.exec(sql)
      const update = db.prepare('UPDATE revisions SET body=? WHERE id=? AND version=?')
      for (const row of db.prepare("SELECT id, version, body FROM revisions WHERE instr(lower(body),'data:image/')>0").iterate()) {
        const packed = images.pack(db, String(row.id), Number(row.version), String(row.body))
        if (packed !== row.body) update.run(packed, String(row.id), Number(row.version))
      }
      db.exec('PRAGMA user_version=4')
    }
    if (version <= 4) {
      db.exec(metadata.metadataSchema)
      db.exec('PRAGMA user_version=5')
    }
    verifyLibrary(db)
  })
}
