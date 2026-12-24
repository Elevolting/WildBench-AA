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
import type { LeaderboardStoreState } from "../src/app/builder/leaderboard-store";
import { applyStudioDraft, editRankingRow, editStudioRanking } from "../src/app/builder/studio/_ranking/studio-ranking-session";
import { parseSnapshot } from "../src/shared/work-library";
import example from "../src/shared/catalog/example.json";

async function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "work-small-save-"));
  const store = new WorkStore(dir);
  const identity = libraryIdentity(store);
  const app = createServerApp({ version: "test", buildId: "small" }, null, store);
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
    bindLibrary();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  bindLibrary(identity.id);
  globalThis.fetch = async (url, init) => app.request(String(url), init);
  const api = globalThis.fetch;
  const library = await SampleLibrary.join(example, null, identity);
  const { id, body, version } = library.snapshot();
  const operation = { operationId: crypto.randomUUID(), updatedAt: new Date().toISOString(),
    id, library: identity.id, baseVersion: version };
  const models = editRankingRow(body.dataset, body.dataset.models[0].rowId!, { score: 83.375 });
  const draft = editStudioRanking(body, new Map(), { models });
  const update = (previous: LeaderboardStoreState) => applyStudioDraft(previous, draft, operation.updatedAt).state;
  const save = () => library.update(example, Object.assign(update, { rankingOperation: operation }));
  function other(patch: { score?: number; cost?: number }) {
    const current = parseSnapshot(JSON.parse(JSON.stringify(store.get(id))));
    const board = structuredClone(current.body);
    Object.assign(board.dataset.models[0], patch);
    store.save({ id, baseVersion: current.version, body: { ...board }, operationId: crypto.randomUUID() });
  }
  return { api, id, library, save, operation, store, other };
}

test("same-base save: interrupted before delivery, explicit retry reuses exact body, normal path skips catalog", async t => {
  const { api, id, save, operation, store } = await setup(t);
  const sent: string[] = [];
  const calls: string[] = [];
  globalThis.fetch = async (url, init) => {
    calls.push(init?.method ?? "GET");
    if (init?.method === "PUT") {
      sent.push(String(init.body));
      if (sent.length < 3) throw new Error("interrupted before delivery");
    }
    return api(url, init);
  };
  await assert.rejects(save(), /未收到保存回执.*v1/);
  assert.equal(store.get(id)?.version, 1);
  calls.length = 0;
  await save();
  assert.deepEqual(calls, ["GET", "PUT"]);
  assert.equal(new Set(sent).size, 1);
  assert.equal(JSON.parse(sent[0]).operationId, operation.operationId);
  assert.equal(store.get(id)?.version, 2);
});

for (const mode of ["lost", "replayed", "conflict", "trashed", "unreadable"] as const) {
  test("lost receipt resolves against active current head only: " + mode, async t => {
    const { api, id, save, store, library, other } = await setup(t);
    let puts = 0;
    globalThis.fetch = async (url, init) => {
      if (mode === "unreadable" && puts >= 2 && !String(url).endsWith("/" + id)) return new Response(null, { status: 503 });
      const response = await api(url, init);
      if (init?.method !== "PUT") return response;
      if (++puts === 1) {
        if (mode === "replayed") other({ cost: 7.125 });
        if (mode === "conflict") other({ score: 99 });
        if (mode === "trashed") store.trash(id, 2, true);
        throw new Error("lost receipt");
      }
      if (mode === "lost" || mode === "unreadable") throw new Error("lost second receipt");
      return response;
    };
    if (mode === "conflict") {
      await assert.rejects(save(), /另一个标签页/);
      await assert.rejects(save(), /另一个标签页/);
      assert.equal(parseSnapshot(JSON.parse(JSON.stringify(store.get(id)))).body.dataset.models[0].score, 99);
    } else if (mode === "trashed" || mode === "unreadable") {
      await assert.rejects(save(), /回收站/);
      await assert.rejects(save(), /回收站|工作库/);
    } else {
      await save();
      assert.deepEqual(library.snapshot(), store.get(id));
      if (mode === "replayed") assert.equal(library.snapshot().body.dataset.models[0].cost, 7.125);
      await save(); // A repeated save is a semantic no-op, not a timestamp-only revision.
    }
    assert.equal(puts, 2);
    assert.equal(store.get(id)?.version, mode === "lost" || mode === "unreadable" ? 2 : 3);
  });
}

test("never retarget a pending edit; a legitimate rebase gets a fresh operation", async t => {
  const { api, id, save, operation, store, other } = await setup(t);
  const sent: string[] = [];
  globalThis.fetch = async (url, init) => {
    if (init?.method === "PUT") sent.push(JSON.parse(String(init.body)).operationId);
    return api(url, init);
  };
  bindLibrary(crypto.randomUUID());
  await assert.rejects(save(), /原库/);
  bindLibrary(operation.library);
  other({ cost: 4.125 });
  await save();
  assert.equal(sent.length, 1);
  assert.notEqual(sent[0], operation.operationId);
  assert.equal(store.get(id)?.version, 3);
  const model = parseSnapshot(JSON.parse(JSON.stringify(store.get(id)))).body.dataset.models[0];
  assert.deepEqual([model.score, model.cost], [83.375, 4.125]);
});
