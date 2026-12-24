import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServerApp } from "../src/backend/server";
import { WorkStore } from "../src/backend/work-library/store";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { decodeLegacy } from "../src/backend/work-library/legacy";
import { apiPrefix } from "../src/shared/import-api";
import { itemsRoute, normalizeDocument } from "../src/shared/work-items";
import { parseCustomData, serializeCustomData } from "../src/shared/model-card-records";
import { actionSource, prepareAction, updateCustomModelDescription } from "../src/app/builder/custom-models";
import { catalogState, closeCatalog, openCatalog, refreshCatalog, undoCatalog } from "../src/app/builder/joined-catalog";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { readActions } from "../src/app/builder/_catalog/action-recovery";
import { sampleHeaders } from "../src/shared/work-library";

function setup(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), "legacy-model-only-"));
  const db = new WorkStore(directory);
  const app = createServerApp({ version: "sample", buildId: "legacy-receipt" }, null, db);
  const library = libraryIdentity(db).id;
  t.after(() => { db.close(); rmSync(directory, { recursive: true, force: true }); });
  const card = { provider: "甲", name: "风", details: { purpose: "原用途" } };
  const legacy = { key: "wildbench-custom-models-v1", raw: JSON.stringify([card]) };
  const provider = { key: "aa-builder-custom-providers-v1",
    raw: JSON.stringify({ "甲": { name: "甲", color: "#783596", logo: null } }) };
  const migrate = (entries: typeof legacy[], source = "合成") => {
    const input = decodeLegacy({ source, entries });
    return db.migrate(input, db.preview(input).planId);
  };
  const first = migrate([legacy]);
  const batch = first.batchId, id = first.rows[0].id, operation = crypto.randomUUID();
  const headers = { ...sampleHeaders, "X-WildBench-Library": library, "Content-Type": "application/json" };
  const path = apiPrefix + itemsRoute + "/";
  const body = { ...db.get(id)!.body, document: normalizeDocument("asset", JSON.stringify({ name: "模型库",
    color: "#475569", logo: null, modelLibrary: JSON.stringify([{ ...card, details: { purpose: "新用途" } }]) })) };
  const receipt = (batchId = batch, item = id, token: string = operation, kind = "migrated-model") =>
    app.request(path + item + "/receipt", { headers: { ...headers,
      "X-WildBench-Receipt-Kind": kind, "X-WildBench-Operation": token, "X-WildBench-Migration-Batch": batchId } });
  const submit = (modelBatch = batch) => app.request(path + id, { method: "PUT", headers,
    body: JSON.stringify({ operationId: operation, baseVersion: 1, body, modelBatch }) });
  return { db, app, library, migrate, legacy, provider, id, batch, operation, headers, path, body, receipt, submit };
}

test("migrated card: verified active receipt, CAS and idempotent replay, no source disclosure", async t => {
  const { db, id, batch, legacy, receipt, submit } = setup(t);
  assert.deepEqual(await (await receipt()).json(), { version: 1, acceptedVersion: null });
  assert.equal((await submit()).status, 200);
  assert.deepEqual(await (await receipt()).json(), { version: 2, acceptedVersion: 2 });
  const replay = await submit();
  assert.equal((await replay.json()).replayed, true);
  assert.equal(db.get(id)?.version, 2);
  assert.equal(db.raw(batch).records[0].raw, legacy.raw);
  db.trash(id, 2, true);
  assert.equal((await receipt()).status, 404);
  db.trash(id, 3, false);
  assert.deepEqual(await (await receipt()).json(), { version: 4, acceptedVersion: 2 });
});

test("migrated card: selection rollback between preflight and write never mutates the surviving owner", async t => {
  const { db, migrate, legacy, provider, id, receipt, submit } = setup(t);
  const alias = migrate([legacy, provider]);
  assert.equal(alias.rows[0].status, "duplicate");
  assert.equal(alias.rows[0].id, id);
  assert.equal((await receipt(alias.batchId)).status, 200);
  db.rollback(alias.batchId);
  assert.equal((await receipt(alias.batchId)).status, 404);
  const stale = await submit(alias.batchId);
  assert.equal(stale.status, 409);
  assert.deepEqual(await stale.json(), { error: "VERSION_CONFLICT" });
  assert.equal(db.get(id)?.version, 1);
  assert.equal((await submit()).status, 200);
  assert.equal(db.get(id)?.version, 2);
});

test("migrated card: reject wrong scope, named provider, wrong batch and operation, require joined library", async t => {
  const { db, app, id, batch, operation, receipt, submit, migrate, provider, legacy, path, headers, body } = setup(t);
  const vendors = migrate([provider]);
  const other = migrate([legacy], "另一个来源");
  for (const result of [receipt(vendors.batchId, vendors.rows[0].id), receipt(batch, "workspace-models"),
    receipt(batch, id, operation, "model"), receipt(other.batchId), receipt(batch, id, "studio-asset-edit-" + operation)]) {
    assert.equal((await result).status, 404);
  }
  assert.equal((await submit(other.batchId)).status, 409);
  const response = await app.request(path + id + "/receipt", { headers: { ...sampleHeaders,
    "X-WildBench-Operation": operation, "X-WildBench-Receipt-Kind": "migrated-model", "X-WildBench-Migration-Batch": batch } });
  assert.equal(response.status, 403);
  const missing = await app.request(path + id + "/receipt", { headers: { ...headers,
    "X-WildBench-Operation": operation, "X-WildBench-Receipt-Kind": "migrated-model" } });
  assert.equal(missing.status, 400);
  const unbound = await app.request(path + id, { method: "PUT", headers: { ...sampleHeaders, "Content-Type": "application/json" },
    body: JSON.stringify({ operationId: operation, body, baseVersion: 1, modelBatch: batch }) });
  assert.equal(unbound.status, 403);
  assert.equal(db.get(id)?.version, 1);
});

