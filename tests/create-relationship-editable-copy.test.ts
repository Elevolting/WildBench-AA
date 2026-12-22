import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createServerApp } from "../src/backend/server";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { bindLibrary } from "../src/app/builder/work-session-headers";
import { createRelationshipEditableCopy } from "../src/app/builder/chart-library/create-relationship-editable-copy";
import { readMatrixFile } from "../src/shared/matrix-document";
import type { Item } from "../src/shared/work-items";

function fixture() {
  const clean = { name: "同名", provider: "合成", series: "同系列", x: 0, y: 4 };
  return {
    kind: "frontier", title: "作者原题", description: "作者原说明 {引号\"}", source: "合成文献", referenceUrl: "#",
    x: { label: "原时延", unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true },
    y: { label: "原测量", unit: "点", format: "number", scale: "linear", better: "higher", reversed: false },
    libraryAppearance: { theme: "dark", paletteMode: "provider", labelPosition: "auto" },
    points: [clean, { ...clean, samples: 0 }, { ...clean, order: 0 }, clean],
  };
}

test("invalid explicit choice and unknown/duplicate raw fields fail before any API request", async t => {
  const native = fixture();
  bindLibrary("synthetic-library");
  const fetchBefore = globalThis.fetch;
  let count = 0;
  globalThis.fetch = async () => { count++; throw new Error("must not request"); };
  t.after(() => { globalThis.fetch = fetchBefore; bindLibrary(); });
  const id = "synthetic-origin", raw = JSON.stringify(native);
  const attempt = (document: string, originalIndices: readonly number[]) => createRelationshipEditableCopy({
    library: "synthetic-library", item: { id, version: 1, body: { id, kind: "chart", document } }, originalIndices,
  }, () => true);
  await assert.rejects(attempt(raw, [1, 3]), /来源记录 2.*样本数/);
  await assert.rejects(attempt(raw, [2]), /来源记录 3.*观测顺序/);
  await assert.rejects(attempt(raw.replace('"order":0', '"order":0,"ord\\u0065r":0'), [0]), /重复字段/);
  await assert.rejects(attempt(raw.replace('"title":', '"title":"多余标题","title":'), [0]), /重复字段/);
  await assert.rejects(attempt(JSON.stringify({ ...native, points: [{ ...native.points[0], anotherId: "不可丢" }, ...native.points.slice(1)] }), [3]), /无法完整识别/);
  await assert.rejects(attempt(JSON.stringify({ ...native, libraryAppearance: { ...native.libraryAppearance, unfamiliar: "不可丢" } }), [0]), /无法完整识别/);
  await assert.rejects(attempt(raw.replace('"title":', '"__proto__":{},"title":'), [0]), /无法完整识别/);
  await assert.rejects(attempt(JSON.stringify({ ...native, points: [native.points[0], native.points[3]] }), [0]), /原有普通复制/);
  assert.equal(count, 0);
});

test("real joined Hono/SQLite: exact source bytes, one PUT despite lost acknowledgement, stable read-only receipt", async t => {
  const path = mkdtempSync(join(tmpdir(), "m17-relationship-action-"));
  const store = new WorkStore(path);
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; bindLibrary(); store.close(); rmSync(path, { recursive: true, force: true }); });
  const library = libraryIdentity(store).id;
  const id = "relation-source";
  const raw = JSON.stringify(fixture(), null, 2) + "\n";
  const source: Item = { id, version: 1, body: { id, kind: "chart", document: raw } };
  store.save({ id, body: { ...source.body }, operationId: "source-seed", baseVersion: 0 });
  const app = createServerApp({ version: "test", buildId: "m17-relation-action" }, null, store);
  const bodyBefore = store.get(id);
  let lose = true;
  const calls: { path: string; method: string; status: number }[] = [];
  globalThis.fetch = async (input, init) => {
    const path = String(input);
    const method = init?.method ?? "GET";
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("X-WildBench-Library"), library);
    assert.equal(headers.get("X-WildBench-Sample"), "1");
    if (path.endsWith("/receipt")) {
      assert.match(headers.get("X-WildBench-Operation") ?? "", /^relationship-copy-[a-f0-9]{64}$/);
    }
    if (method === "PUT") {
      const { baseVersion, operationId, body } = JSON.parse(String(init?.body));
      assert.equal(baseVersion, 0);
      assert.match(operationId, /^relationship-copy-[a-f0-9]{64}$/);
      assert.equal(body.kind, "matrix");
      assert.match(body.id, /^work-[a-f0-9]{64}$/);
      assert.notEqual(body.id, id);
    }
    const response = await app.request(path, init);
    calls.push({ path, method, status: response.status });
    if (method === "PUT" && lose) {
      assert.equal(response.status, 200);
      lose = false;
      throw new Error("successfully committed; browser lost acknowledgement");
    }
    return response;
  };
  const copy = (item = source, originalIndices = [3, 0]) => createRelationshipEditableCopy({ library, item, originalIndices }, () => true);
  const writes = () => calls.filter(x => x.method === "PUT").length;

  bindLibrary("not-this-library");
  await assert.rejects(copy(), /已变化/);
  assert.equal(calls.length, 0);
  bindLibrary(library);
  await assert.rejects(copy({ ...source, body: { ...source.body, document: raw + " " } }), /原始内容已变化/);
  await assert.rejects(copy({ ...source, version: 2 }), /已变化/);
  assert.equal(writes(), 0);

  const created = await copy();
  assert.equal(writes(), 1);
  const saved = store.get(created.id)!;
  const draft = readMatrixFile(saved.body.document as string);
  assert.deepEqual(draft.spec.rows.map(x => [x.sourceObservation, ...x.values]), [[4, 0, 4], [1, 0, 4]]);
  assert.deepEqual(draft.weights, [0, 0]);
  assert.ok(draft.rowIds?.[0].endsWith("-4") && draft.rowIds?.[1].endsWith("-1"));
  const receipt = calls.find(x => x.path === "/api/v1/work-items/" + created.id + "/receipt");
  assert.deepEqual(receipt, { path: "/api/v1/work-items/" + created.id + "/receipt", method: "GET", status: 200 });
  assert.deepEqual(await copy(), created);
  assert.equal(writes(), 1);
  assert.deepEqual(store.get(id), bodyBefore);
  assert.deepEqual(store.history(created.id).map(row => row.version), [1]);

  store.save({ id: created.id, baseVersion: 1, operationId: "synthetic-later-edit", body: saved.body });
  await assert.rejects(copy(), /不在活动 v1/);
  assert.equal(writes(), 1);
  assert.deepEqual(store.history(created.id).map(row => row.version), [2, 1]);
  assert.deepEqual(store.get(id), bodyBefore);
});
