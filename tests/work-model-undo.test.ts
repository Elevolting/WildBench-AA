import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServerApp } from "../src/backend/server";
import { WorkStore } from "../src/backend/work-library/store";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { customModel, serializeCustomData } from "../src/shared/model-card-records";
import { normalizeDocument } from "../src/shared/work-items";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { catalogState, closeCatalog, commitDescription, commitPair, commitPurpose, openCatalog, refreshCatalog, undoCatalog } from "../src/app/builder/joined-catalog";
import { persistPurpose } from "../src/app/builder/_catalog/purpose-recovery";
import { stagePurpose } from "../src/app/builder/_catalog/purpose-intent";
import { stagePair } from "../src/app/builder/_catalog/pair-recovery";
import { descriptionHash, stageDescription } from "../src/app/builder/_catalog/description-recovery";

const id = "workspace-models";
const a = customModel({ provider: "甲", name: "霜" });
const b = customModel({ provider: "乙", name: "霜", details: { description: "保留" } });
const old = { description: "旧简介", purpose: "旧用途" };
const mine = { description: "我改简介", purpose: "我改用途" };
function collection(details: typeof old | null, reversed = false) {
  const models = details ? [{ ...a, details }, b] : [b];
  const modelLibrary = serializeCustomData({
    models: reversed ? models.reverse() : models, colors: { '["乙","霜"]': "#112233" }, descriptions: {},
  });
  return normalizeDocument("asset", JSON.stringify({ modelLibrary, name: "模型库", color: "#475569", logo: null }));
}

async function fixture(t: TestContext, pair: boolean | "other" = true) {
  const dir = mkdtempSync(join(tmpdir(), "work-undo-"));
  const db = new WorkStore(dir);
  const app = createServerApp({ version: "test", buildId: "undo" }, null, db);
  const library = libraryIdentity(db).id, before = globalThis.fetch;
  const storage = new Map<string, string>();
  const localStorage = {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => storage.set(k, v),
    removeItem: (k: string) => storage.delete(k),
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
    closeCatalog();
    bindLibrary();
    globalThis.fetch = before;
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const put = (baseVersion: number, document: string) => db.save({ id, baseVersion,
    operationId: crypto.randomUUID(), body: { id, kind: "asset", catalogRemoved: false, document } });
  put(0, collection(null));
  put(1, collection(old));
  bindLibrary(library);
  const writes: string[] = [];
  const api = async (url: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "PUT") writes.push(JSON.parse(String(init.body)).operationId);
    return app.request(String(url), init);
  };
  globalThis.fetch = api;
  await openCatalog(library);
  if (pair === "other") {
    await commitPurpose(stagePurpose({ library, baseVersion: 2, cardId: b.id, original: null }, "乙的用途"));
  } else if (pair) await commitPair(a.id, stagePair(library, await descriptionHash(a.id), 2, old, mine));
  else await commitPurpose(stagePurpose({ library, baseVersion: 2, cardId: a.id, original: old.purpose }, mine.purpose));
  assert.equal(db.get(id)?.version, 3);
  assert.equal(writes.length, 1);
  assert.equal(catalogState()?.undo?.operationId, writes[0]);
  storage.set("pending", "unrelated");
  return { db, put, library, api, writes, storage };
}

for (const pair of [false, true]) {
  test("model undo: recreated identical target is not the original, pair=" + pair, async t => {
    const { db, put, writes, storage } = await fixture(t, pair);
    const target = db.get(id)!.body.document;
    assert.ok(typeof target === "string");
    put(3, collection(null));
    put(4, target);
    await assert.rejects(undoCatalog(), /无法安全撤销/);
    assert.equal(db.get(id)?.version, 5);
    assert.equal(db.get(id)?.body.document, target);
    assert.equal(writes.length, 1);
    assert.equal(catalogState()?.undo, undefined);
    assert.equal(storage.get("pending"), "unrelated");
  });
}

