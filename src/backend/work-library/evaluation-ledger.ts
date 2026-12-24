import { fail, invalid } from "./errors";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { evaluationRequestText, type EvaluationBatch, type EvaluationCell, type EvaluationReceipt,
  type EvaluationTargetReceipt, type EvaluationUndo, type EvaluationUndoPreview } from "../../shared/evaluation-batch";
import { HistoryEvaluationChecks } from "../../shared/evaluation-record";
import type { JsonObject } from "../../shared/document-json";
import { parseSnapshot, validId, validateBoard, type WorkSnapshot } from "../../shared/work-library";
import { binding, checkBatch, fieldKey, keys, planImport, type ChangePlan } from "./evaluation-changes";
import { publicationSchema } from "./publications";
import { writeTransaction, type DatabaseSync } from "./database";
import type { SaveRequest, Snapshot } from "./revisions";

function sealed(table: string, condition: string) {
  return ["UPDATE", "DELETE", "INSERT"].map(operation =>
    "CREATE TRIGGER " + table + "_no_" + operation.toLowerCase() + " BEFORE " + operation + " ON " + table +
    (operation === "INSERT" ? " WHEN EXISTS (SELECT 1 FROM " + table + " WHERE " + condition + ")" : "") +
    " BEGIN SELECT RAISE(ABORT,'Immutable evaluation history'); END");
}

// All receipts, including undo, are append-only. The pair of foreign keys
// preserves both ends of the transition and permits a skipped target to have
// no accepted revision. The canonical command contains mapped cells only.
export const evaluationSchema = [
  `CREATE TABLE evaluation_batches (
    seq INTEGER PRIMARY KEY, batch_id TEXT NOT NULL UNIQUE, request_digest TEXT NOT NULL UNIQUE,
    request TEXT NOT NULL CHECK(json_valid(request)), receipt TEXT NOT NULL CHECK(json_valid(receipt)),
    digest TEXT NOT NULL CHECK(length(digest)=64)
  ) STRICT`,
  `CREATE TABLE evaluation_targets (
    batch_id TEXT NOT NULL REFERENCES evaluation_batches(batch_id),
    id TEXT NOT NULL, base_version INTEGER NOT NULL, accepted_version INTEGER, undo_of TEXT,
    PRIMARY KEY(batch_id,id), UNIQUE(id,accepted_version), UNIQUE(undo_of,id),
    CHECK(accepted_version IS NULL OR accepted_version=base_version+1),
    FOREIGN KEY(id,base_version) REFERENCES revisions(id,version),
    FOREIGN KEY(id,accepted_version) REFERENCES revisions(id,version),
    FOREIGN KEY(undo_of,id) REFERENCES evaluation_targets(batch_id,id)
  ) STRICT, WITHOUT ROWID`,
  ...sealed("evaluation_batches", "batch_id=NEW.batch_id OR request_digest=NEW.request_digest OR seq=NEW.seq"),
  ...sealed("evaluation_targets", "(batch_id=NEW.batch_id OR undo_of=NEW.undo_of OR accepted_version=NEW.accepted_version) AND id=NEW.id"),
];

type Row = Record<string, unknown>;
type Read = (row: Row) => Snapshot;
type Append = (request: SaveRequest) => void;
const hash = (input: string) => createHash("sha256").update(input).digest("hex");
const installed = (db: DatabaseSync) => Number(db.prepare("PRAGMA user_version").get()?.user_version) >= 9;
const operation = (batchId: string, id: string) => "eval:" + batchId + ":" + id;

function decode(row: Row): EvaluationReceipt {
  if (typeof row.receipt !== "string" || hash(row.receipt) !== row.digest) invalid();
  const receipt: EvaluationReceipt = JSON.parse(row.receipt);
  if (!validId(receipt.batchId) || receipt.batchId !== row.batch_id || receipt.requestDigest !== row.request_digest ||
      !Array.isArray(receipt.targets) || !receipt.targets.length ||
      (receipt.undoBinding !== undefined && (receipt.kind !== "undo" || receipt.undoBinding !== "participant-v1")) ||
      new Date(receipt.createdAt).toISOString() !== receipt.createdAt) invalid();
  return receipt;
}

export function list(db: DatabaseSync) {
  return installed(db) ? db.prepare("SELECT batch_id,request_digest,receipt,digest FROM evaluation_batches ORDER BY seq DESC LIMIT 20")
    .all().map(decode) : [];
}

