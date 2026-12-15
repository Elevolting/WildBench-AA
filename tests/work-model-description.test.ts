import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServerApp } from "../src/backend/server";
import { WorkStore } from "../src/backend/work-library/store";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { bindLibrary, joinedHeaders } from "../src/app/builder/work-session-headers";
import { saveModelDescription, type ModelOperation } from "../src/app/builder/joined-model-description";
import { customModel, parseCustomData, serializeCustomData } from "../src/shared/model-card-records";
import { apiPrefix } from "../src/shared/import-api";
import { itemsRoute, normalizeDocument, readAsset, type Item } from "../src/shared/work-items";
import { workClient } from "../src/app/builder/studio/work-client";

const id = "workspace-models";
const main = customModel({ name: "流云", provider: "松", details: { version: "2", description: "甲", purpose: "图像" } });
const peer = customModel({ name: "流云", provider: "竹", details: { description: "对照" } });
function document(description: string | null = "甲", variant = "") {
  const target = variant === "rename" ? customModel({ ...main, name: "山云" }) : main;
  const model = { ...target, details: { ...target.details, description: description ?? undefined,
    purpose: variant === "elsewhere" ? "数据" : "图像" } };
  const models = variant === "remove" ? [peer] : [peer, model];
  const data = { models, colors: { '["竹","流云"]': "#112233" },
    descriptions: { [variant === "override" ? main.id : "guide"]: { summary: "只读内置卡" } } };
  return normalizeDocument("asset", JSON.stringify({ modelLibrary: serializeCustomData(data),
    name: "工作库模型卡", color: "#475569", logo: null }));
}

