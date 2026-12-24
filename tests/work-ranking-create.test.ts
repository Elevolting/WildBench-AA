import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createServerApp } from "../src/backend/server";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { SampleLibrary } from "../src/app/builder/studio/sample-library";
import { rankingCreatePending } from "../src/app/builder/studio/ranking-create";
import { apiPrefix } from "../src/shared/import-api";
import { workRoute } from "../src/shared/work-library";
import example from "../src/shared/catalog/example.json";

const unexpected = () => { throw new Error("Unexpected ordinary update"); };
const duplicate = Object.assign(unexpected, { rankingCreate: { action: "duplicate" as const } });
const project = { dataset: { ...example, title: "synthetic-only", models: [
  { name: "name", provider: "provider", score: 0, cost: null, publicApi: null },
] }, customColors: {} };

async function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "ranking-create-"));
  const db = new WorkStore(dir);
  const identity = libraryIdentity(db);
  const app = createServerApp({ version: "test", buildId: "ranking-create" }, null, db);
  const old = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = old;
    bindLibrary();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const values = new Map<string, string>();
  const storage = {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => { values.set(k, v); },
    removeItem: (k: string) => { values.delete(k); },
  };
  function install(key: string, value: unknown) {
    const prior = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (prior) Object.defineProperty(globalThis, key, prior);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  install("window", new EventTarget());
  install("localStorage", storage);
  install("navigator", { locks: { request: async (name: string, options: unknown, cb: (lock: unknown) => unknown) => cb({ name }) } });
  bindLibrary(identity.id);
  const body = { ...project, dataset: { ...project.dataset, models: [{ ...project.dataset.models[0], rowId: "fixture-row" }] },
    updatedAt: "2025-01-03T00:00:00.000Z" };
  for (const id of ["A", "B"]) db.save({ id, body: { ...body, id }, baseVersion: 0, operationId: "seed-" + id });
  const state = { offline: false, hidden: false, failed: false, onPut: () => {} };
  const writes: string[] = [];
  globalThis.fetch = async (url, init) => {
    assert.equal(new Headers(init?.headers).get("X-WildBench-Library"), identity.id);
    if (String(url) === apiPrefix + workRoute && state.failed && writes.length) {
      return Response.json({ error: "OFFLINE" }, { status: 503 });
    }
    if (init?.method === "PUT") {
      writes.push(String(init.body));
      if (state.offline) throw new Error("offline");
      const response = await app.request(String(url), init);
      state.onPut();
      if (state.hidden) throw new Error("lost receipt");
      return response;
    }
    return app.request(String(url), init);
  };
  const open = (id?: string) => SampleLibrary.join(example, id, identity);
  const library = await open("A");
  const pending = () => rankingCreatePending(identity.id);
  return { db, library, open, writes, state, pending, values };
}

test("ranking create: 503 after duplicate, cold toolbar retry recovers same operation despite a new copy suffix", async t => {
  const { db, library, writes, state, pending, open } = await setup(t);
  state.failed = true;
  await assert.rejects(library.update(example, duplicate));
  const [intent] = pending();
  assert.equal(library.snapshot().id, "A");
  assert.equal(db.workReceipt(intent.id, intent.operationId, "ranking")?.acceptedVersion, 1);
  state.failed = false;
  const cold = await open();
  assert.notEqual(cold.snapshot().id, intent.id);
  const source = await open("A");
  assert.equal((await source.update(example, duplicate)).activeId, intent.id);
  assert.equal(writes.length, 1);
  assert.deepEqual(pending(), []);
  for (const id of ["A", "B", intent.id]) assert.equal(db.get(id)?.version, 1);
});

for (const action of ["archive", "preset", "blank"] as const) {
  test("ranking create: " + action + " persists only identity; absent retries byte-for-byte, then explicit new", async t => {
    const { db, library, pending, writes, values, state, open } = await setup(t);
    const create = Object.assign(() => unexpected(), { rankingCreate: { action, project } });
    state.offline = true;
    await assert.rejects(library.update(example, create), /未查到/);
    assert.equal(writes.length, 2);
    const [intent] = pending();
    assert.equal(db.get(intent.id), null);
    assert.ok(![...values.values()].some(value => /synthetic-only|dataset|models/.test(value)));
    state.offline = false;
    const cold = await open();
    const saved = await cold.update(example, create);
    assert.equal(saved.activeId, intent.id);
    assert.equal(new Set(writes).size, 1);
    assert.equal(writes.length, 3);
    assert.equal(saved.boards[0].dataset.models[0].score, 0);
    assert.equal(saved.boards[0].dataset.models[0].cost, null);
    assert.notEqual((await cold.update(example, create)).activeId, intent.id);
    assert.equal(db.directory().length, 4);
    assert.deepEqual(pending(), []);
  });
}