export function lookup(db: DatabaseSync, batchId: string, digest?: string) {
  if (!validId(batchId) || (digest !== undefined && !/^[0-9a-f]{64}$/.test(digest))) invalid();
  if (!installed(db)) return null;
  const row = db.prepare("SELECT * FROM evaluation_batches WHERE batch_id=?").get(batchId) ??
    (digest && db.prepare("SELECT * FROM evaluation_batches WHERE request_digest=?").get(digest));
  if (!row) return null;
  const receipt = decode(row);
  if (digest && digest !== receipt.requestDigest) fail("OPERATION_CONFLICT");
  return receipt;
}

function load(db: DatabaseSync, read: Read, id: string, version: number, checks?: HistoryEvaluationChecks) {
  const row = db.prepare("SELECT * FROM revisions WHERE id=? AND version=?").get(id, version);
  if (!row) invalid();
  const snapshot = read(row);
  if ("kind" in snapshot.body) invalid();
  return parseSnapshot(snapshot as unknown as JsonObject, checks);
}

function active(db: DatabaseSync, id: string) {
  const row = db.prepare(`SELECT c.version FROM work_catalog c WHERE c.id=? AND c.trashed=0 AND c.kind='ranking'
    AND c.version=(SELECT max(version) FROM revisions WHERE id=c.id)`).get(id);
  if (!validId(id) || typeof row?.version !== "number") fail("VERSION_CONFLICT");
  return row.version;
}

// Non-numeric and non-ranking measures stay attached to their revision.
// Resolve a previous value by stable identity, never by row position.
function previous(db: DatabaseSync, id: string, end: number, start = 0) {
  const latest = new Map<string, EvaluationCell>();
  if (!installed(db)) return latest;
  const rows = db.prepare(`SELECT b.batch_id,b.request_digest,b.receipt,b.digest FROM evaluation_targets t
    JOIN evaluation_batches b USING(batch_id) WHERE t.id=? AND t.accepted_version>? AND t.accepted_version<=?
    ORDER BY t.accepted_version DESC`).all(id, start, end);
  const reversed = new Map<string, Set<string>>();
  for (const row of rows) {
    const receipt = decode(row);
    const target = receipt.targets.find(t => t.id === id) ?? invalid();
    const accepted = target.cells.filter(c => c.accepted);
    // Undo restores the ranking value, not a new measurement. For the
    // independent ledger, look through exactly the reverted fields to
    // recover the preceding state AND source (including no record at all).
    // When examining later edits, even a reversal still counts as an edit.
    if (start === 0 && receipt.kind === "undo") {
      reversed.set(receipt.undoOf ?? invalid(), new Set(accepted.map(c => fieldKey(c.rowId, c.field))));
      continue;
    }
    for (const cell of accepted) {
      const key = fieldKey(cell.rowId, cell.field);
      if (!latest.has(key) && !reversed.get(receipt.batchId)?.has(key)) latest.set(key, cell);
    }
  }
  return latest;
}

function undoPlan(db: DatabaseSync, read: Read, origin: EvaluationTargetReceipt, head: number, timestamp: string, participantScoped = true): ChangePlan {
  const { id, acceptedVersion } = origin;
  if (!acceptedVersion || acceptedVersion > head) invalid();
  const after = load(db, read, id, acceptedVersion);
  const current = head === acceptedVersion ? after : load(db, read, id, head);
  const body = structuredClone(current.body) as unknown as JsonObject;
  validateBoard(body, id);
  const currentRows = new Map(body.dataset.models.map(row => [row.rowId, row]));
  const originalRows = new Map(load(db, read, id, origin.baseVersion).body.dataset.models.map(row => [row.rowId, row]));
  const afterRows = new Map(after.body.dataset.models.map(row => [row.rowId, row]));
  const relevant = origin.cells.filter(c => c.accepted);
  const later = previous(db, id, head, acceptedVersion);
  const blocked = new Set(later.keys());
  // Still load, unpack, validate and compare every intermediate revision.
  // Only repeated evaluation metadata can be shared within this scan.
  const checks = new HistoryEvaluationChecks();
  for (let version = acceptedVersion + 1; version <= head; version++) {
    const work: WorkSnapshot = version === head ? current : load(db, read, id, version, checks);
    const models = new Map(work.body.dataset.models.map(row => [row.rowId, row]));
    for (const { rowId, field } of relevant) {
      if (!isDeepStrictEqual(binding(after, afterRows.get(rowId), field, participantScoped), binding(work, models.get(rowId), field, participantScoped))) {
        blocked.add(fieldKey(rowId, field));
      }
    }
  }
  const cells: EvaluationCell[] = [];
  for (const cell of relevant) {
    const { rowId, field, projected } = cell;
    const row = currentRows.get(rowId);
    const original = originalRows.get(rowId) ?? invalid();
    const key = fieldKey(rowId, field);
    const accepted = !!row && !blocked.has(key);
    const value = field !== "latencyMs" && projected && row ? row[field] : undefined;
    const before = value === undefined ? (later.get(key) ?? cell).incoming :
      value === null ? { state: "missing" as const } : { state: "measured" as const, value };
    if (accepted && row && projected) {
      if (field === "score") {
        row.score = original.score;
        for (const prop of ["ci", "votes"] as const) {
          if (original[prop] === undefined) delete row[prop];
          else row[prop] = original[prop];
        }
      } else if (field === "cost") row.cost = original.cost;
    }
    cells.push({ ...cell, before, incoming: cell.before, reason: accepted ? "reverted" : "conflict",
      accepted, projected: accepted && projected });
  }
  const version = cells.some(c => c.accepted) ? head + 1 : null;
  if (version) body.updatedAt = timestamp;
  validateBoard(body, id);
  return { body, target: { ...origin, baseVersion: head, acceptedVersion: version, cells } };
}

