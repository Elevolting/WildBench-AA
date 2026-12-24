import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { WorkStore, restore, recoverIndex, type DatabaseSync } from "../src/backend/work-library/store";

const sqlite = process.getBuiltinModule("node:sqlite") as { DatabaseSync: new (path: string) => DatabaseSync };
const seed = { id: "sample", baseVersion: 0, operationId: "init", body: {
  id: "sample", dataset: { title: "A", models: [{ score: 65 }] }, updatedAt: "2026-12-01T00:00:00.000Z",
} };
const update = { ...seed, baseVersion: 1, operationId: "change",
  body: { ...seed.body, dataset: { title: "B", models: [{ score: 74.375 }] } } };

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "work-directory-"));
  const live = join(root, "工作库");
  const db = new WorkStore(live);
  db.save(seed);
  db.close();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return { root, live, file: join(live, "workspace.sqlite") };
}

test("directory: metadata only, precise counts, history replay, recent, trash and stale edit rejection", t => {
  const { root, live } = fixture(t);
  const db = new WorkStore(live, { create: false });
  try {
    for (const [kind, doc] of [
      ["matrix", { spec: { title: "矩阵", rows: [{}, {}] } }],
      ["chart", { title: "图表", rows: [{}, {}, {}] }],
      ["asset", { name: "素材", logo: null }],
    ] as const) {
      db.save({ id: kind, baseVersion: 0, operationId: kind, body: { id: kind, kind, document: JSON.stringify(doc) } });
    }
    const directory = db.directory();
    assert.deepEqual(directory.map(x => [x.kind, x.title, x.count]), [
      ["asset", "素材", 1], ["chart", "图表", 3], ["matrix", "矩阵", 2], ["ranking", "A", 1],
    ]);
    assert.ok(directory.every(row => !("body" in row) && !("document" in row)));
    db.recent(seed.id);
    assert.ok(db.directory().find(x => x.id === seed.id)?.lastOpened);
    db.save(update);
    const restored = db.recover(seed.id, 2, 1, "recover");
    assert.deepEqual(restored.snapshot.body, seed.body);
    assert.equal(db.recover(seed.id, 2, 1, "recover").replayed, true);
    assert.equal(db.trash(seed.id, 3, true).version, 4);
    assert.equal(db.trash(seed.id, 3, true).version, 4);
    assert.throws(() => db.save({ ...update, baseVersion: 4, operationId: "late" }), { code: "VERSION_CONFLICT" });
    assert.equal(db.directory().find(x => x.id === seed.id)?.trashed, true);
    assert.equal(db.trash(seed.id, 4, false).version, 5);
    assert.deepEqual(db.history(seed.id).map(row => row.version), [5, 4, 3, 2, 1]);
    const path = db.backup(join(root, "外部备份"));
    restore(path, join(root, "恢复库"));
    const copy = new WorkStore(join(root, "恢复库"), { create: false });
    try {
      assert.deepEqual(copy.history(seed.id), db.history(seed.id));
      assert.deepEqual(copy.directory(), db.directory());
    } finally { copy.close(); }
  } finally { db.close(); }
});

test("recovery: missing storage and truncated backup never create a replacement or change the original", t => {
  const { root, live } = fixture(t);
  const missing = join(root, "missing");
  assert.throws(() => new WorkStore(missing, { create: false }), { code: "MISSING_LIBRARY" });
  assert.ok(!existsSync(missing));
  const db = new WorkStore(live);
  try {
    const backup = db.backup();
    truncateSync(backup, 256);
    assert.throws(() => restore(backup, missing));
    assert.ok(!existsSync(missing));
    assert.deepEqual(db.get(seed.id)?.body, seed.body);
  } finally { db.close(); }
});

test("recovery: real read-only directory refuses a write and allows a later retry", {
  skip: process.platform === "win32" || process.getuid?.() === 0,
}, t => {
  const { live } = fixture(t);
  const db = new WorkStore(live);
  try {
    chmodSync(live, 0o500);
    try { assert.throws(() => db.save(update), /readonly|read-only|permission|unable to open/i); }
    finally { chmodSync(live, 0o700); }
    assert.equal(db.get(seed.id)?.version, 1);
  } finally { db.close(); }
  const retry = new WorkStore(live);
  try { assert.equal(retry.save(update).snapshot.version, 2); } finally { retry.close(); }
});

