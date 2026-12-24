import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { createServerApp } from "../src/backend/server";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { confirmRankingCreate, dismissRankingCreate, rankingCreatePending, verifyRankingCreate } from "../src/app/builder/studio/ranking-create";
import { request } from "../src/app/builder/studio/work-client";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { apiPrefix } from "../src/shared/import-api";
import { workRoute, type WorkBoard } from "../src/shared/work-library";

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "center-ranking-"));
  const db = new WorkStore(dir);
  const library = libraryIdentity(db).id;
  const app = createServerApp({ version: "test", buildId: "center-ranking" }, null, db);
  const values = new Map<string, string>();
  const before = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = before;
    bindLibrary();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (name: string) => values.get(name) ?? null,
    setItem: (name: string, value: string) => values.set(name, value),
    removeItem: (name: string) => values.delete(name),
  } });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  bindLibrary(library);
  const original = (id: string) => ({
    id, updatedAt: "2026-01-01T00:00:00.000Z", customColors: {}, keep: "opaque",
    dataset: { title: "同名榜", source: "合成", sourceUrl: "#", metric: "质量", models: [
      { rowId: "r1", name: "甲", provider: "示例", score: 0, cost: null, publicApi: null },
      { rowId: "r2", name: "乙", provider: "示例", score: 91, cost: 0, publicApi: null, hidden: true },
    ] },
  });
  for (const id of ["A", "B"]) db.save({ id, baseVersion: 0, operationId: "source-" + id, body: original(id) });
  const issued: string[] = [];
  const fault = { offline: false, list: false, lost: false, wrongOp: false };
  globalThis.fetch = async (url, init) => {
    if (init?.method === "PUT") {
      issued.push(String(init.body));
      if (fault.offline) throw new Error("not delivered");
      const response = await app.request(String(url), init);
      if (fault.lost) throw new Error("lost receipt");
      return response;
    }
    if (String(url).endsWith("/receipt") && fault.wrongOp) {
      const headers = new Headers(init?.headers);
      headers.set("X-WildBench-Operation", "source-B");
      return app.request(String(url), { ...init, headers });
    }
    if (String(url) === apiPrefix + workRoute && fault.list) return Response.json({ error: "offline" }, { status: 503 });
    return app.request(String(url), init);
  };
  const pending = () => rankingCreatePending(library);
  function issue(action: "center-copy" | "center-import" | "center-create", from = "A") {
    const body = original(from);
    const make = (id: string, updatedAt: string): WorkBoard => ({ ...body, id, updatedAt });
    return confirmRankingCreate(library, action, { id: from, version: 1, body }, make);
  }
  return { db, library, issued, fault, pending, issue, values };
}

test("a visit ending before the creation lock is granted cannot write or discard a pending copy", async t => {
  const { library, fault, issue, issued, pending } = fixture(t);
  const first = issue("center-copy");
  bindLibrary("different");
  bindLibrary(library);
  await assert.rejects(first, /工作库/);
  assert.deepEqual([issued.length, pending().length], [0, 0]);

  fault.list = true;
  await assert.rejects(issue("center-copy"));
  const [marker] = pending();
  const discard = dismissRankingCreate(marker);
  bindLibrary();
  bindLibrary(library);
  await assert.rejects(discard, /工作库/);
  assert.deepEqual(pending(), [marker]);
  fault.list = false;
  assert.equal((await verifyRankingCreate(marker)).id, marker.id);
  assert.equal(issued.length, 1);
});

test("staging yields before a guarded PUT and rejoining the library cannot revive that write", async t => {
  const { library, issued, db } = fixture(t);
  const body = { ...db.get("A")!.body, id: "after-stage" };
  const write = request(workRoute + "/" + body.id, { body, baseVersion: 0, operationId: "test-stage" }, "PUT",
    undefined, () => assert.fail("No receipt check before sending"));
  bindLibrary();
  bindLibrary(library);
  await assert.rejects(write, /工作库已切换/);
  assert.equal(issued.length, 0);
  assert.equal(db.get(body.id), null);
});

test("center ranking: directory fails after creation; inspect exact operation only, reject a stale marker", async t => {
  const { db, issued, fault, issue, pending, values } = fixture(t);
  fault.list = true;
  await assert.rejects(issue("center-copy"));
  const [marker] = pending();
  assert.doesNotMatch(JSON.stringify([...values]), /同名榜|opaque|合成/);
  fault.list = false;
  await assert.rejects(issue("center-copy", "B"));
  fault.wrongOp = true;
  await assert.rejects(verifyRankingCreate(marker));
  fault.wrongOp = false;
  const saved = await verifyRankingCreate(marker);
  assert.equal(saved.id, marker.id);
  assert.equal(issued.length, 1);
  assert.deepEqual(db.get(saved.id), saved);
  assert.deepEqual(saved.body.dataset.models.map(row => [row.score, row.cost, row.hidden]), [[0, null, undefined], [91, 0, true]]);
  assert.equal(db.history(saved.id).length, 1);
  fault.list = true;
  await assert.rejects(issue("center-copy"));
  const [next] = pending();
  assert.notEqual(next.id, saved.id);
  assert.notEqual(next.operationId, marker.operationId);
  await assert.rejects(verifyRankingCreate(marker));
  await assert.rejects(dismissRankingCreate(marker));
  assert.deepEqual(pending(), [next]);
  assert.equal(issued.length, 2);
});

test("center ranking: independent lanes, missing requests, late source changes and double-lost receipts", async t => {
  const { db, fault, issued, issue, pending } = fixture(t);
  fault.offline = true;
  await assert.rejects(issue("center-copy"));
  await assert.rejects(issue("center-import"));
  await assert.rejects(issue("center-create"));
  const markers = pending();
  assert.equal(markers.length, 3);
  for (const marker of markers) await assert.rejects(verifyRankingCreate(marker));
  assert.equal(issued.length, 6);
  db.trash("A", 1, true);
  fault.offline = false;
  fault.lost = true;
  await assert.rejects(issue("center-copy"));
  for (const action of ["center-import", "center-create"] as const) {
    const saved = await issue(action);
    assert.equal(saved.id, markers.find(m => m.action === action)?.id);
    assert.equal(db.history(saved.id).length, 1);
    assert.equal(issued.filter(x => x === issued.at(-1)).length, 4);
  }
  assert.equal(issued.length, 10);
  assert.deepEqual(pending().map(m => m.action), ["center-copy"]);
  assert.equal(db.get("A")?.version, 2);
  assert.equal(db.get("B")?.version, 1);
});

test("center ranking: a peer update, trash or library switch never adopts an old copy or repeats the PUT", async t => {
  const { db, library, fault, issued, issue, pending } = fixture(t);
  fault.list = true;
  await assert.rejects(issue("center-create"));
  const [marker] = pending();
  fault.list = false;
  bindLibrary("different");
  await assert.rejects(verifyRankingCreate(marker));
  bindLibrary(library);
  const id = marker.id;
  const current = db.get(id)!;
  db.save({ id, baseVersion: 1, operationId: "peer-op", body: { ...current.body, extension: true } });
  await assert.rejects(verifyRankingCreate(marker));
  db.trash(id, 2, true);
  await assert.rejects(verifyRankingCreate(marker));
  assert.equal(db.get(id)?.version, 3);
  assert.deepEqual(pending(), [marker]);
  assert.equal(issued.length, 1);
});
