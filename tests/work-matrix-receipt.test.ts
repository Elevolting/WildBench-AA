import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServerApp } from "../src/backend/server";
import { WorkStore } from "../src/backend/work-library/store";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { bindLibrary, joinedHeaders } from "../src/app/builder/work-session-headers";
import { WorkConflict } from "../src/app/builder/studio/work-client";
import { saveJoinedChange, type MatrixOperation } from "../src/app/builder/joined-item";
import { apiPrefix } from "../src/shared/import-api";
import { normalizeDocument, itemsRoute, type Item } from "../src/shared/work-items";
import { figurePresets } from "../src/shared/figure-style";
import { readMatrixFile } from "../src/shared/matrix-document";
import { JoinedMatrices } from "../src/app/builder/studio/_matrix/joined-matrices";
import { stageCell } from "../src/app/builder/studio/_matrix/matrix-cell-recovery";

const id = "work-receipt";
const path = apiPrefix + itemsRoute + "/" + id;
const initial = 13.875, target = 72.625;
function document(value: number | null, other = 0) {
  return normalizeDocument("matrix", JSON.stringify({
    version: 1, rowIds: ["r1", "r2"], columnIds: ["c1", "c2"], presetId: "custom", weights: [1, 1],
    spec: { kind: "matrix", title: "容器", description: "合成", source: "test", referenceUrl: "#",
      measures: ["分数", "耗时"].map((label, i) => ({ label, format: "number", scale: "linear", reversed: false,
        better: i ? "lower" : "higher" })),
      rows: [[value, 0], [other, null]].map((values, index) => ({ name: "M" + index, provider: "P", group: "P", values })),
    },
  }));
}
const values = (item: Item) => readMatrixFile(item.body.document).spec.rows.map(row => row.values);

function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "matrix-receipt-"));
  const db = new WorkStore(dir);
  const library = libraryIdentity(db).id;
  const app = createServerApp({ version: "test", buildId: "receipt" }, null, db);
  const old = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = old;
    bindLibrary();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  bindLibrary(library);
  const api = (url: RequestInfo | URL, init?: RequestInit) => app.request(String(url), init);
  globalThis.fetch = async (url, init) => api(url, init);
  const base: Item = { id, version: 1, body: { id, kind: "matrix", document: document(initial) } };
  const save = (baseVersion: number, text: string, operationId: string = crypto.randomUUID()) =>
    db.save({ id, operationId, baseVersion, body: { ...base.body, document: text } });
  save(0, base.body.document);
  const operation: MatrixOperation = { id, library, baseVersion: 1, operationId: crypto.randomUUID() };
  const second = { ...operation, operationId: crypto.randomUUID(), previous: {
    operationId: operation.operationId, baseVersion: 1,
  } };
  const submit = () => saveJoinedChange(base, document(target), operation);
  return { db, dir, app, api, base, operation, second, save, submit };
}

test("matrix: interrupted before commit; same token + bytes, ordinary success reads only the active receipt after PUT", async t => {
  const { db, api, submit, operation } = setup(t);
  const puts: string[] = [], calls: string[] = [];
  globalThis.fetch = async (url, init) => {
    calls.push(init?.method ?? "GET");
    if (init?.method === "PUT") {
      puts.push(String(init.body));
      if (puts.length <= 2) throw new Error("not delivered");
    }
    return api(url, init);
  };
  await assert.rejects(submit(), /保存凭据.*v1/);
  assert.equal(db.get(id)?.version, 1);
  calls.length = 0;
  const { after } = await submit();
  assert.deepEqual(calls, ["GET", "PUT", "GET"]);
  assert.equal(puts.length, 3);
  assert.equal(new Set(puts).size, 1);
  assert.equal(JSON.parse(puts[0]).operationId, operation.operationId);
  assert.deepEqual(values(after), [[target, 0], [0, null]]);
  assert.equal(db.get(id)?.version, 2);
});

