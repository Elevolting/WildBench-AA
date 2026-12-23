import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { pack, unpack, pruneUnreferenced } from "./images";
import { indexSnapshot } from "./catalog";
import type { DatabaseSync } from "./store";

export type MigrationInput = {
  source: string;
  records: Array<{
    key: string;
    raw: string;
    body: Record<string, unknown> | null;
    reason?: string;
  }>;
};
export type MigrationRow = { key: string; id: string; status: "new" | "duplicate" | "conflict" | "damaged" };
export type MigrationBatch = {
  batchId: string;
  source: string;
  createdAt: string;
  rolledBack: boolean;
  rows: MigrationRow[];
};

// Archives outlive rollback. The key index contains *active* ownership only.
export const migrationSchema = [
  `CREATE TABLE migration_batches (
    batch_id TEXT PRIMARY KEY, source TEXT NOT NULL, created_at TEXT NOT NULL,
    rolled_back INTEGER NOT NULL CHECK (rolled_back IN (0,1)),
    input TEXT NOT NULL CHECK (json_valid(input)),
    summary TEXT NOT NULL CHECK (json_valid(summary))
  ) STRICT`,
  `CREATE TABLE migration_retired (
    work_id TEXT PRIMARY KEY,
    logical_id TEXT NOT NULL,
    batch_id TEXT NOT NULL REFERENCES migration_batches(batch_id)
  ) STRICT`,
  `CREATE TABLE migration_keys (
    work_id TEXT PRIMARY KEY,
    batch_id TEXT NOT NULL REFERENCES migration_batches(batch_id),
    checksum TEXT NOT NULL
  ) STRICT`,
];

function fail(code: "INVALID" | "VERSION_CONFLICT" = "INVALID"): never {
  throw Object.assign(new Error(code), { code });
}

function token(value: unknown): value is string {
  return typeof value === "string" && !!value.trim() && value.length <= 512 && !value.includes("\0") &&
    Buffer.from(value).toString() === value;
}

function validate(input: MigrationInput) {
  if (!input || !token(input.source) || !Array.isArray(input.records) || !input.records.length ||
      Object.keys(input).some(k => !["source", "records"].includes(k))) fail();
  const keys = new Set<string>();
  for (const item of input.records) {
    if (!item || !token(item.key) || keys.has(item.key) || typeof item.raw !== "string" ||
        (item.reason !== undefined && typeof item.reason !== "string") ||
        Object.keys(item).some(k => !["key", "raw", "body", "reason"].includes(k))) fail();
    keys.add(item.key);
    const body = item.body;
    if (body !== null && (!body || typeof body !== "object" || Array.isArray(body) || "id" in body ||
        (body.kind !== undefined && !["matrix", "chart", "asset"].some(kind => kind === body.kind)))) fail();
  }
  try {
    if (isDeepStrictEqual(input, JSON.parse(JSON.stringify(input)))) return;
  } catch { /* Non-JSON input. */ }
  fail();
}

