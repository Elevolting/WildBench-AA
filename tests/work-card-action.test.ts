import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createServerApp } from "../src/backend/server";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { customModel, serializeCustomData } from "../src/shared/model-card-records";
import { normalizeDocument } from "../src/shared/work-items";
import { readActions, stageAction, verifyAction, type CardAction } from "../src/app/builder/_catalog/action-recovery";
import { catalogState, closeCatalog, openCatalog } from "../src/app/builder/joined-catalog";
import { actionSource, deleteCustomModel, saveModelColor, updateCustomModel } from "../src/app/builder/custom-models";
import { bindLibrary } from "../src/app/builder/work-session-headers";

const id = "workspace-models";
const a = customModel({ name: "雪", provider: "甲", details: { description: "原简介" } });
const b = customModel({ name: "雪", provider: "乙", details: { description: "对照简介" } });
const edit: CardAction = { kind: "edit", input: { name: "雪", provider: "甲", color: null, details: { description: "本次修改" } } };
const color: CardAction = { kind: "color", color: "#963ffa" };
const remove: CardAction = { kind: "remove" };

async function setup(t: TestContext, change: CardAction) {
  const root = mkdtempSync(join(tmpdir(), "wb-action-"));
  const db = new WorkStore(root);
  const app = createServerApp({ version: "test", buildId: "model-action" }, null, db);
  const library = libraryIdentity(db).id;
  const saved = globalThis.fetch;
  const data = new Map<string, string>();
  const localStorage = {
    get length() { return data.size; }, key: (i: number) => [...data.keys()][i],
    getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v),
    removeItem: (k: string) => data.delete(k),
  };
  for (const [key, value] of Object.entries({ window: new EventTarget(), localStorage })) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  t.after(() => {
    bindLibrary();
    closeCatalog();
    globalThis.fetch = saved;
    db.close();
    rmSync(root, { force: true, recursive: true });
  });
  const writes: string[] = [];
  const api: typeof fetch = async (url, init) => {
    if (init?.method === "PUT") writes.push(String(init.body));
    return app.request(String(url), init);
  };
  globalThis.fetch = api;
  bindLibrary(library);
  const put = (baseVersion: number, present: boolean) => {
    const modelLibrary = serializeCustomData({ models: present ? [a, b] : [b], colors: {}, descriptions: {} });
    const document = normalizeDocument("asset", JSON.stringify({ name: "库", color: "#475569", logo: null, modelLibrary }));
    db.save({ id, baseVersion, operationId: crypto.randomUUID(), body: { id, kind: "asset", document, catalogRemoved: false } });
  };
  put(0, false);
  put(1, true);
  await openCatalog(library);
  const source = actionSource(a)!;
  const file = stageAction(source, change);
  const save = () => change.kind === "edit" ? updateCustomModel(a, undefined, change.input, file) :
    change.kind === "color" ? saveModelColor(a, change.color, undefined, file) : deleteCustomModel(a, file);
  return { db, library, writes, put, file, save, source, api, data };
}

for (const change of [edit, color, remove]) {
  test("card action: wrongTarget " + change.kind, async t => {
    const { db, writes, file } = await setup(t, change);
    const wrong = change.kind === "edit" ? updateCustomModel(b, undefined, change.input, file) :
      change.kind === "color" ? saveModelColor(b, change.color, undefined, file) : deleteCustomModel(b, file);
    await assert.rejects(wrong, /目标卡/);
    await assert.rejects(saveModelColor(a, "#34a685", undefined, file), /待稿不符/);
    verifyAction(file);
    assert.equal(writes.length, 0);
    assert.equal(db.get(id)?.version, 2);
  });

  test("card action: lateProof " + change.kind, async t => {
    const { db, api, save, put, writes, file } = await setup(t, change);
    globalThis.fetch = async (url, init) => {
      const response = await api(url, init);
      if (String(url).endsWith("/receipt")) {
        put(3, false);
        put(4, true);
      }
      return response;
    };
    await assert.rejects(save(), /已写入 v3.*已到 v5/);
    globalThis.fetch = api;
    await assert.rejects(save(), /已写入 v3.*已到 v5/);
    verifyAction(file);
    assert.equal(writes.length, 1);
    assert.equal(db.get(id)?.version, 5);
    assert.equal(catalogState()?.version, 2);
    assert.equal(catalogState()?.undo, undefined);
  });

  test("card action: same values after recreation must not rebind " + change.kind, async t => {
    const { db, library, writes, put, file, save } = await setup(t, change);
    const original = db.get(id)!.body;
    put(2, false);
    put(3, true);
    await assert.rejects(save());
    assert.equal(db.get(id)?.version, 4);
    assert.deepEqual(db.get(id)?.body, original);
    assert.equal(writes.length, 0);
    assert.equal(catalogState()?.recovery, "");
    assert.deepEqual(readActions(library, id).files, [file]);
    assert.equal(readActions(crypto.randomUUID(), id).files.length, 0);
    assert.ok(!file.raw!.includes("对照简介"));
  });
}

for (const mode of ["absent", "lost", "late", "race", "opaque", "storage", "foreign"]) {
  test("card action: explicit same-operation retry and active head " + mode, async t => {
    const { db, library, writes, put, file, save, source, api, data } = await setup(t, color);
    let sent = "";
    globalThis.fetch = async (url, init) => {
      if (mode === "opaque" && String(url).endsWith("/receipt")) throw new Error("offline");
      if (init?.method !== "PUT") return api(url, init);
      sent = String(init.body);
      if (mode === "absent") throw new Error("absent");
      if (mode === "race") { put(2, false); put(3, true); }
      const result = await api(url, init);
      if (mode === "late") { put(3, false); put(4, true); }
      if (mode === "lost" || mode === "opaque") throw new Error("lost");
      return result;
    };
    if (mode === "storage") data.clear();
    if (mode === "foreign") bindLibrary(crypto.randomUUID());
    if (mode === "lost") await save();
    else await assert.rejects(save());
    if (mode === "storage" || mode === "foreign") {
      assert.equal(db.get(id)?.version, 2);
      assert.equal(writes.length, 0);
      return;
    }
    globalThis.fetch = api;
    if (mode !== "lost") {
      verifyAction(file);
      assert.equal(stageAction(source, color, file), file);
      if (mode === "race" || mode === "late") {
        await assert.rejects(save());
        assert.equal(writes.length, 1);
        assert.equal(db.get(id)?.version, mode === "late" ? 5 : 4);
        return;
      }
      await save();
    }
    assert.deepEqual(writes, [sent]);
    assert.equal(db.get(id)?.version, 3);
    assert.equal(db.workReceipt(id, file.entry.operationId, "model")?.acceptedVersion, 3);
    assert.equal(readActions(library, id).files.length, 0);
    closeCatalog();
    await openCatalog(library);
    assert.equal(catalogState()?.version, 3);
    assert.match(catalogState()!.models, /#963FFA/);
    assert.equal(writes.length, 1);
  });
}