for (const mode of ["normal", "peer-same", "peer-other", "trash", "503", "unproven", "head-race", "switch"] as const) {
  test("matrix: the first 200 proves a commit, not an active head: " + mode, async t => {
    const { db, api, save, base, operation } = setup(t);
    const submit = () => saveJoinedChange(base, document(0), operation);
    let puts = 0, receipts = 0;
    globalThis.fetch = async (url, init) => {
      const response = await api(url, init);
      if (init?.method === "PUT") {
        assert.equal(++puts, 1);
        assert.equal(response.status, 200);
        if (mode === "peer-same") save(2, document(91));
        if (mode === "peer-other" || mode === "head-race") save(2, document(0, 72.25));
        if (mode === "trash") db.trash(id, 2, true);
      }
      if (String(url) === path + "/receipt") {
        assert.equal(new Headers(init?.headers).get("X-WildBench-Operation"), operation.operationId);
        receipts++;
        if (mode === "503") return new Response(null, { status: 503 });
        if (mode === "unproven") return Response.json({ version: 2, acceptedVersion: null });
        if (mode === "switch") bindLibrary("another");
      }
      if (mode === "head-race" && String(url) === path && init?.method === "GET" && receipts === 1) {
        save(3, document(91, 72.25));
      }
      return response;
    };
    if (mode === "normal" || mode === "peer-other") {
      const { before, after } = await submit();
      assert.deepEqual(after, db.get(id));
      assert.equal(receipts, mode === "normal" ? 1 : 2);
      const other = mode === "normal" ? 0 : 72.25;
      assert.deepEqual(values(after), [[0, 0], [other, null]]);
      assert.deepEqual(values(before), [[initial, 0], [other, null]]);
      if (mode === "peer-other") {
        globalThis.fetch = async (url, init) => api(url, init);
        const undo = await saveJoinedChange(after, before.body.document);
        assert.equal(undo.after.version, 4);
        assert.deepEqual(values(undo.after), [[initial, 0], [72.25, null]]);
      }
    } else {
      await assert.rejects(submit(), issue => {
        assert.ok(issue instanceof Error);
        assert.match(issue.message, /凭据|单元格|核对|切换/);
        if (mode === "503") assert.ok(!(issue instanceof WorkConflict), "unavailable read cannot prove conflict");
        if (mode === "peer-same") assert.ok(issue instanceof WorkConflict, "confirmed different cell value is a conflict");
        return true;
      });
      assert.equal(db.get(id)?.version, mode === "head-race" ? 4 : mode === "peer-same" || mode === "trash" ? 3 : 2);
      if (mode === "503") {
        globalThis.fetch = async (url, init) => {
          assert.notEqual(init?.method, "PUT");
          return api(url, init);
        };
        assert.equal((await submit()).after.version, 2);
      }
    }
    assert.equal(puts, 1);
  });
}

test("matrix: switching same-name sheets before an accepted reply cannot change selection or undo", async t => {
  const { db, api, base, operation } = setup(t);
  const old = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  let selected = id;
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: {
    getItem: () => selected, setItem: (_: string, value: string) => { selected = value; },
  } });
  t.after(() => {
    if (old) Object.defineProperty(globalThis, "sessionStorage", old);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  });
  const other = "work-B";
  db.save({ id: other, baseVersion: 0, operationId: "seed-B", body: { ...base.body, id: other, document: document(44) } });
  const shelf = await JoinedMatrices.open(operation.library);
  const start = shelf.saved.draft;
  const next = shelf.prepare(readMatrixFile(document(0)));
  const cell = stageCell(shelf, start, next.draft);
  assert.ok(cell);
  globalThis.fetch = async (url, init) => {
    const response = await api(url, init);
    if (init?.method === "PUT") await shelf.select(other);
    return response;
  };
  await assert.rejects(shelf.save(id, start, next, cell), /切换/);
  assert.equal(shelf.id, other);
  assert.equal(selected, other);
  assert.equal(shelf.canUndo, false);
  assert.deepEqual([db.get(id)?.version, db.get(other)?.version], [2, 1]);
});

