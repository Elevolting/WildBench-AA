// The project still pins @types/node 20. Keep this narrow runtime boundary
// private to the server instead of changing dependencies for the whole app.
export type Row = Record<string, string | number | bigint | Uint8Array | null>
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
export function connect(path: string, options: { readOnly: boolean }): DatabaseSync {
  const sqlite = process.getBuiltinModule('node:sqlite') as {
    DatabaseSync: new (file: string, options: { readOnly: boolean }) => DatabaseSync
  } | undefined
  if (!sqlite) throw new Error('The work library requires Node.js 24 with node:sqlite')
  return new sqlite.DatabaseSync(path, options)
}

// Only synchronous SQLite work may run between BEGIN and COMMIT.
type Operation<T> = () => T & (T extends PromiseLike<unknown> ? never : unknown)

function finishTransaction<T>(db: DatabaseSync, operation: Operation<T>): T {
  try {
    const result = operation()
    db.exec('COMMIT')
    return result
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  }
}

export function readTransaction<T>(db: DatabaseSync, operation: Operation<T>): T {
  db.exec('BEGIN')
  return finishTransaction(db, operation)
}

export function writeTransaction<T>(db: DatabaseSync, operation: Operation<T>): T {
  db.exec('BEGIN IMMEDIATE')
  return finishTransaction(db, operation)
}

// Publication and folder reads can also run inside a caller's write lock.
export function readSnapshot<T>(db: DatabaseSync, operation: Operation<T>): T {
  return db.isTransaction ? operation() : readTransaction(db, operation)
}
