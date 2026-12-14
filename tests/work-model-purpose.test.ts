import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServerApp } from "../src/backend/server";
import { WorkStore } from "../src/backend/work-library/store";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { ModelReceiptUnknown, saveModelPurpose, type ModelOperation } from "../src/app/builder/joined-model-description";
import { WorkConflict } from "../src/app/builder/studio/work-client";
import { customModel, serializeCustomData } from "../src/shared/model-card-records";
import { normalizeDocument } from "../src/shared/work-items";

const id = "workspace-models";
const primary = customModel({ name: "漓江", provider: "北岸" });
const twin = customModel({ name: "漓江", provider: "南岸", details: { purpose: "对照", description: "保持简介" } });
const A = "观测", B = "测绘";

function collection(purpose: string | null, description = "简介不变", include = true) {
  const data = {
    models: include ? [twin, { ...primary, details: { description, purpose: purpose ?? undefined, version: "2" } }] : [twin],
    colors: { '["南岸","漓江"]': "#113355" }, descriptions: { guide: { useCase: "保留覆盖" } },
  };
  return normalizeDocument("asset", JSON.stringify({ modelLibrary: serializeCustomData(data),
    name: "工作库模型卡", color: "#475569", logo: null }));
}

function fixture(t: TestContext, purpose: string | null = A) {
  const dir = mkdtempSync(join(tmpdir(), "purpose-"));
  const db = new WorkStore(dir);
  const app = createServerApp({ version: "test", buildId: "purpose" }, null, db);
  const library = libraryIdentity(db).id;
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
    bindLibrary();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  bindLibrary(library);
  const put = (baseVersion: number, document: string, operationId: string = crypto.randomUUID()) =>
    db.save({ id, baseVersion, operationId, body: { id, kind: "asset", document, catalogRemoved: false } });
  put(0, collection(null, "", false));
  put(1, collection(purpose));
  const first: ModelOperation = { id, library, operationId: crypto.randomUUID(), baseVersion: 2 };
  const second: ModelOperation = { ...first, operationId: crypto.randomUUID(),
    previous: { baseVersion: 2, operationId: first.operationId } };
  const wires: string[] = [], receipts: string[] = [];
  const api = async (url: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "PUT") wires.push(String(init.body));
    if (String(url).endsWith("/receipt")) {
      const headers = new Headers(init?.headers);
      assert.equal(headers.get("X-WildBench-Library"), library);
      assert.equal(headers.get("X-WildBench-Receipt-Kind"), "model");
      receipts.push(headers.get("X-WildBench-Operation")!);
    }
    return app.request(String(url), init);
  };
  globalThis.fetch = api;
  const back = () => saveModelPurpose(second, primary.id, purpose, purpose, B);
  return { api, db, put, first, second, wires, receipts, back };
}

test("model purpose: unknown receipt is not proof of a competing edit", async t => {
  const { api, db, first, put } = fixture(t);
  let attempts = 0;
  globalThis.fetch = async (url, init) => {
    if (init?.method !== "PUT") return api(url, init);
    attempts++;
    throw new TypeError("not sent");
  };
  const submit = () => saveModelPurpose(first, primary.id, A, B);
  await assert.rejects(submit(), (issue: unknown) => issue instanceof WorkConflict && issue instanceof ModelReceiptUnknown);
  assert.equal(attempts, 2);
  assert.equal(db.get(id)!.version, 2);
  put(2, collection("他端用途"));
  await assert.rejects(submit(), (issue: unknown) => issue instanceof WorkConflict && !(issue instanceof ModelReceiptUnknown));
  assert.equal(attempts, 2);
  assert.equal(db.get(id)!.version, 3);
});

for (const mode of ["missing", "committed", "readable"] as const) {
  test("model purpose: A to B to A with two lost responses: " + mode, async t => {
    const { api, db, first, second, wires, receipts, back } = fixture(t);
    const attempted: string[] = [], replay: boolean[] = [];
    globalThis.fetch = async (url, init) => {
      if (init?.method === "PUT") {
        attempted.push(String(init.body));
        if (mode !== "missing") {
          const response = await api(url, init);
          assert.equal(response.status, 200);
          const result = await response.json();
          assert.equal(result.snapshot.version, 3);
          replay.push(result.replayed);
        }
        throw new TypeError("no reply");
      }
      if (attempted.length && mode !== "readable") return new Response(null, { status: 503 });
      return api(url, init);
    };
    const submit = () => saveModelPurpose(first, primary.id, A, B);
    if (mode === "readable") {
      assert.equal((await submit()).after.version, 3);
      assert.deepEqual(receipts, [first.operationId, first.operationId]);
    } else await assert.rejects(submit());
    assert.equal(attempted.length, 2);
    assert.equal(attempted[0], attempted[1]);
    assert.equal(JSON.parse(attempted[0]).operationId, first.operationId);
    assert.deepEqual(replay, mode === "missing" ? [] : [false, true]);
    assert.equal(db.get(id)!.version, mode === "missing" ? 2 : 3);
    globalThis.fetch = api;
    receipts.length = 0;
    const wireCount = wires.length;
    const correction = mode === "readable" ? () => saveModelPurpose({
      ...first, operationId: second.operationId, baseVersion: 3,
    }, primary.id, B, A) : back;
    const { after } = await correction();
    const expected = mode === "readable" ? [second.operationId] : [first.operationId, second.operationId];
    if (mode !== "missing") expected.push(second.operationId); // final active-head proof after the PUT
    assert.deepEqual(receipts, expected);
    assert.equal(after.version, mode === "missing" ? 2 : 4);
    assert.equal(after.body.document, collection(A));
    assert.deepEqual((await correction()).after, after);
    assert.equal(wires.length - wireCount, mode === "missing" ? 0 : 1);
    if (mode !== "missing") {
      const wire = JSON.parse(wires[wireCount]);
      assert.equal(wire.operationId, second.operationId);
      assert.equal(wire.baseVersion, 3);
      assert.equal(wire.body.document, collection(A));
    }
    assert.deepEqual(db.get(id), after);
  });
}

