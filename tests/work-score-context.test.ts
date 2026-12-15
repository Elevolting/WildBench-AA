import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { figurePresets } from "../src/shared/figure-style";
import { defaultPresentation } from "../src/shared/ranking-presentation";
import { createServerApp } from "../src/backend/server";
import { WorkStore } from "../src/backend/work-library/store";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { apiPrefix } from "../src/shared/import-api";
import { sampleHeaders, workRoute, validateBoard } from "../src/shared/work-library";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import type { LeaderboardStorage } from "../src/app/builder/leaderboard-storage";
import { editRankingRow, editStudioRanking } from "../src/app/builder/studio/_ranking/studio-ranking-session";
import { keepRecovery, openRecovery, readRecoveryExcerpt, readVerifiedScoreExcerpt, verifyColorDraft }
  from "../src/app/builder/studio/_ranking/studio-small-recovery";

function setup(t: TestContext, before = 0, after = 61.875, alreadyMeasured = false) {
  const oldFetch = globalThis.fetch, oldLocal = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const dir = mkdtempSync(join(tmpdir(), "wb-score-"));
  const db = new WorkStore(dir);
  const library = libraryIdentity(db).id;
  const app = createServerApp({ version: "test", buildId: "score-context" }, null, db);
  const local = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (name: string) => local.get(name) ?? null, setItem: (name: string, raw: string) => local.set(name, raw),
  } });
  bindLibrary(library);
  t.after(() => {
    globalThis.fetch = oldFetch;
    if (oldLocal) Object.defineProperty(globalThis, "localStorage", oldLocal);
    else Reflect.deleteProperty(globalThis, "localStorage");
    bindLibrary();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const id = "ranking-A", row = "specific-row", metric = "F1 综合分";
  const body = { id, updatedAt: "2026-12-11T04:15:23.777Z", customColors: {},
    dataset: { title: "Private title", metric, source: "Vault", sourceUrl: "https://example.invalid/private",
      costLabel: "USD/Token", models: [
        { rowId: row, name: "Twin", provider: "Quay", score: before, cost: null, publicApi: null,
          ...(alreadyMeasured ? { originalMeasurement: { score: 7.875, cost: null, source: "Vault", sourceUrl: "#" } } : {}) },
        { rowId: "another", name: "Twin", provider: "Hidden", score: 12.25, cost: 0, publicApi: null },
      ] } };
  const save = (key: string, version: number, data = body) => db.save({ id: key,
    baseVersion: version, body: { ...data, id: key }, operationId: crypto.randomUUID() });
  save(id, 0);
  save("ranking-B", 0, { ...body, dataset: { ...body.dataset, metric: "Another" } });
  const head = { id, version: 1, body };
  const storage = { identity: { id: library }, snapshot: () => head } as unknown as LeaderboardStorage;
  const draft = editStudioRanking(body, new Map(), { models: editRankingRow(body.dataset, row, { score: after }) });
  const item = keepRecovery(storage, draft)!;
  assert.ok(item.raw);
  const { context } = JSON.parse(JSON.parse(item.raw)[1]);
  const next = { ...body, dataset: { ...body.dataset, metric: "Time (ms)", models: [...body.dataset.models].reverse() } };
  const update = () => { save(id, 1, next); head.version = 2; head.body = next; };
  const path = apiPrefix + workRoute + "/" + id + "/history/1/score-context";
  const headers = { ...sampleHeaders, "X-WildBench-Library": library, "X-WildBench-Score-Row": row,
    "X-WildBench-Score-Context": context };
  const calls: string[] = [];
  globalThis.fetch = async (url, init) => {
    calls.push(String(url));
    assert.equal(init?.method ?? "GET", "GET");
    assert.equal(String(url), path);
    assert.equal(init?.cache, "no-store");
    assert.deepEqual(init?.headers, headers);
    return app.request(String(url), init);
  };
  const verified = () => readVerifiedScoreExcerpt(storage, id, item);
  const bytes = () => readFileSync(join(dir, "workspace.sqlite"));
  return { app, db, library, id, row, metric, storage, head, body, draft, item, local, update, path, headers,
    calls, verified, bytes, save };
}

for (const [before, after] of [[0, 61.875], [62.375, 0]]) {
  test("only the real old metric and matching score; no data writes " + before + " -> " + after, async t => {
    const { id, storage, item, row, metric, calls, verified, update, local, bytes, path, head } = setup(t, before, after);
    update();
    const database = bytes(), keys = [...local];
    assert.throws(() => openRecovery(storage, id, item), /指标/);
    const plain = readRecoveryExcerpt(storage, id, item);
    assert.deepEqual(calls, []);
    const result = await verified();
    assert.deepEqual(calls, [path]);
    assert.deepEqual(result, { ...plain, originalMetric: metric, metricSource: "work-library-history" });
    assert.deepEqual(JSON.parse(JSON.stringify(result.changes)), [
      { row, field: "score", before, after }, { row, field: "originalMeasurement", after: { score: before, cost: null } },
    ]);
    assert.doesNotMatch(JSON.stringify(result), /Time|Private|Quay|Twin|Hidden|USD|Vault|private|operationId|12\.25/);
    assert.deepEqual([...local], keys);
    assert.deepEqual(bytes(), database);
    assert.equal(head.body.dataset.metric, "Time (ms)");
  });
}

test("a single score change without generated measurement stays a one-cell excerpt", async t => {
  const { row, metric, update, verified } = setup(t, 6, 8, true);
  update();
  const result = await verified();
  assert.equal(result.originalMetric, metric);
  assert.deepEqual(result.changes, [{ row, field: "score", before: 6, after: 8 }]);
});

test("point lookup requires the selected library, active original ranking, row, context and decimal version", async t => {
  const { app, db, id, row, metric, body, library, path, headers, bytes, update } = setup(t);
  update();
  const baseline = bytes();
  const get = (args: Record<string, string>, url = path) => app.request(url, { headers: args });
  const ok = await get(headers);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("Cache-Control"), "no-store");
  assert.equal(ok.headers.get("X-WildBench-Head-Version"), "2");
  assert.equal(ok.headers.get("X-WildBench-Library"), library);
  assert.deepEqual(await ok.json(), { id, row, baseVersion: 1, metric, score: 0 });
  for (const [bad, status] of [
    [{ ...sampleHeaders }, 403],
    [{ ...headers, "X-WildBench-Sample": "" }, 403],
    [{ ...headers, "X-WildBench-Library": crypto.randomUUID() }, 409],
    [{ ...headers, "Sec-Fetch-Site": "cross-site" }, 403],
    [{ ...headers, "X-WildBench-Score-Context": "fffffffff" }, 400],
    [{ ...headers, "X-WildBench-Score-Context": "1" }, 404],
    [{ ...headers, "X-WildBench-Score-Row": "unknown" }, 404],
    [{ ...headers, "X-WildBench-Score-Row": "another" }, 404],
    [{ ...headers, "X-WildBench-Score-Row": "x".repeat(81) }, 400],
    [{ ...headers, "X-WildBench-Score-Row": "a,b" }, 400],
  ] as const) assert.equal((await get(bad)).status, status);
  for (const value of ["0", "1.0", "01", "-1", "9007199254740992"]) {
    assert.equal((await get(headers, path.replace("/1/", "/" + value + "/"))).status, 400);
  }
  for (const url of [path.replace("/1/", "/2/"), path.replace("/1/", "/3/"),
    path.replace(id, "ranking-B"), path.replace(id, "missing"), path.replace("work-library", "work-items")]) {
    assert.equal((await get(headers, url)).status, 404);
  }
  assert.equal((await get(headers, path + "?q=x")).status, 400);
  assert.deepEqual(bytes(), baseline);
  db.trash(id, 2, true);
  const trashed = bytes();
  assert.equal((await get(headers)).status, 404);
  assert.deepEqual(bytes(), trashed);
  assert.throws(() => validateBoard({ ...body, dataset: { ...body.dataset,
    models: [{ ...body.dataset.models[0], score: null }] } }, id));
});

