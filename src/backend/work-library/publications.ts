import {checkedCombinationRecord,checkedCombinationMatrixRecord,isCombinationBody,combinationWireSchema,verifyCombinationConsents} from "./combination-publication-record";
import {isSchema4Body,checkedNativeRecord,sourceVersion} from "./native-visible-row";
import { createHash } from "node:crypto";
import { publishRankingBoard } from "../../shared/ranking-publication-snapshot";
import type { JsonObject } from "../../shared/document-json";
import { publishMatrixDocument, recomputePublication, frozenMatrixMatchesSource, type PublicationSnapshot } from "../../shared/matrix-publication-snapshot";
import { validId } from "../../shared/work-library";
import type { DatabaseSync, Snapshot } from "./store";

export const publicationSchema = [
  `CREATE TABLE work_publications (
    id TEXT NOT NULL,
    version INTEGER NOT NULL CHECK (version BETWEEN 1 AND 9007199254740991),
    digest TEXT NOT NULL CHECK (length(digest)=64),
    publishedAt TEXT NOT NULL,
    body TEXT NOT NULL CHECK (json_valid(body)),
    PRIMARY KEY (id,version),
    FOREIGN KEY (id,version) REFERENCES revisions(id,version)
  ) STRICT, WITHOUT ROWID`,
  // SQLite REPLACE can skip DELETE triggers, so reject the insert itself.
  `CREATE TRIGGER publication_no_replace BEFORE INSERT ON work_publications
    WHEN EXISTS (SELECT 1 FROM work_publications WHERE id=NEW.id AND version=NEW.version)
    BEGIN SELECT RAISE(ABORT, 'Published snapshots cannot be replaced'); END`,
  `CREATE TRIGGER publication_no_update BEFORE UPDATE ON work_publications
    BEGIN SELECT RAISE(ABORT, 'Published snapshots cannot be updated'); END`,
  `CREATE TRIGGER publication_no_delete BEFORE DELETE ON work_publications
    BEGIN SELECT RAISE(ABORT, 'Published snapshots cannot be deleted'); END`,
];

function invalid(code: "INVALID" | "VERSION_CONFLICT" = "INVALID"): never {
  throw Object.assign(new Error(code), { code });
}

function installed(db: DatabaseSync) {
  const version = db.prepare("PRAGMA user_version").get()?.user_version;
  if (typeof version!=="number" || !Number.isSafeInteger(version) || version<5 || version>13) invalid();
  return version >= 6;
}

function digest(text: string) {
  return createHash("sha256").update(text).digest("hex");
}

function decode(row: Record<string, unknown>) {
  const { id, version, publishedAt, body, digest: hash } = row;
  if (!validId(id) || typeof version !== "number" || !Number.isSafeInteger(version) || version < 1 ||
      typeof publishedAt !== "string" || !Number.isFinite(Date.parse(publishedAt)) ||
      new Date(publishedAt).toISOString() !== publishedAt ||
      typeof body !== "string" || typeof hash !== "string" || digest(body) !== hash) invalid();
  try {
    const snapshot: PublicationSnapshot = JSON.parse(body);
    if (JSON.stringify(snapshot) !== body) invalid();
    recomputePublication(snapshot);
    return { id, version, digest: hash, publishedAt, snapshot };
  } catch { return invalid(); }
}

type Kind = PublicationSnapshot["kind"];

function matrixSourceDocument(source: Snapshot): string {
  if (source.body.id !== source.id || source.body.kind !== "matrix" || typeof source.body.document !== "string") invalid();
  return source.body.document;
}

export function projection(source: Snapshot, kind: Kind, includePublicSources: boolean) {
  if (source.body.id !== source.id) invalid();
  if (kind === "ranking") {
    const snapshot = publishRankingBoard(source.body as JsonObject, includePublicSources);
    if (snapshot.includePublicSources !== includePublicSources) invalid();
    recomputePublication(snapshot);
    return snapshot;
  }
  const snapshot = publishMatrixDocument(matrixSourceDocument(source));
  recomputePublication(snapshot);
  return snapshot;
}

// Deep verification also binds an archive to the exact immutable SOURCE
// revision. Never consult or rewrite the latest draft to read a publication.
export function verifyPublications(db: DatabaseSync, read: (row: Record<string, unknown>) => Snapshot) {
  const format = db.prepare("PRAGMA user_version").get()?.user_version;
  const source = db.prepare("SELECT id,version,body FROM revisions WHERE id=? AND version=?");
  if(format===13)verifyCombinationConsents(db);
  for (const row of db.prepare("SELECT * FROM work_publications").iterate()) {
    const typed=combinationWireSchema(row.body);
    if(typed){
      if(format!==13||!validId(row.id)||!sourceVersion(row.version))invalid();
      const historical=read(source.get(row.id,row.version)??invalid());
      if(typed===5)checkedCombinationRecord(db,row,historical);else checkedCombinationMatrixRecord(db,row,historical);continue;
    }
    if(isSchema4Body(row.body)){
      if((format!==12&&format!==13) || !validId(row.id) || !sourceVersion(row.version))invalid();
      const revision=source.get(row.id,row.version)??invalid();
      checkedNativeRecord(row,read(revision));continue;
    }
    const { id, version, snapshot } = decode(row);
    if (snapshot.schema === 2 && Number(format) < 7 || snapshot.schema === 3 && Number(format) < 8) invalid();
    const revision = source.get(id, version) ?? invalid();
    const sources = snapshot.kind === "ranking" && snapshot.includePublicSources;
    const storedSource = read(revision);
    const matches = snapshot.kind === "matrix" ? frozenMatrixMatchesSource(matrixSourceDocument(storedSource), row.body)
      : JSON.stringify(projection(storedSource, snapshot.kind, sources)) === row.body;
    if (!matches) invalid();
  }
}

