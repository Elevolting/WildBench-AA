import { fixedOriginOf } from '../../shared/participant-fixed-origin'
import { gainOriginOf } from '../../shared/participant-gain-origin'
import { preparePrivateHandoffCreate } from './private-derived-handoff'
import { privateDerivedHandoffBindingOf, isPrivateDerivedHandoffId } from '../../shared/private-derived-handoff-binding'
import { providerProof, providerReceipt } from './provider-proof'
import { modelUndoProof } from './model-undo-proof'
import * as reviews from './reviews'
import type { JsonValue } from '../../shared/document-json'
import { protectedPairedChartWorkPrefix } from '../../shared/charts/protected-paired-document'
import { pairedMatrixWorkEnvelope } from '../../shared/matrix-paired-work'
import { validId, type WorkSummary } from '../../shared/work-library'
import { folderKind, type FolderWorkKind } from '../../shared/work-folders'
import { libraryIdentity } from './identity'
import * as ledger from './evaluation-ledger'
import * as images from './images'
import { libraryUsage } from './maintenance'
import * as publications from './publications'
import * as nativePublications from './native-publications'
import * as combinationPublications from './combination-publications'
import * as metadata from './metadata'
import * as folders from './folders'
import * as catalog from './catalog'
import * as migration from './migration'
import { join } from 'node:path'
import { readSnapshot, readTransaction, writeTransaction, type DatabaseSync } from './database'
import { fail } from './errors'
import { openLibrary, backupLibrary, filename, type OpenOptions } from './library-files'
import { verifyLibrary } from './schema'
import { snapshot, checkToken, type SaveRequest, type Snapshot } from './revisions'
import { ProtectedLinkedChartRestoreRequired, ProtectedPairedChartRestoreRequired,
  ProtectedPairedChartPublicationUnsupported, isProtectedPairedChartSnapshot,
  requiresProtectedPairedChartRestore, isProtectedLinkedChartSnapshot, requiresProtectedLinkedChartRestore } from './chart-protection'
import { matrixKindOf, scopedMatrix, readPrivateMatrix, assertMatrixLibrary } from './matrix-protection'
import { type SaveOptions } from './prepare-save'
import { saveRevision, appendDerivedRevision } from './append-revision'

export { restore, recoverIndex } from './library-files'
export type { DatabaseSync } from './database'
export type { SaveRequest, Snapshot } from './revisions'
export { ProtectedIntervalRestoreRequired, ProtectedPairedChartRestoreRequired,
  ProtectedPairedChartPublicationUnsupported } from './chart-protection'
export { PairedMatrixRestoreRequired, PairedMatrixPublicationUnsupported } from './matrix-protection'

export class WorkStore {
  private readonly db: DatabaseSync
  readonly rootDirectory: string

  constructor(directory: string, options?: OpenOptions) {
    this.db = openLibrary(directory, options)
    this.rootDirectory = directory
  }

  assetStats() { return images.stats(this.db) }
  libraryUsage() { return libraryUsage(this.db, join(this.rootDirectory, filename)) }

  directory(): WorkSummary[] { return catalog.directory(this.db) }

  /** List no foreign private pairs, and never return their source scope.
   * A directory can do one optional indexed lookup for a whole group of summaries. */
  unscopedPairedSummaries(library: string | undefined, id?: string): Set<string> {
    const scope = validId(library) ? library : ''
    const target = id === undefined ? '' : ' AND c.id=?'
    return new Set(this.db.prepare(
      "SELECT id FROM (SELECT c.id,CASE WHEN json_valid(r.body->>'$.document') THEN r.body->>'$.document' ELSE '{}' END AS d " +
      "FROM work_catalog c JOIN revisions r ON r.id=c.id AND r.version=c.version WHERE c.kind='matrix'" + target + ") " +
      "WHERE json_extract(d,'$.type')=? AND (? = '' OR json_extract(d,'$.privateOrigin.source.library') IS NOT ?)"
    ).all(...(id === undefined ? [] : [id]), pairedMatrixWorkEnvelope, scope, scope).map(row => String(row.id)))
  }

