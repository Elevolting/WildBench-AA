import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { Hono } from "hono";
import { WorkStore, restore } from "../src/backend/work-library/store";
import { PackLibrary, packRoutes } from "../src/backend/work-library/pack";
import { sampleHeaders, parseSnapshot } from "../src/shared/work-library";
import { preserveMeasurement } from "../src/shared/score-measurement";
import { readDocumentJson } from "../src/shared/document-json";
import fixture from "./work-pack-synthetic.json";
import original from "../src/shared/catalog/example.json";

function open(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "work-packs-"));
  const path = join(root, "live");
  const store = new WorkStore(path);
  t.after(() => { store.close(); rmSync(root, { force: true, recursive: true }); });
  return { root, path, store };
}

test("packs: read-only source baseline, independent install/select/restart/rollback, archived edits and original measurements", t => {
  const { root, path, store } = open(t);
  const packs = new PackLibrary(store);
  const initial = packs.list();
  assert.equal(initial.items.length, 1);
  const exported = packs.export(initial.active);
  assert.deepEqual((exported as { dataset: unknown }).dataset, original);
  const baseline = packs.snapshot(initial.active);
  assert.equal(baseline.body.dataset.models[0].score, 65);
  const saved = store.save({ id: baseline.id, body: baseline.body, operationId: "initial", baseVersion: 0 });
  const copy = structuredClone(baseline.body);
  const row = copy.dataset.models[0];
  copy.dataset.models[0] = { ...preserveMeasurement(row, { ...row, score: 99 }, copy.dataset), rowId: row.rowId };
  store.save({ id: copy.id, body: copy, operationId: "manual", baseVersion: 1 });
  store.save({ id: "user", body: { id: "user", kind: "asset", document: '{"name":"自建"}' }, operationId: "asset", baseVersion: 0 });
  const before = readFileSync(join(path, "workspace.sqlite"));
  const added = packs.install(JSON.stringify(fixture));
  assert.ok(!added.bundled);
  assert.equal(packs.list().active, initial.active);
  assert.equal(packs.select(added.sha256, initial.active).active, added.sha256);
  const synthetic = packs.snapshot(added.sha256);
  assert.equal(synthetic.body.dataset.models[0].score, 74.375);
  assert.notEqual(synthetic.body.dataset.models[0].rowId, synthetic.body.dataset.models[1].rowId);
  assert.throws(() => packs.select(initial.active, initial.active), /刷新/);
  packs.close();
  const reopened = new PackLibrary(store);
  try {
    assert.equal(reopened.list().active, added.sha256);
    assert.deepEqual(reopened.snapshot(initial.active).body.dataset, baseline.body.dataset);
    assert.equal(reopened.select(initial.active, added.sha256).active, initial.active);
    assert.deepEqual(readFileSync(join(path, "workspace.sqlite")), before);
    assert.deepEqual(store.history(copy.id)[1], saved.snapshot);
    assert.deepEqual(store.get(copy.id)?.body, copy);
    assert.equal(copy.dataset.models[0].score, 99);
    assert.equal(copy.dataset.models[0].originalMeasurement?.score, 65);
    restore(store.backup(), join(root, "without-packs"));
    const restored = new WorkStore(join(root, "without-packs"), { create: false });
    try {
      assert.deepEqual(restored.get(copy.id)?.body, copy);
      assert.deepEqual(restored.get("user"), store.get("user"));
    } finally { restored.close(); }
  } finally { reopened.close(); }
});

test("packs: invalid hash, unknown version or same-version substitution never replace a pinned snapshot", t => {
  const { store } = open(t);
  const packs = new PackLibrary(store);
  try {
    const state = packs.list();
    const changed = structuredClone(fixture);
    changed.dataset.models[0].score += 1;
    assert.throws(() => packs.install(JSON.stringify(changed)), /SHA-256/);
    assert.throws(() => packs.select("not-found", state.active));
    assert.deepEqual(packs.list(), state);
    packs.install(JSON.stringify(fixture));
    packs.install(JSON.stringify(fixture));
    const payload: Record<string, unknown> = { ...changed };
    delete payload.sha256;
    const sha256 = createHash("sha256").update(JSON.stringify(payload, (_, v) =>
      v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v))
      .digest("hex");
    assert.throws(() => packs.install(JSON.stringify({ ...payload, sha256 })), /版本/);
    assert.equal(packs.list().items.length, 2);
    assert.deepEqual(packs.export(fixture.sha256), fixture);
  } finally { packs.close(); }
});

test("packs: Hono guarded routes, immutable local export and portable full ranking snapshot", async t => {
  const { store } = open(t);
  const app = new Hono().route("/packs", packRoutes(store));
  const headers = { ...sampleHeaders, "Content-Type": "application/json" };
  assert.equal((await app.request("/packs")).status, 403);
  assert.equal((await app.request("/packs", { headers: { ...headers, Origin: "https://example.org" } })).status, 403);
  const install = await app.request("/packs/install", { method: "POST", headers, body: JSON.stringify(fixture) });
  assert.equal(install.status, 200);
  const file = await app.request("/packs/" + fixture.sha256 + "/file", { headers });
  assert.equal(file.headers.get("cache-control"), "no-store");
  assert.deepEqual(await file.json(), fixture);
  const snapshot = await app.request("/packs/" + fixture.sha256 + "/snapshot", { headers });
  assert.equal(parseSnapshot(readDocumentJson(await snapshot.text())).body.dataset.models[0].score, 74.375);
  assert.equal(store.list().length, 0);
});