test("migrated card: stale renderer after rollback and identical reimport cannot reuse id or receipt", async t => {
  const { db, migrate, legacy, id, batch, receipt, submit } = setup(t);
  db.rollback(batch);
  const replacement = migrate([legacy]);
  assert.notEqual(replacement.rows[0].id, id);
  assert.equal((await receipt()).status, 404);
  assert.equal((await submit()).status, 409);
  assert.equal(db.get(replacement.rows[0].id)?.version, 1);
  assert.equal((await receipt(replacement.batchId, replacement.rows[0].id)).status, 200);
});

async function joined(t: TestContext) {
  const data = setup(t);
  const { app, db, id, batch, library } = data;
  const kv = new Map<string, string>();
  const localStorage = { getItem: (key: string) => kv.get(key) ?? null, setItem: (key: string, raw: string) => kv.set(key, raw),
    key: (i: number) => Array.from(kv.keys())[i], get length() { return kv.size; }, removeItem: (key: string) => kv.delete(key) };
  for (const [key, value] of Object.entries({ window: new EventTarget(), localStorage })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, key, old);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  const saved = globalThis.fetch, sends: string[] = [];
  const request: typeof fetch = async (url, init) => {
    if (init?.method === "PUT") {
      const { modelBatch, operationId } = JSON.parse(String(init.body));
      assert.equal(modelBatch, batch);
      sends.push(operationId);
    }
    return app.request(String(url), init);
  };
  t.after(() => { closeCatalog(); bindLibrary(); globalThis.fetch = saved; });
  globalThis.fetch = request;
  bindLibrary(library);
  await openCatalog(library);
  await refreshCatalog(batch);
  const [model] = parseCustomData(catalogState()!.models).models;
  const source = actionSource(model)!;
  const next = { summary: "本次简介", useCase: "本次用途" };
  const file = prepareAction(source, { kind: "text", ...next })!;
  const submitText = () => updateCustomModelDescription(model, next, file);
  function recreate() {
    const current = db.get(id)!;
    const document = JSON.stringify({ ...JSON.parse(String(current.body.document)),
      modelLibrary: serializeCustomData({ models: [], colors: {}, descriptions: {} }) });
    db.save({ id, baseVersion: current.version, operationId: crypto.randomUUID(), body: { ...current.body, document } });
    db.save({ id, baseVersion: current.version + 1, operationId: crypto.randomUUID(), body: current.body });
  }
  return { ...data, source, file, request, submitText, recreate, sends };
}

test("migrated card: original batch and same-name re-creation survive stale text submit and cold read", async t => {
  const { db, id, batch, library, sends, migrate, legacy, provider, source, file, submitText, recreate } = await joined(t);
  const alias = migrate([legacy, provider]);
  await refreshCatalog(alias.batchId);
  assert.throws(() => prepareAction(source, file.entry.change), /已切换/);
  await assert.rejects(submitText());
  assert.equal(readActions(library, id, alias.batchId).files.length, 0);
  await refreshCatalog(batch);
  const before = db.get(id)!.body;
  recreate();
  await assert.rejects(submitText());
  assert.equal(sends.length, 0);
  assert.deepEqual(db.get(id)?.body, before);
  closeCatalog();
  await openCatalog(library);
  await refreshCatalog(batch);
  assert.deepEqual(readActions(library, id, batch).files, [file]);
  assert.equal(catalogState()?.version, 3);
  assert.equal(sends.length, 0);
});

test("migrated card: lost text reply reconciles once; old Undo cannot mutate an identical re-created card", async t => {
  const { db, id, request, sends, submitText, recreate, file } = await joined(t);
  globalThis.fetch = async (url, init) => {
    const reply = await request(url, init);
    if (init?.method === "PUT") throw new Error("synthetic lost");
    return reply;
  };
  await submitText();
  globalThis.fetch = request;
  assert.equal(db.get(id)?.version, 2);
  assert.deepEqual(sends, [file.entry.operationId]);
  const applied = db.get(id)!.body;
  recreate();
  await assert.rejects(undoCatalog());
  assert.deepEqual(db.get(id)?.body, applied);
  assert.equal(db.get(id)?.version, 4);
  assert.equal(sends.length, 1);
  assert.equal(catalogState()?.undo, undefined);
});

test("migrated card: intercepted after read, one stale CAS, no new operation", async t => {
  const { db, id, request, sends, submitText, recreate, file } = await joined(t);
  const original = db.get(id)!.body;
  globalThis.fetch = async (url, init) => {
    if (init?.method === "PUT" && !sends.length) recreate();
    return request(url, init);
  };
  await assert.rejects(submitText());
  await assert.rejects(submitText());
  assert.equal(db.get(id)?.version, 3);
  assert.deepEqual(db.get(id)?.body, original);
  assert.deepEqual(sends, [file.entry.operationId]);
});

test("migrated card: refreshed empty catalog must not reroute a retained Undo to provider writes", async t => {
  const { db, id, batch, sends, submitText } = await joined(t);
  await submitText();
  assert.equal(db.get(id)?.version, 2);
  db.trash(id, 2, true);
  await refreshCatalog(batch);
  assert.equal(catalogState()?.modelId, "");
  assert.equal(catalogState()?.undo, undefined);
  db.trash(id, 3, false);
  const restored = db.get(id);
  assert.equal(restored?.version, 4);
  await undoCatalog();
  assert.equal(catalogState()?.undo, undefined);
  assert.deepEqual(db.get(id), restored);
  assert.equal(sends.length, 1);
});
