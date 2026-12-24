import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { WorkStore, restore, recoverIndex, type DatabaseSync } from "../src/backend/work-library/store";

const sqlite = process.getBuiltinModule("node:sqlite") as { DatabaseSync: new (path: string) => DatabaseSync };

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "work-metadata-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return { root, dir: join(root, "library") };
}

function edit(id: string, baseVersion = 0) {
  return { id, baseVersion, operationId: id + "-" + baseVersion,
    body: { id, title: "同名", updatedAt: baseVersion ? "2000-01-01" : "2099-01-01", score: baseVersion || null } };
}

const change = { baseVersion: 1, metadataVersion: 0, favorite: true, tags: [" 物理 ", "cafe\u0301"] };

test("work metadata: separate content and label clocks, stable IDs and copy recovery", t => {
  const { root, dir } = fixture(t);
  const store = new WorkStore(dir);
  let backup: string;
  try {
    store.save(edit("A"));
    store.save(edit("B"));
    const marked = store.changeMetadata("A", false, change);
    assert.ok(marked);
    assert.deepEqual(marked.tags, ["物理", "café"]);
    assert.equal(marked.version, 1);
    assert.equal(marked.metadataVersion, 1);
    assert.equal(store.workMetadata("B", false)?.favorite, false);
    assert.equal(store.workMetadata("A", true), null);
    assert.throws(() => store.changeMetadata("A", false, change), { code: "VERSION_CONFLICT" });
    assert.throws(() => store.changeMetadata("A", false, { ...change, metadataVersion: 1,
      tags: ["é", "e\u0301"] }), { code: "INVALID" });
    assert.deepEqual(store.changeMetadata("A", false, { ...change, metadataVersion: 1 }), marked);
    store.recent("A");
    assert.deepEqual(store.recentEdits(false).map(r => r.id), ["B", "A"]);
    store.save(edit("A", 1));
    assert.equal(store.save(edit("B")).replayed, true);
    assert.deepEqual(store.recentEdits(false).map(r => r.id), ["A", "B"]);
    assert.throws(() => store.changeMetadata("A", false, { ...change, metadataVersion: 1 }), { code: "VERSION_CONFLICT" });
    assert.equal(store.history("A").length, 2);
    backup = store.backup();
  } finally { store.close(); }
  const db = new sqlite.DatabaseSync(join(dir, "workspace.sqlite"));
  try { db.exec("DELETE FROM work_catalog WHERE id='A'"); } finally { db.close(); }
  recoverIndex(dir, join(root, "repaired"));
  restore(backup, join(root, "restored"));
  for (const name of ["repaired", "restored"]) {
    const copy = new WorkStore(join(root, name), { create: false });
    try {
      assert.deepEqual(copy.recentEdits(false).map(r => [r.id, r.editOrder, r.favorite, r.tags]),
        [["A", 3, true, ["物理", "café"]], ["B", 2, false, []]]);
    } finally { copy.close(); }
  }
});

test("work metadata: v4 timestamps remain unknown, trash does not bump edit order", t => {
  const { dir } = fixture(t);
  const seed = new WorkStore(dir);
  try { seed.save(edit("A")); } finally { seed.close(); }
  const db = new sqlite.DatabaseSync(join(dir, "workspace.sqlite"));
  try { db.exec("DROP TABLE work_metadata; PRAGMA user_version=4"); } finally { db.close(); }
  const store = new WorkStore(dir, { create: false });
  try {
    assert.equal(store.workMetadata("A", false)?.lastEditedAt, null);
    store.changeMetadata("A", false, change);
    store.trash("A", 1, true);
    assert.equal(store.workMetadata("A", false), null);
    assert.equal(store.changeMetadata("A", false, change), null);
    store.trash("A", 2, false);
    const current = store.workMetadata("A", false);
    assert.equal(current?.editOrder, null);
    assert.equal(current?.favorite, true);
    assert.equal(current?.version, 3);
    assert.equal(current?.metadataVersion, 1);
  } finally { store.close(); }
});