test("model undo: retain peer order and unrelated description; refuse partial undo of a pair", async t => {
  const { db, put, writes } = await fixture(t, false);
  put(3, collection({ description: "异端", purpose: mine.purpose }, true));
  await undoCatalog();
  assert.equal(db.get(id)?.version, 5);
  assert.equal(db.get(id)?.body.document, collection({ description: "异端", purpose: old.purpose }, true));
  assert.equal(writes.length, 2);
  await commitPair(a.id, stagePair(catalogState()!.library, await descriptionHash(a.id), 5,
    { description: "异端", purpose: old.purpose }, mine));
  const latest = collection({ description: mine.description, purpose: "他端用途" }, true);
  put(6, latest);
  await assert.rejects(undoCatalog(), /双字段修改须一起撤销/);
  assert.equal(db.get(id)?.version, 7);
  assert.equal(db.get(id)?.body.document, latest);
  assert.equal(writes.length, 3);
});

for (const mode of ["lost", "unsent", "late", "race", "unknown", "foreign", "proxy503"] as const) {
  test("model undo: immutable receipt and one CAS: " + mode, async t => {
    const { db, api, put, writes, library } = await fixture(t);
    let issued = "";
    globalThis.fetch = async (url, init) => {
      if (mode === "foreign" && String(url).includes("/model-undo-proof/")) {
        const proof = await api(url, init);
        bindLibrary(crypto.randomUUID());
        return proof;
      }
      if (mode === "unknown" && String(url).endsWith("/receipt")) throw new TypeError("offline");
      if (init?.method !== "PUT") return api(url, init);
      issued = JSON.parse(String(init.body)).operationId;
      if (mode === "unsent") throw new TypeError("unsent");
      if (mode === "race") { put(3, collection(null)); put(4, collection(mine)); }
      const response = await api(url, init);
      if (mode === "late") { put(4, collection(null)); put(5, collection(old)); }
      if (mode === "lost") throw new TypeError("dropped");
      if (mode === "proxy503") return Response.json({ error: "代理丢失回执" }, { status: 503 });
      return response;
    };
    if (mode === "lost" || mode === "proxy503") await undoCatalog();
    else await assert.rejects(undoCatalog());
    globalThis.fetch = api;
    bindLibrary(library);
    if (mode === "foreign") {
      assert.equal(writes.length, 1);
      assert.equal(db.get(id)?.version, 3);
      return;
    }
    if (mode === "race" || mode === "late") {
      assert.equal(writes.length, 2);
      assert.equal(db.get(id)?.version, mode === "late" ? 6 : 5);
      assert.equal(db.workReceipt(id, issued, "model")?.acceptedVersion, mode === "late" ? 4 : null);
      assert.equal(catalogState()?.undo, undefined);
      if (mode === "late") assert.match(catalogState()!.error, /已写入 v4.*已到 v6/);
      return;
    }
    if (mode === "unknown" || mode === "unsent") {
      assert.equal(db.get(id)?.version, mode === "unknown" ? 4 : 3);
      assert.equal(catalogState()?.receiptUnknown, true);
      await undoCatalog();
    }
    await undoCatalog();
    assert.deepEqual(writes, [writes[0], issued]);
    assert.equal(db.get(id)?.version, 4);
    assert.equal(db.get(id)?.body.document, collection(old));
    assert.equal(catalogState()?.version, 4);
    closeCatalog();
    await openCatalog(library);
    assert.equal(catalogState()?.version, 4);
    assert.equal(catalogState()?.undo, undefined);
    assert.equal(writes.length, 2);
  });
}