// Ignore JSON object key order, never reorder arrays or normalize the archived raw string.
function digest(value: unknown) {
  const encoded = JSON.stringify(value, (_, v) => v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
  return createHash("sha256").update(encoded).digest("hex");
}
// Several entries may share one browser storage envelope. A new sibling must
// not invalidate a good item, while corrupt entries retain their exact raw identity.
function checksum({ key, raw, body }: MigrationInput["records"][number]) {
  return digest(body === null ? { key, raw, body } : { key, body });
}

function identity(source: string, key: string, generation = 0) {
  return "legacy-" + digest([source, key, generation]);
}

function summary(row: Record<string, unknown>): MigrationBatch {
  return {
    batchId: String(row.batch_id), source: String(row.source), createdAt: String(row.created_at),
    rolledBack: row.rolled_back === 1, rows: JSON.parse(String(row.summary)),
  };
}

export function batches(db: DatabaseSync) {
  return db.prepare("SELECT batch_id, source, created_at, rolled_back, summary FROM migration_batches ORDER BY rowid DESC")
    .all().map(summary);
}

function lookup(db: DatabaseSync, batchId: string) {
  if (!token(batchId)) fail();
  const row = db.prepare("SELECT * FROM migration_batches WHERE batch_id=?").get(batchId);
  return row ?? fail();
}

export function raw(db: DatabaseSync, batchId: string): MigrationInput {
  return JSON.parse(String(lookup(db, batchId).input));
}

function plan(db: DatabaseSync, input: MigrationInput) {
  validate(input);
  const retired = db.prepare("SELECT count(*) AS n FROM migration_retired WHERE logical_id=?");
  const owner = db.prepare("SELECT checksum, batch_id FROM migration_keys WHERE work_id=?");
  const exists = db.prepare("SELECT 1 FROM revisions WHERE id=?");
  const rows = input.records.map((record): MigrationRow => {
    const generation = Number(retired.get(identity(input.source, record.key))?.n);
    const id = identity(input.source, record.key, generation);
    const prior = owner.get(id);
    let same = prior?.checksum === checksum(record);
    if (prior && !same) {
      // Earlier v2 previews hashed the entire envelope, including sibling entries.
      const archived = raw(db, String(prior.batch_id)).records.find(item => item.key === record.key);
      same = !!archived && prior.checksum === digest(archived) && checksum(archived) === checksum(record);
    }
    const status = prior ? (same ? "duplicate" : "conflict")
      : exists.get(id) ? "conflict" : record.body === null ? "damaged" : "new";
    return { key: record.key, id, status };
  });
  // Include a generation to prevent an old HTTP retry from resurrecting a rolled-back import.
  const generation = db.prepare("SELECT count(*) AS n, sum(rolled_back) AS undone FROM migration_batches").get();
  return { planId: digest([input, rows, generation?.n, generation?.undone]), rows };
}

function transaction<T>(db: DatabaseSync, fn: () => T, readOnly = false): T {
  db.exec(readOnly ? "BEGIN" : "BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

export function preview(db: DatabaseSync, input: MigrationInput) {
  return transaction(db, () => plan(db, input), true);
}

export function migrate(db: DatabaseSync, input: MigrationInput, planId: string): MigrationBatch {
  if (!token(planId)) fail();
  return transaction(db, () => {
    const prior = db.prepare("SELECT * FROM migration_batches WHERE batch_id=?").get(planId);
    if (prior) {
      if (!isDeepStrictEqual(input, JSON.parse(String(prior.input)))) fail("VERSION_CONFLICT");
      return summary(prior);
    }
    const current = plan(db, input);
    if (planId !== current.planId || current.rows.some(row => row.status === "conflict")) fail("VERSION_CONFLICT");
    const owners = db.prepare("SELECT batch_id FROM migration_keys WHERE work_id=?");
    if (current.rows.every(row => row.status === "duplicate")) {
      const ids = new Set(current.rows.map(row => String(owners.get(row.id)?.batch_id)));
      if (ids.size === 1) {
        const original = lookup(db, [...ids][0]);
        if (isDeepStrictEqual(input, JSON.parse(String(original.input)))) return summary(original);
      }
    }
    const createdAt = new Date().toISOString();
    db.prepare("INSERT INTO migration_batches VALUES (?, ?, ?, 0, ?, ?)")
      .run(planId, input.source, createdAt, JSON.stringify(input), JSON.stringify(current.rows));
    const insert = db.prepare("INSERT INTO revisions VALUES (?, 1, ?, ?)");
    const claim = db.prepare("INSERT INTO migration_keys VALUES (?, ?, ?)");
    current.rows.forEach(({ id, status }, i) => {
      if (status === "duplicate") return;
      const record = input.records[i];
      claim.run(id, planId, checksum(record));
      if (record.body !== null) {
        const body = { ...record.body, id };
        insert.run(id, "import:" + planId + ":" + id, pack(db, id, 1, JSON.stringify(body)));
        indexSnapshot(db, { id, version: 1, body }, createdAt);
      }
    });
    return { batchId: planId, source: input.source, rolledBack: false, createdAt, rows: current.rows };
  });
}

export function rollback(db: DatabaseSync, batchId: string): MigrationBatch {
  return transaction(db, () => {
    const batch = summary(lookup(db, batchId));
    if (batch.rolledBack) return batch;
    const last = db.prepare("SELECT version, operation_id FROM revisions WHERE id=? ORDER BY version DESC LIMIT 1");
    const remove = db.prepare("DELETE FROM revisions WHERE id=? AND version=1");
    const marked = db.prepare("SELECT 1 FROM work_metadata WHERE id=? AND (favorite=1 OR tags<>'[]')");
    const foldered = Number(db.prepare("PRAGMA user_version").get()?.user_version) >= 11
      ? db.prepare("SELECT 1 FROM work_folder_members WHERE id=?") : null;
    const published = Number(db.prepare("PRAGMA user_version").get()?.user_version) >= 6
      ? db.prepare("SELECT 1 FROM work_publications WHERE id=?") : null;
    const retire = db.prepare("INSERT INTO migration_retired VALUES (?, ?, ?)");
    for (const row of batch.rows) {
      // A new import must never reuse the id/version pair seen by a stale client.
      if (row.status !== "duplicate") retire.run(row.id, identity(batch.source, row.key), batchId);
      if (row.status !== "new") continue;
      const head = last.get(row.id);
      if (foldered?.get(row.id) || published?.get(row.id) || marked.get(row.id) || head?.version !== 1 || head.operation_id !== "import:" + batchId + ":" + row.id) fail("VERSION_CONFLICT");
      db.prepare("DELETE FROM work_catalog WHERE id=?").run(row.id);
      remove.run(row.id);
    }
    pruneUnreferenced(db);
    db.prepare("DELETE FROM migration_keys WHERE batch_id=?").run(batchId);
    db.prepare("UPDATE migration_batches SET rolled_back=1 WHERE batch_id=?").run(batchId);
    return { ...batch, rolledBack: true };
  });
}

export function verifyMigrations(db: DatabaseSync) {
  const key = db.prepare("SELECT batch_id, checksum FROM migration_keys WHERE work_id=?");
  const first = db.prepare("SELECT operation_id, body FROM revisions WHERE id=? AND version=1");
  const retired = db.prepare("SELECT batch_id, logical_id FROM migration_retired WHERE work_id=?");
  const generations = new Map<string, number>();
  let count = 0, retiredCount = 0;
  for (const batch of batches(db).reverse()) {
    const input = raw(db, batch.batchId);
    validate(input);
    if (batch.source !== input.source || batch.rows.length !== input.records.length) fail();
    input.records.forEach((record, i) => {
      const row = batch.rows[i];
      if (row.key !== record.key) fail();
      if (row.status === "duplicate") return;
      if (row.status !== (record.body === null ? "damaged" : "new")) fail();
      const logical = identity(input.source, record.key);
      const generation = generations.get(logical) ?? 0;
      if (row.id !== identity(input.source, record.key, generation)) fail();
      if (batch.rolledBack) {
        const prior = retired.get(row.id);
        if (prior?.batch_id !== batch.batchId || prior.logical_id !== logical || first.get(row.id)) fail();
        generations.set(logical, generation + 1);
        retiredCount++;
        return;
      }
      count++;
      const owner = key.get(row.id);
      if (owner?.batch_id !== batch.batchId || (owner.checksum !== checksum(record) && owner.checksum !== digest(record))) fail();
      if (record.body !== null) {
        const rev = first.get(row.id);
        if (rev?.operation_id !== "import:" + batch.batchId + ":" + row.id ||
            !isDeepStrictEqual(JSON.parse(unpack(db, row.id, 1, String(rev.body))), { ...record.body, id: row.id })) fail();
      }
    });
  }
  if (db.prepare("SELECT count(*) AS n FROM migration_retired").get()?.n !== retiredCount) fail();
  if (db.prepare("SELECT count(*) AS n FROM migration_keys").get()?.n !== count) fail();
}