function fixture(t: TestContext, mode = "") {
  const dir = mkdtempSync(join(tmpdir(), "model-description-"));
  const db = new WorkStore(dir);
  const app = createServerApp({ version: "test", buildId: "model" }, null, db);
  const library = libraryIdentity(db).id, original = globalThis.fetch;
  t.after(() => {
    bindLibrary();
    globalThis.fetch = original;
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  bindLibrary(library);
  const api = async (url: RequestInfo | URL, init?: RequestInit) => app.request(String(url), init);
  globalThis.fetch = api;
  const put = (baseVersion: number, value: string, operationId: string = crypto.randomUUID()) =>
    db.save({ id, baseVersion, operationId, body: { id, kind: "asset", document: value, catalogRemoved: false } });
  put(0, document(null, "remove"));
  const initial = put(1, document(mode === "empty" ? null : "甲", mode)).snapshot;
  const op: ModelOperation = { id, library, operationId: crypto.randomUUID(), baseVersion: 2 };
  const second: ModelOperation = { ...op, operationId: crypto.randomUUID(),
    previous: { baseVersion: 2, operationId: op.operationId } };
  const submit = () => saveModelDescription(op, main.id, "甲", "乙");
  const body = (item: Item) => parseCustomData(readAsset(item.body.document).modelLibrary!);
  return { dir, db, api, put, op, second, submit, initial, body };
}

test("model: interrupted save to the existing default card, same-name control, one immutable command", async t => {
  const { submit, api, db, op, body } = fixture(t);
  const wires: string[] = [];
  globalThis.fetch = async (url, init) => {
    if (init?.method === "PUT") {
      wires.push(String(init.body));
      if (wires.length <= 2) throw new TypeError("not sent");
    }
    return api(url, init);
  };
  await assert.rejects(submit(), /核对模型卡回执/);
  assert.equal(db.get(id)!.version, 2);
  const change = await submit();
  assert.equal(change.after.version, 3);
  assert.equal(change.after.body.document, document("乙"));
  assert.deepEqual(body(change.after).models.map(m => m.details?.description), ["对照", "乙"]);
  assert.deepEqual((await submit()).after, change.after);
  assert.equal(wires.length, 3);
  assert.equal(new Set(wires).size, 1);
  assert.equal(JSON.parse(wires[0]).operationId, op.operationId);
});

test("model: a missing description is distinct from the string 'null'; clearing it keeps other fields", async t => {
  const { op, second } = fixture(t, "empty");
  assert.equal((await saveModelDescription(op, main.id, null, "null")).after.body.document, document("null"));
  const back = await saveModelDescription({ ...second, baseVersion: 3 }, main.id, null, null, "null");
  assert.equal(back.after.body.document, document(null));
  assert.equal(back.after.version, 4);
});

for (const mode of ["control", "same", "other", "recreated", "trash", "unknown", "unproven", "switched"] as const) {
  test("model: late first success must identify the original active catalog: " + mode, async t => {
    const { api, db, put, submit, op } = fixture(t);
    let writes = 0, checks = 0, headReads = 0;
    globalThis.fetch = async (url, init) => {
      const response = await api(url, init);
      if (init?.method === "PUT") {
        assert.equal(response.status, 200);
        assert.equal(++writes, 1);
        if (mode === "same") put(3, document("丙"));
        if (mode === "other") put(3, document("乙", "elsewhere"));
        if (mode === "recreated") {
          put(3, document(null, "remove"));
          put(4, document("乙")); // Even the same ID and same text do not prove continuity.
        }
        if (mode === "trash") db.trash(id, 3, true);
      } else if (writes && String(url) === apiPrefix + itemsRoute + "/" + id) {
        assert.equal(init?.method, "GET");
        assert.equal(checks, 1);
        headReads++;
      } else if (writes) {
        assert.equal(String(url), apiPrefix + itemsRoute + "/" + id + "/receipt");
        const headers = new Headers(init?.headers);
        assert.equal(headers.get("X-WildBench-Operation"), op.operationId);
        assert.equal(headers.get("X-WildBench-Receipt-Kind"), "model");
        assert.equal(headers.get("X-WildBench-Library"), op.library);
        checks++;
        if (mode === "switched") bindLibrary("elsewhere");
        if (mode === "unknown") return new Response(null, { status: 503 });
        if (mode === "unproven") return Response.json({ version: 3, acceptedVersion: null });
      }
      return response;
    };
    if (mode === "control") assert.deepEqual((await submit()).after, db.get(id));
    else if (mode === "same" || mode === "other" || mode === "recreated") {
      await assert.rejects(submit(), mode === "recreated" ? /简介已写入 v3，模型库已到 v5/ : /简介已写入 v3，模型库已到 v4/);
    } else await assert.rejects(submit(), /核对|切换/);
    assert.equal(writes, 1);
    assert.equal(checks, 1);
    assert.equal(headReads, mode === "control" ? 1 : 0);
    const current = db.get(id)!;
    assert.equal(current.version, mode === "recreated" ? 5 : ["same", "other", "trash"].includes(mode) ? 4 : 3);
    assert.ok(typeof current.body.document === "string");
    const saved = parseCustomData(readAsset(current.body.document).modelLibrary!);
    assert.deepEqual(saved.models.map(m => m.details?.description), ["对照", mode === "same" ? "丙" : "乙"]);
    globalThis.fetch = async (url, init) => {
      assert.notEqual(init?.method, "PUT");
      return api(url, init);
    };
    if (["control", "unknown", "unproven"].includes(mode)) assert.deepEqual((await submit()).after, current);
    else await assert.rejects(submit());
    assert.deepEqual(db.get(id), current);
  });
}

for (const mode of ["lost", "stale", "trash", "cas"] as const) {
  test("model: old ACK cannot confirm another head: " + mode, async t => {
    const { api, db, put, submit } = fixture(t);
    let count = 0;
    globalThis.fetch = async (url, init) => {
      if (init?.method !== "PUT") return api(url, init);
      count++;
      if (mode === "cas") put(2, document("甲", "elsewhere"));
      const response = await api(url, init);
      if (mode === "cas") return response;
      if (count === 1 && mode === "stale") put(3, document("乙", "elsewhere"));
      if (count === 1 && mode === "trash") db.trash(id, 3, true);
      if (count === 1 || mode === "lost") throw new TypeError("lost");
      return response;
    };
    if (mode === "lost") {
      assert.equal((await submit()).after.version, 3);
      assert.equal((await submit()).after.version, 3);
    } else {
      await assert.rejects(submit());
      await assert.rejects(submit());
    }
    assert.equal(count, mode === "cas" ? 1 : 2);
    assert.equal(db.get(id)!.version, mode === "stale" || mode === "trash" ? 4 : 3);
  });
}

for (const mode of ["absent", "ours", "peer", "peer-same", "peer-other", "recreated", "renamed", "broken", "mixed"] as const) {
  test("model: explicitly correct an unacknowledged description without crossing generations: " + mode, async t => {
    const { api, op, second, db, put } = fixture(t);
    if (mode === "ours" || mode === "broken" || mode === "mixed") put(2, document("乙"), op.operationId);
    if (mode === "peer") put(2, document("丙"));
    if (mode === "peer-same") put(2, document("乙"));
    if (mode === "peer-other") put(2, document("甲", "elsewhere"));
    if (mode === "renamed") put(2, document("甲", "rename"));
    if (mode === "recreated") { put(2, document(null, "remove")); put(3, document()); }
    let writes = 0;
    const before = db.get(id);
    globalThis.fetch = async (url, init) => {
      if (init?.method === "PUT") writes++;
      if (String(url).endsWith("/receipt")) {
        if (mode === "broken") return new Response(null, { status: 404 });
        if (mode === "mixed") return Response.json({ version: 4, acceptedVersion: 3 });
      }
      return api(url, init);
    };
    const replay = () => saveModelDescription(second, main.id, "甲", "甲", "乙");
    if (mode === "absent" || mode === "ours") {
      const done = await replay();
      assert.equal(done.after.version, mode === "ours" ? 4 : 2);
      assert.equal(done.after.body.document, document());
      assert.deepEqual((await replay()).after, done.after);
      assert.equal(writes, mode === "ours" ? 1 : 0);
    } else {
      await assert.rejects(replay());
      assert.deepEqual(db.get(id), before);
      assert.equal(writes, 0);
    }
  });
}

test("model: exact model receipt does not authorize a legacy source, provider or different library", async t => {
  const { dir, db, api, op, put, submit } = fixture(t);
  put(2, document("乙"), op.operationId);
  const input = { source: "synthetic-cards", entries: [
    { key: "wildbench-custom-models-v1", raw: readAsset(document()).modelLibrary! },
  ] };
  const batch = await workClient.commit(input, (await workClient.preview(input)).planId);
  const legacy = batch.rows[0].id;
  const provider = "workspace-provider-xy";
  db.save({ id: provider, baseVersion: 0, operationId: "provider-op",
    body: { id: provider, kind: "asset", document: JSON.stringify({ name: "P", color: "#123456", logo: null }) } });
  const file = join(dir, "workspace.sqlite"), bytes = readFileSync(file);
  const headers = { ...joinedHeaders(), "X-WildBench-Operation": op.operationId, "X-WildBench-Receipt-Kind": "model" };
  const lookup = (key: string, extra: Record<string, string> = {}) => api(apiPrefix + itemsRoute + "/" + key + "/receipt",
    { headers: { ...headers, ...extra } });
  assert.deepEqual(await (await lookup(id)).json(), { version: 3, acceptedVersion: 3 });
  assert.equal((await lookup(id, { "X-WildBench-Receipt-Kind": "asset" })).status, 400);
  assert.equal((await lookup(id, { "X-WildBench-Library": "other" })).status, 409);
  assert.equal((await lookup(id, { "X-WildBench-Receipt-Kind": "chart" })).status, 404);
  for (const other of [legacy, provider]) {
    assert.equal((await lookup(other)).status, 404);
    await assert.rejects(saveModelDescription({ ...op, id: other }, main.id, "甲", "乙"));
  }
  await assert.rejects(saveModelDescription(op, peer.id, "甲", "乙"));
  bindLibrary();
  await assert.rejects(submit(), /已切换/);
  assert.deepEqual(readFileSync(file), bytes);
});

test("model: refuse an overridden description or incompatible payload without touching the collection", async t => {
  const { op, submit, initial, db } = fixture(t, "override");
  await assert.rejects(submit());
  await assert.rejects(saveModelDescription(op, main.id, "甲", ""));
  await assert.rejects(saveModelDescription(op, main.id, "甲", "乙", "丙"));
  assert.deepEqual(db.get(id), initial);
});