test("recovery: SQLite page quota raises SQLITE_FULL without a partial revision or receipt", t => {
  const { live } = fixture(t);
  const db = new WorkStore(live);
  try {
    // Limit this connection only; never fill the computer's disk.
    const connection = (db as unknown as { db: DatabaseSync }).db;
    const pages = Number(connection.prepare("PRAGMA page_count").get()?.page_count);
    connection.exec("PRAGMA max_page_count=" + pages);
    const large = { ...update, body: { ...update.body, synthetic: "x".repeat(1024 * 1024) } };
    assert.throws(() => db.save(large), { errcode: 13 });
    assert.equal(db.get(seed.id)?.version, 1);
    assert.equal(db.directory()[0].title, "A");
    connection.exec("PRAGMA max_page_count=" + (pages + 1000));
    assert.equal(db.save(large).replayed, false);
    assert.equal(db.save(large).replayed, true);
    assert.equal(db.history(seed.id).length, 2);
  } finally { db.close(); }
});

for (const stage of ["write", "upgrade"] as const) {
  test("recovery: hard process exit before " + stage + " COMMIT, then restart and retry", t => {
    const { live, file } = fixture(t);
    if (stage === "upgrade") {
      const old = new sqlite.DatabaseSync(file);
      old.exec("DROP TABLE work_metadata; DROP TABLE work_image_refs; DROP TABLE work_images; DROP TABLE work_catalog; PRAGMA user_version=2");
      old.close();
    }
    const child = spawnSync(process.execPath, ["-e", `
      const { WorkStore } = require(process.argv[1]);
      const { DatabaseSync } = require("node:sqlite");
      const exec = DatabaseSync.prototype.exec;
      DatabaseSync.prototype.exec = function (sql) {
        if (sql === "COMMIT" && this.isTransaction) process.exit(79);
        return exec.call(this, sql);
      };
      const store = new WorkStore(process.argv[2], { create: false });
      store.save(JSON.parse(process.argv[3]));
    `, require.resolve("../src/backend/work-library/store"), live, JSON.stringify(update)], { encoding: "utf8" });
    assert.equal(child.status, 79, child.stderr);
    const check = new sqlite.DatabaseSync(file);
    try {
      assert.equal(check.prepare("PRAGMA user_version").get()?.user_version, stage === "upgrade" ? 2 : 5);
      assert.equal(check.prepare("PRAGMA integrity_check").get()?.integrity_check, "ok");
    } finally { check.close(); }
    const db = new WorkStore(live, { create: false });
    try {
      assert.equal(db.directory()[0].version, 1);
      assert.deepEqual(db.get(seed.id)?.body, seed.body);
      assert.equal(db.save(update).replayed, false);
      assert.equal(db.save(update).replayed, true);
      assert.equal(db.directory()[0].version, 2);
    } finally { db.close(); }
  });
}

test("recovery: never initialize a new library over residual identity, journal or independent data", t => {
  const { root } = fixture(t);
  for (const file of ["workspace-id", "workspace-profile", "workspace.sqlite-journal", "staging.sqlite", "other.txt"]) {
    const unsafe = join(root, "missing-" + file);
    mkdirSync(unsafe);
    const previous = join(unsafe, file);
    writeFileSync(previous, "preserve");
    for (const create of [false, true, undefined]) {
      assert.throws(() => new WorkStore(unsafe, { create }), { code: "MISSING_LIBRARY" });
    }
    assert.deepEqual(readdirSync(unsafe), [file]);
    assert.equal(readFileSync(previous, "utf8"), "preserve");
  }
});

