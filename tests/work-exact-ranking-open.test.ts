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
import { workClient } from "../src/app/builder/studio/work-client";
import example from "../src/shared/catalog/example.json";
import { apiPrefix } from "../src/shared/import-api";
import { workRoute } from "../src/shared/work-library";

const list = apiPrefix + workRoute;
const a = "1a-target", b = "0b-first", c = "default-example";
const detail = list + "/" + a;

async function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "exact-ranking-open-"));
  const db = new WorkStore(dir);
  const identity = libraryIdentity(db);
  const app = createServerApp({ version: "test", buildId: "open-ranking" }, null, db);
  const saved = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = saved;
    bindLibrary();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  bindLibrary(identity.id);
  globalThis.fetch = async (url, init) => app.request(String(url), init);
  const library = await SampleLibrary.join(example, null, identity);
  const original = library.snapshot();
  assert.equal(original.id, c);
  for (const id of [a, b]) {
    const body = structuredClone(original.body);
    body.id = id;
    body.dataset.title = "同名单榜";
    body.dataset.models[0].rowId = "row-" + id;
    db.save({ id, body: { ...body }, operationId: "seed-" + id, baseVersion: 0 });
  }
  const calls: string[] = [], published: string[] = [];
  library.subscribe(() => published.push(library.load().activeId));
  function observe(after?: (path: string, response: Response) => Response) {
    calls.length = 0;
    globalThis.fetch = async (url, init) => {
      assert.equal(new Headers(init?.headers).get("X-WildBench-Library"), identity.id);
      assert.equal(init?.method ?? "GET", "GET");
      const path = String(url);
      calls.push(path);
      const response = await app.request(path, init);
      return after ? after(path, response) : response;
    };
  }
  function unchanged() {
    assert.deepEqual(published, []);
    assert.equal(library.snapshot(), original);
    assert.equal(library.load().activeId, c);
    assert.equal(calls.includes(list + "/" + b), false);
    assert.equal(db.get(b)?.version, 1);
  }
  return { db, library, observe, calls, published, unchanged, identity };
}

test("ranking exact: open only A after confirming it twice, publish once, omit recycled rows", async t => {
  const { db, library, observe, calls, published } = await setup(t);
  db.trash(b, 1, true);
  observe();
  const state = await library.refresh(a, "exact");
  assert.deepEqual(calls, [list, detail, list]);
  assert.deepEqual(published, [a]);
  assert.deepEqual(library.snapshot(), db.get(a));
  assert.deepEqual(state.directory?.map(row => row.id), [a, c]);
});

test("ranking exact: successful recent then peer trash never opens B; generic refresh keeps its fallback", async t => {
  const { db, library, observe, calls, unchanged } = await setup(t);
  await workClient.recent(db.directory().find(row => row.id === a)!);
  db.trash(a, 1, true);
  observe();
  await assert.rejects(library.refresh(a, "exact"), /回收站/);
  await assert.rejects(library.refresh("missing", "exact"), /未找到/);
  await assert.rejects(library.refresh(undefined, "exact"), /无效/);
  assert.deepEqual(calls, [list, list]);
  unchanged();
  assert.equal((await library.refresh(a)).activeId, b);
});

for (const hold of [list, detail]) {
  test("ranking exact: a peer trashes after the response was read from " + hold, async t => {
    const { db, library, observe, calls, unchanged } = await setup(t);
    let trashed = false;
    observe((path, response) => {
      if (path === hold && !trashed) {
        db.trash(a, 1, true);
        trashed = true;
      }
      return response;
    });
    await assert.rejects(library.refresh(a, "exact"), /回收站/);
    assert.deepEqual(calls, [list, detail, list]);
    unchanged();
  });
}

test("ranking exact: concurrent active version change needs explicit reselection", async t => {
  const { db, library, observe, unchanged } = await setup(t);
  observe((path, response) => {
    if (path === detail) db.recover(a, 1, 1, "peer-revision");
    return response;
  });
  await assert.rejects(library.refresh(a, "exact"), /版本/);
  unchanged();
  observe();
  assert.equal((await library.refresh(a, "exact")).activeId, a);
  assert.equal(library.snapshot().version, 2);
});

test("ranking exact: mismatched body or directory, failed confirmation and library switch never publish", async t => {
  const { db, library, observe, unchanged, identity } = await setup(t);
  const base = db.get(a)!;
  for (const result of [db.get(b), { ...base, body: { ...base.body, id: b } }, { ...base, version: 2 },
    { ...base, body: { ...base.body, kind: "chart" } }, null]) {
    observe((path, response) => path === detail ? Response.json(result) : response);
    await assert.rejects(library.refresh(a, "exact"));
    unchanged();
  }
  const rows = db.directory(), target = rows.find(row => row.id === a)!;
  for (const items of [[...rows, target], [], [{ ...target, kind: "matrix" }], [{ ...target, trashed: undefined }], null]) {
    let pass = 0;
    observe((path, response) => path === list && ++pass === 2
      ? items ? Response.json({ items }) : new Response(null, { status: 503 }) : response);
    await assert.rejects(library.refresh(a, "exact"));
    unchanged();
  }
  for (const hop of [1, 2, 3]) {
    bindLibrary(identity.id);
    let seen = 0;
    observe((_, response) => {
      if (++seen === hop) bindLibrary("different-library");
      return response;
    });
    await assert.rejects(library.refresh(a, "exact"), /工作库已切换/);
    assert.equal(seen, hop);
    unchanged();
  }
});