  /** Dedicated local schema-5 editions; other protocols cannot implicitly turn sources on. */
  combinationRankingPublications(id:string){return combinationPublications.combinationIndex(this.db,id)}
  previewCombinationRankingPublication(id:string,v:number,sources:boolean){return combinationPublications.combinationPreview(this.db,id,v,sources,row=>snapshot(row,this.db))}
  combinationRankingPublication(id:string,v:number){return combinationPublications.combinationRead(this.db,id,v,row=>snapshot(row,this.db))}
  publishCombinationRanking(id:string,input:unknown){return combinationPublications.saveCombination(this.db,libraryIdentity(this).id,id,input,row=>snapshot(row,this.db),()=>verifyLibrary(this.db))}
  combinationMatrixPublications(id:string){return combinationPublications.combinationMatrixEditions.index(this.db,id)}
  previewCombinationMatrixPublication(id:string,v:number,sources:boolean){return combinationPublications.combinationMatrixEditions.preview(this.db,id,v,sources,row=>snapshot(row,this.db))}
  combinationMatrixPublication(id:string,v:number){return combinationPublications.combinationMatrixEditions.read(this.db,id,v,row=>snapshot(row,this.db))}
  publishCombinationMatrix(id:string,input:unknown){return combinationPublications.combinationMatrixEditions.save(this.db,libraryIdentity(this).id,id,input,row=>snapshot(row,this.db),()=>verifyLibrary(this.db))}

  /** v12 native data editions: the HTTP router first verifies the explicitly joined library. */
  nativeChartPublications(id:string){return nativePublications.nativeIndex(this.db,id,row=>snapshot(row,this.db))}
  previewNativeChartPublication(id:string,version:number){return nativePublications.nativePreview(this.db,id,version,row=>snapshot(row,this.db))}
  nativeChartPublication(id:string,version:number){return nativePublications.nativeRead(this.db,id,version,row=>snapshot(row,this.db))}
  publishNativeChart(id:string,raw:unknown){return nativePublications.saveNative(this.db,id,raw,row=>snapshot(row,this.db),()=>verifyLibrary(this.db))}

