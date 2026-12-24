import assert from "node:assert/strict";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { restore, WorkStore, type DatabaseSync } from "../src/backend/work-library/store";
import type { MigrationInput } from "../src/backend/work-library/migration";

function isolated(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "wild-migration-"));
  const stores = new Set<WorkStore>();
  t.after(() => {
    for (const db of stores) db.close();
    rmSync(root, { recursive: true, force: true });
  });
  const open = (dir = "live") => {
    const db = new WorkStore(join(root, dir));
    stores.add(db);
    return db;
  };
  return { root, open };
}

const legacy: MigrationInput = { source: "synthetic-Chromium/3000", records: [
  { key: "old-board", raw: "synthetic-board", body: { rows: [{ score: 99, measurement: 65, hidden: true }] } },
  { key: "old-matrix", raw: "synthetic-matrix", body: { kind: "matrix", cells: [74.375, null, null, null] } },
  { key: "bad", raw: "\uFEFF{坏\0\r\n\ud800", body: null, reason: "invalid JSON" },
] };
const conflict = { code: "VERSION_CONFLICT" };

test("migration: preview is read-only; source identity, raw damaged text, receipts and dedup survive backup", t => {
  const { root, open } = isolated(t);
  const db = open();
  const plan = db.preview(legacy);
  assert.deepEqual(plan.rows.map(r => r.status), ["new", "new", "damaged"]);
  assert.deepEqual(db.list(), []);
  assert.deepEqual(db.batches(), []);
  const batch = db.migrate(legacy, plan.planId);
  assert.deepEqual(db.migrate(legacy, plan.planId), batch);
  const duplicate = db.preview(legacy);
  assert.deepEqual(duplicate.rows.map(r => r.status), ["duplicate", "duplicate", "duplicate"]);
  assert.deepEqual(db.migrate(legacy, duplicate.planId), batch);
  assert.equal(db.batches().length, 1);
  assert.equal(db.list().length, 2);
  assert.deepEqual(db.get(plan.rows[1].id)?.body.cells, [74.375, null, null, null]);
  assert.deepEqual(db.get(plan.rows[0].id)?.body.rows, [{ score: 99, measurement: 65, hidden: true }]);
  const alternate = { ...legacy, source: "synthetic-Firefox/31111" };
  const other = db.preview(alternate);
  assert.notEqual(other.rows[0].id, plan.rows[0].id);
  db.migrate(alternate, other.planId);
  restore(db.backup(), join(root, "copy"));
  const copy = open("copy");
  assert.deepEqual(copy.raw(batch.batchId), legacy);
  assert.deepEqual(copy.batches(), db.batches());
  assert.deepEqual(copy.list(), db.list());
  assert.deepEqual(copy.migrate(legacy, plan.planId), batch);
  assert.equal(copy.list().length, 4);
});

test("migration: mismatched preview and changed source fail atomically; edits block the whole rollback", t => {
  const { open } = isolated(t);
  const db = open();
  const plan = db.preview(legacy);
  const changed = structuredClone(legacy);
  changed.records[0].raw += " changed";
  assert.throws(() => db.migrate(changed, plan.planId), conflict);
  assert.equal(db.list().length, 0);
  const batch = db.migrate(legacy, plan.planId);
  changed.records[0].body = { rows: [{ score: 88 }] };
  changed.records.push({ key: "added", raw: "raw", body: { kind: "chart" } });
  const mixed = db.preview(changed);
  assert.equal(mixed.rows[0].status, "conflict");
  assert.throws(() => db.migrate(changed, mixed.planId), conflict);
  assert.equal(db.get(mixed.rows[3].id), null);
  const id = batch.rows[1].id;
  db.save({ id, operationId: "edit", baseVersion: 1, body: { id, kind: "matrix", cells: [0] } });
  assert.throws(() => db.rollback(batch.batchId), conflict);
  assert.equal(db.list().length, 2);
  assert.equal(db.batches()[0].rolledBack, false);
  assert.equal(db.get(id)?.version, 2);
  assert.ok(db.backup());
});

