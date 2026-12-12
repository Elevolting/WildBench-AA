import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { Worker } from "node:worker_threads";
import { test, type TestContext } from "node:test";
import { WorkStore, restore } from "../src/backend/work-library/store";

function root(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "wildbench-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const id = "isolated-榜单";
const first = {
  id, operationId: "op-1", baseVersion: 0,
  body: { id, models: [{ score: 65, cost: 0, icon: "demo.svg" }, { score: null, hidden: true }] },
};
const second = {
  id, operationId: "op-2", baseVersion: 1,
  body: { id, models: [{ score: 74.375, cost: 7.25, icon: "demo.svg" }, { score: null, hidden: true }] },
};

test("work store: concurrent handles compare versions, replay historical operations, never overwrite", t => {
  const dir = root(t);
  const a = new WorkStore(dir), b = new WorkStore(dir);
  t.after(() => { a.close(); b.close(); });
  assert.equal(a.get(id), null);
  const created = a.save(first);
  assert.equal(created.replayed, false);
  assert.deepEqual(b.get(id), created.snapshot);
  const current = b.save(second);
  assert.throws(() => a.save({ ...second, operationId: "op-3" }), { code: "VERSION_CONFLICT" });
  assert.throws(() => a.save({ ...first, body: second.body }), { code: "OPERATION_CONFLICT" });
  assert.throws(() => b.save({ ...first, baseVersion: 2 }), { code: "OPERATION_CONFLICT" });
  assert.deepEqual(a.save({ ...first, body: { models: first.body.models, id } }),
    { snapshot: created.snapshot, replayed: true });
  assert.deepEqual(a.list(), [current.snapshot]);
  assert.equal(a.save({ ...second, baseVersion: 2, operationId: "op-3" }).snapshot.version, 3);
});

test("work store: independent Node process restart, backup snapshot, restored receipts and full JSON", t => {
  const dir = root(t);
  const live = join(dir, "live"), recovered = join(dir, "restored");
  const child = spawnSync(process.execPath, ["-e", `
    const { WorkStore } = require(process.argv[1]);
    const db = new WorkStore(process.argv[2]);
    db.save(JSON.parse(process.argv[3]));
    db.save(JSON.parse(process.argv[4]));
    db.close();
  `, require.resolve("../src/backend/work-library/store"), live, JSON.stringify(first), JSON.stringify(second)],
  { encoding: "utf-8" });
  assert.equal(child.status, 0, child.stderr);
  const db = new WorkStore(live);
  t.after(() => db.close());
  const expected = { id, version: 2, body: second.body };
  assert.deepEqual(db.get(id), expected);
  const backup = db.backup();
  assert.ok(isAbsolute(backup));
  assert.notEqual(backup, db.backup());
  db.save({ ...first, baseVersion: 2, operationId: "op-3" });
  restore(backup, recovered);
  const restored = new WorkStore(recovered);
  t.after(() => restored.close());
  assert.deepEqual(restored.list(), [expected]);
  assert.deepEqual(restored.save(second), { snapshot: expected, replayed: true });
  assert.throws(() => restore(backup, live), { code: "INVALID" });
  assert.throws(() => restore(backup, recovered), { code: "INVALID" });
  assert.equal(db.get(id)?.version, 3);
});

test("work store: reject ambiguous identities, lossy JSON, relative directories and unrelated files", t => {
  const dir = root(t);
  assert.throws(() => new WorkStore("relative"), { code: "INVALID" });
  const db = new WorkStore(join(dir, "live"));
  t.after(() => db.close());
  for (const invalid of [{ id: "other" }, { operationId: " " }, { baseVersion: -1 },
    { baseVersion: 0.1 }, { body: { id, score: NaN } }, { body: { id, missing: undefined } }]) {
    assert.throws(() => db.save({ ...first, ...invalid }), { code: "INVALID" });
  }
  assert.deepEqual(db.list(), []);
  const foreign = join(dir, "workspace.sqlite");
  writeFileSync(foreign, "not a workspace");
  assert.throws(() => new WorkStore(dir));
  assert.throws(() => restore(foreign, join(dir, "bad")));
  assert.equal(readFileSync(foreign, "utf8"), "not a workspace");
});

test("work store: eight synchronized connections produce exactly one winner per base version", async t => {
  const dir = root(t);
  const db = new WorkStore(dir);
  t.after(() => db.close());
  db.save(first);
  const gate = new Int32Array(new SharedArrayBuffer(8));
  const workers = Array.from({ length: 8 }, (_, index) => new Promise<string>((resolve, reject) => {
    const worker = new Worker(`
      const { workerData, parentPort } = require("node:worker_threads");
      const { path, dir, gate, change } = workerData;
      const { WorkStore } = require(path);
      const store = new WorkStore(dir);
      if (Atomics.add(gate, 0, 1) === 7) {
        Atomics.store(gate, 1, 1);
        Atomics.notify(gate, 1);
      } else if (Atomics.wait(gate, 1, 0, 10000) === "timed-out") throw new Error("gate timeout");
      let result;
      try { result = store.save(change).snapshot.version === 2 ? "ok" : "wrong version"; }
      catch (error) { result = error.code; }
      finally { store.close(); }
      parentPort.postMessage(result);
    `, { eval: true, workerData: {
      path: require.resolve("../src/backend/work-library/store"), dir, gate,
      change: { ...second, operationId: "race-" + index, body: { ...second.body, index } },
    } });
    worker.on("error", reject);
    worker.on("message", resolve);
  }));
  const results = await Promise.all(workers);
  assert.equal(results.filter(value => value === "ok").length, 1);
  assert.equal(results.filter(value => value === "VERSION_CONFLICT").length, 7);
  assert.equal(db.get(id)?.version, 2);
});