test("ranking create: a regenerated pack snapshot cannot manufacture another v1 after a lost acknowledgment", async t => {
  const { library, writes, state, db, pending } = await setup(t);
  function snapshot() {
    const id = "pack-" + crypto.randomUUID();
    return JSON.stringify({ id, version: 1, body: { ...library.snapshot().body, id, updatedAt: new Date().toISOString() } });
  }
  state.hidden = state.failed = true;
  await assert.rejects(library.importSample(snapshot(), true));
  const [intent] = pending();
  state.hidden = state.failed = false;
  await library.importSample(snapshot(), true);
  assert.equal(writes.length, 2);
  assert.equal(new Set(writes).size, 1);
  assert.equal(library.snapshot().id, intent.id);
  assert.equal(db.directory().length, 3);
});

test("a queued duplicate does not start in the next visit to the same library", async t => {
  const { library, writes, pending, db, open } = await setup(t);
  const queued = library.update(example, duplicate);
  bindLibrary();
  bindLibrary(library.identity.id);
  await assert.rejects(queued, /工作库/);
  assert.deepEqual([writes.length, pending().length, db.directory().length], [0, 0, 2]);
  await (await open("A")).update(example, duplicate);
  assert.equal(writes.length, 1);
});

test("a file selected during a previous visit cannot import after rejoining", async t => {
  const { library, writes, db } = await setup(t);
  const text = JSON.stringify({ id: "C", version: 1, body: { ...library.snapshot().body, id: "C" } });
  const reading = library.importSnapshotFile(new File([text], "C.json"), () => true);
  bindLibrary("another");
  bindLibrary(library.identity.id);
  await assert.rejects(reading, /切换/);
  assert.equal(db.get("C"), null);
  assert.equal(writes.length, 0);
});

test("ranking snapshot: later selection owns the editor after an acknowledged PUT and a delayed file read", async t => {
  const { library, writes, state, db } = await setup(t);
  const text = JSON.stringify({ id: "C", version: 1, body: { ...library.snapshot().body, id: "C" } });
  const file = new File([text], "C.json");
  const reading = library.importSnapshotFile(file, () => true);
  const b = library.refresh("B", "exact");
  await assert.rejects(reading, /已切换/);
  await b;
  assert.equal(writes.length, 0);
  await library.refresh("A", "exact");
  let switched: ReturnType<typeof library.refresh> | undefined;
  state.onPut = () => { switched = library.refresh("B", "exact"); };
  await assert.rejects(library.importSnapshotFile(file, () => true), /已切换/);
  await switched;
  assert.equal(library.snapshot().id, "B");
  assert.equal(db.get("C")?.version, 1);
  db.trash("C", 1, true);
  await assert.rejects(library.importSnapshotFile(file, () => true), /回收站/);
  assert.equal(writes.length, 1);
  assert.equal(library.snapshot().id, "B");
});

for (const action of ["draft-copy", "undo-copy"] as const) {
  test("ranking create: " + action + " binds the proposal, not a regenerated id or title", async t => {
    const { library, db, pending, writes, state } = await setup(t);
    const original = library.snapshot();
    const source = (score: number) => {
      const row = { ...original.body.dataset.models[0], score };
      const project = { ...original.body, dataset: { ...original.body.dataset, models: [row] } };
      if (action === "draft-copy") return Object.assign(() => unexpected(), {
        rankingCreate: { action, sourceId: "A", project },
      });
      return Object.assign(() => {
        const copy = { ...project, id: crypto.randomUUID(), updatedAt: new Date().toISOString() };
        return { activeId: copy.id, boards: [original.body, copy] };
      }, { rankingUndoCopy: true });
    };
    state.failed = true;
    await assert.rejects(library.update(example, source(18.925)));
    const [intent] = pending();
    assert.equal(intent.action, action);
    state.failed = false;
    await assert.rejects(library.update(example, source(27.5)), /内容不同/);
    assert.equal((await library.update(example, source(18.925))).activeId, intent.id);
    assert.equal(writes.length, 1);
    assert.equal(library.snapshot().body.dataset.models[0].score, 18.925);
    assert.deepEqual(db.get("A"), original);
    assert.equal(db.get("B")?.version, 1);
  });
}
