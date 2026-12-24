import assert from "node:assert/strict";
import { test } from "node:test";
import { validId, type WorkSummary } from "../src/shared/work-library";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { compareVersions, recoverVersion } from "../src/app/builder/studio/work-history-client";

const library = "history-sample";
const doc: WorkSummary = { kind: "matrix", id: "m17", version: 18, title: "同名",
  updatedAt: "2021-07-01T00:00:00Z", count: 2, trashed: false, lastOpened: null };
const revision = (version: number) => ({ version, title: doc.title,
  bodyUpdatedAt: doc.updatedAt, eventAt: null, completeOnly: false });

async function run(kind: "matrix" | "ranking", action: (fixture: {
  read: () => ReturnType<typeof compareVersions>;
  restore: () => ReturnType<typeof recoverVersion>;
  state: { mode: string; posts: string[]; head: number; accepted: number | null; active: boolean };
}) => Promise<void>) {
  const target = { ...doc, kind };
  const comparison = { library, id: target.id, kind, head: target.version, from: revision(17), to: revision(18),
    rows: [], columns: [] };
  const state = { mode: "", posts: [] as string[], head: 18, accepted: null as number | null, active: true };
  const prefix = "/api/v1/" + (kind === "matrix" ? "work-items" : "work-library") + "/m17";
  const prior = globalThis.fetch;
  const operations: (string | null)[] = [];
  bindLibrary(library);
  globalThis.fetch = async (url, options) => {
    const headers = new Headers(options?.headers);
    assert.equal(headers.get("X-WildBench-Library"), library);
    if (url === prefix + "/history/17/compare/18") {
      assert.equal(headers.get("X-WildBench-Head-Version"), "18");
      if (state.mode === "late") bindLibrary("other");
      return Response.json({ ...comparison, id: state.mode === "other" ? "m18" : comparison.id });
    }
    if (url === prefix + "/receipt") {
      operations.push(headers.get("X-WildBench-Operation"));
      if (state.mode === "unreadable" && state.accepted) return new Response(null, { status: 503 });
      if (state.mode === "switch") state.active = false;
      return Response.json({ version: state.head, acceptedVersion: state.accepted });
    }
    assert.equal(url, prefix + "/recover");
    assert.equal(options?.method, "POST");
    state.posts.push(String(options?.body));
    const data = JSON.parse(String(options?.body));
    operations.push(data.operationId);
    assert.equal(data.baseVersion, 18);
    assert.equal(data.targetVersion, 17);
    if (state.mode === "offline") throw new Error("Not delivered");
    if (state.mode === "switched-after") bindLibrary("other");
    if (state.mode === "peer") {
      state.head = 19;
      return Response.json({ error: "VERSION_CONFLICT" }, { status: 409 });
    }
    state.accepted = state.head = 19;
    if (state.mode === "lost" || state.mode === "unreadable") throw new Error("Lost ACK");
    return Response.json({ replayed: false });
  };
  try {
    await action({ state, read: () => compareVersions(library, target, 17, 18, () => state.active),
      restore: () => recoverVersion(comparison, () => state.active) });
    assert.ok(operations.every(op => validId(op) && op === operations[0]));
    assert.equal(new Set(state.posts).size, state.posts.length ? 1 : 0);
  } finally {
    bindLibrary(undefined);
    globalThis.fetch = prior;
  }
}

for (const kind of ["matrix", "ranking"] as const) {
  test(kind + " history: compare checks scope, version pair and exact target without writes", async () => {
    await run(kind, async ({ state, read }) => {
      assert.equal((await read()).from.version, 17);
      state.mode = "other";
      await assert.rejects(read);
      state.mode = "late";
      await assert.rejects(read);
      assert.equal(state.posts.length, 0);
    });
  });
  test(kind + " history: no delivery, then lost ACK and exact replay never advance to v20", async () => {
    await run(kind, async ({ state, restore }) => {
      state.mode = "offline";
      await assert.rejects(restore);
      assert.equal(state.posts.length, 1);
      state.mode = "lost";
      const saved = await restore();
      assert.deepEqual(saved, { id: "m17", version: 19, head: 19, restoredFrom: 17 });
      assert.deepEqual(await restore(), saved);
      assert.equal(state.posts.length, 2);
      assert.equal(state.head, 19);
    });
  });
  test(kind + " history: unknown receipt, exact retry after newer peer revision", async () => {
    await run(kind, async ({ state, restore }) => {
      state.mode = "unreadable";
      await assert.rejects(restore);
      state.mode = "";
      state.head = 20;
      assert.deepEqual(await restore(), { id: "m17", version: 19, head: 20, restoredFrom: 17 });
      assert.equal(state.posts.length, 1);
    });
  });
  test(kind + " history: another writer or library switch cannot authorize this recovery", async () => {
    for (const mode of ["peer", "stale", "switch", "switched-after"]) {
      await run(kind, async ({ state, restore }) => {
        state.mode = mode;
        if (mode === "stale") state.head = 19;
        await assert.rejects(restore);
        assert.equal(state.posts.length, mode === "peer" || mode === "switched-after" ? 1 : 0);
      });
    }
  });
}