test("model undo: refresh and exact receipt verification cannot inherit another card's inverse", async t => {
  const { api, db, library, storage, writes } = await fixture(t, "other");
  const pair = stagePair(library, await descriptionHash(a.id), 3, old, mine);
  globalThis.fetch = async (url, init) => {
    if (writes.length === 2 && String(url).endsWith("/receipt")) throw new TypeError("offline after commit");
    return api(url, init);
  };
  await assert.rejects(commitPair(a.id, pair), /回执/);
  const committed = db.get(id)!;
  assert.equal(committed.version, 4);
  assert.equal(db.workReceipt(id, pair.entry.operation.operationId, "model")?.acceptedVersion, 4);
  assert.equal(catalogState()?.version, 3);
  assert.equal(catalogState()?.undo, undefined);
  assert.equal(storage.size, 2);
  globalThis.fetch = api;
  await refreshCatalog();
  assert.equal(catalogState()?.version, 4);
  assert.equal(catalogState()?.undo, undefined);
  await commitPair(a.id, pair);
  assert.equal(catalogState()?.undo, undefined);
  assert.equal(storage.size, 1);
  assert.equal(storage.get("pending"), "unrelated");
  await undoCatalog();
  assert.equal(writes.length, 2);
  assert.deepEqual(db.get(id), committed);
});

test("model undo: a true no-op on the same head preserves the last confirmed inverse", async t => {
  const { db, library, writes } = await fixture(t);
  const prior = catalogState()?.undo;
  await commitPurpose(stagePurpose({ library, baseVersion: 3, cardId: a.id, original: mine.purpose }, mine.purpose));
  assert.equal(catalogState()?.undo, prior);
  await undoCatalog();
  assert.equal(writes.length, 2);
  assert.equal(db.get(id)?.version, 4);
  assert.equal(db.get(id)?.body.document, collection(old));
});

test("model undo: a rejected local pair and a stale-version preflight do not displace the previous inverse", async t => {
  const { db, library, writes, put } = await fixture(t, "other");
  const prior = catalogState()?.undo;
  const pair = stagePair(library, await descriptionHash(a.id), 3, old, mine);
  await assert.rejects(commitPair(a.id, { ...pair, raw: undefined }));
  assert.equal(catalogState()?.undo, prior);
  put(3, String(db.get(id)!.body.document));
  await assert.rejects(commitPair(a.id, pair), /未覆盖/);
  assert.equal(catalogState()?.undo, prior);
  assert.equal(writes.length, 1);
  assert.equal(db.get(id)?.version, 4);
});

for (const kind of ["description", "purpose", "pair", "undo"]) {
  test("model operation: an exact receipt delayed across recreation is not a current head: " + kind, async t => {
    const { api, db, library, storage, writes, put } = await fixture(t, kind === "undo" ? true : "other");
    const hash = await descriptionHash(a.id);
    const save = () => {
      if (kind === "description") return commitDescription(a.id,
        stageDescription(library, hash, 3, old.description, mine.description));
      if (kind === "purpose") {
        const intent = stagePurpose({ library, baseVersion: 3, cardId: a.id, original: old.purpose }, mine.purpose);
        const { file } = persistPurpose(hash, intent);
        assert.ok(file);
        return commitPurpose(intent, file);
      }
      if (kind === "pair") return commitPair(a.id, stagePair(library, hash, 3, old, mine));
      return undoCatalog();
    };
    let delayed = false;
    globalThis.fetch = async (url, init) => {
      const response = await api(url, init);
      if (writes.length === 2 && String(url).endsWith("/receipt") && !delayed) {
        assert.deepEqual(await response.clone().json(), { version: 4, acceptedVersion: 4 });
        delayed = true;
        // Even byte-identical new contents do not belong to the earlier card.
        const snapshot = String(db.get(id)!.body.document);
        put(4, collection(null));
        put(5, snapshot);
      }
      return response;
    };
    await assert.rejects(save(), /v4.*v6/);
    assert.ok(delayed);
    assert.equal(writes.length, 2);
    assert.equal(db.get(id)?.version, 6);
    assert.equal(catalogState()?.version, 3);
    assert.equal(catalogState()?.undo, undefined);
    assert.equal(storage.get("pending"), "unrelated");
    assert.equal(storage.size, kind === "undo" ? 1 : 2);
  });
}
