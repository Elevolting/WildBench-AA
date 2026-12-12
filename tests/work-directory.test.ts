import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, rmSync, truncateSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { WorkStore, restore, type DatabaseSync } from "../src/backend/work-library/store";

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
      old.exec("DROP TABLE work_image_refs; DROP TABLE work_images; DROP TABLE work_catalog; PRAGMA user_version=2");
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
      assert.equal(check.prepare("PRAGMA user_version").get()?.user_version, stage === "upgrade" ? 2 : 4);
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
