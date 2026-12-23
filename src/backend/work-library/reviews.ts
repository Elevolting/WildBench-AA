import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { JsonValue } from "../../shared/document-json";
import { publishedIdentity, type PublicationSnapshot } from "../../shared/matrix-publication-snapshot";
import { readOfflineReview, type OfflineAnnotation, type OfflineReview } from "../../shared/offline-review";
import { planReview, type ReviewState } from "../../shared/review-plan";
import { object } from "../../shared/work-library";
import { evaluationSchema } from "./evaluation-ledger";
import * as publications from "./publications";
import type { DatabaseSync, SaveRequest, Snapshot } from "./store";

// Store notes privately alongside the new revision, never in a public
// snapshot, score field, exported work body or source attribution.
export const reviewSchema = [
  `CREATE TABLE work_reviews (
    id TEXT NOT NULL, version INTEGER NOT NULL, revision INTEGER NOT NULL CHECK(revision>version),
    annotation_id TEXT NOT NULL, row_id TEXT NOT NULL, note TEXT NOT NULL,
    PRIMARY KEY(id,version,annotation_id),
    FOREIGN KEY(id,version) REFERENCES work_publications(id,version),
    FOREIGN KEY(id,revision) REFERENCES revisions(id,version)
  ) STRICT, WITHOUT ROWID`,
  `CREATE TRIGGER review_no_replace BEFORE INSERT ON work_reviews
    WHEN EXISTS (SELECT 1 FROM work_reviews WHERE id=NEW.id AND version=NEW.version AND annotation_id=NEW.annotation_id)
    BEGIN SELECT RAISE(ABORT, 'Cannot replace accepted reviews'); END`,
  `CREATE TRIGGER review_no_update BEFORE UPDATE ON work_reviews
    BEGIN SELECT RAISE(ABORT, 'Cannot update accepted reviews'); END`,
  `CREATE TRIGGER review_no_delete BEFORE DELETE ON work_reviews
    BEGIN SELECT RAISE(ABORT, 'Cannot delete accepted reviews'); END`,
];

type Target = Pick<ReviewState, "library" | "id" | "kind" | "version">;
type Load = (row: Record<string, unknown>) => Snapshot;
type Row = PublicationSnapshot["rows"][number];
type Acceptance = { input: JsonValue; append: (request: SaveRequest) => void };

function invalid(code: "INVALID" | "OPERATION_CONFLICT" | "VERSION_CONFLICT" = "INVALID"): never {
  throw Object.assign(new Error(code), { code });
}

function identity(row: Row) {
  return [row.name, row.provider, row.modelVersion, row.endpoint, row.serviceTier, row.reasoningEffort];
}

function compare(frozen: PublicationSnapshot, head: Snapshot): ReviewState["rows"] {
  let current: Row[] = [];
  try {
    current = publications.projection(head, frozen.kind, false).rows;
  } catch (error) {
    // For instance when ALL published rows have become ineligible. No
    // positive identity evidence means no review can be accepted here.
    if (!(error instanceof TypeError || error instanceof RangeError)) throw error;
  }
  const byId = new Map(current.map(row => [row.id, row]));
  return frozen.rows.map(row => {
    const other = byId.get(row.id);
    return { rowId: row.id, label: publishedIdentity(row),
      status: !other ? "missing" : isDeepStrictEqual(identity(row), identity(other)) ? "ready" : "changed" };
  });
}

function operation(id: string, baseVersion: number, review: OfflineReview) {
  // Normalize the selection order, never the text. Excludes the local
  // library UUID: restoring a backup assigns a fresh destination identity.
  const notes = review.annotations.map(note => [note.id, note.rowId, note.text])
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  const input = [id, baseVersion, review.version, review.snapshotSha256, notes];
  return "review:" + createHash("sha256").update(JSON.stringify(input)).digest("hex");
}

function accepted(db: DatabaseSync, id: string, version: number): ReviewState["accepted"] {
  const fmt = db.prepare("PRAGMA user_version").get()?.user_version;
  if (fmt !== 10 && fmt !== 11 && fmt !== 12 && fmt !== 13) return [];
  return db.prepare(`SELECT annotation_id AS id,row_id AS rowId,note AS text,revision
    FROM work_reviews WHERE id=? AND version=? ORDER BY revision,annotation_id`).all(id, version)
    .map(row => ({ id: String(row.id), rowId: String(row.rowId), text: String(row.text), revision: Number(row.revision) }));
}