test("migration: rollback only owns new rows, preserves raw and prevents ABA or stale retry after reimport", t => {
  const { root, open } = isolated(t);
  const db = open();
  const first = db.migrate(legacy, db.preview(legacy).planId);
  const extended: MigrationInput = { ...legacy, records: [
    ...legacy.records, { key: "new", raw: "fixture", body: { kind: "asset", data: "fake" } },
  ] };
  const next = db.migrate(extended, db.preview(extended).planId);
  db.rollback(next.batchId);
  assert.equal(db.list().length, 2);
  const undone = db.rollback(first.batchId);
  assert.deepEqual(db.rollback(first.batchId), undone);
  assert.deepEqual(db.migrate(legacy, first.batchId), undone);
  assert.deepEqual(db.raw(first.batchId), legacy);
  assert.deepEqual(db.list(), []);
  const again = db.migrate(legacy, db.preview(legacy).planId);
  const old = first.rows[0].id;
  assert.notEqual(old, again.rows[0].id);
  for (const baseVersion of [0, 1]) {
    assert.throws(() => db.save({ id: old, baseVersion, operationId: "late", body: { id: old } }), conflict);
  }
  assert.equal(db.get(again.rows[0].id)?.version, 1);
  restore(db.backup(), join(root, "restored"));
  const copy = open("restored");
  assert.deepEqual(copy.raw(first.batchId), legacy);
  assert.deepEqual(copy.list(), db.list());
  assert.deepEqual(copy.migrate(legacy, first.batchId), undone);
  assert.throws(() => copy.save({ id: old, baseVersion: 1, operationId: "late", body: { id: old } }), conflict);
});

test("migration: malformed keys, duplicate ownership, lossy values and unsupported kinds rejected", t => {
  const db = isolated(t).open();
  const record = legacy.records[0];
  for (const records of [[], [record, record], [{ ...record, key: "" }], [{ ...record, body: { id: "client-id" } }],
    [{ ...record, body: { kind: "invalid" } }], [{ ...record, body: { invalid: NaN } }]]) {
    assert.throws(() => db.preview({ ...legacy, records }), { code: "INVALID" });
  }
  assert.deepEqual(db.batches(), []);
});

test("migration: original schema v1 backup restores into a new upgraded library without changing old bytes", t => {
  const { root, open } = isolated(t);
  const file = join(root, "v1.sqlite");
  const sqlite = process.getBuiltinModule("node:sqlite") as { DatabaseSync: new (path: string) => DatabaseSync };
  const old = new sqlite.DatabaseSync(file);
  old.exec(`CREATE TABLE revisions (
  id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version > 0),
  operation_id TEXT NOT NULL UNIQUE,
  body TEXT NOT NULL CHECK (json_valid(body)),
  PRIMARY KEY (id, version)
) STRICT;
PRAGMA application_id=0x57424141; PRAGMA user_version=1;`);
  old.prepare("INSERT INTO revisions VALUES (?, 1, ?, ?)").run("v1", "old-op", '{"id":"v1","score":65}');
  old.close();
  const before = readFileSync(file);
  restore(file, join(root, "upgrade"));
  const upgraded = open("upgrade");
  assert.deepEqual(upgraded.get("v1"), { id: "v1", version: 1, body: { id: "v1", score: 65 } });
  assert.equal(upgraded.save({ id: "v1", operationId: "old-op", baseVersion: 0, body: { id: "v1", score: 65 } }).replayed, true);
  upgraded.migrate(legacy, upgraded.preview(legacy).planId);
  assert.equal(upgraded.list().length, 3);
  assert.deepEqual(readFileSync(file), before);
});

test("migration: adding sibling B does not conflict with unchanged A in the shared browser envelope", t => {
  const { root, open } = isolated(t);
  const db = open();
  const a = { key: "boards:A", raw: '{"boards":["A"]}', body: { title: "A", score: 65 } };
  const first = { source: "sample-A:3000", records: [a] };
  const batch = db.migrate(first, db.preview(first).planId);
  const raw = '{"boards":["A","B"]}';
  const next = { source: first.source, records: [{ ...a, raw }, { key: "boards:B", raw, body: { title: "B" } }] };
  const plan = db.preview(next);
  assert.deepEqual(plan.rows.map(r => r.status), ["duplicate", "new"]);
  const added = db.migrate(next, plan.planId);
  assert.equal(db.list().length, 2);
  assert.equal(db.raw(batch.batchId).records[0].raw, a.raw);
  assert.equal(db.raw(added.batchId).records[0].raw, raw);
  restore(db.backup(), join(root, "copy"));
  const copy = open("copy");
  copy.rollback(added.batchId);
  assert.equal(copy.list().length, 1);
  assert.equal(copy.get(batch.rows[0].id)?.version, 1);
  const damaged = { source: "test", records: [{ key: "bad", raw: "{a", body: null }] };
  copy.migrate(damaged, copy.preview(damaged).planId);
  damaged.records[0].raw = "{b";
  assert.equal(copy.preview(damaged).rows[0].status, "conflict");
});
