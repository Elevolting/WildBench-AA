import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServerApp } from "../src/backend/server";
import { WorkStore } from "../src/backend/work-library/store";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { bindLibrary, joinedHeaders } from "../src/app/builder/work-session-headers";
import { commitEdit, pendingEdit, dismissEdit, type EditIntent } from "../src/app/builder/studio/asset-edit";
import { apiPrefix } from "../src/shared/import-api";
import { itemsRoute, readPortable, type Item } from "../src/shared/work-items";

const id = "asset-A";
function body(color: string) {
  return JSON.stringify({ name: "同名", color, logo: "data:image/png;base64,QUJD", alias: "合成" });
}
const draft = body("#0800ff");

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "asset-edit-"));
  const db = new WorkStore(dir);
  const app = createServerApp({ version: "test", buildId: "asset-edit" }, null, db);
  const library = libraryIdentity(db).id;
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
    bindLibrary();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  bindLibrary(library);
  const base: Item = { id, version: 40, body: { id, kind: "asset", document: body("#ff1200") } };
  const put = (version: number, text: string, key = id, operationId: string = crypto.randomUUID()) =>
    db.save({ id: key, baseVersion: version, operationId, body: { ...base.body, id: key, document: text } });
  for (let i = 0; i < 40; i++) put(i, base.body.document);
  for (let i = 0; i < 7; i++) put(i, body("#600080"), "asset-B");
  const state = { offline: false, lost: 0, failedRead: false, peerAfter: false, quota: false };
  const values = new Map<string, string>();
  const writes: string[] = [];
  function install(name: string, value: unknown) {
    const prev = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (prev) Object.defineProperty(globalThis, name, prev);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  install("localStorage", {
    getItem: (name: string) => values.get(name) ?? null,
    setItem(name: string, data: string) {
      if (state.quota) throw new Error("quota");
      values.set(name, data);
    },
    removeItem: (name: string) => values.delete(name),
  });
  install("navigator", { locks: {
    request: async (name: string, options: { ifAvailable: boolean }, run: (lock: unknown) => unknown) => {
      assert.ok(options.ifAvailable);
      return run({ name });
    },
  } });
  const pending = () => pendingEdit(library, id).intent!;
  globalThis.fetch = async (url, init) => {
    if (init?.method === "PUT") {
      writes.push(String(init.body));
      assert.equal(JSON.parse(writes.at(-1)!).operationId, pending().operationId);
      assert.equal(String(url), apiPrefix + itemsRoute + "/" + id);
      if (state.offline) throw new Error("not sent");
      const response = await app.request(String(url), init);
      if (state.peerAfter && writes.length === 1) put(41, body("#852030"));
      if (state.lost-- > 0) throw new Error("lost");
      return response;
    }
    if (state.failedRead) throw new Error("no read");
    return app.request(String(url), init);
  };
  const save = (prior?: EditIntent, text = draft, check = false) =>
    commitEdit(library, prior, base, text, () => {}, check);
  const cold = (prior: EditIntent) => commitEdit(library, prior, readPortable(JSON.stringify(db.get(id))) as Item, undefined, () => {});
  return { dir, app, library, db, put, state, writes, values, pending, save, cold };
}

test("Studio edit: rejoining during the save keeps the original asset at v40", async t => {
  const { db, library, writes, save, values } = fixture(t);
  const saving = save();
  bindLibrary();
  bindLibrary(library);
  await assert.rejects(saving, /工作库/);
  assert.equal(db.get(id)?.version, 40);
  assert.deepEqual([writes.length, values.size], [0, 0]);
});

test("Studio edit: v40 accepted once even when both responses are lost", async t => {
  const { db, state, writes, pending, save } = fixture(t);
  state.lost = 2;
  const saved = await save();
  assert.equal(saved.version, 41);
  assert.equal(saved.body.document, draft);
  assert.deepEqual(db.get(id), saved);
  assert.equal(db.get("asset-B")?.version, 7);
  assert.equal(writes.length, 2);
  assert.equal(new Set(writes).size, 1);
  assert.equal(pending(), undefined);
});