for (const mode of ["control", "same", "other", "recreated", "trash", "unknown"] as const) {
  test("model purpose: no stale first-success adoption across catalog generations: " + mode, async t => {
    const { api, db, first, put, wires, receipts } = fixture(t);
    globalThis.fetch = async (url, init) => {
      const response = await api(url, init);
      if (init?.method === "PUT") {
        assert.equal(response.status, 200);
        if (mode === "same") put(3, collection("他端用途"));
        if (mode === "other") put(3, collection(B, "更改简介"));
        if (mode === "recreated") {
          put(3, collection(null, "", false));
          put(4, collection(B));
        }
        if (mode === "trash") db.trash(id, 3, true);
      } else if (wires.length && mode === "unknown") return new Response(null, { status: 503 });
      return response;
    };
    const submit = () => saveModelPurpose(first, primary.id, A, B);
    if (mode === "control") assert.equal((await submit()).after.version, 3);
    else if (mode === "unknown" || mode === "trash") await assert.rejects(submit(), ModelReceiptUnknown);
    else await assert.rejects(submit(), (e: unknown) => e instanceof WorkConflict && !(e instanceof ModelReceiptUnknown));
    assert.deepEqual(receipts, [first.operationId, first.operationId]);
    const head = db.get(id)!;
    assert.equal(head.version, mode === "recreated" ? 5 : mode === "control" || mode === "unknown" ? 3 : 4);
    globalThis.fetch = api;
    if (mode === "control" || mode === "unknown") assert.deepEqual((await submit()).after, head);
    else await assert.rejects(submit());
    assert.equal(wires.length, 1);
    assert.deepEqual(db.get(id), head);
  });
}

test("model purpose: absent, literal null and clearing affect only the original card's purpose", async t => {
  const { first, second, db } = fixture(t, null);
  const set = await saveModelPurpose(first, primary.id, null, "null");
  assert.equal(set.after.body.document, collection("null"));
  const clear = await saveModelPurpose(second, primary.id, null, null, "null");
  assert.equal(clear.after.body.document, collection(null));
  assert.equal(clear.after.version, 4);
  await assert.rejects(saveModelPurpose(first, primary.id, null, ""));
  assert.deepEqual(db.get(id), clear.after);
});

for (const mode of ["peer-same", "peer-other", "later", "recreated", "trash", "summary", "twin", "receipt", "library"] as const) {
  test("model purpose: refuse unattributed or incompatible edits: " + mode, async t => {
    const { db, api, put, first, second, wires, back } = fixture(t);
    if (mode === "peer-same") put(2, collection(B));
    else if (mode === "peer-other") put(2, collection("他端用途"));
    else if (mode === "summary") put(2, collection(A, B), first.operationId);
    else if (mode === "recreated") {
      put(2, collection(null, "", false));
      put(3, collection(A));
    } else put(2, collection(B), first.operationId);
    if (mode === "later") put(3, collection(B, "异端更新简介"));
    if (mode === "trash") db.trash(id, 3, true);
    const initial = db.get(id);
    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith("/receipt")) {
        if (mode === "receipt") return new Response(null, { status: 404 });
        if (mode === "library") bindLibrary("other");
      }
      return api(url, init);
    };
    if (mode === "twin") await assert.rejects(saveModelPurpose(second, twin.id, A, A, B));
    else await assert.rejects(back());
    assert.equal(wires.length, 0);
    assert.deepEqual(db.get(id), initial);
  });
}

test("model purpose: CAS cannot apply a correction after a concurrent edit", async t => {
  const { db, api, put, first, wires, back } = fixture(t);
  put(2, collection(B), first.operationId);
  globalThis.fetch = async (url, init) => {
    if (init?.method === "PUT") put(3, collection("竞争方"));
    return api(url, init);
  };
  await assert.rejects(back());
  assert.equal(wires.length, 1);
  assert.equal(db.get(id)!.version, 4);
  assert.equal(db.get(id)!.body.document, collection("竞争方"));
});
