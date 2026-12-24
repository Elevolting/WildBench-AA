import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServerApp } from "../src/backend/server";
import { WorkStore } from "../src/backend/work-library/store";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { apiPrefix } from "../src/shared/import-api";
import { sampleHeaders, workRoute } from "../src/shared/work-library";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { SampleLibrary } from "../src/app/builder/studio/sample-library";
import type { LeaderboardStoreState } from "../src/app/builder/leaderboard-store";
import example from "../src/shared/catalog/example.json";

async function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "rank-receipt-"));
  const db = new WorkStore(dir);
  const identity = libraryIdentity(db);
  const app = createServerApp({ version: "test", buildId: "receipt" }, null, db);
  const old = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = old;
    bindLibrary();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  bindLibrary(identity.id);
  globalThis.fetch = (url, init) => Promise.resolve(app.request(String(url), init));
  const api = globalThis.fetch;
  const library = await SampleLibrary.join(example, null, identity);
  const { id, version, body } = library.snapshot();
  const previous = { baseVersion: version, operationId: crypto.randomUUID() };
  const operation = { previous, operationId: crypto.randomUUID(), library: identity.id,
    id, baseVersion: version, updatedAt: new Date().toISOString() };
  const path = apiPrefix + workRoute + "/" + id + "/receipt";
  const headers = { ...sampleHeaders, "X-WildBench-Library": identity.id, "X-WildBench-Operation": previous.operationId };
  const save = (baseVersion: number, operationId: string, title = "B") =>
    db.save({ id, operationId, baseVersion, body: { ...body, dataset: { ...body.dataset, title } } });
  return { dir, db, app, api, library, path, headers, previous, operation, save };
}

test("ranking receipts: only active work + exact operation + explicitly selected library, strictly read-only", async t => {
  const { dir, db, app, path, headers, previous, save } = await setup(t);
  save(1, previous.operationId);
  save(2, crypto.randomUUID(), "C");
  db.save({ id: "other", operationId: "other-op", baseVersion: 0, body: { id: "other" } });
  const file = join(dir, "workspace.sqlite");
  const before = readFileSync(file);
  const confirmed = await app.request(path, { headers });
  assert.equal(confirmed.headers.get("cache-control"), "no-store");
  assert.deepEqual(await confirmed.json(), { version: 3, acceptedVersion: 2 });
  const other = await app.request(path, { headers: { ...headers, "X-WildBench-Operation": "other-op" } });
  assert.deepEqual(await other.json(), { version: 3, acceptedVersion: null });
  assert.equal((await app.request(path, { headers: sampleHeaders })).status, 403);
  assert.equal((await app.request(path, { headers: { ...headers, "X-WildBench-Operation": "?" } })).status, 400);
  assert.equal((await app.request(path, { headers: { ...headers, "X-WildBench-Library": crypto.randomUUID() } })).status, 409);
  assert.deepEqual(readFileSync(file), before);
  db.trash("other", 1, true);
  assert.equal((await app.request(apiPrefix + workRoute + "/other/receipt", { headers })).status, 404);
});

for (const mode of ["accepted", "peer-same", "absent", "later-unattributed", "race", "404", "unreadable", "bad-json", "switch"] as const) {
  test("before applying a second Studio intention: " + mode, async t => {
    const { api, previous, operation, library, path, save, db } = await setup(t);
    if (mode === "accepted") save(1, previous.operationId);
    if (mode === "peer-same" || mode === "later-unattributed") save(1, crypto.randomUUID());
    if (mode === "later-unattributed") save(2, crypto.randomUUID());
    const calls: (boolean | undefined)[] = [];
    const seen: string[] = [];
    globalThis.fetch = async (url, init) => {
      assert.notEqual(init?.method, "PUT");
      if (String(url) !== path) return api(url, init);
      seen.push(new Headers(init?.headers).get("X-WildBench-Operation")!);
      if (mode === "404") return new Response(null, { status: 404 });
      if (mode === "unreadable") throw new Error("network");
      if (mode === "bad-json") return Response.json({ version: 1 });
      if (mode === "race") save(1, crypto.randomUUID());
      if (mode === "switch") bindLibrary(crypto.randomUUID());
      return api(url, init);
    };
    const update = (state: LeaderboardStoreState, accepted?: boolean) => { calls.push(accepted); return state; };
    const submit = library.update(example, Object.assign(update, { rankingOperation: operation }));
    if (mode === "accepted" || mode === "absent" || mode === "peer-same") {
      await submit;
      assert.deepEqual(calls, [mode === "accepted"]);
    } else {
      await assert.rejects(submit, /核对前次/);
      assert.deepEqual(calls, []);
    }
    assert.deepEqual(seen, [previous.operationId]);
    assert.equal(db.get(operation.id)?.version, mode === "later-unattributed" ? 3 :
      (mode === "accepted" || mode === "race" || mode === "peer-same") ? 2 : 1);
  });
}

test("two missing ACKs: an identical body under another operation is not our receipt", async t => {
  const { api, previous, library, operation, db } = await setup(t);
  let puts = 0;
  globalThis.fetch = async (url, init) => {
    if (init?.method !== "PUT") return api(url, init);
    const attempt = JSON.parse(String(init.body));
    if (++puts === 1) db.save({ ...attempt, id: operation.id, operationId: crypto.randomUUID() });
    throw new Error("request not delivered");
  };
  const update = (state: LeaderboardStoreState) => ({ ...state, boards: state.boards.map(board => ({
    ...board, dataset: { ...board.dataset, title: "B" }, updatedAt: operation.updatedAt,
  })) });
  const first = { ...operation, operationId: previous.operationId, previous: undefined };
  await assert.rejects(library.update(example, Object.assign(update, { rankingOperation: first })), /凭据/);
  assert.equal(puts, 2);
  assert.equal(db.get(operation.id)?.version, 2);
  assert.equal(library.snapshot().version, 1);
});

test("a CAS rebase with a lost first ACK proves the actual new token, never the old one", async t => {
  const { api, path, save, previous, library, operation, db } = await setup(t);
  save(1, crypto.randomUUID(), "unrelated");
  let token = "", checked = "", puts = 0;
  globalThis.fetch = async (url, init) => {
    if (String(url) === path) checked = new Headers(init?.headers).get("X-WildBench-Operation")!;
    const response = await api(url, init);
    if (init?.method === "PUT") {
      token = JSON.parse(String(init.body)).operationId;
      if (++puts === 1) throw new Error("lost first ACK");
    }
    return response;
  };
  const update = (state: LeaderboardStoreState) => ({ ...state, boards: state.boards.map(board => ({
    ...board, dataset: { ...board.dataset, metric: "new metric" }, updatedAt: operation.updatedAt,
  })) });
  const first = { ...operation, operationId: previous.operationId, previous: undefined };
  await library.update(example, Object.assign(update, { rankingOperation: first }));
  assert.equal(puts, 2);
  assert.ok(token && token !== first.operationId);
  assert.equal(checked, token);
  assert.equal(db.get(operation.id)?.version, 3);
  assert.equal(library.snapshot().body.dataset.title, "unrelated");
});