test("Studio edit: neither sent, cold and explicit read-only checks never resend", async t => {
  const { db, state, writes, pending, save, cold } = fixture(t);
  state.offline = true;
  await assert.rejects(save(), /未核实/);
  const old = pending();
  state.offline = false;
  await assert.rejects(cold(old), /未核实/);
  await assert.rejects(save(old, draft, true), /未核实/);
  await assert.rejects(save(old, body("#ffff00")), /不同/);
  assert.equal(writes.length, 2);
  assert.equal(db.get(id)?.version, 40);
  assert.equal((await save(old)).version, 41);
  assert.equal(writes.length, 3);
  assert.equal(new Set(writes).size, 1);
});

test("Studio edit: interrupted verification, changed input cannot be silently replaced by old v41", async t => {
  const { library, state, writes, pending, values, save, cold } = fixture(t);
  state.lost = 2;
  state.failedRead = true;
  await assert.rejects(save());
  const old = pending();
  assert.doesNotMatch([...values.values()][0], /同名|#0800ff|QUJD/);
  state.failedRead = false;
  bindLibrary("another-library");
  assert.equal(pendingEdit("another-library", id).intent, undefined);
  await assert.rejects(cold(old), /已变化/);
  bindLibrary(library);
  assert.equal(pendingEdit(library, "asset-B").intent, undefined);
  await assert.rejects(save(old, body("#123456"), true), /不同/);
  assert.deepEqual(pending(), old);
  assert.equal((await cold(old)).version, 41);
  assert.equal(writes.length, 2);
  assert.equal(pending(), undefined);
});

for (const lost of [0, 2]) test("Studio edit: v42 already active, never adopt v41; lost=" + lost, async t => {
  const { db, state, writes, pending, save, cold } = fixture(t);
  state.lost = lost;
  state.peerAfter = true;
  await assert.rejects(save(), /版本已变化/);
  await assert.rejects(save(pending()), /版本已变化/);
  await assert.rejects(cold(pending()), /版本已变化/);
  assert.equal(db.get(id)?.version, 42);
  assert.equal(db.get(id)?.body.document, body("#852030"));
  assert.equal(db.get("asset-B")?.version, 7);
  assert.equal(writes.length, lost || 1);
});

test("Studio edit: identical peer bytes cannot satisfy our receipt; dismissal is local only", async t => {
  const { library, dir, db, put, state, writes, pending, save, cold } = fixture(t);
  state.quota = true;
  await assert.rejects(save(), /存储/);
  assert.equal(writes.length, 0);
  state.quota = false;
  state.offline = true;
  await assert.rejects(save());
  const old = pending();
  put(40, draft);
  await assert.rejects(cold(old), /回执不符/);
  const file = join(dir, "workspace.sqlite"), before = readFileSync(file);
  await dismissEdit(library, old, () => {});
  assert.deepEqual(readFileSync(file), before);
  assert.equal(db.get(id)?.version, 41);
  assert.equal(writes.length, 2);
  assert.equal(pending(), undefined);
});

test("Studio edit: model, copied asset and generic headers cannot claim each other's operations", async t => {
  const { app, put } = fixture(t);
  const token = "studio-asset-edit-" + crypto.randomUUID();
  const model = "workspace-models";
  const op = crypto.randomUUID();
  put(0, draft, model, op);
  put(1, draft, model, token);
  const lookup = (kind: string, operation: string) => app.request(apiPrefix + itemsRoute + "/" + model + "/receipt",
    { headers: { ...joinedHeaders(), "X-WildBench-Operation": operation, "X-WildBench-Receipt-Kind": kind } });
  assert.equal((await lookup("model", token)).status, 404);
  assert.equal((await lookup("studio-asset", token)).status, 404);
  assert.equal((await lookup("studio-asset-edit", op)).status, 404);
  assert.equal((await lookup("studio-asset-edit", "studio-asset-edit-not-valid")).status, 404);
  assert.deepEqual(await (await lookup("studio-asset-edit", token)).json(), { version: 2, acceptedVersion: 2 });
  assert.deepEqual(await (await lookup("model", op)).json(), { version: 2, acceptedVersion: 1 });
});
