import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApi } from "../src/backend/api";
import { libraryIdentity } from "../src/backend/work-library/identity";
import { WorkStore } from "../src/backend/work-library/store";
import { JoinedMatrices } from "../src/app/builder/studio/_matrix/joined-matrices";
import { bindLibrary, matrixSelectionKey } from "../src/app/builder/work-session-headers";
import { apiPrefix } from "../src/shared/import-api";
import { intervalMatrixWorkHeader, intervalMatrixWorkMode } from "../src/shared/matrix-interval-work";
import { timelineGalleryAxesInput, timelineGalleryDocument, timelineGalleryTargetInput, timelineGalleryTokens,
  timelineMatrixWorkMode } from "../src/shared/matrix-timeline-work";
import { itemsRoute, normalizeDocument } from "../src/shared/work-items";
import { sampleHeaders } from "../src/shared/work-library";

const hash = (text: string) => createHash("sha256").update(text).digest("hex");

test("mixed Studio directory does not auto-open private bodies or try alternate modes", async t => {
  const dir = mkdtempSync(join(tmpdir(), "studio-matrix-directory-"));
  const store = new WorkStore(dir), library = libraryIdentity(store).id;
  const app = createApi({ version: "test", buildId: "matrix-directory" }, store);
  const headers = { ...sampleHeaders, "X-WildBench-Library": library };
  const oldFetch = globalThis.fetch;
  const oldStorage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  t.after(() => {
    bindLibrary(); globalThis.fetch = oldFetch;
    if (oldStorage) Object.defineProperty(globalThis, "sessionStorage", oldStorage);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
    store.close(); rmSync(dir, { recursive: true, force: true });
  });
  const ordinary = "z-ordinary-work", sourceId = "timeline-source";
  const utcEpochMs = Date.UTC(2026, 11, 20, 1);
  const original = JSON.stringify({
    kind: "line", title: "合成原生", description: "作者私有正文不进目录", source: "合成出处", referenceUrl: "#",
    x: { label: "日期", format: "date", scale: "linear", better: "higher", reversed: false },
    y: { label: "时延", unit: "ms", format: "number", scale: "linear", better: "lower", reversed: true },
    points: [{ name: "合成", provider: "测试", series: "甲", x: utcEpochMs, y: 0 }],
  });
  const address = (path: string) => "http://127.0.0.1" + path;
  const from = { id: sourceId, version: 1, utcEpochMs };
  const wire = timelineGalleryDocument(original, from, hash(timelineGalleryAxesInput(library, from)));
  const target = timelineGalleryTokens(hash(timelineGalleryTargetInput(library, from, wire)));
  const put = (id: string, kind: "chart" | "matrix", document: string, operationId: string, dedicated = false) =>
    app.request(address(itemsRoute + "/" + id), {
      method: "PUT",
      headers: { ...headers, "Content-Type": "application/json",
        ...(dedicated ? { [intervalMatrixWorkHeader]: timelineMatrixWorkMode } : {}) },
      body: JSON.stringify({ body: { id, kind, document }, baseVersion: 0, operationId,
        ...(dedicated ? { timelineSource: from } : {}) }),
    });
  const plain = normalizeDocument("matrix", JSON.stringify({
    version: 1, presetId: "custom", rowIds: ["plain-row"], columnIds: ["plain-col"],
    weights: [0], sortByWeighted: false,
    spec: { kind: "matrix", title: "普通对照", description: "独立普通", source: "测试出处", referenceUrl: "#",
      measures: [{ label: "时延", unit: "ms", format: "number", scale: "linear", better: "lower", reversed: false }],
      rows: [{ name: "原记录", provider: "合成", group: "甲", values: [0] }] },
  }));
  assert.equal((await put(ordinary, "matrix", plain, "ordinary-v1")).status, 200);
  assert.equal((await put(sourceId, "chart", original, "source-v1")).status, 200);
  const created = await put(target.id, "matrix", wire, target.operationId, true);
  assert.equal(created.status, 200, await created.text());
  const protectedRead = await app.request(address(itemsRoute + "/" + target.id), { headers });
  assert.equal(protectedRead.status, 403);
  assert.deepEqual(await protectedRead.json(), { error: "PRIVATE_TIMELINE_WORK_REQUIRED" });
  assert.equal(store.directory().filter(row => row.kind === "matrix")[0].id, target.id);

  const bookmark = new Map<string, string>(), bookmarkKey = matrixSelectionKey(library);
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: {
    getItem: (key: string) => bookmark.get(key) ?? null,
    setItem: (key: string, value: string) => bookmark.set(key, value),
  } });
  bindLibrary(library);
  const reads: { id: string; mode: string | null; status: number }[] = [];
  let unrelated = false, staleOnPlain = false, stillCurrent = true;
  globalThis.fetch = async (url, init) => {
    const requestPath = new URL(String(url), "http://127.0.0.1").pathname;
    assert.ok(requestPath.startsWith(apiPrefix));
    const path = requestPath.slice(apiPrefix.length);
    assert.ok(!init?.method || init.method === "GET");
    const id = path === itemsRoute ? "" : path.slice(itemsRoute.length + 1);
    const mode = new Headers(init?.headers).get(intervalMatrixWorkHeader);
    const response = unrelated && id === target.id ? Response.json({ error: "UNRELATED_FORBIDDEN" }, { status: 403 })
      : await app.request(address(path), init);
    if (id) reads.push({ id, mode, status: response.status });
    if (staleOnPlain && id === ordinary) stillCurrent = false;
    return response;
  };
  const before = store.directory(), ordinaryOriginal = store.get(ordinary), privateOriginal = store.get(target.id);

  const shelf = await JoinedMatrices.open(library);
  assert.equal(shelf.version, 0);
  assert.match(shelf.entryIssue ?? "", /作品中心.*未切换/);
  assert.deepEqual(shelf.documents.map(row => row.id), [target.id, ordinary]);
  assert.deepEqual(reads.splice(0), [{ id: target.id, mode: null, status: 403 }]);
  assert.equal(bookmark.has(bookmarkKey), false);
  await shelf.refresh();
  assert.deepEqual(reads, []);

  await shelf.select(ordinary);
  assert.equal(shelf.entryIssue, undefined);
  assert.equal(shelf.id, ordinary);
  assert.deepEqual(shelf.saved.draft.spec.rows[0].values, [0]);
  assert.deepEqual(reads.splice(0), [{ id: ordinary, mode: null, status: 200 }]);
  await assert.rejects(shelf.select(target.id), /作品中心.*未切换/);
  assert.equal(shelf.id, ordinary);
  assert.equal(shelf.entryIssue, undefined);
  assert.equal(bookmark.get(bookmarkKey), ordinary);
  reads.length = 0;

  bookmark.set(bookmarkKey, target.id);
  const remembered = await JoinedMatrices.open(library);
  assert.match(remembered.entryIssue ?? "", /上次选择.*作品中心.*未切换/);
  assert.equal(bookmark.get(bookmarkKey), target.id);
  assert.deepEqual(reads.splice(0), [{ id: target.id, mode: null, status: 403 }]);
  const explicit = await JoinedMatrices.open(library, target.id);
  assert.match(explicit.entryIssue ?? "", /指定.*作品中心.*未切换/);
  assert.deepEqual(reads.splice(0), [{ id: target.id, mode: intervalMatrixWorkMode, status: 403 }]);

  bookmark.set(bookmarkKey, "no-longer-listed");
  const absent = await JoinedMatrices.open(library);
  assert.match(absent.entryIssue ?? "", /上次选择.*不可用/);
  assert.deepEqual(reads, []);
  absent.startOrdinaryDraft();
  assert.equal(absent.version, 0);
  assert.equal(absent.entryIssue, undefined);
  assert.equal(bookmark.get(bookmarkKey), "no-longer-listed");

  bookmark.set(bookmarkKey, ordinary);
  staleOnPlain = true;
  await assert.rejects(JoinedMatrices.open(library, undefined, () => stillCurrent), /未覆盖|未打开/);
  assert.deepEqual(reads.splice(0), [{ id: ordinary, mode: null, status: 200 }]);
  assert.equal(bookmark.get(bookmarkKey), ordinary);
  staleOnPlain = false;

  bookmark.clear();
  unrelated = true;
  await assert.rejects(JoinedMatrices.open(library), /无法读取|已变化/);
  assert.deepEqual(reads, [{ id: target.id, mode: null, status: 403 }]);
  assert.deepEqual(store.directory(), before);
  assert.deepEqual(store.get(ordinary), ordinaryOriginal);
  assert.deepEqual(store.get(target.id), privateOriginal);
});
