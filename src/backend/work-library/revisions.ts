import { isDeepStrictEqual } from 'node:util'
import type { DatabaseSync } from './database'
import { fail } from './errors'
import { unpack } from './images'

export type Snapshot = { id: string; version: number; body: Record<string, unknown> }
export type SaveRequest = Omit<Snapshot, 'version'> & { baseVersion: number; operationId: string }

export function checkToken(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.length > 512 ||
      value.includes('\0') || Buffer.from(value).toString() !== value) fail('INVALID')
}

export function bodyJSON({ id, body, operationId, baseVersion }: SaveRequest): string {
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

export function snapshot(row: Record<string, unknown>, db?: DatabaseSync): Snapshot {
  if (typeof row.id !== 'string' || typeof row.version !== 'number' || typeof row.body !== 'string') fail('INVALID')
  const body = JSON.parse(db ? unpack(db, row.id, row.version, row.body) : row.body)
  if (body?.id !== row.id) fail('INVALID')
  return { id: row.id, version: row.version, body }
}