function originalTarget(db: DatabaseSync, batchId: string, id: string) {
  const original = lookup(db, batchId);
  const target = original?.targets.find(t => t.id === id);
  if (original?.kind !== "import" || !target?.acceptedVersion) invalid();
  return target;
}

function undone(db: DatabaseSync, batchId: string, id: string) {
  return !!db.prepare("SELECT 1 FROM evaluation_targets WHERE undo_of=? AND id=?").get(batchId, id);
}

export function previewUndo(db: DatabaseSync, read: Read, batchId: string, id: string): EvaluationUndoPreview {
  const origin = originalTarget(db, batchId, id);
  const head = active(db, id);
  const done = undone(db, batchId, id);
  const cells = done ? [] : undoPlan(db, read, origin, head, new Date().toISOString()).target.cells;
  return { batchId, id, baseVersion: head, cells, undone: done };
}

function importPlans(db: DatabaseSync, read: Read, input: EvaluationBatch, timestamp: string, historical = false) {
  const targets = [...input.targets].sort((a, b) => a.review.id < b.review.id ? -1 : 1);
  for (const { review } of targets) if (!historical && active(db, review.id) !== review.version) fail("VERSION_CONFLICT");
  return targets.map(target => {
    const { id, version } = target.review;
    return planImport(target, load(db, read, id, version), previous(db, id, version), timestamp);
  });
}

function persist(db: DatabaseSync, append: Append, plans: ChangePlan[], receipt: EvaluationReceipt, request: string) {
  if (!plans.some(p => p.target.acceptedVersion !== null)) fail("NO_CHANGE");
  if (!installed(db)) {
    const version = db.prepare("PRAGMA user_version").get()?.user_version;
    if (version !== 5 && version !== 6 && version !== 7 && version !== 8) invalid();
    if (version === 5) for (const sql of publicationSchema) db.exec(sql);
    for (const sql of evaluationSchema) db.exec(sql);
    db.exec("PRAGMA user_version=9");
  }
  const serialized = JSON.stringify(receipt);
  db.prepare("INSERT INTO evaluation_batches(batch_id,request_digest,request,receipt,digest) VALUES(?,?,?,?,?)")
    .run(receipt.batchId, receipt.requestDigest, request, serialized, hash(serialized));
  for (const { body, target: { id, baseVersion, acceptedVersion } } of plans) {
    if (acceptedVersion !== null) append({ id, baseVersion, body, operationId: operation(receipt.batchId, id) });
    db.prepare("INSERT INTO evaluation_targets VALUES(?,?,?,NULLIF(?,0),NULLIF(?,''))")
      .run(receipt.batchId, id, baseVersion, acceptedVersion ?? 0, receipt.undoOf ?? "");
  }
}