for (const mode of ["lost", "lost-503", "peer-other", "peer-same", "trash"] as const) {
  test("matrix: missing ACK and stale replay read the active head: " + mode, async t => {
    const { db, api, save, submit, operation } = setup(t);
    let puts = 0, receiptReads = 0;
    globalThis.fetch = async (url, init) => {
      const response = await api(url, init);
      if (String(url) === path + "/receipt") {
        assert.equal(new Headers(init?.headers).get("X-WildBench-Operation"), operation.operationId);
        if (mode === "lost-503" && ++receiptReads === 1) return new Response(null, { status: 503 });
      }
      if (init?.method !== "PUT") return response;
      assert.equal(JSON.parse(String(init.body)).operationId, operation.operationId);
      if (++puts === 1) {
        if (mode === "peer-other") save(2, document(target, 37.375));
        if (mode === "peer-same") save(2, document(65.25));
        if (mode === "trash") db.trash(id, 2, true);
        throw new Error("lost first ACK");
      }
      if (mode === "lost" || mode === "lost-503") throw new Error("lost second ACK");
      return response;
    };
    if (mode === "peer-same" || mode === "trash") {
      await assert.rejects(submit(), /单元格|回收站/);
      await assert.rejects(submit(), /单元格|回收站/);
    } else {
      if (mode === "lost-503") {
        await assert.rejects(submit(), issue => issue instanceof Error && !(issue instanceof WorkConflict) &&
          /无法核对矩阵操作/.test(issue.message));
        assert.equal(db.get(id)?.version, 2);
        assert.equal(puts, 2);
      }
      const { before, after } = await submit();
      assert.equal(after.version, mode === "lost" || mode === "lost-503" ? 2 : 3);
      assert.deepEqual(after, db.get(id));
      assert.deepEqual((await submit()).after, after); // No new PUT on a verified read.
      if (mode === "peer-other") {
        assert.deepEqual(values(after), [[target, 0], [37.375, null]]);
        globalThis.fetch = async (url, init) => api(url, init);
        const undone = await saveJoinedChange(after, before.body.document);
        assert.deepEqual(values(undone.after), [[initial, 0], [37.375, null]]);
      }
    }
    assert.equal(puts, 2);
    assert.equal(db.get(id)?.version, mode === "lost" || mode === "lost-503" ? 2 : mode === "peer-other" ? 4 : 3);
  });
}

for (const mode of ["unsent", "committed", "foreign-identical", "peer", "peer-other", "unreadable"] as const) {
  test("matrix: same-cell second intention after unknown first result: " + mode, async t => {
    const { api, operation, second, db, save, base } = setup(t);
    if (mode !== "unsent") save(1, document(target), mode === "foreign-identical" ? "other" : operation.operationId);
    if (mode === "peer") save(2, document(66));
    if (mode === "peer-other") save(2, document(target, 39.125));
    let puts = 0;
    globalThis.fetch = async (url, init) => {
      if (mode === "unreadable" && String(url).endsWith("/receipt")) return new Response(null, { status: 404 });
      if (init?.method === "PUT") puts++;
      return api(url, init);
    };
    const revert = () => saveJoinedChange(base, document(initial), second, document(target));
    if (mode === "foreign-identical" || mode === "peer" || mode === "unreadable") {
      await assert.rejects(revert(), /单元格|核对/);
      assert.equal(puts, 0);
    } else {
      const { after } = await revert();
      assert.equal(after.version, mode === "unsent" ? 1 : mode === "committed" ? 3 : 4);
      assert.deepEqual(values(after), [[initial, 0], [mode === "peer-other" ? 39.125 : 0, null]]);
      assert.deepEqual((await revert()).after, after);
      assert.equal(puts, mode === "unsent" ? 0 : 1);
      assert.deepEqual(db.get(id), after);
    }
  });
}

test("matrix: failed CAS can merge another cell once, retaining a verifiable operation", async t => {
  const { api, db, base, save, submit, second } = setup(t);
  let puts = 0;
  globalThis.fetch = async (url, init) => {
    if (init?.method === "PUT" && ++puts === 1) save(1, document(initial, 55.5));
    return api(url, init);
  };
  assert.equal((await submit()).after.version, 3);
  assert.equal(puts, 2);
  const next = await saveJoinedChange(base, document(null), second, document(target));
  assert.equal(db.get(id)?.version, 4);
  assert.deepEqual(values(next.after), [[null, 0], [55.5, null]]);
});

