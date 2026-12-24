import assert from "node:assert/strict";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { WorkStore, restore, type DatabaseSync } from "../src/backend/work-library/store";

const sqlite = process.getBuiltinModule("node:sqlite") as { DatabaseSync: new (path: string) => DatabaseSync };
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "wild-images-"));
  const dir = join(root, "library");
  const store = new WorkStore(dir);
  t.after(() => { store.close(); rmSync(root, { recursive: true, force: true }); });
  return { root, dir, store };
}
function image(fill = 0) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><!--' +
    "x".repeat(fill) + '--><rect width="1" height="1" fill="#45664D"/></svg>';
  return "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
}
function create(id: string, logo: string) {
  return { id, baseVersion: 0, operationId: "create-" + id, body: { id, artwork: { logos: [logo, logo], entries: [] } } };
}

test("images: shared SVG bytes deduplicate across ranking, serialized asset, nested matrix, history and trash", t => {
  const { root, store } = fixture(t);
  const logo = image();
  const first = create("original", logo);
  store.save(first);
  store.save(create("copy", logo));
  for (const kind of ["asset", "matrix"]) {
    const document = JSON.stringify(kind === "asset" ? { name: "test", logo } : { artwork: { logos: [logo] } }, null, 2);
    const body = { id: kind, kind, document };
    store.save({ id: kind, operationId: kind, baseVersion: 0, body });
    assert.deepEqual(store.get(kind)?.body, body);
  }
  store.trash("original", 1, true);
  assert.equal(store.assetStats().uniqueImages, 1);
  assert.equal(store.assetStats().references, 5);
  assert.deepEqual(store.get("copy")?.body, create("copy", logo).body);
  assert.deepEqual(store.history("original").map(s => s.body), [first.body, first.body]);
  assert.equal(store.save(first).replayed, true);
  const backup = store.backup(join(root, "external"));
  const copy = join(root, "copy");
  restore(backup, copy);
  const restored = new WorkStore(copy, { create: false });
  try {
    assert.deepEqual(restored.list(), store.list());
    assert.deepEqual(restored.assetStats(), store.assetStats());
    assert.equal(restored.save(first).replayed, true);
  } finally { restored.close(); }
  const corrupted = new sqlite.DatabaseSync(backup);
  corrupted.exec("UPDATE work_images SET data='YWJj'");
  corrupted.close();
  assert.throws(() => restore(backup, join(root, "bad")), { code: "INVALID" });
});

test("images: migrated originals remain exact and rollback retains assets referenced by a separate copy", t => {
  const { store } = fixture(t);
  const logo = image();
  const raw = JSON.stringify({ logo }, null, 2);
  const legacy = { source: "fixture", records: [{ key: "a", raw, body: { kind: "asset", document: raw } }] };
  const batch = store.migrate(legacy, store.preview(legacy).planId);
  assert.deepEqual(store.raw(batch.batchId), legacy);
  assert.equal(store.assetStats().references, 1);
  assert.ok(store.backup());
  store.save(create("other", logo));
  store.rollback(batch.batchId);
  assert.equal(store.assetStats().references, 1);
  assert.deepEqual(store.get("other")?.body, create("other", logo).body);
  assert.ok(store.backup());
});

test("images: upgrade a schema-v3 embedded picture without changing JSON or the original receipt", t => {
  const { root } = fixture(t);
  const dir = join(root, "v3");
  const before = new WorkStore(dir);
  before.save(create("old", "plain"));
  before.close();
  const old = new sqlite.DatabaseSync(join(dir, "workspace.sqlite"));
  const input = create("old", image());
  old.exec("DROP TABLE work_metadata; DROP TABLE work_image_refs; DROP TABLE work_images; PRAGMA user_version=3");
  old.prepare("UPDATE revisions SET body=? WHERE id=?").run(JSON.stringify(input.body), input.id);
  old.close();
  const upgraded = new WorkStore(dir, { create: false });
  try {
    assert.equal(upgraded.assetStats().uniqueImages, 1);
    assert.deepEqual(upgraded.get(input.id)?.body, input.body);
    assert.equal(upgraded.save(input).replayed, true);
    assert.ok(upgraded.backup());
  } finally { upgraded.close(); }
});

test("images: >8 MiB synthetic editable JSON deduplicates and survives external backup plus restore", t => {
  const { root, store, dir } = fixture(t);
  const logo = image(6 * 1024 * 1024);
  const input = { id: "large", baseVersion: 0, operationId: "create-large", body: { id: "large", artwork: { logos: [logo] } } };
  const size = Buffer.byteLength(JSON.stringify(input.body));
  assert.ok(size > 8 * 1024 * 1024);
  store.save(input);
  const path = join(dir, "workspace.sqlite");
  const first = statSync(path).size;
  store.save({ ...input, baseVersion: 1, operationId: "edit-large", body: { ...input.body, score: 74.375 } });
  const second = statSync(path).size;
  assert.ok(second - first < 1024 * 1024);
  assert.equal(store.assetStats().references, 2);
  assert.equal(store.assetStats().uniqueImages, 1);
  const backup = store.backup(join(root, "external"));
  const target = join(root, "other");
  restore(backup, target);
  const copy = new WorkStore(target, { create: false });
  try {
    assert.deepEqual(copy.get("large")?.body, { ...input.body, score: 74.375 });
    assert.deepEqual(copy.history("large")[1].body, input.body);
    t.diagnostic(JSON.stringify({ fixtureJsonBytes: size, dbAfterFirst: first, dbAfterEdit: second,
      backupBytes: statSync(backup).size, ...copy.assetStats() }));
  } finally { copy.close(); }
});