// One BEGIN and one COMMIT for the receipt, every revision and its indexes.
// A retry reads the original receipt BEFORE comparing any live version.
export function commit(db: DatabaseSync, read: Read, append: Append, library: string, data: unknown,
  undo?: { batchId: string; id: string }) {
  const batch = data as EvaluationBatch;
  const reversal = data as EvaluationUndo;
  if (undo) {
    keys(data, ["library", "operationId", "baseVersion"]);
    if (reversal.library !== library || !validId(reversal.operationId) || !validId(undo.id) || !validId(undo.batchId) ||
        !Number.isSafeInteger(reversal.baseVersion) || reversal.baseVersion < 1) invalid();
  } else checkBatch(batch, library);
  const batchId = undo ? reversal.operationId : batch.batchId;
  const request = undo ? evaluationRequestText(reversal, undo.batchId, undo.id) : evaluationRequestText(batch);
  if (Buffer.byteLength(request) > 8 * 1024 * 1024) invalid();
  const requestDigest = hash(request);
  return writeTransaction(db, () => {
    const existing = lookup(db, batchId, requestDigest);
    if (existing) return { receipt: existing, replay: true };
    const createdAt = new Date().toISOString();
    let plans: ChangePlan[];
    if (undo) {
      const target = originalTarget(db, undo.batchId, undo.id);
      if (active(db, undo.id) !== reversal.baseVersion || undone(db, undo.batchId, undo.id)) fail("VERSION_CONFLICT");
      plans = [undoPlan(db, read, target, reversal.baseVersion, createdAt)];
    } else plans = importPlans(db, read, batch, createdAt);
    const receipt: EvaluationReceipt = { batchId, requestDigest, createdAt, kind: undo ? "undo" : "import",
      ...(undo ? { undoOf: undo.batchId, undoBinding: "participant-v1" as const } : {}), targets: plans.map(p => p.target) };
    persist(db, append, plans, receipt, request);
    return { receipt, replay: false };
  });
}

export function verifyLedger(db: DatabaseSync, read: Read, deep: boolean) {
  if (db.prepare(`SELECT 1 FROM evaluation_targets t JOIN revisions r ON t.id=r.id AND t.accepted_version=r.version
    WHERE r.operation_id<>'eval:'||t.batch_id||':'||t.id`).get() ||
      db.prepare(`SELECT 1 FROM revisions r LEFT JOIN evaluation_targets t ON r.id=t.id AND r.version=t.accepted_version
        WHERE substr(r.operation_id,1,5)='eval:' AND t.batch_id IS NULL`).get() ||
      db.prepare(`SELECT 1 FROM evaluation_batches b WHERE NOT EXISTS
        (SELECT 1 FROM evaluation_targets t WHERE t.batch_id=b.batch_id AND t.accepted_version IS NOT NULL)`).get()) invalid();
  if (!deep) return;
  for (const row of db.prepare("SELECT * FROM evaluation_batches ORDER BY seq").iterate()) {
    const receipt = decode(row);
    if (typeof row.request !== "string" || hash(row.request) !== receipt.requestDigest) invalid();
    const raw = JSON.parse(row.request);
    const { createdAt, batchId, undoOf } = receipt;
    let plans: ChangePlan[];
    if (receipt.kind === "undo" && undoOf) {
      if (raw.undoOf !== undoOf || !validId(raw.id) || !Number.isSafeInteger(raw.baseVersion) ||
          evaluationRequestText(raw, undoOf, raw.id) !== row.request) invalid();
      // Verify immutable old receipts with the historical acceptance rule;
      // never apply that rule to a new preview or new commit. A legacy
      // receipt cannot retroactively invalidate a saved user's library.
      plans = [undoPlan(db, read, originalTarget(db, undoOf, raw.id), raw.baseVersion, createdAt,
        receipt.undoBinding === "participant-v1")];
    } else {
      if (receipt.kind !== "import" || undoOf || evaluationRequestText(raw) !== row.request) invalid();
      const batch = { ...raw, batchId };
      checkBatch(batch, batch.library);
      plans = importPlans(db, read, batch, createdAt, true);
    }
    const targets = db.prepare("SELECT * FROM evaluation_targets WHERE batch_id=? ORDER BY id").all(batchId);
    if (targets.length !== plans.length || !isDeepStrictEqual(plans.map(p => p.target), receipt.targets)) invalid();
    for (const [i, plan] of plans.entries()) {
      const { id, acceptedVersion, baseVersion } = plan.target;
      if (targets[i].id !== id || targets[i].base_version !== baseVersion || targets[i].accepted_version !== acceptedVersion ||
          targets[i].undo_of !== (undoOf ?? null)) invalid();
      if (acceptedVersion && !isDeepStrictEqual(load(db, read, id, acceptedVersion).body, plan.body)) invalid();
    }
  }
}