function active(db: DatabaseSync, id: string, kind: Kind) {
  if (!validId(id)) invalid();
  const value = db.prepare(`SELECT c.version FROM work_catalog c
    WHERE c.id=? AND c.kind=? AND c.trashed=0
    AND c.version=(SELECT MAX(version) FROM revisions WHERE id=c.id)`).get(id, kind);
  if (!value) return null;
  if (typeof value.version !== "number" || !Number.isSafeInteger(value.version) || value.version < 1) invalid();
  return value.version;
}

// A read-only preview exposes only the visible score roster and eligible
// citations for review. A save re-projects the revision inside its transaction.
export function previewRanking(db: DatabaseSync, id: string, version: number, load: () => Snapshot | null) {
  const head = active(db, id, "ranking");
  if (!head) return null;
  const source = load();
  if (!source || source.id !== id || source.body.id !== id || version !== head || version !== source.version) invalid("VERSION_CONFLICT");
  const snapshot = publishRankingBoard(source.body as JsonObject, true);
  return { id, version, digest: digest(JSON.stringify(snapshot)), snapshot };
}

export function index(db: DatabaseSync, id: string, kind: Kind = "matrix") {
  if (active(db, id, kind) === null) return null;
  const versions = installed(db) ? db.prepare(
    "SELECT version FROM work_publications WHERE id=? AND json_extract(body,'$.schema') IN(1,2,3) ORDER BY version DESC").all(id).map(row => Number(row.version)) : [];
  return { id, versions };
}

export function record(db: DatabaseSync, id: string, version: number, kind: Kind) {
  const row = db.prepare("SELECT * FROM work_publications WHERE id=? AND version=?").get(id, version);
  if (!row || isCombinationBody(row.body)) return null;
  const value = decode(row);
  if (value.snapshot.kind !== kind) invalid();
  return value;
}

export function read(db: DatabaseSync, id: string, version: number, kind: Kind = "matrix") {
  if (!Number.isSafeInteger(version) || version < 1) invalid();
  const head = active(db, id, kind);
  return head && version <= head && installed(db) ? record(db, id, version, kind) : null;
}

export function save(db: DatabaseSync, id: string, version: number, load: () => Snapshot | null,
  kind: Kind = "matrix", includePublicSources = false) {
  if (!Number.isSafeInteger(version) || version < 1) invalid();
  db.exec("BEGIN IMMEDIATE");
  try {
    const head = active(db, id, kind);
    if (head === null) {
      db.exec("ROLLBACK");
      return null;
    }
    if (head !== version) invalid("VERSION_CONFLICT");
    const exists = installed(db);
    // One immutable result per source revision. A lost ACK never repopulates
    // it with a new timestamp, and no client-supplied rows can be written.
    if(exists && db.prepare("SELECT id FROM work_publications WHERE id=? AND version=? AND json_extract(body,'$.schema') IN(5,6)").get(id,version))invalid("VERSION_CONFLICT");
    const previous = exists ? record(db, id, version, kind) : null;
    if (previous) {
      if (previous.snapshot.kind === "ranking" && previous.snapshot.includePublicSources !== includePublicSources) invalid("VERSION_CONFLICT");
      db.exec("COMMIT");
      return previous;
    }
    const source = load();
    if (!source || source.id !== id || source.version !== version) invalid("VERSION_CONFLICT");
    const snapshot = projection(source, kind, includePublicSources);
    const body = JSON.stringify(snapshot);
    if (!exists) {
      // Keep older libraries untouched on normal startup, lookup and cancel.
      for (const sql of publicationSchema) db.exec(sql);
      db.exec("PRAGMA user_version=6");
    }
    // Only the first write of a new body format upgrades the library.
    // Later writes of older formats must never downgrade it.
    const required = snapshot.kind === "ranking" ? 8 : snapshot.schema === 2 ? 7 : 6;
    if (Number(db.prepare("PRAGMA user_version").get()?.user_version) < required) {
      db.exec("PRAGMA user_version=" + required);
    }
    db.prepare("INSERT INTO work_publications(id,version,digest,publishedAt,body) VALUES (?,?,?,?,?)")
      .run(id, version, digest(body), new Date().toISOString(), body);
    const result = record(db, id, version, kind) ?? invalid();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}
