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
import { catalogState, closeCatalog, commitPair, openCatalog } from "../src/app/builder/joined-catalog";
import { saveModelPair, type CardPair } from "../src/app/builder/joined-model-description";
import { descriptionHash, readDescriptions, stageDescription } from "../src/app/builder/_catalog/description-recovery";
import { forgetPair, readPairs, stagePair, verifyPair } from "../src/app/builder/_catalog/pair-recovery";

const id = "workspace-models";
const card = customModel({ provider: "林", name: "岚" });
const twin = customModel({ provider: "海", name: "岚", details: { purpose: "保留用途", description: "保留简介" } });
const old = { description: "旧简介", purpose: "旧用途" };
const mine = { description: "新简介\n第二行", purpose: "新用途" };

function collection(pair: CardPair | null, version = "原代") {
  const models = pair ? [twin, { ...card, details: {
    version, description: pair.description ?? undefined, purpose: pair.purpose ?? undefined,
  } }] : [twin];
  const modelLibrary = serializeCustomData({
    models, colors: { '["海","岚"]': "#112233" }, descriptions: { guide: { summary: "内置" } },
  });
  return normalizeDocument("asset", JSON.stringify({ modelLibrary, name: "模型库", color: "#475569", logo: null }));
}

function browser(t: TestContext) {
  const rows = new Map<string, string>();
  const storage = {
    get length() { return rows.size; },
    key: (index: number) => [...rows.keys()][index] ?? null,
    getItem: (name: string) => rows.get(name) ?? null,
    setItem: (name: string, raw: string) => { rows.set(name, raw); },
    removeItem: (name: string) => { rows.delete(name); },
  };
  for (const [name, value] of Object.entries({ window: new EventTarget(), localStorage: storage })) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  return { rows, storage };
}

async function fixture(t: TestContext) {
  browser(t);
  const dir = mkdtempSync(join(tmpdir(), "work-card-pair-"));
  const db = new WorkStore(dir);
  const app = createServerApp({ version: "test", buildId: "pair" }, null, db);
  const library = libraryIdentity(db).id, before = globalThis.fetch;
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
  const writes: string[] = [], receipts: string[] = [];
  const api = async (url: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "PUT") writes.push(String(init.body));
    if (String(url).endsWith("/receipt")) {
      const headers = new Headers(init?.headers);
      assert.equal(headers.get("X-WildBench-Library"), library);
      assert.equal(headers.get("X-WildBench-Receipt-Kind"), "model");
      receipts.push(headers.get("X-WildBench-Operation")!);
    }
    return app.request(String(url), init);
  };
  globalThis.fetch = api;
  await openCatalog(library);
  const hash = await descriptionHash(card.id);
  const file = stagePair(library, hash, 2, old, mine);
  const op = file.entry.operation;
  const reopen = async () => {
    closeCatalog();
    await openCatalog(library);
    const files = readPairs(library, hash).files;
    assert.deepEqual(files.map(f => f.raw), [file.raw]);
    return files[0];
  };
  return { db, put, library, hash, api, writes, receipts, file, op, reopen };
}

test("model pair: one revision, one operation, and an explicit subsequent clear of both fields", async t => {
  const { db, file, op, library, hash, writes, receipts } = await fixture(t);
  await commitPair(card.id, file);
  assert.equal(writes.length, 1);
  assert.equal(JSON.parse(writes[0]).operationId, op.operationId);
  assert.equal(db.get(id)?.body.document, collection(mine));
  assert.deepEqual(db.workReceipt(id, op.operationId, "model"), { version: 3, acceptedVersion: 3 });
  assert.ok(receipts.includes(op.operationId));
  assert.equal(readPairs(library, hash).files.length, 0);
  const clear = { description: null, purpose: null };
  await commitPair(card.id, stagePair(library, hash, 3, mine, clear));
  assert.equal(writes.length, 2);
  assert.equal(db.get(id)?.version, 4);
  assert.equal(db.get(id)?.body.document, collection(clear));
});

