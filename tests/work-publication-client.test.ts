import assert from "node:assert/strict";
import { test } from "node:test";
import { storageDigest } from "../src/app/builder/storage-receipts";
import { publicationClient } from "../src/app/builder/studio/work-publication-client";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import type { WorkSummary } from "../src/shared/work-library";

const library = "sample102";
const work: WorkSummary = { id: "shared-name", title: "同名", kind: "matrix", count: 2, updatedAt: "2026-09-08T12:23:45Z",
  lastOpened: null, version: 18, trashed: false };
const path = "/api/v1/work-items/shared-name/publications";
const snapshot = {
  schema: 1, kind: "matrix", title: "同名", mode: "normalized", completeOnly: false,
  columns: [
    { id: "score", label: "质量", format: "number", unit: "pts", better: "higher", role: "score", weight: 50, range: { min: 0, max: 80 } },
    { id: "time", label: "耗时", format: "number", unit: "ms", better: "lower", role: "score", weight: 50, range: { min: 10, max: 10 } },
  ],
  rows: [
    { id: "max", name: "A", provider: "Mock", values: [80, 10], participants: [true, true], measured: 2, possible: 2, weightedScore: 100 },
    { id: "low", name: "A", provider: "Mock", values: [0, null], participants: [true, false], measured: 1, possible: 2, weightedScore: 0 },
  ],
};

async function run(action: (client: ReturnType<typeof publicationClient>, state: {
  mode: string; calls: string[]; active: boolean; posts: string[];
}) => Promise<void>) {
  const state = { mode: "", calls: [] as string[], active: true, posts: [] as string[] };
  const previous = globalThis.fetch;
  bindLibrary(library);
  globalThis.fetch = async (url, options) => {
    const method = options?.method ?? "GET";
    state.calls.push(method + " " + url);
    if (method === "POST") state.posts.push(String(options?.body) + ":" + new Headers(options?.headers).get("X-WildBench-Library"));
    assert.equal(new Headers(options?.headers).get("X-WildBench-Library"), library);
    if (method === "POST") {
      assert.equal(url, path);
      if (state.mode === "ack") throw new Error("lost receipt");
      if (state.mode === "peer") return new Response(null, { status: 409 });
      if (state.mode === "switch") bindLibrary("switched");
      return Response.json({});
    }
    if (url === path) return Response.json({ library, id: work.id, versions: state.mode === "index" ? [17, 18] : [18, 17] });
    const version = Number(String(url).split("/").pop());
    const body = structuredClone(snapshot);
    if (state.mode === "score") body.rows[0].weightedScore = 99;
    if (state.mode === "closed") state.active = false;
    const digest = await storageDigest(JSON.stringify(body));
    if (state.mode === "tamper") body.rows.reverse();
    return Response.json({ library, id: state.mode === "other" ? "sibling" : work.id,
      version: state.mode === "stale" ? 16 : version, digest, snapshot: body });
  };
  try { await action(publicationClient(library, work, () => state.active), state); }
  finally { bindLibrary(); globalThis.fetch = previous; }
}

test("matrix publications: read an exact historical list and verify raw zero, missing and recomputed scores", async () => {
  await run(async (client, state) => {
    assert.deepEqual(await client.list(), [18, 17]);
    assert.deepEqual((await client.read(17)).snapshot, snapshot);
    assert.deepEqual(state.calls, ["GET " + path, "GET " + path + "/17"]);
    await assert.rejects(client.read(19));
    assert.equal(state.calls.length, 2);
  });
});

test("matrix publications: bad index, stale or swapped identity, tampering, wrong verified score or late result", async () => {
  await run(async (client, state) => {
    state.mode = "index";
    await assert.rejects(client.list());
    for (const mode of ["other", "stale", "tamper", "score", "closed"]) {
      state.mode = mode;
      await assert.rejects(client.read(17));
    }
    assert.equal(state.calls.length, 6);
  });
});

test("matrix publications: a lost acknowledgement only causes an exact readback, never another POST", async () => {
  await run(async (client, state) => {
    state.mode = "ack";
    assert.deepEqual((await client.save()).snapshot, snapshot);
    assert.deepEqual(state.calls, ["POST " + path, "GET " + path + "/18"]);
    assert.deepEqual(state.posts, [JSON.stringify({ baseVersion: 18 }) + ":" + library]);
  });
});

test("matrix publications: conflict and changed library never authorize a different work or another write", async () => {
  await run(async (client, state) => {
    state.mode = "peer";
    await assert.rejects(client.save());
    state.mode = "switch";
    await assert.rejects(client.save());
    await assert.rejects(client.save());
    assert.deepEqual(state.calls, ["POST " + path, "POST " + path]);
  });
});
