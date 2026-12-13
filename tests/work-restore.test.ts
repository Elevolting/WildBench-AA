import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { WorkStore, restore, recoverIndex, type DatabaseSync } from "../src/backend/work-library/store";

const sqlite = process.getBuiltinModule("node:sqlite") as { DatabaseSync: new (path: string) => DatabaseSync };
const body = { id: "demo", title: "保留", data: [0, null, 74.375] };

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "wa-restore-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = new WorkStore(join(root, "原稿"));
  try {
    store.save({ id: body.id, body, operationId: "first", baseVersion: 0 });
    const original = store.backup(join(root, "备份"));
    return { root, original, target: join(root, "新目录"), bytes: readFileSync(original) };
  } finally { store.close(); }
}

test("restore: reject partial and missing SQLite pages, then reuse the unpolluted target", t => {
  const { root, original, target, bytes } = fixture(t);
  const broken = join(root, "broken.sqlite");
  const step = bytes.readUInt16BE(16) === 1 ? 65536 : bytes.readUInt16BE(16);
  for (const length of [0, 256, bytes.length - 1, bytes.length - step]) {
    writeFileSync(broken, bytes.subarray(0, length));
    assert.throws(() => restore(broken, target), /BACKUP_INCOMPLETE/);
    assert.equal(existsSync(target), false);
    assert.deepEqual(readFileSync(broken), bytes.subarray(0, length));
  }
  restore(original, target);
  const check = new WorkStore(target, { create: false });
  try { assert.deepEqual(check.get(body.id)?.body, body); } finally { check.close(); }
  assert.deepEqual(readFileSync(original), bytes);
});

test("restore: reject an impossible page size, invalid magic, extra pages and pre-existing drafts", t => {
  const { root, original, target, bytes } = fixture(t);
  const broken = join(root, "broken.sqlite");
  const wrongSize = Buffer.from(bytes);
  wrongSize.writeUInt16BE(513, 16);
  for (const data of [wrongSize, Buffer.alloc(bytes.length), Buffer.concat([bytes, Buffer.alloc(bytes.length)])]) {
    writeFileSync(broken, data);
    assert.throws(() => restore(broken, target), { code: "INVALID" });
    assert.equal(existsSync(target), false);
  }
  const other = new WorkStore(target);
  other.save({ id: "new", operationId: "new-1", baseVersion: 0, body: { id: "new", score: 0 } });
  other.close();
  writeFileSync(join(target, "sentinel"), "保留");
  const before = readFileSync(join(target, "workspace.sqlite"));
  assert.throws(() => restore(original, target), /RESTORE_TARGET_EXISTS/);
  assert.deepEqual(readFileSync(join(target, "workspace.sqlite")), before);
  assert.equal(readFileSync(join(target, "sentinel"), "utf8"), "保留");
});

test("restore: never consume or create journal sidecars next to the input", t => {
  const { root, original, target, bytes } = fixture(t);
  for (const suffix of ["-wal", "-shm", "-journal"]) {
    const copy = join(root, "source" + suffix + ".sqlite");
    writeFileSync(copy, bytes);
    writeFileSync(copy + suffix, "preserve");
    assert.throws(() => restore(copy, target), /PENDING_JOURNAL/);
    assert.deepEqual(readFileSync(copy), bytes);
    assert.equal(readFileSync(copy + suffix, "utf8"), "preserve");
    assert.equal(existsSync(target), false);
  }
  const db = new sqlite.DatabaseSync(original);
  db.exec("PRAGMA journal_mode=WAL");
  db.close();
  const walBytes = readFileSync(original);
  const list = () => readdirSync(join(root, "备份")).sort();
  const before = list();
  assert.throws(() => restore(original, target), /BACKUP_WAL_MODE/);
  assert.deepEqual(list(), before);
  assert.deepEqual(readFileSync(original), walBytes);
  assert.equal(existsSync(target), false);
});

test("restore: accept complete 512-byte and 64-KiB SQLite pages, with 1 denoting 65536", t => {
  const { root, original } = fixture(t);
  for (const size of [512, 65536]) {
    const db = new sqlite.DatabaseSync(original);
    db.exec("PRAGMA page_size=" + size + "; VACUUM");
    db.close();
    const before = readFileSync(original);
    assert.equal(before.readUInt16BE(16), size === 65536 ? 1 : size);
    const path = join(root, "restored-" + size);
    restore(original, path);
    assert.deepEqual(readFileSync(original), before);
    const checked = new WorkStore(path, { create: false });
    try { assert.deepEqual(checked.get(body.id)?.body, body); } finally { checked.close(); }
  }
});


test("restore: index repair must not bypass the same truncated-page check", t => {
  const { root, target } = fixture(t);
  const source = join(root, "原稿");
  const file = join(source, "workspace.sqlite");
  const db = new sqlite.DatabaseSync(file);
  db.exec("DELETE FROM work_catalog");
  db.close();
  const clipped = readFileSync(file).subarray(0, -1);
  writeFileSync(file, clipped);
  assert.throws(() => recoverIndex(source, target), /BACKUP_INCOMPLETE/);
  assert.deepEqual(readFileSync(file), clipped);
  assert.equal(existsSync(target), false);
});
