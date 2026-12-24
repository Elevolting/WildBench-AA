import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServerApp } from "../src/backend/server";
import { WorkStore } from "../src/backend/work-library/store";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { SampleLibrary } from "../src/app/builder/studio/sample-library";
import { pendingImports, prepareImport, type RankingImport } from "../src/app/builder/studio/ranking-import";
import example from "../src/shared/catalog/example.json";

async function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "resume-"));
  const store = new WorkStore(dir);
  const identity = libraryIdentity(store);
  const app = createServerApp({ version: "test", buildId: "resume" }, null, store);
  const original = globalThis.fetch;
  const entries = new Map<string, string>();
  const storage = {
    get length() { return entries.size; },
    key: (n: number) => [...entries.keys()][n],
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => { entries.set(key, value); },
    removeItem: (key: string) => entries.delete(key),
  };
  for (const [key, value] of [["window", new EventTarget()], ["localStorage", storage]] as const) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  t.after(() => {
    globalThis.fetch = original;
    bindLibrary();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  bindLibrary(identity.id);
  const call = (url: unknown, init?: RequestInit) => app.request(String(url), init);
  globalThis.fetch = async (url, init) => call(url, init);
  const reopen = () => SampleLibrary.join(example, null, identity);
  const library = await reopen();
  const confirm = (item: RankingImport, target = library) =>
    target.update(example, Object.assign(() => { throw new Error("Unexpected CAS fallback"); }, { rankingImport: item }));
  const dataset = { ...example, title: "synthetic-title", models: example.models.slice(0, 2) };
  const { name, provider } = dataset.models[0];
  const project = { dataset, customColors: {}, artwork: {
    logos: ["data:image/png;base64," + Buffer.alloc(820000, 19).toString("base64")],
    entries: [{ name, provider, color: "#abcd12", logo: 0 }],
  } };
  const bytes = new TextEncoder().encode(JSON.stringify(project)).buffer;
  const prepare = () => prepareImport(identity.id, bytes, project);
  const pending = () => pendingImports(identity.id);
  return { call, confirm, prepare, pending, entries, storage, store, identity, reopen, bytes, project };
}

test("rejoining during file preparation cannot allocate a marker or confirm a staged import", async t => {
  const { prepare, confirm, entries, identity, store, reopen, pending } = await setup(t);
  const preparing = prepare();
  bindLibrary();
  bindLibrary(identity.id);
  await assert.rejects(preparing, /工作库/);
  assert.equal(entries.size, 0);
  const item = await prepare();
  const submission = confirm(item, await reopen());
  bindLibrary("another");
  bindLibrary(identity.id);
  await assert.rejects(submission, /工作库/);
  assert.equal(store.get(item.intent.id), null);
  const [row] = await pending();
  assert.equal(row.intent.submitted, false);
  assert.equal((await confirm(row.ready!, await reopen())).activeId, item.intent.id);
  assert.equal(entries.size, 0);
});

test("partial staging survives rejoin; independent identity, no stored content, no automatic save; missing receipt uses the original v1", async t => {
  const { call, prepare, pending, confirm, entries, store, identity, reopen, bytes, project } = await setup(t);
  const puts: number[] = [];
  let stop = true;
  let writes = 0;
  globalThis.fetch = async (url, init) => {
    if (init?.method === "PUT") {
      if (String(url).includes("/stage/")) {
        const n = JSON.parse(String(init.body)).n;
        puts.push(n);
        if (stop && n === 1) throw new Error("offline");
      } else {
        const response = await call(url, init);
        assert.equal(response.status, 200);
        writes++;
        throw new Error("no receipt");
      }
    }
    return call(url, init);
  };
  await assert.rejects(prepare(), /重选原文件/);
  const [part] = await pending();
  assert.equal(part.verified, 1);
  assert.equal(part.ready, undefined);
  assert.equal(entries.size, 1);
  const [metadata] = entries.values();
  assert.ok(metadata.length < 1200 && !/synthetic-title|image|dataset|models/.test(metadata));
  bindLibrary("another");
  assert.deepEqual(await pendingImports("another"), []);
  await assert.rejects(pending(), /变化/);
  bindLibrary(identity.id);
  stop = false;
  await prepare();
  assert.deepEqual(puts, [0, 1, 1, 2]);
  const [ready] = await pending();
  assert.deepEqual(ready.intent, part.intent);
  assert.equal(ready.verified, 3);
  assert.equal(writes, 0);
  assert.equal(store.list().length, 1);
  await assert.rejects(confirm(ready.ready!, await reopen()), /未收到保存回执/);
  assert.equal(writes, 2);
  assert.equal(store.list().length, 2);
  const another = await prepareImport(identity.id, bytes.slice(1), project);
  globalThis.fetch = async (url, init) => {
    assert.notEqual(init?.method, "PUT");
    if (String(url).includes("/stage/")) return String(url).endsWith(another.intent.digest)
      ? new Response(null, { status: 503 }) : new Response('{"receipts":[');
    return call(url, init);
  };
  const rows = await pending();
  const again = rows.find(row => row.intent.submitted)!;
  const sibling = rows.find(row => row.intent.id === another.intent.id)!;
  assert.equal(sibling.ready, undefined);
  assert.ok(sibling.unavailable && again.unavailable);
  assert.ok(again.intent.submitted);
  assert.equal((await confirm(again.ready!, await reopen())).activeId, part.intent.id);
  assert.equal(store.get(part.intent.id)?.version, 1);
  assert.equal(entries.size, 1);
});

test("failed metadata write blocks all staging; parallel claims share one operation and stale confirmations cannot duplicate", async t => {
  const { prepare, storage, confirm, store, call, identity, bytes, project } = await setup(t);
  const set = storage.setItem;
  storage.setItem = () => { throw new Error("quota"); };
  let traffic = 0;
  globalThis.fetch = async (url, init) => { traffic++; return call(url, init); };
  await assert.rejects(prepare(), /存储/);
  assert.equal(traffic, 0);
  storage.setItem = set;
  const [a, b] = await Promise.all([prepare(), prepare()]);
  assert.deepEqual(a.intent, b.intent);
  await assert.rejects(prepareImport(identity.id, bytes, { ...project, artwork: undefined }), /正文或素材/);
  await confirm(a);
  await assert.rejects(confirm(b), /记录已变化/);
  const next = await prepare();
  assert.notEqual(next.intent.id, a.intent.id);
  assert.equal(store.list().length, 2);
});

test("an ambiguous save followed by trash or a newer active version never reopens, overwrites or duplicates v1", async t => {
  const { call, confirm, prepare, pending, store, reopen } = await setup(t);
  const ready = await prepare();
  const id = ready.intent.id;
  globalThis.fetch = async (url, init) => {
    const response = await call(url, init);
    if (init?.method === "PUT") throw new Error("lost response");
    return response;
  };
  await assert.rejects(confirm(ready), /未收到保存回执/);
  globalThis.fetch = async (url, init) => {
    assert.notEqual(init?.method, "PUT");
    return call(url, init);
  };
  for (const trashed of [true, false]) {
    const head = store.trash(id, trashed ? 1 : 2, trashed);
    const fresh = await reopen();
    await assert.rejects(confirm((await pending())[0].ready!, fresh), /未覆盖或另建/);
    assert.notEqual(fresh.snapshot().id, id);
    assert.deepEqual(store.get(id), head);
    assert.equal(store.list().length, 2);
    assert.equal((await pending())[0].intent.id, id);
  }
});

test("one corrupt intent is preserved and reported without obscuring other files", async t => {
  const { call, prepare, entries, identity, project } = await setup(t);
  const good = await prepare();
  const broken = new TextEncoder().encode("other-fixture").buffer;
  const bad = await prepareImport(identity.id, broken, project);
  const corruptKey = [...entries.keys()].find(key => key.endsWith(bad.intent.source))!;
  entries.set(corruptKey, "{");
  globalThis.fetch = async (url, init) => {
    assert.ok(String(url).endsWith(good.intent.digest) && init?.method !== "PUT");
    return call(url, init);
  };
  let faults = 0;
  const [only] = await pendingImports(identity.id, () => { ++faults; });
  assert.equal(faults, 1);
  assert.equal(only.ready?.intent.id, good.intent.id);
  await assert.rejects(prepareImport(identity.id, broken, project), /存储/);
  assert.equal(entries.get(corruptKey), "{");
  assert.equal(entries.size, 2);
});
