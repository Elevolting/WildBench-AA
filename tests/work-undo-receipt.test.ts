import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServerApp } from "../src/backend/server";
import { WorkStore } from "../src/backend/work-library/store";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { SampleLibrary, type RankingUndo } from "../src/app/builder/studio/sample-library";
import type { LeaderboardStoreState } from "../src/app/builder/leaderboard-store";
import { previewBoardUndo } from "../src/app/builder/leaderboard-undo";
import { parseSnapshot } from "../src/shared/work-library";
import example from "../src/shared/catalog/example.json";

async function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "work-undo-"));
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
  const { id, body } = library.snapshot();
  const changed = { ...body.dataset, title: "B" };
  await library.update(example, state => ({ ...state, boards: [{ ...body, dataset: changed }] }));
  const step = { before: body.dataset, after: changed };
  const undo: RankingUndo = { id };
  let previews = 0;
  function restore(state: LeaderboardStoreState) {
    const preview = previewBoardUndo([step], state.boards[0]);
    previews++;
    return preview.conflict ? state : { ...state, boards: [{ ...preview.value, updatedAt: new Date(1700000000000 + previews).toISOString() }] };
  }
  function peer(fields: { title?: string; metric?: string }) {
    const current = parseSnapshot(JSON.parse(JSON.stringify(store.get(id))));
    const next = { ...current.body, dataset: { ...current.body.dataset, ...fields } };
    store.save({ id, baseVersion: current.version, body: next, operationId: crypto.randomUUID() });
  }
  const run = () => library.update(example, Object.assign(restore, { rankingUndo: undo }));
  return { api, library, store, id, run, peer, undo, title: body.dataset.title, calls: () => previews };
}

for (const mode of ["lost", "replay", "distinct", "overwritten", "receipt-offline", "trashed"] as const) {
  test("Studio joined single undo: reconcile exact token and latest active revision / " + mode, async t => {
    const { api, library, store, id, run, peer, undo, title, calls } = await setup(t);
    const puts: string[] = [], tokens: string[] = [];
    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith("/receipt")) {
        tokens.push(new Headers(init?.headers).get("X-WildBench-Operation")!);
        if (mode === "receipt-offline" && tokens.length === 1) return new Response(null, { status: 503 });
      }
      const response = await api(url, init);
      if (init?.method !== "PUT") return response;
      puts.push(String(init.body));
      if (puts.length === 1) {
        if (mode === "distinct") peer({ metric: "外部量表" });
        if (mode === "overwritten") peer({ title: "C" });
        if (mode === "trashed") store.trash(id, 3, true);
      }
      if (mode === "replay" && puts.length === 2) return response;
      throw new Error("response lost");
    };
    if (mode === "trashed") {
      await assert.rejects(run(), /回收站/);
      await assert.rejects(run(), /回收站/);
      assert.equal(puts.length, 2);
      assert.equal(library.snapshot().version, 2);
      return;
    }
    if (mode === "receipt-offline") {
      await assert.rejects(run(), /核对/);
      assert.equal(library.snapshot().version, 2);
      assert.equal(store.get(id)?.version, 3);
    }
    await run();
    assert.equal(calls(), 1);
    assert.equal(puts.length, 2);
    assert.equal(puts[0], puts[1]);
    assert.equal(JSON.parse(puts[0]).baseVersion, 2);
    assert.equal(tokens.length, mode === "receipt-offline" ? 2 : 1);
    for (const token of tokens) assert.equal(token, JSON.parse(puts[0]).operationId);
    const later = mode === "distinct" || mode === "overwritten";
    assert.equal(undo.newer, later);
    assert.equal(library.snapshot().version, later ? 4 : 3);
    assert.equal(library.snapshot().body.dataset.title, mode === "overwritten" ? "C" : title);
    if (mode === "distinct") assert.equal(library.snapshot().body.dataset.metric, "外部量表");
    assert.deepEqual(library.snapshot(), store.get(id));
  });
}

test("undo retry with unchanged base uses the same request; confirmed CAS conflict allocates a new token", async t => {
  const { api, library, run, peer, title } = await setup(t);
  const puts: string[] = [];
  globalThis.fetch = async (url, init) => {
    if (init?.method === "PUT") {
      puts.push(String(init.body));
      if (puts.length < 3) throw new Error("offline");
      if (puts.length === 3) peer({ metric: "other" });
    }
    return api(url, init);
  };
  await assert.rejects(run(), /回执/);
  await run();
  assert.equal(puts.length, 4);
  assert.equal(new Set(puts.slice(0, 3)).size, 1);
  assert.notEqual(JSON.parse(puts[2]).operationId, JSON.parse(puts[3]).operationId);
  assert.equal(JSON.parse(puts[3]).baseVersion, 3);
  assert.equal(library.snapshot().body.dataset.metric, "other");
  assert.equal(library.snapshot().body.dataset.title, title);
});

for (const mode of ["same", "other", "delayed-same"] as const) {
  test("peer without our receipt: no timestamp-only write, never consume or replace a conflicting head / " + mode, async t => {
    const { api, library, run, peer, undo, title } = await setup(t);
    let puts = 0;
    if (mode !== "delayed-same") peer({ title: mode === "same" ? title : "C" });
    globalThis.fetch = async (url, init) => {
      if (init?.method !== "PUT") return api(url, init);
      if (++puts === 1 && mode === "delayed-same") peer({ title });
      throw new Error("blocked");
    };
    if (mode === "delayed-same") await assert.rejects(run(), /回执/);
    await run();
    assert.equal(puts, mode === "delayed-same" ? 2 : 0);
    assert.equal(undo.unproven, true);
    assert.equal(library.snapshot().version, 3);
    assert.equal(library.snapshot().body.dataset.title, mode === "other" ? "C" : title);
  });
}

test("undo command may not follow a different active board or library", async t => {
  const { id, run, undo, library } = await setup(t);
  undo.id = "different";
  await assert.rejects(run(), /切换/);
  undo.id = id;
  bindLibrary(crypto.randomUUID());
  await assert.rejects(run(), /切换/);
  assert.equal(library.snapshot().version, 2);
});

for (const mode of ["wrong-body", "switch-after-put"] as const) {
  test("do not publish mixed-revision content or an ACK after switching library / " + mode, async t => {
    const { api, library, run, store, id, undo } = await setup(t);
    const old = library.snapshot();
    const receipts: string[] = [];
    let puts = 0;
    globalThis.fetch = async (url, init) => {
      const response = await api(url, init);
      if (init?.method === "PUT") {
        puts++;
        if (mode === "switch-after-put") {
          bindLibrary(crypto.randomUUID());
          return response;
        }
        throw new Error("lost");
      }
      if (String(url).endsWith("/receipt")) {
        const headers = new Headers(init?.headers);
        receipts.push(headers.get("X-WildBench-Operation")!);
        assert.equal(headers.get("X-WildBench-Library"), library.identity.id);
        assert.deepEqual(await response.clone().json(), { version: 3, acceptedVersion: 3 });
      }
      if (puts === 2 && String(url).endsWith("/" + id)) return Response.json({ ...old, version: 3 });
      return response;
    };
    await assert.rejects(run(), mode === "wrong-body" ? /当前内容不符/ : /切换/);
    assert.deepEqual(receipts, mode === "wrong-body" ? [undo.attempt?.op.operationId] : []);
    assert.equal(puts, mode === "wrong-body" ? 2 : 1);
    assert.equal(store.get(id)?.version, 3);
    assert.deepEqual(library.snapshot(), old);
  });
}