test("mixed, cost-only, attempted and multirow changes stay local; no historical lookup", async t => {
  const { storage, id, row, body, draft, item, calls } = setup(t);
  const cost = editStudioRanking(body, new Map(), { models: editRankingRow(body.dataset, row, { cost: 0 }) });
  const mixed = editStudioRanking(body, new Map(), { ...draft.dataset, title: "Other" });
  const both = editStudioRanking(body, new Map(), { models: editRankingRow(draft.dataset, "another", { score: 9 }) });
  const costOnly = keepRecovery(storage, cost)!;
  assert.deepEqual(readRecoveryExcerpt(storage, id, costOnly).changes[0], { row, field: "cost", before: null, after: 0 });
  const prior = keepRecovery(storage, draft, undefined, { ...draft, recovery: item })!;
  for (const pending of [costOnly, keepRecovery(storage, mixed)!, keepRecovery(storage, both)!, prior]) {
    await assert.rejects(readVerifiedScoreExcerpt(storage, id, pending), /单行分数/);
  }
  assert.deepEqual(calls, []);
});

for (const mode of ["switch", "another-head", "updated", "removed", "changed", "wrong-score", "wrong-base",
  "wrong-row", "wrong-id", "wrong-lib", "wrong-header", "bad-metric", "leaked", "offline", "404"] as const) {
  test("never label an unverified score: " + mode, async t => {
    const { update, verified, head, local, bytes, calls, path } = setup(t);
    update();
    const before = bytes();
    const fetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      if (mode === "offline") throw new Error("offline");
      const reply = await fetch(url, init);
      const data = await reply.json();
      const headers = new Headers(reply.headers);
      const [name, raw] = [...local][0];
      switch (mode) {
        case "switch": bindLibrary(crypto.randomUUID()); break;
        case "another-head": head.id = "ranking-B"; break;
        case "updated": head.version++; break;
        case "removed": local.delete(name); break;
        case "changed": local.set(name, raw + " "); break;
        case "wrong-score": data.score = 1; break;
        case "wrong-base": data.baseVersion = 2; break;
        case "wrong-row": data.row = "another"; break;
        case "wrong-id": data.id = "ranking-B"; break;
        case "wrong-lib": headers.set("X-WildBench-Library", crypto.randomUUID()); break;
        case "wrong-header": headers.set("X-WildBench-Head-Version", "3"); break;
        case "bad-metric": data.metric = "file:///bad"; break;
        case "leaked": data.title = "private"; break;
        case "404": return new Response(null, { status: 404 });
      }
      return Response.json(data, { headers });
    };
    await assert.rejects(verified(), /原指标未知/);
    assert.deepEqual(bytes(), before);
    assert.deepEqual(calls, mode === "offline" ? [] : [path]);
    if (mode !== "removed") assert.equal(local.size, 1);
  });
}

