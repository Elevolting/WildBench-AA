import { protectedChartWorkKind, protectedLinkedChartEnvelope, readChartWorkProtection } from '../../shared/charts/chart-work-document'
import { canAccessProtectedIntervalRevision } from '../../shared/charts/protected-interval-restore-proof'
import { protectedPairedChartEnvelope } from '../../shared/charts/protected-paired-document'
import { validId } from '../../shared/work-library'
import { type Snapshot } from './revisions'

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

export function privateChart(body: Record<string, unknown> | undefined) {
  return body?.kind === 'chart' ? readChartWorkProtection(body.document) : undefined
}
