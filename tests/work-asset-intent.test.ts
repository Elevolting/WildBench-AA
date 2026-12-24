import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServerApp } from "../src/backend/server";
import { WorkStore } from "../src/backend/work-library/store";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { bindLibrary, joinedHeaders } from "../src/app/builder/work-session-headers";
import { commitAsset, pendingAsset, dismissAsset, type AssetIntent, type AssetInput } from "../src/app/builder/studio/asset-intent";
import { apiPrefix } from "../src/shared/import-api";
import { itemsRoute, type Item } from "../src/shared/work-items";

const path = apiPrefix + itemsRoute + "/";
function sample(action: AssetInput["action"] = "copy", source = "source-A", color = "#7c3aed"): AssetInput {
  const document = JSON.stringify({ name: "同名厂商", color, logo: "data:image/png;base64,YWJj", alias: "合成素材" });
  return { action, source: action === "create" ? "" : source, version: action === "create" ? 0 : 1,
    body: { kind: "asset", id: source, document } };
}

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "asset-intent-"));
  const db = new WorkStore(dir);
  const app = createServerApp({ version: "test", buildId: "asset" }, null, db);
  const library = libraryIdentity(db).id;
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
    bindLibrary();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  for (const id of ["source-A", "source-B", "workspace-models", "workspace-provider-xy"]) {
    db.save({ id, operationId: crypto.randomUUID(), baseVersion: 0, body: { ...sample("copy", id).body } });
  }
  bindLibrary(library);
  const values = new Map<string, string>();
  const state = { offline: false, failedRead: false, lost: 0, locked: false, full: false,
    missingReceipt: false, stale: false, applyFailure: false };
  const writes: string[] = [];
  const applied: string[] = [];
  function install(name: string, value: unknown) {
    const prev = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (prev) Object.defineProperty(globalThis, name, prev);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  install("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem(key: string, data: string) {
      if (state.full) throw new Error("quota");
      values.set(key, data);
    },
    removeItem: (key: string) => values.delete(key),
  });
  install("navigator", { locks: {
    request: async (key: string, options: { ifAvailable: boolean }, run: (lock: unknown) => unknown) => {
      assert.ok(options.ifAvailable);
      return run(state.locked ? null : { name: key });
    },
  } });
  const current = () => pendingAsset(library).intent!;
  globalThis.fetch = async (url, init) => {
    assert.equal(new Headers(init?.headers).get("X-WildBench-Library"), library);
    if (init?.method === "PUT" && String(url).startsWith(path)) {
      const raw = String(init.body);
      const payload = JSON.parse(raw);
      assert.equal(current().id, payload.body.id);
      assert.equal(current().operationId, payload.operationId);
      assert.equal(payload.baseVersion, 0);
      writes.push(raw);
      if (state.offline) throw new Error("not sent");
      const response = await app.request(String(url), init);
      if (state.lost-- > 0) throw new Error("lost");
      return response;
    }
    if (String(url).endsWith("/receipt") && state.missingReceipt) {
      return Response.json({ error: "NOT_FOUND" }, { status: 404 });
    }
    if (state.failedRead && String(url) === path + current()?.id) throw new Error("offline");
    return app.request(String(url), init);
  };
  const verify = () => { if (state.stale) throw new Error("selection changed"); };
  const apply = async (saved: Item) => {
    assert.equal(saved.id, current().id);
    assert.equal(saved.version, 1);
    assert.deepEqual(saved, db.get(saved.id));
    if (state.applyFailure) throw new Error("directory offline");
    applied.push(saved.id);
  };
  const run = (input?: AssetInput, prior?: AssetIntent) => commitAsset(library, prior, input, verify, apply);
  return { dir, app, db, library, state, values, writes, applied, current, run };
}

for (const action of ["create", "copy", "import"] as const) {
  test("Studio asset: both acknowledgements lost, then an intentional second " + action, async t => {
    const { db, state, values, writes, run } = fixture(t);
    state.lost = 2;
    const first = await run(sample(action));
    assert.equal(values.size, 0);
    assert.equal(writes.length, 2);
    assert.equal(new Set(writes).size, 1);
    assert.equal(db.history(first.id).length, 1);
    const second = await run(sample(action));
    assert.notEqual(second.id, first.id);
    assert.notEqual(JSON.parse(writes[2]).operationId, JSON.parse(writes[0]).operationId);
    assert.equal(db.get("source-A")?.version, 1);
    assert.equal(db.get("source-B")?.version, 1);
  });
}

test("Studio asset: no delivery, exact explicit retry only; another source, label or mode is not consent", async t => {
  const { state, current, writes, db, run } = fixture(t);
  state.offline = true;
  await assert.rejects(run(sample()), /未查到/);
  const old = current();
  state.offline = false;
  assert.equal(db.get(old.id), null);
  await assert.rejects(run(undefined, old), /未查到/);
  await assert.rejects(run(sample("copy", "source-B"), old), /待核对/);
  await assert.rejects(run(sample("import"), old), /待核对/);
  await assert.rejects(run(sample("copy", "source-A", "#123456"), old), /待核对/);
  assert.equal(writes.length, 2);
  assert.equal((await run(sample(), old)).id, old.id);
  assert.equal(writes.length, 3);
  assert.equal(new Set(writes).size, 1);
  assert.equal(db.history(old.id).length, 1);
  await assert.rejects(run(sample(), old), /已变更/);
});

