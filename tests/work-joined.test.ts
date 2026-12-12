import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServerApp } from "../src/backend/server";
import { WorkStore, restore } from "../src/backend/work-library/store";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { apiPrefix } from "../src/shared/import-api";
import { sampleHeaders, workRoute } from "../src/shared/work-library";
import { type Item, readAsset } from "../src/shared/work-items";
import { defaultChartAppearance, readChartDocument } from "../src/shared/charts/chart-document";
import { parseCustomData } from "../src/shared/model-card-records";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { workClient, WorkConflict } from "../src/app/builder/studio/work-client";
import { saveJoinedChange, saveJoinedItem } from "../src/app/builder/joined-item";
import { catalogState, closeCatalog, openCatalog, refreshCatalog, undoCatalog } from "../src/app/builder/joined-catalog";
import { getCustomProvider, editCustomProvider } from "../src/app/builder/custom-logos";
import { addCustomModel, updateCustomModel } from "../src/app/builder/custom-models";

const build = { version: "test", buildId: "ordinary" };
const path = apiPrefix + workRoute;
const identityPath = path + "/internal/identity";
function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "ordinary-joined-"));
  const db = new WorkStore(join(dir, "isolated"));
  const app = createServerApp(build, null, db);
  const saved = globalThis.fetch;
  const realWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { value: new EventTarget(), configurable: true });
  const identity = libraryIdentity(db);
  bindLibrary(identity.id);
  globalThis.fetch = async (url, init) => {
    assert.equal(new Headers(init?.headers).get("X-WildBench-Library"), identity.id);
    return app.request(String(url), init);
  };
  t.after(() => {
    closeCatalog();
    bindLibrary();
    globalThis.fetch = saved;
    if (realWindow) Object.defineProperty(globalThis, "window", realWindow);
    else Reflect.deleteProperty(globalThis, "window");
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { db, app, identity, dir };
}

test("ordinary identity: opt in only, legacy ranking named identity, stale destination is rejected after restore", async t => {
  const { app, db, dir, identity } = setup(t);
  assert.equal((await app.request(identityPath)).status, 403);
  assert.equal((await createServerApp(build, null).request(identityPath, { headers: sampleHeaders })).status, 404);
  const response = await app.request(identityPath, { headers: sampleHeaders });
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(await response.json(), identity);
  db.save({ id: "identity", baseVersion: 0, operationId: "new", body: { id: "identity", dataset: { title: "ordinary" } } });
  const rank = await app.request(path + "/identity", { headers: sampleHeaders });
  assert.deepEqual(await rank.json(), db.get("identity"));
  const location = join(dir, "restored");
  restore(db.backup(), location);
  const copy = new WorkStore(location, { create: false });
  try {
    const other = createServerApp(build, null, copy);
    assert.notEqual(libraryIdentity(copy).id, identity.id);
    const headers = { ...sampleHeaders, "X-WildBench-Library": identity.id };
    for (const url of ["/work-items", "/work-library/identity", "/migrations", "/packs/sample"]) {
      const blocked = await other.request(apiPrefix + url, { headers });
      assert.equal(blocked.status, 409);
      assert.deepEqual(await blocked.json(), { error: "LIBRARY_CHANGED" });
    }
    assert.equal((await other.request(apiPrefix + "/work-items/new", { method: "PUT", headers, body: "{}" })).status, 409);
    assert.deepEqual(copy.list(), db.list());
  } finally { copy.close(); }
});

const chart = {
  kind: "column", title: "澄江", description: "合成测试数据", source: "独立构造", referenceUrl: "#",
  measures: ["甲", "乙"].map(label => ({ label, format: "number", better: "higher", scale: "linear", reversed: false })),
  rows: [[0, null], [2, 3]].map((values, i) => ({ name: "C" + i, provider: "雪", group: "样例", values })),
};
const render = (patch: object) => JSON.stringify({ ...chart, libraryAppearance: { ...defaultChartAppearance, ...patch } });

test("ordinary charts: concurrent appearance changes, no silent clobber, undo touches only one edit; zero and null survive", async t => {
  const { db } = setup(t);
  const id = "chart-lake";
  const empty: Item = { id, version: 0, body: { id, kind: "chart", document: "" } };
  const initial = await saveJoinedItem(empty, JSON.stringify(chart));
  const first = await saveJoinedChange(initial, render({ theme: "dark" }));
  const second = await saveJoinedChange(initial, render({ paletteMode: "distinct" }));
  assert.deepEqual(second.before, first.after);
  assert.equal(second.after.version, 3);
  assert.deepEqual(readChartDocument(second.after.body.document).appearance,
    { ...defaultChartAppearance, theme: "dark", paletteMode: "distinct" });
  await assert.rejects(saveJoinedItem(initial, render({ theme: "warm" })), WorkConflict);
  assert.equal(db.get(id)?.version, 3);
  const undo = await saveJoinedItem(first.after, first.before.body.document);
  assert.equal(undo.version, 4);
  assert.deepEqual(readChartDocument(undo.body.document).appearance, { ...defaultChartAppearance, paletteMode: "distinct" });
  assert.deepEqual(JSON.parse(undo.body.document).rows[0].values, [0, null]);
  assert.deepEqual(await workClient.read(id), undo);
});

test("ordinary custom cards: concurrent fields merge, version conflict retains both, stale rename refuses overwrite", async t => {
  const { identity } = setup(t);
  await openCatalog(identity.id);
  const info = { name: "石青", provider: "玉", details: { purpose: "检测" } };
  const [card] = await addCustomModel(info);
  const [v] = await updateCustomModel(card, undefined, { ...info, details: { ...info.details, version: "v1" } });
  const [both] = await updateCustomModel(card, undefined, { ...info, details: { purpose: "标定" } });
  assert.equal(both.details?.version, "v1");
  assert.equal(both.details?.purpose, "标定");
  await undoCatalog();
  const [back] = parseCustomData(catalogState()!.models).models;
  assert.deepEqual(back, v);
  await updateCustomModel(back, undefined, { ...info, name: "石绿", details: back.details });
  await assert.rejects(updateCustomModel(back, undefined, { ...info, provider: "铜" }), /删除或更名/);
  const stored = await workClient.read("workspace-models");
  const [renamed] = parseCustomData(readAsset(stored.body.document).modelLibrary!).models;
  assert.equal(renamed.name, "石绿");
  assert.equal(renamed.provider, "玉");
  assert.equal(renamed.details?.version, "v1");
});


test("ordinary migration: select old cards and provider by batch, edit original IDs, preserve archive and isolation", async t => {
  const { identity } = setup(t);
  const provider = { name: "雨山", color: "#4875db", logo: null };
  const input = { source: "synth-legacy-C", entries: [
    { key: "wildbench-custom-models-v1", raw: JSON.stringify([{ provider: provider.name, name: "岚" }]) },
    { key: "aa-builder-custom-providers-v1", raw: JSON.stringify({ [provider.name]: provider }) },
  ] };
  const preview = await workClient.preview(input);
  const batch = await workClient.commit(input, preview.planId);
  await openCatalog(identity.id);
  assert.equal(catalogState()!.version, 0);
  assert.equal(getCustomProvider(provider.name), null);
  await refreshCatalog(batch.batchId);
  assert.equal(catalogState()!.modelId, batch.rows[0].id);
  const [card] = parseCustomData(catalogState()!.models).models;
  assert.equal(card.name, "岚");
  const old = getCustomProvider(provider.name);
  assert.deepEqual(old, provider);
  await editCustomProvider(provider.name, old, { kind: "alias", alias: "云霞" });
  await updateCustomModel(card, undefined, { ...card, details: { purpose: "示例" } });
  assert.equal((await workClient.read(batch.rows[0].id)).version, 2);
  const mark = await workClient.read(batch.rows[1].id);
  assert.equal(mark.version, 2);
  assert.equal(readAsset(mark.body.document).alias, "云霞");
  assert.deepEqual((await workClient.raw(batch.batchId)).records.map(row => row.raw), input.entries.map(e => e.raw));
  await assert.rejects(workClient.rollback(batch.batchId), WorkConflict);
  await refreshCatalog("");
  assert.equal(getCustomProvider(provider.name), null);
  assert.equal(parseCustomData(catalogState()!.models).models.length, 0);
  assert.equal(catalogState()!.undo, undefined);
});

test("ordinary cards: stale rejected field preserves a downloadable local draft and the server version", async t => {
  const { identity } = setup(t);
  const input = { name: "竹", provider: "岩" };
  await openCatalog(identity.id);
  const [initial] = await addCustomModel(input);
  const base = await workClient.read("workspace-models");
  const data = readAsset(base.body.document);
  const remote = JSON.stringify({ ...data, modelLibrary: JSON.stringify([{ ...input, details: { purpose: "远端" } }]) });
  await workClient.save(base, remote);
  await assert.rejects(updateCustomModel(initial, undefined, { ...input, details: { purpose: "本地" } }), /其他标签页/);
  const current = catalogState()!;
  assert.equal(current.conflict, true);
  assert.equal(parseCustomData(current.recovery).models[0].details?.purpose, "本地");
  const stored = await workClient.read(base.id);
  assert.equal(stored.version, 2);
  assert.equal(parseCustomData(readAsset(stored.body.document).modelLibrary!).models[0].details?.purpose, "远端");
});

test("ordinary migration: stale editor cannot recreate rolled-back cards or overwrite the reimport", async t => {
  const { identity, db } = setup(t);
  const model = { name: "云", provider: "雨" };
  const input = { source: "synth-stale-rollback", entries: [
    { key: "wildbench-custom-models-v1", raw: JSON.stringify([model]) },
    { key: "wildbench.chart-library.v1:custom-lake", raw: JSON.stringify({
      source: "自建.json", document: JSON.stringify(chart), needsDownload: true,
    }) },
  ] };
  const migrate = async () => workClient.commit(input, (await workClient.preview(input)).planId);
  const first = await migrate();
  await openCatalog(identity.id);
  await refreshCatalog(first.batchId);
  const initial = await workClient.read(first.rows[1].id);
  assert.deepEqual(JSON.parse(initial.body.document).rows[0].values, [0, null]);
  const [stale] = parseCustomData(catalogState()!.models).models;
  await workClient.rollback(first.batchId);
  const next = await migrate();
  assert.notEqual(first.rows[0].id, next.rows[0].id);
  assert.notEqual(first.rows[1].id, next.rows[1].id);
  await assert.rejects(updateCustomModel(stale, undefined, { ...model, details: { purpose: "保留" } }), WorkConflict);
  assert.equal(parseCustomData(catalogState()!.recovery).models[0].details?.purpose, "保留");
  await assert.rejects(saveJoinedItem(initial, render({ theme: "warm" })), /NOT_FOUND/);
  assert.equal(db.get(initial.id), null);
  assert.equal(db.list().length, 2);
  for (const row of next.rows) assert.equal(db.get(row.id)?.version, 1);
  assert.deepEqual((await workClient.raw(first.batchId)).records.map(row => row.raw), input.entries.map(row => row.raw));
  await refreshCatalog(next.batchId);
  assert.equal(catalogState()!.modelId, next.rows[0].id);
});

test("ordinary provider: concurrent alias survives undo of my color; same-field updates fail closed", async t => {
  const { identity, db } = setup(t);
  const name = "常青山";
  await openCatalog(identity.id);
  await editCustomProvider(name, null, { kind: "create", color: "#478AC2", logo: null, alias: "" });
  await editCustomProvider(name, getCustomProvider(name), { kind: "color", color: "#A1AC98" });
  const base = await workClient.read(db.directory()[0].id);
  const outside = { ...readAsset(base.body.document), alias: "新名称" };
  await workClient.save(base, JSON.stringify(outside));
  await undoCatalog();
  assert.equal(getCustomProvider(name)?.alias, "新名称");
  assert.equal(getCustomProvider(name)?.color, "#478AC2");
  const previous = await workClient.read(base.id);
  await workClient.save(previous, JSON.stringify({ ...readAsset(previous.body.document), color: "#FABC12" }));
  await assert.rejects(editCustomProvider(name, getCustomProvider(name), { kind: "color", color: "#444444" }), /已在其他页面更改/);
  assert.equal(catalogState()?.conflict, true);
  assert.equal(JSON.parse(catalogState()!.recovery).draft.color, "#444444");
  assert.equal(readAsset((await workClient.read(base.id)).body.document).color, "#FABC12");
});

test("ordinary stale catalog: simultaneous model libraries from separate browser snapshots stay separate", async t => {
  const { identity } = setup(t);
  const batches = [];
  for (const name of ["Chromium", "Firefox"]) {
    const input = { source: name, entries: [
      { key: "wildbench-custom-models-v1", raw: JSON.stringify([{ provider: "同名", name }]) },
      { key: "aa-builder-custom-providers-v1", raw: JSON.stringify({ 同名: { color: "#865195", alias: name, logo: null } }) },
    ] };
    batches.push(await workClient.commit(input, (await workClient.preview(input)).planId));
  }
  await openCatalog(identity.id);
  assert.equal(catalogState()!.sources.length, 2);
  for (const batch of batches) {
    await refreshCatalog(batch.batchId);
    const [one] = parseCustomData(catalogState()!.models).models;
    assert.equal(one.name, batch.source);
    assert.equal(getCustomProvider("同名")?.alias, batch.source);
    assert.equal(catalogState()!.modelId, batch.rows[0].id);
    assert.equal(catalogState()!.providerIds.get("同名"), batch.rows[1].id);
  }
});

test("ordinary cards: undo of the first optional field keeps a concurrent second field on an initially bare card", async t => {
  const { identity } = setup(t);
  await openCatalog(identity.id);
  const model = { name: "无说明", provider: "湖面" };
  const [first] = await addCustomModel(model);
  await updateCustomModel(first, undefined, { ...model, details: { version: "v7" } });
  const base = await workClient.read("workspace-models");
  const asset = readAsset(base.body.document);
  const remote = JSON.stringify({ ...asset, modelLibrary: JSON.stringify([{ ...model, details: { version: "v7", purpose: "异端" } }]) });
  await workClient.save(base, remote);
  await undoCatalog();
  const stored = await workClient.read(base.id);
  assert.equal(stored.version, 4);
  const [card] = parseCustomData(readAsset(stored.body.document).modelLibrary!).models;
  assert.equal(card.details?.purpose, "异端");
  assert.equal(card.details?.version, undefined);
});