function accept(db: DatabaseSync, state: ReviewState, head: Snapshot, { input, append }: Acceptance) {
  if (!object(input) || Object.keys(input).length !== 4 || input.library !== state.library ||
      input.id !== state.id || typeof input.baseVersion !== "number" ||
      !Number.isSafeInteger(input.baseVersion) || input.baseVersion < state.version) invalid();
  const review = readOfflineReview(input.review);
  const plan = planReview(state, review);
  if (plan.some(note => note.status === "conflict")) invalid("OPERATION_CONFLICT");
  // Even if the reply was lost and another edit followed, all exact notes
  // already exist. Return their original revision numbers; do not append.
  if (plan.every(note => note.status === "accepted")) return;
  if (input.baseVersion !== head.version) invalid("VERSION_CONFLICT");
  if (plan.some(note => note.status !== "ready")) invalid();

  const format = Number(db.prepare("PRAGMA user_version").get()?.user_version);
  if (format < 9) for (const sql of evaluationSchema) db.exec(sql);
  if (format < 10) {
    for (const sql of reviewSchema) db.exec(sql);
    db.exec("PRAGMA user_version=10");
  }
  const { id } = state;
  append({ id, baseVersion: head.version, operationId: operation(id, head.version, review), body: head.body });
  const insert = db.prepare(`INSERT INTO work_reviews(id,version,revision,annotation_id,row_id,note)
    VALUES (?,?,?,?,?,?)`);
  for (const note of review.annotations) {
    insert.run(id, review.version, head.version + 1, note.id, note.rowId, note.text);
  }
  state.head = head.version + 1;
  state.accepted = accepted(db, id, state.version);
}

// One read snapshot for preview; one write transaction for a confirmed
// selection. Repeat all identity/visibility checks inside the write lock.
export function review(db: DatabaseSync, load: Load, target: Target, command?: Acceptance) {
  db.exec(command ? "BEGIN IMMEDIATE" : "BEGIN");
  try {
    const { id, version, kind } = target;
    const publication = publications.read(db, id, version, kind);
    if (!publication) {
      db.exec("ROLLBACK");
      return null;
    }
    const head = load(db.prepare("SELECT * FROM revisions WHERE id=? ORDER BY version DESC LIMIT 1").get(id) ?? invalid());
    const state: ReviewState = { ...target, digest: publication.digest, head: head.version,
      rows: compare(publication.snapshot, head), accepted: accepted(db, id, version) };
    if (command) accept(db, state, head, command);
    db.exec("COMMIT");
    return state;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

// Deep validation checks that each receipt binds the exact original
// selection to an unchanged draft and an eligible row at acceptance time.
// A publication remains verifiable after the work is moved to the trash.
export function verifyReviews(db: DatabaseSync, load: Load, deep: boolean) {
  if (db.prepare(`SELECT 1 FROM work_reviews w
    LEFT JOIN work_publications p ON w.id=p.id AND w.version=p.version
    LEFT JOIN revisions r ON w.id=r.id AND w.revision=r.version
    WHERE p.id IS NULL OR r.id IS NULL OR substr(r.operation_id,1,7)<>'review:'`).get() ||
    db.prepare(`SELECT 1 FROM revisions r LEFT JOIN work_reviews w ON w.id=r.id AND w.revision=r.version
      WHERE substr(r.operation_id,1,7)='review:' AND w.id IS NULL`).get()) invalid();
  if (!deep) return;
  const read = db.prepare("SELECT * FROM revisions WHERE id=? AND version=?");
  const notes = db.prepare("SELECT annotation_id,row_id,note,version FROM work_reviews WHERE id=? AND revision=?");
  for (const row of db.prepare("SELECT * FROM revisions WHERE substr(operation_id,1,7)='review:'").iterate()) {
    const { id, version: revision, body } = load(row);
    const previous = load(read.get(id, revision - 1) ?? invalid());
    if (!isDeepStrictEqual(previous.body, body)) invalid();
    const saved = notes.all(id, revision);
    const version = Number(saved[0]?.version);
    const kind = body.kind === "matrix" ? "matrix" : "ranking";
    const publication = publications.record(db, id, version, kind) ?? invalid();
    const eligible = new Set(compare(publication.snapshot, previous).filter(r => r.status === "ready").map(r => r.rowId));
    const annotations: OfflineAnnotation[] = saved.map(note => {
      const rowId = String(note.row_id);
      if (note.version !== version || !eligible.has(rowId)) invalid();
      return { id: String(note.annotation_id), rowId, text: String(note.note) };
    });
    const review = readOfflineReview({ schema: "wildbench-review-v1", version,
      snapshotSha256: publication.digest, annotations });
    if (operation(id, revision - 1, review) !== row.operation_id) invalid();
  }
}