test("matrix: changed identity, heading, unit or direction is never a safe positional merge", async t => {
  const { save, api, submit, db } = setup(t);
  let puts = 0;
  globalThis.fetch = async (url, init) => {
    if (init?.method === "PUT") puts++;
    return api(url, init);
  };
  for (const key of ["name", "label", "unit", "better", "column", "row"]) {
    const next = JSON.parse(document(initial));
    if (key === "name") next.spec.rows[0].name = "M3";
    else if (key === "column" || key === "row") next[key + "Ids"].reverse();
    else next.spec.measures[0][key] = key === "better" ? "lower" : "changed";
    save(db.get(id)!.version, JSON.stringify(next));
    await assert.rejects(submit(), /行列|模型|单位/);
  }
  assert.equal(puts, 0);
});

test("matrix: receipts require an active matrix in the selected library and expose no other work", async t => {
  const { db, app, dir, operation, submit, base, save } = setup(t);
  save(1, document(target), operation.operationId);
  const headers = { ...joinedHeaders(), "X-WildBench-Operation": operation.operationId };
  const lookup = path + "/receipt";
  db.save({ id: "chart", baseVersion: 0, operationId: "unrelated", body: { id: "chart", kind: "chart" } });
  const file = join(dir, "workspace.sqlite");
  const before = readFileSync(file);
  const own = await app.request(lookup, { headers });
  assert.deepEqual(await own.json(), { version: 2, acceptedVersion: 2 });
  assert.equal(own.headers.get("cache-control"), "no-store");
  const other = await app.request(lookup, { headers: { ...headers, "X-WildBench-Operation": "unrelated" } });
  assert.deepEqual(await other.json(), { version: 2, acceptedVersion: null });
  assert.equal((await app.request(apiPrefix + itemsRoute + "/chart/receipt", { headers })).status, 404);
  assert.equal((await app.request(lookup, { headers: { ...headers, "X-WildBench-Library": "wrong" } })).status, 409);
  await assert.rejects(saveJoinedChange(base, document(target), { ...operation, id: "other" }));
  await assert.rejects(saveJoinedChange(base, document(target), { ...operation, operationId: "peer" }), /当前值相同/);
  bindLibrary("new");
  await assert.rejects(submit(), /已切换/);
  assert.deepEqual(readFileSync(file), before);
});

test("active matrix coverage blocks an invisible row edit after a CAS conflict, not its neighbor", async t => {
  const { db, api, base, save } = setup(t);
  const original = JSON.parse(base.body.document);
  const recolor = (row: string) => JSON.stringify({ ...original,
    appearance: { ...original.appearance, rowColorOverrides: { [row]: "#15627c" } } });
  const marked = JSON.stringify({ ...original, presentation: { ...original.presentation, figureStyle: {
    ...figurePresets[0].style, localOnly: true, rowColors: [{ id: "r2", color: "#ab306f" }],
  } } });
  let attempted = 0;
  globalThis.fetch = async (url, init) => {
    if (init?.method === "PUT" && ++attempted === 1) save(1, marked);
    return api(url, init);
  };
  await assert.rejects(saveJoinedChange(base, recolor("row-1")), /作品样式覆盖/);
  assert.equal(db.get(id)?.version, 2);
  await assert.rejects(saveJoinedChange(base, recolor("row-1")), /作品样式覆盖/);
  assert.equal(attempted, 1);
  const safe = await saveJoinedChange(base, recolor("row-0"));
  assert.equal(safe.after.version, 3);
  const result = readMatrixFile(safe.after.body.document);
  assert.equal(result.appearance.rowColorOverrides["row-0"], "#15627c");
  assert.equal(result.appearance.rowColorOverrides["row-1"], undefined);
  assert.deepEqual(result.presentation?.figureStyle?.rowColors, [{ id: "r2", color: "#ab306f" }]);
});