  publications(id: string, kind: 'matrix' | 'ranking' = 'matrix') { return publications.index(this.db, id, kind) }
  publication(id: string, version: number, kind: 'matrix' | 'ranking' = 'matrix') {
    return publications.read(this.db, id, version, kind)
  }
  publicationReviews(library: string, id: string, version: number, kind: 'matrix' | 'ranking', input?: JsonValue) {
    return reviews.review(this.db, row => snapshot(row, this.db), { library, id, version, kind },
      input === undefined ? undefined : { input, append: request => appendDerivedRevision(this.db, this, request) })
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
      const rule = scopedMatrix(matrixKindOf(item?.body))
      if (rule) throw new rule.publish()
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
  canListDirectoryItem(id: string, library: string | undefined, hiddenPairs?: ReadonlySet<string>) {
    const denied = hiddenPairs ?? this.unscopedPairedSummaries(library, id)
    return !denied.has(id) && this.canListFixedSideSummary(id, library) && catalog.canListSourceCopy(this.db, id, library)
  }

  visibleWorkHead(id: string, library: string) {
    if (!validId(id) || !validId(library)) return undefined
    return readSnapshot(this.db, () => {
      const row = this.db.prepare('SELECT kind,version FROM work_catalog WHERE id=? AND trashed=0').get(id)
      if (!row || !folderKind(row.kind) || typeof row.version !== 'number' || !Number.isSafeInteger(row.version) || row.version < 1) return undefined
      if (row.kind !== 'ranking' && !this.canListDirectoryItem(id, library)) return undefined
      return { id, kind: row.kind, version: row.version }
    })
  }

  visibleFolderHead(id: string, kind: FolderWorkKind, library: string) {
    const head = this.visibleWorkHead(id, library)
    return head?.kind === kind ? head.version : undefined
  }

  allFolderPlacements(library: string) {
    if (!validId(library)) fail('INVALID')
    return folders.allPlacements(this.db, () => {
      const denied = this.unscopedPairedSummaries(library)
      return (id,kind) => kind === 'ranking' || this.canListDirectoryItem(id,library,denied)
    })
  }
  folderDirectory() { return folders.listFolders(this.db) }
  createFolder(input: unknown) { return folders.createFolder(this.db, input, () => verifyLibrary(this.db)) }
  // These take a *server-owned*, joined-library metadata visibility guard; not a client argument.
  folderForWork(id: string, kind: FolderWorkKind, visible: folders.VisibleHead) {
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

  /** An exact, active revision without reading every previous document or marking the work as opened. */
  revision(id: string, version: number): Snapshot | null {
    checkToken(id)
    if (!Number.isSafeInteger(version) || version < 1) fail('INVALID')
    const row = this.db.prepare(`SELECT r.id, r.version, r.body FROM revisions r
      JOIN work_catalog c ON c.id=r.id AND c.trashed=0 AND c.version>=r.version
      WHERE r.id=? AND r.version=?`).get(id, version)
    return row ? snapshot(row, this.db) : null
  }

  history(id: string): Snapshot[] {
    checkToken(id)
    return this.db.prepare('SELECT * FROM revisions WHERE id=? ORDER BY version DESC').all(id).map(row => snapshot(row, this.db))
  }

  recent(id: string): void {
    checkToken(id)
    const opened = this.db.prepare('UPDATE work_catalog SET lastOpened=? WHERE id=? AND trashed=0 RETURNING id')
      .get(new Date().toISOString(), id)
    if (!opened) {
      const row = this.db.prepare('SELECT trashed FROM work_catalog WHERE id=?').get(id)
      fail(row?.trashed === 1 ? 'WORK_TRASHED' : 'INVALID')
    }
  }

  recover(id: string, version: number, targetVersion: number, operationId: string, joinedWorkLibrary?: string) {
    checkToken(id)
    if (!Number.isSafeInteger(targetVersion) || targetVersion < 1 || targetVersion > version) fail('INVALID')
    const row = this.db.prepare('SELECT * FROM revisions WHERE id=? AND version=?').get(id, targetVersion)
    if (!row) fail('INVALID')
    const historical = snapshot(row, this.db)
    return saveRevision(this.db, this, { id, baseVersion: version, operationId, body: historical.body },
      { library: joinedWorkLibrary }, { revision: targetVersion })
  }

  trash(id: string, version: number, trashed: boolean, joinedWorkLibrary?: string): Snapshot {
    checkToken(id)
    if (!Number.isSafeInteger(version) || version < 1 || typeof trashed !== 'boolean') fail('INVALID')
    return writeTransaction(this.db, () => {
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
      assertMatrixLibrary(readPrivateMatrix(current.body), joinedWorkLibrary, this)
      const previous = this.db.prepare('SELECT trashed FROM work_catalog WHERE id=?').get(id)
      const operation = 'trash:' + id + ':' + version + ':' + Number(trashed)
      if (current.version !== version) {
        const replay = this.db.prepare('SELECT * FROM revisions WHERE operation_id=?').get(operation)
        if (!replay) fail('VERSION_CONFLICT')
        return snapshot(replay, this.db)
      }
      if (previous?.trashed === Number(trashed)) {
        return current
      }
      const next = { ...current, version: version + 1 }
      this.db.prepare('INSERT INTO revisions VALUES (?, ?, ?, ?)').run(id, next.version, operation, images.pack(this.db, id, next.version, JSON.stringify(current.body)))
      this.db.prepare('UPDATE work_catalog SET trashed=?,version=?,updatedAt=? WHERE id=?')
        .run(Number(trashed), next.version, new Date().toISOString(), id)
      return next
    })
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
      appendDerivedRevision(this.db, this, request)
    }, library, input, undo)
  }

  save(request: SaveRequest, options?: SaveOptions) {
    return saveRevision(this.db, this, request, options ?? {}, 'edit')
  }

  /** Read exactly the two authorized related works and three immutable revisions.
   * No enumeration of the library or import of unrelated history. */
  privateDerivedHandoffRevisions(library:string,id:string,head:number,version:number) {
    if(!validId(library)||libraryIdentity(this).id!==library||!validId(id)||!Number.isSafeInteger(head)||!Number.isSafeInteger(version)||version<1||version>head)fail('INVALID')
    return readTransaction(this.db, () => {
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
      return {sourceRevision:{...pin,bodyJson:JSON.stringify(sourcePair.from.body)},created:{id,version:1,document:pair.from.body.document},current:{id,version,document:pair.to.body.document}}
    })
  }

  createPrivateDerivedHandoff(library:string,input:unknown) {
    if(!validId(library)||libraryIdentity(this).id!==library)fail('INVALID')
    const request=preparePrivateHandoffCreate(input,library)
    return saveRevision(this.db, this, request, { library }, 'private-handoff')
  }

  preview(input: migration.MigrationInput) { return migration.preview(this.db, input) }
  migrate(input: migration.MigrationInput, planId: string) { return migration.migrate(this.db, input, planId) }
  rollback(batchId: string) { return migration.rollback(this.db, batchId) }
  batches() { return migration.batches(this.db) }
  raw(batchId: string) { return migration.raw(this.db, batchId) }

  backup(directory?: string): string {
    return backupLibrary(this.db, directory ?? join(this.rootDirectory, 'backups'))
  }

  close(): void { this.db.close() }
}
