import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServerApp } from "../src/backend/server";
import { WorkStore } from "../src/backend/work-library/store";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { workClient } from "../src/app/builder/studio/work-client";
import { verifyCopyDirectory } from "../src/app/builder/studio/work-draft-copy";
import { commitMatrix, dismissMatrix, matrixIntentKey, pendingMatrix,
  type MatrixInput, type MatrixIntent } from "../src/app/builder/studio/matrix-create-intent";
import { apiPrefix } from "../src/shared/import-api";
import { itemsRoute, normalizeDocument, type Item } from "../src/shared/work-items";
import { defaultMatrixAppearance, readMatrixFile } from "../src/shared/matrix-document";

const path = apiPrefix + itemsRoute;
function body(id: string, value = 47.25) {
  return { id, kind: "matrix" as const, document: normalizeDocument("matrix", JSON.stringify({
    version: 1, rowIds: ["max", "low"], columnIds: ["q", "t"], presetId: "custom", weights: [50, 20],
    appearance: { ...defaultMatrixAppearance, rowColorOverrides: { "row-1": "#5c321a" } },
    spec: { kind: "matrix", title: "同名矩阵", description: "合成", source: "QA", referenceUrl: "#",
      measures: ["质量", "耗时"].map((label, index) => ({
        label, format: "number", scale: "linear", reversed: false, better: index ? "lower" : "higher",
      })),
      rows: [[value, 0], [0, null]].map((values, i) => ({ name: "M" + i, provider: "P", group: "P", values })),
    },
  })) };
}
function input(action: MatrixInput["action"] = "copy"): MatrixInput {
  const source = action === "copy" ? "A" : action === "import" ? "file-only" : "";
  return { source, action, version: source ? 40 : 0, body: body(source) };
}

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "wb-matrix-create-"));
  const db = new WorkStore(dir);
  const library = libraryIdentity(db).id;
  const app = createServerApp({ version: "test", buildId: "matrix-create" }, null, db);
  for (const id of ["A", "B"]) {
    for (let n = 0; n < (id === "A" ? 40 : 7); n++) {
      db.save({ id, baseVersion: n, operationId: id + n, body: body(id, id === "A" ? 47.25 : 63) });
    }
  }
  db.publishMatrix("A", 40);
  const before = () => [db.get("A"), db.get("B"), db.publication("A", 40)];
  const originals = before();
  const values = new Map<string, string>();
  const state = { busy: false, quota: false, lost: 0, offline: false, noReceipt: false, noList: false, false404: false };
  const puts: string[] = [], replies: boolean[] = [], opened: string[] = [];
  function install(name: string, value: unknown) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, name, old);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
  install("navigator", { locks: {
    request: (key: string, options: { ifAvailable: boolean }, run: (lock: unknown) => unknown) => {
      assert.equal(options.ifAvailable, true);
      return run(state.busy ? null : { name: key });
    },
  } });
  install("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem(key: string, raw: string) {
      if (state.quota) throw new Error("quota");
      values.set(key, raw);
    },
    removeItem: (key: string) => values.delete(key),
  });
  const old = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = old;
    bindLibrary();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  bindLibrary(library);
  const pending = () => pendingMatrix(library).intent!;
  globalThis.fetch = async (url, init) => {
    const route = String(url);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("X-WildBench-Library"), library);
    if (init?.method === "PUT") {
      const raw = String(init.body);
      puts.push(raw);
      if (state.offline) throw new Error("before commit");
      const response = await app.request(route, init);
      if (response.ok) replies.push((await response.clone().json()).replayed);
      if (state.lost-- > 0) throw new Error("after commit");
      return response;
    }
    if (route.endsWith("/receipt")) {
      assert.equal(headers.get("X-WildBench-Operation"), pending().operationId);
      assert.equal(headers.has("X-WildBench-Receipt-Kind"), false);
      if (state.noReceipt) throw new Error("offline");
    }
    if (state.noList && route === path) return Response.json({ error: "UNAVAILABLE" }, { status: 503 });
    if (state.false404 && route === path + "/" + pending().id) return Response.json({ error: "NOT_FOUND" }, { status: 404 });
    return app.request(route, init);
  };
  async function apply(saved: Item, check: () => void) {
    const result = await workClient.directory(saved.id, "exact");
    check();
    verifyCopyDirectory(library, saved, result);
    assert.deepEqual(result.current, saved);
    opened.push(saved.id);
  }
  const commit = (prior?: MatrixIntent, next?: MatrixInput) => commitMatrix(library, prior, next, () => {}, apply);
  return { db, library, values, state, pending, commit, puts, replies, opened, originals, before };
}