test("recovery: missing and stale catalog entries block open, isolated index recovery preserves history and trash", t => {
  const { root, live, file } = fixture(t);
  const repaired = join(root, "新目录");
  const original = new WorkStore(live);
  original.save(update);
  original.recent(seed.id);
  const recent = original.directory()[0].lastOpened;
  const other = { id: "other", body: { ...seed.body, id: "other" }, operationId: "other1", baseVersion: 0 };
  original.save(other);
  original.trash("other", 1, true);
  original.save({ ...other, id: "intact", body: { ...other.body, id: "intact" }, operationId: "untouched" });
  original.recent("intact");
  const intact = original.directory().find(row => row.id === "intact");
  const history = original.history(seed.id);
  const old = original.history("other");
  original.close();
  assert.throws(() => recoverIndex(live, repaired), /NO_INDEX_GAPS/);
  assert.ok(!existsSync(repaired));
  const sql = new sqlite.DatabaseSync(file);
  sql.exec("UPDATE work_catalog SET version=1, title='stale' WHERE id='sample'; DELETE FROM work_catalog WHERE id='other'");
  sql.close();
  const bytes = readFileSync(file);
  assert.throws(() => new WorkStore(live, { create: false }), /recover-index/);
  assert.throws(() => recoverIndex(live, live));
  assert.deepEqual(recoverIndex(live, repaired), [
    { id: "other", version: 2, missing: true }, { id: seed.id, version: 2, missing: false },
  ]);
  assert.throws(() => recoverIndex(live, repaired));
  assert.deepEqual(readFileSync(file), bytes);
  const checked = new WorkStore(repaired, { create: false });
  try {
    assert.deepEqual(checked.history(seed.id), history);
    assert.deepEqual(checked.history("other"), old);
    const byId = Object.fromEntries(checked.directory().map(r => [r.id, r]));
    assert.deepEqual(byId.intact, intact);
    assert.equal(byId.other.trashed, true);
    assert.equal(byId.other.lastOpened, null);
    assert.equal(byId.sample.lastOpened, recent);
    assert.equal(byId.sample.title, "B");
    assert.equal(checked.save(update).replayed, true);
    assert.equal(checked.trash("other", 2, false).version, 3);
    assert.ok(checked.backup());
  } finally { checked.close(); }
});

test("recovery: missing history, orphaned heads, invalid assets and ambiguous trash never publish an index copy", t => {
  for (const fault of ["history", "orphan", "asset", "trash"]) {
    const { root, live, file } = fixture(t);
    const target = join(root, "refused");
    const db = new WorkStore(live);
    db.save({ ...update, body: { ...update.body, logo: "data:image/png;base64,YWJj" } });
    db.close();
    const sql = new sqlite.DatabaseSync(file);
    sql.exec("PRAGMA foreign_keys=OFF");
    if (fault === "history") sql.exec("DELETE FROM revisions WHERE version=1");
    if (fault === "orphan") sql.exec("DELETE FROM revisions WHERE version=2");
    if (fault === "asset") sql.exec("DELETE FROM work_catalog; UPDATE work_images SET data='ZGVm'");
    if (fault === "trash") sql.exec("UPDATE work_catalog SET version=1,trashed=1");
    sql.close();
    const bytes = readFileSync(file);
    assert.throws(() => new WorkStore(live, { create: false }), /INVALID/);
    assert.throws(() => recoverIndex(live, target), /INVALID/);
    assert.ok(!existsSync(target));
    assert.deepEqual(readFileSync(file), bytes);
  }
});

test("recovery: offline rebuild requires a separate clean target and never consumes a pending journal", t => {
  const { root, live, file } = fixture(t);
  const sql = new sqlite.DatabaseSync(file);
  sql.exec("DELETE FROM work_catalog");
  sql.close();
  assert.throws(() => recoverIndex(live, join(live, "child")), /INVALID/);
  for (const suffix of ["-journal", "-wal", "-shm"]) {
    const orphan = file + suffix;
    writeFileSync(orphan, "pending");
    const target = join(root, "recovered");
    assert.throws(() => recoverIndex(live, target), /PENDING_JOURNAL/);
    assert.equal(readFileSync(orphan, "utf8"), "pending");
    assert.ok(!existsSync(target));
    rmSync(orphan);
  }
});

test("recovery: refuse invented trash receipts and unpaired edits; a restored work may be edited again", t => {
  for (const fault of ["forged", "unpaired", "valid"]) {
    const { root, live, file } = fixture(t);
    const db = new WorkStore(live);
    db.trash(seed.id, 1, true);
    db.trash(seed.id, 2, false);
    db.save({ ...update, baseVersion: 3 });
    db.close();
    const sql = new sqlite.DatabaseSync(file);
    sql.exec("DELETE FROM work_catalog");
    if (fault === "forged") sql.exec("UPDATE revisions SET operation_id='trash:other:1:1' WHERE version=2");
    if (fault === "unpaired") sql.exec("UPDATE revisions SET operation_id='custom' WHERE version=3");
    sql.close();
    const target = join(root, "recovered");
    if (fault !== "valid") {
      assert.throws(() => recoverIndex(live, target), /INVALID/);
      assert.ok(!existsSync(target));
      continue;
    }
    assert.deepEqual(recoverIndex(live, target), [{ id: seed.id, version: 4, missing: true }]);
    const next = new WorkStore(target, { create: false });
    try {
      assert.equal(next.directory()[0].trashed, false);
      assert.deepEqual(next.get(seed.id)?.body, update.body);
    } finally { next.close(); }
  }
});