function colorScenario(t: TestContext, unrelated = false) {
  const fixture = setup(t);
  const { storage, body, row, head, id, save, app, calls } = fixture;
  const draft = editStudioRanking(body, new Map(), { models: editRankingRow(body.dataset, row, { customColor: "#16663c" }) });
  const pending = keepRecovery(storage, draft)!;
  const overlay = { ...figurePresets[0].style, localOnly: true as const, rowColors: [{ id: row, color: "#ab306f" }] };
  const peer = { ...body, studioPresentation: { ...defaultPresentation, figureStyle: overlay },
    dataset: unrelated ? { ...body.dataset, title: "Peer title" } : body.dataset };
  save(id, 1, peer);
  head.version = 2;
  head.body = peer;
  const cold = openRecovery(storage, id, pending);
  const url = apiPrefix + workRoute + "/" + id + "/history/1/color-context";
  let headers: Record<string, string> = {};
  globalThis.fetch = async (path, init) => {
    calls.push(String(path));
    assert.equal(String(path), url);
    assert.equal(init?.method ?? "GET", "GET");
    assert.equal(init?.cache, "no-store");
    headers = init?.headers as Record<string, string>;
    return app.request(path, init);
  };
  const verify = () => verifyColorDraft(storage, id, pending, cold);
  return { ...fixture, verify, url, pending, getHeaders: () => headers };
}

test("read just the verified historical figure for a recovered color; no mixed or hidden board fields", async t => {
  const { verify, bytes, local, app, head, row, calls, url, getHeaders } = colorScenario(t);
  const before = bytes(), keys = [...local];
  const result = await verify();
  assert.deepEqual(calls, [url]);
  assert.equal(result.dataset.models[0].customColor, "#16663c");
  assert.equal(result.originalBoard.studioPresentation, undefined);
  const headers = getHeaders();
  const response = await app.request(url, { headers });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { id: head.id, baseVersion: 1, row, presentation: false, style: null });
  const invalidHeaders: Record<string, string>[] = [
    { "X-WildBench-Library": "" }, { "X-WildBench-Library": "NOT-THIS-LIBRARY" },
    { "X-WildBench-Head-Version": "3" }, { "X-WildBench-Color-Row": "another" },
    { "X-WildBench-Color-Context": "abc" },
  ];
  for (const patch of invalidHeaders) {
    assert.notEqual((await app.request(url, { headers: { ...headers, ...patch } })).status, 200);
  }
  assert.notEqual((await app.request(url + "?row=another", { headers })).status, 200);
  assert.notEqual((await app.request(url.replace("/1/", "/2/"), { headers })).status, 200);
  assert.deepEqual([...local], keys);
  assert.deepEqual(bytes(), before);
});

for (const reason of ["board changed", "response late", "wrong reply", "local cleared", "offline"]) {
  test("color recovery retains a separate delta when verification fails: " + reason, async t => {
    const { head, verify, bytes, local } = colorScenario(t, reason === "board changed");
    const before = bytes(), entries = [...local];
    const fetch = globalThis.fetch;
    globalThis.fetch = async (path, init) => {
      if (reason === "offline") throw new Error("network");
      const response = await fetch(path, init);
      if (reason === "response late") head.version++;
      if (reason === "local cleared") local.clear();
      if (reason === "wrong reply") return Response.json({ ...await response.json(), row: "another" }, { headers: response.headers });
      return response;
    };
    await assert.rejects(verify, /不能合成完整稿/);
    if (reason !== "local cleared") assert.deepEqual([...local], entries);
    assert.deepEqual(bytes(), before);
  });
}