for (const phase of ["before", "late", "same-target-by-peer", "cas"] as const) {
  test("model pair: no adoption of another generation or operation: " + phase, async t => {
    const { api, put, db, file, op, writes, reopen } = await fixture(t);
    if (phase === "before") { put(2, collection(null)); put(3, collection(old, "重建")); }
    if (phase === "same-target-by-peer") put(2, collection(mine));
    globalThis.fetch = async (url, init) => {
      if (init?.method !== "PUT") return api(url, init);
      if (phase === "cas") { put(2, collection(null)); put(3, collection(old)); }
      const response = await api(url, init);
      if (phase === "late") { put(3, collection(null)); put(4, collection(mine, "重建")); }
      return response;
    };
    await assert.rejects(commitPair(card.id, file));
    const head = db.get(id)!;
    assert.equal(head.version, phase === "late" ? 5 : phase === "same-target-by-peer" ? 3 : 4);
    assert.equal(head.body.document, phase === "late" ? collection(mine, "重建") :
      phase === "before" ? collection(old, "重建") : collection(phase === "cas" ? old : mine));
    assert.equal(db.workReceipt(id, op.operationId, "model")?.acceptedVersion, phase === "late" ? 3 : null);
    globalThis.fetch = api;
    const recovered = await reopen();
    assert.deepEqual(recovered.entry.target, mine);
    await assert.rejects(commitPair(card.id, recovered));
    assert.doesNotMatch(catalogState()!.recovery, /重建|保留简介/);
    assert.equal(writes.length, phase === "late" || phase === "cas" ? 1 : 0);
    assert.deepEqual(db.get(id), head);
  });
}

for (const committed of [false, true]) {
  test("model pair: cold retry distinguishes no arrival from two lost responses, committed=" + committed, async t => {
    const { api, db, file, op, reopen, writes } = await fixture(t);
    const attempts: string[] = [];
    globalThis.fetch = async (url, init) => {
      if (init?.method === "PUT") {
        attempts.push(String(init.body));
        if (committed) await api(url, init);
        throw new TypeError("disconnected");
      }
      if (attempts.length) return new Response(null, { status: 503 });
      return api(url, init);
    };
    await assert.rejects(commitPair(card.id, file));
    assert.equal(attempts.length, 2);
    assert.equal(attempts[0], attempts[1]);
    assert.equal(db.get(id)?.version, committed ? 3 : 2);
    globalThis.fetch = api;
    const prior = writes.length;
    const recovered = await reopen();
    assert.equal(writes.length, prior);
    await commitPair(card.id, recovered);
    assert.equal(writes.length - prior, committed ? 0 : 1);
    assert.equal(writes[0], attempts[0]);
    assert.deepEqual(db.workReceipt(id, op.operationId, "model"), { version: 3, acceptedVersion: 3 });
    assert.equal(db.get(id)?.body.document, collection(mine));
  });
}

test("model pair: tab discards while checking the receipt; old retry cannot remove a parallel delta", async t => {
  const { api, db, file, writes, library, hash } = await fixture(t);
  const parallel = stagePair(library, hash, 2, old, { description: "另一页", purpose: "另一项" });
  globalThis.fetch = async (url, init) => {
    const response = await api(url, init);
    if (String(url).endsWith("/receipt") && !writes.length) forgetPair(file);
    return response;
  };
  await assert.rejects(commitPair(card.id, file));
  assert.equal(writes.length, 0);
  assert.equal(db.get(id)?.version, 2);
  assert.deepEqual(readPairs(library, hash).files.map(f => f.raw), [parallel.raw]);
});

test("model pair: wrong card, library, original field or single-field payload cannot write", async t => {
  const { db, op, file, writes } = await fixture(t);
  await assert.rejects(commitPair(twin.id, file));
  await assert.rejects(saveModelPair(op, card.id, { ...old, purpose: "不匹配" }, mine));
  await assert.rejects(saveModelPair(op, card.id, old, { ...mine, description: old.description }));
  bindLibrary("other");
  await assert.rejects(commitPair(card.id, file));
  assert.equal(writes.length, 0);
  assert.equal(db.get(id)?.version, 2);
});

test("model pair: only the two fields and proof survive locally; damaged or oversized drafts stay separate", async t => {
  const { rows, storage } = browser(t);
  const library = "pair-library", hash = await descriptionHash(card.id);
  const file = stagePair(library, hash, 2, old, mine);
  assert.ok(file.raw);
  assert.doesNotMatch(file.raw, /岚|林|custom:|modelLibrary|保留简介/);
  const name = [...rows.keys()][0];
  const single = stageDescription(library, hash, 2, old.description, "另存简介");
  assert.equal(readPairs(library, await descriptionHash(twin.id)).files.length, 0);
  assert.equal(readPairs("other", hash).files.length, 0);
  assert.throws(() => verifyPair(file, "other", hash));
  rows.set(name, "damaged");
  assert.throws(() => forgetPair(file));
  assert.ok(readPairs(library).issue);
  assert.equal(readPairs(library).files.length, 0);
  assert.ok(stagePair(library, hash, 2, old, { ...mine, description: "字".repeat(4097) }).issue);
  storage.setItem = () => { throw new Error("quota"); };
  const fallback = stagePair(library, hash, 2, old, mine);
  assert.ok(fallback.issue);
  assert.deepEqual(fallback.entry.target, mine);
  assert.equal(readDescriptions(library, hash).files[0].raw, single.raw);
  assert.equal(rows.get(name), "damaged");
  assert.equal(rows.size, 2);
});
