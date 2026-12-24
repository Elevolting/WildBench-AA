import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createServerApp } from "../src/backend/server";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { ItemListUnavailable, workClient, WorkConflict } from "../src/app/builder/studio/work-client";
import { apiPrefix } from "../src/shared/import-api";
import { itemsRoute, type Item } from "../src/shared/work-items";

const list = apiPrefix + itemsRoute;
const a = "asset-a", b = "asset-b";
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "exact-open-"));
  const db = new WorkStore(join(root, "synthetic"));
  const app = createServerApp({ version: "test", buildId: "exact" }, null, db);
  const library = libraryIdentity(db).id;
  const saved = globalThis.fetch;
  bindLibrary(library);
  t.after(() => {
    globalThis.fetch = saved;
    bindLibrary();
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
  for (const id of [a, b]) {
    const document = JSON.stringify({ name: "同名", color: "#7c3aed", logo: null, alias: "同名" });
    db.save({ id, baseVersion: 0, operationId: "create-" + id, body: { id, kind: "asset", document } });
  }
  const calls: string[] = [];
  function observe(after?: (path: string, response: Response) => Response) {
    calls.length = 0;
    globalThis.fetch = async (url, init) => {
      assert.equal(new Headers(init?.headers).get("X-WildBench-Library"), library);
      const path = String(url);
      calls.push(init?.method + " " + path);
      const response = await app.request(path, init);
      return after ? after(path, response) : response;
    };
  }
  observe();
  return { db, calls, observe };
}

test("exact open: healthy reads the chosen asset and checks the active list again", async t => {
  const { db, calls } = fixture(t);
  const result = await workClient.directory(a, "exact");
  assert.deepEqual(result.current, db.get(a));
  assert.equal(calls.filter(path => path === "GET " + list).length, 2);
  assert.deepEqual(calls.slice(-2), ["GET " + list + "/" + a, "GET " + list]);
  assert.ok(calls.every(path => path.startsWith("GET ")));
});

test("exact open: a successful recent does not authorize a recycled target or any fallback", async t => {
  const { db, calls } = fixture(t);
  const target = db.directory().find(row => row.id === a)!;
  await workClient.recent(target);
  db.trash(a, 1, true);
  await assert.rejects(workClient.recent(target), { code: "INVALID", reason: "WORK_TRASHED", message: /回收站/ });
  calls.length = 0;
  for (const id of [a, "unknown"]) assert.equal((await workClient.directory(id, "exact")).current, null);
  assert.ok(!calls.some(path => path.startsWith("GET " + list + "/")));
  assert.deepEqual((await workClient.directory(a)).current, db.get(b));
  assert.equal(db.get(b)!.version, 1);
});

for (const hold of [list, list + "/" + a]) {
  test("exact open: peer recycles after the response was read from " + hold, async t => {
    const { db, calls, observe } = fixture(t);
    let changed = false;
    observe((path, response) => {
      if (path === hold && !changed) {
        changed = true;
        db.trash(a, 1, true);
      }
      return response;
    });
    const result = await workClient.directory(a, "exact");
    assert.equal(result.current, null);
    assert.deepEqual(result.items, db.directory());
    assert.equal(result.items.find(row => row.id === a)?.trashed, true);
    assert.equal(calls.includes("GET " + list + "/" + b), false);
  });
}

test("exact open: a newer version stays available for reselection, not marked trashed", async t => {
  const { db, observe } = fixture(t);
  observe((path, response) => {
    if (path === list + "/" + a) db.recover(a, 1, 1, "peer-restore");
    return response;
  });
  const result = await workClient.directory(a, "exact");
  assert.equal(result.current, null);
  assert.deepEqual(result.items.find(row => row.id === a), db.directory().find(row => row.id === a));
  observe();
  assert.equal((await workClient.directory(a, "exact")).current?.version, 2);
});

test("exact open: reject mismatched envelopes, duplicate IDs, stale or missing confirmation and library change", async t => {
  const { db, observe } = fixture(t);
  const base = db.get(a)!;
  for (const item of [{ ...base, id: b }, { ...base, body: { ...base.body, id: b } },
    { ...base, body: { ...base.body, kind: "chart" } }, { ...base, version: 2 }, null]) {
    observe((path, response) => path === list + "/" + a ? Response.json(item) : response);
    assert.equal((await workClient.directory(a, "exact")).current, null);
  }
  const items = db.directory();
  observe((path, response) => path === list ? Response.json({ items: [...items, ...items] }) : response);
  assert.equal((await workClient.directory(a, "exact")).current, null);
  let count = 0;
  observe((path, response) => path === list && ++count === 2 ? Response.json({}, { status: 503 }) : response);
  await assert.rejects(workClient.directory(a, "exact"), ItemListUnavailable);
  observe((path, response) => {
    if (path === list + "/" + a) bindLibrary("another");
    return response;
  });
  await assert.rejects(workClient.directory(a, "exact"), /工作库已切换/);
});

test("exact open: a change after the last snapshot is still protected by save CAS", async t => {
  const { db } = fixture(t);
  const item: Item = (await workClient.directory(a, "exact")).current!;
  db.trash(a, 1, true);
  await assert.rejects(workClient.save(item, item.body.document), WorkConflict);
  assert.equal(db.get(a)!.version, 2);
  assert.equal(db.get(b)!.version, 1);
});
