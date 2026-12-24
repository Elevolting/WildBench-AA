import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServerApp } from "../src/backend/server";
import { WorkStore } from "../src/backend/work-library/store";
import { SampleLibrary } from "../src/app/builder/studio/sample-library";
import { apiPrefix } from "../src/shared/import-api";
import { sampleHeaders, workRoute } from "../src/shared/work-library";
import example from "../src/shared/catalog/example.json";
import { applyStudioDraft, editRankingRow, editStudioRanking } from "../src/app/builder/studio/_ranking/studio-ranking-session";
import { previewBoardUndo } from "../src/app/builder/leaderboard-undo";

const build = { version: "test", buildId: "api" };
const path = apiPrefix + workRoute;

function open(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "work-api-"));
  const store = new WorkStore(dir);
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const app = createServerApp(build, null, store);
  globalThis.fetch = async (url, init) => app.request(String(url), init);
  return { app, store };
}

test("work API is opt-in, loopback only, marked, non-cacheable and validates board/row identities", async t => {
  assert.equal((await createServerApp(build, null).request(path, { headers: sampleHeaders })).status, 404);
  const { app, store } = open(t);
  assert.equal((await app.request(path)).status, 403);
  assert.equal((await app.request("https://example.org" + path, { headers: sampleHeaders })).status, 403);
  assert.equal((await app.request(path, { headers: { ...sampleHeaders, "Sec-Fetch-Site": "cross-site" } })).status, 403);
  assert.equal((await app.request(path, { headers: sampleHeaders })).headers.get("cache-control"), "no-store");
  const library = await SampleLibrary.join(example);
  const { body, id } = library.snapshot();
  const put = (value: unknown) => app.request(path + "/" + id, {
    method: "PUT", headers: { ...sampleHeaders, "Content-Type": "application/json" },
    body: JSON.stringify({ body: value, operationId: "bad", baseVersion: 1 }),
  });
  assert.equal((await put({ ...body, id: "different" })).status, 422);
  assert.equal((await put({ ...body, dataset: example })).status, 422);
  const row = body.dataset.models[0];
  assert.equal((await put({ ...body, dataset: { ...body.dataset, models: [row, row] } })).status, 422);
  assert.equal(store.get(id)?.version, 1);
});

test("a lost response reuses the identical operation and a duplicate import creates no second record", async t => {
  const { store } = open(t);
  const retained = globalThis.fetch;
  const calls: unknown[] = [];
  const requested: string[] = [];
  globalThis.fetch = async (url, init) => {
    const response = await retained(url, init);
    if (String(url) === path + "/independent") requested.push((init?.method ?? "GET") + " " + response.status);
    if (init?.method === "PUT") {
      calls.push(init.body);
      if (calls.length === 1) throw new Error("reply lost after commit");
    }
    return response;
  };
  const library = await SampleLibrary.join(example);
  assert.equal(calls.length, 2);
  assert.equal(calls[0], calls[1]);
  const snapshot = library.snapshot();
  const raw = JSON.stringify(snapshot);
  await library.importSample(raw);
  await library.importSample(raw);
  assert.deepEqual(store.list(), [snapshot]);
  const other = { ...snapshot, id: "independent", body: { ...snapshot.body, id: "independent" } };
  await library.importSample(JSON.stringify(other));
  await library.importSample(JSON.stringify(other));
  assert.deepEqual(requested, ["PUT 200", "GET 200", "GET 200"]);
  assert.equal(store.list().length, 2);
  other.body.updatedAt = new Date(0).toISOString();
  await assert.rejects(library.importSample(JSON.stringify(other)), /未覆盖/);
  assert.equal(store.get(other.id)?.version, 1);
});

function edit(library: SampleLibrary, patch: { score?: number; cost?: number }) {
  const board = library.snapshot().body;
  const id = board.dataset.models[0].rowId!;
  const models = editRankingRow(board.dataset, id, patch);
  const draft = editStudioRanking(board, new Map(), { models });
  return async () => {
    let applied: ReturnType<typeof applyStudioDraft>;
    await library.update(example, previous => {
      applied = applyStudioDraft(previous, draft, new Date().toISOString());
      return applied.state;
    });
    return applied!.edits;
  };
}

test("Studio rebases a real CAS miss, preserves the other field on undo and refuses a same-field overwrite", async t => {
  const { store } = open(t);
  const a = await SampleLibrary.join(example);
  const b = await SampleLibrary.join(example);
  const saveA = edit(a, { score: 74.375 });
  const saveB = edit(b, { cost: 7.25 });
  let misses = 0;
  const retained = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const response = await retained(url, init);
    if (response.status === 409) misses++;
    return response;
  };
  const [edits] = await Promise.all([saveA(), saveB()]);
  assert.equal(misses, 1);
  await a.update(example, previous => {
    const proposal = previewBoardUndo(edits, previous.boards[0]);
    assert.equal(proposal.conflict, false);
    return { ...previous, boards: [proposal.value] };
  });
  const { score, cost } = a.snapshot().body.dataset.models[0];
  assert.deepEqual([score, cost], [65, 7.25]);
  await b.refresh();
  const stale = edit(b, { score: 80 });
  await edit(a, { score: 99 })();
  await assert.rejects(stale(), /已在另一个标签页修改/);
  const row = b.snapshot().body.dataset.models[0];
  assert.equal(row.score, 99);
  assert.equal(row.originalMeasurement?.score, 65);
  assert.equal(store.list().length, 1);
});