test("ranking exact: trash after the final snapshot still blocks a stale save at the store", async t => {
  const { db, library, observe } = await setup(t);
  let reads = 0;
  observe((path, response) => {
    if (path === list && ++reads === 2) db.trash(a, 1, true);
    return response;
  });
  await library.refresh(a, "exact");
  const { id, version, body } = library.snapshot();
  assert.equal(id, a);
  assert.equal(version, 1);
  assert.throws(() => db.save({ id, body: { ...body }, operationId: "stale", baseVersion: version }), /VERSION_CONFLICT/);
  assert.equal(db.get(a)?.version, 2);
  assert.equal(db.get(b)?.version, 1);
});

test("ranking receipt: a read queued during an explicit open cannot reselect the previous board", async t => {
  const { db, library, observe, calls, published } = await setup(t);
  await library.refresh(a, "exact");
  db.recover(a, 1, 1, "receipt-a");
  published.length = 0;
  let refresh: ReturnType<SampleLibrary["refresh"]> | undefined;
  observe((path, response) => {
    if (path === list + "/" + b) {
      assert.equal(library.snapshot().id, a);
      refresh = library.refresh(a, { ifBehind: 2 });
    }
    return response;
  });
  const opened = await library.refresh(b, "exact");
  assert.ok(refresh);
  assert.equal(await refresh, opened);
  assert.deepEqual(calls, [list, list + "/" + b, list]);
  assert.deepEqual(published, [b]);
  assert.deepEqual(library.snapshot(), db.get(b));
  assert.equal(opened.directory?.find(row => row.id === a)?.version, 2);
});

test("ranking receipt: still-current board reads the recovered version and verifies membership twice", async t => {
  const { db, library, observe, calls, published } = await setup(t);
  await library.refresh(a, "exact");
  db.recover(a, 1, 1, "receipt-current");
  published.length = 0;
  observe();
  await library.refresh(a, { ifBehind: 2 });
  assert.deepEqual(calls, [list, detail, list]);
  assert.deepEqual(published, [a]);
  assert.deepEqual(library.snapshot(), db.get(a));
  assert.equal(library.snapshot().version, 2);
});

test("ranking receipt: a changed library or trashed target never falls back to another board", async t => {
  const { db, library, observe, calls, published } = await setup(t);
  await library.refresh(a, "exact");
  const prior = library.snapshot();
  published.length = 0;
  db.trash(a, 1, true);
  observe();
  await assert.rejects(library.refresh(a, { ifBehind: 2 }), /回收站/);
  bindLibrary("different-library");
  await assert.rejects(library.refresh(a, { ifBehind: 2 }), /工作库已切换/);
  assert.deepEqual(calls, [list]);
  assert.deepEqual(published, []);
  assert.equal(library.snapshot(), prior);
});

test("ranking receipt: reopening with a current directory reads the active board only while behind", async t => {
  const { db, library, observe, calls, published } = await setup(t);
  await library.refresh(a, "exact");
  db.recover(a, 1, 1, "receipt-reopen");
  db.recover(a, 2, 1, "later-change");
  assert.equal(db.directory().find(row => row.id === a)?.version, 3);
  assert.equal(library.snapshot().version, 1);
  published.length = 0;
  observe();
  const head = await library.refresh(a, { ifBehind: 2 });
  assert.equal(library.snapshot().version, 3);
  assert.deepEqual(calls, [list, detail, list]);
  assert.deepEqual(published, [a]);
  observe();
  for (const version of [2, 3]) assert.equal(await library.refresh(a, { ifBehind: version }), head);
  assert.equal(await library.refresh(b, { ifBehind: 4 }), head);
  assert.deepEqual(calls, []);
  assert.deepEqual(published, [a]);
  assert.deepEqual(library.snapshot(), db.get(a));
});

test("ranking receipt: never publish a head older than the confirmed operation", async t => {
  const { library, observe, calls, published } = await setup(t);
  await library.refresh(a, "exact");
  const original = library.snapshot();
  published.length = 0;
  observe();
  await assert.rejects(library.refresh(a, { ifBehind: 2 }), /早于/);
  assert.deepEqual(calls, [list]);
  assert.deepEqual(published, []);
  assert.equal(library.snapshot(), original);
});