test("Studio asset: source advanced or recycled before retry, same name is not the same revision", async t => {
  const { db, state, current, writes, run } = fixture(t);
  state.offline = true;
  await assert.rejects(run(sample()));
  const old = current();
  state.offline = false;
  db.save({ id: old.source, operationId: crypto.randomUUID(), baseVersion: 1, body: { ...sample().body } });
  await assert.rejects(run(sample(), old), /来源素材/);
  db.trash(old.source, 2, true);
  await assert.rejects(run(sample(), old), /来源素材/);
  assert.equal(writes.length, 2);
  assert.equal(db.get(old.id), null);
  assert.deepEqual(current(), old);
});

test("Studio asset: cold lookup checks exact receipt and library without saving image data or replaying", async t => {
  const { state, current, writes, library, run, values, applied } = fixture(t);
  state.lost = 2;
  state.failedRead = true;
  await assert.rejects(run(sample()), /未核实/);
  const old = current();
  assert.deepEqual(Object.keys(old).sort(), ["action", "digest", "id", "library", "operationId", "source", "version"]);
  assert.doesNotMatch([...values.values()][0], /合成|同名|#7c3aed|YWJj/);
  state.failedRead = false;
  bindLibrary("other-library");
  assert.equal(pendingAsset("other-library").intent, undefined);
  await assert.rejects(run(undefined, old), /已变更/);
  bindLibrary(library);
  state.missingReceipt = true;
  await assert.rejects(run(sample(), old), /原操作/);
  state.missingReceipt = false;
  state.applyFailure = true;
  await assert.rejects(run(undefined, old), /directory offline/);
  assert.deepEqual(current(), old);
  state.applyFailure = false;
  assert.equal((await run(undefined, old)).id, old.id);
  assert.equal(writes.length, 2);
  assert.deepEqual(applied, [old.id]);
  assert.equal(values.size, 0);
});

test("Studio asset: independent operation or later revision cannot become the original receipt", async t => {
  const { db, state, current, writes, applied, run } = fixture(t);
  state.offline = true;
  await assert.rejects(run(sample()));
  state.offline = false;
  const old = current();
  const body = { ...sample().body, id: old.id };
  db.save({ id: old.id, operationId: crypto.randomUUID(), baseVersion: 0, body });
  await assert.rejects(run(sample(), old), /原操作/);
  db.save({ id: old.id, operationId: crypto.randomUUID(), baseVersion: 1, body });
  await assert.rejects(run(undefined, old), /原操作/);
  assert.deepEqual(applied, []);
  assert.equal(writes.length, 2);
  assert.equal(db.history(old.id).length, 2);
});

test("Studio asset: an older dismissal cannot erase a replacement; dismiss changes no SQLite bytes", async t => {
  const { db, dir, state, library, current, run } = fixture(t);
  state.failedRead = true;
  await assert.rejects(run(sample()));
  const old = current();
  state.failedRead = false;
  db.trash(old.id, 1, true);
  await assert.rejects(run(undefined, old), /回收站/);
  const file = join(dir, "workspace.sqlite"), before = readFileSync(file);
  await dismissAsset(library, old, () => {});
  assert.deepEqual(readFileSync(file), before);
  state.failedRead = true;
  await assert.rejects(run(sample()));
  const newer = current();
  assert.notEqual(newer.id, old.id);
  await assert.rejects(dismissAsset(library, old, () => {}), /已变更/);
  assert.deepEqual(current(), newer);
});

test("Studio asset: quota, lock, malformed record and stale UI fail closed before PUT", async t => {
  const { state, values, writes, run, library } = fixture(t);
  state.stale = true;
  await assert.rejects(run(sample()), /selection/);
  state.stale = false;
  state.locked = true;
  await assert.rejects(run(sample()), /已变更/);
  state.locked = false;
  state.full = true;
  await assert.rejects(run(sample()), /存储/);
  state.full = false;
  values.set("wildbench.studio-asset.v1." + library, "{}");
  await assert.rejects(run(sample()), /存储/);
  assert.equal(values.size, 1);
  assert.equal(writes.length, 0);
});

test("Studio asset: receipt is read-only, requires exact active UUID, kind, operation and joined library", async t => {
  const { app, db, dir, run, writes } = fixture(t);
  const saved = await run(sample());
  const operation = JSON.parse(writes[0]).operationId;
  const headers = { ...joinedHeaders(), "X-WildBench-Operation": operation, "X-WildBench-Receipt-Kind": "studio-asset" };
  const get = (id: string, extra: Record<string, string> = {}) =>
    app.request(path + id + "/receipt", { headers: { ...headers, ...extra } });
  const file = join(dir, "workspace.sqlite"), before = readFileSync(file);
  const found = await get(saved.id);
  assert.equal(found.headers.get("cache-control"), "no-store");
  assert.deepEqual(await found.json(), { version: 1, acceptedVersion: 1 });
  assert.deepEqual(await (await get(saved.id, { "X-WildBench-Operation": "peer" })).json(),
    { version: 1, acceptedVersion: null });
  assert.equal((await get(saved.id, { "X-WildBench-Library": "other" })).status, 409);
  assert.equal((await get(saved.id, { "X-WildBench-Library": "" })).status, 409);
  assert.equal((await get(saved.id, { "X-WildBench-Receipt-Kind": "asset" })).status, 400);
  assert.equal((await get(saved.id, { "X-WildBench-Receipt-Kind": "model" })).status, 404);
  for (const id of ["source-A", "workspace-models", "workspace-provider-xy"]) assert.equal((await get(id)).status, 404);
  bindLibrary();
  assert.equal((await app.request(path + saved.id + "/receipt", { headers: { ...joinedHeaders(),
    "X-WildBench-Operation": operation, "X-WildBench-Receipt-Kind": "studio-asset" } })).status, 403);
  assert.deepEqual(readFileSync(file), before);
  db.trash(saved.id, 1, true);
  assert.equal((await get(saved.id)).status, 404);
});