for (const action of ["copy", "create", "import"] as const) {
  test("Center matrix: lost replies + cold read-only check, then deliberate creation: " + action, async t => {
    const f = fixture(t);
    const { state, pending, db, puts, commit, values, replies, opened } = f;
    state.lost = 2;
    state.noReceipt = true;
    await assert.rejects(commit(undefined, input(action)), /无法核实/);
    const old = pending();
    assert.equal(old.action, action);
    assert.deepEqual(replies, [false, true]);
    assert.equal(new Set(puts).size, 1);
    assert.equal(db.history(old.id).length, 1);
    assert.deepEqual(Object.keys(old).sort(), ["action", "digest", "id", "kind", "library", "operationId", "source", "version"]);
    assert.doesNotMatch([...values.values()][0], /同名矩阵|5c321a|document/);
    state.noReceipt = false;
    const first = await commit(pending());
    assert.equal(first.id, old.id);
    assert.equal(first.version, 1);
    assert.equal(puts.length, 2);
    assert.equal(values.size, 0);
    const doc = readMatrixFile(first.body.document);
    assert.deepEqual(doc.spec.rows.map(r => r.values), [[47.25, 0], [0, null]]);
    assert.deepEqual(doc.weights, [50, 20]);
    assert.equal(doc.appearance.rowColorOverrides["row-1"], "#5c321a");
    const second = await commit(undefined, input(action));
    assert.notEqual(second.id, first.id);
    assert.notEqual(JSON.parse(puts[2]).operationId, old.operationId);
    assert.deepEqual(opened, [first.id, second.id]);
    assert.deepEqual(f.before(), f.originals);
  });

  test("Center matrix: unsent requires identical explicit retry, not a cold write: " + action, async t => {
    const { state, db, puts, commit, pending, replies } = fixture(t);
    state.offline = true;
    const original = input(action);
    await assert.rejects(commit(undefined, original), /未查到/);
    const old = pending();
    assert.equal(db.get(old.id), null);
    state.offline = false;
    await assert.rejects(commit(old), /未查到/);
    await assert.rejects(commit(old, { ...original, body: body(original.source, 91) }), /不同/);
    await assert.rejects(commit(old, { source: "B", action: "copy", version: 7, body: body("B") }), /不同/);
    assert.equal(puts.length, 2);
    assert.equal((await commit(old, original)).id, old.id);
    assert.equal(puts.length, 3);
    assert.equal(new Set(puts).size, 1);
    assert.deepEqual(replies, [false]);
    assert.equal(db.history(old.id).length, 1);
  });
}

for (const lost of [0, 1, 2]) test("Center matrix: exact directory unavailable after PUT, dropped replies: " + lost, async t => {
  const { state, puts, commit, pending, replies, opened } = fixture(t);
  state.lost = lost;
  state.noList = true;
  await assert.rejects(commit(undefined, input()), /UNAVAILABLE/);
  const old = pending();
  assert.deepEqual(opened, []);
  assert.deepEqual(replies, lost ? [false, true] : [false]);
  state.noList = false;
  state.false404 = true;
  await assert.rejects(commit(old, input()), /无法核实/);
  state.false404 = false;
  assert.equal((await commit(old, input())).id, old.id);
  assert.equal(puts.length, lost ? 2 : 1);
});

for (const mode of ["peer", "trash", "foreign", "source"]) test("Center matrix: refuse stale target or source: " + mode, async t => {
  const { state, puts, commit, pending, db, opened } = fixture(t);
  state.noReceipt = true;
  state.offline = mode === "foreign" || mode === "source";
  await assert.rejects(commit(undefined, input()), /未查到|无法核实/);
  const old = pending();
  state.noReceipt = state.offline = false;
  const id = mode === "source" ? "A" : old.id;
  if (mode === "trash") db.trash(id, 1, true);
  else db.save({ id, operationId: "peer", baseVersion: db.get(id)?.version ?? 0, body: body(id) });
  const head = db.get(id);
  const count = puts.length;
  await assert.rejects(commit(old, input()), /回收站|原矩阵/);
  assert.equal(puts.length, count);
  assert.deepEqual(db.get(id), head);
  assert.deepEqual(opened, []);
  assert.deepEqual(pending(), old);
});

test("Center matrix: a new visit to the same library cannot finish an old creation", async t => {
  const { library, commit, values, puts, opened } = fixture(t);
  const saving = commit(undefined, input("create"));
  bindLibrary("other");
  bindLibrary(library);
  await assert.rejects(saving, /工作库/);
  assert.deepEqual([values.size, puts.length, opened.length], [0, 0, 0]);
});

test("Center matrix: storage and lock exclusion, changed library, stale dismissal", async t => {
  const { state, library, pending, puts, commit, values } = fixture(t);
  state.quota = true;
  await assert.rejects(commit(undefined, input()), /存储/);
  state.quota = false;
  state.busy = true;
  await assert.rejects(commit(undefined, input()), /变更/);
  state.busy = false;
  assert.equal(puts.length, 0);
  state.offline = true;
  await assert.rejects(commit(undefined, input()), /未查到/);
  const old = pending();
  bindLibrary("other");
  assert.equal(pendingMatrix("other").intent, undefined);
  await assert.rejects(commit(old, input()), /工作库/);
  bindLibrary(library);
  await dismissMatrix(library, old, () => {});
  await assert.rejects(commit(undefined, input()), /未查到/);
  const second = pending();
  assert.notEqual(second.id, old.id);
  await assert.rejects(dismissMatrix(library, old, () => {}), /变更/);
  assert.deepEqual(pending(), second);
  values.set(matrixIntentKey(library), "{}");
  assert.match(pendingMatrix(library).issue, /存储/);
  await assert.rejects(commit(undefined, input()), /存储/);
  assert.equal(puts.length, 4);
});
