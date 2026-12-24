import { randomUUID } from 'node:crypto'
import { mkdtempSync, closeSync, openSync, readSync, chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, rmdirSync, linkSync, unlinkSync, copyFileSync, constants } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import * as catalog from './catalog'
import { connect, writeTransaction, type DatabaseSync } from './database'
import { fail } from './errors'
import { snapshot } from './revisions'
import { verifyLibrary, verifySchema, checkHistory, initializeLibrary, libraryVersion, upgradeLibrary } from './schema'

export const filename = 'workspace.sqlite'
export type OpenOptions = { create?: boolean; access?: 'read-only' | 'current' }

function requireDirectory(directory: string) {
  if (typeof directory !== 'string' || !isAbsolute(directory)) fail('INVALID')
}

export function openLibrary(directory: string, options?: OpenOptions): DatabaseSync {
  requireDirectory(directory)
  if ((options?.create === false || options?.access) && !existsSync(join(directory, filename))) {
    throw Object.assign(new Error('找不到原工作库，未创建空库。'), { code: 'MISSING_LIBRARY' })
  }
  if (!options?.access) mkdirSync(directory, { recursive: true, mode: 0o700 })
  const path = join(directory, filename)
  const fresh = !lstatSync(path, { throwIfNoEntry: false })
  if (lstatSync(directory).isSymbolicLink() || (!fresh && !lstatSync(path).isFile())) fail('INVALID')
  // A missing database alongside an old identity, journal, staging file, pack
  // or backup is not a fresh library. Reusing the UUID would admit stale tabs.
  if (fresh && readdirSync(directory).length) {
    throw Object.assign(new Error('MISSING_LIBRARY: directory is not empty. Preserve it; restore a backup to a new directory or choose an empty directory.'), { code: 'MISSING_LIBRARY' })
  }
  const db = connect(path, { readOnly: options?.access === 'read-only' })
  try {
    if (options?.access === 'read-only') db.exec('PRAGMA query_only=ON')
    db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF')
    if (fresh) {
      chmodSync(path, 0o600)
      initializeLibrary(db)
    }
    if (libraryVersion(db) < 5) {
      if (options?.access) throw Object.assign(new Error('请先在工作台检查旧库并确认升级。'), { code: 'UPGRADE_REQUIRED' })
      upgradeLibrary(db)
    }
    return db
  } catch (error) {
    db.close()
    throw error
  }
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
  return writeTransaction(db, () => {
    if (verifySchema(db) < 4 || db.prepare('PRAGMA foreign_key_check').get()) fail('INVALID')
    checkHistory(db)
    const rows = db.prepare(`SELECT r.id, r.version, c.trashed FROM revisions r
      JOIN (SELECT id,max(version) AS version FROM revisions GROUP BY id) h USING(id,version)
      LEFT JOIN work_catalog c ON c.id=r.id WHERE c.version IS NULL OR c.version<>r.version ORDER BY r.id`).all()
    if (!rows.length) throw new Error('NO_INDEX_GAPS: no missing or stale catalog entries to recover.')
    const read = db.prepare('SELECT * FROM revisions WHERE id=? AND version=?')
    const mark = db.prepare('UPDATE work_catalog SET trashed=? WHERE id=?')
    for (const row of rows) {
      const head = read.get(String(row.id), Number(row.version)) ?? fail('INVALID')
      const item = snapshot(head, db)
      catalog.indexSnapshot(db, item, '1970-01-01T00:00:00.000Z')
      const trashed = trashState(db, item.id)
      if (row.trashed === null) mark.run(trashed, item.id)
      else if (row.trashed !== trashed) fail('INVALID') // Conflicting visibility evidence; do not guess.
    }
    return rows.map(row => ({ id: String(row.id), version: Number(row.version), missing: row.trashed === null }))
  })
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
    const copy = connect(temp, { readOnly: !('mode' in source) })
    try {
      if ('mode' in source) {
        copy.exec('PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON')
        if (source.mode === 'recover-index') {
          if (copy.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') fail('INVALID')
          repaired = recoverCatalog(copy)
        }
      }
      verifyLibrary(copy)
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

export function backupLibrary(db: DatabaseSync, directory: string): string {
  requireDirectory(directory)
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  if (lstatSync(directory).isSymbolicLink()) fail('INVALID')
  const path = join(directory, randomUUID() + '.sqlite')
  copyInto(db, path)
  return path
}
